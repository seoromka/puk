import {
	existsSync,
	mkdtempSync,
	realpathSync,
	renameSync,
	rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { version } from "../../package.json";
import { messages } from "../i18n";

const platformPackage = `puk-cli-${process.platform}-${process.arch}`;
const binary = `node_modules/${platformPackage}/bin/puk`;

function npm(command: string, ...args: string[]) {
	if (!Bun.which("npm")) throw new Error(messages.npmMissing);
	const result = Bun.spawnSync([
		"npm",
		command,
		...args,
		"--global",
		"--no-json",
		"--fetch-retries=0",
	]);
	if (!result.success) {
		const detail =
			result.stderr.toString().trim() || result.stdout.toString().trim();
		throw new Error(
			messages.npmFailed(command, detail || String(result.exitCode)),
		);
	}
	return result.stdout.toString().trim();
}

function globalCommand(directory: string) {
	const command = Bun.which("puk");
	if (!command || realpathSync(command) !== join(directory, "bin/puk.cjs"))
		throw new Error(messages.wrongPath);
	return command;
}

function verifyVersion(command: string, latest: string) {
	if (!existsSync(command)) throw new Error(messages.verifyFailed(latest));
	const installed = Bun.spawnSync([command, "--version"]);
	if (!installed.success) {
		const reason = installed.stderr
			.toString()
			.trim()
			.replace(/^puk: /, "");
		throw new Error(reason || messages.verifyFailed(latest));
	}
	if (installed.stdout.toString().trim() !== latest)
		throw new Error(messages.verifyFailed(latest));
}

export function upgrade({ check }: { check?: boolean }) {
	if (!check && !process.execPath.endsWith(`/puk-cli/${binary}`))
		throw new Error(messages.manualInstall);
	// Both view and install can use stale metadata from the user's npm cache.
	const temp = mkdtempSync(join(tmpdir(), "puk-upgrade-"));
	try {
		runUpgrade(temp, check);
	} finally {
		rmSync(temp, { recursive: true, force: true });
	}
}

export function latestVersion(cache: string) {
	const latest = npm("view", "puk-cli@latest", "version", "--cache", cache);
	if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(latest))
		throw new Error(messages.invalidLatest);
	return latest;
}

function runUpgrade(temp: string, check = false) {
	const cache = join(temp, "cache");
	const latest = latestVersion(cache);
	console.log(messages.versions(version, latest));
	if (Bun.semver.order(latest, version) <= 0) {
		console.log(messages.upToDate);
		return;
	}
	if (check) {
		console.log(messages.available);
		return;
	}

	const prefix = realpathSync(npm("prefix"));
	const modules = join(prefix, "lib/node_modules");
	const directory = join(modules, "puk-cli");
	if (realpathSync(process.execPath) !== join(directory, binary))
		throw new Error(messages.wrongPath);
	globalCommand(directory);
	installUpdate(modules, directory, cache, latest);
	console.log(messages.updated(latest));
}

function installUpdate(
	modules: string,
	directory: string,
	cache: string,
	latest: string,
) {
	// Keep both directories on the same filesystem. A second npm install can
	// silently omit the optional binary when its metadata isn't cacheable.
	const staging = mkdtempSync(join(modules, ".puk-upgrade-"));
	const prepared = join(staging, "lib/node_modules/puk-cli");
	const previous = join(staging, "previous");
	let restore = false;
	try {
		npm(
			"install",
			`puk-cli@${latest}`,
			"--include=optional",
			"--cache",
			cache,
			"--prefix",
			staging,
		);
		verifyVersion(join(staging, "bin/puk"), latest);
		if (!existsSync(join(prepared, binary)))
			throw new Error(messages.verifyFailed(latest));

		// npm's existing bin/puk symlink continues to point at this package.
		renameSync(directory, previous);
		restore = true;
		renameSync(prepared, directory);
		verifyVersion(globalCommand(directory), latest);
		restore = false;
	} finally {
		if (restore) {
			if (!existsSync(prepared)) renameSync(directory, prepared);
			renameSync(previous, directory);
		}
		rmSync(staging, { recursive: true, force: true });
	}
}
