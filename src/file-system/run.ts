import {
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { messages } from "../i18n";
import { type Dispatch, dispatchIds, type Outcome } from "../orca/cli";
import { configDir } from "./config";

export type StartingRun = {
	attemptId?: string;
	taskId: string;
	stage: string;
	agent: string;
	title?: string;
	model?: string;
	effort?: string;
	startedAt: number;
};

export type ActiveRun = StartingRun & {
	orca: Dispatch;
	runsByStage: Record<string, number>;
};

export type FinishedRun = ActiveRun & {
	outcome: Outcome;
	durationMs: number;
	durationEstimated?: boolean;
	finishedAt: number;
	waiting: boolean;
};

const directory = join(configDir, "state");
const workerDir = join(directory, "worker");

export function reserveRun(
	starting: StartingRun,
	orca: Dispatch,
	previous?: FinishedRun,
): ActiveRun {
	const counts = previous?.runsByStage;
	const { stage } = starting;
	const count = counts && Object.hasOwn(counts, stage) ? counts[stage] : 0;
	return {
		...starting,
		orca,
		runsByStage: { ...counts, [stage]: (count ?? 0) + 1 },
	};
}

// Keep the previous attempt intact until Orca returns a complete receipt.
export function markStarting(run: StartingRun) {
	writeFileSync(join(workerDir, `${run.taskId}.pending`), JSON.stringify(run), {
		flag: "wx",
	});
}

export function recordLaunchIds(run: StartingRun, ids: Record<string, string>) {
	const path = join(workerDir, `${run.taskId}.pending`);
	writeFileSync(`${path}.tmp`, JSON.stringify({ ...run, orca: ids }));
	renameSync(`${path}.tmp`, path);
}

type PendingRun = StartingRun & { orca?: Partial<Dispatch> };

function matchesAttempt(run: PendingRun, marker: PendingRun) {
	return (
		run.attemptId === marker.attemptId &&
		run.taskId === marker.taskId &&
		run.startedAt === marker.startedAt &&
		run.stage === marker.stage &&
		run.agent === marker.agent &&
		(["runId", "taskId", "dispatchId"] as const).every(
			(key) =>
				marker.orca?.[key] === undefined ||
				marker.orca[key] === run.orca?.[key],
		)
	);
}

export function clearStarting(run: PendingRun) {
	const path = join(workerDir, `${run.taskId}.pending`);
	const contents = readFile(path);
	if (contents === undefined) return;
	if (!matchesAttempt(run, parseState(path, contents)))
		throw new Error(messages.mismatch(run.taskId, path));
	rmSync(path);
}

function readFile(path: string) {
	try {
		return readFileSync(path, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
	}
}

function parseState(path: string, contents: string) {
	try {
		const value = JSON.parse(contents);
		if (value && typeof value === "object" && !Array.isArray(value))
			return value;
	} catch {
		// Include the affected task even when the JSON parser cannot read its ID.
	}
	throw new Error(messages.corrupt(path));
}

function validCompletion(run: StartingRun & Partial<FinishedRun>) {
	if (!("finishedAt" in run))
		return !(
			"outcome" in run ||
			"waiting" in run ||
			"durationMs" in run ||
			"durationEstimated" in run
		);
	return (
		typeof run.finishedAt === "number" &&
		Number.isSafeInteger(run.finishedAt) &&
		run.finishedAt >= run.startedAt &&
		(run.outcome === "succeeded" || run.outcome === "failed") &&
		typeof run.waiting === "boolean" &&
		(run.durationEstimated === undefined ||
			typeof run.durationEstimated === "boolean") &&
		run.durationMs === run.finishedAt - run.startedAt
	);
}

function validCounts(counts: unknown, stage: string) {
	return (
		typeof counts === "object" &&
		counts !== null &&
		!Array.isArray(counts) &&
		Object.hasOwn(counts, stage) &&
		Object.entries(counts).every(
			([name, count]) =>
				name.trim() && Number.isSafeInteger(count) && count > 0,
		)
	);
}

export function readRun(taskId: string): ActiveRun | FinishedRun | undefined {
	const path = join(directory, `${taskId}.json`);
	const contents = readFile(path);
	if (contents === undefined) return;
	if (!contents.trim()) throw new Error(messages.emptyFile(path));
	const run = parseState(path, contents);
	if (
		run?.taskId !== taskId ||
		!Number.isSafeInteger(run.startedAt) ||
		run.startedAt < 0 ||
		![
			run.stage,
			run.agent,
			run.orca?.runId,
			run.orca?.taskId,
			run.orca?.dispatchId,
		].every((value) => typeof value === "string" && value.trim()) ||
		!validCompletion(run) ||
		(("runsByStage" in run || "attemptId" in run) &&
			!validCounts(run.runsByStage, run.stage))
	)
		throw new Error(messages.invalidRun(path));
	// Older records only identify the most recent attempt.
	run.runsByStage ??= { [run.stage]: 1 };
	return run;
}

// Only the worker writes the run record. A concurrent retry cannot overwrite
// a newer dispatch, and repeated requests for the same attempt do not stack.
function retryPath(taskId: string) {
	return join(workerDir, `${taskId}.retry`);
}

export function requestRetry(run: FinishedRun, stage: string) {
	const path = retryPath(run.taskId);
	const temp = `${path}.${process.pid}.tmp`;
	writeFileSync(
		temp,
		JSON.stringify({ dispatchId: run.orca.dispatchId, stage }),
	);
	renameSync(temp, path);
}

export function retryRequested(run: FinishedRun, stage: string) {
	const contents = readFile(retryPath(run.taskId));
	if (!contents) return false;
	const request = JSON.parse(contents);
	return request.dispatchId === run.orca.dispatchId && request.stage === stage;
}

export function saveRun(run: ActiveRun | FinishedRun) {
	const file = join(directory, `${run.taskId}.json`);
	writeFileSync(`${file}.tmp`, JSON.stringify(run, null, 2));
	renameSync(`${file}.tmp`, file);
	clearStarting(run);
	// A board snapshot can predate the request. Only a new dispatch consumes it.
	if (!("finishedAt" in run)) rmSync(retryPath(run.taskId), { force: true });
}

function recoverPending(taskId: string, path: string) {
	const run = readRun(taskId);
	const marker = parseState(path, readFileSync(path, "utf8"));
	// A crash can leave the marker just after the atomic run-file rename.
	if (run && matchesAttempt(run, marker)) {
		rmSync(path);
		return;
	}
	// Before the rename the JSON can only describe a previous, finished attempt.
	const orca = dispatchIds(marker.orca ?? {});
	const { attemptId, stage, agent, startedAt, title, model, effort } = marker;
	if (
		orca &&
		marker.taskId === taskId &&
		[attemptId, stage, agent].every(
			(value) => typeof value === "string" && value.trim(),
		) &&
		Number.isSafeInteger(startedAt) &&
		startedAt >= 0 &&
		(!run ||
			("finishedAt" in run &&
				run.attemptId !== attemptId &&
				run.finishedAt <= startedAt &&
				run.orca.dispatchId !== orca.dispatchId))
	) {
		saveRun(
			reserveRun(
				{ taskId, attemptId, stage, agent, startedAt, title, model, effort },
				orca,
				run,
			),
		);
		return;
	}
	const ids = marker.orca ? ` ${JSON.stringify(marker.orca)}` : "";
	throw new Error(messages.unconfirmedRun(taskId, path, ids));
}

export function loadRuns({ preview }: { preview: boolean }) {
	if (!preview) {
		for (const name of readdirSync(workerDir)) {
			if (!name.endsWith(".pending")) continue;
			recoverPending(name.slice(0, -".pending".length), join(workerDir, name));
		}
	}
	const history = new Map<string, FinishedRun>();
	const active = new Map<string, ActiveRun>();
	for (const name of readdirSync(directory)) {
		if (!name.endsWith(".json")) continue;
		const run = readRun(name.slice(0, -5));
		if (!run) continue;
		if ("finishedAt" in run) history.set(run.taskId, run);
		else if (!preview) active.set(run.taskId, run);
	}
	return { active, history };
}
