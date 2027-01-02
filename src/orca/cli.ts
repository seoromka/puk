import type { Launch } from "../core/queue";
import { messages } from "../i18n";

const executable =
	process.env.ORCA_CLI_COMMAND ||
	(process.env.ORCA_DEV_REPO_ROOT
		? "orca-dev"
		: process.platform === "linux"
			? "orca-ide"
			: "orca");
const offline = messages.offline;
const session = messages.session;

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
			return messages.denied;
		case "runtime_unavailable":
			return offline;
		case "no_active_sender_terminal":
			return session;
		default:
			return `Orca (${error?.code ?? "unknown"}): ${error?.message || stderr || messages.rejected}`;
	}
}

function command(args: string[]) {
	return [executable, ...args, "--environment", "local", "--json"];
}

function orca(args: string[]) {
	const proc = Bun.spawnSync(command(args));
	return parseReceipt(
		proc.stdout.toString(),
		proc.stderr.toString(),
		proc.success,
		false,
	);
}

function parseReceipt(
	stdout: string,
	stderr: string,
	success: boolean,
	launch: boolean,
) {
	let response: Receipt;
	try {
		response = JSON.parse(stdout);
	} catch {
		throw new Error(`${messages.noJSON} ${stderr.trim()}`);
	}
	const { error, result } = response;
	if (!success || !response.ok || !result) {
		const message = failureMessage(error, stderr.trim());
		if (!launch) throw new Error(message);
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
	if (!Bun.which(executable)) throw new Error(messages.orcaMissing(executable));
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

export async function launchAgent({
	id: taskId,
	status,
	title,
	stage,
}: Launch) {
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
	const proc = Bun.spawn(command(args), {
		stdin: Buffer.from(stage.prompt.replaceAll("{{task.id}}", taskId)),
		stdout: "pipe",
		stderr: "pipe",
		// Ctrl+C must not interrupt worker-start before we save its receipt.
		detached: true,
	});
	const [stdout, stderr, code] = await Promise.all([
		new Response(proc.stdout).text(),
		new Response(proc.stderr).text(),
		proc.exited,
	]);
	const result = parseReceipt(stdout, stderr, code === 0, true);
	const ids = dispatchIds(result);
	if (!ids) throw new OrcaLaunchError(messages.missingIds(taskId), result);
	return ids;
}

export type Dispatch = Awaited<ReturnType<typeof launchAgent>>;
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
		throw new Error(messages.unconfirmedIds);
	if (
		dispatch.status !== "dispatched" ||
		observation?.status !== "live" ||
		observation.exactWorker !== true
	)
		throw new Error(messages.unconfirmedAgent);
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
	const { messages: inbox } = orca([
		"orchestration",
		"inbox",
		"--terminal",
		`run:${runId}`,
		"--limit",
		String(limit),
		"--full",
	]);
	if (!Array.isArray(inbox)) throw new Error(messages.noHistory);
	return inbox;
}

export function* readOutcomes<T extends { taskId: string; orca: Dispatch }>(
	runs: Iterable<T>,
) {
	for (const [runId, group] of Map.groupBy(runs, (run) => run.orca.runId)) {
		const pending = new Map(group.map((run) => [run.orca.dispatchId, run]));
		// Read coordinator history without consuming mail. Include reports already delivered to the chat.
		for (let limit = 50; ; limit *= 2) {
			let page: unknown[];
			try {
				page = readInbox(runId, limit);
			} catch (error) {
				const tasks = [...pending.values()]
					.map(({ taskId, orca }) => `${taskId} (Dispatch ${orca.dispatchId})`)
					.join(", ");
				throw new Error(
					`${messages.reports(tasks)} — ${error instanceof Error ? error.message : error}`,
					{ cause: error },
				);
			}
			const reports = [];
			for (const message of page) {
				const report = reportedOutcome(message, pending);
				if (!report) continue;
				pending.delete(report.run.orca.dispatchId);
				reports.push(report);
			}
			// Let the worker persist and publish this page before requesting more history.
			yield reports;
			if (!pending.size || page.length < limit) break;
		}
	}
}
