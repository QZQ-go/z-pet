import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const SCENARIOS = new Set([
	"idle",
	"action",
	"context-menu",
	"resize",
	"settings",
]);

const SCENARIO_LABELS = {
	idle: "Visible idle",
	action: "Touch feedback or short action",
	"context-menu": "Context menu open",
	resize: "Resize controls open",
	settings: "Local settings panel open",
};

const RENDERER_BACKENDS = new Set([
	"webview",
	"windows-native-dcomp",
	"windows-native-dcomp-flip",
	"windows-native-layered",
	"auto-low-power-experimental",
	"manual",
	"unknown",
]);

export function parseArgs(argv) {
	const options = {
		scenario: "idle",
		durationSeconds: 30,
		sampleIntervalSeconds: 1,
		mode: "dev",
		rendererBackend: "webview",
		petScale: "unknown",
		runtimeCommit: null,
		windowSize: "unknown",
		windowState: "visible",
		idleExperiment: "default",
		repeatRuns: 1,
		repeatGapSeconds: 3,
		output: null,
		notes: "",
		dryRun: false,
		runPowermetrics: false,
	};

	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index];
		if (arg === "--scenario") {
			options.scenario = argv[index + 1];
			index += 1;
		} else if (arg === "--duration-seconds") {
			options.durationSeconds = Number(argv[index + 1]);
			index += 1;
		} else if (arg === "--sample-interval-seconds") {
			options.sampleIntervalSeconds = Number(argv[index + 1]);
			index += 1;
		} else if (arg === "--mode") {
			options.mode = argv[index + 1];
			index += 1;
		} else if (arg === "--renderer-backend") {
			options.rendererBackend = argv[index + 1];
			index += 1;
		} else if (arg === "--pet-scale") {
			options.petScale = argv[index + 1];
			index += 1;
		} else if (arg === "--runtime-commit") {
			options.runtimeCommit = argv[index + 1];
			index += 1;
		} else if (arg === "--window-size") {
			options.windowSize = argv[index + 1];
			index += 1;
		} else if (arg === "--window-state") {
			options.windowState = argv[index + 1];
			index += 1;
		} else if (arg === "--idle-experiment") {
			options.idleExperiment = argv[index + 1];
			index += 1;
		} else if (arg === "--repeat-runs") {
			options.repeatRuns = Number(argv[index + 1]);
			index += 1;
		} else if (arg === "--repeat-gap-seconds") {
			options.repeatGapSeconds = Number(argv[index + 1]);
			index += 1;
		} else if (arg === "--output") {
			options.output = argv[index + 1];
			index += 1;
		} else if (arg === "--notes") {
			options.notes = argv[index + 1];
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

	if (!SCENARIOS.has(options.scenario)) {
		throw new Error(`Unsupported --scenario: ${options.scenario}`);
	}

	if (!RENDERER_BACKENDS.has(options.rendererBackend)) {
		throw new Error(`Unsupported --renderer-backend: ${options.rendererBackend}`);
	}

	if (!Number.isFinite(options.durationSeconds) || options.durationSeconds <= 0) {
		throw new Error(`Invalid --duration-seconds: ${options.durationSeconds}`);
	}

	if (
		!Number.isFinite(options.sampleIntervalSeconds)
		|| options.sampleIntervalSeconds <= 0
	) {
		throw new Error(
			`Invalid --sample-interval-seconds: ${options.sampleIntervalSeconds}`,
		);
	}

	if (!Number.isInteger(options.repeatRuns) || options.repeatRuns <= 0) {
		throw new Error(`Invalid --repeat-runs: ${options.repeatRuns}`);
	}

	if (
		!Number.isFinite(options.repeatGapSeconds)
		|| options.repeatGapSeconds < 0
	) {
		throw new Error(`Invalid --repeat-gap-seconds: ${options.repeatGapSeconds}`);
	}

	return options;
}

export function calculateWindowsCounterTimeoutMs(options) {
	const maxSamples = Math.max(
		1,
		Math.ceil(options.durationSeconds / options.sampleIntervalSeconds),
	);
	const samplingSeconds = options.durationSeconds;
	const perSampleOverheadSeconds = maxSamples * 3;
	const processSnapshotBudgetSeconds = 60;
	const startupAndJsonBudgetSeconds = 120;

	return (
		samplingSeconds
		+ perSampleOverheadSeconds
		+ processSnapshotBudgetSeconds
		+ startupAndJsonBudgetSeconds
	) * 1000;
}

function printHelp() {
	console.log(`Usage:
  npm run ops:measure-visible-pet-performance -- --scenario idle

Options:
  --scenario idle|action|context-menu|resize|settings
  --duration-seconds 30
  --sample-interval-seconds 1
  --mode dev|production|manual
  --renderer-backend webview|windows-native-dcomp|windows-native-dcomp-flip|windows-native-layered|auto-low-power-experimental|manual|unknown
  --pet-scale 1
  --runtime-commit abc1234
  --window-size 392x512
  --window-state visible
  --idle-experiment default|continuous-24fps|continuous-15fps|static
  --repeat-runs 1
  --repeat-gap-seconds 3
  --notes "manual observation"
  --output local/performance/visible-pet/report.md
  --dry-run
  --run-powermetrics       macOS only; attempts to run powermetrics instead of writing commands only
`);
}

async function execText(command, args, options = {}) {
	const result = await execFileAsync(command, args, {
		encoding: "utf8",
		maxBuffer: options.maxBuffer ?? 50 * 1024 * 1024,
		timeout: options.timeout ?? 15_000,
		cwd: options.cwd,
	});

	return {
		stdout: result.stdout.trim(),
		stderr: result.stderr.trim(),
	};
}

async function getRepoRoot() {
	try {
		const result = await execText("git", ["rev-parse", "--show-toplevel"], {
			cwd: process.cwd(),
		});
		return result.stdout;
	} catch {
		return process.cwd();
	}
}

async function getGitCommit(repoRoot) {
	try {
		const result = await execText("git", ["rev-parse", "--short", "HEAD"], {
			cwd: repoRoot,
		});
		return result.stdout;
	} catch {
		return "unknown";
	}
}

function normalizeArray(value) {
	if (!value) {
		return [];
	}

	return Array.isArray(value) ? value : [value];
}

function parseJsonArrayOrObject(value) {
	if (!value.trim()) {
		return {};
	}

	return JSON.parse(value);
}

function wait(milliseconds) {
	return new Promise((resolve) => {
		setTimeout(resolve, milliseconds);
	});
}

function defaultOutputPath(repoRoot, options) {
	const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
	const platform = process.platform === "win32"
		? "windows"
		: process.platform === "darwin"
			? "mac"
			: process.platform;

	return path.join(
		repoRoot,
		"local",
		"performance",
		"visible-pet",
		`${timestamp}-${platform}-${options.scenario}.md`,
	);
}

function markdownTable(headers, rows) {
	const header = `| ${headers.join(" | ")} |`;
	const divider = `| ${headers.map(() => "---").join(" | ")} |`;
	const body = rows.map((row) => `| ${row.join(" | ")} |`);
	return [header, divider, ...body].join("\n");
}

function escapeCell(value) {
	return String(value ?? "")
		.replace(/\r?\n/g, " ")
		.replace(/\|/g, "\\|");
}

function extractPid(instanceName) {
	const match = String(instanceName ?? "").match(/pid_(\d+)/i);
	return match ? Number(match[1]) : null;
}

function is3dCounterRow(row) {
	return String(row.Path ?? row.path ?? "").toLowerCase().includes("engtype_3d")
		|| String(row.InstanceName ?? row.instanceName ?? "")
			.toLowerCase()
			.includes("engtype_3d");
}

function isValidCounterRow(row) {
	const status = row.Status ?? row.status;
	return status === undefined || Number(status) === 0;
}

function formatNumber(value) {
	const number = Number(value);
	if (!Number.isFinite(number)) {
		return "n/a";
	}

	return number.toFixed(3).replace(/\.?0+$/, "");
}

function formatMegabytes(value) {
	const number = Number(value);
	if (!Number.isFinite(number)) {
		return "n/a";
	}

	return formatNumber(number / (1024 * 1024));
}

function summarizeNumberSeries(values) {
	const finiteValues = values
		.map((value) => Number(value))
		.filter(Number.isFinite)
		.sort((left, right) => left - right);

	if (finiteValues.length === 0) {
		return {
			count: 0,
			average: 0,
			median: 0,
			p95: 0,
			max: 0,
		};
	}

	const percentile = (rank) => {
		const index = Math.min(
			finiteValues.length - 1,
			Math.max(0, Math.ceil((rank / 100) * finiteValues.length) - 1),
		);
		return finiteValues[index];
	};

	return {
		count: finiteValues.length,
		average: finiteValues.reduce((sum, value) => sum + value, 0) / finiteValues.length,
		median: percentile(50),
		p95: percentile(95),
		max: finiteValues[finiteValues.length - 1],
	};
}

function collectDescendantProcessIds(processes, rootProcessIds) {
	const childrenByParentPid = new Map();

	for (const processInfo of processes) {
		const parentPid = Number(
			processInfo.ParentProcessId
				?? processInfo.ParentId
				?? processInfo.PPID
				?? processInfo.Parent,
		);
		const pid = Number(processInfo.Id);

		if (!Number.isFinite(parentPid) || !Number.isFinite(pid)) {
			continue;
		}

		const children = childrenByParentPid.get(parentPid) ?? [];
		children.push(pid);
		childrenByParentPid.set(parentPid, children);
	}

	const descendants = new Set(rootProcessIds);
	const queue = [...rootProcessIds];

	while (queue.length > 0) {
		const parentPid = queue.shift();
		const children = childrenByParentPid.get(parentPid) ?? [];

		for (const childPid of children) {
			if (descendants.has(childPid)) {
				continue;
			}

			descendants.add(childPid);
			queue.push(childPid);
		}
	}

	return descendants;
}

function finiteNumberOrZero(value) {
	const number = Number(value);
	return Number.isFinite(number) ? number : 0;
}

export function summarizeWindowsCounters(payload) {
	const processes = normalizeArray(payload.Processes);
	const rows = normalizeArray(payload.CounterRows);
	const processNameByPid = new Map(
		processes.map((processInfo) => [
			Number(processInfo.Id),
			String(processInfo.ProcessName ?? "unknown"),
		]),
	);
	const zPetProcessIds = processes
		.filter((processInfo) => /^(z-pet|z_pet)$/i.test(String(processInfo.ProcessName ?? "")))
		.map((processInfo) => Number(processInfo.Id))
		.filter(Number.isFinite);
	const zPetProcessTreeIds = collectDescendantProcessIds(processes, zPetProcessIds);
	const rows3d = rows.filter((row) => is3dCounterRow(row) && isValidCounterRow(row));
	const timestamps = new Map();
	const relatedByProcess = new Map();
	const zPetTreeByProcess = new Map();
	const zPetTreeByProcessSamples = new Map();
	const byInstance = new Map();

	for (const row of rows3d) {
		const timestamp = String(row.Timestamp ?? "unknown");
		const value = Number(row.CookedValue ?? 0);
		const pid = extractPid(row.InstanceName);
		const processName = pid === null ? null : processNameByPid.get(pid);
		const instance = String(row.InstanceName ?? row.Path ?? "unknown");

		timestamps.set(timestamp, (timestamps.get(timestamp) ?? 0) + value);
		byInstance.set(instance, (byInstance.get(instance) ?? 0) + value);

		if (processName && /^(z-pet|z_pet|msedgewebview2|dwm)$/i.test(processName)) {
			const current = relatedByProcess.get(processName) ?? {
				sum: 0,
				count: 0,
				max: 0,
			};
			current.sum += value;
			current.count += 1;
			current.max = Math.max(current.max, value);
			relatedByProcess.set(processName, current);
		}

		if (pid !== null && processName && zPetProcessTreeIds.has(pid)) {
			const current = zPetTreeByProcess.get(processName) ?? {
				sum: 0,
				count: 0,
				max: 0,
			};
			current.sum += value;
			current.count += 1;
			current.max = Math.max(current.max, value);
			zPetTreeByProcess.set(processName, current);

			const sampleKey = `${processName}\0${timestamp}`;
			zPetTreeByProcessSamples.set(
				sampleKey,
				(zPetTreeByProcessSamples.get(sampleKey) ?? 0) + value,
			);
		}
	}

	const total3dValues = Array.from(timestamps.values());
	const averageTotal3d = total3dValues.length > 0
		? total3dValues.reduce((sum, value) => sum + value, 0) / total3dValues.length
		: 0;
	const maxTotal3d = total3dValues.length > 0
		? Math.max(...total3dValues)
		: 0;
	const topInstances = Array.from(byInstance.entries())
		.map(([instance, sum]) => ({
			instance,
			average: rows3d.length > 0 ? sum / Math.max(1, total3dValues.length) : 0,
		}))
		.filter((item) => item.average > 0)
		.sort((left, right) => right.average - left.average)
		.slice(0, 12);

	return {
		processes,
		rows,
		rows3d,
		averageTotal3d,
		maxTotal3d,
		relatedByProcess,
		zPetProcessIds,
		zPetProcessTreeIds,
		zPetTreeByProcess,
		zPetTreeByProcessSamples,
		topInstances,
		sampleCount: total3dValues.length,
	};
}

function summarizeWindowsProcessResources(summary) {
	const processRows = summary.processes.filter((processInfo) => {
		const pid = Number(processInfo.Id);
		return Number.isFinite(pid) && summary.zPetProcessTreeIds.has(pid);
	});

	return {
		processCount: processRows.length,
		handleCount: processRows.reduce((sum, processInfo) => sum + finiteNumberOrZero(processInfo.HandleCount), 0),
		threadCount: processRows.reduce((sum, processInfo) => sum + finiteNumberOrZero(processInfo.ThreadCount), 0),
		workingSetBytes: processRows.reduce((sum, processInfo) => sum + finiteNumberOrZero(processInfo.WorkingSet64), 0),
		privateMemoryBytes: processRows.reduce((sum, processInfo) => sum + finiteNumberOrZero(processInfo.PrivateMemorySize64), 0),
		gdiObjectCount: processRows.reduce((sum, processInfo) => sum + finiteNumberOrZero(processInfo.GdiObjectCount), 0),
		userObjectCount: processRows.reduce((sum, processInfo) => sum + finiteNumberOrZero(processInfo.UserObjectCount), 0),
	};
}

function renderWindowsSummary(payload) {
	const summary = summarizeWindowsCounters(payload);
	const processRows = summary.processes.length > 0
		? markdownTable(
				[
					"PID",
					"Parent PID",
					"Process",
					"CPU",
					"Working set MB",
					"Private MB",
					"Handles",
					"Threads",
					"GDI objects",
					"USER objects",
					"Window title",
				],
				summary.processes.map((processInfo) => [
					escapeCell(processInfo.Id),
					escapeCell(processInfo.ParentProcessId ?? "n/a"),
					escapeCell(processInfo.ProcessName),
					escapeCell(processInfo.CPU ?? "n/a"),
					formatMegabytes(processInfo.WorkingSet64),
					formatMegabytes(processInfo.PrivateMemorySize64),
					escapeCell(processInfo.HandleCount ?? "n/a"),
					escapeCell(processInfo.ThreadCount ?? "n/a"),
					escapeCell(processInfo.GdiObjectCount ?? "n/a"),
					escapeCell(processInfo.UserObjectCount ?? "n/a"),
					escapeCell(processInfo.MainWindowTitle ?? ""),
				]),
			)
		: "_No z-pet, WebView2, or dwm process snapshot rows were captured._";
	const relatedRows = Array.from(summary.relatedByProcess.entries())
		.sort(([left], [right]) => left.localeCompare(right))
		.map(([processName, stats]) => [
			escapeCell(processName),
			formatNumber(stats.sum / Math.max(1, stats.count)),
			formatNumber(stats.max),
			escapeCell(stats.count),
		]);
	const relatedTable = relatedRows.length > 0
		? markdownTable(["Process", "Avg 3D row %", "Max 3D row %", "Rows"], relatedRows)
		: "_No related process GPU Engine 3D rows were matched by PID._";
	const zPetTreeRows = Array.from(summary.zPetTreeByProcess.entries())
		.sort(([left], [right]) => left.localeCompare(right))
		.map(([processName, stats]) => {
			const sampleValues = Array.from(summary.zPetTreeByProcessSamples.entries())
				.filter(([sampleKey]) => sampleKey.startsWith(`${processName}\0`))
				.map(([, value]) => value);
			const sampleStats = summarizeNumberSeries(sampleValues);

			return [
				escapeCell(processName),
				formatNumber(stats.sum / Math.max(1, stats.count)),
				formatNumber(sampleStats.median),
				formatNumber(sampleStats.p95),
				formatNumber(stats.max),
				escapeCell(stats.count),
			];
		});
	const zPetTreeTable = zPetTreeRows.length > 0
		? markdownTable(["Process", "Avg 3D row %", "Median sample %", "P95 sample %", "Max row %", "Rows"], zPetTreeRows)
		: "_No z-pet process-tree GPU Engine 3D rows were matched by PID._";
	const topTable = summary.topInstances.length > 0
		? markdownTable(
				["Counter instance", "Avg 3D % per sample"],
				summary.topInstances.map((item) => [
					escapeCell(item.instance),
					formatNumber(item.average),
				]),
			)
		: "_No nonzero 3D counter rows were captured._";

	return `### Windows Counter Summary

- GPU Engine 3D samples: ${summary.sampleCount}
- GPU Engine 3D counter rows: ${summary.rows3d.length}
- Invalid / skipped counter samples: ${normalizeArray(payload.InvalidSamples).length}
- Average summed 3D utilization across captured engine rows: ${formatNumber(summary.averageTotal3d)}%
- Max summed 3D utilization across captured engine rows: ${formatNumber(summary.maxTotal3d)}%

#### Related Process Snapshot

${processRows}

#### z-pet Process Tree 3D Rows

- z-pet root PIDs: ${summary.zPetProcessIds.length > 0 ? Array.from(summary.zPetProcessIds).join(", ") : "none"}
- z-pet process-tree PIDs: ${summary.zPetProcessTreeIds.size > 0 ? Array.from(summary.zPetProcessTreeIds).join(", ") : "none"}

${zPetTreeTable}

#### All Related Process 3D Rows

${relatedTable}

#### Top Nonzero 3D Counter Instances

${topTable}
`;
}

async function collectWindowsCounters(options) {
	const maxSamples = Math.max(
		1,
		Math.ceil(options.durationSeconds / options.sampleIntervalSeconds),
	);
	const powershellScript = `
$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class ZPetGuiResourceCounter {
  [DllImport("user32.dll")]
  public static extern int GetGuiResources(IntPtr hProcess, int uiFlags);
}
"@
$processes = Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(z-pet|z_pet|msedgewebview2|dwm)\\.exe$' } | ForEach-Object {
  $process = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue
  $handle = $null
  if ($process) {
    try { $handle = $process.Handle } catch { $handle = $null }
  }
  $gdiObjectCount = $null
  $userObjectCount = $null
  if ($null -ne $handle -and [IntPtr]::Zero -ne $handle) {
    try { $gdiObjectCount = [ZPetGuiResourceCounter]::GetGuiResources($handle, 0) } catch { $gdiObjectCount = $null }
    try { $userObjectCount = [ZPetGuiResourceCounter]::GetGuiResources($handle, 1) } catch { $userObjectCount = $null }
  }
  [pscustomobject]@{
    Id = [int]$_.ProcessId
    ParentProcessId = [int]$_.ParentProcessId
    ProcessName = [System.IO.Path]::GetFileNameWithoutExtension($_.Name)
    CPU = if ($process) { $process.CPU } else { $null }
    WorkingSet64 = if ($process) { [int64]$process.WorkingSet64 } else { $null }
    PrivateMemorySize64 = if ($process) { [int64]$process.PrivateMemorySize64 } else { $null }
    HandleCount = if ($process) { [int]$process.HandleCount } else { $null }
    ThreadCount = if ($process) { [int]$process.Threads.Count } else { $null }
    GdiObjectCount = $gdiObjectCount
    UserObjectCount = $userObjectCount
    MainWindowTitle = if ($process) { $process.MainWindowTitle } else { '' }
  }
}
$rows = @()
$invalidSamples = @()
for ($sampleIndex = 0; $sampleIndex -lt ${maxSamples}; $sampleIndex++) {
  if ($sampleIndex -gt 0) {
    Start-Sleep -Seconds ${options.sampleIntervalSeconds}
  }

  try {
    $counters = Get-Counter '\\GPU Engine(*)\\Utilization Percentage' -MaxSamples 1 -ErrorAction Stop
    foreach ($sample in $counters) {
      foreach ($counter in $sample.CounterSamples) {
        if ($counter.Status -ne 0) {
          $invalidSamples += [pscustomobject]@{
            Timestamp = $sample.Timestamp.ToString('o')
            Path = $counter.Path
            InstanceName = $counter.InstanceName
            Status = [int]$counter.Status
          }
          continue
        }

        $rows += [pscustomobject]@{
          Timestamp = $sample.Timestamp.ToString('o')
          Path = $counter.Path
          InstanceName = $counter.InstanceName
          CookedValue = [double]$counter.CookedValue
          Status = [int]$counter.Status
        }
      }
    }
  } catch {
    $invalidSamples += [pscustomobject]@{
      Timestamp = (Get-Date).ToString('o')
      Path = '\\GPU Engine(*)\\Utilization Percentage'
      InstanceName = ''
      Status = -1
      Message = $_.Exception.Message
    }
  }
}
[pscustomobject]@{
  Processes = $processes
  CounterRows = $rows
  InvalidSamples = $invalidSamples
} | ConvertTo-Json -Depth 5
`;

	if (options.dryRun) {
		return {
			kind: "windows",
			command: "Get-Counter '\\GPU Engine(*)\\Utilization Percentage'",
			payload: null,
			summary: "_Dry run: Windows GPU counters were not sampled._",
		};
	}

	const result = await execText(
		"powershell",
		["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", powershellScript],
		{
			timeout: calculateWindowsCounterTimeoutMs(options),
			maxBuffer: 100 * 1024 * 1024,
		},
	);
	const payload = parseJsonArrayOrObject(result.stdout);

	return {
		kind: "windows",
		command: powershellScript.trim(),
		payload,
		summary: renderWindowsSummary(payload),
	};
}

function macPowermetricsCommands(options) {
	const intervalMs = Math.round(options.sampleIntervalSeconds * 1000);
	const sampleCount = Math.max(
		1,
		Math.ceil(options.durationSeconds / options.sampleIntervalSeconds),
	);

	return [
		`sudo powermetrics --samplers tasks --show-process-gpu -i ${intervalMs} -n ${sampleCount}`,
		`sudo powermetrics --samplers gpu_power -i ${intervalMs} -n ${sampleCount}`,
	];
}

async function collectMacPowermetrics(options) {
	const commands = macPowermetricsCommands(options);

	if (options.dryRun || !options.runPowermetrics) {
		return {
			kind: "mac",
			command: commands.join("\n"),
			payload: null,
			summary: options.dryRun
				? "_Dry run: powermetrics was not sampled._"
				: "_powermetrics was not run. Re-run with `--run-powermetrics` when an interactive sudo prompt is acceptable._",
		};
	}

	const outputs = [];
	for (const command of commands) {
		const [binary, ...args] = command.split(" ");
		const result = await execText(binary, args, {
			timeout: (options.durationSeconds + 45) * 1000,
			maxBuffer: 100 * 1024 * 1024,
		});
		outputs.push({
			command,
			stdout: result.stdout,
			stderr: result.stderr,
		});
	}

	return {
		kind: "mac",
		command: commands.join("\n"),
		payload: outputs,
		summary: `### macOS powermetrics Raw Output

${outputs.map((output) => `#### \`${output.command}\`

\`\`\`text
${output.stdout.slice(0, 40_000)}
\`\`\`
`).join("\n")}
`,
	};
}

async function collectPlatformData(options) {
	if (process.platform === "win32") {
		return collectWindowsCounters(options);
	}

	if (process.platform === "darwin") {
		return collectMacPowermetrics(options);
	}

	return {
		kind: process.platform,
		command: "n/a",
		payload: null,
		summary: `_Automatic sampling is not implemented for ${process.platform}. Use the checklist and record manual observations._`,
	};
}

function getWindowsProcessStats(summary, processName) {
	const sampleValues = Array.from(summary.zPetTreeByProcessSamples.entries())
		.filter(([sampleKey]) => sampleKey.startsWith(`${processName}\0`))
		.map(([, value]) => value);
	const sampleStats = summarizeNumberSeries(sampleValues);
	const rowStats = summary.zPetTreeByProcess.get(processName);

	return {
		rowAverage: rowStats ? rowStats.sum / Math.max(1, rowStats.count) : 0,
		rowMax: rowStats?.max ?? 0,
		sampleMedian: sampleStats.median,
		sampleP95: sampleStats.p95,
	};
}

function getRelatedWindowsProcessStats(summary, processName) {
	const rowStats = summary.relatedByProcess.get(processName);

	return {
		rowAverage: rowStats ? rowStats.sum / Math.max(1, rowStats.count) : 0,
		rowMax: rowStats?.max ?? 0,
	};
}

function renderRepeatedWindowsSummary(runData) {
	const rows = runData.map((data, index) => {
		const summary = summarizeWindowsCounters(data.payload ?? {});
		const webViewStats = getWindowsProcessStats(summary, "msedgewebview2");
		const dwmStats = getRelatedWindowsProcessStats(summary, "dwm");
		const resources = summarizeWindowsProcessResources(summary);

		return {
			run: index + 1,
			totalAverage: summary.averageTotal3d,
			totalMax: summary.maxTotal3d,
			webViewAverage: webViewStats.rowAverage,
			webViewMedian: webViewStats.sampleMedian,
			webViewP95: webViewStats.sampleP95,
			webViewMax: webViewStats.rowMax,
			dwmAverage: dwmStats.rowAverage,
			dwmMax: dwmStats.rowMax,
			...resources,
		};
	});
	const aggregate = {
		totalAverage: summarizeNumberSeries(rows.map((row) => row.totalAverage)),
		totalMax: summarizeNumberSeries(rows.map((row) => row.totalMax)),
		webViewAverage: summarizeNumberSeries(rows.map((row) => row.webViewAverage)),
		webViewMedian: summarizeNumberSeries(rows.map((row) => row.webViewMedian)),
		webViewP95: summarizeNumberSeries(rows.map((row) => row.webViewP95)),
		webViewMax: summarizeNumberSeries(rows.map((row) => row.webViewMax)),
		dwmAverage: summarizeNumberSeries(rows.map((row) => row.dwmAverage)),
		dwmMax: summarizeNumberSeries(rows.map((row) => row.dwmMax)),
		handleCount: summarizeNumberSeries(rows.map((row) => row.handleCount)),
		threadCount: summarizeNumberSeries(rows.map((row) => row.threadCount)),
		workingSetBytes: summarizeNumberSeries(rows.map((row) => row.workingSetBytes)),
		privateMemoryBytes: summarizeNumberSeries(rows.map((row) => row.privateMemoryBytes)),
		gdiObjectCount: summarizeNumberSeries(rows.map((row) => row.gdiObjectCount)),
		userObjectCount: summarizeNumberSeries(rows.map((row) => row.userObjectCount)),
	};

	return `## Repeated Run Summary

${markdownTable(
	["Run", "Total avg 3D %", "Total max 3D %", "z-pet WebView avg row %", "z-pet WebView median sample %", "z-pet WebView p95 sample %", "z-pet WebView max row %", "DWM avg row %", "DWM max row %"],
	rows.map((row) => [
		row.run,
		formatNumber(row.totalAverage),
		formatNumber(row.totalMax),
		formatNumber(row.webViewAverage),
		formatNumber(row.webViewMedian),
		formatNumber(row.webViewP95),
		formatNumber(row.webViewMax),
		formatNumber(row.dwmAverage),
		formatNumber(row.dwmMax),
	]),
)}

${markdownTable(
	["Metric", "Runs", "Mean", "Median", "P95", "Max"],
	[
		["Total avg 3D %", aggregate.totalAverage.count, formatNumber(aggregate.totalAverage.average), formatNumber(aggregate.totalAverage.median), formatNumber(aggregate.totalAverage.p95), formatNumber(aggregate.totalAverage.max)],
		["Total max 3D %", aggregate.totalMax.count, formatNumber(aggregate.totalMax.average), formatNumber(aggregate.totalMax.median), formatNumber(aggregate.totalMax.p95), formatNumber(aggregate.totalMax.max)],
		["z-pet WebView avg row %", aggregate.webViewAverage.count, formatNumber(aggregate.webViewAverage.average), formatNumber(aggregate.webViewAverage.median), formatNumber(aggregate.webViewAverage.p95), formatNumber(aggregate.webViewAverage.max)],
		["z-pet WebView median sample %", aggregate.webViewMedian.count, formatNumber(aggregate.webViewMedian.average), formatNumber(aggregate.webViewMedian.median), formatNumber(aggregate.webViewMedian.p95), formatNumber(aggregate.webViewMedian.max)],
		["z-pet WebView p95 sample %", aggregate.webViewP95.count, formatNumber(aggregate.webViewP95.average), formatNumber(aggregate.webViewP95.median), formatNumber(aggregate.webViewP95.p95), formatNumber(aggregate.webViewP95.max)],
		["z-pet WebView max row %", aggregate.webViewMax.count, formatNumber(aggregate.webViewMax.average), formatNumber(aggregate.webViewMax.median), formatNumber(aggregate.webViewMax.p95), formatNumber(aggregate.webViewMax.max)],
		["DWM avg row %", aggregate.dwmAverage.count, formatNumber(aggregate.dwmAverage.average), formatNumber(aggregate.dwmAverage.median), formatNumber(aggregate.dwmAverage.p95), formatNumber(aggregate.dwmAverage.max)],
		["DWM max row %", aggregate.dwmMax.count, formatNumber(aggregate.dwmMax.average), formatNumber(aggregate.dwmMax.median), formatNumber(aggregate.dwmMax.p95), formatNumber(aggregate.dwmMax.max)],
	],
)}

### z-pet Process Tree Resource Summary

${markdownTable(
	["Run", "Processes", "Handles", "Threads", "Working set MB", "Private MB", "GDI objects", "USER objects"],
	rows.map((row) => [
		row.run,
		row.processCount,
		formatNumber(row.handleCount),
		formatNumber(row.threadCount),
		formatMegabytes(row.workingSetBytes),
		formatMegabytes(row.privateMemoryBytes),
		formatNumber(row.gdiObjectCount),
		formatNumber(row.userObjectCount),
	]),
)}

${markdownTable(
	["Metric", "Runs", "Mean", "Median", "P95", "Max"],
	[
		["Handles", aggregate.handleCount.count, formatNumber(aggregate.handleCount.average), formatNumber(aggregate.handleCount.median), formatNumber(aggregate.handleCount.p95), formatNumber(aggregate.handleCount.max)],
		["Threads", aggregate.threadCount.count, formatNumber(aggregate.threadCount.average), formatNumber(aggregate.threadCount.median), formatNumber(aggregate.threadCount.p95), formatNumber(aggregate.threadCount.max)],
		["Working set MB", aggregate.workingSetBytes.count, formatMegabytes(aggregate.workingSetBytes.average), formatMegabytes(aggregate.workingSetBytes.median), formatMegabytes(aggregate.workingSetBytes.p95), formatMegabytes(aggregate.workingSetBytes.max)],
		["Private MB", aggregate.privateMemoryBytes.count, formatMegabytes(aggregate.privateMemoryBytes.average), formatMegabytes(aggregate.privateMemoryBytes.median), formatMegabytes(aggregate.privateMemoryBytes.p95), formatMegabytes(aggregate.privateMemoryBytes.max)],
		["GDI objects", aggregate.gdiObjectCount.count, formatNumber(aggregate.gdiObjectCount.average), formatNumber(aggregate.gdiObjectCount.median), formatNumber(aggregate.gdiObjectCount.p95), formatNumber(aggregate.gdiObjectCount.max)],
		["USER objects", aggregate.userObjectCount.count, formatNumber(aggregate.userObjectCount.average), formatNumber(aggregate.userObjectCount.median), formatNumber(aggregate.userObjectCount.p95), formatNumber(aggregate.userObjectCount.max)],
	],
)}
`;
}

function renderRepeatedRunSummary(data, platform = process.platform) {
	const runs = normalizeArray(data.runs);

	if (runs.length <= 1) {
		return "";
	}

	if (platform === "win32" && runs.every((run) => run.payload)) {
		return `\n${renderRepeatedWindowsSummary(runs)}`;
	}

	return `\n## Repeated Run Summary

_Repeated summary aggregation is currently implemented for Windows counter payloads. ${runs.length} runs were captured._
`;
}

export function renderReport({ options, repoRoot, commit, data, platform = process.platform }) {
	const platformLabel = platform === "win32"
		? "Windows"
		: platform === "darwin"
			? "macOS"
			: platform;
	const generatedAt = new Date().toISOString();
	const commands = platform === "darwin"
		? macPowermetricsCommands(options)
		: ["Get-Counter '\\GPU Engine(*)\\Utilization Percentage'"];

	return `# Visible Pet Performance Measurement

- Generated at: ${generatedAt}
- Platform: ${platformLabel}
- Commit: ${commit}
- Runtime commit: ${options.runtimeCommit ?? commit}
- Scenario: ${options.scenario} (${SCENARIO_LABELS[options.scenario]})
- Run mode: ${options.mode}
- Renderer backend: ${options.rendererBackend}
- Pet scale: ${options.petScale}
- Window size: ${options.windowSize}
- Window state: ${options.windowState}
- Idle experiment: ${options.idleExperiment}
- Duration: ${options.durationSeconds}s
- Sample interval: ${options.sampleIntervalSeconds}s
- Repeat runs: ${options.repeatRuns}
- Repeat gap: ${options.repeatGapSeconds}s
- Dry run: ${options.dryRun ? "yes" : "no"}
- Repo: ${repoRoot}

## Operator Checklist

Before sampling, place the desktop pet in the scenario named above.

- idle: keep the pet visible and do not interact.
- action: trigger a touch feedback or short applied action during the sample window.
- context-menu: keep the desktop pet context menu open.
- resize: keep resize controls or the resize editor visible.
- settings: keep the local settings panel visible.

Record any external interference here:

- Console / terminal visible:
- Remote desktop / screen sharing:
- Display / DPI:
- GPU mode, if known:
- Subjective observation:

## Commands

\`\`\`text
${commands.join("\n")}
\`\`\`

## Notes

${options.notes || "_No manual notes supplied._"}

## Captured Data

${data.summary}
${renderRepeatedRunSummary(data, platform)}

## Raw Command

\`\`\`text
${data.command}
\`\`\`
`;
}

async function main() {
	const options = parseArgs(process.argv.slice(2));
	const repoRoot = await getRepoRoot();
	const commit = await getGitCommit(repoRoot);
	const output = path.resolve(
		repoRoot,
		options.output ?? defaultOutputPath(repoRoot, options),
	);
	const runs = [];
	for (let runIndex = 0; runIndex < options.repeatRuns; runIndex += 1) {
		if (options.repeatRuns > 1) {
			console.log(`Collecting performance sample ${runIndex + 1}/${options.repeatRuns}...`);
		}
		runs.push(await collectPlatformData(options));

		if (runIndex < options.repeatRuns - 1 && options.repeatGapSeconds > 0) {
			await wait(options.repeatGapSeconds * 1000);
		}
	}
	const lastRun = runs[runs.length - 1];
	const data = {
		...lastRun,
		command: runs.map((run, index) => `# Run ${index + 1}\n${run.command}`).join("\n\n"),
		runs,
	};
	const report = renderReport({
		options,
		repoRoot,
		commit,
		data,
	});

	await mkdir(path.dirname(output), { recursive: true });
	await writeFile(output, report, "utf8");
	console.log(`Wrote performance measurement report: ${output}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main().catch((error) => {
		console.error(error);
		process.exitCode = 1;
	});
}
