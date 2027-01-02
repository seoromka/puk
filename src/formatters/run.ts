import pc from "picocolors";
import type { PausedTask } from "../core/queue";
import type { ActiveRun, FinishedRun, StartingRun } from "../file-system/run";
import { messages } from "../i18n";

function elapsed(durationMs: number) {
	const seconds = Math.max(0, Math.floor(durationMs / 1000));
	return seconds < 60
		? `${seconds}${messages.seconds}`
		: `${Math.floor(seconds / 60)}${messages.minutes} ${seconds % 60}${messages.seconds}`;
}

type EventContext = { load: string; showDispatch: boolean };

function dispatchLabel(run: StartingRun | ActiveRun, show: boolean) {
	return show && "orca" in run ? `  Dispatch ${run.orca.dispatchId}` : "";
}

function eventDetails(run: ActiveRun, duration: string, context: EventContext) {
	return pc.gray(
		`${duration}  ${context.load}${dispatchLabel(run, context.showDispatch)}`,
	);
}

export function formatAcceptedRun(
	run: ActiveRun,
	title: string,
	context: EventContext,
) {
	const { taskId, stage, agent, startedAt } = run;
	const event = pc.cyan(
		`▶ ${taskId}  ${stage}  ${messages.inProgress}  ${title}  ${agent}`,
	);
	return `${event}  ${eventDetails(run, elapsed(Date.now() - startedAt), context)}`;
}

export function formatFinishedRun(
	run: FinishedRun,
	next: string | undefined,
	context: EventContext,
) {
	const { taskId, stage, outcome, durationMs, durationEstimated } = run;
	const move = next && next !== stage ? ` → ${next}` : "";
	const duration = `${durationEstimated ? "~" : ""}${elapsed(durationMs)}`;
	const detail = `${taskId}  ${stage}${move}  ${messages[outcome]}`;
	const event =
		outcome === "failed" ? pc.red(`✗ ${detail}`) : pc.green(`✓ ${detail}`);
	return `${event}  ${eventDetails(run, duration, context)}`;
}

export function formatRun(
	run: StartingRun | ActiveRun,
	warning?: string,
	showDispatch = true,
) {
	const { taskId, stage, agent, startedAt } = run;
	const label = warning
		? messages.unconfirmed
		: "orca" in run
			? messages.inProgress
			: messages.starting;
	const dispatch = dispatchLabel(run, showDispatch);
	return `${taskId}  ${stage}  ${label}  ${agent}  ${elapsed(Date.now() - startedAt)}${dispatch}${warning ? `  ${warning}` : ""}`;
}

export function formatPausedTask({ taskId, stage, reason }: PausedTask) {
	return `${taskId}  ${stage}  ${reason === "Max runs reached" ? messages.maxRuns : messages.waiting}`;
}
