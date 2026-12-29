import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const version = process.env.VERSION;
const tag = `v${version}`;
const [bun, ...prefix] = process.argv.slice(2);
const run = (command, ...args) =>
	execFileSync(command, args, { stdio: "inherit" });
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

function requireCleanMain() {
	if (git("branch", "--show-current") !== "main")
		throw new Error("Run make release from main");
	if (git("status", "--porcelain", "--untracked-files=all"))
		throw new Error("Release requires a clean working tree");
}

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
if (
	!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version) ||
	!version.split(".").every((part) => Number.isSafeInteger(Number(part))) ||
	version.localeCompare(pkg.version, "en", { numeric: true }) <= 0
)
	throw new Error(`Expected VERSION=X.Y.Z newer than ${pkg.version}`);

requireCleanMain();
if (
	git("tag", "--list", tag) ||
	git("ls-remote", "--tags", "origin", `refs/tags/${tag}`)
)
	throw new Error(`Tag ${tag} already exists`);

for (const args of [
	["install", "--frozen-lockfile"],
	["run", "typecheck"],
	["run", "check"],
	["test"],
]) {
	run(bun, ...prefix, ...args);
}

requireCleanMain();
pkg.version = version;
writeFileSync("package.json", `${JSON.stringify(pkg, null, "\t")}\n`);
run("git", "commit", "-m", `Release ${tag}`, "--", "package.json");
run("git", "tag", tag);
run(
	"git",
	"push",
	"--atomic",
	"origin",
	"HEAD:refs/heads/main",
	`refs/tags/${tag}`,
);
