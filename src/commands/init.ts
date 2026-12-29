import {
	appendFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import { readStatuses } from "../backlog/statuses";
import {
	configDir,
	configPath,
	defaults,
	readConfig,
} from "../file-system/config";

export function init() {
	const statuses = readStatuses();
	mkdirSync(join(configDir, "prompts"), { recursive: true });
	mkdirSync(join(configDir, "state"), { recursive: true });
	const ignore = join(configDir, ".gitignore");
	const rules = existsSync(ignore) ? readFileSync(ignore, "utf8") : "";
	if (!rules.split(/\r?\n/).includes("/state/")) {
		const newline = rules && !rules.endsWith("\n") ? "\n" : "";
		appendFileSync(ignore, `${newline}/state/\n`);
	}
	if (existsSync(configPath)) {
		const { stages } = readConfig();
		const automatic = statuses
			.slice(0, -1)
			.filter((name) => stages.get(name)?.human === false);
		console.log(
			`Настройки ${configPath} проверены. Автоматических этапов на доске: ${automatic.length}.`,
		);
		return;
	}
	const stages = new Map(statuses.map((status) => [status, { human: true }]));
	writeFileSync(configPath, stringify({ ...defaults, stages }), { flag: "wx" });
	console.log(`Создан файл ${configPath}. Все этапы ручные.`);
}
