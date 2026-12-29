import { execFileSync } from "node:child_process";
import {
	chmodSync,
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { resolve } from "node:path";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const output = resolve("dist/npm");
mkdirSync(output, { recursive: true });

function pack(name, metadata, prepare) {
	const cwd = mkdtempSync("dist/pack-");
	try {
		mkdirSync(`${cwd}/bin`);
		copyFileSync("LICENSE", `${cwd}/LICENSE`);
		const manifest = {
			name,
			version,
			license: "MIT",
			repository: {
				type: "git",
				url: "git+https://github.com/seoromka/puk.git",
			},
			files: ["bin"],
			...metadata,
		};
		writeFileSync(`${cwd}/package.json`, JSON.stringify(manifest, null, 2));
		prepare(`${cwd}/bin`);
		execFileSync("npm", ["pack", "--pack-destination", output], {
			cwd,
			stdio: "inherit",
		});
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
}

const optionalDependencies = {};
for (const target of [
	"darwin-arm64",
	"darwin-x64",
	"linux-arm64",
	"linux-x64",
]) {
	const [os, cpu] = target.split("-");
	const name = `puk-cli-${target}`;
	optionalDependencies[name] = version;
	const platform = { os: [os], cpu: [cpu] };
	if (os === "linux") platform.libc = ["glibc"];
	pack(name, platform, (bin) => {
		execFileSync("tar", [
			"-xzf",
			`dist/release/puk-${target}.tar.gz`,
			"-C",
			bin,
			"puk",
		]);
	});
}

pack(
	"puk-cli",
	{ bin: { puk: "bin/puk.cjs" }, optionalDependencies },
	(bin) => {
		copyFileSync("scripts/puk.cjs", `${bin}/puk.cjs`);
		chmodSync(`${bin}/puk.cjs`, 0o755);
	},
);
