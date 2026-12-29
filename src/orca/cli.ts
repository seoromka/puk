import type { Launch } from "../core/queue";

const executable =
	process.env.ORCA_CLI_COMMAND ||
	(process.env.ORCA_DEV_REPO_ROOT
		? "orca-dev"
		: process.platform === "linux"
			? "orca-ide"
			: "orca");
const offline = "Запустите Orca и повторите puk worker start.";
const session = "Выполните puk worker start во встроенном терминале Orca.";

type Receipt = {
	ok: boolean;
	result?: Record<string, unknown>;
	error?: {
		code: string;
		message: string;
		data?: Record<string, unknown> & { recovery?: Record<string, unknown> };
	};
};

export class OrcaLaunchError extends Error {
	readonly ids: Record<string, string> = {};

	constructor(
		message: string,
		data?: Record<string, unknown>,
		readonly rejected = false,
	) {
		super(message);
		for (const key of [
			"runId",
			"taskId",
			"dispatchId",
			"orchestrationRequestId",
		]) {
			const id = data?.[key];
			if (validId(id)) this.ids[key] = id;
		}
	}
}

function failureMessage(error: Receipt["error"], stderr: string) {
	switch (error?.code) {
		case "runtime_access_denied":
			return "Нет доступа к Orca. Проверьте права терминала.";
		case "runtime_unavailable":
			return offline;
		case "no_active_sender_terminal":
			return session;
		default:
			return `Orca (${error?.code ?? "unknown"}): ${error?.message || stderr || "запрос отклонён"}`;
	}
}

function orca(args: string[], spec?: string) {
	const proc = Bun.spawnSync(
		[executable, ...args, "--environment", "local", "--json"],
		{
			stdin: spec === undefined ? "ignore" : Buffer.from(spec),
			// A terminal Ctrl+C must not interrupt worker-start before we save its receipt.
			detached: spec !== undefined,
		},
	);
	let response: Receipt;
	try {
		response = JSON.parse(proc.stdout.toString());
	} catch {
		throw new Error(`Orca не вернула JSON. ${proc.stderr.toString().trim()}`);
	}
	const { error, result } = response;
	if (!proc.success || !response.ok || !result) {
		const message = failureMessage(error, proc.stderr.toString().trim());
		if (spec === undefined) throw new Error(message);
		// A failed CLI call can still describe a worker Orca already accepted.
		const data = { ...result, ...error?.data?.recovery, ...error?.data };
		const rejected =
			response.ok === false &&
			!validId(data.dispatchId) &&
			(data.disposition === "not_sent" ||
				(data.disposition === undefined &&
					(data.requestSent === false ||
						data.effectsApplied === false ||
						error?.code === "runtime_access_denied" ||
						error?.code === "no_active_sender_terminal")));
		throw new OrcaLaunchError(message, data, rejected);
	}
	return result;
}

export function checkOrca() {
	if (!Bun.which(executable))
		throw new Error(
			`Не найден Orca CLI (${executable}). Проверьте установку и PATH.`,
		);
	const status = orca(["status"]);
	if ((status.app as { running?: boolean } | undefined)?.running === false)
		throw new Error(offline);
	if (!(status.runtime as { reachable?: boolean })?.reachable)
		throw new Error(offline);
	if ((status.caller as { live?: boolean } | undefined)?.live === false)
		throw new Error(session);
	const current = orca(["orchestration", "run-current"]);
	if (current.runId !== null && !validId(current.runId))
		throw new Error(session);
}

function validId(id: unknown): id is string {
	return typeof id === "string" && id.trim().length > 0;
}

export function dispatchIds(data: Record<string, unknown>) {
	const { runId, taskId, dispatchId } = data;
	if (validId(runId) && validId(taskId) && validId(dispatchId))
		return { runId, taskId, dispatchId };
}

export function launchAgent({ id: taskId, status, title, stage }: Launch) {
	const args = [
		"orchestration",
		"worker-start",
		"--worktree",
		"current",
		"--agent",
		stage.agent,
		"--task-title",
		`${taskId} - ${status} - ${title}`,
		"--spec-file",
		"-",
		"--full",
	];
	if (stage.model) args.push("--model", stage.model);
	if (stage.effort) args.push("--effort", stage.effort);
	const result = orca(args, stage.prompt.replaceAll("{{task.id}}", taskId));
	const ids = dispatchIds(result);
	if (!ids)
		throw new OrcaLaunchError(
			`Orca не вернула идентификаторы запуска ${taskId}. Проверьте запуск в Orca.`,
			result,
		);
	return ids;
}

export type Dispatch = ReturnType<typeof launchAgent>;
export type Outcome = "succeeded" | "failed";

export function confirmWorker({ dispatchId, runId, taskId }: Dispatch) {
	const result = orca([
		"orchestration",
		"worker-show",
		"--dispatch",
		dispatchId,
		"--full",
	]);
	const dispatch = result.dispatch as
		| { id?: string; runId?: string; taskId?: string; status?: string }
		| undefined;
	const observation = result.observation as
		| { status?: string; exactWorker?: boolean }
		| undefined;
	if (
		dispatch?.id !== dispatchId ||
		dispatch.runId !== runId ||
		dispatch.taskId !== taskId
	)
		throw new Error("Orca не подтвердила идентификаторы запуска.");
	if (
		dispatch.status !== "dispatched" ||
		observation?.status !== "live" ||
		observation.exactWorker !== true
	)
		throw new Error(
			"Orca не подтвердила активность агента. Ожидается worker_done.",
		);
}

function reportTime(value: unknown) {
	if (typeof value !== "string") return;
	// Orca also returns SQLite UTC timestamps without an explicit zone.
	const utc = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value)
		? `${value.replace(" ", "T")}Z`
		: value;
	const time = Date.parse(utc);
	if (Number.isFinite(time)) return time;
}

function reportedOutcome<T extends { orca: Dispatch }>(
	message: unknown,
	pending: Map<string, T>,
): { run: T; outcome: Outcome; reportedAt?: number } | undefined {
	if (!message || typeof message !== "object") return;
	if (
		!("run_id" in message) ||
		!("type" in message) ||
		message.type !== "worker_done" ||
		!("payload" in message) ||
		typeof message.payload !== "string"
	)
		return;
	let payload: {
		taskId?: unknown;
		dispatchId?: unknown;
		outcome?: unknown;
	} | null;
	try {
		payload = JSON.parse(message.payload);
	} catch {
		return;
	}
	if (!validId(payload?.dispatchId)) return;
	const run = pending.get(payload.dispatchId);
	if (
		run &&
		message.run_id === run.orca.runId &&
		payload.taskId === run.orca.taskId &&
		(payload.outcome === "succeeded" || payload.outcome === "failed")
	)
		return {
			run,
			outcome: payload.outcome,
			reportedAt:
				"created_at" in message ? reportTime(message.created_at) : undefined,
		};
}

function readInbox(runId: string, limit: number) {
	const { messages } = orca([
		"orchestration",
		"inbox",
		"--terminal",
		`run:${runId}`,
		"--limit",
		String(limit),
		"--full",
	]);
	if (!Array.isArray(messages))
		throw new Error("Orca не вернула историю сообщений.");
	return messages;
}

export function* readOutcomes<T extends { taskId: string; orca: Dispatch }>(
	runs: Iterable<T>,
) {
	for (const [runId, group] of Map.groupBy(runs, (run) => run.orca.runId)) {
		const pending = new Map(group.map((run) => [run.orca.dispatchId, run]));
		// Read coordinator history without consuming mail. Include reports already delivered to the chat.
		for (let limit = 50; ; limit *= 2) {
			let messages: unknown[];
			try {
				messages = readInbox(runId, limit);
			} catch (error) {
				const tasks = [...pending.values()]
					.map(({ taskId, orca }) => `${taskId} (Dispatch ${orca.dispatchId})`)
					.join(", ");
				throw new Error(
					`Не удалось проверить отчёты ${tasks} — ${error instanceof Error ? error.message : error}`,
					{ cause: error },
				);
			}
			const reports = [];
			for (const message of messages) {
				const report = reportedOutcome(message, pending);
				if (!report) continue;
				pending.delete(report.run.orca.dispatchId);
				reports.push(report);
			}
			// Let the worker persist and publish this page before requesting more history.
			yield reports;
			if (!pending.size || messages.length < limit) break;
		}
	}
}
