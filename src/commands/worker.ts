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
	formatFinishedRun,
	formatPausedTask,
	formatRun,
} from "../formatters/run";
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

function log(message: string) {
	console.log(pc.dim(new Date().toTimeString().slice(0, 8)), pc.green(message));
}

function dispatch(starting: StartingRun, launch: Launch) {
	markStarting(starting);
	try {
		return { orca: launchAgent(launch) };
	} catch (error) {
		if (error instanceof OrcaLaunchError) {
			if (error.rejected) clearStarting(starting);
			else if (Object.keys(error.ids).length) {
				recordLaunchIds(starting, error.ids);
				const orca = dispatchIds(error.ids);
				if (orca) return { orca, warning: error.message };
			}
		}
		throw new Error(
			`${starting.taskId} (${starting.stage}), ${starting.agent} — ${error instanceof Error ? error.message : error}`,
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

export function startWorker({ preview = false }: { preview?: boolean }) {
	if (!existsSync(configPath)) throw new Error(messages.noConfig(configPath));
	const release = claimWorker();
	try {
		let config = workerConfig(preview);
		const unsaved = new Map<string, ActiveRun | FinishedRun>();
		let configError: string | undefined;
		let dispatchError: string | undefined;
		function stopDispatch(message: string) {
			dispatchError = message;
			console.error(pc.red(`${messages.dispatchStopped}.`), message);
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
			log(messages.connected);
		}
		log(messages.started(config.concurrency, config.backlog_pull_interval));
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
					log(`${messages.restored}: ${formatRun(run)}`);
				} catch (error) {
					const message =
						error instanceof Error ? error.message : String(error);
					if (message !== previous)
						console.error(pc.yellow(formatRun(run, message)));
					unconfirmed.set(id, message);
				}
			}
		}
		let lastPaused = new Map<string, PausedTask>();
		let lastProgress = Date.now();
		let lastQueue = "";
		function reloadConfig() {
			try {
				config = workerConfig(preview);
			} catch (error) {
				// Keep the last valid interval and limits for monitoring only.
				const message = error instanceof Error ? error.message : String(error);
				if (message !== configError)
					console.error(pc.red(messages.paused), message);
				configError = message;
				return;
			}
			if (configError && !dispatchError) log(messages.resumed);
			configError = undefined;
		}
		function readQueue() {
			// Only a board read after recovery may supply the next dispatch.
			if (configError) reloadConfig();
			const statuses = readStatuses();
			const board = readTasks();
			if (!configError) reloadConfig();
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
					log(formatPausedTask(task));
			}
			lastPaused = paused;
			const queue = buildQueue(statuses, board, config.stages).filter(
				(task) => !active.has(task.id) && !paused.has(task.id),
			);
			return { board, paused, queue };
		}
		function publish(
			{ paused, queue }: ReturnType<typeof readQueue>,
			starting?: StartingRun,
		) {
			const runs: (StartingRun | ActiveRun)[] = [...active.values()];
			if (starting) runs.push(starting);
			try {
				publishStatus({
					dispatchError: dispatchError ?? configError,
					unconfirmed: Object.fromEntries(unconfirmed),
					concurrency: config.concurrency,
					stageLimits: config.stageLimits,
					active: runs,
					waiting: [...paused.values()],
					queue,
				});
			} catch (error) {
				if (!active.size && !unsaved.size) throw error;
				if (!dispatchError)
					stopDispatch(
						`${messages.snapshotError}: ${error instanceof Error ? error.message : error}`,
					);
			}
		}
		async function poll(initial: boolean) {
			const hint = notification();
			if (hint) log(hint);
			for (const run of unsaved.values()) persist(run);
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
				for (const { done, count } of finished)
					log(
						formatFinishedRun(
							done,
							view.board.statusByTaskId.get(done.taskId),
							`${count}/${config.concurrency}`,
						),
					);
				if (!initial) publish(view);
			}
			if (unconfirmed.size) {
				reconcileWorkers();
				view = undefined;
			}
			const alreadyPublished = view !== undefined && !initial;
			if (!view) view = readQueue();
			if (initial) log(messages.boardConnected(view.queue.length));
			if (!alreadyPublished) publish(view);
			if (Date.now() - lastProgress >= 60000) {
				for (const run of active.values())
					log(
						`${formatRun(run, unconfirmed.get(run.taskId))}  ${active.size}/${config.concurrency}`,
					);
				lastProgress = Date.now();
			}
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
					startedAt: Date.now(),
				};
				const beforeLaunch = view.queue;
				view.queue = view.queue.filter((task) => task.id !== next.id);
				publish(view, starting);
				if (dispatchError) {
					view.queue = beforeLaunch;
					break;
				}
				log(`${formatRun(starting)}  ${active.size + 1}/${config.concurrency}`);
				let receipt: ReturnType<typeof dispatch>;
				try {
					receipt = dispatch(starting, next);
				} catch (error) {
					if (!active.size) throw error;
					stopDispatch(error instanceof Error ? error.message : String(error));
					view.queue = beforeLaunch;
					publish(view);
					break;
				}
				const run = reserveRun(starting, receipt.orca, history.get(next.id));
				if (receipt.warning) unconfirmed.set(next.id, receipt.warning);
				history.delete(next.id);
				active.set(next.id, run);
				persist(run);
				log(
					`${formatRun(run, receipt.warning)}  ${active.size}/${config.concurrency}`,
				);
				publish(view);
				if (dispatchError || active.size === config.concurrency) break;
				// The board may have changed while Orca was starting the agent.
				view = readQueue();
				publish(view);
			}
			const queued = view.queue
				.map(({ id, status }) => `${id} (${status})`)
				.join(", ");
			if (queued !== lastQueue) {
				log(queued ? `${messages.queued}: ${queued}` : messages.empty);
				lastQueue = queued;
			}
		}
		let stopped = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		async function tick(initial = false) {
			try {
				const start = performance.now();
				await poll(initial);
				if (stopped) return;
				if (dispatchError && !active.size && !unsaved.size) {
					stop();
					process.exitCode = 1;
					return;
				}
				const elapsed = performance.now() - start;
				timer = setTimeout(
					tick,
					Math.max(0, config.backlog_pull_interval * 1000 - elapsed),
				);
			} catch (error) {
				// Ctrl+C can reach the synchronous CLI child before Bun delivers SIGINT here.
				setImmediate(() => {
					if (stopped) return;
					stop();
					console.error(
						pc.red(`${messages.stopped}.`),
						error instanceof Error ? error.message : error,
					);
					process.exitCode = 1;
				});
			}
		}
		function stop() {
			if (stopped) return;
			stopped = true;
			clearTimeout(timer);
			release();
		}
		process.once("SIGINT", stop);
		process.once("SIGTERM", stop);
		void tick(true);
	} catch (error) {
		release();
		throw error;
	}
}
