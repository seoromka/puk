import pc from "picocolors";
import type { ActiveRun, StartingRun } from "../file-system/run";
import { messages } from "../i18n";
import { elapsed } from "./run";

type WorkerView = {
	runs: (StartingRun | ActiveRun)[];
	unconfirmed: ReadonlySet<string>;
	limit: number;
	idle: boolean;
	nextPoll: number;
};

function field(value?: string) {
	return typeof value === "string"
		? Bun.stripANSI(value)
				.replace(/\p{Cc}/gu, " ")
				.trim()
		: "";
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function shorten(text: string, width: number) {
	if (width < 1) return "";
	if (Bun.stringWidth(text) <= width) return text;
	let result = "";
	for (const { segment } of graphemes.segment(text)) {
		width -= Bun.stringWidth(segment);
		if (width < 1) break;
		result += segment;
	}
	return `${result}…`;
}

function agentLines(
	run: StartingRun | ActiveRun,
	unconfirmed: boolean,
	now: number,
	width: number,
) {
	const label = unconfirmed
		? messages.unconfirmed
		: "orca" in run
			? messages.inProgress
			: messages.starting;
	const icon = unconfirmed ? "⚠" : "orca" in run ? "●" : "◌";
	const color = unconfirmed ? pc.yellow : pc.cyan;
	const task = field(run.taskId);
	const stage = field(run.stage);
	const duration = pc.gray(elapsed(now - run.startedAt));
	let first = `${color(`${icon} ${label}`)}  ${task}  ${stage}`;
	if (Bun.stringWidth(first) > width)
		first = `${color(label)} ${task} ${stage}`;
	if (Bun.stringWidth(first) > width) {
		return [
			[`${task} ${stage}`, `${color(label)} ${duration}`],
			[`${color(label)} ${task}`, `${stage} ${duration}`],
			[`${color(label)} ${stage}`, `${task} ${duration}`],
		].find((pair) => pair.every((line) => Bun.stringWidth(line) <= width));
	}
	const title = shorten(field(run.title), width - Bun.stringWidth(first) - 2);
	const agent = field(run.agent);
	const model = field(run.model);
	const effort = field(run.effort);
	const details = model ? `${agent} · ${model}` : agent;
	const variants = [
		effort ? `${details} (${effort})` : details,
		details,
		agent,
	];
	const second = variants
		.map((value) => `  ${value} · ${duration}`)
		.find((line) => Bun.stringWidth(line) <= width);
	return [title ? `${first}  ${title}` : first, second ?? duration];
}

function activeLines(
	state: WorkerView,
	load: string,
	width: number,
	height: number,
	countdown: string,
) {
	const header = `${messages.activeAgents}  ${load}`;
	const heading =
		Bun.stringWidth(header) <= width ? header : shorten(load, width);
	const lines = [pc.cyan(heading)];
	const now = Date.now();
	let hidden = state.runs.length;
	for (const run of state.runs) {
		// Keep complete pairs together. The hidden count can share the heading.
		if (lines.length + 2 >= height) break;
		const pair = agentLines(run, state.unconfirmed.has(run.taskId), now, width);
		if (!pair) continue;
		lines.push(...pair);
		hidden--;
	}
	if (hidden) {
		const message = `${messages.hiddenAgents}: ${hidden}`;
		const compact = `+${hidden}`;
		if (lines.length + 1 >= height) {
			const combined = `${heading} · ${message}`;
			lines[0] = pc.cyan(
				Bun.stringWidth(combined) <= width
					? combined
					: shorten(`${load} · ${compact}`, width),
			);
		} else
			lines.push(
				pc.gray(
					Bun.stringWidth(message) <= width ? message : shorten(compact, width),
				),
			);
	}
	if (lines.length < height) lines.push(pc.gray(countdown));
	return lines;
}

function render(state: WorkerView, preview: boolean, seconds: number) {
	const load = `${state.runs.length}/${state.limit}`;
	const width = Math.max(1, (process.stdout.columns || 80) - 1);
	const height = process.stdout.rows || 24;
	const countdown = messages.nextPoll(seconds);
	const time = `${seconds}${messages.seconds}`;
	if (state.runs.length)
		return activeLines(
			state,
			load,
			width,
			height,
			Bun.stringWidth(countdown) <= width ? countdown : shorten(time, width),
		);
	const heading = preview ? messages.previewLabel : messages.activeWorker;
	const detail = state.idle ? messages.empty : messages.concurrency;
	const full = `● ${heading} · ${detail} ${load} · ${countdown}`;
	const short = `${preview ? heading : "●"} ${load} · `;
	return [
		Bun.stringWidth(full) <= width
			? `${pc.cyan(`● ${heading}`)} · ${pc.gray(detail)} ${pc.cyan(load)} · ${pc.gray(countdown)}`
			: pc.cyan(short.slice(0, width)) +
				pc.gray(time.slice(0, Math.max(0, width - short.length))),
	];
}

export function workerOutput(preview: boolean, plain: boolean) {
	const interactive = !plain && Boolean(process.stdout.isTTY);
	let state: WorkerView | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let visible = false;

	function clear() {
		if (visible) process.stdout.write("\r\x1b[J");
		visible = false;
	}

	function draw() {
		if (!state) return;
		clearTimeout(timer);
		const remaining = Math.max(0, state.nextPoll - performance.now());
		const seconds = Math.ceil(remaining / 1000);
		const lines = render(state, preview, seconds);
		// Wrap at the last column so the block stays on the cursor's logical
		// line. Otherwise resizing can push individual rows into scrollback.
		const wrap = `\x1b[${process.stdout.columns || 80}G `;
		const back = lines.length > 1 ? `\r\x1b[${lines.length - 1}A` : "\r";
		process.stdout.write((visible ? "\r\x1b[J" : "") + lines.join(wrap) + back);
		visible = true;
		// Keep elapsed time ticking even when an outstanding launch delays a poll.
		if (remaining > 0 || state.runs.length)
			timer = setTimeout(
				draw,
				remaining ? Math.ceil(remaining - (seconds - 1) * 1000) : 1000,
			);
	}

	function event(message: string, diagnostic = false) {
		clear();
		const stamp = pc.gray(new Date().toTimeString().slice(0, 8));
		if (diagnostic) console.error(stamp, message);
		else console.log(stamp, message);
		draw();
	}

	if (interactive) process.stdout.on("resize", draw);
	return {
		interactive,
		log: (message: string) => event(message),
		error: (message: string) => event(message, true),
		update(view: WorkerView) {
			if (!interactive) return;
			state = view;
			draw();
		},
		close() {
			if (interactive) process.stdout.off("resize", draw);
			state = undefined;
			clearTimeout(timer);
			clear();
		},
	};
}
