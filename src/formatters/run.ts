import type { PausedTask } from "../core/queue";
import type { ActiveRun, FinishedRun, StartingRun } from "../file-system/run";

function elapsed(durationMs: number) {
	const seconds = Math.max(0, Math.floor(durationMs / 1000));
	return seconds < 60
		? `${seconds}s`
		: `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export function formatFinishedRun(
	{ taskId, stage, outcome, durationMs, durationEstimated, orca }: FinishedRun,
	next: string | undefined,
	load: string,
) {
	return `${taskId}  ${stage} → ${next ?? "вне доски"}  ${outcome}  ${durationEstimated ? "~" : ""}${elapsed(durationMs)}  ${load}  Dispatch ${orca.dispatchId}`;
}

export function formatRun(run: StartingRun | ActiveRun, warning?: string) {
	const { taskId, stage, agent, startedAt } = run;
	const label = warning
		? "Unconfirmed"
		: "orca" in run
			? "Running"
			: "Starting";
	const dispatch = "orca" in run ? `  Dispatch ${run.orca.dispatchId}` : "";
	return `${taskId}  ${stage}  ${label}  ${agent}  ${elapsed(Date.now() - startedAt)}${dispatch}${warning ? `  ${warning}` : ""}`;
}

export function formatPausedTask({ taskId, stage, reason }: PausedTask) {
	return `${taskId}  ${stage}  ${reason ?? "Waiting for retry"}`;
}
