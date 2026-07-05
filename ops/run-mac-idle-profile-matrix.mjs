import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PROFILE_CASES = [
	{
		id: "default-60fps",
		label: "Default macOS idle profile",
		idleExperiment: "default",
		env: {},
	},
	{
		id: "low-power-30fps",
		label: "macOS low power 30fps idle profile",
		idleExperiment: "low-power-30fps",
		env: {
			Z_PET_PERFORMANCE_POWER_MODE_OVERRIDE: "low-power",
		},
	},
	{
		id: "low-power-24fps",
		label: "macOS low power 24fps idle experiment",
		idleExperiment: "continuous-24fps",
		env: {
			Z_PET_PERFORMANCE_POWER_MODE_OVERRIDE: "low-power",
			VITE_ZPET_IDLE_EXPERIMENT: "continuous-24fps",
		},
	},
];

const WEBKIT_PROCESS_PATTERN =
	/System\/Library\/Frameworks\/WebKit\.framework\/Versions\/A\/XPCServices\/com\.apple\.WebKit\.(WebContent|GPU|Networking)\.xpc/;

const DEV_HELPER_PROCESS_PATTERNS = [
	/node_modules\/\.bin\/vite(?:\s|$)/,
	/node_modules\/@esbuild\/[^/]+\/bin\/esbuild(?:\s|$)/,
	/npm(?:\s|$).*run(?:\s|$).*tauri(?:\s|$).*dev(?:\s|$)/,
	/cargo(?:\s|$).*run(?:\s|$)/,
];

function wait(milliseconds) {
	return new Promise((resolve) => {
		setTimeout(resolve, milliseconds);
	});
}

function shellQuote(value) {
	if (/^[A-Za-z0-9_./:=+-]+$/.test(value)) {
		return value;
	}

	return `'${value.replaceAll("'", "'\\''")}'`;
}

function markdownTable(headers, rows) {
	const header = `| ${headers.join(" | ")} |`;
	const divider = `| ${headers.map(() => "---").join(" | ")} |`;
	const body = rows.map((row) => `| ${row.join(" | ")} |`);
	return [header, divider, ...body].join("\n");
}

function formatNumber(value) {
	const number = Number(value);
	if (!Number.isFinite(number)) {
		return "n/a";
	}

	return number.toFixed(2).replace(/\.?0+$/, "");
}

function parseNumber(value) {
	const number = Number(value);
	return Number.isFinite(number) ? number : 0;
}

function summarize(values) {
	const finiteValues = values
		.filter((value) => value !== null && value !== undefined && value !== "")
		.map(Number)
		.filter(Number.isFinite)
		.sort((left, right) => left - right);

	if (finiteValues.length === 0) {
		return {
			count: 0,
			average: 0,
			median: 0,
			max: 0,
		};
	}

	const medianIndex = Math.floor((finiteValues.length - 1) / 2);

	return {
		count: finiteValues.length,
		average:
			finiteValues.reduce((sum, value) => sum + value, 0) /
			finiteValues.length,
		median: finiteValues[medianIndex],
		max: finiteValues[finiteValues.length - 1],
	};
}

export function parseArgs(argv) {
	const options = {
		durationSeconds: 24,
		sampleIntervalSeconds: 2,
		startupSettleSeconds: 8,
		waitTimeoutSeconds: 90,
		outputDir: null,
		caseIds: [],
		dryRun: false,
		runPowermetrics: false,
	};

	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index];
		if (arg === "--duration-seconds") {
			options.durationSeconds = Number(argv[index + 1]);
			index += 1;
		} else if (arg === "--sample-interval-seconds") {
			options.sampleIntervalSeconds = Number(argv[index + 1]);
			index += 1;
		} else if (arg === "--startup-settle-seconds") {
			options.startupSettleSeconds = Number(argv[index + 1]);
			index += 1;
		} else if (arg === "--wait-timeout-seconds") {
			options.waitTimeoutSeconds = Number(argv[index + 1]);
			index += 1;
		} else if (arg === "--output-dir") {
			options.outputDir = argv[index + 1];
			index += 1;
		} else if (arg === "--case-id") {
			options.caseIds.push(argv[index + 1]);
			index += 1;
		} else if (arg === "--dry-run") {
			options.dryRun = true;
		} else if (arg === "--run-powermetrics") {
			options.runPowermetrics = true;
		} else if (arg === "--help" || arg === "-h") {
			printHelp();
			process.exit(0);
		} else {
			throw new Error(`Unknown argument: ${arg}`);
		}
	}

	if (!Number.isFinite(options.durationSeconds) || options.durationSeconds <= 0) {
		throw new Error(`Invalid --duration-seconds: ${options.durationSeconds}`);
	}

	if (
		!Number.isFinite(options.sampleIntervalSeconds) ||
		options.sampleIntervalSeconds <= 0
	) {
		throw new Error(
			`Invalid --sample-interval-seconds: ${options.sampleIntervalSeconds}`,
		);
	}

	if (
		!Number.isFinite(options.startupSettleSeconds) ||
		options.startupSettleSeconds < 0
	) {
		throw new Error(
			`Invalid --startup-settle-seconds: ${options.startupSettleSeconds}`,
		);
	}

	if (
		!Number.isFinite(options.waitTimeoutSeconds) ||
		options.waitTimeoutSeconds <= 0
	) {
		throw new Error(
			`Invalid --wait-timeout-seconds: ${options.waitTimeoutSeconds}`,
		);
	}

	return options;
}

function printHelp() {
	console.log(`Usage:
  npm run ops:run-mac-idle-profile-matrix

Options:
  --duration-seconds 24
  --sample-interval-seconds 2
  --startup-settle-seconds 8
  --wait-timeout-seconds 90
  --case-id default-60fps
  --case-id low-power-30fps
  --case-id low-power-24fps
  --output-dir local/performance/visible-pet/mac-idle-profile-matrix/<run>
  --dry-run
  --run-powermetrics       macOS only; samples tasks GPU/energy/wakeups with sudo
`);
}

export function buildProfileCases(options) {
	if (options.caseIds.length === 0) {
		return PROFILE_CASES.map((profileCase) => ({ ...profileCase }));
	}

	const knownCaseIds = new Set(PROFILE_CASES.map((profileCase) => profileCase.id));
	for (const caseId of options.caseIds) {
		if (!knownCaseIds.has(caseId)) {
			throw new Error(`Unknown --case-id: ${caseId}`);
		}
	}

	return PROFILE_CASES
		.filter((profileCase) => options.caseIds.includes(profileCase.id))
		.map((profileCase) => ({ ...profileCase }));
}

export function defaultOutputDir(repoRoot) {
	const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
	return path.join(
		repoRoot,
		"local",
		"performance",
		"visible-pet",
		"mac-idle-profile-matrix",
		timestamp,
	);
}

export function buildLaunchCommand(profileCase) {
	const envAssignments = Object.entries(profileCase.env)
		.map(([key, value]) => `${key}=${shellQuote(value)}`)
		.join(" ");
	const prefix = envAssignments ? `${envAssignments} ` : "";

	return `${prefix}npm run tauri dev`;
}

function spawnCommand(command, args, options = {}) {
	const child = spawn(command, args, {
		cwd: options.cwd,
		env: options.env,
		stdio: options.stdio ?? ["ignore", "pipe", "pipe"],
		detached: options.detached ?? false,
	});

	return child;
}

function execCapture(command, args, options = {}) {
	return new Promise((resolve, reject) => {
		const child = spawnCommand(command, args, options);
		let stdout = "";
		let stderr = "";
		let timeoutId = null;
		let settled = false;

		const settle = (callback) => {
			if (settled) {
				return;
			}

			settled = true;
			if (timeoutId !== null) {
				clearTimeout(timeoutId);
			}
			callback();
		};

		if (options.timeout) {
			timeoutId = setTimeout(() => {
				child.kill("SIGTERM");
				const error = new Error(
					`${command} ${args.join(" ")} timed out after ${options.timeout}ms`,
				);
				error.stdout = stdout;
				error.stderr = stderr;
				settle(() => reject(error));
			}, options.timeout);
		}

		child.stdout?.on("data", (chunk) => {
			stdout += chunk.toString();
			if (options.maxBuffer && stdout.length > options.maxBuffer) {
				child.kill("SIGTERM");
				settle(() => reject(new Error(`${command} stdout exceeded maxBuffer`)));
			}
		});
		child.stderr?.on("data", (chunk) => {
			stderr += chunk.toString();
			if (options.maxBuffer && stderr.length > options.maxBuffer) {
				child.kill("SIGTERM");
				settle(() => reject(new Error(`${command} stderr exceeded maxBuffer`)));
			}
		});
		child.on("error", (error) => {
			settle(() => reject(error));
		});
		child.on("close", (code) => {
			settle(() => {
				if (code === 0) {
					resolve({ stdout, stderr });
					return;
				}

				const error = new Error(
					`${command} ${args.join(" ")} exited with code ${code}`,
				);
				error.stdout = stdout;
				error.stderr = stderr;
				reject(error);
			});
		});
	});
}

function runInteractiveCommand(command, args, options = {}) {
	return new Promise((resolve, reject) => {
		const child = spawnCommand(command, args, {
			...options,
			stdio: "inherit",
		});

		child.on("error", reject);
		child.on("close", (code) => {
			if (code === 0) {
				resolve();
				return;
			}

			reject(new Error(`${command} ${args.join(" ")} exited with code ${code}`));
		});
	});
}

async function getRepoRoot() {
	try {
		const result = await execCapture("git", ["rev-parse", "--show-toplevel"], {
			cwd: process.cwd(),
		});
		return result.stdout.trim();
	} catch {
		return process.cwd();
	}
}

async function getGitCommit(repoRoot) {
	try {
		const result = await execCapture("git", ["rev-parse", "--short", "HEAD"], {
			cwd: repoRoot,
		});
		return result.stdout.trim();
	} catch {
		return "unknown";
	}
}

export function parsePsSnapshot(output) {
	const rows = [];
	const lines = output.trim().split(/\r?\n/);

	for (const line of lines.slice(1)) {
		const match = line.match(
			/^\s*(\d+)\s+(\d+)\s+([0-9.]+)\s+([0-9.]+)\s+(\d+)\s+(.+)$/,
		);
		if (!match) {
			continue;
		}

		const [, pid, ppid, cpu, memory, rss, command] = match;
		rows.push({
			pid: Number(pid),
			ppid: Number(ppid),
			cpu: Number(cpu),
			memoryPercent: Number(memory),
			rssKb: Number(rss),
			command,
		});
	}

	return rows;
}

function isZPetProcess(processInfo) {
	return /target\/debug\/z-pet(?:\s|$)/.test(processInfo.command);
}

function getWebKitKind(processInfo) {
	const match = processInfo.command.match(WEBKIT_PROCESS_PATTERN);
	return match?.[1] ?? null;
}

export function selectProfileProcesses(
	beforeRows,
	afterRows,
	startedAfter = new Date(0),
) {
	const beforePids = new Set(beforeRows.map((row) => row.pid));
	const candidates = afterRows.filter((row) => !beforePids.has(row.pid));
	const zPet =
		candidates.find(isZPetProcess)
		?? afterRows.find((row) => isZPetProcess(row) && processStartedAfter(row, startedAfter))
		?? null;
	const webKit = {};

	for (const processInfo of candidates) {
		const kind = getWebKitKind(processInfo);
		if (!kind || webKit[kind]) {
			continue;
		}
		webKit[kind] = processInfo;
	}

	for (const processInfo of afterRows) {
		const kind = getWebKitKind(processInfo);
		if (!kind || webKit[kind]) {
			continue;
		}

		const startedAt = processInfo.startedAt instanceof Date
			? processInfo.startedAt
			: null;
		if (!startedAt || startedAt >= startedAfter) {
			webKit[kind] = processInfo;
		}
	}

	return {
		zPet,
		webContent: webKit.WebContent ?? null,
		webKitGpu: webKit.GPU ?? null,
		webKitNetworking: webKit.Networking ?? null,
	};
}

function parseStartedAt(value) {
	const timestamp = Date.parse(value.trim());
	return Number.isFinite(timestamp) ? new Date(timestamp) : null;
}

export function parseProcessDiscovery(output) {
	const rows = [];
	const lines = output.trim().split(/\r?\n/);

	for (const line of lines.slice(1)) {
		const match = line.match(
			/^\s*(\d+)\s+(\d+)\s+([0-9.]+)\s+([0-9.]+)\s+(\d+)\s+(.{24})\s+(.+)$/,
		);
		if (!match) {
			continue;
		}

		const [, pid, ppid, cpu, memory, rss, lstart, command] = match;
		rows.push({
			pid: Number(pid),
			ppid: Number(ppid),
			cpu: Number(cpu),
			memoryPercent: Number(memory),
			rssKb: Number(rss),
			startedAt: parseStartedAt(lstart),
			command,
		});
	}

	return rows;
}

async function collectProcessDiscovery(repoRoot) {
	const result = await execCapture(
		"ps",
		[
			"-axo",
			"pid,ppid,pcpu,pmem,rss,lstart,command",
		],
		{ cwd: repoRoot },
	);

	return parseProcessDiscovery(result.stdout);
}

function isDevHelperProcess(processInfo) {
	return DEV_HELPER_PROCESS_PATTERNS.some((pattern) =>
		pattern.test(processInfo.command),
	);
}

function processStartedAfter(processInfo, startedAfter) {
	if (!(processInfo.startedAt instanceof Date)) {
		return false;
	}

	return processInfo.startedAt >= startedAfter;
}

async function terminatePids(pids) {
	const uniquePids = [...new Set(pids.filter(Number.isFinite))];
	if (uniquePids.length === 0) {
		return;
	}

	for (const signal of ["SIGTERM", "SIGKILL"]) {
		for (const pid of uniquePids) {
			try {
				process.kill(pid, signal);
			} catch {
				// Process already exited.
			}
		}

		await wait(signal === "SIGTERM" ? 1500 : 250);
	}
}

async function terminateLaunchedProcesses({ repoRoot, beforeRows, startedAfter, selected }) {
	const beforePids = new Set(beforeRows.map((row) => row.pid));
	const rows = await collectProcessDiscovery(repoRoot);
	const selectedPids = processIdsForSelection(selected);
	const helperPids = rows
		.filter((row) => {
			if (beforePids.has(row.pid)) {
				return false;
			}

			if (!processStartedAfter(row, startedAfter)) {
				return false;
			}

			return isZPetProcess(row) || getWebKitKind(row) || isDevHelperProcess(row);
		})
		.map((row) => row.pid);

	await terminatePids([...selectedPids, ...helperPids]);
}

async function terminateExistingRepoDevProcesses(repoRoot) {
	const rows = await collectProcessDiscovery(repoRoot);
	const repoRootPrefix = `${repoRoot}/`;
	const pids = rows
		.filter((row) => {
			if (!row.command.includes(repoRootPrefix)) {
				return false;
			}

			return isZPetProcess(row) || isDevHelperProcess(row);
		})
		.map((row) => row.pid);

	await terminatePids(pids);
}

async function waitForProfileProcesses({
	repoRoot,
	beforeRows,
	startedAfter,
	waitTimeoutSeconds,
}) {
	const deadline = Date.now() + waitTimeoutSeconds * 1000;

	while (Date.now() < deadline) {
		const rows = await collectProcessDiscovery(repoRoot);
		const selected = selectProfileProcesses(beforeRows, rows, startedAfter);

		if (selected.zPet && selected.webContent && selected.webKitGpu) {
			return selected;
		}

		await wait(1000);
	}

	throw new Error("Timed out waiting for z-pet and WebKit processes");
}

export function parseTopSamples(output) {
	const samples = [];
	const lines = output.split(/\r?\n/);

	for (const line of lines) {
		const match = line.match(
			/^\s*(\d+)\s+(.+?)\s+([0-9.]+)\s+([0-9A-Z.+-]+)\s+([0-9A-Z.+-]+)\s+(\d+)(?:\/\d+)?\s+(\S+)/,
		);
		if (!match || match[2].startsWith("COMMAND")) {
			continue;
		}

		const [, pid, command, cpu, memory, resident, threads, state] = match;
		samples.push({
			pid: Number(pid),
			command: command.trim(),
			cpu: Number(cpu),
			memory,
			resident,
			threads: Number(threads),
			state,
		});
	}

	return samples;
}

export function summarizeTopSamples(samples, processIds, options = {}) {
	const warmupSamples = options.dropWarmupSamples ?? 1;
	const sampleCount = processIds.length > 0
		? Math.floor(samples.length / processIds.length)
		: 0;
	const rows = samples.slice(warmupSamples * processIds.length);
	const byPid = new Map(processIds.map((pid) => [pid, []]));

	for (const sample of rows) {
		if (!byPid.has(sample.pid)) {
			continue;
		}

		byPid.get(sample.pid).push(sample);
	}

	const processSummaries = new Map();
	for (const [pid, pidSamples] of byPid.entries()) {
		const cpu = summarize(pidSamples.map((sample) => sample.cpu));
		processSummaries.set(pid, {
			pid,
			cpu,
			samples: pidSamples.length,
		});
	}

	const totals = [];
	for (let index = warmupSamples; index < sampleCount; index += 1) {
		const row = samples.slice(
			index * processIds.length,
			index * processIds.length + processIds.length,
		);
		totals.push(
			row.reduce((sum, sample) => {
				return processIds.includes(sample.pid) ? sum + sample.cpu : sum;
			}, 0),
		);
	}

	return {
		processSummaries,
		totalCpu: summarize(totals),
		sampleCount,
		usedSampleCount: Math.max(0, sampleCount - warmupSamples),
	};
}

function normalizeProcessName(value) {
	return String(value ?? "").trim().replaceAll(/\s+/g, " ");
}

function extractNumberAfterLabel(line, labels) {
	for (const label of labels) {
		const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		const match = line.match(new RegExp(`${escaped}\\s*[:=]?\\s*([-+]?[0-9]*\\.?[0-9]+)`, "i"));
		if (match) {
			return Number(match[1]);
		}
	}

	return null;
}

function extractFirstNumberBeforeUnit(line, units) {
	for (const unit of units) {
		const escaped = unit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		const match = line.match(new RegExp(`([-+]?[0-9]*\\.?[0-9]+)\\s*${escaped}`, "i"));
		if (match) {
			return Number(match[1]);
		}
	}

	return null;
}

function numericTokensAfterPid(line, pid) {
	const tokens = normalizeProcessName(line).split(" ");
	const pidIndex = tokens.findIndex((token) => token === String(pid));
	if (pidIndex === -1) {
		return [];
	}

	return tokens
		.slice(pidIndex + 1)
		.map((token) => token.replace(/[,%;]$/g, ""))
		.map(Number)
		.filter(Number.isFinite);
}

export function parsePowermetricsProcessRows(output, selected) {
	const processNames = [
		["z-pet", selected.zPet?.pid],
		["WebContent", selected.webContent?.pid],
		["WebKit GPU", selected.webKitGpu?.pid],
		["WebKit Networking", selected.webKitNetworking?.pid],
	].filter(([, pid]) => Number.isFinite(pid));
	const rows = [];

	for (const line of output.split(/\r?\n/)) {
		for (const [label, pid] of processNames) {
			if (!line.includes(String(pid))) {
				continue;
			}

			const cpuMsPerSecond = extractNumberAfterLabel(line, [
				"CPU ms/s",
				"CPU_ms/s",
				"CPU",
			]);
			const gpuMsPerSecond = extractNumberAfterLabel(line, [
				"GPU ms/s",
				"GPU_ms/s",
				"GPU",
			]);
			const wakeups = extractNumberAfterLabel(line, [
				"Wakeups",
				"wakeups",
				"Intr wakeups",
			]);
			const packageIdleWakeups = extractNumberAfterLabel(line, [
				"Wakeups(Pkg idle)",
				"Pkg idle",
				"Package idle",
			]);
			const energyImpact = extractNumberAfterLabel(line, [
				"Energy Impact",
				"energy",
			]);
			const fallbackNumbers = numericTokensAfterPid(line, pid);
			const tableColumns = fallbackNumbers.length >= 9
				? {
					cpuMsPerSecond: fallbackNumbers[0],
					deadlinesUnder2Ms: fallbackNumbers[3],
					deadlines2To5Ms: fallbackNumbers[4],
					wakeups: fallbackNumbers[5],
					packageIdleWakeups: fallbackNumbers[6],
					gpuMsPerSecond: fallbackNumbers[7],
					energyImpact: fallbackNumbers[8],
				}
				: null;

			rows.push({
				label,
				pid,
				line: line.trim(),
				cpuMsPerSecond:
					tableColumns?.cpuMsPerSecond ?? cpuMsPerSecond ?? fallbackNumbers[0] ?? null,
				deadlinesUnder2Ms: tableColumns?.deadlinesUnder2Ms ?? null,
				deadlines2To5Ms: tableColumns?.deadlines2To5Ms ?? null,
				gpuMsPerSecond:
					tableColumns?.gpuMsPerSecond ?? gpuMsPerSecond ?? null,
				wakeups: tableColumns?.wakeups ?? wakeups,
				packageIdleWakeups:
					tableColumns?.packageIdleWakeups ?? packageIdleWakeups,
				energyImpact: tableColumns?.energyImpact ?? energyImpact,
			});
			break;
		}
	}

	return rows;
}

export function summarizePowermetricsRows(rows, selected) {
	const processIds = processIdsForSelection(selected);
	const byPid = new Map(processIds.map((pid) => [pid, []]));

	for (const row of rows) {
		if (byPid.has(row.pid)) {
			byPid.get(row.pid).push(row);
		}
	}

	const processSummaries = new Map();
	for (const [pid, pidRows] of byPid.entries()) {
		processSummaries.set(pid, {
			pid,
			samples: pidRows.length,
			cpuMsPerSecond: summarize(pidRows.map((row) => row.cpuMsPerSecond)),
			deadlinesUnder2Ms: summarize(
				pidRows.map((row) => row.deadlinesUnder2Ms),
			),
			deadlines2To5Ms: summarize(
				pidRows.map((row) => row.deadlines2To5Ms),
			),
			gpuMsPerSecond: summarize(pidRows.map((row) => row.gpuMsPerSecond)),
			wakeups: summarize(pidRows.map((row) => row.wakeups)),
			packageIdleWakeups: summarize(
				pidRows.map((row) => row.packageIdleWakeups),
			),
			energyImpact: summarize(pidRows.map((row) => row.energyImpact)),
		});
	}

	return { processSummaries };
}

export function parseGpuPowerSamples(output) {
	const samples = [];

	for (const line of output.split(/\r?\n/)) {
		const activeMatch = line.match(/GPU (?:HW )?active residency:\s*([0-9.]+)%/i);
		const powerMatch = line.match(/GPU Power:\s*([0-9.]+)\s*mW/i);
		const activeResidency = activeMatch ? Number(activeMatch[1]) : null;
		const powerMw = powerMatch ? Number(powerMatch[1]) : null;

		if (activeResidency === null && powerMw === null) {
			continue;
		}

		samples.push({
			line: line.trim(),
			activeResidency,
			powerMw,
		});
	}

	return samples;
}

export function summarizeGpuPowerSamples(samples) {
	return {
		activeResidency: summarize(samples.map((sample) => sample.activeResidency)),
		powerMw: summarize(samples.map((sample) => sample.powerMw)),
		samples: samples.length,
	};
}

function processIdsForSelection(selected) {
	return [
		selected.zPet?.pid,
		selected.webContent?.pid,
		selected.webKitGpu?.pid,
		selected.webKitNetworking?.pid,
	].filter(Number.isFinite);
}

function processLabelForPid(selected, pid) {
	if (selected.zPet?.pid === pid) {
		return "z-pet";
	}
	if (selected.webContent?.pid === pid) {
		return "WebContent";
	}
	if (selected.webKitGpu?.pid === pid) {
		return "WebKit GPU";
	}
	if (selected.webKitNetworking?.pid === pid) {
		return "WebKit Networking";
	}
	return String(pid);
}

async function collectTopSamples({ processIds, options, repoRoot }) {
	const sampleCount = Math.max(
		2,
		Math.ceil(options.durationSeconds / options.sampleIntervalSeconds),
	);
	const args = [
		"-l",
		String(sampleCount),
		"-s",
		String(options.sampleIntervalSeconds),
	];

	for (const pid of processIds) {
		args.push("-pid", String(pid));
	}

	args.push("-stats", "pid,command,cpu,mem,rsize,threads,state");

	const result = await execCapture("top", args, {
		cwd: repoRoot,
		timeout:
			(options.durationSeconds + options.sampleIntervalSeconds + 30) * 1000,
		maxBuffer: 20 * 1024 * 1024,
	});

	return {
		command: `top ${args.map(shellQuote).join(" ")}`,
		stdout: result.stdout,
		stderr: result.stderr,
	};
}

function buildPowermetricsCommands(options) {
	const intervalMs = Math.round(options.sampleIntervalSeconds * 1000);
	const sampleCount = Math.max(
		1,
		Math.ceil(options.durationSeconds / options.sampleIntervalSeconds),
	);

	return {
		tasks: {
			args: [
				"powermetrics",
				"--samplers",
				"tasks",
				"--show-process-gpu",
				"--show-process-energy",
				"--show-process-samp-norm",
				"-i",
				String(intervalMs),
				"-n",
				String(sampleCount),
			],
		},
		gpuPower: {
			args: [
				"powermetrics",
				"--samplers",
				"gpu_power",
				"-i",
				String(intervalMs),
				"-n",
				String(sampleCount),
			],
		},
	};
}

function commandFromArgs(args) {
	return args.map(shellQuote).join(" ");
}

async function collectPowermetricsSamples({ options, repoRoot, selected }) {
	const commands = buildPowermetricsCommands(options);
	const taskCommand = commandFromArgs(["sudo", ...commands.tasks.args]);
	const gpuPowerCommand = commandFromArgs(["sudo", ...commands.gpuPower.args]);

	if (!options.runPowermetrics) {
		return {
			enabled: false,
			taskCommand,
			gpuPowerCommand,
			taskStdout: "",
			taskStderr: "",
			gpuPowerStdout: "",
			gpuPowerStderr: "",
			processRows: [],
			processSummary: { processSummaries: new Map() },
			gpuPowerSamples: [],
			gpuPowerSummary: summarizeGpuPowerSamples([]),
		};
	}

	const timeout =
		(options.durationSeconds + options.sampleIntervalSeconds + 60) * 1000;
	const taskResult = await execCapture("sudo", commands.tasks.args, {
		cwd: repoRoot,
		timeout,
		maxBuffer: 100 * 1024 * 1024,
	});
	const gpuPowerResult = await execCapture("sudo", commands.gpuPower.args, {
		cwd: repoRoot,
		timeout,
		maxBuffer: 100 * 1024 * 1024,
	});
	const processRows = parsePowermetricsProcessRows(taskResult.stdout, selected);
	const gpuPowerSamples = parseGpuPowerSamples(gpuPowerResult.stdout);

	return {
		enabled: true,
		taskCommand,
		gpuPowerCommand,
		taskStdout: taskResult.stdout,
		taskStderr: taskResult.stderr,
		gpuPowerStdout: gpuPowerResult.stdout,
		gpuPowerStderr: gpuPowerResult.stderr,
		processRows,
		processSummary: summarizePowermetricsRows(processRows, selected),
		gpuPowerSamples,
		gpuPowerSummary: summarizeGpuPowerSamples(gpuPowerSamples),
	};
}

async function ensureSudoCredentialsForPowermetrics() {
	console.log("Preparing sudo credentials for powermetrics...");
	await runInteractiveCommand("sudo", ["-v"]);
}

async function terminateProcess(child) {
	if (!child || child.killed || child.exitCode !== null) {
		return;
	}

	if (child.pid && child.spawnargs && child.spawnargs.length > 0) {
		try {
			process.kill(-child.pid, "SIGINT");
		} catch {
			child.kill("SIGINT");
		}
	} else {
		child.kill("SIGINT");
	}

	await Promise.race([
		new Promise((resolve) => {
			child.once("close", resolve);
		}),
		wait(3000).then(() => {
			if (!child.killed && child.exitCode === null) {
				if (child.pid) {
					try {
						process.kill(-child.pid, "SIGTERM");
						return;
					} catch {
						// Fall through to killing the npm wrapper.
					}
				}

				try {
					child.kill("SIGTERM");
				} catch {
					// Process already exited.
				}
			}
		}),
	]);
}

async function runProfileCase({ profileCase, options, repoRoot, outputDir }) {
	await terminateExistingRepoDevProcesses(repoRoot);
	const beforeRows = await collectProcessDiscovery(repoRoot);
	const startedAfter = new Date();
	let selected = null;
	const child = spawnCommand("npm", ["run", "tauri", "dev"], {
		cwd: repoRoot,
		env: {
			...process.env,
			...profileCase.env,
		},
		stdio: ["ignore", "pipe", "pipe"],
		detached: true,
	});
	let stdout = "";
	let stderr = "";
	child.stdout?.on("data", (chunk) => {
		stdout += chunk.toString();
	});
	child.stderr?.on("data", (chunk) => {
		stderr += chunk.toString();
	});

	try {
		selected = await waitForProfileProcesses({
			repoRoot,
			beforeRows,
			startedAfter,
			waitTimeoutSeconds: options.waitTimeoutSeconds,
		});
		await wait(options.startupSettleSeconds * 1000);
		const processIds = processIdsForSelection(selected);
		const [topResult, powermetrics] = await Promise.all([
			collectTopSamples({ processIds, options, repoRoot }),
			collectPowermetricsSamples({ options, repoRoot, selected }),
		]);
		const samples = parseTopSamples(topResult.stdout);
		const summary = summarizeTopSamples(samples, processIds);
		const result = {
			profileCase,
			selected,
			processIds,
			samples,
			summary,
			topCommand: topResult.command,
			topStdout: topResult.stdout,
			topStderr: topResult.stderr,
			powermetrics,
			launchCommand: buildLaunchCommand(profileCase),
			launchStdout: stdout,
			launchStderr: stderr,
		};
		const report = renderCaseReport(result);
		const caseReportPath = path.join(outputDir, `${profileCase.id}.md`);
		await writeFile(caseReportPath, report, "utf8");

		return {
			...result,
			caseReportPath,
		};
	} finally {
		await terminateProcess(child);
		if (selected) {
			await terminateLaunchedProcesses({
				repoRoot,
				beforeRows,
				startedAfter,
				selected,
			});
		}
	}
}

export function renderCaseReport(result) {
	const rows = result.processIds.map((pid) => {
		const processSummary = result.summary.processSummaries.get(pid);
		const selectedProcess = [
			result.selected.zPet,
			result.selected.webContent,
			result.selected.webKitGpu,
			result.selected.webKitNetworking,
		].find((processInfo) => processInfo?.pid === pid);

		return [
			processLabelForPid(result.selected, pid),
			pid,
			formatNumber(processSummary?.cpu.average ?? 0),
			formatNumber(processSummary?.cpu.median ?? 0),
			formatNumber(processSummary?.cpu.max ?? 0),
			selectedProcess ? formatNumber(selectedProcess.rssKb / 1024) : "n/a",
		];
	});
	const energyRows = result.processIds.map((pid) => {
		const processSummary =
			result.powermetrics.processSummary.processSummaries.get(pid);

		return [
			processLabelForPid(result.selected, pid),
			pid,
			formatNumber(processSummary?.cpuMsPerSecond.average),
			formatNumber(processSummary?.gpuMsPerSecond.average),
			formatNumber(processSummary?.deadlinesUnder2Ms.average),
			formatNumber(processSummary?.deadlines2To5Ms.average),
			formatNumber(processSummary?.wakeups.average),
			formatNumber(processSummary?.packageIdleWakeups.average),
			formatNumber(processSummary?.energyImpact.average),
			processSummary?.samples ?? 0,
		];
	});
	const gpuPowerSummary = result.powermetrics.gpuPowerSummary;
	const powermetricsStatus = result.powermetrics.enabled
		? "sampled"
		: "not sampled; re-run with `--run-powermetrics` when an interactive sudo prompt is acceptable";

	return `# macOS Idle Profile Case

- Case: ${result.profileCase.id}
- Label: ${result.profileCase.label}
- Idle experiment: ${result.profileCase.idleExperiment}
- Launch command: \`${result.launchCommand}\`
- Top samples: ${result.summary.usedSampleCount}
- Warmup samples dropped: 1
- Powermetrics: ${powermetricsStatus}

## CPU Summary

${markdownTable(
	["Process", "PID", "Avg CPU %", "Median CPU %", "Max CPU %", "Initial RSS MB"],
	rows,
)}

Total avg CPU: ${formatNumber(result.summary.totalCpu.average)}%

## Energy Summary

${markdownTable(
	["Process", "PID", "CPU ms/s", "GPU ms/s", "<2ms deadlines/s", "2-5ms deadlines/s", "Wakeups/s", "Pkg idle wakeups/s", "Energy impact", "Samples"],
	energyRows,
)}

System GPU active residency avg: ${formatNumber(gpuPowerSummary.activeResidency.average)}%

System GPU power avg: ${formatNumber(gpuPowerSummary.powerMw.average)} mW

## Powermetrics Commands

\`\`\`text
${result.powermetrics.taskCommand}
${result.powermetrics.gpuPowerCommand}
\`\`\`

## Matched Powermetrics Rows

\`\`\`text
${result.powermetrics.processRows.map((row) => row.line).join("\n") || "(none)"}
\`\`\`

## Top Command

\`\`\`text
${result.topCommand}
\`\`\`

## Raw Top Output

\`\`\`text
${result.topStdout.slice(0, 60_000)}
\`\`\`

## Raw Powermetrics Output

### Tasks

\`\`\`text
${result.powermetrics.taskStdout.slice(0, 60_000) || "(not sampled)"}
\`\`\`

### GPU Power

\`\`\`text
${result.powermetrics.gpuPowerStdout.slice(0, 40_000) || "(not sampled)"}
\`\`\`
`;
}

export function renderRunPlan({ cases, outputDir, options }) {
	return `# macOS Idle Profile Matrix Run Plan

- Output dir: ${outputDir}
- Duration: ${options.durationSeconds}s
- Sample interval: ${options.sampleIntervalSeconds}s
- Startup settle: ${options.startupSettleSeconds}s
- Powermetrics: ${options.runPowermetrics ? "sampled with sudo" : "not sampled"}
- Dry run: ${options.dryRun ? "yes" : "no"}

${markdownTable(
	["Case", "Label", "Idle experiment", "Launch command"],
	cases.map((profileCase) => [
		profileCase.id,
		profileCase.label,
		profileCase.idleExperiment,
		`\`${buildLaunchCommand(profileCase)}\``,
	]),
)}
`;
}

export function renderMatrixReport({ cases, results, repoRoot, commit, outputDir, options }) {
	const summaryRows = results.map((result) => {
		const zPet = result.selected.zPet?.pid;
		const webContent = result.selected.webContent?.pid;
		const webKitGpu = result.selected.webKitGpu?.pid;
		const networking = result.selected.webKitNetworking?.pid;
		const avgFor = (pid) =>
			pid ? result.summary.processSummaries.get(pid)?.cpu.average ?? 0 : 0;
		const energyAvgFor = (pid, key) =>
			pid
				? result.powermetrics.processSummary.processSummaries.get(pid)?.[key]
						.average ?? 0
				: 0;

		return [
			result.profileCase.id,
			formatNumber(avgFor(zPet)),
			formatNumber(avgFor(webContent)),
			formatNumber(avgFor(webKitGpu)),
			formatNumber(avgFor(networking)),
			formatNumber(result.summary.totalCpu.average),
			formatNumber(energyAvgFor(zPet, "cpuMsPerSecond")),
			formatNumber(energyAvgFor(webContent, "cpuMsPerSecond")),
			formatNumber(energyAvgFor(webKitGpu, "gpuMsPerSecond")),
			formatNumber(energyAvgFor(zPet, "wakeups")),
			formatNumber(
				result.powermetrics.gpuPowerSummary.activeResidency.average,
			),
			path.basename(result.caseReportPath),
		];
	});

	return `# macOS Idle Profile Matrix

- Generated at: ${new Date().toISOString()}
- Commit: ${commit}
- Repo: ${repoRoot}
- Output dir: ${outputDir}
- Duration: ${options.durationSeconds}s
- Sample interval: ${options.sampleIntervalSeconds}s
- Startup settle: ${options.startupSettleSeconds}s
- Powermetrics: ${options.runPowermetrics ? "sampled with sudo" : "not sampled"}

## Summary

${markdownTable(
	["Case", "z-pet avg CPU %", "WebContent avg CPU %", "WebKit GPU avg CPU %", "Networking avg CPU %", "Total avg CPU %", "z-pet CPU ms/s", "WebContent CPU ms/s", "WebKit GPU ms/s", "z-pet wakeups/s", "System GPU active %", "Report"],
	summaryRows,
)}

## Cases

${cases.map((profileCase) => `- ${profileCase.id}: \`${buildLaunchCommand(profileCase)}\``).join("\n")}

## Notes

- The runner drops the first top sample as warmup.
- Keep the desktop pet visible and avoid switching away during each sample.
- \`top\` CPU% is a smoke metric. Prefer \`--run-powermetrics\` for energy comparisons because it records CPU ms/s, GPU ms/s, wakeups, package idle wakeups, and system GPU active residency.
`;
}

async function main() {
	const options = parseArgs(process.argv.slice(2));
	const repoRoot = await getRepoRoot();
	const outputDir = path.resolve(
		repoRoot,
		options.outputDir ?? defaultOutputDir(repoRoot),
	);
	const cases = buildProfileCases(options);
	const commit = await getGitCommit(repoRoot);
	await mkdir(outputDir, { recursive: true });
	const runPlan = renderRunPlan({ cases, outputDir, options });
	await writeFile(path.join(outputDir, "RUN_PLAN.md"), runPlan, "utf8");

	if (options.dryRun) {
		console.log(`Wrote mac idle profile matrix dry-run plan: ${outputDir}`);
		return;
	}

	if (process.platform !== "darwin") {
		throw new Error("mac idle profile matrix runner only supports macOS");
	}

	if (options.runPowermetrics) {
		await ensureSudoCredentialsForPowermetrics();
	}

	const results = [];
	for (const profileCase of cases) {
		console.log(`Running mac idle profile case: ${profileCase.id}`);
		results.push(await runProfileCase({ profileCase, options, repoRoot, outputDir }));
	}

	const report = renderMatrixReport({
		cases,
		results,
		repoRoot,
		commit,
		outputDir,
		options,
	});
	const reportPath = path.join(outputDir, "SUMMARY.md");
	await writeFile(reportPath, report, "utf8");
	console.log(`Wrote mac idle profile matrix report: ${reportPath}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main().catch((error) => {
		console.error(error);
		process.exitCode = 1;
	});
}
