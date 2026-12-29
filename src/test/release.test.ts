import { afterEach, expect, test } from "bun:test";
import {
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { run } from "./project";

const root = resolve(import.meta.dir, "../..");
const projects: string[] = [];
afterEach(() => {
	for (const cwd of projects.splice(0))
		rmSync(cwd, { recursive: true, force: true });
});

function project() {
	const cwd = mkdtempSync(join(tmpdir(), "puk-release-"));
	projects.push(cwd);
	copyFileSync(join(root, "Makefile"), join(cwd, "Makefile"));
	symlinkSync(join(root, "scripts"), join(cwd, "scripts"));
	writeFileSync(join(cwd, "package.json"), '{"version":"0.1.0"}');
	function command(name: string, script: string) {
		writeFileSync(join(cwd, name), `#!/bin/sh\nset -eu\n${script}\n`, {
			mode: 0o755,
		});
	}
	const read = (file: string) => readFileSync(join(cwd, file), "utf8");
	const exec = (args: string[], env = {}) =>
		run(cwd, args, `${cwd}:${process.env.PATH}`, env);
	return { cwd, command, read, exec };
}

test("make release checks the old version before committing and pushing both refs", () => {
	const { command, exec, read } = project();
	command(
		"git",
		`case "$1" in
		branch) echo main ;;
		status|ls-remote) ;;
		tag) if [ "$2" != --list ]; then echo "$*" >> changes; fi ;;
		commit|push) echo "$*" >> changes ;;
		*) exit 1 ;;
	esac`,
	);
	command(
		"bun",
		`grep -q '0.1.0' package.json
		echo "$*" >> checks`,
	);
	const result = exec(["make", "release", "VERSION=0.2.0"]);
	expect(result.code, result.err).toBe(0);
	expect(read("checks")).toContain("run typecheck");
	expect(read("checks")).toContain("run check");
	expect(read("checks")).toContain("test");
	expect(JSON.parse(read("package.json")).version).toBe("0.2.0");
	expect(read("changes")).toMatch(
		/^commit .*v0\.2\.0.*package\.json\ntag v0\.2\.0\npush --atomic origin .*main refs\/tags\/v0\.2\.0\n$/,
	);
});

test("failed checks or a dirty tree leave the version and refs alone", () => {
	const { command, exec, read } = project();
	command(
		"git",
		`case "$1" in
		branch) echo main ;;
		status) echo "$DIRTY" ;;
		tag|ls-remote) ;;
		*) echo "changed refs" >&2; exit 1 ;;
	esac`,
	);
	command(
		"bun",
		`echo "checking $*" >&2
		[ "$*" != "run check" ]`,
	);
	for (const DIRTY of ["?? untracked", " M edits", ""]) {
		const result = exec(["make", "release", "VERSION=0.2.0"], { DIRTY });
		expect(result.code).not.toBe(0);
		expect(result.err.includes("checking run check")).toBe(DIRTY === "");
		expect(result.err).not.toContain("changed refs");
		expect(JSON.parse(read("package.json")).version).toBe("0.1.0");
	}
});

test("release requires a newer stable version and an unused tag", () => {
	const { command, exec } = project();
	command(
		"git",
		`case "$1" in
		branch) echo main ;;
		status|tag) ;;
		ls-remote) echo "sha refs/tags/v0.2.0" ;;
		*) exit 1 ;;
	esac`,
	);
	command("bun", "echo unexpected >&2; exit 1");
	for (const version of ["", "01.2.0", "0.2.0-rc", "0.1.0", "0.0.9", "0.2.0"]) {
		const result = exec(["make", "release", `VERSION=${version}`]);
		expect(result.code).not.toBe(0);
		expect(result.err).not.toContain("unexpected");
		expect(result.err).toContain(
			version === "0.2.0" ? "already exists" : "VERSION",
		);
	}
});

function distribution() {
	const fixture = project();
	const packages = [
		"puk-cli-darwin-arm64",
		"puk-cli-darwin-x64",
		"puk-cli-linux-arm64",
		"puk-cli-linux-x64",
		"puk-cli",
	];
	const files = packages.map((name) => `dist/npm/${name}-0.1.0.tgz`);
	mkdirSync(join(fixture.cwd, "dist/npm"), { recursive: true });
	for (const file of files) writeFileSync(join(fixture.cwd, file), "");
	return { ...fixture, files };
}

test("npm publication rejects a mismatched tag and stops on a registry error", () => {
	const { command, exec } = distribution();
	command("curl", "echo 503");
	command("npm", "echo unexpected >&2; exit 1");
	const publish = (tag: string) => exec(["sh", "scripts/publish-npm.sh", tag]);
	const mismatch = publish("v0.2.0");
	expect(mismatch.code).not.toBe(0);
	expect(mismatch.err).toContain("v0.1.0");
	const failed = publish("v0.1.0");
	expect(failed.code).not.toBe(0);
	expect(failed.err).toContain("503");
	expect(failed.err).not.toContain("unexpected");
});

test("npm retries publish only missing tarballs and the CLI comes last", () => {
	const { cwd, command, exec, read, files } = distribution();
	command(
		"curl",
		`for url do :; done
		name=$(basename "$(dirname "$url")")
		if grep -qxF "dist/npm/$name-0.1.0.tgz" published; then echo 200; else echo 404; fi`,
	);
	command(
		"npm",
		`[ "$1" = publish ] && [ -f "$2" ] || exit 1
		[ "$2" != "$FAIL" ] || exit 2
		echo "$2" >> published`,
	);
	writeFileSync(join(cwd, "published"), "");
	const publish = (FAIL = "") =>
		exec(["sh", "scripts/publish-npm.sh", "v0.1.0"], { FAIL });
	rmSync(join(cwd, "dist/npm/puk-cli-0.1.0.tgz"));
	expect(publish().code).not.toBe(0);
	expect(read("published")).toBe("");
	writeFileSync(join(cwd, "dist/npm/puk-cli-0.1.0.tgz"), "");
	expect(publish(files[2]).code).not.toBe(0);
	expect(read("published").trim().split("\n")).toEqual(files.slice(0, 2));
	expect(publish().code).toBe(0);
	expect(publish().code).toBe(0);
	expect(read("published").trim().split("\n")).toEqual(files);
});

test("GitHub Release stops before any writes when the lookup fails", () => {
	const { cwd, command, exec, read } = project();
	writeFileSync(join(cwd, "writes"), "");
	command(
		"gh",
		`case "$1 $2" in
			"release view"|api*) echo "HTTP 503" >&2; exit 1 ;;
			*) echo "$*" >> writes ;;
		esac`,
	);
	const result = exec(["sh", "scripts/publish-github.sh", "v0.1.0"]);
	expect(result.err).toContain("503");
	expect(read("writes")).toBe("");
	expect(result.code).not.toBe(0);
});

test("GitHub Release leaves a draft without release notes untouched", () => {
	const { cwd, command, exec, read } = project();
	writeFileSync(join(cwd, "writes"), "");
	command(
		"gh",
		`if [ "$1" = api ]; then
			printf '[[{"tag_name":"v0.1.0","draft":true,"body":%s}]]' "$BODY"
		else
			echo "$*" >> writes
		fi`,
	);
	for (const BODY of ["null", '""', '"  "']) {
		const result = exec(["sh", "scripts/publish-github.sh", "v0.1.0"], {
			BODY,
		});
		expect(read("writes")).toBe("");
		expect(result.code).not.toBe(0);
		expect(result.err).toContain("release notes");
	}
});

test("GitHub Release resumes interrupted uploads and leaves a published release intact", () => {
	const { cwd, command, exec, read } = project();
	const assets = [
		"puk-darwin-arm64.tar.gz",
		"puk-darwin-x64.tar.gz",
		"puk-linux-arm64.tar.gz",
		"puk-linux-x64.tar.gz",
		"checksums.txt",
	];
	mkdirSync(join(cwd, "dist/release"), { recursive: true });
	for (const asset of assets)
		writeFileSync(join(cwd, "dist/release", asset), "");
	command(
		"gh",
		`if [ "$1" = api ]; then
			echo '[[{"tag_name":"v0.0.9","draft":false}],['
			if [ -f state ]; then
				printf '{"tag_name":"v0.1.0","draft":%s,"body":"Changes"}' "$(cat state)"
			fi
			echo ']]'
			exit 0
		fi
		[ "$1" = release ] && [ "$3" = v0.1.0 ] || exit 1
		case "$2" in
			create)
				[ ! -f state ] || exit 1
				echo "$*" >> created
				echo true > state ;;
			upload)
				[ "$(cat state)" = true ] && [ "$FAIL" = no ] || exit 1
				shift 3
				for file do
					[ "$file" = --clobber ] || { test -f "$file"; basename "$file" >> uploaded; }
				done ;;
			edit) [ "$4" = --draft=false ] && echo false > state ;;
			*) exit 1 ;;
		esac`,
	);
	const publish = (FAIL = "no") =>
		exec(["sh", "scripts/publish-github.sh", "v0.1.0"], { FAIL });
	expect(publish("yes").code).not.toBe(0);
	expect(read("state").trim()).toBe("true");
	expect(read("created")).toContain("--generate-notes");
	expect(read("created")).toContain("--verify-tag");
	expect(publish().code).toBe(0);
	expect(read("state").trim()).toBe("false");
	expect(publish().code).toBe(0);
	expect(read("uploaded").trim().split("\n").sort()).toEqual(assets.sort());
});
