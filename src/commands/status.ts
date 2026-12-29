import { workerStatus } from "../file-system/worker";
import { formatPausedTask, formatRun } from "../formatters/run";

export function status() {
	const state = workerStatus();
	if (!state) return console.log("Worker: stopped");
	console.log("Worker: running");
	if (state.dispatchError)
		console.log(`Выдача остановлена: ${state.dispatchError}`);
	console.log(`Concurrency: ${state.active.length}/${state.concurrency}`);
	for (const { stage, concurrency } of state.stageLimits) {
		const count = state.active.filter((run) => run.stage === stage).length;
		console.log(`${stage}: ${count}/${concurrency}`);
	}
	for (const run of state.active)
		console.log(formatRun(run, state.unconfirmed?.[run.taskId]));
	for (const run of state.waiting ?? []) console.log(formatPausedTask(run));
	if (!state.queue.length && !state.waiting?.length)
		console.log("Очередь пуста");
	for (const task of state.queue)
		console.log(`${task.id}  ${task.status}  Queued`);
}
