import { Command } from "commander";
import pc from "picocolors";
import { version } from "../package.json";
import { init } from "./commands/init";
import { retry } from "./commands/retry";
import { status } from "./commands/status";
import { startWorker } from "./commands/worker";

const program = new Command()
	.name("puk")
	.version(version, "--version", "Показать версию puk")
	.description("Запуск агентов Orca по статусам задач Backlog.md");

program
	.command("init")
	.description("Подготовить настройки проекта в .puk/")
	.action(init);
program
	.command("status")
	.description("Показать состояние воркера и очередь")
	.action(status);
program
	.command("retry <task-id>")
	.description("Разрешить одну повторную попытку по полному номеру задачи")
	.action(retry);
program
	.command("worker")
	.description("Воркер проекта")
	.command("start")
	.option(
		"--preview",
		"Показать очередь без подключения к Orca и запуска агентов",
	)
	.description("Следить за очередью задач Backlog.md")
	.action(startWorker);
try {
	program.parse();
} catch (error) {
	console.error(
		pc.red("puk:"),
		error instanceof Error ? error.message : String(error),
	);
	process.exitCode = 1;
}
