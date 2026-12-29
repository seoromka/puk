import { Database } from "bun:sqlite";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { version } from "../package.json";
import { latestVersion } from "./commands/upgrade";
import { messages } from "./i18n";

const directory = join(
	process.env.XDG_CACHE_HOME || join(homedir(), ".cache"),
	"puk",
);
const cache = join(directory, "latest");
const day = 24 * 60 * 60 * 1000;

function fresh() {
	const file = statSync(cache, { throwIfNoEntry: false });
	return file && Date.now() - file.mtimeMs < day;
}

// The detached process owns the lookup even when status has already exited.
export function refreshLatest() {
	const lock = new Database(join(directory, "update.lock"));
	try {
		lock.run("BEGIN EXCLUSIVE");
		if (fresh()) return;
		// Record attempts too, so offline users don't retry on every invocation.
		writeFileSync(cache, "");
		const temp = mkdtempSync(join(tmpdir(), "puk-check-"));
		try {
			writeFileSync(cache, latestVersion(temp));
		} finally {
			rmSync(temp, { recursive: true, force: true });
		}
	} finally {
		lock.close();
	}
}

export function updateHint() {
	try {
		if (fresh()) {
			const latest = readFileSync(cache, "utf8");
			if (latest && Bun.semver.order(latest, version) > 0)
				return messages.upgradeHint(latest);
		}
	} catch {
		// A missing or unreadable cache does not affect the worker.
	}
}

export function checkForUpdates() {
	try {
		if (!fresh() && Bun.which("npm")) {
			mkdirSync(directory, { recursive: true });
			const cmd = Bun.isStandaloneExecutable
				? [process.execPath]
				: [process.execPath, Bun.main];
			Bun.spawn([...cmd, "--refresh-latest"], {
				detached: true,
				stdio: ["ignore", "ignore", "ignore"],
			}).unref();
		}
	} catch {
		// Cache and background process failures must not affect the CLI.
	}
}

export function workerNotifications(preview: boolean) {
	checkForUpdates();
	// Remember this exact installation, even if PATH contains another puk.
	const executable = process.execPath;
	let previous: string | undefined;
	let suggestedUpgrade = false;
	let suggestedRestart = false;
	return () => {
		if (suggestedRestart) return;
		try {
			if (Bun.isStandaloneExecutable) {
				const file = statSync(executable);
				const identity = `${file.dev}:${file.ino}:${file.mtimeMs}`;
				if (previous && previous !== identity) {
					const result = Bun.spawnSync([executable, "--version"], {
						timeout: 2000,
					});
					if (!result.success) return;
					const installed = result.stdout.toString().trim();
					if (Bun.semver.order(installed, version) > 0) {
						suggestedRestart = true;
						return messages.restartHint(installed, preview);
					}
				}
				previous = identity;
			}
		} catch {
			// A package replacement can briefly leave the path missing. Retry next poll.
			return;
		}
		if (!suggestedUpgrade) {
			const hint = updateHint();
			if (hint) suggestedUpgrade = true;
			return hint;
		}
	};
}
