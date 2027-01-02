# puk

[![npm](https://img.shields.io/npm/v/puk-cli)](https://www.npmjs.com/package/puk-cli)
[![MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/seoromka/puk/ci.yml?branch=main&label=CI)](https://github.com/seoromka/puk/actions)

English · [Русский](README.ru.md) · [Contributing](CONTRIBUTING.md)

**puk — AI agent orchestration for Backlog.md and Orca.**

Move a [Backlog.md](https://github.com/MrLesk/Backlog.md) task to **Planning**. A local puk worker starts an Orca agent to plan the change, another to implement it and a third to check it. You decide what to ship at **Review**. Each agent reads the previous agent’s notes on the task.

Run one worker per project. There is no separate server. Agents share your working tree, including uncommitted changes. The default limit is one agent at a time.

## Install

For the first public release, use macOS (Apple Silicon or Intel) or Linux with glibc (arm64 or x64). Windows and musl builds are outside this release.

- **Before publication**, clone this repository and run `make install` at its root. Add `$HOME/.local/bin` to `PATH` and check `puk --version`. See [local development](CONTRIBUTING.md#local-development) for build requirements.
- **Once published**, install with Node.js and npm. Keep optional dependencies enabled so npm can select the native binary. You won’t need Bun or a checkout.

```sh
npm install -g puk-cli
puk --version
```

Without npm, download the matching archive and `checksums.txt` from the same [GitHub release](https://github.com/seoromka/puk/releases). Choose `puk-darwin-arm64.tar.gz`, `puk-darwin-x64.tar.gz`, `puk-linux-arm64.tar.gz` or `puk-linux-x64.tar.gz`. Compare its SHA-256 with the listed value before extracting `puk` into a directory on `PATH`.

Install Backlog.md separately (`npm install -g backlog.md`). Check that `backlog statistics --section summary --json` works in your project. The example uses Backlog.md 2.1.1. For live runs you also need Orca, its CLI on `PATH` and a configured agent such as `codex`. You can preview the queue without Orca.

## Try one task

### 1. Set up the board

Use an existing project or run `backlog init` in a new project directory. For this example, set the following line in the **new** board’s `backlog/config.yml` (or `.backlog/config.yml`). On an existing board, adapt the stage names and prompts below to your columns.

```yaml
statuses: ["To Do", "Planning", "Development", "Code Review", "Review", "Done"]
```

```mermaid
flowchart LR
    T[To Do] -->|human| P[Planning]
    P -->|agent| D[Development]
    D -->|agent| C[Code Review]
    C -->|approved| R[Review]
    C -->|changes| D
    R -->|human requests changes| D
    R -->|human accepts| F[Done]
```

Run `puk init` at the project root. It creates `.puk/puk.yml` with every stage set to manual. Keep the configuration, `.puk/.gitignore` and any prompt files in Git. The generated ignore rule keeps `.puk/state/` local.

### 2. Give each automatic stage a prompt

Copy this example into `.puk/puk.yml`. Change `codex` if you use another Orca agent. The person or agent doing the work moves the card. Sending a report alone leaves the status unchanged.

```yaml
backlog_pull_interval: 5
concurrency: 1
stages:
  To Do:
    human: true
  Planning:
    human: false
    agent: codex
    prompt: |
      Read {{task.id}} with backlog task view. Check scope and acceptance criteria.
      Use backlog task edit to save an Implementation Plan and move the task to Development.
      If blocked, record the reason in Implementation Notes and keep the status.
      Send worker_done in Orca. Do not commit.
  Development:
    human: false
    agent: codex
    max_runs: 5
    prompt: |
      Read {{task.id}}, its plan and the latest Implementation Notes in Backlog.md.
      Implement the task or address the requested changes. Run the relevant tests.
      Use backlog task edit to append results to Implementation Notes and move the task to Code Review.
      If blocked, record the reason instead and keep the status.
      Send worker_done in Orca. Do not commit.
  Code Review:
    human: false
    agent: codex
    prompt: |
      Check the changes for {{task.id}} against the acceptance criteria and test results.
      Use backlog task edit to append findings to Implementation Notes.
      Move the task to Development for fixes or to Review for human approval.
      If blocked, record the reason and keep the status.
      Send worker_done in Orca. Do not commit.
  Review:
    human: true
  Done:
    human: true
```

Run `puk init` again. It validates the existing configuration without overwriting it. Expect **3 automatic stages**. If the count differs, compare the stage names with `backlog config list`. The last column is always final.

### 3. Preview the queue

Move one unblocked test task to **Planning**. For a fresh board, create one with a small, verifiable change.

```sh
backlog task create "Add a one-line project description to README.md" -s Planning
puk worker start --preview
```

In the terminal, **Preview** shows the queue, project and stage limits, and time until the next check. It never connects to Orca or starts agents. Run `puk status` in a second terminal at the same project root to see the full list. Expect one row like `TASK-1  Planning  Queued` and zero occupied slots. If other tasks appear, move them to manual stages before going live. Stop preview with **Ctrl+C**.

### 4. Start the worker in Orca

Open this project in Orca. In its integrated terminal, run the following from the project root.

```sh
puk worker start
```

The worker checks the Orca session and reads the board immediately. With an empty queue you can verify both connections before moving a task to **Planning**. With a queued task it starts a new agent session right away. Run `puk status` in the other terminal to see the stage, agent, elapsed time and Dispatch ID.

The terminal keeps launch and result events above a live list of active agents. Each entry shows the launch stage, task, agent, model and effort when known, and elapsed time. The list shows occupied slots and the time until the next check.

**Needs attention** lists tasks waiting for a retry or at their run limit. If a launch fails while another agent is running, the reason appears here while the task remains queued for that stage. **Queued** shows up to five tasks in queue order. A full stage shows its occupied slots and limit. A count like `+3` means three more entries are hidden. Use `puk status` for the full list.

Use `puk worker start --plain` for a line-by-line log with queue changes and Dispatch IDs. Redirecting output to a file or pipe selects this mode automatically. Both modes support `--preview`.

At **Review**, inspect the changes and notes. Move the card to **Done** to accept it, or add feedback to Implementation Notes and return it to **Development**.

## How the queue works

- The worker polls every five seconds in this example. Dependencies must reach the final column. Later stages go first, then higher priority, then board order.
- Use exactly one of `prompt` and `prompt_file` per automatic stage. For example, `prompt_file: prompts/develop.md` loads `.puk/prompts/develop.md`. Both forms expand `{{task.id}}` to the full ID. Omit `model` and `effort` for Orca defaults. Setting `effort` requires `model`.
- Project and optional stage `concurrency` limits apply together. On each poll the worker reloads configuration and prompts for future runs. Invalid settings pause dispatch until fixed. Active agents keep their instructions and slots.
- A matching Orca `worker_done` for the Run, Task and Dispatch releases the slot, even on failure. Moving the card early or closing the chat cannot replace the report. The next run follows the board status.
- **Waiting for retry** means the agent reported without changing status. **Max runs reached** means the per-task stage limit was used up. Here `max_runs: 5` allows the first development run and four returns. The default is unlimited. After resolving the issue, run `puk retry TASK-1` with the full ID to allow one more attempt through the normal queue. This preserves the counters and status.

## Stop and recover

Press **Ctrl+C** to stop dispatch. The worker waits for any outstanding launch receipt, then lists the tasks and stages of agents that keep working. It lists unconfirmed launches separately. Restart in the same project with `puk worker start`. Before dispatching, puk checks saved reports and reconciles active agents. Restored runs keep their original start time and launch settings. Older records omit missing details. A run marked **Unconfirmed** still occupies its slots while the worker checks Orca again.

If the worker stops on a `.puk/state/worker/<task-id>.pending` file, check the launch in Orca first. Remove the marker only if the agent never started. For an accepted launch, restore the task’s run record in `.puk/state/<task-id>.json` with the matching attempt ID, start time, Run, Task, Dispatch and stage counts including that attempt. Conflicting IDs, damaged state or unavailable report history must be resolved before restarting. Keep a backup of the state before any repair.

## Switch from make install to npm

Run `type -a puk` before and after `npm install -g puk-cli`. If the old `~/.local/bin/puk` takes precedence, move that confirmed manual copy aside or put npm’s bin directory first on `PATH`. If both installations target the same file, move the manual copy aside **before** installing. Open a new shell and verify the first path and version.

```sh
type -a puk
puk --version
```

## Update, roll back or uninstall

The following commands target the published npm release. Check `puk --help` for availability in development builds.

| Command | Effect |
| --- | --- |
| `puk upgrade --check` | Query npm now and compare installed and available versions without installing. |
| `puk upgrade` or `puk update` | Install and verify a newer stable `latest` globally without prompting. Manual copies stay in place. |
| `npm install -g puk-cli@0.1.0` | Pin a published version, for example to roll back. Verify with `puk --version`. |
| `npm uninstall -g puk-cli` | Remove the global npm installation after stopping your workers. |

In the release workflow, worker startup and `puk status` check npm in the background at most once per user per 24 hours across projects. Network errors are silent. Updates require an explicit command.

For manual installs, replace the binary from a verified archive or rerun `make install` from the desired checkout. To uninstall, remove only that binary after confirming its location with `type -a puk`. Project configuration, prompts and run state stay in `.puk/`.

**Restart each worker after changing versions.** A running worker keeps its original version. Compare `puk --version` with the worker version in `puk status` when available. Stop with **Ctrl+C**, then restart in the same project and mode, including `--preview` if applicable. When migrating from a build without launch recovery, wait for every **Starting** row to show **Running** and a Dispatch ID before stopping.

The CLI chooses Russian for a Russian locale and English otherwise. It checks `LC_ALL`, `LC_MESSAGES`, `LANG`, then the system locale. Try `LC_ALL=ru_RU.UTF-8 puk --help`. Commands, flags and board names stay the same.
