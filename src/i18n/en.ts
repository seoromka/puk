export const en = {
	version: "Show the puk version",
	upgrade: "Update the global npm installation of puk",
	check: "Check for updates without installing",
	versions: (current: string, latest: string) =>
		`Installed: ${current}\nAvailable: ${latest}`,
	available: "Update available.",
	upgradeHint: (latest: string) =>
		`puk ${latest} is available. Run puk upgrade.`,
	restartHint: (installed: string, preview: boolean) =>
		`puk ${installed} is installed. Restart this worker with Ctrl+C, then puk worker start${preview ? " --preview" : ""}.`,
	wrongPath:
		"The running copy, PATH and npm prefix -g must point to the same installation. Check type -a puk and npm prefix -g.",
	updated: (version: string) => `Updated puk to ${version}.`,
	verifyFailed: (version: string) =>
		`Could not verify puk ${version}. Check type -a puk and puk --version.`,
	upToDate: "No update needed.",
	npmMissing: "Install Node.js and npm and make sure npm is on PATH.",
	npmFailed: (command: string, detail: string) =>
		`npm ${command} failed: ${detail}`,
	invalidLatest: "npm did not return a stable version for puk-cli@latest.",
	manualInstall:
		"This copy is not managed by npm. Run type -a puk, move the manual copy out of PATH, then run npm install -g puk-cli and puk --version.",
	description: "Run Orca agents based on Backlog.md task statuses",
	init: "Set up the project in .puk/",
	status: "Show the worker status and queue",
	retry: "Allow one retry using the full task ID",
	worker: "Project worker",
	preview: "Preview the queue without connecting to Orca or starting agents",
	plain: "Print events line by line without refreshing the terminal",
	start: "Watch the Backlog.md task queue",

	checked: (path: string, count: number) =>
		`Checked ${path}. Automatic stages on the board: ${count}.`,
	created: (configPath: string) =>
		`Created ${configPath}. All stages are manual.`,
	mapping: (field: string) => `${field} must be a YAML mapping.`,
	integer: (field: string) => `${field} must be a positive integer.`,
	text: (field: string) => `Enter a non-empty string in ${field}.`,
	stage: "Stage",
	root: "File root",
	stageLocation: (configPath: string, name: string) =>
		`${configPath}, stage “${name}”`,
	human: "Set human to true or false.",
	prompt: "Specify either prompt or prompt_file, but not both.",
	effort: "The effort field requires model.",
	statuses: "Backlog.md did not return the project statuses.",
	tasks: "Backlog.md did not return the task list.",
	invalidConfig: "Could not read the configuration",

	stopped: "Worker: stopped",
	running: "Worker: running",
	busy: "A worker is already running in this project.",
	noConfig: (configPath: string) => `Missing ${configPath}. Run puk init.`,
	connected: "Connected to Orca.",
	started: (limit: number, interval: number) =>
		`Worker started. Project limit: ${limit}. Interval: ${interval} s.`,
	paused: "Dispatch paused.",
	resumed: "Configuration fixed. Dispatch resumed.",
	previewLabel: "Preview",
	activeAgents: "Active agents",
	attention: "Needs attention",
	stageLimit: "Stage limit",
	hiddenAgents: "Hidden agents",
	continuing: "Agents still working",
	activeWorker: "Worker active",
	nextPoll: (seconds: number) => `Next check in ${seconds}s`,
	boardConnected: (count?: number) =>
		count === undefined
			? "Connected to Backlog.md."
			: `Connected to Backlog.md. Queued: ${count}.`,
	empty: "Queue is empty",
	dispatchStopped: "Dispatch stopped",
	restored: "Restored run",
	snapshotError: "Could not save the snapshot",
	writeError: "write error",
	queued: "Queued",
	concurrency: "Concurrency",

	offline: "Start Orca and run puk worker start again.",
	session: "Run puk worker start in Orca’s integrated terminal.",
	denied: "Access to Orca denied. Check terminal permissions.",
	rejected: "request rejected",
	orcaMissing: (executable: string) =>
		`Orca CLI (${executable}) not found. Install Orca and add its CLI to PATH, or use --preview.`,
	missingIds: (taskId: string) =>
		`Orca did not return launch IDs for ${taskId}. Check the launch in Orca.`,
	unconfirmedIds: "Orca did not confirm the launch IDs.",
	unconfirmedAgent:
		"Orca did not confirm that the agent is active. Waiting for worker_done.",
	noHistory: "Orca did not return the message history.",
	mismatch: (taskId: string, path: string) =>
		`Run data does not match for ${taskId} (${path}).`,
	corrupt: (path: string) => `Corrupt run state file — ${path}.`,
	emptyFile: (path: string) => `Empty run state file — ${path}.`,
	invalidRun: (path: string) => `Could not verify the run record — ${path}.`,
	unconfirmedRun: (taskId: string, path: string, ids: string) =>
		`Unconfirmed launch for ${taskId} (${path}).${ids} Check the launch in Orca.`,
	notFound: "Task not found. Enter the full task ID, for example TASK-1.6.",
	notAutomatic: (taskId: string) => `${taskId} is not at an automatic stage.`,
	active: (taskId: string) => `${taskId} already has an active run.`,
	notWaiting: (taskId: string) =>
		`${taskId} is not waiting for a manual retry.`,
	retryAllowed: (taskId: string, stage: string) =>
		`${taskId}  ${stage}  One retry allowed through the shared queue.`,
	offBoard: "off the board",
	unconfirmed: "Unconfirmed",
	inProgress: "Running",
	starting: "Starting",
	noJSON: "Orca did not return JSON.",
	reports: (tasks: string) => `Could not check reports for ${tasks}`,
	succeeded: "succeeded",
	failed: "failed",
	waiting: "Waiting for retry",
	maxRuns: "Max runs reached",
	minutes: "m",
	seconds: "s",

	backlogMissing:
		"Could not find backlog. Install Backlog.md with npm install -g backlog.md and check PATH.",
	backlogError: "Could not read the Backlog.md board",
};
