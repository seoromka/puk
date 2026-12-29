import type { Command } from "commander";

const headings: Record<string, string> = {
	"Usage:": "Использование:",
	"Options:": "Параметры:",
	"Commands:": "Команды:",
};

// Commander sends its parser diagnostics as formatted English strings.
function parserError(message: string) {
	return message
		.replace(/^error: unknown command /, "Ошибка: неизвестная команда ")
		.replace(/^error: unknown option /, "Ошибка: неизвестный параметр ")
		.replace(
			/^error: missing required argument /,
			"Ошибка: не указан обязательный аргумент ",
		)
		.replace(
			/^error: too many arguments for '([^']+)'\. Expected (\d+) arguments? but got (\d+): /,
			"Ошибка: слишком много аргументов для '$1'. Ожидалось $2, получено $3: ",
		)
		.replace(/\n\(Did you mean (?:one of )?/, "\n(Возможно, вы имели в виду ");
}

export function localizeCommander(program: Command) {
	program
		.helpOption("-h, --help", "Показать справку")
		.helpCommand("help [команда]", "Показать справку по команде")
		.configureHelp({
			styleTitle: (title) => headings[title] ?? title,
			styleOptionText: (text) => (text === "[options]" ? "[параметры]" : text),
			styleSubcommandText: (text) =>
				text === "[command]" ? "[команда]" : text,
		})
		.configureOutput({
			outputError: (message, write) => write(parserError(message)),
		});
}
