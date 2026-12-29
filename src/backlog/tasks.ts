import { messages } from "../i18n";
import { backlogJSON } from "./cli";

export type Task = {
	id: string;
	title: string;
	status: string;
	priority: "high" | "medium" | "low" | null;
	dependencies: string[];
	isBlocked: boolean;
};

function listTasks(...options: string[]): Task[] {
	const tasks = backlogJSON("task", "list", ...options)?.tasks;
	if (!Array.isArray(tasks)) throw new Error(messages.tasks);
	return tasks;
}

export function readTasks() {
	const tasks = listTasks("--sort", "ordinal");
	const statusByTaskId = new Map(tasks.map((task) => [task.id, task.status]));
	const needsHistory = tasks.some(
		(task) =>
			!task.isBlocked &&
			task.dependencies.some((id) => !statusByTaskId.has(id)),
	);
	if (needsHistory) {
		for (const task of listTasks("--completed")) {
			if (!statusByTaskId.has(task.id))
				statusByTaskId.set(task.id, task.status);
		}
	}
	return { tasks, statusByTaskId };
}
