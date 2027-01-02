import { existsSync } from "node:fs";
import pc from "picocolors";
import { readStatuses } from "../backlog/statuses";
import { readTasks } from "../backlog/tasks";
import {
	automaticStage,
	buildQueue,
	type Launch,
	nextLaunch,
	type PausedTask,
	waitReason,
} from "../core/queue";
import { configPath, readConfig, readQueueConfig } from "../file-system/config";
import {
	type ActiveRun,
	clearStarting,
	type FinishedRun,
	loadRuns,
	markStarting,
	recordLaunchIds,
	reserveRun,
	retryRequested,
	type StartingRun,
	saveRun,
} from "../file-system/run";
import { claimWorker, publishStatus } from "../file-system/worker";
import {
	formatAcceptedRun,
	formatFinishedRun,
	formatPausedTask,
	formatRun,
	formatStopSummary,
	pausedReason,
} from "../formatters/run";
import { workerOutput } from "../formatters/worker";
import { messages } from "../i18n";
import {
	checkOrca,
	confirmWorker,
	dispatchIds,
	launchAgent,
	OrcaLaunchError,
	type Outcome,
	readOutcomes,
} from "../orca/cli";
import { workerNotifications } from "../updates";

async function dispatch(starting: StartingRun, launch: Launch) {
	markStarting(starting);
	try {
		return { orca: await launchAgent(launch) };
	} catch (error) {
		let detail = error instanceof Error ? error.message : String(error);
		if (error instanceof OrcaLaunchError) {
			if (error.rejected) clearStarting(starting);
			else if (Object.keys(error.ids).length) {
				try {
					recordLaunchIds(starting, error.ids);
					const orca = dispatchIds(error.ids);
					if (orca) return { orca, warning: error.message };
				} catch (writeError) {
					detail += ` — ${messages.writeError}: ${writeError instanceof Error ? writeError.message : writeError}`;
				}
			}
		}
		const id = error instanceof OrcaLaunchError && error.ids.dispatchId;
		throw new Error(
			`${starting.taskId} (${starting.stage}), ${starting.agent}${id ? `  Dispatch ${id}` : ""} — ${detail}`,
			{ cause: error },
		);
	}
}

function finishRun(
	active: ActiveRun,
	outcome: Outcome,
	reportedAt?: number,
): FinishedRun {
	const now = Date.now();
	// Orca timestamps may be truncated to whole seconds.
	const confirmed =
		reportedAt !== undefined &&
		reportedAt >= active.startedAt - 999 &&
		reportedAt <= now;
	const finishedAt = Math.max(active.startedAt, confirmed ? reportedAt : now);
	const durationMs = finishedAt - active.startedAt;
	return {
		...active,
		outcome,
		durationMs,
		durationEstimated: !confirmed,
		finishedAt,
		// Record the report before reading Backlog. A new run requires a move or a manual retry.
		waiting: true,
	};
}

function workerConfig(preview: boolean) {
	const live = preview ? undefined : readConfig();
	const config = live ?? readQueueConfig();
	const { backlog_pull_interval, stages, concurrency } = config;
	const stageLimits: { stage: string; concurrency: number }[] = [];
	for (const [stage, options] of stages) {
		if (!options.human && options.concurrency !== undefined)
			stageLimits.push({ stage, concurrency: options.concurrency });
	}
	return { live, backlog_pull_interval, stages, concurrency, stageLimits };
}

export function startWorker({
	preview = false,
	plain = false,
}: {
	preview?: boolean;
	plain?: boolean;
}) {
	if (!existsSync(configPath)) throw new Error(messages.noConfig(configPath));
	const release = claimWorker();
	const output = workerOutput(preview, plain);
	const { log, interactive } = output;
	try {
		let config = workerConfig(preview);
		let pollStarted: number;
		const nextPoll = () => pollStarted + config.backlog_pull_interval * 1000;
		const eventContext = (count: number) => ({
			load: `${count}/${config.concurrency}`,
			showDispatch: !interactive,
		});
		const unsaved = new Map<string, ActiveRun | FinishedRun>();
		let configError: string | undefined;
		let dispatchError: string | undefined;
		let failedLaunch:
			| { taskId: string; stage: string; reason: string }
			| undefined;
		function stopDispatch(message: string) {
			dispatchError = message;
			output.error(pc.red(`${messages.dispatchStopped}. ${message}`));
		}
		function persist(run: ActiveRun | FinishedRun) {
			try {
				saveRun(run);
				unsaved.delete(run.taskId);
			} catch (error) {
				if (!unsaved.has(run.taskId))
					stopDispatch(
						`${run.taskId} (Dispatch ${run.orca.dispatchId}) — ${messages.writeError}: ${error instanceof Error ? error.message : error}`,
					);
				unsaved.set(run.taskId, run);
			}
		}
		if (config.live) {
			checkOrca();
			log(pc.green(messages.connected));
		}
		const started = messages.started(
			config.concurrency,
			config.backlog_pull_interval,
		);
		log(pc.cyan(preview ? `${messages.previewLabel} · ${started}` : started));
		const notification = workerNotifications(preview);
		const { active, history } = loadRuns({ preview });
		const unconfirmed = new Map([...active.keys()].map((id) => [id, ""]));
		function reconcileWorkers() {
			for (const [id, previous] of unconfirmed) {
				const run = active.get(id);
				if (!run) continue;
				try {
					confirmWorker(run.orca);
					unconfirmed.delete(id);
					log(
						pc.cyan(
							`${messages.restored}: ${formatRun(run, undefined, !interactive)}`,
						),
					);
				} catch (error) {
					const message =
						error instanceof Error ? error.message : String(error);
					if (message !== previous)
						output.error(pc.yellow(formatRun(run, message)));
					unconfirmed.set(id, message);
				}
			}
		}
		let lastPaused = new Map<string, PausedTask>();
		let lastQueue = "";
		function reloadConfig() {
			try {
				config = workerConfig(preview);
				return true;
			} catch (error) {
				// Keep the last valid interval and limits for monitoring only.
				const message = error instanceof Error ? error.message : String(error);
				if (message !== configError)
					output.error(pc.red(`${messages.paused} ${message}`));
				configError = message;
				return false;
			}
		}
		function readQueue() {
			// Only a board read after recovery may supply the next dispatch.
			const ready = !configError || reloadConfig();
			const statuses = readStatuses();
			const board = readTasks();
			if (ready && reloadConfig() && configError) {
				configError = undefined;
				if (!dispatchError) log(pc.green(messages.resumed));
			}
			const paused = new Map<string, PausedTask>();
			for (const [taskId, run] of history) {
				const stage = board.statusByTaskId.get(taskId);
				if (!stage) continue;
				if (!preview && run.waiting && stage !== run.stage) {
					run.waiting = false;
					persist(run);
				}
				const options = automaticStage(statuses, config.stages, stage);
				if (!options || retryRequested(run, stage)) continue;
				const reason = waitReason(run, stage, options.max_runs);
				if (!reason) continue;
				const task = { taskId, stage, reason };
				paused.set(taskId, task);
				const last = lastPaused.get(taskId);
				if (last?.stage !== stage || last.reason !== reason)
					log(pc.yellow(formatPausedTask(task)));
			}
			lastPaused = paused;
			const queue = buildQueue(statuses, board, config.stages).filter(
				(task) => !active.has(task.id) && !paused.has(task.id),
			);
			const attention = board.tasks.flatMap(({ id, title }) => {
				const task = paused.get(id);
				return task
					? [
							{
								...task,
								reason: pausedReason(task.reason),
								title: title || history.get(id)?.title,
							},
						]
					: [];
			});
			return { board, paused, queue, attention };
		}
		function updateScreen(
			{ queue, attention }: ReturnType<typeof readQueue>,
			runs: (StartingRun | ActiveRun)[] = [...active.values()],
		) {
			if (failedLaunch) {
				const { taskId, stage } = failedLaunch;
				const task = queue.find(
					(item) => item.id === taskId && item.status === stage,
				);
				if (task)
					attention = [{ ...failedLaunch, title: task.title }, ...attention];
			}
			output.update({
				runs,
				queue,
				attention,
				stageLimits: config.stageLimits,
				unconfirmed: new Set(unconfirmed.keys()),
				limit: config.concurrency,
				configError,
				dispatchError,
				nextPoll: nextPoll(),
			});
		}
		function publish(
			view: ReturnType<typeof readQueue>,
			starting?: StartingRun,
		) {
			const runs: (StartingRun | ActiveRun)[] = [...active.values()];
			if (starting) runs.push(starting);
			else updateScreen(view, runs);
			try {
				publishStatus({
					dispatchError: dispatchError ?? configError,
					unconfirmed: Object.fromEntries(unconfirmed),
					concurrency: config.concurrency,
					stageLimits: config.stageLimits,
					active: runs,
					waiting: [...view.paused.values()],
					queue: view.queue,
				});
			} catch (error) {
				if (!active.size && !unsaved.size) throw error;
				if (!dispatchError)
					stopDispatch(
						`${messages.snapshotError}: ${error instanceof Error ? error.message : error}`,
					);
				if (!starting) updateScreen(view, runs);
				return;
			}
			if (starting) updateScreen(view, runs);
		}
		function collectReports(initial: boolean) {
			let view: ReturnType<typeof readQueue> | undefined;
			for (const reports of readOutcomes(active.values())) {
				view = undefined;
				if (!reports.length) continue;
				const finished = reports.map(({ run, outcome, reportedAt }) => {
					const done = finishRun(run, outcome, reportedAt);
					persist(done);
					history.set(run.taskId, done);
					active.delete(run.taskId);
					unconfirmed.delete(run.taskId);
					return { done, count: active.size };
				});
				view = readQueue();
				try {
					if (!initial) publish(view);
				} finally {
					// Refresh the live block first, but keep results even if the status write fails.
					for (const { done, count } of finished)
						log(
							formatFinishedRun(
								done,
								view.board.statusByTaskId.get(done.taskId),
								eventContext(count),
							),
						);
				}
			}
			return view;
		}
		async function poll(initial: boolean) {
			const hint = notification();
			if (hint) log(pc.yellow(hint));
			for (const run of unsaved.values()) persist(run);
			let view = collectReports(initial);
			if (unconfirmed.size) {
				reconcileWorkers();
				view = undefined;
			}
			const alreadyPublished = view !== undefined && !initial;
			if (!view) view = readQueue();
			if (initial)
				log(
					pc.green(
						messages.boardConnected(
							interactive ? undefined : view.queue.length,
						),
					),
				);
			if (!alreadyPublished) publish(view);
			while (
				config.live &&
				!configError &&
				!dispatchError &&
				active.size < config.concurrency
			) {
				const next = nextLaunch(view.queue, active, config.live);
				if (!next) break;
				// Deliver signals queued during synchronous Orca and Backlog calls.
				await new Promise<void>((resolve) => setImmediate(resolve));
				if (stopped) return;
				const starting = {
					attemptId: crypto.randomUUID(),
					taskId: next.id,
					stage: next.status,
					agent: next.stage.agent,
					title: next.title,
					model: next.stage.model,
					effort: next.stage.effort,
					startedAt: Date.now(),
				};
				const beforeLaunch = view.queue;
				view.queue = view.queue.filter((task) => task.id !== next.id);
				publish(view, starting);
				if (dispatchError) {
					view.queue = beforeLaunch;
					updateScreen(view);
					break;
				}

				let receipt: Awaited<ReturnType<typeof dispatch>>;
				launching = true;
				try {
					receipt = await dispatch(starting, next);
				} catch (error) {
					if (!active.size) throw error;
					const cause = error instanceof Error ? (error.cause ?? error) : error;
					failedLaunch = {
						taskId: next.id,
						stage: next.status,
						reason: cause instanceof Error ? cause.message : String(cause),
					};
					stopDispatch(error instanceof Error ? error.message : String(error));
					view.queue = beforeLaunch;
					publish(view);
					break;
				} finally {
					launching = false;
				}
				const run = reserveRun(starting, receipt.orca, history.get(next.id));
				if (receipt.warning) unconfirmed.set(next.id, receipt.warning);
				history.delete(next.id);
				active.set(next.id, run);
				persist(run);
				if (receipt.warning)
					output.error(pc.yellow(formatRun(run, receipt.warning)));
				else log(formatAcceptedRun(run, next.title, eventContext(active.size)));
				publish(view);
				if (
					stopRequested ||
					dispatchError ||
					active.size === config.concurrency
				)
					break;
				// The board may have changed while Orca was starting the agent.
				view = readQueue();
				publish(view);
			}
			if (interactive) return;
			const queued = view.queue
				.map(({ id, status }) => `${id} (${status})`)
				.join(", ");
			if (queued !== lastQueue) {
				log(queued ? `${messages.queued}: ${queued}` : messages.empty);
				lastQueue = queued;
			}
		}
		let launching = false;
		let stopRequested = false;
		let stopped = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		async function tick(initial = false) {
			try {
				pollStarted = performance.now();
				await poll(initial);
				if (stopRequested) return stop();
				if (stopped) return;
				if (dispatchError && !active.size && !unsaved.size) {
					stop();
					process.exitCode = 1;
					return;
				}
				timer = setTimeout(tick, Math.max(0, nextPoll() - performance.now()));
			} catch (error) {
				// Ctrl+C can reach the synchronous CLI child before Bun delivers SIGINT here.
				setImmediate(() => {
					if (stopped) return;
					stop();
					output.error(
						pc.red(
							`${messages.stopped}. ${error instanceof Error ? error.message : error}`,
						),
					);
					process.exitCode = 1;
				});
			}
		}
		function requestStop() {
			stopRequested = true;
			// Keep the lock and status until the in-flight receipt has been handled.
			if (!launching) stop();
		}
		function stop() {
			if (stopped) return;
			stopped = true;
			clearTimeout(timer);
			if (stopRequested && !preview && active.size) {
				// Reports can arrive while we wait for the last launch receipt.
				try {
					collectReports(false);
				} catch (error) {
					output.error(
						pc.red(error instanceof Error ? error.message : String(error)),
					);
					process.exitCode = 1;
				}
			}
			output.close();
			release();
			process.off("SIGINT", requestStop);
			process.off("SIGTERM", requestStop);
			if (stopRequested && !preview)
				log(formatStopSummary(active.values(), unconfirmed));
		}
		process.on("SIGINT", requestStop);
		process.on("SIGTERM", requestStop);
		void tick(true);
	} catch (error) {
		output.close();
		release();
		throw error;
	}
}
