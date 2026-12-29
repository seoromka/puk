import { expect, test } from "bun:test";
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { puk, run, testEnv, testProjects } from "./project";

const { temp } = testProjects();

function user(script: string) {
	const home = mkdtempSync(join(temp, "home-"));
	writeFileSync(
		join(home, "npm"),
		`#!/bin/sh
echo "$1 $2 $3" >> "$HOME/requests"
${script}
`,
		{ mode: 0o755 },
	);
	const env = {
		...testEnv,
		HOME: home,
		XDG_CACHE_HOME: home,
		PATH: `${home}:/usr/bin:/bin`,
	};
	const project = () => mkdtempSync(join(home, "project-"));
	const status = (cwd: string) => run(cwd, [puk, "status"], env.PATH, env);
	const requests = () =>
		readFileSync(join(home, "requests"), "utf8").trim().split("\n");
	return { home, env, project, status, requests };
}

async function until(ready: () => boolean) {
	const end = Date.now() + 3000;
	while (!ready()) {
		if (Date.now() >= end)
			throw new Error("Timed out waiting for update check");
		await Bun.sleep(50);
	}
}

test("status returns before npm and shares one background lookup across concurrent projects", async () => {
	const { home, env, project, status, requests } = user(`
sleep 1
echo 20.0.0
touch "$HOME/finished"`);
	const a = project();
	const b = project();
	const commands = [a, b].map((cwd) =>
		Bun.spawn([puk, "status"], {
			cwd,
			env,
			stdout: "pipe",
			stderr: "pipe",
		}),
	);
	for (const command of commands) {
		expect(await command.exited).toBe(0);
		expect(await new Response(command.stdout).text()).toContain(
			"Worker: stopped",
		);
		expect(await new Response(command.stderr).text()).toBe("");
	}
	expect(existsSync(join(home, "finished"))).toBe(false);
	await until(() => status(b).out.includes("puk upgrade"));
	expect(status(a).out).toContain("20.0.0");
	expect(requests()).toEqual(["view puk-cli@latest version"]);
}, 12000);

test("failed checks are silent for 24 hours and do not block an explicit check", async () => {
	const { home, env, project, status, requests } = user(`
if [ ! -f "$HOME/offline" ]; then
	touch "$HOME/offline"
	echo ENETUNREACH >&2
	exit 1
fi
echo 20.0.0`);
	const cwd = project();
	expect(status(cwd).code).toBe(0);
	await until(() => existsSync(join(home, "offline")));
	const cache = join(home, "puk/latest");
	const ago = (hours: number) => new Date(Date.now() - hours * 3600000);
	utimesSync(cache, ago(23), ago(23));
	expect(status(cwd)).toEqual({ code: 0, out: "Worker: stopped\n", err: "" });
	expect(run(cwd, [puk, "upgrade", "--check"], env.PATH, env).out).toContain(
		"20.0.0",
	);
	expect(requests()).toHaveLength(2);
	utimesSync(cache, ago(25), ago(25));
	await until(() => status(cwd).out.includes("puk upgrade"));
	expect(requests()).toHaveLength(3);
}, 12000);

test("worker start checks npm without waiting for it and reports the result once", async () => {
	const { home, env, project, requests } = user(`
while [ ! -f "$HOME/ready" ]; do sleep 0.1; done
echo 20.0.0`);
	const cwd = project();
	writeFileSync(
		join(home, "backlog"),
		`#!/bin/sh
case "$1" in
statistics) echo '{"scope":{"statuses":["To Do","Done"]}}' ;;
task) echo '{"tasks":[]}' ;;
esac`,
		{ mode: 0o755 },
	);
	expect(run(cwd, [puk, "init"], env.PATH, env).code).toBe(0);
	writeFileSync(
		join(cwd, ".puk/puk.yml"),
		"backlog_pull_interval: 1\nstages: {}",
	);
	const worker = Bun.spawn([puk, "worker", "start", "--preview"], {
		cwd,
		env,
		stdout: "pipe",
		stderr: "pipe",
	});
	let log = "";
	const output = (async () => {
		for await (const chunk of worker.stdout)
			log += Buffer.from(chunk).toString();
	})();
	try {
		await until(() => log.includes("Connected to Backlog.md"));
		writeFileSync(join(home, "ready"), "");
		await until(() => log.includes("puk upgrade"));
		await Bun.sleep(1100);
		expect(worker.exitCode).toBeNull();
		expect(log.match(/puk upgrade/g)).toHaveLength(1);
		expect(requests()).toEqual(["view puk-cli@latest version"]);
	} finally {
		writeFileSync(join(home, "ready"), "");
		worker.kill();
		await worker.exited;
		await output;
	}
}, 12000);
