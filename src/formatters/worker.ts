import pc from "picocolors";
import type { Launch } from "../core/queue";
import type { ActiveRun, StartingRun } from "../file-system/run";
import { messages } from "../i18n";
import { elapsed } from "./run";

type WorkerView = {
	runs: (StartingRun | ActiveRun)[];
	queue: Omit<Launch, "stage">[];
	attention: {
		taskId: string;
		stage: string;
		reason: string;
		title?: string;
	}[];
	stageLimits: { stage: string; concurrency: number }[];
	unconfirmed: ReadonlySet<string>;
	limit: number;
	configError?: string;
	dispatchError?: string;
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
	return lines;
}

function taskLine(
	id: string,
	stage: string,
	title: string,
	width: number,
	detail = "",
	compact = detail,
) {
	const task = `${field(id)}  ${field(stage)}`;
	const suffix = detail ? ` · ${detail}` : "";
	if (Bun.stringWidth(task + suffix) > width)
		return shorten(`${field(id)} ${field(stage)} ${compact}`.trimEnd(), width);
	const name = shorten(
		field(title),
		width - Bun.stringWidth(task + suffix) - 2,
	);
	return (name ? `${task}  ${name}` : task) + suffix;
}

function queuedLine(
	state: WorkerView,
	{ id, status, title }: WorkerView["queue"][number],
	width: number,
) {
	const limit =
		state.stageLimits.find(({ stage }) => stage === status)?.concurrency ??
		state.limit;
	const count = state.runs.filter(({ stage }) => stage === status).length;
	const load = count >= limit ? `${count}/${limit}` : "";
	return taskLine(
		id,
		status,
		title,
		width,
		load && `${messages.stageLimit} ${load}`,
		load,
	);
}

function render(state: WorkerView, preview: boolean, seconds: number) {
	const load = `${state.runs.length}/${state.limit}`;
	const width = Math.max(1, (process.stdout.columns || 80) - 1);
	const height = process.stdout.rows || 24;
	const countdown = messages.nextPoll(seconds);
	const time = `${seconds}${messages.seconds}`;
	const limits = preview
		? state.stageLimits.map(
				({ stage, concurrency }) => `${field(stage)} 0/${concurrency}`,
			)
		: [];
	const lines: string[] = [];
	if (state.configError) {
		const reason = field(state.configError).replace(
			`${messages.invalidConfig}: `,
			"",
		);
		lines.push(pc.yellow(shorten(`⚠ ${messages.paused} ${reason}`, width)));
	}
	if (state.dispatchError && lines.length < height)
		lines.push(
			pc.red(
				shorten(
					`⚠ ${messages.dispatchStopped}. ${field(state.dispatchError)}`,
					width,
				),
			),
		);
	if (lines.length === height) return lines;
	if (
		lines.length ||
		state.runs.length ||
		state.queue.length ||
		state.attention.length
	) {
		if (state.runs.length) {
			lines.push(...activeLines(state, load, width, height - lines.length));
		} else {
			const label = preview ? messages.previewLabel : messages.activeWorker;
			let heading = `${label}  ${load}`;
			// Wrap limits only into rows left over after the lists and timer.
			const reserved =
				1 +
				(state.attention.length ? state.attention.length + 1 : 0) +
				(state.queue.length ? Math.min(5, state.queue.length) + 1 : 0);
			for (const limit of limits) {
				const combined = `${heading} · ${limit}`;
				if (Bun.stringWidth(combined) <= width) heading = combined;
				else if (lines.length + 1 < height - reserved) {
					lines.push(pc.cyan(shorten(heading, width)));
					heading = limit;
				} else break;
			}
			lines.push(pc.cyan(shorten(heading, width)));
		}
		const hidden: string[] = [];
		const compact: string[] = [];
		function section<T>(
			label: string,
			icon: string,
			items: T[],
			format: (item: T) => string,
			max = items.length,
		) {
			if (!items.length) return;
			const rows = height - lines.length - 1;
			if (rows < 2) {
				hidden.push(`${label} +${items.length}`);
				compact.push(`${icon} +${items.length}`);
				return;
			}
			const visible = items.slice(0, Math.min(max, rows - 1));
			const more = items.length - visible.length;
			const counts = more ? `${items.length} · +${more}` : String(items.length);
			const available = width - Bun.stringWidth(counts) - 2;
			const heading =
				available > 1
					? `${shorten(label, available)}  ${counts}`
					: `${icon} ${items.length}${more ? ` +${more}` : ""}`;
			lines.push(shorten(heading, width), ...visible.map(format));
		}
		section(
			messages.attention,
			"⚠",
			state.attention,
			({ taskId, stage, title, reason }) =>
				pc.yellow(
					taskLine(`⚠ ${taskId}`, stage, title ?? "", width, field(reason)),
				),
		);
		section(
			messages.queued,
			"≡",
			state.queue,
			(task) => queuedLine(state, task, width),
			5,
		);
		const footer = [countdown, time]
			.map((clock) => [...hidden, clock].join(" · "))
			.find((line) => Bun.stringWidth(line) <= width);
		if (lines.length < height)
			lines.push(
				pc.gray(footer ?? shorten([...compact, time].join(" · "), width)),
			);
		return lines;
	}
	const heading = preview ? messages.previewLabel : messages.activeWorker;
	const prefix = `${pc.cyan(`● ${heading}`)} · ${pc.gray(messages.empty)}`;
	const slots = [load];
	for (const limit of limits) {
		const candidate = `${heading} ${slots.join(" · ")} · ${limit} · ${time}`;
		if (Bun.stringWidth(candidate) > width) break;
		slots.push(limit);
	}
	const idle = `${prefix} ${pc.cyan(slots.join(" · "))} · `;
	if (Bun.stringWidth(idle + countdown) <= width)
		return [idle + pc.gray(countdown)];
	if (preview && Bun.stringWidth(idle + time) <= width)
		return [idle + pc.gray(time)];
	const short = `${preview ? heading : "●"} ${slots.join(" · ")} · `;
	return [
		pc.cyan(shorten(short, width)) +
			pc.gray(time.slice(0, Math.max(0, width - Bun.stringWidth(short)))),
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
