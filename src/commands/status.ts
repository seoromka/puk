import { workerStatus } from "../file-system/worker";
import { formatPausedTask, formatRun } from "../formatters/run";
import { messages } from "../i18n";
import { checkForUpdates, updateHint } from "../updates";

export function status() {
	checkForUpdates();
	const hint = updateHint();
	if (hint) console.log(hint);
	const state = workerStatus();
	if (!state) return console.log(messages.stopped);
	console.log(
		state.version
			? `${messages.running} (puk ${state.version})`
			: messages.running,
	);
	if (state.dispatchError)
		console.log(`${messages.dispatchStopped}: ${state.dispatchError}`);
	console.log(
		`${messages.concurrency}: ${state.active.length}/${state.concurrency}`,
	);
	for (const { stage, concurrency } of state.stageLimits) {
		const count = state.active.filter((run) => run.stage === stage).length;
		console.log(`${stage}: ${count}/${concurrency}`);
	}
	for (const run of state.active)
		console.log(formatRun(run, state.unconfirmed?.[run.taskId]));
	for (const run of state.waiting ?? []) console.log(formatPausedTask(run));
	if (!state.queue.length && !state.waiting?.length)
		console.log(messages.empty);
	for (const task of state.queue)
		console.log(`${task.id}  ${task.status}  ${messages.queued}`);
}
