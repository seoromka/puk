import assert from "node:assert/strict";
import { execFile, execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
	createReadStream,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const targets = ["darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64"];
const packages = new Map();

function inspectAndSetLatest(name, entry, version) {
	const file = `dist/npm/${name}-${version}.tgz`;
	const tar = (...args) => execFileSync("tar", args, { encoding: "utf8" });
	const files = tar("-tzf", file).trim().split("\n").sort();
	assert.deepEqual(
		files,
		["package/LICENSE", `package/${entry}`, "package/package.json"].sort(),
	);
	const pkg = JSON.parse(tar("-xOzf", file, "package/package.json"));
	assert.equal(pkg.name, name);
	assert.equal(pkg.version, version);
	assert.equal(pkg.repository.url, "git+https://github.com/seoromka/puk.git");
	packages.set(name, { file, pkg });
	return pkg;
}

const main = inspectAndSetLatest("puk-cli", "bin/puk.cjs", version);
assert.deepEqual(main.bin, { puk: "bin/puk.cjs" });
assert.deepEqual(
	main.optionalDependencies,
	Object.fromEntries(targets.map((target) => [`puk-cli-${target}`, version])),
);
for (const target of targets) {
	const [os, cpu] = target.split("-");
	const pkg = inspectAndSetLatest(`puk-cli-${target}`, "bin/puk", version);
	assert.deepEqual(pkg.os, [os]);
	assert.deepEqual(pkg.cpu, [cpu]);
	assert.deepEqual(pkg.libc, os === "linux" ? ["glibc"] : undefined);
}

// Serve only these local tarballs. npm itself chooses the optional dependency.
async function withRegistry(action, noStore = false) {
	const registry = createServer(({ url }, res) => {
		const [name, path] = url.slice(1).split("/");
		const entry = packages.get(name);
		if (!entry) return res.writeHead(404).end();
		const { file, pkg } = entry;
		if (path && entry.unavailable) return res.writeHead(503).end();
		if (path) return createReadStream(file).pipe(res);
		const { version } = pkg;
		const dist = { tarball: `${origin}/${name}/${version}.tgz` };
		res.setHeader("Content-Type", "application/json");
		const cache =
			noStore && name === `puk-cli-${target}`
				? "no-store"
				: `public, max-age=${noStore ? 0 : 300}`;
		res.setHeader("Cache-Control", cache);
		res.end(
			JSON.stringify({
				name,
				"dist-tags": { latest: version },
				versions: { [version]: { ...pkg, dist } },
			}),
		);
	});
	registry.listen(0, "127.0.0.1");
	await once(registry, "listening");
	const origin = `http://127.0.0.1:${registry.address().port}`;
	try {
		await action(origin);
		return origin;
	} finally {
		registry.close();
	}
}

const prefix = mkdtempSync(join(tmpdir(), "puk-npm-"));
const bin = join(prefix, "bin");
const target = `${process.platform}-${process.arch}`;
function npmOptions(origin) {
	return {
		cwd: prefix,
		env: {
			LC_ALL: "C",
			HOME: prefix,
			PATH: `${bin}:${process.env.PATH}`,
			npm_config_prefix: prefix,
			npm_config_cache: join(prefix, "cache"),
			npm_config_registry: origin,
			npm_config_audit: "false",
			npm_config_fund: "false",
			npm_config_fetch_retries: "0",
		},
	};
}

function testInstallFailures(options) {
	const npm = join(bin, "npm");
	for (const [install, error] of [
		["echo EACCES >&2; exit 1", /npm install.*EACCES/],
		["exit 0", /Could not verify puk 20.0.0/],
	]) {
		writeFileSync(
			npm,
			`#!/bin/sh
case "$1" in
	view) echo 20.0.0 ;;
	prefix) pwd ;;
	install) ${install} ;;
	*) exit 1 ;;
esac
`,
			{ mode: 0o755 },
		);
		const result = spawnSync("puk", ["update"], options);
		assert.equal(result.status, 1);
		assert.match(result.stderr, error);
		assert.doesNotMatch(result.stdout, /Updated puk/);
	}
	rmSync(npm);
}

async function testWorkerUpgrade(options, next, upgrade) {
	const root = mkdtempSync(join(prefix, "workers-"));
	const env = {
		...options.env,
		PATH: `${root}:${options.env.PATH}`,
		ORCA_CLI_COMMAND: join(root, "orca"),
	};
	writeFileSync(
		join(root, "backlog"),
		`#!/bin/sh
case "$1" in
statistics) echo '{"scope":{"statuses":["To Do","Done"]}}' ;;
task) echo '{"tasks":[{"id":"TASK-1","title":"Test","status":"To Do","dependencies":[],"priority":null,"isBlocked":false}]}' ;;
esac`,
		{ mode: 0o755 },
	);
	writeFileSync(
		env.ORCA_CLI_COMMAND,
		`#!/bin/sh
case "$2" in
--environment) result='{"runtime":{"reachable":true}}' ;;
run-current) result='{"runId":null}' ;;
worker-start)
	cat >> launches
	result='{"runId":"r","taskId":"t","dispatchId":"d"}' ;;
inbox) result='{"messages":[]}' ;;
worker-show) result='{"dispatch":{"runId":"r","taskId":"t","id":"d","status":"dispatched"},"observation":{"status":"live","exactWorker":true}}' ;;
*) exit 1 ;;
esac
echo '{"ok":true,"result":'"$result"'}'`,
		{ mode: 0o755 },
	);
	function project() {
		const cwd = mkdtempSync(join(root, "project-"));
		const puk = (...args) =>
			execFileSync("puk", args, { cwd, env, encoding: "utf8" });
		puk("init");
		writeFileSync(
			join(cwd, ".puk/puk.yml"),
			"backlog_pull_interval: 1\nstages:\n  To Do: {agent: codex, prompt: run}\n",
		);
		return { cwd, puk };
	}
	const workers = [];
	function start({ cwd }) {
		const child = spawn("puk", ["worker", "start"], { cwd, env });
		const worker = { child, log: "", exited: once(child, "exit") };
		workers.push(worker);
		child.stdout.on("data", (chunk) => {
			worker.log += chunk;
		});
		child.stderr.on("data", (chunk) => {
			worker.log += chunk;
		});
		return worker;
	}
	async function wait(worker, text) {
		const deadline = Date.now() + 10000;
		while (!worker.log.includes(text)) {
			assert.ok(
				worker.child.exitCode === null && Date.now() < deadline,
				`Waiting for ${text}: ${worker.log}`,
			);
			await sleep(50);
		}
	}
	function check({ cwd, puk }, expected) {
		const output = puk("status");
		assert.ok(output.includes(`Worker: running (puk ${expected})`), output);
		assert.match(output, /TASK-1.*Running.*Dispatch d/);
		assert.equal(readFileSync(join(cwd, "launches"), "utf8"), "run");
	}
	const a = project();
	const b = project();
	try {
		const first = start(a);
		const second = start(b);
		for (const worker of [first, second]) await wait(worker, "Dispatch d");
		await upgrade();
		for (const worker of [first, second]) await wait(worker, "Restart");
		check(a, version);
		check(b, version);
		await sleep(1100);
		first.child.kill("SIGINT");
		await first.exited;
		const replacement = start(a);
		await wait(replacement, "Restored");
		await wait(replacement, "Connected to Backlog.md");
		check(a, next);
		check(b, version);
		for (const worker of [first, second])
			assert.equal(worker.log.match(/Restart/g)?.length, 1);
		assert.doesNotMatch(replacement.log, /Restart/);
	} finally {
		for (const { child, exited } of workers) {
			if (child.exitCode === null) child.kill("SIGINT");
			await exited;
		}
	}
}

// Pass a second, newer version packed in dist/npm to exercise a real upgrade.
async function testUpgrade(origin, next, json = true) {
	const paths = [
		".puk/puk.yml",
		".puk/prompts/code.md",
		".puk/state/TASK-1.json",
	].map((file) => join(prefix, file));
	writeFileSync(paths[1], "Implement {{task.id}}");
	writeFileSync(paths[2], '{"taskId":"TASK-1","runsByStage":{"Coding":1}}');
	const snapshot = () => paths.map((file) => readFileSync(file, "utf8"));
	const before = snapshot();
	const original = new Map(packages);
	const options = npmOptions(origin);
	const puk = async (...args) =>
		(await promisify(execFile)("puk", args, options)).stdout;
	assert.match(await puk("upgrade"), /No update needed/);
	inspectAndSetLatest("puk-cli", "bin/puk.cjs", next);
	inspectAndSetLatest(`puk-cli-${target}`, "bin/puk", next);
	options.env.npm_config_json = String(json);
	const check = await puk("update", "--check");
	assert.ok(check.includes(version) && check.includes(next));
	// An unrelated executable can even report the requested version.
	writeFileSync(join(prefix, "puk"), `#!/bin/sh\necho ${next}\n`, {
		mode: 0o755,
	});
	await assert.rejects(
		promisify(execFile)(join(bin, "puk"), ["update"], {
			...options,
			env: { ...options.env, PATH: `${prefix}:${options.env.PATH}` },
		}),
		/type -a puk/,
	);
	assert.equal(await puk("--version"), `${version}\n`);
	const platform = packages.get(`puk-cli-${target}`);
	platform.unavailable = true;
	await assert.rejects(puk("update"), (error) => {
		assert.equal(error.code, 1);
		assert.match(error.stderr, /^puk: Cannot run /);
		assert.ok(error.stderr.includes(platform.pkg.name), error.stderr);
		assert.ok(
			error.stderr.includes(
				`npm install -g puk-cli@${next} --include=optional`,
			),
			error.stderr,
		);
		assert.doesNotMatch(error.stdout, /Updated puk/);
		return true;
	});
	assert.equal(await puk("--version"), `${version}\n`);
	assert.deepEqual(snapshot(), before);
	platform.unavailable = false;
	// Fail only the global version check after the staged copy has passed.
	const failCheck = join(prefix, "fail-check.cjs");
	writeFileSync(
		failCheck,
		`if (process.argv[2] === "--version" &&
			require("node:fs").realpathSync(process.argv[1]) ===
			require("node:fs").realpathSync(process.env.npm_config_prefix + "/bin/puk")) {
			console.error("global version check failed");
			process.exit(1);
		}`,
	);
	await assert.rejects(
		promisify(execFile)("puk", ["upgrade"], {
			...options,
			env: { ...options.env, NODE_OPTIONS: `--require="${failCheck}"` },
		}),
		/global version check failed/,
	);
	assert.equal(await puk("--version"), `${version}\n`);
	const upgrade = async () =>
		assert.ok((await puk("upgrade")).includes(`Updated puk to ${next}`));
	if (json) await testWorkerUpgrade(options, next, upgrade);
	else await upgrade();
	assert.equal(await puk("--version"), `${next}\n`);
	assert.match(await puk("update"), /No update needed/);
	for (const [name, entry] of original) packages.set(name, entry);
	assert.match(await puk("upgrade"), /No update needed/);
	assert.equal(await puk("--version"), `${next}\n`);
	assert.deepEqual(snapshot(), before);
	console.log(`${target} puk ${version} -> ${next} OK`);
}

const modules = join(prefix, "lib/node_modules/puk-cli/node_modules");
const isolatedOptions = {
	cwd: prefix,
	env: { PATH: bin, LC_ALL: "C", HOME: prefix },
	encoding: "utf8",
	timeout: 10000,
};
async function installCurrent(origin) {
	await promisify(execFile)(
		"npm",
		["install", "-g", "puk-cli"],
		npmOptions(origin),
	);
}

async function testInstall(origin) {
	await installCurrent(origin);
	symlinkSync(process.execPath, join(bin, "node"));
	const options = isolatedOptions;
	const puk = (...args) => execFileSync("puk", args, options);
	assert.deepEqual(
		readdirSync(modules).filter((name) => name.startsWith("puk-cli-")),
		[`puk-cli-${target}`],
	);
	assert.equal(puk("--version"), `${version}\n`);
	assert.match(puk("--help"), /Usage: puk/);
	const noBoard = spawnSync("puk", ["init"], options);
	assert.equal(noBoard.status, 1);
	assert.match(noBoard.stderr, /npm install -g backlog.md/);

	// Provide only the two Backlog.md responses needed for an empty preview.
	writeFileSync(
		join(bin, "backlog"),
		`#!/bin/sh
case "$1" in
	statistics) echo '{"scope":{"statuses":["To Do","Done"]}}' ;;
	task) echo '{"tasks":[]}' ;;
	*) exit 1 ;;
esac
`,
		{ mode: 0o755 },
	);
	puk("init");
	const noOrca = spawnSync("puk", ["worker", "start"], options);
	assert.equal(noOrca.status, 1);
	assert.match(noOrca.stderr, /Install Orca.*PATH.*--preview/);

	const worker = promisify(execFile)("puk", ["worker", "start", "--preview"], {
		...options,
		killSignal: "SIGKILL",
	});
	let output = "";
	worker.child.stdout.on("data", (chunk) => {
		output += chunk;
		if (output.includes("Connected to Backlog.md")) worker.child.kill("SIGINT");
	});
	assert.match((await worker).stdout, /Connected to Backlog.md/);
	assert.match(puk("status"), /Worker: stopped/);
	testInstallFailures(options);
	if (process.argv[2]) await testUpgrade(origin, process.argv[2]);
}

try {
	const offlineRegistry = await withRegistry(testInstall);
	const offline = spawnSync(
		"puk",
		["upgrade", "--check"],
		npmOptions(offlineRegistry),
	);
	assert.equal(offline.status, 1);
	assert.match(offline.stderr.toString(), /ECONNREFUSED/);
	if (process.argv[2]) {
		// A second registry starts with a cold cache and uncacheable platform metadata.
		await withRegistry(async (origin) => {
			await installCurrent(origin);
			await testUpgrade(origin, process.argv[2], false);
		}, true);
	}
	const unsupported = spawnSync(
		"node",
		[
			"-e",
			'Object.defineProperty(process, "arch", { value: "ia32" }); require(process.argv[1])',
			join(bin, "puk"),
		],
		isolatedOptions,
	);
	assert.equal(unsupported.status, 1);
	assert.match(unsupported.stderr, /Unsupported.*ia32.*glibc/);
	rmSync(join(modules, `puk-cli-${target}`, "bin/puk"));
	const missing = spawnSync("puk", ["--version"], isolatedOptions);
	assert.equal(missing.status, 1);
	assert.ok(missing.stderr.includes(`puk-cli-${target}`));
	assert.match(missing.stderr, /npm install -g puk-cli.*--include=optional/);
	console.log(`${target} puk ${version} OK`);
} finally {
	rmSync(prefix, { recursive: true, force: true });
}
