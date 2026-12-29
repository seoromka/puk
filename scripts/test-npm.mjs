import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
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
import { promisify } from "node:util";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const targets = ["darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64"];
const packages = new Map();

function inspect(name, entry) {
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
	packages.set(name, { file, pkg });
	return pkg;
}

const main = inspect("puk-cli", "bin/puk.cjs");
assert.deepEqual(main.bin, { puk: "bin/puk.cjs" });
assert.deepEqual(
	main.optionalDependencies,
	Object.fromEntries(targets.map((target) => [`puk-cli-${target}`, version])),
);
for (const target of targets) {
	const [os, cpu] = target.split("-");
	const pkg = inspect(`puk-cli-${target}`, "bin/puk");
	assert.deepEqual(pkg.os, [os]);
	assert.deepEqual(pkg.cpu, [cpu]);
	assert.deepEqual(pkg.libc, os === "linux" ? ["glibc"] : undefined);
}

// Serve only these local tarballs. npm itself chooses the optional dependency.
async function install(prefix) {
	const registry = createServer(({ url }, res) => {
		const [name, path] = url.slice(1).split("/");
		const entry = packages.get(name);
		if (!entry) return res.writeHead(404).end();
		const { file, pkg } = entry;
		if (path) return createReadStream(file).pipe(res);
		const dist = { tarball: `${origin}/${name}/package.tgz` };
		res.setHeader("Content-Type", "application/json");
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
		await promisify(execFile)(
			"npm",
			[
				"install",
				"-g",
				"puk-cli",
				"--prefix",
				prefix,
				"--cache",
				join(prefix, "cache"),
				"--registry",
				origin,
				"--no-audit",
				"--no-fund",
				"--fetch-retries=0",
			],
			{ cwd: prefix, env: { PATH: process.env.PATH, HOME: prefix } },
		);
	} finally {
		registry.close();
	}
}

const prefix = mkdtempSync(join(tmpdir(), "puk-npm-"));
try {
	await install(prefix);
	const bin = join(prefix, "bin");
	symlinkSync(process.execPath, join(bin, "node"));
	const env = { PATH: bin, LC_ALL: "C" };
	const options = { cwd: prefix, env, encoding: "utf8", timeout: 10000 };
	const puk = (...args) => execFileSync("puk", args, options);
	const modules = join(prefix, "lib/node_modules/puk-cli/node_modules");
	const target = `${process.platform}-${process.arch}`;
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

	const unsupported = spawnSync(
		"node",
		[
			"-e",
			'Object.defineProperty(process, "arch", { value: "ia32" }); require(process.argv[1])',
			join(bin, "puk"),
		],
		options,
	);
	assert.equal(unsupported.status, 1);
	assert.match(unsupported.stderr, /Unsupported.*ia32.*glibc/);
	rmSync(join(modules, `puk-cli-${target}`, "bin/puk"));
	const missing = spawnSync("puk", ["--version"], options);
	assert.equal(missing.status, 1);
	assert.ok(missing.stderr.includes(`puk-cli-${target}`));
	assert.match(missing.stderr, /npm install -g puk-cli.*--include=optional/);
	console.log(`${target} puk ${version} OK`);
} finally {
	rmSync(prefix, { recursive: true, force: true });
}
