import { readStatuses } from "../backlog/statuses";
import { readTasks } from "../backlog/tasks";
import { automaticStage, waitReason } from "../core/queue";
import { readConfig } from "../file-system/config";
import { readRun, requestRetry } from "../file-system/run";
import { workerStatus } from "../file-system/worker";

export function retry(taskId: string) {
	const { stages } = readConfig();
	const statuses = readStatuses();
	const task = readTasks().tasks.find((task) => task.id === taskId);
	if (!task)
		throw new Error(
			`Карточка не найдена. Укажите полный номер задачи, например TASK-1.6.`,
		);
	const stage = task.status;
	const options = automaticStage(statuses, stages, stage);
	if (!options) throw new Error(`${taskId} не на автоматическом этапе.`);
	const run = readRun(taskId);
	if (
		workerStatus()?.active.some((active) => active.taskId === taskId) ||
		(run && !("finishedAt" in run))
	)
		throw new Error(`У ${taskId} уже есть активный запуск.`);
	if (!run || !waitReason(run, stage, options.max_runs))
		throw new Error(`${taskId} не ожидает ручного повтора.`);
	requestRetry(run, stage);
	console.log(
		`${taskId}  ${stage}  Разрешена одна попытка через общую очередь.`,
	);
}
