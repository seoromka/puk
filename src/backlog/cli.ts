import { messages } from "../i18n";

export function backlogJSON(...args: string[]) {
	if (!Bun.which("backlog")) throw new Error(messages.backlogMissing);
	try {
		const result = Bun.spawnSync(["backlog", ...args, "--json"]);
		if (!result.success) throw new Error(result.stderr.toString().trim());
		return JSON.parse(result.stdout.toString());
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		throw new Error(
			detail ? `${messages.backlogError}: ${detail}` : messages.backlogError,
			{ cause: error },
		);
	}
}
