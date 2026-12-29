import { Database } from "bun:sqlite";
import {
	mkdirSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { version } from "../../package.json";
import type { PausedTask } from "../core/queue";
import { messages } from "../i18n";
import { configDir } from "./config";
import type { ActiveRun, StartingRun } from "./run";

const directory = join(configDir, "state", "worker");
const lockPath = join(directory, "worker.lock");
const snapshotPath = join(directory, "queue.json");

type Snapshot = {
	version?: string;
	dispatchError?: string;
	unconfirmed?: Record<string, string>;
	active: (StartingRun | ActiveRun)[];
	stageLimits: { stage: string; concurrency: number }[];
	waiting: PausedTask[];
	concurrency: number;
	queue: { id: string; status: string }[];
};

function busy(error: unknown) {
	return (
		error instanceof Error && "code" in error && error.code === "SQLITE_BUSY"
	);
}

export function claimWorker() {
	mkdirSync(directory, { recursive: true });
	// Use Bun's SQLite driver solely for an OS file lock.
	// The OS releases this lock even when the worker is killed without cleanup.
	const lock = new Database(lockPath);
	try {
		lock.run("PRAGMA busy_timeout = 50");
		lock.run("BEGIN EXCLUSIVE");
		rmSync(snapshotPath, { force: true });
	} catch (error) {
		lock.close();
		if (busy(error)) throw new Error(messages.busy);
		throw error;
	}
	return () => {
		try {
			rmSync(snapshotPath, { force: true });
		} finally {
			lock.close();
		}
	};
}

export function workerStatus(): Snapshot | undefined {
	let contents: string;
	try {
		contents = readFileSync(snapshotPath, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
		throw error;
	}
	// Only a live worker can prevent a shared read of this file.
	const probe = new Database(lockPath, { readonly: true });
	try {
		probe.run("SELECT * FROM sqlite_schema");
		return;
	} catch (error) {
		if (!busy(error)) throw error;
	} finally {
		probe.close();
	}
	// A replacement worker may already hold the lock while the crashed worker's
	// snapshot is still visible. Signal 0 checks the writer without sending a signal.
	const snapshot = JSON.parse(contents);
	if (snapshot.pid > 0) {
		try {
			process.kill(snapshot.pid, 0);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ESRCH") return;
			throw error;
		}
	}
	// A worker started before parallel dispatch stored a single optional run.
	if (!Array.isArray(snapshot.active))
		snapshot.active = snapshot.active ? [snapshot.active] : [];
	snapshot.stageLimits ??= [];
	return snapshot;
}

export function publishStatus(snapshot: Snapshot) {
	const temp = join(directory, "queue.tmp");
	writeFileSync(
		temp,
		JSON.stringify({ ...snapshot, pid: process.pid, version }),
	);
	renameSync(temp, snapshotPath);
}
