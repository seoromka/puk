import { expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { version } from "../../package.json";
import {
	run as invoke,
	puk,
	checked as run,
	testEnv,
	testProjects,
	waitForStatus,
} from "./project";

const { board } = testProjects();

function project() {
	const cwd = board();
	run(cwd, puk, "init");
	return cwd;
}

test("status reports a stopped worker in a new project", () => {
	expect(run(project(), puk, "status")).toContain("Worker: stopped");
});

function start(cwd: string, LC_ALL = "en") {
	return Bun.spawn([puk, "worker", "start", "--preview"], {
		cwd,
		env: {
			...testEnv,
			LC_ALL,
			PATH: `${join(cwd, ".puk")}:${process.env.PATH}`,
			FORCE_COLOR: "1",
			NO_COLOR: undefined,
		},
		stdout: "pipe",
		stderr: "pipe",
	});
}

test("worker reports connection, limit and default interval, and stops on Ctrl+C", async () => {
	const cwd = project();
	const worker = start(cwd);
	try {
		const status = await waitForStatus(cwd, "Worker: running");
		expect(status).toContain(`Worker: running (puk ${version})`);
		expect(status).toContain("Concurrency: 0/1");
	} finally {
		worker.kill("SIGINT");
		await worker.exited;
	}
	const log = await new Response(worker.stdout).text();
	expect(log).toContain("Backlog.md");
	expect(log).toContain("5 s");
	expect(log).toContain("\x1b[");
	for (const code of log.split("\x1b").slice(1))
		expect(code).toMatch(/^\[[0-9;]+m/);
	expect(log).not.toMatch(/\r|Next check/);
	expect(run(cwd, puk, "status")).toContain("Worker: stopped");
}, 12000);

test("status reads a legacy snapshot without attributing the CLI version to the worker", async () => {
	const cwd = project();
	await withWorker(cwd, async () => {
		await waitForStatus(cwd, "Worker: running");
		const path = join(cwd, ".puk/state/worker/queue.json");
		const legacy = JSON.parse(readFileSync(path, "utf8"));
		delete legacy.version;
		writeFileSync(path, JSON.stringify(legacy));
		expect(run(cwd, puk, "status")).toContain(
			"Worker: running\nConcurrency: 0/1",
		);
	});
});

test("projects run independently and a second start cannot replace a live worker", async () => {
	const a = project();
	const b = project();
	const workers = [start(a), start(b)];
	try {
		await waitForStatus(a, "Worker: running");
		await waitForStatus(b, "Worker: running");
		writeFileSync(join(a, ".puk/puk.yml"), "stages: [");
		const second = Bun.spawnSync([puk, "worker", "start", "--preview"], {
			cwd: a,
			env: testEnv,
			timeout: 5000,
		});
		expect(second.exitCode).toBe(1);
		expect(second.stderr.toString()).toContain("already running");
		workers[0]?.kill("SIGINT");
		await workers[0]?.exited;
		expect(run(a, puk, "status")).toContain("Worker: stopped");
		expect(run(b, puk, "status")).toContain("Worker: running");
		writeFileSync(join(a, ".puk/puk.yml"), "stages: {}");
		workers.push(start(a));
		await waitForStatus(a, "Worker: running");
	} finally {
		for (const worker of workers) worker.kill();
		await Promise.all(workers.map((worker) => worker.exited));
	}
}, 15000);

test("after a crash the next worker reads the changed board instead of the previous queue", async () => {
	const cwd = project();
	writeFileSync(join(cwd, ".puk/puk.yml"), queueConfig);
	task(cwd, "create", "A", "-s", "In Progress");
	task(cwd, "create", "B");
	let worker = start(cwd);
	try {
		await waitForStatus(cwd, "TASK-1");
		worker.kill("SIGKILL");
		await worker.exited;
		expect(run(cwd, puk, "status")).toContain("Worker: stopped");
		task(cwd, "edit", "TASK-1", "-s", "Done");
		task(cwd, "edit", "TASK-2", "-s", "In Progress");
		worker = start(cwd);
		const result = await waitForStatus(cwd, "Worker: running");
		expect(result.match(/TASK-\d+/g)).toEqual(["TASK-2"]);
	} finally {
		worker.kill();
		await worker.exited;
	}
}, 12000);

test("queue preview rejects an invalid limit even before an agent is configured", () => {
	const cwd = project();
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		"stages: {To Do: {human: false, max_runs: -1}}",
	);
	const result = Bun.spawnSync([puk, "worker", "start", "--preview"], {
		cwd,
		timeout: 5000,
	});
	expect(result.stderr.toString()).toContain("max_runs");
	expect(result.exitCode).toBe(1);
});

function task(cwd: string, ...args: string[]) {
	run(cwd, "backlog", "task", ...args);
}

const queueConfig = `backlog_pull_interval: 1
concurrency: 2
stages:
  In Progress: {human: false}
  To Do: {human: true}
  Done: {agent: codex, prompt: "Ignore this final stage"}
`;

async function withWorker(cwd: string, check: () => Promise<void>) {
	const worker = start(cwd);
	try {
		await check();
	} finally {
		worker.kill();
		await worker.exited;
	}
	return new Response(worker.stderr).text();
}

test("the polling interval includes time spent reading a slow board", async () => {
	const cwd = project();
	const config = join(cwd, ".puk/puk.yml");
	writeFileSync(config, queueConfig);
	writeFileSync(
		join(cwd, ".puk/backlog"),
		`#!/bin/sh
case "$1" in
statistics) echo '{"scope":{"statuses":["To Do","In Progress","Done"]}}' ;;
task) sleep 0.7; echo '{"tasks":[]}' ;;
*) exit 1 ;;
esac
`,
		{ mode: 0o755 },
	);
	await withWorker(cwd, async () => {
		await waitForStatus(cwd, "Concurrency: 0/2");
		const start = performance.now();
		for (const limit of [3, 4]) {
			writeFileSync(
				config,
				`backlog_pull_interval: 1\nconcurrency: ${limit}\nstages: {}`,
			);
			await waitForStatus(cwd, `Concurrency: 0/${limit}`);
		}
		// Two one-second periods, allowing for CLI startup and scheduling jitter.
		expect(performance.now() - start).toBeLessThan(2800);
	});
}, 12000);

test("an idle preview survives invalid YAML and reloads manual stages without Orca", async () => {
	const cwd = project();
	const config = join(cwd, ".puk/puk.yml");
	writeFileSync(config, queueConfig);
	task(cwd, "create", "A");
	const errors = await withWorker(cwd, async () => {
		await waitForStatus(cwd, "Queue is empty");
		writeFileSync(config, "stages: [");
		await waitForStatus(cwd, "Dispatch stopped");
		task(cwd, "create", "B", "-s", "In Progress");
		await waitForStatus(cwd, "TASK-2  In Progress  Queued");
		writeFileSync(config, "stages: {To Do: {human: false}}");
		const status = await waitForStatus(cwd, "TASK-1  To Do  Queued");
		expect(status).not.toContain("TASK-2");
		expect(status).not.toContain("Dispatch stopped");
	});
	expect(errors.match(/Dispatch paused/g)).toHaveLength(1);
	expect(errors).toContain(".puk/puk.yml");
}, 15000);

test("a live project picks up moves and waits for every dependency to reach the final column", async () => {
	const cwd = project();
	writeFileSync(join(cwd, ".puk/puk.yml"), queueConfig);
	task(cwd, "create", "A");
	task(cwd, "create", "B");
	task(cwd, "create", "C", "-s", "In Progress", "--dep", "TASK-1,TASK-2");
	task(cwd, "create", "D", "-s", "In Progress");
	await withWorker(cwd, async () => {
		const first = await waitForStatus(cwd, "Worker: running");
		expect(first).toContain("Concurrency: 0/2");
		expect(first.match(/TASK-\d+/g)).toEqual(["TASK-4"]);
		expect(first).toMatch(/TASK-4\s+In Progress\s+Queued/);
		task(cwd, "edit", "TASK-1", "-s", "Done");
		task(cwd, "edit", "TASK-4", "-s", "To Do");
		const second = await waitForStatus(cwd, "Queue is empty");
		expect(second).not.toContain("TASK-");
		task(cwd, "archive", "TASK-1");
		task(cwd, "edit", "TASK-2", "-s", "Done");
		const third = await waitForStatus(cwd, "TASK-3");
		expect(third.match(/TASK-\d+/g)).toEqual(["TASK-3"]);
	});
}, 16000);

test("later stages win, then priority, then board order, including after reprioritizing", async () => {
	const cwd = project();
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		`backlog_pull_interval: 1
stages:
  In Progress: {agent: codex, prompt: "Check {{task.id}}"}
  To Do: {human: false}
`,
	);
	task(cwd, "create", "A", "--priority", "high");
	const create = (title: string, ordinal: number, priority?: string) =>
		task(
			cwd,
			"create",
			title,
			"-s",
			"In Progress",
			"--ordinal",
			String(ordinal),
			...(priority ? ["--priority", priority] : []),
		);
	create("B", 500, "medium");
	create("C", 100, "low");
	create("D", 300, "medium");
	create("E", 25);
	await withWorker(cwd, async () => {
		const first = await waitForStatus(cwd, "Worker: running");
		expect(first.match(/TASK-\d+/g)).toEqual([
			"TASK-4",
			"TASK-2",
			"TASK-3",
			"TASK-5",
			"TASK-1",
		]);
		task(cwd, "edit", "TASK-3", "--priority", "high");
		const second = await waitForStatus(
			cwd,
			"TASK-3  In Progress  Queued\nTASK-4",
		);
		expect(second.match(/TASK-\d+/g)).toEqual([
			"TASK-3",
			"TASK-4",
			"TASK-2",
			"TASK-5",
			"TASK-1",
		]);
	});
}, 15000);

test("unknown dependencies stay blocked, archived completions count, and only configured active columns qualify", async () => {
	const cwd = project();
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		`stages:
  Review: {human: false}
  Shipped: {human: false}
`,
	);
	const tasks = [
		{ id: "TASK-1", status: "New", dependencies: [] },
		{ id: "TASK-2", status: "Shipped", dependencies: [] },
		{ id: "TASK-3", status: "Review", dependencies: ["TASK-9"] },
		{ id: "TASK-4", status: "Review", dependencies: ["TASK-8"] },
		{ id: "TASK-5", status: "Review", dependencies: ["TASK-2"] },
	].map((task) => ({ ...task, isBlocked: false, priority: null }));
	const completed = [{ id: "TASK-8", status: "Shipped", archived: true }];
	writeFileSync(
		join(cwd, ".puk", "backlog"),
		`#!/bin/sh
case "$*" in
"statistics --section summary --json") echo '{"scope":{"statuses":["New","Review","Shipped"]}}' ;;
"task list --completed --json") echo '${JSON.stringify({ tasks: completed })}' ;;
"task list --sort ordinal --json") echo '${JSON.stringify({ tasks })}' ;;
*) exit 1 ;;
esac
`,
		{ mode: 0o755 },
	);
	await withWorker(cwd, async () => {
		const result = await waitForStatus(cwd, "Worker: running");
		expect(result.match(/TASK-\d+/g)).toEqual(["TASK-4", "TASK-5"]);
	});
}, 10000);

test("starting before puk init does not leave unignored worker state", () => {
	const cwd = board();
	const result = Bun.spawnSync([puk, "worker", "start", "--preview"], {
		cwd,
		timeout: 5000,
	});
	expect(result.exitCode).toBe(1);
	expect(existsSync(join(cwd, ".puk"))).toBe(false);
	expect(result.stderr.toString()).toContain("puk init");
});

test("Ctrl+C during a board refresh stops cleanly even if the child exits with an error", async () => {
	const cwd = project();
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		"backlog_pull_interval: 1\nstages: {}",
	);
	const marker = join(cwd, "refreshing");
	writeFileSync(
		join(cwd, ".puk/backlog"),
		`#!/bin/sh
if [ -f first-read ]; then
 touch refreshing
 sleep 0.6
 exit 130
fi
if [ "$1" = task ]; then touch first-read; fi
exec "${Bun.which("backlog")}" "$@"
`,
		{ mode: 0o755 },
	);
	const worker = start(cwd);
	try {
		await waitForStatus(cwd, "Worker: running");
		const deadline = Date.now() + 4000;
		while (!existsSync(marker) && Date.now() < deadline) await Bun.sleep(30);
		expect(existsSync(marker)).toBe(true);
		worker.kill("SIGINT");
		expect(await worker.exited).toBe(0);
		expect(await new Response(worker.stderr).text()).toBe("");
		expect(run(cwd, puk, "status")).toContain("Worker: stopped");
	} finally {
		worker.kill();
	}
}, 12000);

test("status renders the same preview in the reader's locale without translating board columns", async () => {
	const cwd = project();
	writeFileSync(join(cwd, ".puk/puk.yml"), queueConfig);
	task(cwd, "create", "Test", "-s", "In Progress");
	const worker = start(cwd, "ru_RU.UTF-8");
	try {
		await waitForStatus(cwd, "TASK-1  In Progress  Queued");
		const status = invoke(cwd, [puk, "status"], process.env.PATH, {
			LC_ALL: "ru",
		});
		expect(status.code, status.err).toBe(0);
		expect(status.out).toContain("Воркер запущен");
		expect(status.out).toContain("TASK-1  In Progress  В очереди");
	} finally {
		worker.kill();
		await worker.exited;
	}
	const log = await new Response(worker.stdout).text();
	expect(log).toContain("Подключено к Backlog.md");
	expect(log).toContain("В очереди: TASK-1 (In Progress)");
}, 12000);

test("file redirection logs each preview queue change once, including empty", async () => {
	const cwd = project();
	writeFileSync(join(cwd, ".puk/puk.yml"), queueConfig);
	task(cwd, "create", "Test", "-s", "In Progress");
	const file = join(cwd, "preview.log");
	const worker = Bun.spawn([puk, "worker", "start", "--preview"], {
		cwd,
		env: { ...testEnv, NO_COLOR: "1" },
		stdout: Bun.file(file),
		stderr: "pipe",
	});
	try {
		await waitForStatus(cwd, "TASK-1  In Progress  Queued");
		await Bun.sleep(1200);
		task(cwd, "edit", "TASK-1", "-s", "Done");
		await waitForStatus(cwd, "Queue is empty");
	} finally {
		worker.kill();
		await worker.exited;
	}
	const log = readFileSync(file, "utf8");
	expect(log.match(/Queued: TASK-1 \(In Progress\)/g)).toHaveLength(1);
	expect(log.match(/Queue is empty/g)).toHaveLength(1);
	expect(log).not.toContain("\r");
	expect(log).not.toContain("\x1b");
}, 15000);
