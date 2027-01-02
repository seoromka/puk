import { Command } from "commander";
import pc from "picocolors";
import { version } from "../package.json";
import { init } from "./commands/init";
import { retry } from "./commands/retry";
import { status } from "./commands/status";
import { upgrade } from "./commands/upgrade";
import { startWorker } from "./commands/worker";
import { isRussian, messages } from "./i18n";
import { localizeCommander } from "./i18n/commander";
import { refreshLatest } from "./updates";

const program = new Command()
	.name("puk")
	.version(version, "--version", messages.version)
	.description(messages.description);

if (isRussian) localizeCommander(program);

program.command("init").description(messages.init).action(init);
program.command("status").description(messages.status).action(status);
program.command("retry <task-id>").description(messages.retry).action(retry);
program
	.command("upgrade")
	.alias("update")
	.description(messages.upgrade)
	.option("--check", messages.check)
	.action(upgrade);
program
	.command("worker")
	.description(messages.worker)
	.command("start")
	.option("--preview", messages.preview)
	.option("--plain", messages.plain)
	.description(messages.start)
	.action(startWorker);
try {
	if (process.argv[2] === "--refresh-latest") refreshLatest();
	else program.parse();
} catch (error) {
	console.error(
		pc.red("puk:"),
		error instanceof Error ? error.message : String(error),
	);
	process.exitCode = 1;
}
