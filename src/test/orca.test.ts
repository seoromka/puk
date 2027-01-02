import { expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	readFileSync,
	renameSync,
	rmdirSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { Terminal } from "@xterm/headless";
import {
	checked,
	puk,
	run,
	testEnv,
	testProjects,
	waitForStatus,
} from "./project";

const { board } = testProjects();
function project() {
	const cwd = board();
	checked(cwd, puk, "init");
	const cli = join(cwd, ".puk", "orca");
	writeFileSync(
		cli,
		`#!/bin/sh
error() {
 echo '{"ok":false,"error":{"code":"'"$1"'","message":"Orca error"}}'
 exit 1
}
case "$1 $2" in
"status --environment")
 [ "$3" = local ] && [ "$4" = --json ] || exit 2
 case "$FAILURE" in
 denied) error runtime_access_denied ;;
 inactive) echo '{"ok":true,"result":{"caller":{"live":false},"runtime":{"reachable":true}}}' ;;
 offline) echo '{"ok":true,"result":{"app":{"running":false},"runtime":{"reachable":false}}}' ;;
 *) echo '{"ok":true,"result":{"app":{"running":true},"runtime":{"reachable":true}}}' ;;
 esac ;;
"orchestration run-current")
 [ "$3" = --environment ] && [ "$4" = local ] && [ "$5" = --json ] || exit 2
 if [ "$FAILURE" = session ]; then error no_active_sender_terminal; fi
 echo '{"ok":true,"result":{"runId":null}}' ;;
"orchestration worker-show")
 [ "$3" = --dispatch ] && [ "$5" = --full ] && [ "$6" = --environment ] && [ "$7" = local ] && [ "$8" = --json ] || exit 2
 if [ -f "show-$4" ]; then cat "show-$4"; exit 0; fi
 n=\${4#d-}
 echo '{"ok":true,"result":{"dispatch":{"runId":"r-1","taskId":"t-'"$((n-1))"'","id":"'"$4"'","status":"dispatched"},"observation":{"status":"live","exactWorker":true}}}' ;;
"orchestration inbox")
 if [ -f polls ]; then echo inbox >> polls; fi
 if [ "$FAILURE" = inbox ]; then error history_unavailable; fi
 shift 2
 limit=50
 while [ "$#" -gt 0 ]; do
   case "$1" in
     --terminal) terminal=$2; shift 2 ;;
     --limit) limit=$2; shift 2 ;;
     --environment) environment=$2; shift 2 ;;
     --full) full=yes; shift ;;
     --json) json=yes; shift ;;
     *) exit 2 ;;
   esac
 done
 [ "$terminal" = run:r-1 ] && [ "$environment" = local ] && [ "$full" = yes ] && [ "$json" = yes ] || exit 2
 if [ "$FAILURE" = history ] && [ "$limit" = 100 ]; then
   cp .puk/state/TASK-1.json before-history-error
   "$PUK" status > status-before-history-error
   error history_unavailable
 fi
 printf '{"ok":true,"result":{"messages":['
 if [ -f inbox ]; then head -n "$limit" inbox | paste -sd ',' -; fi
 echo ']}}' ;;
"orchestration worker-start")
 printf '%s\\0' "$@" >> launches
 cat > spec
 if [ -f work.txt ]; then backlog task view TASK-1 > context; cat work.txt >> context; fi
 if [ "$FAILURE" = launch ]; then error agent_readiness; fi
 if [ "$FAILURE" = incomplete ]; then
   echo '{"ok":true,"result":{"state":"ready","runId":"r-1","taskId":"t-2","dispatchId":" "}}'
   exit 0
 fi
 n=3
 if [ -f sequence ]; then n=$(($(cat sequence)+1)); fi
 if [ "$FAILURE" = second-launch ] && [ "$n" = 4 ]; then error agent_readiness; fi
 if [ -f "before-reply-$n" ]; then sh "before-reply-$n" || exit 1; fi
 echo "$n" > sequence
 echo '{"ok":true,"result":{"state":"ready","runId":"r-1","taskId":"t-'"$((n-1))"'","dispatchId":"d-'"$n"'"}}' ;;
*) exit 2 ;;
esac
`,
		{ mode: 0o755 },
	);
	const env = {
		...testEnv,
		ORCA_CLI_COMMAND: cli,
		PATH: `${join(cwd, ".puk")}:${process.env.PATH}`,
	};
	return { cwd, env };
}

function launchArgs(cwd: string) {
	return readFileSync(join(cwd, "launches"), "utf8").split("\0");
}

function launchCount(cwd: string) {
	return launchArgs(cwd).filter((arg) => arg === "worker-start").length;
}

async function withWorker(
	cwd: string,
	env: NodeJS.ProcessEnv,
	check: () => Promise<void>,
	...flags: string[]
) {
	const worker = Bun.spawn([puk, "worker", "start", ...flags], {
		cwd,
		env,
		stdout: "pipe",
		stderr: "pipe",
	});
	try {
		await check();
	} finally {
		worker.kill();
		await worker.exited;
	}
	return new Response(worker.stdout).text();
}

test("worker distinguishes offline Orca, missing coordinator and access denial", () => {
	const { cwd, env } = project();
	for (const [LC_ALL, FAILURE, hint] of [
		["en", "offline", "Start Orca"],
		["ru", "offline", "Запустите Orca"],
		["ru", "session", "во встроенном терминале Orca"],
		["ru", "inactive", "во встроенном терминале Orca"],
		["ru", "denied", "доступ"],
	] as const) {
		const result = Bun.spawnSync([puk, "worker", "start"], {
			cwd,
			env: { ...env, LC_ALL, FAILURE },
			timeout: 3000,
		});
		expect(result.stderr.toString(), FAILURE).toContain(hint);
		expect(result.exitCode).toBe(1);
		expect(checked(cwd, puk, "status")).toContain("Worker: stopped");
	}
}, 12000);

test("a fresh Orca run receives the inline instructions and holds the only slot across polls", async () => {
	const { cwd, env } = project();
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		`backlog_pull_interval: 1
concurrency: 1
stages:
  In Progress:
    agent: codex
    model: demo-model
    effort: high
    prompt: |
      Используй $implement для {{task.id}}.
      Переведи {{task.id}} в Review.
`,
	);
	checked(cwd, "backlog", "task", "create", "A", "-s", "In Progress");
	checked(cwd, "backlog", "task", "create", "B", "-s", "In Progress");
	const log = await withWorker(cwd, env, async () => {
		const result = await waitForStatus(cwd, "Running");
		expect(result).toContain("Concurrency: 1/1");
		expect(result).toMatch(/TASK-1\s+In Progress\s+Running\s+codex\s+\d+s/);
		expect(result).toContain("TASK-2  In Progress  Queued");
		expect(readFileSync(join(cwd, "spec"), "utf8")).toBe(
			"Используй $implement для TASK-1.\nПереведи TASK-1 в Review.\n",
		);
		const state = JSON.parse(
			readFileSync(join(cwd, ".puk/state/TASK-1.json"), "utf8"),
		);
		expect(state).toMatchObject({
			taskId: "TASK-1",
			stage: "In Progress",
			agent: "codex",
			orca: { runId: "r-1", taskId: "t-2", dispatchId: "d-3" },
		});
		checked(cwd, "backlog", "task", "edit", "TASK-1", "-s", "Done");
		checked(cwd, "backlog", "task", "create", "C", "-s", "In Progress");
		await waitForStatus(cwd, "TASK-3");
		const later = await waitForStatus(
			cwd,
			/TASK-1\s+In Progress\s+Running\s+codex\s+[1-9]\d*s/,
		);
		expect(later).toContain("TASK-3  In Progress  Queued");
		expect(later).toContain("TASK-2  In Progress  Queued");
		const args = launchArgs(cwd);
		expect(args.filter((arg) => arg === "worker-start")).toHaveLength(1);
		for (const [flag, value] of [
			["--environment", "local"],
			["--worktree", "current"],
			["--spec-file", "-"],
			["--agent", "codex"],
			["--model", "demo-model"],
			["--effort", "high"],
		] as const) {
			expect(args).toContain(flag);
			expect(args[args.indexOf(flag) + 1]).toBe(value);
		}
		expect(args).toContain("--json");
		expect(args).toContain("--full");
		expect(args).not.toContain("--terminal");
	});
	expect(log.match(/Running/g)).toHaveLength(1);
	for (const item of ["TASK-1", "In Progress", "codex", "1/1", "d-3", "0s"])
		expect(log).toContain(item);
	await withWorker(cwd, env, async () => {
		const status = await waitForStatus(cwd, "Dispatch d-3");
		expect(status).toContain("Concurrency: 1/1");
		expect(status).toMatch(
			/TASK-1\s+In Progress\s+Running\s+codex\s+[1-9]\d*s/,
		);
		expect(status).toContain("TASK-2  In Progress  Queued");
	});
	expect(launchCount(cwd)).toBe(1);
}, 14000);

test("editing only the prompt file updates the next subtask and keeps Orca defaults", async () => {
	const { cwd, env } = project();
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		`backlog_pull_interval: 1
stages:
  In Progress: {agent: codex, prompt_file: prompts/work.md}
`,
	);
	const template =
		"Изучи {{task.id}}.\nСохрани {{task.title}} и `code` как текст.\n";
	const prompt = join(cwd, ".puk/prompts/work.md");
	writeFileSync(prompt, "Old {{task.id}}");
	await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Queue is empty");
		writeFileSync(prompt, template);
		checked(cwd, "backlog", "task", "create", "Parent");
		checked(
			cwd,
			"backlog",
			"task",
			"create",
			'Исправить "Поиск"',
			"--parent",
			"TASK-1",
			"-s",
			"In Progress",
		);
		await waitForStatus(cwd, "Running");
		expect(readFileSync(join(cwd, "spec"), "utf8")).toBe(
			"Изучи TASK-1.1.\nСохрани {{task.title}} и `code` как текст.\n",
		);
		const launch = launchArgs(cwd);
		expect(launch).toContain("--task-title");
		expect(launch[launch.indexOf("--task-title") + 1]).toBe(
			'TASK-1.1 - In Progress - Исправить "Поиск"',
		);
		expect(launch).not.toContain("--model");
		expect(launch).not.toContain("--effort");
	});
}, 13000);

test("a failed dispatch reports the task and Orca error without retrying", () => {
	const { cwd, env } = project();
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		"stages: {To Do: {agent: codex, prompt: 'Check {{task.id}}'}}",
	);
	checked(cwd, "backlog", "task", "create", "A");
	const result = Bun.spawnSync([puk, "worker", "start"], {
		cwd,
		env: { ...env, FAILURE: "launch" },
		timeout: 5000,
	});
	expect(result.exitCode).toBe(1);
	expect(result.stderr.toString()).toContain("TASK-1");
	expect(result.stderr.toString()).toContain("agent_readiness");
	expect(result.stdout.toString()).not.toMatch(/Starting|Running|▶/);
	expect(launchCount(cwd)).toBe(1);
	expect(checked(cwd, puk, "status")).toContain("Worker: stopped");
});

test("an unavailable Orca executable points to the CLI installation", () => {
	const { cwd, env } = project();
	const result = Bun.spawnSync([puk, "worker", "start"], {
		cwd,
		env: { ...env, ORCA_CLI_COMMAND: join(cwd, "not-installed") },
		timeout: 5000,
	});
	expect(result.exitCode).toBe(1);
	expect(result.stderr.toString()).toContain("Orca CLI");
	expect(result.stderr.toString()).toContain("Install Orca");
});

test("config validation explains why effort requires model", () => {
	const { cwd } = project();
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		"stages: {To Do: {agent: codex, effort: high, prompt: 'Check {{task.id}}'}}",
	);
	const result = Bun.spawnSync([puk, "init"], { cwd, env: testEnv });
	expect(result.stderr.toString()).toMatch(/effort.*model/);
	expect(result.exitCode).toBe(1);
});

test("Orca timeout after acceptance preserves the dispatch and request across restart", () => {
	const { cwd, env } = codingProject();
	checked(cwd, "backlog", "task", "create", "A", "-s", "In Progress");
	writeFileSync(
		join(cwd, "before-reply-3"),
		`echo '{"ok":false,"error":{"code":"runtime_timeout","message":"Launch unconfirmed","data":{"dispatchId":"d-3","orchestrationRequestId":"req-1","recovery":{"disposition":"in_progress"}}}}'
exit 1`,
	);
	const start = () =>
		Bun.spawnSync([puk, "worker", "start"], { cwd, env, timeout: 3000 });
	const first = start();
	expect(first.exitCode).toBe(1);
	expect(first.stderr.toString()).toContain("runtime_timeout");
	expect(first.stderr.toString()).toContain("Dispatch d-3");
	const restart = start();
	expect(launchCount(cwd)).toBe(1);
	expect(restart.exitCode).toBe(1);
	expect(restart.stderr.toString()).toMatch(/TASK-1.*d-3.*req-1/);
}, 10000);

test("a receipt write failure retains the Dispatch and the Orca error", () => {
	const { cwd, env } = codingProject();
	checked(cwd, "backlog", "task", "create", "A", "-s", "In Progress");
	writeFileSync(
		join(cwd, "before-reply-3"),
		`mkdir .puk/state/worker/TASK-1.pending.tmp
echo '{"ok":false,"error":{"code":"runtime_timeout","message":"Launch unconfirmed","data":{"dispatchId":"d-3"}}}'
exit 1`,
	);
	const result = run(cwd, [puk, "worker", "start"], env.PATH, env);
	expect(result.code).toBe(1);
	expect(result.err).toContain("Dispatch d-3");
	expect(result.err).toContain("runtime_timeout");
	expect(result.err).toContain("Launch unconfirmed");
	expect(result.err).toContain("write error");
	expect(result.err).toContain("EISDIR");
	expect(launchCount(cwd)).toBe(1);
}, 12000);

test("a request confirmed unsent by Orca allows a fresh launch on restart", async () => {
	const { cwd, env } = codingProject();
	checked(cwd, "backlog", "task", "create", "A", "-s", "In Progress");
	const reply = join(cwd, "before-reply-3");
	writeFileSync(
		reply,
		`echo '{"ok":false,"error":{"code":"runtime_timeout","message":"Nothing was sent","data":{"requestSent":false,"recovery":{"disposition":"not_sent"}}}}'
exit 1`,
	);
	const first = Bun.spawnSync([puk, "worker", "start"], {
		cwd,
		env,
		timeout: 3000,
	});
	expect(first.exitCode).toBe(1);
	expect(first.stderr.toString()).toContain("Nothing was sent");
	writeFileSync(reply, "exit 0");
	await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Dispatch d-3");
		expect(launchCount(cwd)).toBe(2);
	});
}, 10000);

test("blank dispatch ID cannot confirm a running agent", () => {
	const { cwd, env } = project();
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		"stages: {To Do: {agent: codex, prompt: 'Check {{task.id}}'}}",
	);
	checked(cwd, "backlog", "task", "create", "A");
	const result = Bun.spawnSync([puk, "worker", "start"], {
		cwd,
		env: { ...env, FAILURE: "incomplete" },
		timeout: 1800,
	});
	expect(result.stderr.toString()).toContain("launch IDs");
	expect(result.exitCode).toBe(1);
	expect(checked(cwd, puk, "status")).toContain("Worker: stopped");
	const restart = Bun.spawnSync([puk, "worker", "start"], {
		cwd,
		env,
		timeout: 2000,
	});
	expect(launchCount(cwd)).toBe(1);
	expect(restart.exitCode).toBe(1);
	expect(restart.stderr.toString()).toMatch(/TASK-1.*r-1.*t-2/);
}, 10000);

function report(taskId: string, dispatchId: string, outcome = "succeeded") {
	return {
		run_id: "r-1",
		type: "worker_done",
		read: 1,
		payload: JSON.stringify({ taskId, dispatchId, outcome }),
	};
}
function inbox(cwd: string, ...messages: unknown[]) {
	writeFileSync(
		join(cwd, "inbox"),
		`${messages.map((message) => JSON.stringify(message)).join("\n")}\n`,
	);
}

function codingProject() {
	const fixture = project();
	writeFileSync(
		join(fixture.cwd, ".puk/puk.yml"),
		`backlog_pull_interval: 1
stages:
  In Progress: {agent: codex, prompt: "Code {{task.id}}"}
  To Do: {human: true}
`,
	);
	return fixture;
}

test("the log records acceptance and the actual outcome without inventing a move", async () => {
	const { cwd, env } = codingProject();
	checked(cwd, "backlog", "task", "create", "Fix search", "-s", "In Progress");
	const log = await withWorker(cwd, { ...env, NO_COLOR: "1" }, async () => {
		await waitForStatus(cwd, "Dispatch d-3");
		inbox(cwd, report("t-2", "d-3", "failed"));
		await waitForStatus(cwd, "Waiting for retry");
	});
	expect(log).not.toMatch(/Starting|→/);
	expect(log.match(/Dispatch d-3/g)).toHaveLength(2);
	expect(log).toMatch(
		/▶ TASK-1 {2}In Progress {2}Running {2}Fix search.*Dispatch d-3/,
	);
	expect(log).toMatch(
		/✗ TASK-1 {2}In Progress {2}failed {2}~\d+s.*Dispatch d-3/,
	);
}, 10000);

function parallelProject() {
	const fixture = project();
	const { cwd } = fixture;
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		`backlog_pull_interval: 1
concurrency: 2
stages:
  To Do: {human: true}
  In Progress: {agent: codex, concurrency: 2, prompt: "Code {{task.id}}"}
`,
	);
	for (const name of ["A", "B", "C"])
		checked(cwd, "backlog", "task", "create", name, "-s", "In Progress");
	return fixture;
}

test("Ctrl+C during worker-start saves its receipt, stops further launches and restores the original stage", async () => {
	const { cwd, env } = parallelProject();
	writeFileSync(join(cwd, "before-reply-3"), "sleep 0.8");
	const worker = Bun.spawn([puk, "worker", "start"], {
		cwd,
		env,
		detached: true,
		stdout: "pipe",
		stderr: "pipe",
		timeout: 10000,
	});
	try {
		await waitForStatus(cwd, "TASK-1  In Progress  Starting");
		process.kill(-worker.pid, "SIGINT");
		expect(await worker.exited).toBe(0);
		expect(checked(cwd, puk, "status")).toContain("Worker: stopped");
		expect(launchCount(cwd)).toBe(1);
	} finally {
		worker.kill();
		await worker.exited;
	}
	checked(cwd, "backlog", "task", "edit", "TASK-1", "-s", "To Do");
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		`backlog_pull_interval: 1
concurrency: 2
stages:
  To Do: {agent: codex, prompt: "Next {{task.id}}"}
  In Progress: {agent: codex, concurrency: 1, prompt: "Code {{task.id}}"}
`,
	);
	await withWorker(cwd, env, async () => {
		const status = await waitForStatus(cwd, "Dispatch d-3");
		expect(status).toContain("Concurrency: 1/2");
		expect(status).toContain("In Progress: 1/1");
		expect(status).toContain("TASK-1  In Progress  Running");
		expect(status).not.toContain("TASK-1  To Do");
		expect(status).toContain("TASK-2  In Progress  Queued");
		const second = Bun.spawnSync([puk, "worker", "start"], {
			cwd,
			env,
			timeout: 3000,
		});
		expect(second.exitCode).toBe(1);
		expect(second.stderr.toString()).toContain("already running");
		expect(launchCount(cwd)).toBe(1);
		inbox(cwd, report("t-2", "d-3"));
		const next = await waitForStatus(cwd, "Dispatch d-5");
		expect(next).toContain("TASK-1  To Do  Running");
		expect(next).toContain("TASK-2  In Progress  Running");
		expect(launchCount(cwd)).toBe(3);
	});
}, 18000);

test("recovery keeps a mismatched dispatch unconfirmed until Orca identifies the original worker", async () => {
	const { cwd, env } = parallelProject();
	await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Dispatch d-4");
	});
	const show = join(cwd, "show-d-3");
	const response = {
		dispatch: {
			runId: "other",
			taskId: "t-2",
			id: "d-3",
			status: "dispatched",
		},
		observation: { status: "live", exactWorker: true },
	};
	writeFileSync(show, JSON.stringify({ ok: true, result: response }));
	inbox(cwd, report("t-3", "d-4", "failed"), report("t-3", "d-4"));
	const log = await withWorker(cwd, env, async () => {
		const status = await waitForStatus(cwd, "Dispatch d-5");
		expect(status).toContain("TASK-1  In Progress  Unconfirmed");
		expect(status).toContain("Dispatch d-3");
		expect(status).toContain("TASK-2  In Progress  Waiting for retry");
		expect(status).toContain("TASK-3  In Progress  Running");
		expect(status).toContain("Concurrency: 2/2");
		expect(status).toContain("In Progress: 2/2");
		response.dispatch.runId = "r-1";
		writeFileSync(show, JSON.stringify({ ok: true, result: response }));
		await waitForStatus(cwd, "TASK-1  In Progress  Running");
		expect(launchCount(cwd)).toBe(3);
	});
	expect(log.match(/failed.*Dispatch d-4/g)).toHaveLength(1);
}, 16000);

test("recovery identifies an unreadable inbox and applies an offline transition only once when it returns", async () => {
	const { cwd, env } = project();
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		`backlog_pull_interval: 1
stages:
  To Do: {agent: codex, prompt: "Code {{task.id}}"}
  In Progress: {agent: codex, prompt: "Review {{task.id}}"}
`,
	);
	checked(cwd, "backlog", "task", "create", "A");
	await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Dispatch d-3");
	});
	checked(cwd, "backlog", "task", "edit", "TASK-1", "-s", "In Progress");
	inbox(cwd, report("t-2", "d-3"), report("t-2", "d-3"));
	const blocked = Bun.spawnSync([puk, "worker", "start"], {
		cwd,
		env: { ...env, FAILURE: "inbox" },
		timeout: 3000,
	});
	expect(blocked.exitCode).toBe(1);
	expect(blocked.stderr.toString()).toMatch(/TASK-1.*d-3.*history_unavailable/);
	expect(launchCount(cwd)).toBe(1);
	const log = await withWorker(cwd, env, async () => {
		const status = await waitForStatus(cwd, "Dispatch d-4");
		expect(status).toContain("TASK-1  In Progress  Running");
		expect(readFileSync(join(cwd, "spec"), "utf8")).toBe("Review TASK-1");
	});
	expect(
		log.match(/To Do → In Progress.*succeeded.*Dispatch d-3/g),
	).toHaveLength(1);
	const again = await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Dispatch d-4");
		expect(launchCount(cwd)).toBe(2);
	});
	expect(again).not.toContain("Dispatch d-3");
}, 16000);

test("recovery measures elapsed time at worker_done and labels missing timestamps as estimates", async () => {
	const { cwd, env } = parallelProject();
	await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Dispatch d-4");
	});
	const path = join(cwd, ".puk/state/TASK-1.json");
	const active = JSON.parse(readFileSync(path, "utf8"));
	active.startedAt = Date.parse("2026-01-01T10:00:00Z");
	writeFileSync(path, JSON.stringify(active));
	inbox(
		cwd,
		{ ...report("t-2", "d-3"), created_at: "2026-01-01 10:00:12" },
		report("t-3", "d-4"),
	);
	const log = await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Dispatch d-5");
	});
	const text = Bun.stripANSI(log);
	expect(text).toMatch(/TASK-1.*succeeded {2}12s .*Dispatch d-3/);
	expect(text).toMatch(/TASK-2.*succeeded {2}~\d+s .*Dispatch d-4/);
	expect(JSON.parse(readFileSync(path, "utf8")).durationMs).toBe(12000);
}, 12000);

test("the next dispatch uses updated limits, interval, agent and inline prompt", async () => {
	const { cwd, env } = parallelProject();
	const config = join(cwd, ".puk/puk.yml");
	writeFileSync(
		config,
		`backlog_pull_interval: 30
concurrency: 2
stages:
  In Progress: {agent: codex, prompt: "Code {{task.id}}"}
`,
	);
	const updated = `backlog_pull_interval: 1
concurrency: 3
stages:
  In Progress:
    agent: reviewer
    model: demo
    effort: high
    concurrency: 1
    prompt: "Review {{task.id}}"
`;
	writeFileSync(
		join(cwd, "before-reply-3"),
		`cat > .puk/puk.yml <<'EOF'
${updated}EOF`,
	);
	await withWorker(cwd, env, async () => {
		const limited = await waitForStatus(cwd, "In Progress: 1/1");
		expect(limited).toContain("Concurrency: 1/3");
		expect(limited).toContain("TASK-2  In Progress  Queued");
		expect(readFileSync(join(cwd, "spec"), "utf8")).toBe("Code TASK-1");

		writeFileSync(config, updated.replace("concurrency: 1", "concurrency: 2"));
		const running = await waitForStatus(cwd, "Dispatch d-4");
		expect(running).toContain("TASK-1  In Progress  Running  codex");
		expect(running).toContain("TASK-2  In Progress  Running  reviewer");
		expect(running).toContain("In Progress: 2/2");
		expect(readFileSync(join(cwd, "spec"), "utf8")).toBe("Review TASK-2");
		const args = launchArgs(cwd);
		expect(args[args.lastIndexOf("--agent") + 1]).toBe("reviewer");
		expect(args[args.lastIndexOf("--model") + 1]).toBe("demo");
		expect(args[args.lastIndexOf("--effort") + 1]).toBe("high");

		writeFileSync(
			config,
			"backlog_pull_interval: 1\nstages: {In Progress: {human: true}}",
		);
		const manual = await waitForStatus(cwd, "Concurrency: 2/1");
		expect(manual).not.toContain("TASK-3");
		expect(manual).toContain("Dispatch d-3");
		expect(manual).toContain("Dispatch d-4");
	});
}, 16000);

test("invalid settings pause dispatch while reports continue, then a repaired prompt resumes on the current board", async () => {
	const { cwd, env } = parallelProject();
	const config = join(cwd, ".puk/puk.yml");
	const log = await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Dispatch d-4");
		writeFileSync(config, "stages: [");
		const paused = await waitForStatus(cwd, "Dispatch stopped");
		expect(paused).toContain(".puk/puk.yml");
		expect(paused).toContain("Concurrency: 2/2");

		inbox(cwd, report("t-2", "d-3"));
		const reported = await waitForStatus(cwd, "TASK-1  In Progress  Waiting");
		expect(reported).toContain("Concurrency: 1/2");
		expect(reported).toContain("Dispatch d-4");
		writeFileSync(config, "stages: {In Progress: {agent: codex}}");
		const invalid = await waitForStatus(cwd, "prompt or prompt_file");
		expect(invalid).toContain("stage “In Progress”");
		writeFileSync(
			config,
			`backlog_pull_interval: 1
concurrency: 3
stages:
  In Progress: {agent: codex, prompt_file: prompts/work.md}
`,
		);
		await waitForStatus(cwd, "prompts/work.md");
		expect(launchCount(cwd)).toBe(2);
		checked(cwd, "backlog", "task", "edit", "TASK-3", "-s", "Done");
		checked(cwd, "backlog", "task", "create", "D", "-s", "In Progress");
		writeFileSync(join(cwd, ".puk/prompts/work.md"), "Fix {{task.id}}");
		const resumed = await waitForStatus(cwd, "Dispatch d-5");
		expect(resumed).not.toContain("Dispatch stopped");
		expect(resumed).toContain("TASK-1  In Progress  Waiting");
		expect(resumed).toMatch(/TASK-2.*Running.*Dispatch d-4/);
		expect(resumed).not.toContain("TASK-3");
		expect(resumed).toMatch(/TASK-4.*Running.*Dispatch d-5/);
		expect(readFileSync(join(cwd, "spec"), "utf8")).toBe("Fix TASK-4");
		expect(launchCount(cwd)).toBe(3);
	});
	expect(log).toContain("Dispatch resumed");
}, 22000);

test("repairing YAML during a board read skips the task closed before recovery", async () => {
	const { cwd, env } = codingProject();
	const config = join(cwd, ".puk/puk.yml");
	const valid = readFileSync(config);
	writeFileSync(
		join(cwd, ".puk/backlog"),
		`#!/bin/sh
set -e
backlog="${Bun.which("backlog")}"
if [ "$1 $2" = "task list" ] && [ -f repaired.yml ]; then
 "$backlog" "$@" > old-board
 "$backlog" task edit TASK-1 -s Done >/dev/null
 mv repaired.yml .puk/puk.yml
 cat old-board
else
 exec "$backlog" "$@"
fi
`,
		{ mode: 0o755 },
	);
	await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Queue is empty");
		writeFileSync(config, "stages: [");
		await waitForStatus(cwd, "Dispatch stopped");
		for (const name of ["A", "B"])
			checked(cwd, "backlog", "task", "create", name, "-s", "In Progress");
		writeFileSync(join(cwd, "repaired.yml"), valid);
		const resumed = await waitForStatus(cwd, "Dispatch d-3");
		expect(resumed).toContain("TASK-2  In Progress  Running");
		expect(resumed).not.toContain("TASK-1");
		expect(readFileSync(join(cwd, "spec"), "utf8")).toBe("Code TASK-2");
	});
}, 12000);

test("recovery requires every known Orca ID to match before clearing a retry marker", async () => {
	const { cwd, env } = codingProject();
	checked(cwd, "backlog", "task", "create", "A", "-s", "In Progress");
	await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Dispatch d-3");
		inbox(cwd, report("t-2", "d-3"));
		await waitForStatus(cwd, "Waiting for retry");
	});
	checked(cwd, puk, "retry", "TASK-1");
	const pending = join(cwd, ".puk/state/worker/TASK-1.pending");
	const record = join(cwd, ".puk/state/TASK-1.json");
	writeFileSync(join(cwd, "before-reply-4"), "exit 1");
	const start = () =>
		Bun.spawnSync([puk, "worker", "start"], { cwd, env, timeout: 2500 });
	expect(start().exitCode).toBe(1);
	const orca = { runId: "r-1", taskId: "t-3", dispatchId: "d-4" };
	const marker = { ...JSON.parse(readFileSync(pending, "utf8")), orca };
	writeFileSync(pending, JSON.stringify(marker));
	const recovered = { ...marker, runsByStage: { "In Progress": 2 } };
	for (const wrong of [
		{ taskId: "t-2", dispatchId: "d-3" },
		{ runId: "r-2" },
		{ taskId: "t-2" },
		{ dispatchId: "d-3" },
	]) {
		writeFileSync(
			record,
			JSON.stringify({ ...recovered, orca: { ...orca, ...wrong } }),
		);
		const restart = start();
		expect(restart.exitCode).toBe(1);
		expect(restart.stderr.toString()).toMatch(/TASK-1.pending.*d-4/);
		expect(JSON.parse(readFileSync(pending, "utf8"))).toEqual(marker);
		expect(launchCount(cwd)).toBe(2);
	}
	writeFileSync(record, JSON.stringify(recovered));
	await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Dispatch d-4");
		expect(existsSync(pending)).toBe(false);
		expect(launchCount(cwd)).toBe(2);
	});
}, 16000);

test("a complete pending retry recovers an offline report once and keeps the stage count", async () => {
	const { cwd, env } = codingProject();
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		`backlog_pull_interval: 1
stages:
  In Progress: {agent: codex, max_runs: 2, prompt: "Code {{task.id}}"}
`,
	);
	checked(cwd, "backlog", "task", "create", "A", "-s", "In Progress");
	await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Dispatch d-3");
		inbox(cwd, report("t-2", "d-3"));
		await waitForStatus(cwd, "Waiting for retry");
	});
	checked(cwd, puk, "retry", "TASK-1");
	// Simulate a stop after saving the timeout IDs but before replacing the old JSON.
	writeFileSync(join(cwd, "before-reply-4"), "exit 1");
	const failed = Bun.spawnSync([puk, "worker", "start"], {
		cwd,
		env,
		timeout: 3000,
	});
	expect(failed.exitCode).toBe(1);
	const pending = join(cwd, ".puk/state/worker/TASK-1.pending");
	const marker = JSON.parse(readFileSync(pending, "utf8"));
	marker.orca = { runId: "r-1", taskId: "t-3", dispatchId: "d-4" };
	writeFileSync(pending, JSON.stringify(marker));
	inbox(cwd, report("t-2", "d-3"), report("t-3", "d-4"));
	const log = await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Waiting for retry");
		expect(existsSync(pending)).toBe(false);
		checked(cwd, "backlog", "task", "edit", "TASK-1", "-s", "To Do");
		await waitForStatus(cwd, "Queue is empty");
	});
	expect(log.match(/TASK-1.*succeeded.*Dispatch d-4/g)).toHaveLength(1);
	checked(cwd, "backlog", "task", "edit", "TASK-1", "-s", "In Progress");
	const after = await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Max runs reached");
		expect(launchCount(cwd)).toBe(2);
	});
	expect(after).not.toContain("Dispatch d-4");
}, 16000);

test("moving a card after a lost retry receipt cannot release that attempt on restart", async () => {
	const { cwd, env } = project();
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		`backlog_pull_interval: 1
concurrency: 2
stages:
  To Do: {agent: codex, prompt: "Code {{task.id}}"}
  In Progress: {agent: codex, prompt: "Review {{task.id}}"}
`,
	);
	for (const name of ["A", "B"])
		checked(cwd, "backlog", "task", "create", name);
	writeFileSync(join(cwd, "before-reply-5"), "exit 1");
	await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Dispatch d-4");
		inbox(cwd, report("t-2", "d-3"));
		await waitForStatus(cwd, "TASK-1  To Do  Waiting for retry");
		checked(cwd, puk, "retry", "TASK-1");
		await waitForStatus(cwd, "Dispatch stopped");
		checked(cwd, "backlog", "task", "edit", "TASK-1", "-s", "In Progress");
		await waitForStatus(cwd, "TASK-1  In Progress  Queued");
	});
	const restart = Bun.spawnSync([puk, "worker", "start"], {
		cwd,
		env,
		timeout: 2000,
	});
	expect(launchCount(cwd)).toBe(3);
	expect(restart.exitCode).toBe(1);
	expect(restart.stderr.toString()).toContain("TASK-1.pending");
}, 16000);

test("a second launch timeout with complete IDs holds both limits until the exact report arrives", async () => {
	const { cwd, env } = parallelProject();
	writeFileSync(
		join(cwd, "before-reply-4"),
		`echo 4 > sequence
echo '{"ok":false,"error":{"code":"runtime_timeout","message":"Launch unconfirmed","data":{"runId":"r-1","taskId":"t-3","dispatchId":"d-4","recovery":{"disposition":"in_progress"}}}}'
exit 1`,
	);
	writeFileSync(join(cwd, "show-d-4"), '{"ok":true,"result":{}}');
	inbox(cwd, report("t-2", "d-4"));
	const log = await withWorker(cwd, env, async () => {
		const status = await waitForStatus(
			cwd,
			"Orca did not confirm the launch IDs",
		);
		expect(status).toContain("Concurrency: 2/2");
		expect(status).toContain("In Progress: 2/2");
		expect(status).toContain("TASK-1  In Progress  Running");
		expect(status).toContain("TASK-2  In Progress  Unconfirmed");
		expect(status).toContain("Dispatch d-4");
		expect(status).not.toContain("TASK-2  In Progress  Queued");
		expect(status).toContain("TASK-3  In Progress  Queued");
		expect(launchCount(cwd)).toBe(2);
		inbox(cwd, report("t-3", "d-4"), report("t-3", "d-4"));
		const next = await waitForStatus(cwd, "Dispatch d-5");
		expect(next).toContain("TASK-2  In Progress  Waiting for retry");
		expect(next).toContain("TASK-3  In Progress  Running");
		expect(launchCount(cwd)).toBe(3);
	});
	expect(log.match(/TASK-2.*succeeded.*Dispatch d-4/g)).toHaveLength(1);
}, 14000);

test("a rejected second launch stops dispatch but keeps tracking the first agent", async () => {
	const { cwd, env } = parallelProject();
	const worker = Bun.spawn([puk, "worker", "start"], {
		cwd,
		env: { ...env, FAILURE: "second-launch" },
		stdout: "pipe",
		stderr: "pipe",
		timeout: 10000,
	});
	try {
		const status = await waitForStatus(cwd, "agent_readiness");
		expect(status).toContain("Concurrency: 1/2");
		expect(status).toContain("In Progress: 1/2");
		expect(status).toContain("TASK-1  In Progress  Running");
		expect(status).not.toContain("Starting");
		expect(status).toContain("TASK-2  In Progress  Queued");
		expect(status).toContain("TASK-3  In Progress  Queued");
		checked(cwd, "backlog", "task", "create", "D", "-s", "In Progress");
		await waitForStatus(cwd, "TASK-4  In Progress  Queued");
		inbox(cwd, report("t-2", "d-3"));
		expect(await worker.exited).toBe(1);
		expect(await new Response(worker.stderr).text()).toMatch(
			/TASK-2.*agent_readiness/,
		);
		expect(await new Response(worker.stdout).text()).toMatch(
			/TASK-1.*succeeded.*0\/2.*Dispatch d-3/,
		);
		expect(
			JSON.parse(readFileSync(join(cwd, ".puk/state/TASK-1.json"), "utf8")),
		).toMatchObject({
			outcome: "succeeded",
			waiting: true,
		});
		expect(launchCount(cwd)).toBe(2);
	} finally {
		worker.kill();
		await worker.exited;
	}
}, 14000);

test("a confirmed second agent keeps both slots when saving its dispatch fails", async () => {
	const { cwd, env } = parallelProject();
	const file = ".puk/state/TASK-2.json";
	writeFileSync(join(cwd, "before-reply-4"), `mkdir ${file}.tmp`);
	const worker = Bun.spawn([puk, "worker", "start"], {
		cwd,
		env,
		stdout: "pipe",
		stderr: "pipe",
		timeout: 10000,
	});
	try {
		const full = await waitForStatus(cwd, "Dispatch stopped");
		expect(full).toContain("Concurrency: 2/2");
		expect(full).toContain("In Progress: 2/2");
		expect(full).toMatch(/TASK-2\s+In Progress\s+Running.*Dispatch d-4/);
		expect(full).not.toContain("TASK-2  In Progress  Queued");
		rmdirSync(join(cwd, `${file}.tmp`));
		inbox(cwd, report("t-2", "d-3"));
		const remaining = await waitForStatus(cwd, "TASK-1  In Progress  Waiting");
		expect(remaining).toContain("Concurrency: 1/2");
		expect(remaining).toContain("In Progress: 1/2");
		expect(remaining).toMatch(/TASK-2\s+In Progress\s+Running.*Dispatch d-4/);
		expect(remaining).toContain("TASK-3  In Progress  Queued");
		const state = () => JSON.parse(readFileSync(join(cwd, file), "utf8"));
		expect(state().orca.dispatchId).toBe("d-4");
		inbox(cwd, report("t-3", "d-4"));
		expect(await worker.exited).toBe(1);
		expect(state()).toMatchObject({ outcome: "succeeded", waiting: true });
		expect(await new Response(worker.stdout).text()).toMatch(
			/TASK-2.*succeeded.*0\/2.*Dispatch d-4/,
		);
		expect(launchCount(cwd)).toBe(2);
	} finally {
		worker.kill();
		await worker.exited;
	}
}, 14000);

test("the worker saves the last retry wait before exiting so only C starts on restart", async () => {
	const { cwd, env } = parallelProject();
	const file = ".puk/state/TASK-2.json";
	writeFileSync(join(cwd, "before-reply-4"), `mkdir ${file}.tmp`);
	inbox(cwd, report("t-2", "d-3"), report("t-3", "d-4"));
	const worker = Bun.spawn([puk, "worker", "start"], {
		cwd,
		env,
		stdout: "pipe",
		stderr: "pipe",
		timeout: 10000,
	});
	try {
		await waitForStatus(cwd, "Dispatch stopped");
		const status = await waitForStatus(cwd, "TASK-2  In Progress  Waiting");
		expect(status).toContain("Concurrency: 0/2");
		expect(status).toContain("TASK-1  In Progress  Waiting for retry");
		expect(status).toContain("TASK-3  In Progress  Queued");
		rmdirSync(join(cwd, `${file}.tmp`));
		expect(await worker.exited).toBe(1);
		expect(JSON.parse(readFileSync(join(cwd, file), "utf8"))).toMatchObject({
			orca: { dispatchId: "d-4" },
			outcome: "succeeded",
			waiting: true,
		});
	} finally {
		worker.kill();
		await worker.exited;
	}
	await withWorker(cwd, env, async () => {
		const status = await waitForStatus(cwd, "Dispatch d-5");
		expect(status).toContain("TASK-1  In Progress  Waiting for retry");
		expect(status).toContain("TASK-2  In Progress  Waiting for retry");
		expect(status).toMatch(/TASK-3\s+In Progress\s+Running.*Dispatch d-5/);
		expect(launchCount(cwd)).toBe(3);
	});
}, 16000);

test("a failed status snapshot stops dispatch but both agents can still report", async () => {
	const { cwd, env } = parallelProject();
	const temp = ".puk/state/worker/queue.tmp";
	writeFileSync(join(cwd, "before-reply-4"), `mkdir ${temp}`);
	inbox(cwd, report("t-2", "d-3"));
	const worker = Bun.spawn([puk, "worker", "start"], {
		cwd,
		env,
		stdout: "pipe",
		stderr: "pipe",
		timeout: 10000,
	});
	try {
		const first = join(cwd, ".puk/state/TASK-1.json");
		const deadline = Date.now() + 5000;
		while (worker.exitCode === null && Date.now() < deadline) {
			if (
				existsSync(first) &&
				JSON.parse(readFileSync(first, "utf8")).finishedAt
			)
				break;
			await Bun.sleep(70);
		}
		expect(JSON.parse(readFileSync(first, "utf8")).outcome).toBe("succeeded");
		rmdirSync(join(cwd, temp));
		const status = await waitForStatus(cwd, "Dispatch stopped");
		expect(status).toContain("Concurrency: 1/2");
		expect(status).toContain("In Progress: 1/2");
		expect(status).toContain("TASK-1  In Progress  Waiting for retry");
		expect(status).toMatch(/TASK-2\s+In Progress\s+Running.*Dispatch d-4/);
		expect(status).toContain("TASK-3  In Progress  Queued");
		inbox(cwd, report("t-3", "d-4"));
		expect(await worker.exited).toBe(1);
		expect(await new Response(worker.stderr).text()).toContain("queue.tmp");
		expect(await new Response(worker.stdout).text()).toMatch(
			/TASK-2.*succeeded.*0\/2.*Dispatch d-4/,
		);
		expect(launchCount(cwd)).toBe(2);
	} finally {
		worker.kill();
		await worker.exited;
	}
}, 14000);

test("a larger inbox request failing cannot undo a confirmed parallel report", () => {
	const { cwd, env } = parallelProject();
	inbox(cwd, report("t-2", "d-3"), ...Array(49).fill(report("other", "old")));
	const worker = Bun.spawnSync([puk, "worker", "start"], {
		cwd,
		env: { ...env, FAILURE: "history", PUK: puk },
		timeout: 10000,
	});
	expect(worker.stderr.toString()).toContain("history_unavailable");
	const status = readFileSync(join(cwd, "status-before-history-error"), "utf8");
	expect(status).toContain("Concurrency: 1/2");
	expect(status).toContain("In Progress: 1/2");
	expect(status).toContain("TASK-1  In Progress  Waiting for retry");
	expect(status).toMatch(/TASK-2\s+In Progress\s+Running.*Dispatch d-4/);
	expect(status).toContain("TASK-3  In Progress  Queued");
	expect(
		worker.stdout
			.toString()
			.match(/TASK-1.*succeeded.*\d+s.*1\/2.*Dispatch d-3/g),
	).toHaveLength(1);
	const state = (file: string) =>
		JSON.parse(readFileSync(join(cwd, file), "utf8"));
	const first = state("before-history-error");
	expect(first).toMatchObject({
		orca: { dispatchId: "d-3" },
		outcome: "succeeded",
		waiting: true,
	});
	expect(first.durationMs).toBeGreaterThan(0);
	expect(first.finishedAt).toBeGreaterThan(first.startedAt);
	expect(state(".puk/state/TASK-1.json")).toEqual(first);
	const second = state(".puk/state/TASK-2.json");
	expect(second.orca.dispatchId).toBe("d-4");
	expect(second.outcome).toBeUndefined();
	expect(second.finishedAt).toBeUndefined();
	expect(second.durationMs).toBeUndefined();
	expect(launchCount(cwd)).toBe(2);
}, 15000);

test("the next slot skips a card moved to a manual stage during worker-start", async () => {
	const { cwd, env } = parallelProject();
	writeFileSync(
		join(cwd, "before-reply-3"),
		'backlog task edit TASK-2 -s "To Do" > /dev/null',
	);
	await withWorker(cwd, env, async () => {
		const full = await waitForStatus(cwd, "Dispatch d-4");
		expect(full).toContain("TASK-1  In Progress  Running");
		expect(full).not.toContain("TASK-2");
		expect(full).toContain("TASK-3  In Progress  Running");
		expect(readFileSync(join(cwd, "spec"), "utf8")).toBe("Code TASK-3");
	});
}, 12000);

test("a pending Orca reply reserves both slots and removes the card from the queue", async () => {
	const { cwd, env } = parallelProject();
	writeFileSync(join(cwd, "before-reply-4"), '"$PUK" status > starting');
	const log = await withWorker(cwd, { ...env, PUK: puk }, async () => {
		const full = await waitForStatus(cwd, "Dispatch d-4");
		const starting = readFileSync(join(cwd, "starting"), "utf8");
		expect(starting).toContain("Concurrency: 2/2");
		expect(starting).toContain("In Progress: 2/2");
		expect(starting).toContain("TASK-1  In Progress  Running");
		expect(starting).toContain("TASK-2  In Progress  Starting  codex");
		expect(starting).not.toContain("TASK-2  In Progress  Queued");
		expect(starting).toContain("TASK-3  In Progress  Queued");
		expect(full).not.toContain("Starting");
		expect(full).toMatch(/TASK-2\s+In Progress\s+Running.*Dispatch d-4/);
	});
	expect(log).not.toContain("Starting");
	expect(log).toMatch(/TASK-2\s+In Progress\s+Running.*2\/2/);
}, 12000);

test("parallel agents keep their original slots until unique reports arrive out of order", async () => {
	const { cwd, env } = project();
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		`backlog_pull_interval: 1
concurrency: 2
stages:
  To Do: {agent: codex, prompt: "Code {{task.id}}"}
  In Progress: {agent: codex, concurrency: 1, prompt: "Review {{task.id}}"}
`,
	);
	const task = (...args: string[]) => checked(cwd, "backlog", "task", ...args);
	task("create", "A", "-s", "In Progress");
	task("create", "B", "-s", "In Progress", "--priority", "high");
	for (const name of ["C", "D", "E"]) task("create", name);
	const log = await withWorker(cwd, env, async () => {
		const full = await waitForStatus(cwd, "Dispatch d-4");
		expect(full).toContain("Concurrency: 2/2");
		expect(full).toContain("In Progress: 1/1");
		expect(full).toMatch(/TASK-2\s+In Progress\s+Running.*Dispatch d-3/);
		expect(full).toMatch(/TASK-3\s+To Do\s+Running.*Dispatch d-4/);
		expect(full.match(/TASK-\d+ .*Queued/g)).toEqual([
			"TASK-1  In Progress  Queued",
			"TASK-4  To Do  Queued",
			"TASK-5  To Do  Queued",
		]);

		// The moved high-priority card must neither relaunch nor free its review slot.
		task("edit", "TASK-2", "-s", "To Do");
		task("edit", "TASK-3", "-s", "Done");
		const second = report("t-3", "d-4");
		inbox(cwd, second);
		const next = await waitForStatus(cwd, "Dispatch d-5");
		expect(next).toMatch(/TASK-2\s+In Progress\s+Running.*Dispatch d-3/);
		expect(next).toMatch(/TASK-4\s+To Do\s+Running.*Dispatch d-5/);
		expect(next).toContain("TASK-1  In Progress  Queued");
		expect(next).not.toContain("TASK-3");

		inbox(cwd, second, second);
		task("create", "F");
		const duplicate = await waitForStatus(cwd, "TASK-6  To Do  Queued");
		expect(duplicate).toContain("Concurrency: 2/2");
		expect(duplicate).toContain("Dispatch d-3");
		expect(duplicate).toContain("Dispatch d-5");
		expect(launchCount(cwd)).toBe(3);

		inbox(cwd, second, report("t-2", "d-3"));
		const review = await waitForStatus(cwd, "Dispatch d-6");
		expect(review).toMatch(/TASK-1\s+In Progress\s+Running.*Dispatch d-6/);
		expect(review).toContain("TASK-2  To Do  Queued");
		expect(review).toContain("Dispatch d-5");

		inbox(cwd, report("t-4", "d-5", "failed"), report("t-5", "d-6"));
		const refilled = await waitForStatus(cwd, "Dispatch d-8");
		expect(refilled).toContain("In Progress: 0/1");
		expect(refilled).toMatch(/TASK-2\s+To Do\s+Running.*Dispatch d-7/);
		expect(refilled).toMatch(/TASK-5\s+To Do\s+Running.*Dispatch d-8/);
		expect(refilled).toContain("TASK-4  To Do  Waiting for retry");
		expect(refilled).toContain("TASK-1  In Progress  Waiting for retry");
		expect(refilled).toContain("TASK-6  To Do  Queued");
	});
	expect(log).toMatch(/TASK-3\s+To Do → Done.*1\/2/);
	expect(log).toMatch(/TASK-4\s+To Do\s+Running.*2\/2/);
	expect(log.match(/To Do → Done/g)).toHaveLength(1);
	expect(log).toContain(
		"Queued: TASK-1 (In Progress), TASK-4 (To Do), TASK-5 (To Do)",
	);
}, 20000);

test("manual handoff releases only the reported slot even below project capacity", async () => {
	const { cwd, env } = project();
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		`backlog_pull_interval: 1
concurrency: 3
stages:
  To Do: {human: true}
  In Progress: {agent: codex, concurrency: 2, prompt: "Code {{task.id}}"}
`,
	);
	const task = (...args: string[]) => checked(cwd, "backlog", "task", ...args);
	for (const name of ["A", "B", "C"]) task("create", name, "-s", "In Progress");
	const log = await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Dispatch d-4");
		for (const id of ["TASK-1", "TASK-2"]) task("edit", id, "-s", "To Do");
		task("create", "D", "-s", "In Progress");
		const moved = await waitForStatus(cwd, "TASK-4  In Progress  Queued");
		expect(moved).toContain("Concurrency: 2/3");
		expect(moved).toContain("In Progress: 2/2");
		expect(moved).toContain("TASK-3  In Progress  Queued");

		const first = report("t-2", "d-3");
		inbox(cwd, first, first);
		const next = await waitForStatus(cwd, "Dispatch d-5");
		expect(next).not.toContain("TASK-1");
		expect(next).toMatch(/TASK-2\s+In Progress\s+Running.*Dispatch d-4/);
		expect(next).toMatch(/TASK-3\s+In Progress\s+Running.*Dispatch d-5/);
		expect(next).toContain("TASK-4  In Progress  Queued");
		expect(next).toContain("Concurrency: 2/3");
	});
	expect(log).toMatch(/TASK-1\s+In Progress → To Do.*1\/3/);
	expect(launchCount(cwd)).toBe(3);
}, 16000);

test("a board failure after worker_done preserves the report across restart", async () => {
	const { cwd, env } = codingProject();
	checked(cwd, "backlog", "task", "create", "A", "-s", "In Progress");
	writeFileSync(
		join(cwd, ".puk/backlog"),
		`#!/bin/sh
if [ "$FAILURE" = board ] && [ -f sequence ]; then
 echo "board unavailable" >&2
 exit 1
fi
exec "${Bun.which("backlog")}" "$@"
`,
		{ mode: 0o755 },
	);
	inbox(cwd, report("t-2", "d-3"));
	const stopped = Bun.spawnSync([puk, "worker", "start"], {
		cwd,
		env: { ...env, FAILURE: "board" },
		timeout: 5000,
	});
	expect(stopped.stderr.toString()).toContain("board unavailable");
	await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Waiting for retry");
	});
	expect(launchCount(cwd)).toBe(1);
}, 12000);

test("only the exact worker_done frees the slot after an early move to manual review", async () => {
	const { cwd, env } = codingProject();
	for (const name of ["A", "B"])
		checked(cwd, "backlog", "task", "create", name, "-s", "In Progress");
	const log = await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Dispatch d-3");
		inbox(
			cwd,
			{ ...report("t-2", "d-3"), type: "status", body: "Finished" },
			report("t-3", "d-4"),
			report("t-2", "d-old"),
			{ ...report("t-2", "d-3"), run_id: "other" },
			report("other", "d-3"),
		);
		checked(cwd, "backlog", "task", "edit", "TASK-1", "-s", "To Do");
		checked(cwd, "backlog", "task", "create", "C", "-s", "In Progress");
		const pending = await waitForStatus(cwd, "TASK-3  In Progress  Queued");
		expect(pending).toContain("Dispatch d-3");
		expect(pending).toContain("TASK-2  In Progress  Queued");
		// The matching report is outside the initial inbox window.
		inbox(cwd, ...Array(50).fill(report("other", "old")), report("t-2", "d-3"));
		const next = await waitForStatus(cwd, "Dispatch d-4");
		expect(next).toContain("TASK-2  In Progress  Running");
		expect(next).not.toContain("TASK-1");
		const state = JSON.parse(
			readFileSync(join(cwd, ".puk/state/TASK-1.json"), "utf8"),
		);
		expect(state.durationMs).toBeGreaterThan(0);
		expect(state.outcome).toBe("succeeded");
		checked(cwd, "backlog", "task", "edit", "TASK-1", "-s", "In Progress");
		checked(cwd, "backlog", "task", "edit", "TASK-2", "-s", "To Do");
		inbox(cwd, report("t-3", "d-4"));
		const returned = await waitForStatus(cwd, "Dispatch d-5");
		expect(returned).toContain("TASK-1  In Progress  Running");
	});
	expect(log).toContain("In Progress → To Do");
}, 16000);

test("failed worker_done without a move frees capacity but waits for a new stage visit, even after restart", async () => {
	const { cwd, env } = codingProject();
	checked(cwd, "backlog", "task", "create", "A", "-s", "In Progress");
	await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Dispatch d-3");
		inbox(cwd, report("t-2", "d-3", "failed"));
		const stopped = await waitForStatus(cwd, "Waiting for retry");
		expect(stopped).toContain("Concurrency: 0/1");
		expect(stopped).not.toContain("Queued");
	});
	await withWorker(
		cwd,
		env,
		async () => {
			const preview = await waitForStatus(cwd, "Worker: running");
			expect(preview).toContain("Waiting for retry");
			expect(preview).not.toContain("Queued");
			checked(cwd, "backlog", "task", "edit", "TASK-1", "-s", "To Do");
			await waitForStatus(cwd, "Queue is empty");
		},
		"--preview",
	);
	// A preview must not clear the live worker's retry guard.
	checked(cwd, "backlog", "task", "edit", "TASK-1", "-s", "In Progress");
	await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Waiting for retry");
		checked(cwd, "backlog", "task", "edit", "TASK-1", "-s", "To Do");
		await waitForStatus(cwd, "Queue is empty");
		checked(cwd, "backlog", "task", "edit", "TASK-1", "-s", "In Progress");
		await waitForStatus(cwd, "Dispatch d-4");
	});
	expect(launchCount(cwd)).toBe(2);
}, 16000);

test("coding, review, rework and human return use fresh dispatches and share notes and edits", async () => {
	const { cwd, env } = project();
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		`backlog_pull_interval: 1
stages:
  To Do: {agent: codex, prompt: "Code {{task.id}}"}
  In Progress: {agent: codex, prompt: "Review {{task.id}}"}
  Done: {human: true}
`,
	);
	checked(cwd, "git", "init", "-q");
	checked(cwd, "backlog", "task", "create", "A");
	function move(status: string, note: string) {
		checked(
			cwd,
			"backlog",
			"task",
			"edit",
			"TASK-1",
			"-s",
			status,
			"--append-notes",
			note,
		);
	}
	await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Dispatch d-3");
		writeFileSync(join(cwd, "work.txt"), "unfinished");
		move("In Progress", "First attempt");
		inbox(cwd, report("t-2", "d-3"));
		await waitForStatus(cwd, "Dispatch d-4");
		expect(readFileSync(join(cwd, "spec"), "utf8")).toContain("Review TASK-1");
		checked(cwd, "backlog", "task", "edit", "TASK-1", "-t", "Validate input");
		move("To Do", "Fix missing validation");
		inbox(cwd, report("t-2", "d-3"), report("t-3", "d-4"));
		await waitForStatus(cwd, "Dispatch d-5");
		expect(readFileSync(join(cwd, "spec"), "utf8")).toContain("Code TASK-1");
		expect(readFileSync(join(cwd, "context"), "utf8")).toContain(
			"Fix missing validation",
		);
		expect(readFileSync(join(cwd, "context"), "utf8")).toContain("unfinished");
		move("In Progress", "Validation added");
		inbox(cwd, report("t-4", "d-5"));
		await waitForStatus(cwd, "Dispatch d-6");
		move("Done", "Approved");
		inbox(cwd, report("t-5", "d-6"));
		await waitForStatus(cwd, "Concurrency: 0/1");
		move("To Do", "Reopen manually");
		await waitForStatus(cwd, "Dispatch d-7");
		const titles = launchArgs(cwd).flatMap((arg, index, args) =>
			arg === "--task-title" ? [args[index + 1]] : [],
		);
		expect(titles).toEqual([
			"TASK-1 - To Do - A",
			"TASK-1 - In Progress - A",
			"TASK-1 - To Do - Validate input",
			"TASK-1 - In Progress - Validate input",
			"TASK-1 - To Do - Validate input",
		]);
		expect(
			checked(cwd, "git", "status", "--short", "--", "work.txt"),
		).toContain("?? work.txt");
	});
}, 24000);

test("max_runs counts each card and stage separately across review returns and restarts", async () => {
	const { cwd, env } = project();
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		`backlog_pull_interval: 1
stages:
  To Do: {agent: codex, max_runs: 2, prompt: "Code {{task.id}}"}
  In Progress: {agent: codex, max_runs: 2, prompt: "Review {{task.id}}"}
`,
	);
	checked(cwd, "backlog", "task", "create", "A");
	await withWorker(cwd, env, async () => {
		for (const n of [3, 4, 5, 6]) {
			await waitForStatus(cwd, `Dispatch d-${n}`);
			const stage = n % 2 ? "In Progress" : "To Do";
			checked(cwd, "backlog", "task", "edit", "TASK-1", "-s", stage);
			inbox(cwd, report(`t-${n - 1}`, `d-${n}`));
		}
		await waitForStatus(cwd, "TASK-1  To Do  Max runs reached");
	});
	checked(cwd, "backlog", "task", "create", "B");
	const log = await withWorker(cwd, env, async () => {
		const status = await waitForStatus(cwd, "TASK-2  To Do  Running");
		expect(status).toContain("TASK-1  To Do  Max runs reached");
		inbox(cwd, report("t-6", "d-7"));
		await waitForStatus(cwd, "TASK-2  To Do  Waiting for retry");
		expect(launchCount(cwd)).toBe(5);
	});
	expect(log).toContain("TASK-1  To Do  Max runs reached");
	expect(log).toContain("TASK-2  To Do  Waiting for retry");
}, 20000);

test("an empty or incomplete run record stops a restart before the card can be dispatched again", async () => {
	const { cwd, env } = codingProject();
	checked(cwd, "backlog", "task", "create", "A", "-s", "In Progress");
	await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Dispatch d-3");
	});
	const path = join(cwd, ".puk/state/TASK-1.json");
	const active = JSON.parse(readFileSync(path, "utf8"));
	inbox(cwd, report("t-2", "d-3"));
	await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Waiting for retry");
	});
	const finished = JSON.parse(readFileSync(path, "utf8"));
	for (const contents of [
		"",
		'{"taskId":',
		'{"taskId":"TASK-1","orca":{}}',
		JSON.stringify({ ...active, finishedAt: Date.now() }),
		JSON.stringify({ ...finished, waiting: undefined }),
		JSON.stringify({ ...finished, outcome: "unknown" }),
		JSON.stringify({ ...finished, durationMs: -1 }),
		JSON.stringify({ ...finished, finishedAt: undefined }),
		JSON.stringify({ ...finished, runsByStage: null }),
		JSON.stringify({ ...finished, runsByStage: {} }),
		JSON.stringify({
			...finished,
			runsByStage: { "In Progress": 1, Other: 0.5 },
		}),
	]) {
		writeFileSync(path, contents);
		const restart = Bun.spawnSync([puk, "worker", "start"], {
			cwd,
			env,
			timeout: 3000,
		});
		expect(launchCount(cwd)).toBe(1);
		expect(restart.exitCode).toBe(1);
		expect(restart.stderr.toString(), contents).toContain("TASK-1.json");
	}
}, 20000);

test("retry of an unchanged subtask waits for dependencies and a free slot, then runs once", async () => {
	const { cwd, env } = codingProject();
	const task = (...args: string[]) => checked(cwd, "backlog", "task", ...args);
	task("create", "Parent");
	task("create", "A", "--parent", "TASK-1", "-s", "In Progress");
	task("create", "B", "-s", "In Progress");
	task("create", "Dependency");
	await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Dispatch d-3");
		inbox(cwd, report("t-2", "d-3"));
		const busy = await waitForStatus(cwd, "Dispatch d-4");
		expect(busy).toContain("TASK-1.1  In Progress  Waiting for retry");
		const russian = run(cwd, [puk, "status"], env.PATH, { LC_ALL: "ru" });
		expect(russian.out).toContain("TASK-1.1  In Progress  Ожидает повтора");
		expect(russian.out).toContain("TASK-2  In Progress  Выполняется");
		expect(run(cwd, [puk, "retry", "1.1"]).code).toBe(1);
		expect(run(cwd, [puk, "retry", "TASK-2"]).code).toBe(1);
		task("edit", "TASK-1.1", "--dep", "TASK-3");
		checked(cwd, puk, "retry", "TASK-1.1");
		task("create", "Sentinel", "-s", "In Progress");
		const blocked = await waitForStatus(cwd, "TASK-4  In Progress  Queued");
		expect(blocked).not.toContain("TASK-1.1  In Progress  Queued");
		task("edit", "TASK-3", "-s", "Done");
		const queued = await waitForStatus(cwd, "TASK-1.1  In Progress  Queued");
		expect(queued).toContain("TASK-2  In Progress  Running");
		expect(launchCount(cwd)).toBe(2);
		inbox(cwd, report("t-3", "d-4"));
		const retry = await waitForStatus(cwd, "Dispatch d-5");
		expect(retry).toContain("TASK-1.1  In Progress  Running");
		inbox(cwd, report("t-4", "d-5"));
		const next = await waitForStatus(cwd, "Dispatch d-6");
		expect(next).toContain("TASK-1.1  In Progress  Waiting for retry");
		expect(next).toContain("TASK-2  In Progress  Waiting for retry");
		expect(next).toContain("TASK-4  In Progress  Running");
	});
}, 20000);

test("a stage removed from the board no longer offers a retry in status or the CLI", async () => {
	const { cwd, env } = codingProject();
	checked(cwd, "backlog", "task", "create", "A", "-s", "In Progress");
	await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Dispatch d-3");
		inbox(cwd, report("t-2", "d-3"));
		await waitForStatus(cwd, "Waiting for retry");
	});
	writeFileSync(
		join(cwd, ".puk/backlog"),
		`#!/bin/sh
if [ "$1" = statistics ]; then
 echo '{"scope":{"statuses":["To Do","Done"]}}'
else
 exec "${Bun.which("backlog")}" "$@"
fi
`,
		{ mode: 0o755 },
	);
	await withWorker(cwd, env, async () => {
		const status = await waitForStatus(cwd, "Concurrency: 0/1");
		const retry = run(cwd, [puk, "retry", "TASK-1"], env.PATH);
		expect(retry.err).toContain("is not at an automatic stage");
		expect(status).not.toContain("TASK-1");
		expect(launchCount(cwd)).toBe(1);
	});
}, 12000);

test("a stale board response cannot cancel a retry requested after the card returned", async () => {
	const { cwd, env } = project();
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		`backlog_pull_interval: 1
stages:
  In Progress: {agent: codex, max_runs: 1, prompt: "Code {{task.id}}"}
`,
	);
	checked(cwd, "backlog", "task", "create", "A", "-s", "In Progress");
	await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Dispatch d-3");
		checked(cwd, "backlog", "task", "edit", "TASK-1", "-s", "To Do");
		inbox(cwd, report("t-2", "d-3"));
		await waitForStatus(cwd, "Concurrency: 0/1");

		// Hold one To Do snapshot until the operator has requested a retry.
		writeFileSync(
			join(cwd, ".puk/backlog"),
			`#!/bin/sh
set -e
backlog="${Bun.which("backlog")}"
if [ "$1 $2" = "task list" ] && [ ! -f old-board ]; then
 "$backlog" "$@" > old-board
 "$backlog" task edit TASK-1 -s "In Progress" >/dev/null
 "${puk}" retry TASK-1 >/dev/null
 cat old-board
else
 exec "$backlog" "$@"
fi
`,
			{ mode: 0o755 },
		);
		const status = await waitForStatus(cwd, "Dispatch d-4");
		expect(status).toContain("TASK-1  In Progress  Running");
		expect(launchCount(cwd)).toBe(2);
	});
}, 15000);

test("retry above max_runs survives preview, respects stage capacity and grants only one extra attempt", async () => {
	const { cwd, env } = project();
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		`backlog_pull_interval: 1
concurrency: 2
stages:
  In Progress: {agent: codex, max_runs: 1, concurrency: 1, prompt: "Code {{task.id}}"}
  To Do: {human: true}
`,
	);
	const task = (...args: string[]) => checked(cwd, "backlog", "task", ...args);
	task("create", "A", "-s", "In Progress");
	task("create", "B", "-s", "In Progress");
	const move = (stage: string) => task("edit", "TASK-1", "-s", stage);
	await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Dispatch d-3");
		move("To Do");
		inbox(cwd, report("t-2", "d-3"));
		await waitForStatus(cwd, "Dispatch d-4");
		move("In Progress");
		await waitForStatus(cwd, "Max runs reached");
		checked(cwd, puk, "retry", "TASK-1");
		const queued = await waitForStatus(cwd, "TASK-1  In Progress  Queued");
		expect(queued).toContain("Concurrency: 1/2");
		expect(queued).toContain("In Progress: 1/1");
		expect(launchCount(cwd)).toBe(2);
		inbox(cwd, report("t-3", "d-4"));
		await waitForStatus(cwd, "Dispatch d-5");
		move("To Do");
		inbox(cwd, report("t-4", "d-5"));
		await waitForStatus(cwd, "Concurrency: 0/2");
		move("In Progress");
		await waitForStatus(cwd, "TASK-1  In Progress  Max runs reached");
	});
	checked(cwd, puk, "retry", "TASK-1");
	await withWorker(
		cwd,
		env,
		async () => {
			await waitForStatus(cwd, "TASK-1  In Progress  Queued");
			expect(launchCount(cwd)).toBe(3);
		},
		"--preview",
	);
	await withWorker(cwd, env, async () => {
		await waitForStatus(cwd, "Dispatch d-6");
		expect(launchCount(cwd)).toBe(4);
	});
}, 24000);

test("terminal and redirected logs never repeat a running agent after a minute", async () => {
	function longRun() {
		const fixture = codingProject();
		const { cwd } = fixture;
		checked(cwd, "backlog", "task", "create", "Long run", "-s", "In Progress");
		checked(cwd, "backlog", "task", "create", "Waiting", "-s", "In Progress");
		writeFileSync(
			join(cwd, ".puk/puk.yml"),
			"backlog_pull_interval: 4\nstages: {In Progress: {agent: codex, prompt: Work}}",
		);
		return fixture;
	}
	const { cwd, env } = longRun();
	const terminal = longRun();
	const plain = longRun();
	const file = longRun();
	const path = join(file.cwd, "worker.log");
	const writer = Bun.spawn([puk, "worker", "start"], {
		cwd: file.cwd,
		env: { ...file.env, NO_COLOR: "1" },
		stdout: Bun.file(path),
		stderr: "pipe",
	});
	const tty = terminalWorker(terminal.cwd, terminal.env);
	const lines = terminalWorker(plain.cwd, plain.env, { flags: ["--plain"] });
	try {
		const log = await withWorker(cwd, { ...env, NO_COLOR: "1" }, async () => {
			await waitForStatus(cwd, "Dispatch d-3");
			await tty.waitFor(/Running.*Long run/);
			await lines.waitFor(/Running.*Long run/);
			await waitForStatus(file.cwd, "Dispatch d-3");
			await Bun.sleep(65000);
			for (const project of [cwd, terminal.cwd, plain.cwd, file.cwd]) {
				expect(checked(project, puk, "status")).toMatch(
					/Running.*1m .*Dispatch d-3/,
				);
				expect(launchCount(project)).toBe(1);
			}
		});
		for (const journal of [
			log,
			lines.output().replaceAll("\r\n", "\n"),
			readFileSync(path, "utf8"),
		]) {
			expect(journal.match(/Running/g)).toHaveLength(1);
			expect(journal.match(/Dispatch d-3/g)).toHaveLength(1);
			expect(journal.match(/Queued: TASK-2/g)).toHaveLength(1);
			expect(journal).not.toMatch(/\r|Next check/);
			expect(journal).not.toContain("\x1b");
		}
		expect(
			tty
				.screen()
				.split("Active agents")[0]
				?.match(/Running/g),
		).toHaveLength(1);
		expect(tty.screen()).toMatch(
			/Active agents {2}1\/1\n● Running.*Long run\n.*1m /,
		);
		expect(tty.screen().split("Active agents")[0]).not.toContain("TASK-2");
		expect(tty.screen()).toContain("TASK-2  In Progress  Waiting");
		expect(tty.screen()).not.toMatch(/Dispatch|Starting/);
	} finally {
		writer.kill();
		await Promise.all([writer.exited, tty.stop(), lines.stop()]);
	}
}, 120000);

// Join wrapped events in scrollback, but keep the physical rows of the live block.
function terminalScreen(terminal: Terminal, grayOnly = false) {
	const buffer = terminal.buffer.active;
	const cursor = buffer.baseY + buffer.cursorY;
	const lines: string[] = [];
	for (let row = 0; row < buffer.length; row++) {
		const line = buffer.getLine(row);
		if (!line) continue;
		const continued = row + 1 < cursor && buffer.getLine(row + 1)?.isWrapped;
		let text = line.translateToString(!continued);
		if (grayOnly) {
			text = "";
			for (let column = 0; column < line.length; column++) {
				const cell = line.getCell(column);
				text += cell?.getFgColor() === 8 ? cell.getChars() : " ";
			}
		}
		if (row < cursor && line.isWrapped) lines[lines.length - 1] += text;
		else lines.push(continued ? text : text.trimEnd());
	}
	while (!lines.at(-1) && lines.length > cursor + 1) lines.pop();
	return lines.join("\n");
}

function terminalWorker(
	cwd: string,
	env: NodeJS.ProcessEnv,
	{
		flags = [],
		cols = 100,
		color = false,
		command = [puk],
	}: {
		flags?: string[];
		cols?: number;
		color?: boolean;
		command?: string[];
	} = {},
) {
	let output = "";
	const terminal = new Terminal({ cols, rows: 24, allowProposedApi: true });
	let rendered = Promise.resolve();
	const decoder = new TextDecoder();
	const worker = Bun.spawn([...command, "worker", "start", ...flags], {
		cwd,
		env: {
			...env,
			NO_COLOR: color ? undefined : "1",
			FORCE_COLOR: color ? "1" : undefined,
		},
		terminal: {
			cols,
			data(_, bytes) {
				const chunk = decoder.decode(bytes, { stream: true });
				output += chunk;
				rendered = new Promise<void>((resolve) =>
					terminal.write(chunk, resolve),
				);
			},
		},
	});
	const screen = (grayOnly = false) => terminalScreen(terminal, grayOnly);
	function resize(columns: number, rows: number) {
		terminal.resize(columns, rows);
		worker.terminal?.resize(columns, rows);
	}
	async function exited() {
		const code = await worker.exited;
		await rendered;
		return code;
	}
	async function waitFor(pattern: RegExp) {
		const end = Date.now() + 7000;
		while (!pattern.test(screen())) {
			if (Date.now() > end || worker.exitCode !== null)
				throw new Error(screen());
			await Bun.sleep(40);
		}
		return screen();
	}
	async function stop() {
		worker.kill("SIGINT");
		await exited();
		worker.terminal?.close();
	}
	return {
		worker,
		waitFor,
		screen,
		resize,
		exited,
		stop,
		output: () => output,
	};
}

for (const locale of ["en_US.UTF-8", "ru_RU.UTF-8"]) {
	const ru = locale === "ru_RU.UTF-8";
	const header = ru ? "Активные агенты" : "Active agents";
	const running = ru ? "Выполняется" : "Running";
	const starting = ru ? "Запускается" : "Starting";
	const unit = ru ? " с" : "s";
	const queued = ru ? "В очереди" : "Queued";
	const preview = ru ? "Предпросмотр" : "Preview";
	const timer = ru ? "Следующая проверка через" : "Next check in";
	const stageLimit = ru ? "Лимит этапа" : "Stage limit";
	const attention = ru ? "Требуют внимания" : "Needs attention";
	const waiting = ru ? "Ожидает повтора" : "Waiting for retry";
	const maxRuns = ru ? "Достигнут лимит запусков" : "Max runs reached";

	test(`a failed pre-launch snapshot immediately restores the queue and capacity (${locale})`, async () => {
		const { cwd, env } = parallelProject();
		const path = join(cwd, ".puk/puk.yml");
		const config = readFileSync(path, "utf8");
		writeFileSync(path, config.replace("concurrency: 2", "concurrency: 1"));
		await withWorker(cwd, env, async () => {
			await waitForStatus(cwd, "Dispatch d-3");
		});
		// Only the new attempt includes the large model name. The previous snapshot fits.
		writeFileSync(
			path,
			config
				.replace("interval: 1", "interval: 30")
				.replace("agent: codex", `agent: codex, model: ${"m".repeat(9000)}`),
		);
		const tty = terminalWorker(
			cwd,
			{ ...env, LC_ALL: locale },
			{
				command: [
					"bash",
					"-c",
					'trap "" XFSZ; ulimit -f 8; exec "$@"',
					"bash",
					puk,
				],
			},
		);
		try {
			const error = ru ? "Ошибка записи снимка" : "Could not save the snapshot";
			const screen = await tty.waitFor(
				new RegExp(`⚠ .*${error}[\\s\\S]*${timer}`),
			);
			expect(screen).toMatch(new RegExp(`⚠ .*${error}.*\\n${header}  1/2`));
			expect(screen).not.toContain(starting);
			expect(screen).toContain(
				`${queued}  2\nTASK-2  In Progress  B\nTASK-3  In Progress  C`,
			);
			expect(screen).not.toContain(`${stageLimit} 2/2`);
			const status = checked(cwd, puk, "status");
			expect(status).toContain("Concurrency: 1/2");
			expect(status.match(/Queued/g)).toHaveLength(2);
			expect(launchCount(cwd)).toBe(1);
		} finally {
			await tty.stop();
		}
	}, 15000);

	test(`configuration warnings persist above active runs until dispatch resumes (${locale})`, async () => {
		const { cwd, env } = parallelProject();
		const path = join(cwd, ".puk/puk.yml");
		const config = readFileSync(path, "utf8");
		const paused = ru ? "Выдача приостановлена" : "Dispatch paused";
		const resumed = ru ? "Выдача возобновлена" : "Dispatch resumed";
		const tty = terminalWorker(cwd, { ...env, LC_ALL: locale });
		try {
			await waitForStatus(cwd, "Dispatch d-4");
			writeFileSync(path, config.replace("concurrency: 2", "concurrency: 0"));
			await waitForStatus(cwd, "Dispatch stopped");
			inbox(cwd, report("t-2", "d-3"));
			const first = await tty.waitFor(
				new RegExp(`✓ TASK-1.*1/2[\\s\\S]*${header}  1/2`),
			);
			expect(first).toMatch(
				new RegExp(`⚠ ${paused}.*concurrency.*\\n${header}`),
			);
			writeFileSync(path, config.replace("interval: 1", "interval: 0"));
			const changed = await tty.waitFor(
				new RegExp(`⚠ ${paused}.*backlog_pull_interval.*\\n${header}`),
			);
			expect(changed).toContain(`${running}  TASK-2`);
			expect(changed).toContain(`${attention}  1`);
			expect(changed).toContain(`${queued}  1`);
			expect(launchCount(cwd)).toBe(2);
			tty.resize(75, 7);
			const low = await tty.waitFor(new RegExp(`${queued} \\+1`));
			const block = low.slice(low.lastIndexOf(`⚠ ${paused}`));
			expect(block.split("\n")).toHaveLength(7);
			expect(block).toContain(`${running}  TASK-2`);
			expect(block).toContain(`TASK-1  In Progress  A · ${waiting}`);
			expect(block).not.toContain("TASK-3");
			tty.resize(25, 5);
			const narrow = await tty.waitFor(/TASK-2 In Progress\n/);
			const rows = narrow.trimEnd().split("\n").slice(-5);
			expect(rows[0]).toContain("⚠");
			expect(rows.at(-1)?.match(/\+1/g)).toHaveLength(2);
			expect(rows.join(" ")).not.toMatch(/TASK-[13]/);
			tty.resize(100, 24);
			const restored = await tty.waitFor(new RegExp(`${queued}  1\\nTASK-3`));
			expect(restored.match(/TASK-3/g)).toHaveLength(1);
			// A temporary repair that fails again during the board read never resumed dispatch.
			writeFileSync(
				join(cwd, ".puk/backlog"),
				`#!/bin/sh
if [ "$1 $2" = "task list" ] && grep -q '^backlog_pull_interval: 1' .puk/puk.yml && [ -f invalid.yml ]; then
  mv invalid.yml .puk/puk.yml
fi
exec "${Bun.which("backlog")}" "$@"
`,
				{ mode: 0o755 },
			);
			writeFileSync(
				join(cwd, "invalid.yml"),
				config.replace("concurrency: 2", "concurrency: 0"),
			);
			writeFileSync(path, config);
			await tty.waitFor(new RegExp(`⚠ ${paused}.*concurrency.*\\n${header}`));
			expect(tty.screen()).not.toContain(resumed);
			writeFileSync(path, config);
			const repaired = await tty.waitFor(new RegExp(`${running}.*TASK-3`));
			expect(repaired).not.toContain(`⚠ ${paused}`);
			expect(repaired.split(paused)).toHaveLength(4);
			expect(repaired.split(resumed)).toHaveLength(2);
			expect(launchCount(cwd)).toBe(3);
		} finally {
			await tty.stop();
		}
	}, 20000);

	test(`attention identifies a failed launch while the card remains eligible (${locale})`, async () => {
		const { cwd, env } = parallelProject();
		const tty = terminalWorker(cwd, {
			...env,
			LC_ALL: locale,
			FAILURE: "second-launch",
		});
		try {
			const failed = await tty.waitFor(
				new RegExp(`agent_readiness[\\s\\S]*${queued}  2\\nTASK-2`),
			);
			expect(failed).toMatch(
				new RegExp(
					`${attention}  1\\n⚠ TASK-2  In Progress  B · .*agent_readiness`,
				),
			);
			expect(checked(cwd, puk, "status")).toContain(
				"TASK-2  In Progress  Queued",
			);
			checked(cwd, "backlog", "task", "edit", "TASK-2", "-s", "To Do");
			const moved = await tty.waitFor(new RegExp(`${queued}  1\\nTASK-3`));
			expect(moved).not.toContain(attention);
			expect(moved).toContain(`${running}  TASK-1`);
			expect(launchCount(cwd)).toBe(2);
		} finally {
			await tty.stop();
		}
	}, 15000);

	test(`attention follows the current reason and disappears on retry (${locale})`, async () => {
		const { cwd, env } = codingProject();
		checked(cwd, "backlog", "task", "create", "Build", "-s", "In Progress");
		writeFileSync(
			join(cwd, ".puk/puk.yml"),
			"backlog_pull_interval: 1\nstages: {In Progress: {agent: codex, prompt: Work, max_runs: 1}}",
		);
		const tty = terminalWorker(cwd, { ...env, LC_ALL: locale });
		try {
			await waitForStatus(cwd, "Dispatch d-3");
			checked(cwd, "backlog", "task", "edit", "TASK-1", "-t", "Build again");
			inbox(cwd, report("t-2", "d-3", "failed"));
			const first = await tty.waitFor(/✗ TASK-1.*0\/1[\s\S]*\d+[ сs]+$/);
			expect(first).toContain(
				`${attention}  1\n⚠ TASK-1  In Progress  Build again · ${waiting}`,
			);
			checked(cwd, "backlog", "task", "edit", "TASK-1", "-s", "To Do");
			const idle = await tty.waitFor(/Queue is empty|Очередь пуста/);
			expect(idle).not.toContain(attention);
			checked(cwd, "backlog", "task", "edit", "TASK-1", "-s", "In Progress");
			const limited = await tty.waitFor(
				new RegExp(`${attention}  1\\n.*Build again · ${maxRuns}`),
			);
			expect(limited.split(attention).at(-1)).not.toContain(waiting);
			checked(cwd, puk, "retry", "TASK-1");
			await waitForStatus(cwd, "Dispatch d-4");
			const retried = await tty.waitFor(
				new RegExp(`${running}.*TASK-1.*Build again`),
			);
			expect(retried).not.toContain(attention);
			expect(launchCount(cwd)).toBe(2);
		} finally {
			await tty.stop();
		}
	}, 20000);

	test(`narrow attention headings retain the total and hidden count separately from the queue (${locale})`, async () => {
		const { cwd, env } = codingProject();
		mkdirSync(join(cwd, ".puk/state"), { recursive: true });
		for (let n = 1; n <= 12; n++) {
			checked(
				cwd,
				"backlog",
				"task",
				"create",
				`Work ${n}`,
				"-s",
				"In Progress",
			);
			if (n > 10) continue;
			writeFileSync(
				join(cwd, `.puk/state/TASK-${n}.json`),
				JSON.stringify({
					taskId: `TASK-${n}`,
					stage: "In Progress",
					agent: "codex",
					orca: { runId: "r-1", taskId: `t-${n}`, dispatchId: `d-${n}` },
					startedAt: 0,
					finishedAt: 1000,
					durationMs: 1000,
					outcome: "failed",
					waiting: true,
				}),
			);
		}
		const tty = terminalWorker(
			cwd,
			{ ...env, LC_ALL: locale },
			{ flags: ["--preview"] },
		);
		try {
			await tty.waitFor(new RegExp(`${queued}  2\\nTASK-11`));
			tty.resize(80, 5);
			await tty.waitFor(new RegExp(`${attention}  10 · \\+8`));
			tty.resize(25, 5);
			const narrow = await tty.waitFor(/⚠ TASK-1 In Progress/);
			const block = narrow.split("\n").slice(-5);
			expect(block[1]).toContain("10 · +8");
			expect(block[4]).toContain("+2");
			expect(block.join(" ").match(/TASK-\d+/g)).toEqual(["TASK-1", "TASK-2"]);
			tty.resize(100, 24);
			const wide = await tty.waitFor(new RegExp(`${queued}  2\\nTASK-11`));
			expect(wide).not.toMatch(/\+[28]/);
		} finally {
			await tty.stop();
		}
	}, 20000);

	test(`a long live queue counts only the cards hidden at the current height (${locale})`, async () => {
		const { cwd, env } = parallelProject();
		for (const name of ["D", "E", "F", "G", "H"])
			checked(cwd, "backlog", "task", "create", name, "-s", "In Progress");
		writeFileSync(
			join(cwd, ".puk/puk.yml"),
			"concurrency: 2\nstages: {In Progress: {agent: codex, concurrency: 1, prompt: Work}}",
		);
		const tty = terminalWorker(cwd, { ...env, LC_ALL: locale });
		try {
			const wide = await tty.waitFor(new RegExp(`TASK-6.*${stageLimit} 1/1`));
			expect(wide).toContain(`${header}  1/2`);
			expect(wide).toContain(`${queued}  7 · +2`);
			tty.resize(45, 7);
			const low = await tty.waitFor(new RegExp(`${queued}  7 · \\+5`));
			expect(
				low
					.split(queued)
					.at(-1)
					?.match(/TASK-\d+/g),
			).toEqual(["TASK-2", "TASK-3"]);
			expect(low).not.toContain("+2");
			expect(checked(cwd, puk, "status").match(/Queued/g)).toHaveLength(7);
			expect(launchCount(cwd)).toBe(1);
		} finally {
			await tty.stop();
		}
	}, 15000);

	test(`a full stage stays in the queue while another stage starts (${locale})`, async () => {
		const { cwd, env } = parallelProject();
		checked(cwd, "backlog", "task", "create", "Earlier", "-s", "To Do");
		writeFileSync(
			join(cwd, ".puk/puk.yml"),
			`concurrency: 3
stages:
  In Progress: {agent: codex, concurrency: 1, prompt: Work}
  To Do: {agent: codex, prompt: Plan}
`,
		);
		const tty = terminalWorker(cwd, { ...env, LC_ALL: locale });
		try {
			const screen = await tty.waitFor(new RegExp(`${running}.*TASK-4.*To Do`));
			expect(screen).toContain(`${header}  2/3`);
			expect(screen).toContain(
				`${queued}  2\nTASK-2  In Progress  B · ${stageLimit} 1/1\nTASK-3  In Progress  C · ${stageLimit} 1/1`,
			);
			expect(screen.split(header)[0]).not.toMatch(/TASK-[23]/);
			expect(launchCount(cwd)).toBe(2);
		} finally {
			await tty.stop();
		}
	}, 15000);

	test(`preview fits stage limits at 80 columns and keeps idle on one line (${locale})`, async () => {
		const { cwd, env } = project();
		checked(cwd, "backlog", "task", "create", "Build", "-s", "In Progress");
		const path = join(cwd, ".puk/puk.yml");
		const stages = ["Planning", "Development", "Code Review", "In Progress"];
		function configure(names: string[]) {
			writeFileSync(
				path,
				[
					"backlog_pull_interval: 1",
					"concurrency: 3",
					"stages:",
					...names.map((name) => `  ${name}: {human: false, concurrency: 1}`),
				].join("\n"),
			);
		}
		configure(stages);
		const tty = terminalWorker(
			cwd,
			{ ...env, LC_ALL: locale },
			{ flags: ["--preview"], cols: 80 },
		);
		try {
			const first = await tty.waitFor(new RegExp(`TASK-1.*Build\\n${timer}`));
			expect(first).toContain(`${preview}  0/3`);
			for (const stage of stages) expect(first).toContain(`${stage} 0/1`);
			configure(["In Progress"]);
			checked(cwd, "backlog", "task", "edit", "TASK-1", "-s", "To Do");
			const idle = await tty.waitFor(/Queue is empty|Очередь пуста/);
			expect(idle.split("\n").at(-1)).toMatch(
				new RegExp(`${preview}.*0/3.*In Progress 0/1.*\\d+${unit}$`),
			);
			expect(idle).not.toMatch(/TASK-1|Planning|Code Review/);
			tty.resize(45, 5);
			await tty.waitFor(
				new RegExp(`^${preview} 0/3 · In Progress 0/1 · \\d+${unit}$`, "m"),
			);
		} finally {
			await tty.stop();
		}
	}, 15000);

	test(`preview shows the first five in board order and collapses to idle without Orca (${locale})`, async () => {
		const { cwd, env } = parallelProject();
		const path = join(cwd, ".puk/puk.yml");
		for (const name of ["D", "E", "F", "G"])
			checked(cwd, "backlog", "task", "create", name, "-s", "In Progress");
		checked(cwd, "backlog", "task", "edit", "TASK-7", "--priority", "high");
		writeFileSync(
			env.ORCA_CLI_COMMAND,
			"#!/bin/sh\ntouch orca-called\nexit 1\n",
		);
		const tty = terminalWorker(
			cwd,
			{ ...env, LC_ALL: locale },
			{ flags: ["--preview"] },
		);
		try {
			const first = await tty.waitFor(new RegExp(`${timer} \\d+${unit}$`));
			expect(first).toContain(`${preview}  0/2`);
			expect(first).toContain("In Progress 0/2");
			expect(first).toContain(`${queued}  7 · +2`);
			expect(first.match(/TASK-\d+ {2}In Progress {2}[A-G]/g)).toEqual([
				"TASK-7  In Progress  G",
				"TASK-1  In Progress  A",
				"TASK-2  In Progress  B",
				"TASK-3  In Progress  C",
				"TASK-4  In Progress  D",
			]);
			expect(checked(cwd, puk, "status").match(/Queued/g)).toHaveLength(7);
			tty.resize(45, 5);
			const low = await tty.waitFor(new RegExp(`${queued}  7 · \\+5`));
			expect(low.match(/TASK-\d+/g)).toEqual(["TASK-7", "TASK-1"]);
			expect(low).not.toContain("+2");
			tty.resize(100, 24);
			await tty.waitFor(new RegExp(`${queued}  7 · \\+2`));
			writeFileSync(
				path,
				"backlog_pull_interval: 1\nstages: {To Do: {human: false, concurrency: 1}}",
			);
			const idle = await tty.waitFor(new RegExp(`${preview}.*0/1.*${timer}`));
			expect(idle).toContain("To Do 0/1");
			expect(idle).not.toMatch(/TASK-|In Progress/);
			expect(idle).not.toContain(queued);
		} finally {
			await tty.stop();
		}
		writeFileSync(path, "stages: {In Progress: {human: false}}");
		const plain = terminalWorker(
			cwd,
			{ ...env, LC_ALL: locale },
			{ flags: ["--preview", "--plain"] },
		);
		try {
			await plain.waitFor(new RegExp(`${queued}: TASK-7`));
			expect(plain.screen()).toContain(preview);
			expect(plain.screen()).not.toContain(timer);
			expect(plain.output().replaceAll("\r\n", "\n")).not.toContain("\r");
			expect(plain.output()).not.toContain("\x1b");
		} finally {
			await plain.stop();
		}
		expect(existsSync(join(cwd, "orca-called"))).toBe(false);
	}, 15000);

	for (const mode of ["interactive", "--plain"]) {
		test(`the final batch of results precedes a failed status snapshot (${mode}, ${locale})`, async () => {
			const { cwd, env } = parallelProject();
			const tty = terminalWorker(
				cwd,
				{ ...env, LC_ALL: locale },
				{
					flags: mode === "--plain" ? ["--plain"] : [],
				},
			);
			try {
				await waitForStatus(cwd, "Dispatch d-4");
				mkdirSync(join(cwd, ".puk/state/worker/queue.tmp"));
				inbox(cwd, report("t-2", "d-3", "failed"), report("t-3", "d-4"));
				expect(await tty.exited()).toBe(1);
				const screen = tty.screen();
				expect(screen).toContain("queue.tmp");
				const history = screen.split("queue.tmp")[0] ?? "";
				expect(history.match(/✗ TASK-1/g)).toHaveLength(1);
				expect(history.match(/✓ TASK-2/g)).toHaveLength(1);
				expect(history).toMatch(
					new RegExp(
						`✗ TASK-1.*In Progress.*${ru ? "ошибка" : "failed"}.*~\\d+${unit}.*1/2`,
					),
				);
				expect(history).toMatch(
					new RegExp(
						`✓ TASK-2.*In Progress.*${ru ? "успешно" : "succeeded"}.*~\\d+${unit}.*0/2`,
					),
				);
				expect(launchCount(cwd)).toBe(2);
			} finally {
				await tty.stop();
			}
		}, 15000);
	}

	test(`live agents show the launch settings and elapsed time until their own report (${locale})`, async () => {
		const { cwd, env } = parallelProject();
		const path = join(cwd, ".puk/puk.yml");
		const config = readFileSync(path, "utf8").replace(
			"agent: codex",
			"agent: codex, model: original, effort: high",
		);
		writeFileSync(path, config);
		writeFileSync(join(cwd, "before-reply-4"), "sleep 2");
		const tty = terminalWorker(cwd, { ...env, LC_ALL: locale });
		try {
			await waitForStatus(cwd, "Dispatch d-3");
			const pending = await tty.waitFor(
				new RegExp(
					`${starting}.*TASK-2.*In Progress.*B\\n.*codex · original \\(high\\) · 1${unit}`,
				),
			);
			expect(pending).toContain(`${header}  2/2`);
			expect(pending).toMatch(
				new RegExp(`${running}.*TASK-1.*In Progress.*A\\n.*codex · original`),
			);
			await tty.waitFor(new RegExp(`${running}.*TASK-2.*In Progress.*B`));
			writeFileSync(path, config.replace("original", "changed"));
			checked(cwd, "backlog", "task", "edit", "TASK-1", "-s", "To Do");
			inbox(cwd, report("t-3", "d-4"));
			const screen = await tty.waitFor(
				new RegExp(`${running}.*TASK-3.*In Progress.*C\\n.*codex · changed`),
			);
			const live = screen.slice(screen.lastIndexOf(header));
			expect(live).toMatch(/TASK-1.*In Progress.*A\n.*original/);
			expect(live.split(attention)[0]).not.toContain("TASK-2");
			expect(live).toContain(`TASK-2  In Progress  B · ${waiting}`);
			expect(screen.match(/✓ TASK-2/g)).toHaveLength(1);
			expect(screen).not.toContain(starting);
			expect(launchCount(cwd)).toBe(3);
		} finally {
			await tty.stop();
		}
	}, 20000);

	test(`restart restores original attempts from records and receipts, including legacy runs (${locale})`, async () => {
		const { cwd, env } = parallelProject();
		const path = join(cwd, ".puk/puk.yml");
		const config = readFileSync(path, "utf8")
			.replaceAll("concurrency: 2", "concurrency: 3")
			.replace("agent: codex", "agent: codex, model: original, effort: high");
		writeFileSync(path, config);
		writeFileSync(
			join(cwd, "before-reply-4"),
			"cp .puk/state/worker/TASK-2.pending marker",
		);
		await withWorker(cwd, env, async () => {
			await waitForStatus(cwd, "Dispatch d-5");
		});
		const state = join(cwd, ".puk/state");
		const startedAt = Date.now() - 125000;
		const record = (id: number) => join(state, `TASK-${id}.json`);
		const first = JSON.parse(readFileSync(record(1), "utf8"));
		writeFileSync(record(1), JSON.stringify({ ...first, startedAt }));
		const marker = JSON.parse(readFileSync(join(cwd, "marker"), "utf8"));
		const { orca } = JSON.parse(readFileSync(record(2), "utf8"));
		renameSync(record(2), join(cwd, "away"));
		writeFileSync(
			join(state, "worker/TASK-2.pending"),
			JSON.stringify({ ...marker, orca, startedAt }),
		);
		const legacy = JSON.parse(readFileSync(record(3), "utf8"));
		delete legacy.title;
		delete legacy.model;
		delete legacy.effort;
		writeFileSync(record(3), JSON.stringify(legacy));
		writeFileSync(
			path,
			config
				.replace("original", "changed")
				.replace("high", "low")
				.replace("codex", "other"),
		);
		checked(cwd, "backlog", "task", "edit", "TASK-1", "-t", "Renamed");
		const show = join(cwd, "show-d-4");
		writeFileSync(show, '{"ok":true,"result":{}}');
		const tty = terminalWorker(cwd, { ...env, LC_ALL: locale });
		const restored = ru ? "Восстановлен запуск" : "Restored run";
		const uncertain = ru ? "Не подтверждено" : "Unconfirmed";
		try {
			const frame = await tty.waitFor(
				new RegExp(`${uncertain}.*TASK-2.*In Progress`),
			);
			const live = frame.slice(frame.lastIndexOf(header));
			expect(live).toMatch(
				/TASK-1.*In Progress {2}A\n {2}codex · original \(high\) · 2(m| мин)/,
			);
			expect(live).toMatch(
				/TASK-2.*In Progress {2}B\n {2}codex · original \(high\) · 2(m| мин)/,
			);
			expect(live).toMatch(/TASK-3 {2}In Progress\n {2}codex · \d+/);
			expect(live).not.toMatch(/Renamed|changed|low|other/);
			expect(frame).not.toContain(`${restored}: TASK-2`);
			renameSync(show, join(cwd, "allow"));
			const confirmed = await tty.waitFor(
				new RegExp(`${running}.*TASK-2.*In Progress`),
			);
			expect(confirmed.match(new RegExp(restored, "g"))).toHaveLength(3);
			expect(confirmed.slice(confirmed.lastIndexOf(header))).not.toContain(
				uncertain,
			);
			expect(launchCount(cwd)).toBe(3);
		} finally {
			await tty.stop();
		}
		renameSync(join(cwd, "allow"), show);
		const plain = terminalWorker(
			cwd,
			{ ...env, LC_ALL: locale },
			{ flags: ["--plain"] },
		);
		try {
			await waitForStatus(cwd, "TASK-2  In Progress  Unconfirmed");
		} finally {
			await plain.stop();
		}
		const summary = ru ? "Продолжают работу" : "Agents still working";
		expect(plain.screen().trimEnd().split("\n").at(-1)).toMatch(
			new RegExp(`${summary}: 2 .*${uncertain}: 1 — TASK-2 \\(In Progress\\)$`),
		);
		expect(plain.output()).not.toContain("\x1b");
		expect(launchCount(cwd)).toBe(3);
	}, 20000);

	test(`resizing keeps complete active rows, counts hidden agents and restores the list (${locale})`, async () => {
		const { cwd, env } = parallelProject();
		const path = join(cwd, ".puk/puk.yml");
		writeFileSync(
			path,
			readFileSync(path, "utf8")
				.replace(
					"agent: codex",
					"agent: codex, model: long-model-name, effort: high",
				)
				.replace("interval: 1", "interval: 30"),
		);
		const title = "Очень длинное название задачи для проверки";
		checked(cwd, "backlog", "task", "edit", "TASK-1", "-t", title);
		const tty = terminalWorker(cwd, { ...env, LC_ALL: locale });
		const hidden = ru ? "Скрыто агентов" : "Hidden agents";
		try {
			const first = await tty.waitFor(
				new RegExp(`${running}.*TASK-2.*In Progress`),
			);
			const history = first.slice(0, first.indexOf(header));
			expect(first.slice(history.length)).toContain(title);
			tty.resize(45, 5);
			const short = (await tty.waitFor(new RegExp(`${hidden}: 1`))).slice(
				history.length,
			);
			expect(short).toMatch(
				/TASK-1 {2}In Progress {2}Очень.*…\n {2}codex · long-model-name \(high\)/,
			);
			expect(short).not.toContain("TASK-2");
			expect(short.split("\n").length).toBeLessThanOrEqual(5);
			tty.resize(45, 4);
			const low = (
				await tty.waitFor(new RegExp(`${header}  2/2.*${hidden}: 1`))
			).slice(history.length);
			expect(low).toContain("TASK-1");
			expect(low.split("\n").length).toBeLessThanOrEqual(4);
			tty.resize(25, 10);
			const narrow = (await tty.waitFor(/TASK-2 In Progress\n/)).slice(
				history.length,
			);
			for (const line of narrow.split("\n"))
				expect(Bun.stringWidth(line)).toBeLessThan(25);
			expect(
				narrow.match(new RegExp(`${running}.*\\d+${unit}`, "g")),
			).toHaveLength(2);
			expect(narrow).not.toMatch(/model|high|…/);
			tty.resize(100, 24);
			const wide = await tty.waitFor(new RegExp(`${header}  2/2\\n.*${title}`));
			expect(wide).toStartWith(history);
			expect(wide.match(new RegExp(header, "g"))).toHaveLength(1);
			expect(wide).not.toContain(hidden);
			expect(launchCount(cwd)).toBe(2);
		} finally {
			await tty.stop();
		}
	}, 20000);

	test(`an unconfirmed agent stays visible past one minute at 25×10 (${locale})`, async () => {
		const { cwd, env } = codingProject();
		checked(cwd, "backlog", "task", "create", "Test", "-s", "In Progress");
		await withWorker(cwd, env, async () => {
			await waitForStatus(cwd, "Dispatch d-3");
		});
		const record = join(cwd, ".puk/state/TASK-1.json");
		const run = JSON.parse(readFileSync(record, "utf8"));
		writeFileSync(join(cwd, "show-d-3"), '{"ok":true,"result":{}}');
		writeFileSync(
			record,
			JSON.stringify({ ...run, startedAt: Date.now() - 56000 }),
		);
		const tty = terminalWorker(cwd, { ...env, LC_ALL: locale }, { cols: 25 });
		try {
			tty.resize(25, 10);
			const before = await tty.waitFor(
				new RegExp(`${header}  1/1\\n.*\\n.*5\\d${unit}`),
			);
			const after = await tty.waitFor(
				new RegExp(`${header}  1/1\\n.*\\n.*1(m| мин) \\d+${unit}`),
			);
			for (const screen of [before, after]) {
				const pair = screen
					.slice(screen.lastIndexOf(header))
					.split("\n")
					.slice(1, 3);
				for (const line of pair) expect(Bun.stringWidth(line)).toBeLessThan(25);
				expect(pair.join(" ")).toContain(
					ru ? "Не подтверждено" : "Unconfirmed",
				);
				expect(pair.join(" ")).toContain("TASK-1");
				expect(pair.join(" ")).toContain("In Progress");
			}
			expect(launchCount(cwd)).toBe(1);
		} finally {
			await tty.stop();
		}
	}, 15000);

	test(`an exact report never turns an unconfirmed agent into a running one (${locale})`, async () => {
		const { cwd, env } = codingProject();
		checked(cwd, "backlog", "task", "create", "Test", "-s", "In Progress");
		await withWorker(cwd, env, async () => {
			await waitForStatus(cwd, "Dispatch d-3");
		});
		writeFileSync(join(cwd, "show-d-3"), '{"ok":true,"result":{}}');
		const tty = terminalWorker(cwd, { ...env, LC_ALL: locale });
		try {
			const uncertain = ru ? "Не подтверждено" : "Unconfirmed";
			await tty.waitFor(new RegExp(`${uncertain}.*TASK-1`));
			inbox(cwd, report("t-2", "d-3"));
			await tty.waitFor(/✓ TASK-1.*0\/1/);
			expect(tty.output()).not.toContain(`● ${running}  TASK-1`);
			expect(tty.output().split("✓ TASK-1").at(-1)).not.toContain(header);
			expect(launchCount(cwd)).toBe(1);
		} finally {
			await tty.stop();
		}
	}, 15000);

	test(`Ctrl+C accounts for reports received during worker-start (${locale})`, async () => {
		const { cwd, env } = parallelProject();
		writeFileSync(join(cwd, "before-reply-4"), "sleep 1.5");
		const tty = terminalWorker(cwd, { ...env, LC_ALL: locale });
		try {
			await waitForStatus(cwd, "TASK-2  In Progress  Starting");
			tty.worker.terminal?.write("\x03");
			await Bun.sleep(140);
			inbox(cwd, report("t-2", "d-3"));
			expect(await tty.exited()).toBe(0);
			const screen = tty.screen();
			expect(screen.match(/✓ TASK-1/g)).toHaveLength(1);
			const summary = ru ? "Продолжают работу" : "Agents still working";
			expect(screen).toEndWith(`${summary}: 1 — TASK-2 (In Progress)\n`);
			expect(launchCount(cwd)).toBe(2);
		} finally {
			await tty.stop();
		}
	}, 15000);

	test(`Ctrl+C lists agents after the in-flight response and stops dispatch (${locale})`, async () => {
		const { cwd, env } = parallelProject();
		const path = join(cwd, ".puk/puk.yml");
		writeFileSync(
			path,
			readFileSync(path, "utf8").replaceAll("concurrency: 2", "concurrency: 3"),
		);
		writeFileSync(join(cwd, "before-reply-4"), "sleep 1");
		const tty = terminalWorker(cwd, { ...env, LC_ALL: locale });
		try {
			await waitForStatus(cwd, "TASK-2  In Progress  Starting");
			tty.worker.terminal?.write("\x03");
			expect(await tty.exited()).toBe(0);
			const summary = ru ? "Продолжают работу" : "Agents still working";
			const screen = tty.screen();
			expect(screen).toEndWith(
				`${summary}: 2 — TASK-1 (In Progress), TASK-2 (In Progress)\n`,
			);
			expect(screen).not.toContain(header);
			expect(screen).not.toContain(starting);
			expect(launchCount(cwd)).toBe(2);
		} finally {
			await tty.stop();
		}
	}, 15000);
}

test("the narrow countdown and run durations are gray in a color terminal", async () => {
	const { cwd, env } = codingProject();
	checked(cwd, "backlog", "task", "create", "Test", "-s", "In Progress");
	const tty = terminalWorker(cwd, env, { cols: 40, color: true });
	try {
		await tty.waitFor(/● Running.*Test\n {2}codex · \d+s\nNext check in \d+s$/);
		const gray = () => tty.screen(true).split("\n");
		expect(gray().at(-1)?.trim()).toMatch(/^Next check in \d+s$/);
		expect(gray().at(-2)).toMatch(/\d+s/);
		inbox(cwd, report("t-2", "d-3"));
		await tty.waitFor(/✓ TASK-1.*succeeded/);
		expect(gray().some((line) => /~\d+s/.test(line))).toBe(true);
	} finally {
		await tty.stop();
	}
}, 18000);

test("two Ctrl+C presses during worker-start preserve the receipt across restart", async () => {
	const { cwd, env } = codingProject();
	checked(cwd, "backlog", "task", "create", "Slow", "-s", "In Progress");
	writeFileSync(join(cwd, "before-reply-3"), "sleep 1.5");
	const tty = terminalWorker(cwd, env);
	try {
		await waitForStatus(cwd, "TASK-1  In Progress  Starting");
		tty.worker.terminal?.write("\x03");
		await Bun.sleep(200);
		tty.worker.terminal?.write("\x03");
		expect(await tty.exited()).toBe(0);
		expect(tty.screen()).not.toContain("Next check");
	} finally {
		await tty.stop();
	}
	await withWorker(cwd, env, async () => {
		const status = await waitForStatus(cwd, "Dispatch d-3");
		expect(status).toContain("TASK-1  In Progress  Running");
		expect(launchCount(cwd)).toBe(1);
	});
}, 15000);

test("the countdown keeps ticking while Orca is starting an agent", async () => {
	const { cwd, env } = codingProject();
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		"backlog_pull_interval: 8\nstages: {In Progress: {agent: codex, prompt: Work}}",
	);
	checked(cwd, "backlog", "task", "create", "Slow", "-s", "In Progress");
	writeFileSync(join(cwd, "before-reply-3"), "sleep 3");
	const tty = terminalWorker(cwd, env);
	try {
		const first = await tty.waitFor(
			/Active agents {2}1\/1\n◌ Starting.*Slow\n.*\nNext check in \d+s$/,
		);
		const seconds = Number(first.match(/(\d+)s$/)?.[1]);
		for (const delta of [1, 2]) {
			const frame = await tty.waitFor(
				new RegExp(`Next check in ${seconds - delta}s$`),
			);
			expect(frame).not.toContain("Running");
		}
		await tty.waitFor(/Running.*Slow/);
		expect(launchCount(cwd)).toBe(1);
	} finally {
		await tty.stop();
	}
}, 15000);

test("terminal keeps events above a single countdown and clears it on stop", async () => {
	const { cwd, env } = codingProject();
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		"backlog_pull_interval: 5\nstages: {In Progress: {agent: codex, prompt: Work}}",
	);
	checked(cwd, "backlog", "task", "create", "Поиск", "-s", "In Progress");
	writeFileSync(
		join(cwd, ".puk/backlog"),
		`#!/bin/sh
if [ "$1" = statistics ]; then echo statistics >> polls; fi
if [ "$1 $2" = "task list" ]; then echo list >> polls; fi
exec "${Bun.which("backlog")}" "$@"
`,
		{ mode: 0o755 },
	);
	const tty = terminalWorker(cwd, { ...env, LC_ALL: "ru" });
	try {
		const first = await tty.waitFor(
			/▶ TASK-1.*\nАктивные агенты {2}1\/1\n● Выполняется.*Поиск\n.*\nСледующая проверка через \d+ с$/,
		);
		expect(first).toContain("Подключено к Orca");
		expect(first).toContain("Подключено к Backlog.md");
		expect(first).toMatch(/▶ TASK-1 {2}In Progress {2}Выполняется {2}Поиск/);
		const history = first.slice(0, first.indexOf("Активные агенты"));
		await Bun.sleep(1100);
		expect(tty.screen()).not.toBe(first);
		expect(tty.screen().split("Активные агенты")[0]).toEqual(history);
		expect(readFileSync(join(cwd, "polls"), "utf8")).toBe("statistics\nlist\n");
		expect(checked(cwd, puk, "status")).toMatch(
			/Running.*Dispatch d-3\nQueue is empty\n$/,
		);
		checked(cwd, "backlog", "task", "edit", "TASK-1", "-s", "Done");
		inbox(cwd, report("t-2", "d-3"));
		const idle = await tty.waitFor(
			/Очередь пуста.*Следующая проверка через \d+ с$/,
		);
		expect(idle).toContain(history);
		expect(idle).not.toContain("Активные агенты");
		expect(idle).toMatch(/✓ TASK-1 {2}In Progress → Done {2}успешно {2}~\d+ с/);
		expect(idle.match(/Следующая проверка/g)).toHaveLength(1);
		expect(readFileSync(join(cwd, "polls"), "utf8")).toBe(
			"statistics\nlist\ninbox\nstatistics\nlist\n",
		);
		expect(idle).not.toMatch(/Dispatch|Запускается|В очереди: TASK/);
	} finally {
		await tty.stop();
	}
	expect(tty.screen()).toEndWith("\n");
	expect(tty.screen()).not.toContain("Следующая проверка");
	expect(launchCount(cwd)).toBe(1);
}, 20000);

test("--plain keeps terminal output line-oriented with and without preview", async () => {
	const { cwd, env } = codingProject();
	checked(cwd, "backlog", "task", "create", "Test", "-s", "In Progress");
	const preview = terminalWorker(cwd, env, { flags: ["--preview", "--plain"] });
	try {
		await preview.waitFor(/Queued: TASK-1 \(In Progress\)/);
		expect(preview.screen()).toContain("Preview");
		expect(existsSync(join(cwd, "launches"))).toBe(false);
	} finally {
		await preview.stop();
	}
	const live = terminalWorker(cwd, env, { flags: ["--plain"] });
	try {
		await live.waitFor(/Running.*Test.*Dispatch d-3/);
	} finally {
		await live.stop();
	}
	for (const tty of [preview, live]) {
		expect(tty.output().replaceAll("\r\n", "\n")).not.toMatch(/\r|Next check/);
		expect(tty.output()).not.toContain("\x1b");
	}
}, 18000);

test("terminal clears the countdown on fatal errors and retains the known Dispatch", async () => {
	const { cwd, env } = codingProject();
	checked(cwd, "backlog", "task", "create", "Test", "-s", "In Progress");
	const tty = terminalWorker(cwd, { ...env, FAILURE: "inbox" });
	try {
		await tty.waitFor(/Running.*Test/);
		expect(await tty.exited()).toBe(1);
		expect(tty.screen()).toMatch(
			/TASK-1 \(Dispatch d-3\).*history_unavailable/,
		);
		expect(tty.screen()).not.toContain("Next check");
		expect(tty.screen().match(/Dispatch d-3/g)).toHaveLength(1);
	} finally {
		await tty.stop();
	}
}, 15000);
