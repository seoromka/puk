import { readStatuses } from "../backlog/statuses";
import { readTasks } from "../backlog/tasks";
import { automaticStage, waitReason } from "../core/queue";
import { readConfig } from "../file-system/config";
import { readRun, requestRetry } from "../file-system/run";
import { workerStatus } from "../file-system/worker";
import { messages } from "../i18n";

export function retry(taskId: string) {
	const { stages } = readConfig();
	const statuses = readStatuses();
	const task = readTasks().tasks.find((task) => task.id === taskId);
	if (!task) throw new Error(messages.notFound);
	const stage = task.status;
	const options = automaticStage(statuses, stages, stage);
	if (!options) throw new Error(messages.notAutomatic(taskId));
	const run = readRun(taskId);
	if (
		workerStatus()?.active.some((active) => active.taskId === taskId) ||
		(run && !("finishedAt" in run))
	)
		throw new Error(messages.active(taskId));
	if (!run || !waitReason(run, stage, options.max_runs))
		throw new Error(messages.notWaiting(taskId));
	requestRetry(run, stage);
	console.log(messages.retryAllowed(taskId, stage));
}
