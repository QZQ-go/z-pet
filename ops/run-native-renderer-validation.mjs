import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const MATRICES = new Set([
	"smoke",
	"idle-dev",
	"idle-release-dev",
	"packaged-smoke",
	"action-switch-dev",
	"action-soak-dev",
	"flip-parity-dev",
	"flip-parity-release-dev",
	"flip-parity-packaged-smoke",
]);

const VALIDATION_CASES = {
	smoke: [
		{
			id: "native-30fps-640-dev-smoke",
			label: "Native layered dev short smoke",
			rendererBackend: "windows-native-layered",
			scenario: "idle",
			mode: "dev",
			windowSize: "native-surface-640",
			idleExperiment: "native-30fps-640",
			durationSeconds: 10,
			repeatRuns: 2,
			repeatGapSeconds: 3,
			env: {
				VITE_ZPET_NATIVE_SURFACE_SPIKE: "idle",
				VITE_ZPET_NATIVE_SURFACE_FPS: "30",
				VITE_ZPET_NATIVE_SURFACE_SIZE: "640",
			},
			expectedWindowTitle: "z-pet native pet surface spike",
			notes:
				"Automated short smoke for native renderer startup, sampling, and cleanup. Not a formal performance sample.",
		},
	],
	"idle-dev": [
		{
			id: "webview-default-dev",
			label: "WebView dev idle baseline",
			rendererBackend: "webview",
			scenario: "idle",
			mode: "dev",
			windowSize: "webview-default",
			idleExperiment: "default",
			env: {},
			expectedWindowTitle: "z-pet",
			notes:
				"Formal idle baseline candidate. Keep the desktop quiet and do not interact during sampling.",
		},
		{
			id: "native-30fps-320-dev",
			label: "Native layered dev 30fps current target size",
			rendererBackend: "windows-native-layered",
			scenario: "idle",
			mode: "dev",
			windowSize: "native-surface-320",
			idleExperiment: "native-30fps-320",
			env: {
				VITE_ZPET_NATIVE_SURFACE_SPIKE: "idle",
				VITE_ZPET_NATIVE_SURFACE_FPS: "30",
				VITE_ZPET_NATIVE_SURFACE_SIZE: "320",
			},
			expectedWindowTitle: "z-pet native pet surface spike",
			notes:
				"Formal native idle candidate at current target size. Keep the desktop quiet and do not interact during sampling.",
		},
		{
			id: "native-30fps-640-dev",
			label: "Native layered dev 30fps large size",
			rendererBackend: "windows-native-layered",
			scenario: "idle",
			mode: "dev",
			windowSize: "native-surface-640",
			idleExperiment: "native-30fps-640",
			env: {
				VITE_ZPET_NATIVE_SURFACE_SPIKE: "idle",
				VITE_ZPET_NATIVE_SURFACE_FPS: "30",
				VITE_ZPET_NATIVE_SURFACE_SIZE: "640",
			},
			expectedWindowTitle: "z-pet native pet surface spike",
			notes:
				"Formal native idle candidate at large size. Keep the desktop quiet and do not interact during sampling.",
		},
	],
	"idle-release-dev": [
		{
			id: "native-30fps-640-release-dev",
			label: "Native layered release-profile dev idle candidate",
			rendererBackend: "windows-native-layered",
			scenario: "idle",
			mode: "release-profile-dev",
			windowSize: "native-surface-640",
			idleExperiment: "native-30fps-640-release-profile",
			tauriDevArgs: ["--release"],
			env: {
				VITE_ZPET_NATIVE_SURFACE_SPIKE: "idle",
				VITE_ZPET_NATIVE_SURFACE_FPS: "30",
				VITE_ZPET_NATIVE_SURFACE_SIZE: "640",
			},
			expectedWindowTitle: "z-pet native pet surface spike",
			notes:
				"Formal release-profile dev native idle candidate. Starts Tauri dev with --release while keeping the same native 640px 30fps renderer path.",
		},
	],
	"packaged-smoke": [
		{
			id: "native-30fps-640-packaged-smoke",
			label: "Native layered packaged app idle smoke",
			rendererBackend: "windows-native-layered",
			scenario: "idle",
			mode: "production",
			launchKind: "packaged-app",
			windowSize: "packaged-native-surface",
			idleExperiment: "packaged-explicit-renderer-preference",
			durationSeconds: 10,
			repeatRuns: 2,
			repeatGapSeconds: 3,
			env: {},
			expectedWindowTitle: "z-pet native pet surface spike",
			notes:
				"Packaged app idle smoke for the installed or unpacked Windows app. Requires experimental renderer preference to be enabled before Wave 2 adds validation-profile isolation.",
		},
	],
	"action-switch-dev": [
		{
			id: "native-30fps-640-action-switch-dev",
			label: "Native layered dev action-switch sequence",
			rendererBackend: "windows-native-layered",
			scenario: "action",
			mode: "dev",
			windowSize: "native-surface-640",
			idleExperiment: "native-30fps-640-action-switch",
			env: {
				VITE_ZPET_NATIVE_SURFACE_SPIKE: "idle",
				VITE_ZPET_NATIVE_SURFACE_FPS: "30",
				VITE_ZPET_NATIVE_SURFACE_SIZE: "640",
				VITE_ZPET_NATIVE_RENDERER_VALIDATION_SEQUENCE:
					"idle-once-loop-idle",
			},
			expectedWindowTitle: "z-pet native pet surface spike",
			startupSettleSeconds: 1,
			notes:
				"Native renderer action-switch candidate. Dev validation sequence dispatches feedback-head-pat once, rest-phone loop, then stop back to idle during sampling.",
		},
	],
	"action-soak-dev": [
		{
			id: "native-30fps-640-action-soak-dev",
			label: "Native layered dev repeated action-switch soak",
			rendererBackend: "windows-native-layered",
			scenario: "action",
			mode: "dev",
			windowSize: "native-surface-640",
			idleExperiment: "native-30fps-640-action-soak",
			durationSeconds: 90,
			repeatRuns: 3,
			repeatGapSeconds: 5,
			env: {
				VITE_ZPET_NATIVE_SURFACE_SPIKE: "idle",
				VITE_ZPET_NATIVE_SURFACE_FPS: "30",
				VITE_ZPET_NATIVE_SURFACE_SIZE: "640",
				VITE_ZPET_NATIVE_RENDERER_VALIDATION_SEQUENCE:
					"idle-once-loop-idle-repeat",
			},
			expectedWindowTitle: "z-pet native pet surface spike",
			startupSettleSeconds: 1,
			notes:
				"Native renderer repeated action-switch soak. Dev validation sequence cycles feedback-head-pat, rest-phone, and stop back to idle six times for cached frame replacement cleanup observation.",
		},
	],
	"flip-parity-dev": [
		{
			id: "native-30fps-640-flip-parity-dev",
			label: "Native layered dev flip parity sequence",
			rendererBackend: "windows-native-layered",
			scenario: "action",
			mode: "dev",
			windowSize: "native-surface-640",
			idleExperiment: "native-30fps-640-flip-parity",
			env: {
				VITE_ZPET_NATIVE_SURFACE_SPIKE: "idle",
				VITE_ZPET_NATIVE_SURFACE_FPS: "30",
				VITE_ZPET_NATIVE_SURFACE_SIZE: "640",
				VITE_ZPET_NATIVE_RENDERER_VALIDATION_SEQUENCE:
					"idle-working-idle-once-loop-idle",
			},
			expectedWindowTitle: "z-pet native pet surface spike",
			startupSettleSeconds: 1,
			notes:
				"Native renderer flip parity candidate. Dev validation sequence dispatches idle -> working -> idle, feedback-head-pat, rest-phone, then stop back to idle through runtime commands.",
		},
	],
	"flip-parity-release-dev": [
		{
			id: "native-30fps-640-flip-parity-release-dev",
			label: "Native layered release-profile dev flip parity sequence",
			rendererBackend: "windows-native-layered",
			scenario: "action",
			mode: "release-profile-dev",
			windowSize: "native-surface-640",
			idleExperiment: "native-30fps-640-flip-parity-release-profile",
			tauriDevArgs: ["--release"],
			env: {
				VITE_ZPET_NATIVE_SURFACE_SPIKE: "idle",
				VITE_ZPET_NATIVE_SURFACE_FPS: "30",
				VITE_ZPET_NATIVE_SURFACE_SIZE: "640",
				VITE_ZPET_NATIVE_RENDERER_VALIDATION_SEQUENCE:
					"idle-working-idle-once-loop-idle",
			},
			expectedWindowTitle: "z-pet native pet surface spike",
			startupSettleSeconds: 1,
			notes:
				"Release-profile dev native renderer flip parity candidate. Starts Tauri dev with --release and exercises idle -> working -> idle plus once and loop handoffs through runtime commands.",
		},
	],
	"flip-parity-packaged-smoke": [
		{
			id: "native-30fps-640-flip-parity-packaged-smoke",
			label: "Native layered packaged app manual flip parity smoke",
			rendererBackend: "windows-native-layered",
			scenario: "action",
			mode: "production",
			launchKind: "packaged-app",
			windowSize: "packaged-native-surface",
			idleExperiment: "packaged-flip-parity-manual-smoke",
			durationSeconds: 30,
			repeatRuns: 1,
			repeatGapSeconds: 0,
			env: {},
			expectedWindowTitle: "z-pet native pet surface spike",
			notes:
				"Packaged app manual flip parity smoke. Requires experimental renderer preference to be enabled before launch; during sampling, manually observe or trigger idle -> working -> idle plus once / loop handoffs through available product controls. The packaged app does not use the dev-only validation sequence.",
		},
	],
};

export function parseArgs(argv) {
	const options = {
		matrix: "smoke",
		durationSeconds: null,
		sampleIntervalSeconds: 1,
		repeatRuns: null,
		repeatGapSeconds: null,
		petScale: "1",
		outputDir: null,
		waitTimeoutSeconds: 120,
		startupSettleSeconds: 5,
		caseIds: [],
		appExe: null,
		dryRun: false,
	};

	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index];
		if (arg === "--matrix") {
			options.matrix = argv[index + 1];
			index += 1;
		} else if (arg === "--duration-seconds") {
			options.durationSeconds = Number(argv[index + 1]);
			index += 1;
		} else if (arg === "--sample-interval-seconds") {
			options.sampleIntervalSeconds = Number(argv[index + 1]);
			index += 1;
		} else if (arg === "--repeat-runs") {
			options.repeatRuns = Number(argv[index + 1]);
			index += 1;
		} else if (arg === "--repeat-gap-seconds") {
			options.repeatGapSeconds = Number(argv[index + 1]);
			index += 1;
		} else if (arg === "--pet-scale") {
			options.petScale = argv[index + 1];
			index += 1;
		} else if (arg === "--output-dir") {
			options.outputDir = argv[index + 1];
			index += 1;
		} else if (arg === "--wait-timeout-seconds") {
			options.waitTimeoutSeconds = Number(argv[index + 1]);
			index += 1;
		} else if (arg === "--startup-settle-seconds") {
			options.startupSettleSeconds = Number(argv[index + 1]);
			index += 1;
		} else if (arg === "--case-id") {
			options.caseIds.push(argv[index + 1]);
			index += 1;
		} else if (arg === "--app-exe") {
			options.appExe = argv[index + 1];
			index += 1;
		} else if (arg === "--dry-run") {
			options.dryRun = true;
		} else if (arg === "--help" || arg === "-h") {
			printHelp();
			process.exit(0);
		} else {
			throw new Error(`Unknown argument: ${arg}`);
		}
	}

	if (!MATRICES.has(options.matrix)) {
		throw new Error(`Unsupported --matrix: ${options.matrix}`);
	}
	if (isPackagedMatrix(options.matrix) && !options.appExe) {
		throw new Error(`--app-exe is required for --matrix ${options.matrix}`);
	}
	if (!isPackagedMatrix(options.matrix) && options.appExe) {
		throw new Error("--app-exe is only supported for packaged validation matrices");
	}
	assertPositiveIntegerOrNull("duration-seconds", options.durationSeconds);
	assertPositiveInteger("sample-interval-seconds", options.sampleIntervalSeconds);
	assertPositiveIntegerOrNull("repeat-runs", options.repeatRuns);
	assertNonNegativeNumberOrNull("repeat-gap-seconds", options.repeatGapSeconds);
	assertPositiveInteger("wait-timeout-seconds", options.waitTimeoutSeconds);
	assertNonNegativeNumber("startup-settle-seconds", options.startupSettleSeconds);

	return options;
}

function printHelp() {
	console.log(`Usage:
  npm run ops:run-native-renderer-validation -- --matrix smoke --dry-run

Options:
  --matrix smoke|idle-dev|idle-release-dev|packaged-smoke|action-switch-dev|action-soak-dev|flip-parity-dev|flip-parity-release-dev|flip-parity-packaged-smoke
  --duration-seconds 30       Override matrix case duration
  --sample-interval-seconds 1
  --repeat-runs 3             Override matrix case repeat count
  --repeat-gap-seconds 5      Override matrix case repeat gap
  --pet-scale 1
  --output-dir local/performance/visible-pet/native-renderer-validation/<run>
  --wait-timeout-seconds 120
  --startup-settle-seconds 5
  --case-id webview-default-dev  Run only the selected matrix case; repeatable
  --app-exe C:\\Path\\To\\z-pet.exe  Required for packaged-smoke
  --dry-run                   Render the run plan without launching Tauri
`);
}

function isPackagedMatrix(matrix) {
	return matrix === "packaged-smoke" || matrix === "flip-parity-packaged-smoke";
}

function assertPositiveInteger(name, value) {
	if (!Number.isInteger(value) || value <= 0) {
		throw new Error(`Invalid --${name}: ${value}`);
	}
}

function assertPositiveIntegerOrNull(name, value) {
	if (value === null) {
		return;
	}
	assertPositiveInteger(name, value);
}

function assertNonNegativeNumber(name, value) {
	if (!Number.isFinite(value) || value < 0) {
		throw new Error(`Invalid --${name}: ${value}`);
	}
}

function assertNonNegativeNumberOrNull(name, value) {
	if (value === null) {
		return;
	}
	assertNonNegativeNumber(name, value);
}

export function buildValidationCases(options) {
	const cases = VALIDATION_CASES[options.matrix];
	const unknownCaseIds = options.caseIds.filter(
		(caseId) => !cases.some((validationCase) => validationCase.id === caseId),
	);
	if (unknownCaseIds.length > 0) {
		throw new Error(
			`Unknown --case-id for ${options.matrix}: ${unknownCaseIds.join(", ")}`,
		);
	}

	const selectedCaseIds = new Set(options.caseIds);
	return cases
		.filter((validationCase) =>
			selectedCaseIds.size === 0 || selectedCaseIds.has(validationCase.id)
		)
		.map((validationCase) => ({
		...validationCase,
		durationSeconds: options.durationSeconds ?? validationCase.durationSeconds ?? 30,
		sampleIntervalSeconds: options.sampleIntervalSeconds,
		repeatRuns: options.repeatRuns ?? validationCase.repeatRuns ?? 3,
		repeatGapSeconds:
			options.repeatGapSeconds ?? validationCase.repeatGapSeconds ?? 5,
		petScale: options.petScale,
		startupSettleSeconds:
			validationCase.startupSettleSeconds ?? options.startupSettleSeconds,
		launchKind: validationCase.launchKind ?? "tauri-dev",
		tauriDevArgs: validationCase.tauriDevArgs ?? [],
		appExe: options.appExe ? path.resolve(options.appExe) : null,
	}));
}

export function defaultOutputDir(repoRoot, matrix) {
	const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
	return path.join(
		repoRoot,
		"local",
		"performance",
		"visible-pet",
		"native-renderer-validation",
		`${timestamp}-${matrix}`,
	);
}

export function buildMeasureArgs(validationCase, outputFile) {
	return [
		"run",
		"ops:measure-visible-pet-performance",
		"--",
		"--scenario",
		validationCase.scenario,
		"--duration-seconds",
		String(validationCase.durationSeconds),
		"--sample-interval-seconds",
		String(validationCase.sampleIntervalSeconds),
		"--mode",
		validationCase.mode,
		"--renderer-backend",
		validationCase.rendererBackend,
		"--pet-scale",
		validationCase.petScale,
		"--window-size",
		validationCase.windowSize,
		"--idle-experiment",
		validationCase.idleExperiment,
		"--repeat-runs",
		String(validationCase.repeatRuns),
		"--repeat-gap-seconds",
		String(validationCase.repeatGapSeconds),
		"--notes",
		validationCase.notes,
		"--output",
		outputFile,
	];
}

export function calculateMeasureTimeoutMs(validationCase) {
	const samplesPerRun = Math.max(
		1,
		Math.ceil(
			validationCase.durationSeconds / validationCase.sampleIntervalSeconds,
		),
	);
	const perRunSeconds = validationCase.durationSeconds + samplesPerRun * 3 + 180;
	const gapSeconds = validationCase.repeatGapSeconds
		* Math.max(0, validationCase.repeatRuns - 1);
	const reportAndCleanupBudgetSeconds = 180;
	return (
		perRunSeconds * validationCase.repeatRuns
		+ gapSeconds
		+ reportAndCleanupBudgetSeconds
	) * 1000;
}

export function renderRunPlan({
	cases,
	outputDir,
	scriptCommit = "unknown",
	runtimeCommit = scriptCommit,
	appVersion = "unknown",
}) {
	const lines = [
		"# Native Renderer Validation Run Plan",
		"",
		`Output dir: ${outputDir}`,
		`Script commit: ${scriptCommit}`,
		`Runtime commit: ${runtimeCommit}`,
		`App version: ${appVersion}`,
		"",
	];

	for (const validationCase of cases) {
		const outputFile = path.join(outputDir, `${validationCase.id}.md`);
		lines.push(`## ${validationCase.id}`);
		lines.push("");
		lines.push(`- Label: ${validationCase.label}`);
		lines.push(`- Launch kind: ${validationCase.launchKind}`);
		lines.push(`- Run mode: ${validationCase.mode}`);
		lines.push(`- Renderer backend: ${validationCase.rendererBackend}`);
		lines.push(`- Scenario: ${validationCase.scenario}`);
		lines.push(`- Window size: ${validationCase.windowSize}`);
		lines.push(`- Expected window title: ${validationCase.expectedWindowTitle}`);
		if (validationCase.appExe) {
			lines.push(`- App exe: ${validationCase.appExe}`);
			lines.push(`- Expected process path: ${validationCase.appExe}`);
		}
		lines.push(`- Duration: ${validationCase.durationSeconds}s`);
		lines.push(`- Repeat runs: ${validationCase.repeatRuns}`);
		lines.push(`- Startup settle: ${validationCase.startupSettleSeconds}s`);
		lines.push(`- Tauri dev args: ${validationCase.tauriDevArgs.length > 0 ? validationCase.tauriDevArgs.join(" ") : "_none_"}`);
		lines.push("- Environment:");
		for (const [key, value] of Object.entries(validationCase.env)) {
			lines.push(`  - ${key}=${value}`);
		}
		if (Object.keys(validationCase.env).length === 0) {
			lines.push("  - _none_");
		}
		lines.push("- Measure command:");
		lines.push("");
		lines.push("```text");
		lines.push(`npm ${buildMeasureArgs(validationCase, outputFile).join(" ")}`);
		lines.push("```");
		lines.push("");
	}

	return `${lines.join("\n")}\n`;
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

async function getAppVersion(repoRoot) {
	try {
		const tauriConfig = JSON.parse(
			await readFile(path.join(repoRoot, "src-tauri", "tauri.conf.json"), "utf8"),
		);
		if (typeof tauriConfig.version === "string" && tauriConfig.version) {
			return tauriConfig.version;
		}
	} catch {
		// Fall through to package.json.
	}

	try {
		const packageJson = JSON.parse(
			await readFile(path.join(repoRoot, "package.json"), "utf8"),
		);
		return packageJson.version ?? "unknown";
	} catch {
		return "unknown";
	}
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

function npmCommand() {
	return process.platform === "win32" ? "npm.cmd" : "npm";
}

function powershellCommand() {
	return process.platform === "win32" ? "powershell" : "pwsh";
}

function quotePowerShellArg(value) {
	return `'${String(value).replace(/'/g, "''")}'`;
}

function npmPowerShellCommand(args) {
	return `& ${["npm", ...args].map(quotePowerShellArg).join(" ")}`;
}

function assignmentPowerShellCommand(env) {
	return Object.entries(env)
		.map(([key, value]) =>
			`$env:${key}=${quotePowerShellArg(value)};`
		)
		.join(" ");
}

async function wait(milliseconds) {
	await new Promise((resolve) => {
		setTimeout(resolve, milliseconds);
	});
}

function normalizeArray(value) {
	if (!value) {
		return [];
	}

	return Array.isArray(value) ? value : [value];
}

function normalizeWindowsPathForComparison(value) {
	return String(value ?? "").replace(/\//g, "\\").toLocaleLowerCase("en-US");
}

async function readZPetProcesses(repoRoot) {
	if (process.platform !== "win32") {
		return [];
	}

	const escapedRepo = repoRoot.replace(/'/g, "''");
	const command = `
$repo = '${escapedRepo}'
$repo = [System.IO.Path]::GetFullPath($repo).TrimEnd('\\', '/')
$typeName = 'ZPetWindowEnumerator'
if (-not ([System.Management.Automation.PSTypeName]$typeName).Type) {
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class ZPetWindowEnumerator {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")]
  public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")]
  public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")]
  public static extern int GetWindowThreadProcessId(IntPtr hWnd, out int processId);
  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr hWnd);
}
"@
}
$windowsByPid = @{}
[ZPetWindowEnumerator]::EnumWindows({
  param($hWnd, $lParam)
  $pid = 0
  [void][ZPetWindowEnumerator]::GetWindowThreadProcessId($hWnd, [ref]$pid)
  if ($pid -le 0) { return $true }
  $text = New-Object System.Text.StringBuilder 512
  [void][ZPetWindowEnumerator]::GetWindowText($hWnd, $text, $text.Capacity)
  $title = $text.ToString()
  if (-not $windowsByPid.ContainsKey($pid)) {
    $windowsByPid[$pid] = @()
  }
  $windowsByPid[$pid] += [pscustomobject]@{
    Title = $title
    Visible = [ZPetWindowEnumerator]::IsWindowVisible($hWnd)
  }
  return $true
}, [IntPtr]::Zero) | Out-Null
$items = Get-CimInstance Win32_Process | Where-Object {
  $_.Name -eq 'z-pet.exe' -and $_.ExecutablePath -and $_.ExecutablePath.StartsWith($repo, [System.StringComparison]::OrdinalIgnoreCase)
} | ForEach-Object {
  $process = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue
  [pscustomobject]@{
    Id = [int]$_.ProcessId
    MainWindowTitle = if ($process) { $process.MainWindowTitle } else { '' }
    Responding = if ($process) { $process.Responding } else { $null }
    Path = $_.ExecutablePath
    Windows = @($windowsByPid[[int]$_.ProcessId])
  }
}
$items | ConvertTo-Json -Compress
`;
	const result = await execText(powershellCommand(), ["-NoProfile", "-Command", command], {
		timeout: 10_000,
	});
	if (!result.stdout) {
		return [];
	}

	const parsed = JSON.parse(result.stdout);
	return Array.isArray(parsed) ? parsed : [parsed];
}

async function readZPetProcessesByExecutablePath(appExe) {
	if (process.platform !== "win32") {
		return [];
	}

	const escapedAppExe = appExe.replace(/'/g, "''");
	const command = `
$appExe = [System.IO.Path]::GetFullPath('${escapedAppExe}')
$typeName = 'ZPetWindowEnumerator'
if (-not ([System.Management.Automation.PSTypeName]$typeName).Type) {
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class ZPetWindowEnumerator {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")]
  public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")]
  public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")]
  public static extern int GetWindowThreadProcessId(IntPtr hWnd, out int processId);
  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr hWnd);
}
"@
}
$windowsByPid = @{}
[ZPetWindowEnumerator]::EnumWindows({
  param($hWnd, $lParam)
  $pid = 0
  [void][ZPetWindowEnumerator]::GetWindowThreadProcessId($hWnd, [ref]$pid)
  if ($pid -le 0) { return $true }
  $text = New-Object System.Text.StringBuilder 512
  [void][ZPetWindowEnumerator]::GetWindowText($hWnd, $text, $text.Capacity)
  $title = $text.ToString()
  if (-not $windowsByPid.ContainsKey($pid)) {
    $windowsByPid[$pid] = @()
  }
  $windowsByPid[$pid] += [pscustomobject]@{
    Title = $title
    Visible = [ZPetWindowEnumerator]::IsWindowVisible($hWnd)
  }
  return $true
}, [IntPtr]::Zero) | Out-Null
$items = Get-CimInstance Win32_Process | Where-Object {
  $_.ExecutablePath -and [System.String]::Equals(
    [System.IO.Path]::GetFullPath($_.ExecutablePath),
    $appExe,
    [System.StringComparison]::OrdinalIgnoreCase
  )
} | ForEach-Object {
  $process = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue
  [pscustomobject]@{
    Id = [int]$_.ProcessId
    MainWindowTitle = if ($process) { $process.MainWindowTitle } else { '' }
    Responding = if ($process) { $process.Responding } else { $null }
    Path = $_.ExecutablePath
    Windows = @($windowsByPid[[int]$_.ProcessId])
  }
}
$items | ConvertTo-Json -Compress
`;
	const result = await execText(powershellCommand(), ["-NoProfile", "-Command", command], {
		timeout: 10_000,
	});
	if (!result.stdout) {
		return [];
	}

	const parsed = JSON.parse(result.stdout);
	return Array.isArray(parsed) ? parsed : [parsed];
}

async function readAllZPetProcessDiagnostics(repoRoot) {
	if (process.platform !== "win32") {
		return [];
	}

	const escapedRepo = repoRoot.replace(/'/g, "''");
	const command = `
$repo = '${escapedRepo}'
$repo = [System.IO.Path]::GetFullPath($repo).TrimEnd('\\', '/')
Get-CimInstance Win32_Process | Where-Object {
  $_.Name -match '^(z-pet|z_pet|msedgewebview2|dwm)\\.exe$'
} | Select-Object ProcessId, ParentProcessId, Name, ExecutablePath, CommandLine, @{
  Name='InRepo';
  Expression={ $_.ExecutablePath -and $_.ExecutablePath.StartsWith($repo, [System.StringComparison]::OrdinalIgnoreCase) }
} | ConvertTo-Json -Compress
`;
	const result = await execText(powershellCommand(), ["-NoProfile", "-Command", command], {
		timeout: 10_000,
	});
	if (!result.stdout) {
		return [];
	}

	const parsed = JSON.parse(result.stdout);
	return Array.isArray(parsed) ? parsed : [parsed];
}

async function waitForWindow({
	repoRoot,
	expectedWindowTitle,
	timeoutSeconds,
	appExe = null,
}) {
	const deadline = Date.now() + timeoutSeconds * 1000;
	while (Date.now() < deadline) {
		const processes = appExe
			? await readZPetProcessesByExecutablePath(appExe)
			: await readZPetProcesses(repoRoot);
		const match = findMatchingWindowProcess(processes, expectedWindowTitle);
		if (match) {
			return match;
		}
		await wait(2000);
	}

	const processes = appExe
		? await readZPetProcessesByExecutablePath(appExe)
		: await readZPetProcesses(repoRoot);
	const diagnostics = await readAllZPetProcessDiagnostics(repoRoot);
	throw new Error(
		`Timed out waiting for z-pet window "${expectedWindowTitle}". Current z-pet windows: ${JSON.stringify(processes)}. Process diagnostics: ${JSON.stringify(diagnostics)}`,
	);
}

export function findMatchingWindowProcess(processes, expectedWindowTitle) {
	return processes.find((processInfo) =>
		String(processInfo.MainWindowTitle ?? "").includes(expectedWindowTitle) ||
		normalizeArray(processInfo.Windows).some((windowInfo) =>
			String(windowInfo?.Title ?? "").includes(expectedWindowTitle)
		)
	);
}

async function stopProcessTree(pid) {
	if (!pid) {
		return;
	}

	if (process.platform === "win32") {
		await execFileAsync("taskkill", ["/PID", String(pid), "/T", "/F"], {
			encoding: "utf8",
			timeout: 20_000,
		}).catch(() => {});
		return;
	}

	try {
		process.kill(pid, "SIGTERM");
	} catch {
		// Already exited.
	}
}

async function stopRepoZPetProcesses(repoRoot) {
	if (process.platform !== "win32") {
		return;
	}

	const escapedRepo = repoRoot.replace(/'/g, "''");
	const command = `
$repo = '${escapedRepo}'
$repo = [System.IO.Path]::GetFullPath($repo).TrimEnd('\\', '/')
Get-Process -Name z-pet -ErrorAction SilentlyContinue | Where-Object {
  $_.Path -and $_.Path.StartsWith($repo, [System.StringComparison]::OrdinalIgnoreCase)
} | Stop-Process -Force
`;
	await execFileAsync(powershellCommand(), ["-NoProfile", "-Command", command], {
		encoding: "utf8",
		timeout: 20_000,
	}).catch(() => {});
}

async function startTauriDevViaPowerShell({
	repoRoot,
	env,
	tauriDevArgs,
	stdoutPath,
	stderrPath,
}) {
	const command = `${assignmentPowerShellCommand(env)} ${npmPowerShellCommand([
		"run",
		"tauri",
		"dev",
		...(tauriDevArgs.length > 0 ? ["--", ...tauriDevArgs] : []),
	])}`;
	const script = `
$ErrorActionPreference = 'Stop'
$process = Start-Process -FilePath ${quotePowerShellArg(powershellCommand())} -ArgumentList @(
  '-NoProfile',
  '-ExecutionPolicy',
  'Bypass',
  '-Command',
  ${quotePowerShellArg(command)}
) -WorkingDirectory ${quotePowerShellArg(repoRoot)} -RedirectStandardOutput ${quotePowerShellArg(stdoutPath)} -RedirectStandardError ${quotePowerShellArg(stderrPath)} -WindowStyle Hidden -PassThru
$process.Id
`;
	const result = await execText(powershellCommand(), [
		"-NoProfile",
		"-ExecutionPolicy",
		"Bypass",
		"-Command",
		script,
	], {
		timeout: 20_000,
	});
	const pid = Number(result.stdout.trim().split(/\s+/).pop());
	if (!Number.isInteger(pid) || pid <= 0) {
		throw new Error(`Failed to start Tauri dev process: ${result.stdout}`);
	}
	return pid;
}

async function startPackagedAppViaPowerShell({
	appExe,
	stdoutPath,
	stderrPath,
}) {
	const workingDirectory = path.dirname(appExe);
	const script = `
$ErrorActionPreference = 'Stop'
$process = Start-Process -FilePath ${quotePowerShellArg(appExe)} -WorkingDirectory ${quotePowerShellArg(workingDirectory)} -RedirectStandardOutput ${quotePowerShellArg(stdoutPath)} -RedirectStandardError ${quotePowerShellArg(stderrPath)} -PassThru
$process.Id
`;
	const result = await execText(powershellCommand(), [
		"-NoProfile",
		"-ExecutionPolicy",
		"Bypass",
		"-Command",
		script,
	], {
		timeout: 20_000,
	});
	const pid = Number(result.stdout.trim().split(/\s+/).pop());
	if (!Number.isInteger(pid) || pid <= 0) {
		throw new Error(`Failed to start packaged app process: ${result.stdout}`);
	}
	return pid;
}

async function runValidationCase({ validationCase, repoRoot, outputDir, options }) {
	const caseDir = path.join(outputDir, validationCase.id);
	await mkdir(caseDir, { recursive: true });
	const launchLogPrefix = validationCase.launchKind === "packaged-app"
		? "packaged-app"
		: "tauri-dev";
	const stdoutPath = path.join(caseDir, `${launchLogPrefix}.out.log`);
	const stderrPath = path.join(caseDir, `${launchLogPrefix}.err.log`);
	let childPid = null;

	try {
		if (validationCase.launchKind === "packaged-app") {
			childPid = await startPackagedAppViaPowerShell({
				appExe: validationCase.appExe,
				stdoutPath,
				stderrPath,
			});
		} else {
			childPid = await startTauriDevViaPowerShell({
				repoRoot,
				env: validationCase.env,
				tauriDevArgs: validationCase.tauriDevArgs,
				stdoutPath,
				stderrPath,
			});
		}
		await writeFile(path.join(caseDir, `${launchLogPrefix}.pid`), String(childPid), "utf8");

		const windowInfo = await waitForWindow({
			repoRoot,
			expectedWindowTitle: validationCase.expectedWindowTitle,
			timeoutSeconds: options.waitTimeoutSeconds,
			appExe: validationCase.appExe,
		});
		if (
			validationCase.appExe
			&& normalizeWindowsPathForComparison(windowInfo.Path)
				!== normalizeWindowsPathForComparison(validationCase.appExe)
		) {
			throw new Error(
				`Packaged app window matched unexpected process path: ${windowInfo.Path}`,
			);
		}
		await writeFile(
			path.join(caseDir, "window.json"),
			`${JSON.stringify(windowInfo, null, 2)}\n`,
			"utf8",
		);
		if (validationCase.startupSettleSeconds > 0) {
			await wait(validationCase.startupSettleSeconds * 1000);
		}

		const outputFile = path.join(outputDir, `${validationCase.id}.md`);
		await execFileAsync(powershellCommand(), [
			"-NoProfile",
			"-ExecutionPolicy",
			"Bypass",
			"-Command",
			npmPowerShellCommand(buildMeasureArgs(validationCase, outputFile)),
		], {
			cwd: repoRoot,
			encoding: "utf8",
			maxBuffer: 50 * 1024 * 1024,
			timeout: calculateMeasureTimeoutMs(validationCase),
		});
	} finally {
		await stopProcessTree(childPid);
		if (validationCase.launchKind !== "packaged-app") {
			await stopRepoZPetProcesses(repoRoot);
		}
	}
}

async function main() {
	const options = parseArgs(process.argv.slice(2));
	const repoRoot = await getRepoRoot();
	const outputDir = path.resolve(
		repoRoot,
		options.outputDir ?? defaultOutputDir(repoRoot, options.matrix),
	);
	const cases = buildValidationCases(options);
	const scriptCommit = await getGitCommit(repoRoot);
	const appVersion = await getAppVersion(repoRoot);
	const plan = renderRunPlan({
		cases,
		outputDir,
		scriptCommit,
		runtimeCommit: scriptCommit,
		appVersion,
	});

	await mkdir(outputDir, { recursive: true });
	await writeFile(path.join(outputDir, "RUN_PLAN.md"), plan, "utf8");
	console.log(plan);

	if (options.dryRun) {
		console.log(`Dry run wrote plan: ${path.join(outputDir, "RUN_PLAN.md")}`);
		return;
	}

	if (process.platform !== "win32") {
		throw new Error("Native renderer validation runner is currently Windows-only.");
	}

	for (const validationCase of cases) {
		console.log(`Running ${validationCase.id}...`);
		await runValidationCase({ validationCase, repoRoot, outputDir, options });
	}

	console.log(`Wrote native renderer validation reports under: ${outputDir}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main().catch((error) => {
		console.error(error);
		process.exitCode = 1;
	});
}
