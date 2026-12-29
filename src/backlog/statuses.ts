import { messages } from "../i18n";
import { backlogJSON } from "./cli";

export function readStatuses(): string[] {
	const statuses: unknown = backlogJSON("statistics", "--section", "summary")
		?.scope?.statuses;
	if (
		!Array.isArray(statuses) ||
		!statuses.length ||
		!statuses.every((s) => typeof s === "string" && s.trim())
	) {
		throw new Error(messages.statuses);
	}
	return statuses;
}
