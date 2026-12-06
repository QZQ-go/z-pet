#!/usr/bin/env node
// ZP-2026-0129：已安装 Windows x64 验收包内的真实 provider 验收。
//
// 与 `ops/run-pi-responses-webview-e2e.mjs`（loopback fixture，debug 构建）互补：
// 本入口在**隔离验收身份**下把真实 OpenCode Go 订阅端点接到生产设置面板与生产
// 聊天窗口，验证 probe / 聊天 / 自动标题三条真实路线都经过同一个 Pi 执行层。
//
// 边界：
// - 只接受隔离验收身份（默认 CI 验收包 `com.qzq.zpet.ci`）；正式发行身份被应用
//   侧的 `should_run_ai_persistence_e2e` 拒绝，本脚本也会提前拒绝。
// - 凭据只写入隔离 HOME 的本机凭据文件，WebView 不读回明文；报告与日志不含密钥。
// - 真实请求固定为三次（16-token probe、一次聊天、一次自动标题），不重试、不重放。
// - 数据目录优先使用隔离 HOME；若平台 Known Folders 忽略覆盖，则回落到真实
//   AppData 下的验收身份目录，并在结束时清理，同时断言正式身份目录未被写入。
//
// 用法：
//   node ops/run-pi-live-webview-e2e.mjs --bundle-dir <nsis dir> --key-file <path>
//   node ops/run-pi-live-webview-e2e.mjs --exe <installed exe> --key-file <path>
//   Get-Content key.txt -Raw | node ops/run-pi-live-webview-e2e.mjs --exe <exe>
//   node ops/run-pi-live-webview-e2e.mjs --authoring --exe <exe> --key-file <path> --model <vision+tools model> --base-url <HTTPS endpoint>

import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { arch, homedir, platform, release, tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createE2eCapabilityOverlay } from "./e2e-capability-overlay.mjs";
import { parsePiResponsesResult } from "./run-pi-responses-webview-e2e.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const RESULT_PREFIX = "ZPET_E2E_RESULT:";
const RUN_TIMEOUT_MS = 240_000;
const MEMORY_RUN_TIMEOUT_MS = 15 * 60_000;
const BUILD_TIMEOUT_MS = 30 * 60_000;
const INSTALL_TIMEOUT_MS = 300_000;
const LOG_LIMIT_BYTES = 16 * 1024 * 1024;
const DEFAULT_IDENTIFIER = "com.qzq.zpet.ci";
const DEFAULT_MODEL = "kimi-k3";
const DEFAULT_BASE_URL = "https://opencode.ai/inference/go/openai/v1";
const ACCEPTANCE_CREDENTIAL_REF = "ai-connection:pi-live-acceptance";
const PRODUCTION_IDENTIFIERS = ["com.qzq.zpet", "com.qzq.zpet.dev"];
export const PI_LIVE_WEBVIEW_ACTIONS = ["pi-live-save", "pi-live-run", "pi-live-reopen"];
/** 真实请求恰好三次：一次连接 probe（16-token）、一次聊天、一次自动标题。 */
export const PI_LIVE_EXPECTED_REQUESTS = { probe: 1, chat: 1, title: 1 };

export function validatePiLiveAcceptanceTarget(options) {
	if (options.memory && options.authoring) throw new Error("choose memory or authoring acceptance");
	if (options.baseURL === DEFAULT_BASE_URL) return { servicePresetId: 'opencode-go', apiFormat: 'openai-chat-completions' };
	if (options.memory || options.authoring) {
		try {
			const explicit = new URL(options.baseURL);
			if (explicit.protocol === 'https:' && !explicit.username && !explicit.password && !explicit.search && !explicit.hash) {
				return { servicePresetId: 'custom-openai-compatible', apiFormat: 'openai-chat-completions' };
			}
		} catch { /* Fail closed below. */ }
	}
	throw new Error('Pi live acceptance requires an explicitly supported endpoint');
}

function log(message) { console.log(`[pi-live-webview-e2e] ${message}`); }
function check(id, ok, expected, actual) { return { id, ok, ...(expected === undefined ? {} : { expected }), ...(actual === undefined ? {} : { actual }) }; }
function sha256(file) { return createHash("sha256").update(readFileSync(file)).digest("hex"); }

/** 验收身份 + 生产设置面板 / 生产聊天窗口所需的额外授权；只在验收包构建期使用。 */
export function createPiLiveAcceptanceOverlay(capabilitiesDirectory, identifier) {
	const overlay = createE2eCapabilityOverlay({ capabilitiesDirectory, identifier });
	overlay.app.security.capabilities.push({
		identifier: "pi-live-acceptance",
		local: true,
		windows: ["main", "pet-chat", "pet-quick-input"],
		permissions: [
			"core:path:allow-resolve-directory",
		],
	});
	return overlay;
}

/** 验收包配置 = CI 身份配置 + 验收授权覆盖（生产配置文件不被改写）。 */
export function mergePiLiveAcceptanceConfig(ciConfig, overlay) {
	return { ...ciConfig, ...overlay, app: { ...(ciConfig.app ?? {}), ...(overlay.app ?? {}) } };
}

/** 隔离本机凭据文件的写入格式与宿主 `AiLocalCredentialsFile` 一致。 */
export function createIsolatedCredentialsFile(credentialRef, key) {
	return `${JSON.stringify({ version: 1, providers: { [credentialRef]: { type: "apiKey", value: key } } }, null, 2)}\n`;
}

export function validateAcceptanceKey(key) {
	const trimmed = String(key ?? "").trim();
	if (!/^[A-Za-z0-9._-]{16,256}$/.test(trimmed)) throw new Error("live acceptance requires an explicit provider key");
	return trimmed;
}

/**
 * Release 构建按产品边界禁止正文采集，wire 级明细因此不可用。安装包验收改读本机
 * 低敏诊断库的原生请求生命周期：连接 probe 摘要 + 每个 chat / title 请求的阶段与
 * 终态。正文、密钥与凭据值都不在其中。
 */
export function readLiveAcceptanceDiagnostics(databasePath) {
	const database = new DatabaseSync(databasePath, { readOnly: true });
	try {
		const rows = database.prepare("SELECT category, payload_json FROM diagnostic_events WHERE category LIKE 'ai-%' ORDER BY rowid").all();
		const groups = new Map();
		const connectionTests = [];
		let contentCaptureEnabled = false;
		for (const row of rows) {
			let payload;
			try { payload = JSON.parse(row.payload_json); } catch { continue; }
			if (row.category === "ai-connection-test") { connectionTests.push(payload); continue; }
			if (row.category !== "ai-chat-request") continue;
			if (payload.contentCapture === true) contentCaptureEnabled = true;
			const requestId = payload.requestId ?? "unknown";
			const group = groups.get(requestId) ?? {
				requestId, messageId: payload.messageId ?? null, providerId: payload.providerId ?? null,
				modelId: payload.modelId ?? null, backends: [], stages: [], outcomes: [],
			};
			if (payload.backend) group.backends.push(payload.backend);
			if (payload.stage) group.stages.push(payload.stage);
			if (payload.outcome) group.outcomes.push(payload.outcome);
			groups.set(requestId, group);
		}
		const requests = [...groups.values()].map((group) => ({
			...group,
			backends: [...new Set(group.backends)],
			terminalCount: group.stages.filter((stage) => stage === "request-end").length,
			outcome: group.outcomes.at(-1) ?? null,
		}));
		return { requests, connectionTests, contentCaptureEnabled };
	} finally {
		database.close();
	}
}

export function createPiLiveDiagnosticChecks(diagnostics, expected) {
	// 连接 probe 走 operation worker（无消息 id），聊天与自动标题是 chat 请求
	// （自动标题的 messageId 固定为 title-task）。
	const probeRequests = diagnostics.requests.filter((request) => !request.messageId);
	const titleRequests = diagnostics.requests.filter((request) => request.messageId === "title-task");
	const chatRequests = diagnostics.requests.filter((request) => Boolean(request.messageId) && request.messageId !== "title-task");
	const connectionTest = diagnostics.connectionTests.at(-1);
	const checks = [
		check("diagnostics:single-connection-probe", diagnostics.connectionTests.length === expected.probe, expected.probe, diagnostics.connectionTests.length),
		check("diagnostics:connection-probe-succeeded", expected.probe === 0 || connectionTest?.result === "success" && !connectionTest?.errorKind,
			"success", `${connectionTest?.result ?? "missing"}:${connectionTest?.errorKind ?? "none"}`),
		check("diagnostics:connection-probe-preset-and-endpoint", expected.probe === 0 || connectionTest?.servicePresetId === "opencode-go"
			&& connectionTest?.endpointKind === "chat-completions" && connectionTest?.apiFormat === "openai-chat-completions",
		true, `${connectionTest?.servicePresetId ?? "missing"}:${connectionTest?.endpointKind ?? "missing"}`),
		check("diagnostics:exact-probe-request-count", probeRequests.length === expected.probe, expected.probe, probeRequests.length),
		check("diagnostics:exact-chat-request-count", chatRequests.length === expected.chat, expected.chat, chatRequests.length),
		check("diagnostics:exact-title-request-count", titleRequests.length === expected.title, expected.title, titleRequests.length),
		check("diagnostics:pi-only-backend", diagnostics.requests.length > 0
			&& diagnostics.requests.every((request) => request.backends.length > 0 && request.backends.every((backend) => backend === "pi")),
		true, diagnostics.requests.map((request) => request.backends.join("+")).join(",")),
		check("diagnostics:all-requests-completed-once", diagnostics.requests.length > 0
			&& diagnostics.requests.every((request) => request.outcome === "completed" && request.terminalCount === 1),
		true, diagnostics.requests.map((request) => `${request.outcome}:${request.terminalCount}`).join(",")),
		check("diagnostics:release-content-capture-disabled", diagnostics.contentCaptureEnabled === false, false, diagnostics.contentCaptureEnabled),
	];
	for (const [label, requests, requiredStages] of [
		["probe", probeRequests, ["request-start", "backend-selected", "operation-start", "operation-end", "request-end"]],
		["chat", chatRequests, ["request-start", "backend-selected", "worker-started", "completed", "request-end"]],
		["title", titleRequests, ["request-start", "backend-selected", "worker-started", "completed", "request-end"]],
	]) {
    if (requests.length === 0 && expected[label] === 0) continue;
		checks.push(check(`diagnostics:${label}-request-identity`, requests.length > 0 && requests.every((request) =>
			request.modelId === expected.model && request.providerId === "openai-compatible"), true,
		requests.map((request) => `${request.providerId ?? "missing"}/${request.modelId ?? "missing"}`).join(",")));
		checks.push(check(`diagnostics:${label}-worker-lifecycle`, requests.length > 0 && requests.every((request) =>
			requiredStages.every((stage) => request.stages.includes(stage))), true,
		requests.map((request) => request.stages.join(">")).join(" | ")));
	}
	return checks;
}

/** 随包 Pi 资源目录：macOS 在 `.app` 包内，Windows 在可执行文件旁。 */
export function resolvePiArtifactDirectory(exe) {
	const directory = dirname(exe);
	return platform() === "darwin" ? resolve(directory, "..", "Resources", "pi") : join(directory, "pi");
}

/**
 * 生产身份数据目录的轻量状态。macOS 的隔离 HOME 只覆盖 `$HOME`，没有 Windows
 * 那样的第二候选路径，因此验收还要证明真实用户数据在这次运行里没有被写入。
 */
export function snapshotIdentityDirectory(directory) {
	if (!existsSync(directory)) return { exists: false, files: 0, bytes: 0, newestMtimeMs: 0 };
	let files = 0, bytes = 0, newestMtimeMs = 0;
	const walk = (current, depth) => {
		if (depth > 12) return;
		for (const entry of readdirSync(current, { withFileTypes: true })) {
			const path = join(current, entry.name);
			if (entry.isDirectory()) walk(path, depth + 1);
			else if (entry.isFile()) {
				const stat = statSync(path);
				files += 1; bytes += stat.size; newestMtimeMs = Math.max(newestMtimeMs, stat.mtimeMs);
			}
		}
	};
	walk(directory, 0);
	return { exists: true, files, bytes, newestMtimeMs: Math.round(newestMtimeMs) };
}

/** 密钥泄漏扫描：隔离数据与报告里除预置凭据文件外不得出现真实 key。 */
export function scanPiLiveSecrets(root, secret, excludedFile, platformArtifactPrefixes = []) {
	let scannedFiles = 0, scannedBytes = 0;
	const leakedPaths = [], unreadablePaths = [], platformArtifacts = [];
	function walk(directory, depth) {
		if (depth > 20) { unreadablePaths.push(directory); return; }
		for (const entry of readdirSync(directory, { withFileTypes: true })) {
			const path = join(directory, entry.name);
			if (path === excludedFile) continue;
			const relativePath = path.slice(root.length + 1).split("\\").join("/");
			if (platformArtifactPrefixes.some((prefix) => relativePath === prefix || relativePath.startsWith(`${prefix}/`))) {
				platformArtifacts.push(relativePath);
				continue;
			}
			if (entry.isDirectory()) walk(path, depth + 1);
			else if (entry.isFile()) {
				try {
					const size = statSync(path).size;
					if (scannedFiles >= 10_000 || size > 32 * 1024 * 1024 || scannedBytes + size > 256 * 1024 * 1024) throw new Error("scan limit");
					const bytes = readFileSync(path); scannedFiles++; scannedBytes += bytes.length;
					if (bytes.includes(secret)) leakedPaths.push(relativePath);
				} catch { unreadablePaths.push(relativePath); }
			} else if (entry.isSymbolicLink()) unreadablePaths.push(relativePath);
		}
	}
	try { if (existsSync(root)) walk(root, 0); } catch { unreadablePaths.push("[directory-read-failed]"); }
	return { scannedFiles, scannedBytes, leakedPaths, unreadablePaths, platformArtifacts, complete: unreadablePaths.length === 0 };
}

function runProcess(command, args, { env, timeoutMs, cwd = REPO_ROOT, windowsVerbatimArguments = false }) {
	return new Promise((resolveRun) => {
		const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, windowsVerbatimArguments });
		let stdout = "", stderr = "", bytes = 0, overflow = false, timedOut = false, spawnError = false;
		const kill = () => {
			if (platform() === "win32" && child.pid) {
				try { execFileSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }); } catch {}
				return;
			}
			try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
		};
		const timer = setTimeout(() => { timedOut = true; kill(); }, timeoutMs);
		const capture = (target, chunk) => {
			bytes += chunk.length; if (bytes > LOG_LIMIT_BYTES) { overflow = true; return; }
			if (target === "stdout") stdout += chunk; else stderr += chunk;
		};
		child.stdout.on("data", (chunk) => capture("stdout", chunk));
		child.stderr.on("data", (chunk) => capture("stderr", chunk));
		child.on("error", () => { spawnError = true; });
		child.on("close", (exitCode, signal) => { clearTimeout(timer); resolveRun({ stdout, stderr, exitCode, signal, timedOut, overflow, spawnError }); });
	});
}

async function readStdin() {
	if (process.stdin.isTTY) return "";
	const chunks = [];
	for await (const chunk of process.stdin) chunks.push(chunk);
	return Buffer.concat(chunks).toString("utf8");
}

export function parseArguments(argv) {
	const options = { identifier: DEFAULT_IDENTIFIER, model: DEFAULT_MODEL, baseURL: DEFAULT_BASE_URL, keepIsolated: false, memory: false, authoring: false };
	for (let index = 0; index < argv.length; index += 1) {
		const name = argv[index];
		if (name === "--memory") { options.memory = true; continue; }
		if (name === "--authoring") { options.authoring = true; continue; }
		if (name === "--keep-isolated") { options.keepIsolated = true; continue; }
		const value = argv[index + 1];
		if (!value) throw new Error(`missing value for ${name}`);
		index += 1;
		if (name === "--exe") options.exe = resolve(value);
		else if (name === "--bundle-dir") options.bundleDir = resolve(value);
		else if (name === "--key-file") options.keyFile = resolve(value);
		else if (name === "--emit-config") options.emitConfig = resolve(value);
		else if (name === "--identifier") options.identifier = value;
		else if (name === "--model") options.model = value;
		else if (name === "--base-url") options.baseURL = value;
		else throw new Error(`unknown argument ${name}`);
	}
	if (options.memory && options.authoring) throw new Error("choose memory or authoring acceptance");
	if (!options.exe && !options.bundleDir && !options.emitConfig) throw new Error("--exe, --bundle-dir or --emit-config is required");
	return options;
}

/** 验收包配置：CI 身份 + 验收授权，供 `tauri build --config` 使用。 */
export function writePiLiveAcceptanceConfig(path, identifier) {
	const ciConfig = JSON.parse(readFileSync(join(REPO_ROOT, "ops", "pi", "tauri.windows-ci.conf.json"), "utf8"));
	const merged = mergePiLiveAcceptanceConfig(ciConfig, createPiLiveAcceptanceOverlay(join(REPO_ROOT, "src-tauri", "capabilities"), identifier));
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, `${JSON.stringify(merged, null, 2)}\n`);
	return merged;
}

export async function main() {
	const options = parseArguments(process.argv.slice(2));
	if (options.emitConfig) {
		writePiLiveAcceptanceConfig(options.emitConfig, options.identifier);
		log(`acceptance build config written to ${options.emitConfig}`);
		return { report: null, reportDir: null };
	}
	if (!((platform() === "darwin" && arch() === "arm64") || (platform() === "win32" && arch() === "x64"))) {
		throw new Error("Pi live WebView acceptance requires macOS Apple Silicon or Windows x64");
	}
	const target = validatePiLiveAcceptanceTarget(options);
	if (PRODUCTION_IDENTIFIERS.includes(options.identifier)) {
		throw new Error("Pi live acceptance must not run against a production identity");
	}
	const key = validateAcceptanceKey(options.keyFile ? readFileSync(options.keyFile, "utf8") : await readStdin());
	const stamp = Date.now().toString();
	// macOS tmpdir uses /var -> /private/var. Give strict no-symlink memory IO
	// the canonical harness-owned HOME rather than a system path alias.
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zpet-pi-live-")));
	const home = join(root, "home");
	const reportDir = join(REPO_ROOT, "local", "e2e", "pi-live-webview", stamp);
	mkdirSync(home, { recursive: true });
	mkdirSync(reportDir, { recursive: true });
	const report = {
		schema: "zpet-pi-live-webview-e2e/1",
		meta: {
			generatedAt: new Date().toISOString(), identifier: options.identifier, model: options.model, baseURL: options.baseURL, ...target,
			platform: platform(), arch: arch(), release: release(), node: process.version, renderer: "WebView", backend: "pi",
			liveProvider: true, credentialSource: "pre-seeded isolated credential file",
		},
		outcome: "fail", actions: [], checks: [], coverage: {
			notCovered: ["DComp, Linux or Windows ARM64", "Official Anthropic account endpoint (deferred)", "Release updater / Authenticode signing"],
		},
	};
	try {
		report.meta.commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPO_ROOT, encoding: "utf8" }).trim();
		report.meta.workingTreeDirty = Boolean(execFileSync("git", ["status", "--porcelain"], { cwd: REPO_ROOT, encoding: "utf8" }).trim());
	} catch { report.meta.commit = "unavailable"; }
	const cargoBin = join(homedir(), ".cargo", "bin");
	const buildEnv = { ...process.env, PATH: [dirname(process.execPath), cargoBin, process.env.PATH].filter(Boolean).join(delimiter), VITE_ZPET_NATIVE_SURFACE_SPIKE: "", VITE_ZPET_DCOMP_PERSIST: "", VITE_ZPET_DCOMP_FLIP_SMOKE: "" };
	let installed = false;
	let exe = options.exe;
	let installDir;
	let sandboxProfileDirectories = [];
	// WKWebView keeps website data under the real home regardless of HOME; a localStorage entry
	// left by an earlier acceptance would fail the view's no-replay check. Acceptance identities only.
	const macWebViewStores = platform() === "darwin"
		? ["WebKit", "Caches"].map((folder) => join(homedir(), "Library", folder, options.identifier))
		: [];
	try {
		for (const directory of macWebViewStores) rmSync(directory, { recursive: true, force: true });
		if (platform() === "win32") {
			for (const directory of [join(home, "AppData", "Local"), join(home, "AppData", "Roaming"), join(home, "webview2")]) mkdirSync(directory, { recursive: true });
		}
		if (!exe) {
			if (platform() !== "win32") throw new Error("--bundle-dir installation is Windows-only");
			const ciConfigPath = join(REPO_ROOT, "ops", "pi", "tauri.windows-ci.conf.json");
			const ciConfig = JSON.parse(readFileSync(ciConfigPath, "utf8"));
			const setup = readdirSync(options.bundleDir).filter((name) => name.startsWith(`${ciConfig.productName}_`) && name.endsWith("-setup.exe"));
			if (setup.length !== 1) throw new Error("build exactly one z-pet-ci NSIS installer with ops/pi/tauri.windows-ci.conf.json first");
			installDir = join(root, "installed app");
			sandboxProfileDirectories = await inspectCiProfile();
			const install = await runProcess(join(options.bundleDir, setup[0]), ["/S", "/NS", `/D=${installDir}`], { env: buildEnv, timeoutMs: INSTALL_TIMEOUT_MS, windowsVerbatimArguments: true });
			installed = true;
			exe = join(installDir, `${ciConfig.mainBinaryName}.exe`);
			report.checks.push(check("install:nsis-silent-install", install.exitCode === 0 && existsSync(exe), 0, install.exitCode));
			if (!report.checks.at(-1).ok) throw new Error("live-acceptance-install-failed");
		}
		report.meta.exe = exe;
		report.meta.exeSha256 = sha256(exe);
		report.meta.piArtifactSha256 = Object.fromEntries(["worker.mjs", "probe-worker.mjs", "auth-status-worker.mjs", "runtime-manifest.json"].flatMap((name) => {
			const file = join(resolvePiArtifactDirectory(exe), name);
			return existsSync(file) ? [[name, sha256(file)]] : [];
		}));
		const credentialsFile = join(home, ".zpet", "credentials.json");
		mkdirSync(dirname(credentialsFile), { recursive: true });
		writeFileSync(credentialsFile, createIsolatedCredentialsFile(ACCEPTANCE_CREDENTIAL_REF, key), { mode: 0o600 });
		// macOS 的隔离 HOME 没有第二候选路径，因此额外用运行前后的状态快照证明
		// 真实用户数据目录没有被这次验收写入。
		const productionIdentities = platform() === "darwin"
			? PRODUCTION_IDENTIFIERS.map((identifier) => ({
				identifier, directory: join(homedir(), "Library", "Application Support", identifier),
			})).map((entry) => ({ ...entry, before: snapshotIdentityDirectory(entry.directory) }))
			: [];
		for (const action of PI_LIVE_WEBVIEW_ACTIONS) {
			log(`running ${action}`);
			const resultFile = join(reportDir, `${action}.result.json`);
			const run = await runProcess(exe, [], {
				env: buildEnvironment(home, action, resultFile, options, key),
				timeoutMs: options.memory || options.authoring ? MEMORY_RUN_TIMEOUT_MS : RUN_TIMEOUT_MS,
				cwd: root,
			});
			const parsed = parsePiResponsesResult(run.stdout, action, resultFile);
			const actionChecks = [
				check("process:clean-exit", run.exitCode === 0 && !run.timedOut && !run.spawnError, 0, run.exitCode),
				check("process:complete-logs", !run.overflow, false, run.overflow),
				check("secret:absent-from-app-output", !run.stdout.includes(key) && !run.stderr.includes(key), true),
				...parsed.checks,
			];
			writeFileSync(join(reportDir, `${action}.stdout.log`), run.stdout.replaceAll(key, "[redacted]"));
			writeFileSync(join(reportDir, `${action}.stderr.log`), run.stderr.replaceAll(key, "[redacted]"));
			report.actions.push({ action, result: parsed.result, checks: actionChecks });
			log(`${action}: ${actionChecks.every((entry) => entry.ok) ? "pass" : "fail"}`);
			if (actionChecks.some((entry) => !entry.ok)) break;
		}
		report.checks.push(check("actions:all-completed", report.actions.length === PI_LIVE_WEBVIEW_ACTIONS.length, PI_LIVE_WEBVIEW_ACTIONS.length, report.actions.length));
		if (productionIdentities.length > 0) {
			for (const entry of productionIdentities) entry.after = snapshotIdentityDirectory(entry.directory);
			report.productionIdentityState = productionIdentities.map(({ identifier, before, after }) => ({ identifier, before, after }));
			report.checks.push(check("storage:production-identity-unmodified", productionIdentities.every(({ before, after }) =>
				before.exists === after.exists && before.files === after.files && before.bytes === after.bytes
				&& before.newestMtimeMs === after.newestMtimeMs), true,
			report.productionIdentityState.map(({ identifier, before, after }) => `${identifier}:${before.files}->${after.files}`).join(",")));
		}
		const appData = resolveAppData(home, options.identifier);
		report.meta.appData = { local: appData.local, roaming: appData.roaming, source: appData.source };
		report.checks.push(check("storage:acceptance-identity-data-present", existsSync(appData.local) || existsSync(appData.roaming), true));
		report.checks.push(check("storage:production-identity-untouched", PRODUCTION_IDENTIFIERS.every((identifier) =>
			![appData.localRoot, appData.roamingRoot].some((root) => existsSync(join(root, identifier)))), true,
			PRODUCTION_IDENTIFIERS.filter((identifier) => [appData.localRoot, appData.roamingRoot].some((root) => existsSync(join(root, identifier)))).join(",")));
		const diagnosticsDatabase = join(appData.local, "diagnostics", "diagnostics.sqlite");
		report.checks.push(check("storage:low-sensitivity-diagnostics-present", existsSync(diagnosticsDatabase), true));
		report.diagnostics = readLiveAcceptanceDiagnostics(diagnosticsDatabase);
		report.checks.push(...createPiLiveDiagnosticChecks(report.diagnostics, { ...(options.authoring ? { probe: 0, chat: 1, title: 0 } : options.memory ? { probe: 0, chat: 8, title: 2 } : PI_LIVE_EXPECTED_REQUESTS), model: options.model }));
        if (options.memory) {
            const suiteId = report.actions.find((entry) => entry.action === "pi-live-run")?.result?.facts?.suiteId;
            const contentPath = typeof suiteId === "string" ? join(appData.roaming, "assistant", createHash("sha256").update(suiteId).digest("hex"), "context", "MEMORY.md") : "";
            const content = contentPath && existsSync(contentPath) ? readFileSync(contentPath, "utf8") : "";
            report.checks.push(check("memory:disk-retains-corrected-and-image-facts", content.includes("合成M0130-晨雾茶") && content.includes("合成I0130-星灯"), true),
                check("memory:disk-excludes-forgotten-and-superseded-facts", !content.includes("合成M0130-海蓝茶") && !content.includes("合成N0130-陶瓷杯"), true));
            report.memory = { mode: "synthetic-live-provider", suiteId, contentSha256: createHash("sha256").update(content).digest("hex"), used: Array.from(content).length };
        }
		report.secretScan = {
			isolatedHome: scanPiLiveSecrets(home, key, credentialsFile, platform() === "win32" ? ["webview2", "AppData/Local/Microsoft"] : []),
			appData: scanPiLiveSecrets(appData.local, key, undefined, platform() === "win32" ? ["Microsoft"] : []),
			report: scanPiLiveSecrets(reportDir, key, undefined, []),
		};
		const scans = Object.values(report.secretScan);
		report.checks.push(check("secret:fully-scanned", scans.every((scan) => scan.complete), true),
			check("secret:absent-outside-seeded-credential", scans.every((scan) => scan.leakedPaths.length === 0), 0,
				scans.flatMap((scan) => scan.leakedPaths).length));
		report.checks.push(check("secret:absent-from-report", !JSON.stringify(report).includes(key), true));
	} catch (error) {
		report.error = String(error instanceof Error ? error.message : "runner-failed").slice(0, 1000);
		report.checks.push(check("runner:no-exception", false));
	} finally {
		if (installed && installDir) {
			try {
				await uninstallCiBundle(installDir, root);
				report.checks.push(check("install:nsis-silent-uninstall", true));
			} catch (error) {
				report.checks.push(check("install:nsis-silent-uninstall", false, "clean uninstall", String(error).slice(0, 200)));
			}
		}
		if (platform() === "win32" && sandboxProfileDirectories.length > 0) {
			for (const directory of sandboxProfileDirectories) {
				try { rmSync(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); } catch {}
			}
		}
		for (const directory of macWebViewStores) {
			try { rmSync(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); } catch {}
		}
		report.outcome = report.checks.every((entry) => entry.ok) && report.actions.length > 0
			&& report.actions.every((action) => action.checks.every((entry) => entry.ok)) ? "pass" : "fail";
		writeFileSync(join(reportDir, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
		if (options.keepIsolated) log(`isolated data kept at ${root}`);
		else { try { rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { log(`isolated data could not be removed yet: ${root}`); } }
		log(`${report.outcome.toUpperCase()}: ${join(reportDir, "report.json")}`);
	}
	if (report.outcome !== "pass") process.exitCode = 1;
	return { report, reportDir };
}

function buildEnvironment(home, action, resultFile, options, key) {
	const env = {
		...process.env, HOME: home, ZPET_PI_NODE: "",
		ZPET_AI_PERSISTENCE_E2E: "1", ZPET_AI_PERSISTENCE_E2E_ACTION: action,
		ZPET_PI_LIVE_ACCEPTANCE: "1", ZPET_PI_LIVE_BASE_URL: options.baseURL, ZPET_PI_LIVE_MODEL: options.model,
		ZPET_PI_LIVE_CREDENTIAL_REF: ACCEPTANCE_CREDENTIAL_REF,
		ZPET_PI_LIVE_MEMORY: options.memory ? "1" : "",
		ZPET_PI_LIVE_AUTHORING: options.authoring ? "1" : "",
		ZPET_E2E_EXIT: "1", ZPET_E2E_RESULT_FILE: resultFile, ZPET_CHAT_DIAGNOSTICS: options.memory || options.authoring ? "off" : "detailed",
		ZPET_PI_PET_FEEDBACK: "", ZPET_PI_FILE_TOOLS: options.memory || options.authoring ? "1" : "",
		VITE_ZPET_NATIVE_SURFACE_SPIKE: "", VITE_ZPET_DCOMP_PERSIST: "", VITE_ZPET_DCOMP_FLIP_SMOKE: "",
		ZPET_DCOMP_SOLID_SMOKE: "", ZPET_DCOMP_FLIP_SMOKE: "",
	};
	// The live route is reached directly: no proxy, no ambient credentials.
	for (const name of ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"]) delete env[name];
	if (platform() === "win32") {
		env.USERPROFILE = home;
		env.APPDATA = join(home, "AppData", "Roaming");
		env.LOCALAPPDATA = join(home, "AppData", "Local");
		env.WEBVIEW2_USER_DATA_FOLDER = join(home, "webview2");
	}
	if (JSON.stringify(env).includes(key)) throw new Error("the provider key must not be passed through the process environment");
	return env;
}

/** Windows Known Folders 可能忽略 APPDATA / LOCALAPPDATA 覆盖，此时使用验收身份目录。 */
export function resolveAppData(home, identifier) {
	const isolatedLocalRoot = platform() === "win32" ? join(home, "AppData", "Local") : join(home, "Library", "Application Support");
	const isolatedRoamingRoot = platform() === "win32" ? join(home, "AppData", "Roaming") : isolatedLocalRoot;
	const realLocalRoot = process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local");
	const realRoamingRoot = process.env.APPDATA ?? join(homedir(), "AppData", "Roaming");
	const candidates = [
		{ source: "isolated", localRoot: isolatedLocalRoot, roamingRoot: isolatedRoamingRoot },
		...(platform() === "win32" ? [{ source: "user-profile", localRoot: realLocalRoot, roamingRoot: realRoamingRoot }] : []),
	];
	const chosen = candidates.find((candidate) => existsSync(join(candidate.localRoot, identifier))) ?? candidates[0];
	return {
		source: chosen.source, localRoot: chosen.localRoot, roamingRoot: chosen.roamingRoot,
		local: join(chosen.localRoot, identifier), roaming: join(chosen.roamingRoot, identifier),
	};
}

async function inspectCiProfile() {
	const helper = fileURLToPath(new URL("./pi/inspect-installed-windows.ps1", import.meta.url));
	const output = await runProcess("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", helper, "-Action", "Profile"], { env: process.env, timeoutMs: 15_000 });
	const profile = JSON.parse(output.stdout.trim());
	if (profile.registered || profile.directories.some((directory) => existsSync(directory))) {
		throw new Error("an existing z-pet-ci installation or profile must be cleaned up before the live acceptance");
	}
	return profile.directories;
}

async function uninstallCiBundle(installDir, cwd) {
	const uninstaller = join(installDir, "uninstall.exe");
	if (!existsSync(uninstaller)) throw new Error("NSIS must install uninstall.exe");
	const copy = join(cwd, "uninstall-ci.exe");
	copyFileSync(uninstaller, copy);
	const result = await runProcess(copy, ["/S", `_?=${installDir}`], { env: process.env, timeoutMs: 120_000, cwd, windowsVerbatimArguments: true });
	if (result.exitCode !== 0) throw new Error(`uninstaller exited ${result.exitCode}`);
	const helper = fileURLToPath(new URL("./pi/inspect-installed-windows.ps1", import.meta.url));
	await runProcess("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", helper, "-Action", "CleanRegistry"], { env: process.env, timeoutMs: 15_000 });
	if (existsSync(installDir)) throw new Error("uninstall left the installation directory behind");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
	main().catch((error) => { console.error(`[pi-live-webview-e2e] ${error.message}`); process.exitCode = 1; });
}
