import { afterAll, beforeAll, expect } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
export const bin = join(root, "dist");
export const puk = join(bin, "puk");

export const testEnv = {
	...process.env,
	LC_ALL: "en_US.UTF-8",
	XDG_CACHE_HOME: "/dev/null",
};

export function run(
	cwd: string,
	cmd: string[],
	path = process.env.PATH,
	locale: NodeJS.ProcessEnv = {},
) {
	const result = Bun.spawnSync(cmd, {
		cwd,
		env: { ...testEnv, PATH: path, ...locale },
		timeout: 10000,
	});
	return {
		code: result.exitCode,
		out: result.stdout.toString(),
		err: result.stderr.toString(),
	};
}

export function checked(cwd: string, ...cmd: string[]) {
	const result = run(cwd, cmd);
	if (result.code !== 0) throw new Error(`${cmd.join(" ")}: ${result.err}`);
	return result.out;
}

export function testProjects() {
	const temp = mkdtempSync(join(tmpdir(), "puk-test-"));
	beforeAll(() => {
		const build = run(root, [process.execPath, "run", "build"]);
		expect(build.code, build.err).toBe(0);
	}, 15000);
	afterAll(() => rmSync(temp, { recursive: true, force: true }));
	function board() {
		const cwd = mkdtempSync(join(temp, "board-"));
		checked(
			cwd,
			"backlog",
			"init",
			"Demo",
			"--defaults",
			"--no-git",
			"--no-agent-instructions",
		);
		return cwd;
	}
	return { temp, board };
}

export async function waitForStatus(cwd: string, expected: string | RegExp) {
	const end = Date.now() + 4000;
	let output = "";
	do {
		output = checked(cwd, puk, "status");
		if (
			typeof expected === "string"
				? output.includes(expected)
				: expected.test(output)
		)
			return output;
		await Bun.sleep(70);
	} while (Date.now() < end);
	throw new Error(`Waiting for ${expected}, last status: ${output}`);
}
