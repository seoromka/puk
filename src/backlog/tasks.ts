export type Task = {
	id: string;
	title: string;
	status: string;
	priority: "high" | "medium" | "low" | null;
	dependencies: string[];
	isBlocked: boolean;
};

function listTasks(...options: string[]): Task[] {
	const result = Bun.spawnSync([
		"backlog",
		"task",
		"list",
		...options,
		"--json",
	]);
	if (!result.success) throw new Error(result.stderr.toString().trim());
	const { tasks } = JSON.parse(result.stdout.toString());
	if (!Array.isArray(tasks))
		throw new Error("Backlog.md не вернул список задач.");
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
