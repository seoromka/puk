# Contributing to puk

[English guide](README.md) · [Руководство на русском](README.ru.md)

## Local development

Use Git, Bun (tested with 1.5.0) and the Backlog.md CLI (tested with 2.1.1). Run these commands at the repository root.

```sh
bun install --frozen-lockfile
bun run build
./dist/puk --version
./dist/puk --help
```

Use the absolute path to `dist/puk` from a disposable project to try changes without replacing your installed CLI. For a local installation, `make install` installs dependencies, builds and copies the executable to `$HOME/.local/bin/puk`. It falls back to `npx -y bun@1.5.0` if Bun is missing. To change the destination, run `make install BINDIR="$HOME/bin"`. Put the chosen directory on `PATH` and check `type -a puk`.

For project tasks, start with `backlog agent-instructions` and open the relevant card with `backlog task view <id>`. Use the Backlog CLI for record changes. Keep local agent settings, credentials, `.puk/state/`, dependencies and generated binaries out of commits.

## Checks

Run a focused test while iterating, then run all checks before submitting changes.

```sh
bun test src/test/cli.test.ts
bun run typecheck
bun run check
bun test
git diff --check
```

The tests compile the CLI, create temporary boards and simulate the Orca CLI. They need Git and `backlog` on `PATH`. No live Orca session is required. When changing CLI output, check both `LC_ALL=en_US.UTF-8` and `LC_ALL=ru_RU.UTF-8`.

For a manual check, follow [Try one task](README.md#try-one-task) in a separate project. Confirm three automatic stages and a single queued task in preview. Stop preview and move the test card back to **To Do** before checking a live connection in Orca. Moving it to **Planning** with the worker running starts a real agent in the current workspace.

## Build release artifacts locally

```sh
bun run build:release
cd dist/release
shasum -a 256 -c checksums.txt
```

On Linux you can use `sha256sum -c checksums.txt`. Expect four archives for macOS and glibc Linux on arm64 and x64. Each contains an executable named `puk`. Test each archive on its matching system with `puk --version` and `puk --help`. Building archives is safe to do locally and publishes nothing.

## Continuous integration

On each push to `main`, [CI](.github/workflows/ci.yml) runs type checking, Biome and the test suite, builds all four archives once and packs the five npm packages. Each macOS and Linux runner tests the same `distribution` artifact. To repeat the checks locally after `bun run build:release`, use Node.js 24 and npm at the repository root.

```sh
bun run pack:npm
sh scripts/test-release.sh "$(node -p 'process.platform + "-" + process.arch')" "$(node -p 'require("./package.json").version')"
node scripts/test-npm.mjs
```

The installation test uses a temporary npm prefix and a local registry. CI publishes no packages, tags or releases.

## Release procedure for maintainers

The first public release is **v0.1.0**. The tag workflow should call `.github/workflows/ci.yml` and require that job to succeed before publishing the tested files from `distribution`.

1. For the first release, confirm name availability, publishing rights and maintainer approval before publishing packages or pushing the tag. Use the verified artifacts for initial publication. Configure [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/) for the release workflow in `seoromka/puk` on all five packages. Keep long-lived npm tokens out of CI.
2. Use SemVer. Before 1.0, bump patch for fixes and minor for features. The root `package.json` version drives the CLI and all packages. For subsequent releases, run `make release VERSION=0.2.0` with the intended version from a clean checkout. **This command publishes changes.** It runs checks, updates the version, commits, tags and pushes the commit and tag.
3. For a `vX.Y.Z` tag, verify that Actions checks the version, types, lint, tests and platform builds before publication. Publish `puk-cli-darwin-arm64`, `puk-cli-darwin-x64`, `puk-cli-linux-arm64` and `puk-cli-linux-x64` first. Publish `puk-cli` last with exact matching optional dependency versions. On a retry, skip versions already published.
4. Verify the [GitHub release](https://github.com/seoromka/puk/releases) contains the four archives, SHA-256 `checksums.txt` and release notes. Check all five versions on npm. In a clean environment run `npm install -g puk-cli`, `type -a puk`, `puk --version`, `puk upgrade --check` and `puk upgrade` again at the latest version. Check `puk init` and `puk worker start --preview` on a test board. Record links, platforms and results on the release task.
