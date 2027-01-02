import pc from "picocolors";
import { messages } from "../i18n";

type WorkerLine = {
	occupied: number;
	limit: number;
	idle: boolean;
	nextPoll: number;
};

export function workerOutput(preview: boolean, plain: boolean) {
	const interactive = !plain && Boolean(process.stdout.isTTY);
	let state: WorkerLine | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let visible = false;

	function clear() {
		if (visible) process.stdout.write("\r\x1b[2K");
		visible = false;
	}

	function draw() {
		if (!state) return;
		clearTimeout(timer);
		const remaining = Math.max(0, state.nextPoll - performance.now());
		const seconds = Math.ceil(remaining / 1000);
		const load = `${state.occupied}/${state.limit}`;
		const heading = preview ? messages.previewLabel : messages.activeWorker;
		const detail = state.idle ? messages.empty : messages.concurrency;
		const countdown = messages.nextPoll(seconds);
		const width = (process.stdout.columns || 80) - 1;
		const full = `● ${heading} · ${detail} ${load} · ${countdown}`;
		const short = `${preview ? heading : "●"} ${load} · `;
		const time = `${seconds}${messages.seconds}`;
		const line =
			Bun.stringWidth(full) <= width
				? `${pc.cyan(`● ${heading}`)} · ${pc.gray(detail)} ${pc.cyan(load)} · ${pc.gray(countdown)}`
				: pc.cyan(short.slice(0, width)) +
					pc.gray(time.slice(0, Math.max(0, width - short.length)));
		clear();
		process.stdout.write(line);
		visible = true;
		// Align the display with the scheduled poll, even after slow CLI calls.
		if (remaining > 0)
			timer = setTimeout(draw, Math.ceil(remaining - (seconds - 1) * 1000));
	}

	function event(message: string, diagnostic = false) {
		clear();
		const stamp = pc.gray(new Date().toTimeString().slice(0, 8));
		if (diagnostic) console.error(stamp, message);
		else console.log(stamp, message);
		draw();
	}

	return {
		interactive,
		log: (message: string) => event(message),
		error: (message: string) => event(message, true),
		update(line: WorkerLine) {
			if (!interactive) return;
			state = line;
			draw();
		},
		close() {
			state = undefined;
			clearTimeout(timer);
			clear();
		},
	};
}
