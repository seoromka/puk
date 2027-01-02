import type { en } from "./en";

export const ru: typeof en = {
	version: "Показать версию puk",
	upgrade: "Обновить глобальную установку puk через npm",
	check: "Проверить обновления без установки",
	versions: (current, latest) =>
		`Установленная версия: ${current}\nДоступная версия: ${latest}`,
	available: "Доступно обновление.",
	upgradeHint: (latest) =>
		`Доступна версия puk ${latest}. Выполните puk upgrade.`,
	restartHint: (installed, preview) =>
		`Установлен puk ${installed}. Для перезапуска воркера нажмите Ctrl+C и выполните puk worker start${preview ? " --preview" : ""}.`,
	wrongPath:
		"Запущенная копия, PATH и глобальный префикс npm указывают на разные установки. Проверьте type -a puk и npm prefix -g.",
	updated: (version) => `puk обновлён до ${version}.`,
	verifyFailed: (version) =>
		`Не удалось подтвердить установку puk ${version}. Проверьте type -a puk и puk --version.`,
	upToDate: "Обновление не требуется.",
	npmMissing: "Установите Node.js и npm и проверьте доступность npm в PATH.",
	npmFailed: (command, detail) => `Ошибка npm ${command}: ${detail}`,
	invalidLatest: "npm не вернул стабильную версию puk-cli@latest.",
	manualInstall:
		"Эта копия установлена вручную. Выполните type -a puk, уберите ручную копию из PATH, затем выполните npm install -g puk-cli и puk --version.",
	description: "Запуск агентов Orca по статусам задач Backlog.md",
	init: "Подготовить настройки проекта в .puk/",
	status: "Показать состояние воркера и очередь",
	retry: "Разрешить одну повторную попытку по полному номеру задачи",
	worker: "Воркер проекта",
	preview: "Показать очередь без подключения к Orca и запуска агентов",
	plain: "Выводить события построчно без перерисовки терминала",
	start: "Следить за очередью задач Backlog.md",

	checked: (path, count) =>
		`Настройки ${path} проверены. Автоматических этапов на доске: ${count}.`,
	created: (configPath) => `Создан файл ${configPath}. Все этапы ручные.`,
	mapping: (field) => `${field} должен быть словарём YAML.`,
	integer: (field) => `${field} должен быть целым числом больше нуля.`,
	text: (field) => `Укажите непустую строку в ${field}.`,
	stage: "Этап",
	root: "Корень файла",
	stageLocation: (configPath, name) => `${configPath}, этап «${name}»`,
	human: "Укажите true или false в human.",
	prompt: "Укажите ровно одно поле — prompt или prompt_file.",
	effort: "Для effort укажите также model.",
	statuses: "Backlog.md не вернул список статусов проекта.",
	tasks: "Backlog.md не вернул список задач.",
	invalidConfig: "Не удалось прочитать настройки",

	stopped: "Воркер остановлен",
	running: "Воркер запущен",
	busy: "Воркер в этом проекте уже работает.",
	noConfig: (configPath) => `Нет ${configPath}. Выполните puk init.`,
	connected: "Подключено к Orca.",
	started: (limit, interval) =>
		`Воркер запущен. Лимит проекта: ${limit}. Интервал: ${interval} с.`,
	paused: "Выдача приостановлена.",
	resumed: "Настройки исправлены. Выдача возобновлена.",
	previewLabel: "Предпросмотр",
	activeAgents: "Активные агенты",
	attention: "Требуют внимания",
	stageLimit: "Лимит этапа",
	hiddenAgents: "Скрыто агентов",
	continuing: "Продолжают работу",
	activeWorker: "Воркер активен",
	nextPoll: (seconds: number) => `Следующая проверка через ${seconds} с`,
	boardConnected: (count?: number) =>
		count === undefined
			? "Подключено к Backlog.md."
			: `Подключено к Backlog.md. В очереди: ${count}.`,
	empty: "Очередь пуста",
	dispatchStopped: "Выдача остановлена",
	restored: "Восстановлен запуск",
	snapshotError: "Ошибка записи снимка",
	writeError: "ошибка записи",
	queued: "В очереди",
	concurrency: "Занято мест",

	offline: "Запустите Orca и повторите puk worker start.",
	session: "Выполните puk worker start во встроенном терминале Orca.",
	denied: "Нет доступа к Orca. Проверьте права терминала.",
	rejected: "запрос отклонён",
	orcaMissing: (executable) =>
		`Не найден Orca CLI (${executable}). Установите Orca и добавьте её CLI в PATH или используйте --preview.`,
	missingIds: (taskId) =>
		`Orca не вернула идентификаторы запуска ${taskId}. Проверьте запуск в Orca.`,
	unconfirmedIds: "Orca не подтвердила идентификаторы запуска.",
	unconfirmedAgent:
		"Orca не подтвердила активность агента. Ожидается worker_done.",
	noHistory: "Orca не вернула историю сообщений.",
	mismatch: (taskId, path) =>
		`Не совпадают данные запуска ${taskId} (${path}).`,
	corrupt: (path) => `Повреждён файл состояния запуска — ${path}.`,
	emptyFile: (path) => `Пустой файл состояния запуска — ${path}.`,
	invalidRun: (path) => `Не удалось подтвердить запись запуска — ${path}.`,
	unconfirmedRun: (taskId, path, ids) =>
		`Не подтверждён запуск ${taskId} (${path}).${ids} Проверьте запуск в Orca.`,
	notFound:
		"Карточка не найдена. Укажите полный номер задачи, например TASK-1.6.",
	notAutomatic: (taskId) => `${taskId} не на автоматическом этапе.`,
	active: (taskId) => `У ${taskId} уже есть активный запуск.`,
	notWaiting: (taskId) => `${taskId} не ожидает ручного повтора.`,
	retryAllowed: (taskId, stage) =>
		`${taskId}  ${stage}  Разрешена одна попытка через общую очередь.`,
	offBoard: "вне доски",
	unconfirmed: "Не подтверждено",
	inProgress: "Выполняется",
	starting: "Запускается",
	noJSON: "Orca не вернула JSON.",
	reports: (tasks) => `Не удалось проверить отчёты ${tasks}`,
	succeeded: "успешно",
	failed: "ошибка",
	waiting: "Ожидает повтора",
	maxRuns: "Достигнут лимит запусков",
	minutes: " мин",
	seconds: " с",

	backlogMissing:
		"Не найдена команда backlog. Установите Backlog.md командой npm install -g backlog.md и проверьте PATH.",
	backlogError: "Не удалось прочитать доску Backlog.md",
};
