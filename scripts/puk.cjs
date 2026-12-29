#!/usr/bin/env node
const { spawn } = require("node:child_process");
const { accessSync, constants } = require("node:fs");
const { optionalDependencies, version } = require("../package.json");

const { LC_ALL, LC_MESSAGES, LANG } = process.env;
const ru = /^ru(?:$|[-_.@])/i.test(
	LC_ALL ||
		LC_MESSAGES ||
		LANG ||
		Intl.DateTimeFormat().resolvedOptions().locale,
);

function fail(message) {
	console.error("puk:", message);
	process.exit(1);
}

const target = `${process.platform}-${process.arch}`;
const name = `puk-cli-${target}`;
if (
	!optionalDependencies[name] ||
	(process.platform === "linux" &&
		!process.report.getReport().header.glibcVersionRuntime)
) {
	fail(
		ru
			? `Платформа ${target} не поддерживается. Используйте macOS или Linux с glibc на arm64 или x64.`
			: `Unsupported platform ${target}. Use macOS or Linux with glibc on arm64 or x64.`,
	);
}

function unavailable() {
	const install = `npm install -g puk-cli@${version} --include=optional`;
	fail(
		ru
			? `Недоступен бинарник ${name}. Переустановите puk командой ${install}`
			: `Cannot run the ${name} binary. Reinstall with ${install}`,
	);
}

try {
	const binary = require.resolve(`${name}/bin/puk`);
	accessSync(binary, constants.X_OK);
	const args = process.argv.slice(2);
	if (process.execve) process.execve(binary, [binary, ...args], process.env);

	// Older Node versions need a separate process group to forward Ctrl+C only once.
	const child = spawn(binary, args, { stdio: "inherit", detached: true });
	child.on("error", unavailable);
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
		process.on(signal, () => child.kill(signal));
	}
	child.on("exit", (code, signal) => {
		if (signal) {
			process.removeAllListeners(signal);
			process.kill(process.pid, signal);
		} else process.exitCode = code;
	});
} catch {
	unavailable();
}
