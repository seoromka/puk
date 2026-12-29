import type { Task } from "../backlog/tasks";
import type { Stage } from "../file-system/config";
import type { FinishedRun } from "../file-system/run";

export type PausedTask = {
	taskId: string;
	stage: string;
	reason: "Waiting for retry" | "Max runs reached";
};

export function automaticStage(
	statuses: string[],
	stages: ReadonlyMap<string, { human: boolean; max_runs?: number }>,
	stage: string,
) {
	if (!statuses.includes(stage) || stage === statuses.at(-1)) return;
	const options = stages.get(stage);
	if (options && !options.human) return options;
}

export function waitReason(
	run: FinishedRun,
	stage: string,
	maxRuns?: number,
): PausedTask["reason"] | undefined {
	if (run.waiting && run.stage === stage) return "Waiting for retry";
	if (maxRuns !== undefined && (run.runsByStage[stage] ?? 0) >= maxRuns)
		return "Max runs reached";
}

const priorities = { high: 3, medium: 2, low: 1, none: 0 };

export function buildQueue(
	statuses: string[],
	{
		tasks,
		statusByTaskId,
	}: { tasks: Task[]; statusByTaskId: Map<string, string> },
	stages: Map<string, { human: boolean }>,
) {
	const final = statuses.at(-1);
	const rank = new Map(
		statuses.slice(0, -1).map((name, index) => [name, index]),
	);
	return (
		tasks
			.filter(
				(task) =>
					rank.has(task.status) &&
					stages.get(task.status)?.human === false &&
					!task.isBlocked &&
					task.dependencies.every((id) => statusByTaskId.get(id) === final),
			)
			// Stable sort preserves Backlog.md's ordinal order for equal priorities.
			.sort(
				(a, b) =>
					(rank.get(b.status) ?? 0) - (rank.get(a.status) ?? 0) ||
					priorities[b.priority ?? "none"] - priorities[a.priority ?? "none"],
			)
			.map(({ id, status, title }) => ({ id, status, title }))
	);
}

// Count the launch stage even if the card has already moved on the board.
export function nextLaunch(
	queue: ReturnType<typeof buildQueue>,
	active: ReadonlyMap<string, { stage: string }>,
	{ concurrency, stages }: { concurrency: number; stages: Map<string, Stage> },
) {
	if (active.size >= concurrency) return;
	const counts = new Map<string, number>();
	for (const { stage } of active.values())
		counts.set(stage, (counts.get(stage) ?? 0) + 1);
	for (const { id, status, title } of queue) {
		if (active.has(id)) continue;
		const stage = stages.get(status);
		if (!stage || stage.human) continue;
		const count = counts.get(status) ?? 0;
		if (count >= (stage.concurrency ?? concurrency)) continue;
		return { id, status, title, stage };
	}
}

export type Launch = NonNullable<ReturnType<typeof nextLaunch>>;
