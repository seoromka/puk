import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

export const configDir = ".puk";
export const configPath = join(configDir, "puk.yml");
export const defaults = { backlog_pull_interval: 5, concurrency: 1 };

export type Stage =
	| { human: true }
	| {
			human: false;
			agent: string;
			model?: string;
			effort?: string;
			concurrency?: number;
			max_runs?: number;
			prompt: string;
	  };

function mapping(
	value: unknown,
	field: string,
): asserts value is Record<string, unknown> {
	if (!value || typeof value !== "object" || Array.isArray(value)) {
		throw new Error(`${field} должен быть словарём YAML.`);
	}
}

function positiveInteger(value: unknown, field: string): number {
	if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
		throw new Error(`${field} должен быть целым числом больше нуля.`);
	}
	return value;
}

function text(value: unknown, field: string): string {
	if (typeof value !== "string" || !value.trim()) {
		throw new Error(`Укажите непустую строку в ${field}.`);
	}
	return value;
}

function readStage(stage: unknown): Stage {
	mapping(stage, "Этап");
	if (stage.human === true) return { human: true };
	if (stage.human !== undefined && stage.human !== false) {
		throw new Error("Укажите true или false в human.");
	}
	const agent = text(stage.agent, "agent");
	if ((stage.prompt === undefined) === (stage.prompt_file === undefined)) {
		throw new Error("Укажите ровно одно поле — prompt или prompt_file.");
	}
	let prompt: string;
	if (stage.prompt_file !== undefined) {
		const file = join(configDir, text(stage.prompt_file, "prompt_file"));
		prompt = text(readFileSync(file, "utf8"), file);
	} else {
		prompt = text(stage.prompt, "prompt");
	}
	return { human: false, agent, prompt, ...stageOptions(stage) };
}

function stageOptions(stage: Record<string, unknown>) {
	if (stage.effort !== undefined && stage.model === undefined)
		throw new Error("Для effort укажите также model.");
	const optional = <T>(
		field: string,
		validate: (value: unknown, name: string) => T,
	) => (stage[field] === undefined ? undefined : validate(stage[field], field));
	return {
		model: optional("model", text),
		effort: optional("effort", text),
		concurrency: optional("concurrency", positiveInteger),
		max_runs: optional("max_runs", positiveInteger),
	};
}

function parseConfig<T>(parseStage: (stage: unknown) => T) {
	let location = configPath;
	try {
		const config: unknown = parse(readFileSync(configPath, "utf8"));
		mapping(config, "Корень файла");
		const {
			backlog_pull_interval = defaults.backlog_pull_interval,
			concurrency = defaults.concurrency,
			stages,
		} = config;
		mapping(stages, "stages");
		const result = {
			backlog_pull_interval: positiveInteger(
				backlog_pull_interval,
				"backlog_pull_interval",
			),
			concurrency: positiveInteger(concurrency, "concurrency"),
			stages: new Map<string, T>(),
		};
		for (const [name, stage] of Object.entries(stages)) {
			location = `${configPath}, этап «${name}»`;
			result.stages.set(name, parseStage(stage));
		}
		return result;
	} catch (error) {
		throw new Error(
			`${location} — ${error instanceof Error ? error.message : error}`,
			{ cause: error },
		);
	}
}

export function readConfig() {
	return parseConfig(readStage);
}

// Queue preview does not dispatch work. Only an explicit opt-in can omit the executor.
export function readQueueConfig() {
	return parseConfig((stage) => {
		mapping(stage, "Этап");
		if (
			stage.human === false &&
			stage.agent === undefined &&
			stage.prompt === undefined &&
			stage.prompt_file === undefined
		)
			return { human: false, ...stageOptions(stage) };
		return readStage(stage);
	});
}
