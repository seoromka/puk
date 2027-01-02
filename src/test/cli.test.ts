import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { version } from "../../package.json";
import { bin, run, testProjects } from "./project";

const { temp, board } = testProjects();

test("installed puk prints the project version outside a project with only puk on PATH", () => {
	const result = run(temp, ["puk", "--version"], bin);
	expect(result.code, result.err).toBe(0);
	expect(result.out).toBe(`${version}\n`);
	expect(result.err).toBe("");
});

test("installed puk shows help outside a project without Bun on PATH", () => {
	const help = run(temp, ["puk", "--help"], bin);
	expect(help.code, help.err).toBe(0);
	expect(help.out).toContain("Usage: puk");
	expect(help.out).toContain("--version");
	expect(help.out).toContain("init");
});

test("help uses LC_ALL, LC_MESSAGES and LANG in order, preserving commands and flags", () => {
	for (const [locale, usage, preview] of [
		[
			{ LC_ALL: "ru_RU.UTF-8", LC_MESSAGES: "en" },
			"Использование",
			"Показать очередь",
		],
		[
			{ LC_ALL: "", LC_MESSAGES: "en-GB", LANG: "ru" },
			"Usage",
			"Preview the queue",
		],
		[
			{ LC_ALL: "", LC_MESSAGES: "", LANG: "ru-RU" },
			"Использование",
			"Показать очередь",
		],
		[{ LC_ALL: "C" }, "Usage", "Preview the queue"],
	] as const) {
		const help = run(temp, ["puk", "worker", "start", "--help"], bin, locale);
		expect(help.code, help.err).toBe(0);
		expect(help.out).toContain(`${usage}: puk worker start`);
		expect(help.out).toContain("--preview");
		expect(help.out).toContain("--plain");
		expect(help.out).toContain(
			usage === "Usage" ? "line by line" : "построчно",
		);
		expect(help.out).toContain(preview);
	}
	const root = run(temp, ["puk", "--help"], bin, { LC_ALL: "ru" });
	expect(root.out).toContain("Команды:");
	expect(root.out).toContain("Показать справку");
	expect(root.out).not.toMatch(
		/Usage|Options|Commands|display help|\[options\]|\[command\]/,
	);
});

function pukInit(cwd: string, LC_ALL = "en") {
	return run(cwd, ["puk", "init"], [bin, cwd, process.env.PATH].join(":"), {
		LC_ALL,
	});
}

test("init creates a manual stage for each board status without invoking Orca", () => {
	const cwd = board();
	writeFileSync(join(cwd, "orca"), "#!/bin/sh\ntouch orca-called\nexit 1\n", {
		mode: 0o755,
	});
	const result = pukInit(cwd);
	expect(result.code, result.err).toBe(0);
	expect(existsSync(join(cwd, "orca-called"))).toBe(false);
	const config = readFileSync(join(cwd, ".puk/puk.yml"), "utf8");
	expect(parse(config)).toEqual({
		backlog_pull_interval: 5,
		concurrency: 1,
		stages: {
			"To Do": { human: true },
			"In Progress": { human: true },
			Done: { human: true },
		},
	});
});

test("Git ignores only local state and can track config and prompts", () => {
	const cwd = board();
	expect(run(cwd, ["git", "init", "-q"]).code).toBe(0);
	const init = pukInit(cwd);
	expect(init.code, init.err).toBe(0);
	writeFileSync(join(cwd, ".puk/prompts/coding.md"), "Изучи {{task.id}}");
	writeFileSync(join(cwd, ".puk/state/TASK-123.json"), "{}");
	const ignored = run(cwd, [
		"git",
		"check-ignore",
		".puk/puk.yml",
		".puk/.gitignore",
		".puk/prompts/coding.md",
		".puk/state/TASK-123.json",
	]);
	expect(ignored.out.trim()).toBe(".puk/state/TASK-123.json");
	expect(readFileSync(join(cwd, ".puk/.gitignore"), "utf8").trim()).toBe(
		"/state/",
	);
});

const example = `backlog_pull_interval: 5
concurrency: 1

stages:
  To Do:
    human: true

  Coding:
    agent: codex
    model: gpt-5.5
    effort: high
    concurrency: 1
    max_runs: 5
    prompt_file: prompts/coding.md

  Code Review:
    agent: codex
    concurrency: 2
    prompt_file: prompts/review.md

  Human Review:
    human: true

  Commit:
    agent: codex
    prompt: |
      Изучи задачу {{task.id}} в Backlog.md.
      Закоммить изменения по задаче.
      Переведи задачу в Done.
`;

function configuredBoard(config: string) {
	const cwd = board();
	const result = pukInit(cwd);
	expect(result.code, result.err).toBe(0);
	writeFileSync(join(cwd, ".puk/puk.yml"), config);
	return cwd;
}

test("repeated init checks doc-2 inline and file prompts without rewriting the project", () => {
	const cwd = configuredBoard(example);
	const coding = join(cwd, ".puk/prompts/coding.md");
	writeFileSync(coding, "Выполни {{task.id}}");
	writeFileSync(join(cwd, ".puk/prompts/review.md"), "Проверь {{task.id}}");
	const checked = pukInit(cwd);
	expect(checked.code, checked.err).toBe(0);
	expect(checked.out).toContain("Automatic stages on the board: 0");
	expect(readFileSync(join(cwd, ".puk/puk.yml"), "utf8")).toBe(example);
	expect(readFileSync(coding, "utf8")).toBe("Выполни {{task.id}}");
});

test("a missing prompt identifies the stage, config and relative file", () => {
	const cwd = configuredBoard(example);
	const result = pukInit(cwd);
	expect(result.code).toBe(1);
	expect(result.err).toContain(".puk/puk.yml");
	expect(result.err).toContain("Coding");
	expect(result.err).toContain(".puk/prompts/coding.md");
	expect(result.err).not.toContain("$bunfs");
});

test("invalid settings identify the offending field without replacing the input", () => {
	const cwd = configuredBoard("stages: {}");
	for (const [yaml, field] of [
		["stages: [", ".puk/puk.yml"],
		["stages: []", "stages"],
		["concurrency: 0\nstages: {}", "concurrency"],
		["backlog_pull_interval: -1\nstages: {}", "backlog_pull_interval"],
		["stages: {Coding: {human: yes}}", "human"],
		["stages: {Coding: {agent: codex, prompt: ' '}}", "prompt"],
		[
			"stages: {Coding: {agent: codex, prompt: text, prompt_file: oops}}",
			"prompt_file",
		],
		[
			"stages: {Coding: {agent: codex, prompt: text, max_runs: 1.5}}",
			"max_runs",
		],
		["stages: {Coding: {prompt: text}}", "agent"],
	] as const) {
		const file = join(cwd, ".puk/puk.yml");
		writeFileSync(file, yaml);
		const result = pukInit(cwd);
		expect(result.code, yaml).toBe(1);
		expect(result.err).toContain(field);
		expect(readFileSync(file, "utf8")).toBe(yaml);
	}
});

test("init preserves existing ignore rules and adds the state directory once", () => {
	const cwd = configuredBoard("stages: {}");
	const file = join(cwd, ".puk/.gitignore");
	writeFileSync(file, "local.txt");
	expect(pukInit(cwd).code).toBe(0);
	expect(pukInit(cwd).code).toBe(0);
	expect(readFileSync(file, "utf8")).toBe("local.txt\n/state/\n");
});

test("init follows custom board names and counts only runnable stages on that board", () => {
	const cwd = mkdtempSync(join(temp, "custom-"));
	const summary = {
		scope: {
			kind: "project",
			statuses: ["На очереди", "Code Review", "Commit"],
		},
	};
	writeFileSync(
		join(cwd, "backlog"),
		`#!/bin/sh\necho '${JSON.stringify(summary)}'\n`,
		{ mode: 0o755 },
	);
	const first = pukInit(cwd, "ru");
	expect(first.out).toContain("Все этапы ручные");
	expect(first.code, first.err).toBe(0);
	const file = join(cwd, ".puk/puk.yml");
	expect(parse(readFileSync(file, "utf8")).stages).toEqual({
		"На очереди": { human: true },
		"Code Review": { human: true },
		Commit: { human: true },
	});
	writeFileSync(join(cwd, ".puk/prompts/coding.md"), "Выполни {{task.id}}");
	writeFileSync(join(cwd, ".puk/prompts/review.md"), "Проверь {{task.id}}");
	for (const [locale, count, error] of [
		[
			"en_US.UTF-8",
			"Automatic stages on the board: 1",
			"Specify either prompt or prompt_file",
		],
		[
			"ru_RU.UTF-8",
			"Автоматических этапов на доске: 1",
			"Укажите ровно одно поле",
		],
	] as const) {
		writeFileSync(file, example);
		const checked = pukInit(cwd, locale);
		expect(checked.code, checked.err).toBe(0);
		expect(checked.out).toContain(count);
		expect(readFileSync(file, "utf8")).toBe(example);
		writeFileSync(file, "stages: {На очереди: {agent: codex}}");
		const invalid = pukInit(cwd, locale);
		expect(invalid.code).toBe(1);
		expect(invalid.err).toContain("На очереди");
		expect(invalid.err).toContain(error);
	}
});

test("argument errors and suggestions follow the locale and keep the original input", () => {
	for (const [args, english, russian] of [
		[["stats"], "unknown command 'stats'", "неизвестная команда 'stats'"],
		[
			["worker", "start", "--prevew"],
			"Did you mean --preview?",
			"Возможно, вы имели в виду --preview?",
		],
		[
			["retry"],
			"missing required argument 'task-id'",
			"не указан обязательный аргумент 'task-id'",
		],
		[
			["status", "extra"],
			"too many arguments for 'status'",
			"слишком много аргументов для 'status'",
		],
	] as const) {
		for (const [LC_ALL, expected] of [
			["ru", russian],
			["en", english],
		] as const) {
			const result = run(temp, ["puk", ...args], bin, { LC_ALL });
			expect(result.code).toBe(1);
			expect(result.err).toContain(expected);
		}
	}
});

test("init explains a missing Backlog.md CLI in both locales", () => {
	for (const [LC_ALL, hint] of [
		["ru", "Не найдена команда backlog"],
		["en", "Could not find backlog"],
	] as const) {
		const result = run(temp, ["puk", "init"], bin, { LC_ALL });
		expect(result.code).toBe(1);
		expect(result.err).toContain(hint);
		expect(result.err).toContain("PATH");
		expect(result.err).toContain("npm install -g backlog.md");
	}
});
