export function readStatuses(): string[] {
	const result = Bun.spawnSync([
		"backlog",
		"statistics",
		"--section",
		"summary",
		"--json",
	]);
	if (!result.success) throw new Error(result.stderr.toString().trim());
	const statuses: unknown = JSON.parse(result.stdout.toString()).scope
		?.statuses;
	if (
		!Array.isArray(statuses) ||
		!statuses.length ||
		!statuses.every((s) => typeof s === "string" && s.trim())
	) {
		throw new Error("Backlog.md не вернул список статусов проекта.");
	}
	return statuses;
}
