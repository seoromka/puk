import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { version } from "../../package.json";
import { bin, run, testProjects } from "./project";

const { temp } = testProjects();

function withNpm(script: string) {
	const cwd = mkdtempSync(join(temp, "upgrade-"));
	writeFileSync(join(cwd, "npm"), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
	return (args: string[], env: NodeJS.ProcessEnv = {}) =>
		run(cwd, ["puk", ...args], `${bin}:${cwd}`, env);
}

test("upgrade and update --check request latest each time without installing outside a project", () => {
	const puk = withNpm(`[ "$1" = view ] || exit 1
echo "$LATEST"`);
	for (const command of ["upgrade", "update"]) {
		for (const latest of ["20.0.0", "20.1.0"]) {
			const result = puk([command, "--check"], { LATEST: latest });
			expect(result.code, result.err).toBe(0);
			expect(result.out).toContain(version);
			expect(result.out).toContain(latest);
			expect(result.out).toContain("Update available");
		}
	}
});

test("--check reports no upgrade for equal or older versions and rejects unstable latest", () => {
	const puk = withNpm('echo "$LATEST"');
	for (const latest of [version, "0.0.9"]) {
		const result = puk(["update", "--check"], {
			LATEST: latest,
			LC_ALL: "ru_RU.UTF-8",
		});
		expect(result.code, result.err).toBe(0);
		expect(result.out).toContain("Обновление не требуется");
	}
	for (const latest of ["20.0.0-rc.1", "invalid"]) {
		const result = puk(["upgrade", "--check"], { LATEST: latest });
		expect(result.code).toBe(1);
		expect(result.err).toContain("stable");
	}
});

test("manual installation gives migration instructions without invoking npm", () => {
	const puk = withNpm("echo unexpected-npm >&2; exit 1");
	for (const command of ["upgrade", "update"]) {
		const result = puk([command]);
		expect(result.code).toBe(1);
		expect(result.err).toContain("type -a puk");
		expect(result.err).toContain("npm install -g puk-cli");
		expect(result.err).not.toContain("unexpected-npm");
	}
});

test("explicit check explains missing npm and preserves registry errors", () => {
	const missing = run(temp, ["puk", "update", "--check"], bin);
	expect(missing.code).toBe(1);
	expect(missing.err).toContain("npm");
	expect(missing.err).toContain("PATH");
	const offline = withNpm("echo ENETUNREACH >&2; exit 1");
	const result = offline(["upgrade", "--check"]);
	expect(result.code).toBe(1);
	expect(result.err).toContain("npm view");
	expect(result.err).toContain("ENETUNREACH");
});
