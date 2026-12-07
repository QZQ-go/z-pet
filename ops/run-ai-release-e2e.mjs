#!/usr/bin/env node
// ZP-2026-0093：AI 模型配置开源发行 E2E 门禁（编排脚本）。
//
// 在隔离 identifier（每次运行唯一）+ 隔离 HOME 下，结合本机 loopback provider
// fixture（ops/ai-loopback-provider-fixture.mjs，仅 127.0.0.1、动态端口）多次
// 启动含私有 Node / Pi worker 的隔离 debug 应用工件，覆盖发行矩阵：
//   1. fresh      全新安装 / 无配置 / 首启向导 offer / 聊天 readiness blocked。
//      model-pool-* 真实添加 / 仅保存 / 保存验证 / 精确模型聊天；冷启动删除
//                   最后模型，再次冷启动确认空池，复用服务重新添加并发起新对话。
//   2. configure  API Key 推荐路径（错 Key→修复→验证）、无 Key 本地服务、
//                 智谱四预设（Coding Plan 发现 / 套餐外模型 / 余额）、失败矩阵、
//                 原生 Responses 生成终态 / 输出预算 / 验证状态、
//                 凭据轮换、旧测试结果失效、流式首块后失败→修复、IPC 边界探针。
//   3. restart    冷启动读回连接 / 验证状态 / 凭据，并用同一连接发首条消息。
//   4. cross-window 主窗口保存设置后，pet-chat 订阅收到最新选模。
//   5. backup     pet-console 标签第二窗口执行凭据密封 / 恢复（脱敏摘要）。
//   6. connection-entry 真实模型池进入聊天，指定非默认模型和双账号发送与重开。
//   7. fault-*     隔离 profile 故障注入（ZP-2026-0084）：加载超时 / 读权限失败 /
//                  磁盘写入失败 → degraded → 重试 → 晚到恢复 → 重启一致。
//   8. cleanup    删除全部 e2e 连接与本机凭据。
//
// 全程不使用真实网络、真实 Key 或真实账单；app stdout 与隔离 HOME 内除
// credentials.json 外的文件都会做 secret 泄漏扫描。结果写入脱敏报告
// （local/e2e/ai-release-e2e/<timestamp>/report.{json,md}，local/ 不入库），
// 任何 P0 检查失败都以非零码退出——发行 checklist 把它作为硬门禁。
//
// 用法：npm run ops:ai-release-e2e

import { spawn } from "node:child_process";
import { closeSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir, platform, release, arch } from "node:os";
import { delimiter, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { inspectAiReleaseRuntime } from "./ai-release-runtime.mjs";
import { createE2eCapabilityOverlay } from "./e2e-capability-overlay.mjs";
import {
	applyAiSettingsFault,
	clearAiSettingsFault,
	findAiSettingsFile,
	verifyAiSettingsFault,
} from "./e2e-ai-fault-injection.mjs";
import {
	AI_LOOPBACK_FIXTURE_SECRET_TOKENS,
	AI_LOOPBACK_FIXTURE_STALE_TOKEN,
	startAiLoopbackProviderFixture,
} from "./ai-loopback-provider-fixture.mjs";

// cargo 不在默认 PATH 时（常见安装位置）补上，避免 tauri CLI 找不到工具链。
const cargoBin = join(homedir(), ".cargo", "bin");
if (cargoBin && !process.env.PATH?.includes(cargoBin)) {
	process.env.PATH = `${cargoBin}${delimiter}${process.env.PATH ?? ""}`;
}

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TAURI_CONF = join(REPO_ROOT, "src-tauri", "tauri.conf.json");
const E2E_IDENTIFIER = "com.qzq.zpet.ai-release-" + Date.now();
const CARGO_TARGET_DIR = process.env.CARGO_TARGET_DIR
	? resolve(REPO_ROOT, process.env.CARGO_TARGET_DIR)
	: join(REPO_ROOT, "src-tauri", "target");
const DEBUG_BINARY = join(CARGO_TARGET_DIR, "debug", platform() === "win32" ? "z-pet.exe" : "z-pet");
const RESULT_PREFIX = "ZPET_E2E_RESULT:";
const BUILD_TIMEOUT_MS = 15 * 60 * 1000;
const RUN_TIMEOUT_MS = 240_000;
const PROCESS_CLEANUP_GRACE_MS = 2_000;
const activeChildren = new Set();
const childTerminations = new WeakMap();
const REPORT_ROOT = join(REPO_ROOT, "local", "e2e", "ai-release-e2e");
/** 发行 E2E 的 app 动作顺序；fresh 必须先于 configure，restart 依赖 configure。 */
export const AI_RELEASE_E2E_ACTIONS = [
	"fresh", "model-pool-only-save", "model-pool-verify-chat", "model-pool-restart-delete", "model-pool-empty-readd",
	"configure", "restart", "cross-window", "backup", "connection-entry",
	// ZP-2026-0084 / ZP-2026-0093：隔离 profile 故障注入（降级 → 重试 → 晚到恢复 → 重启一致）。
	"fault-seed", "fault-load-timeout", "fault-settings-read-denied", "fault-settings-write-denied", "fault-restart-consistent",
	"cleanup",
];

/**
 * 真实文件系统注入：动作启动前把隔离 profile 的 `data/settings/ai-settings.json`
 * 改成不可读 / 不可写，动作结束后恢复。需要先由 `fault-seed` 建好该文件。
 */
export const AI_RELEASE_FAULT_FILE_INJECTIONS = {
	"fault-settings-read-denied": "read-denied",
	"fault-settings-write-denied": "write-denied",
};

/**
 * 无文件系统手段的故障（加载超时）走验收视图的 seam 注入：首个 canonical 加载
 * 永久挂起，只有重试能恢复。二级窗口另行使用 `load-timeout:<ms>` 走晚到恢复。
 */
export const AI_RELEASE_FAULT_SEAM_ENV = {
	"fault-load-timeout": "load-hang",
};

export function createAiReleaseTemporaryDirectory(prefix, base = tmpdir()) {
	return realpathSync(mkdtempSync(join(base, prefix)));
}

export function prepareAiReleaseProfile(home, targetPlatform = platform()) {
	if (targetPlatform !== "win32") return;
	// SHGetKnownFolderPath verifies user-level roots. A real logged-in profile
	// already has these; the app-specific identifier directory remains absent.
	for (const kind of ["Roaming", "Local"]) mkdirSync(join(home, "AppData", kind), { recursive: true });
}

function redactFixtureSecrets(value) {
	let text = String(value);
	for (const token of AI_LOOPBACK_FIXTURE_SECRET_TOKENS) text = text.replaceAll(token.value, "[fixture-token-redacted]");
	return text;
}

function log(message) {
	message = redactFixtureSecrets(message);
	console.log(`[ai-release-e2e] ${message}`);
}

export async function run(command, args, options = {}) {
	return new Promise((resolveRun, rejectRun) => {
		const child = (options.spawnProcess ?? spawn)(command, args, { cwd: REPO_ROOT, stdio: ["ignore", "pipe", "pipe"],
			env: { ...process.env, ...options.env }, detached: platform() !== "win32", windowsHide: true });
		activeChildren.add(child);
		let stdout = "", stderr = "", timedOut = false, settled = false;
		const settle = (code, error) => {
			if (settled) return;
			settled = true; clearTimeout(timer); activeChildren.delete(child);
			if (error) rejectRun(error);
			else if (!timedOut && (code === 0 || options.acceptAnyExit)) resolveRun({ stdout, stderr });
			else rejectRun(new Error("command failed (" + (timedOut ? "timeout" : code) + "): " + command + "\n" + stdout.slice(-2000) + "\n" + stderr.slice(-2000)));
		};
		const timer = setTimeout(() => {
			timedOut = true;
			void killProcessGroup(child, options.killOptions).then(() => settle(child.exitCode), () => settle(child.exitCode));
		}, options.timeoutMs ?? RUN_TIMEOUT_MS);
		child.stdout.setEncoding("utf8"); child.stderr.setEncoding("utf8");
		child.stdout.on("data", (chunk) => { stdout = (stdout + chunk).slice(-4 * 1024 * 1024); });
		child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-4 * 1024 * 1024); });
		child.on("error", (error) => settle(undefined, error));
		child.on("close", (code) => settle(code));
	});
}

export function createAiReleaseEnvironment(home, fixtureOrigin, action, resultFile, parent = process.env, targetPlatform = platform()) {
	const env = { ...parent, HOME: home, ZPET_AI_PERSISTENCE_E2E: "1",
		ZPET_AI_PERSISTENCE_E2E_ACTION: action, ZPET_AI_E2E_FIXTURE_BASE: fixtureOrigin,
		ZPET_E2E_EXIT: "1", ZPET_E2E_RESULT_FILE: resultFile, ZPET_CHAT_DIAGNOSTICS: "off",
		NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost",
	};
	for (const name of Object.keys(env)) {
		if (/^(?:ZPET_PI_|ZPET_AI_BACKEND$|NODE_OPTIONS$|NODE_PATH$|(?:https?|all)_proxy$)/i.test(name)
			|| /(?:_API_KEY|_ACCESS_TOKEN|_AUTH_TOKEN|_OAUTH_TOKEN|_APPLICATION_CREDENTIALS)$/i.test(name)
			|| /^(?:VITE_ZPET_(?:NATIVE_SURFACE|DCOMP)|ZPET_DCOMP)/.test(name)) delete env[name];
	}
	if (targetPlatform === "win32") {
		env.USERPROFILE = home;
		env.APPDATA = join(home, "AppData", "Roaming");
		env.LOCALAPPDATA = join(home, "AppData", "Local");
		env.WEBVIEW2_USER_DATA_FOLDER = join(home, "webview2");
	} else {
		env.PATH = "/usr/bin:/bin";
	}
	return env;
}

export function parseAiReleaseResult(stdout, resultFile) {
	const frames = [];
	let malformed = false;
	for (const line of stdout.split(/\r?\n/)) {
		const marker = line.indexOf(RESULT_PREFIX);
		if (marker < 0) continue;
		try { frames.push(JSON.parse(line.slice(marker + RESULT_PREFIX.length).trim())); } catch { malformed = true; }
	}
	let fileFrame;
	if (resultFile && existsSync(resultFile)) {
		try { fileFrame = JSON.parse(readFileSync(resultFile, "utf8")); } catch { malformed = true; }
	}
	const mainFrames = frames.filter((frame) => frame?.operation !== "observe" && !String(frame?.status).startsWith("observe-"));
	const agrees = !mainFrames.length || fileFrame === undefined || JSON.stringify(mainFrames[0]) === JSON.stringify(fileFrame);
	const result = !malformed && agrees && mainFrames.length <= 1 && fileFrame?.operation !== "observe" && !String(fileFrame?.status).startsWith("observe-") ? (mainFrames[0] ?? fileFrame) : undefined;
	const valid = !!result && typeof result === "object" && !Array.isArray(result)
		&& typeof result.operation === "string" && typeof result.status === "string"
		&& Array.isArray(result.checks) && result.checks.length > 0
		&& result.checks.every((check) => check && typeof check.id === "string" && typeof check.ok === "boolean");
	return { result, valid, frames };
}

export function killProcessGroup(child, {
	targetPlatform = platform(), spawnKill = spawn, killGroup = (pid, signal) => process.kill(pid, signal),
	graceMs = PROCESS_CLEANUP_GRACE_MS,
} = {}) {
	if (!child.pid) return Promise.resolve({ closed: true, cleanupTimedOut: false });
	if (childTerminations.has(child)) return childTerminations.get(child);
	const termination = new Promise((resolveKill) => {
		let closed = false, killerClosed = targetPlatform !== "win32", settled = false, killer;
		const tryKill = (processToKill, signal = "SIGKILL") => { try { processToKill.kill(signal); } catch {} };
		const finish = (cleanupTimedOut) => {
			if (settled) return;
			settled = true; clearTimeout(timer);
			child.removeListener("close", onClose);
			if (cleanupTimedOut) {
				if (killer && !killerClosed) { tryKill(killer); killer.unref(); }
				if (!closed) {
					// exitCode is insufficient: descendants can retain inherited pipes.
					// Detach only this invocation's handles; never kill by process name.
					tryKill(child);
					child.stdout?.destroy(); child.stderr?.destroy(); child.unref();
				}
			}
			resolveKill({ closed, cleanupTimedOut });
		};
		const maybeFinish = () => { if (closed && killerClosed) finish(false); };
		const onClose = () => { closed = true; maybeFinish(); };
		// One deadline covers both taskkill and target close, including exited parents.
		const timer = setTimeout(() => finish(true), graceMs);
		child.once("close", onClose);
		if (targetPlatform === "win32") {
			try {
				killer = spawnKill("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
				killer.on("error", () => { if (!settled) { killerClosed = true; tryKill(child); maybeFinish(); } });
				killer.once("close", () => { killerClosed = true; maybeFinish(); });
			} catch { killerClosed = true; tryKill(child); maybeFinish(); }
		} else {
			try { killGroup(-child.pid, "SIGKILL"); } catch { tryKill(child); }
		}
	});
	childTerminations.set(child, termination);
	return termination;
}

/** Parse complete stdout after exit, retaining UTF-8 and JSON across chunks. */
export function runE2eBinary(binary, action, e2eHome, fixtureOrigin, resultFile, options = {}) {
	return new Promise((resolveRun, rejectRun) => {
		let stdout = "", stderr = "", bytes = 0, overflow = false, timedOut = false, settled = false, terminating = false;
		const child = (options.spawnProcess ?? spawn)(binary, [], {
			cwd: dirname(binary), stdio: ["ignore", "pipe", "pipe"],
			env: { ...createAiReleaseEnvironment(e2eHome, fixtureOrigin, action, resultFile), ...(options.env ?? {}) },
			detached: platform() !== "win32", windowsHide: true,
		});
		activeChildren.add(child);
		const settle = (exitCode, error) => {
			if (settled) return;
			settled = true; activeChildren.delete(child); clearTimeout(timer);
			if (error) rejectRun(error);
			else resolveRun({ ...parseAiReleaseResult(stdout, resultFile), stdout, stderr, exitCode, timedOut, overflow });
		};
		const terminate = () => {
			if (terminating || settled) return;
			terminating = true; clearTimeout(timer);
			void killProcessGroup(child, options.killOptions).then(() => settle(child.exitCode), () => settle(child.exitCode));
		};
		const timer = setTimeout(() => { timedOut = true; terminate(); }, options.timeoutMs ?? RUN_TIMEOUT_MS);
		const capture = (kind, chunk) => {
			if (settled || terminating) return;
			bytes += Buffer.byteLength(chunk);
			if (bytes > 16 * 1024 * 1024) { overflow = true; terminate(); return; }
			if (kind === "stdout") stdout += chunk; else stderr += chunk;
		};
		child.stdout.setEncoding("utf8"); child.stderr.setEncoding("utf8");
		child.stdout.on("data", (chunk) => capture("stdout", chunk));
		child.stderr.on("data", (chunk) => capture("stderr", chunk));
		child.on("error", (error) => settle(undefined, error));
		child.on("close", (exitCode) => settle(exitCode));
	});
}

function assertCheck(checks, id, ok, expected, actual) {
	checks.push({ id, ok, ...(expected !== undefined ? { expected } : {}), ...(actual !== undefined ? { actual } : {}) });
	if (ok) {
		log(`ok: ${id}`);
	} else {
		log(`FAIL: ${id} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
	}
	return ok;
}

export function scanAiReleaseSecrets(roots, credentialsFile, tokens = AI_LOOPBACK_FIXTURE_SECRET_TOKENS, targetPlatform = platform()) {
	const summary = { complete: true, filesScanned: 0, bytesScanned: 0, skipped: [], errors: [], leaks: [] };
	const visited = new Set();
	const patterns = tokens.flatMap((token) => ["utf8", "utf16le"].map((encoding) => ({ id: token.id, bytes: Buffer.from(token.value, encoding) })));
	const overlap = Math.max(...patterns.map((pattern) => pattern.bytes.length), 1) - 1;
	function visit(file, root, label) {
		const resolved = resolve(file);
		if (visited.has(resolved)) return;
		visited.add(resolved);
		const display = label + "/" + relative(root, file).split("\\").join("/");
		if (resolved === resolve(credentialsFile)) { summary.skipped.push({ path: display, reason: "credential-store" }); return; }
		try {
			const info = lstatSync(file);
			if (info.isSymbolicLink()) {
				const suffix = "/AppData/Local/Microsoft/Windows/INetCache/Content.IE5";
				if (targetPlatform !== "win32" || !resolved.split("\\").join("/").endsWith(suffix)) throw new Error("symlink-not-scanned");
				const expectedTarget = join(dirname(resolved), "IE");
				const actualTarget = realpathSync(resolved);
				if (actualTarget !== expectedTarget || realpathSync(expectedTarget) !== expectedTarget
					|| !lstatSync(expectedTarget).isDirectory() || lstatSync(expectedTarget).isSymbolicLink()
					|| relative(root, actualTarget).startsWith("..") || resolve(actualTarget) === resolve(credentialsFile)) throw new Error("unsafe-cache-alias");
				// Windows' compatibility junction denies directory enumeration; its
				// verified same-profile target is scanned normally and deduplicated.
				visit(actualTarget, root, label);
				return;
			}
			if (info.isDirectory()) { for (const name of readdirSync(file)) visit(join(file, name), root, label); return; }
			if (!info.isFile()) throw new Error("unsupported-file");
			const descriptor = openSync(file, "r");
			const buffer = Buffer.alloc(64 * 1024);
			let tail = Buffer.alloc(0);
			const found = new Set();
			try {
				for (;;) {
					const size = readSync(descriptor, buffer, 0, buffer.length, null);
					if (!size) break;
					summary.bytesScanned += size;
					const chunk = Buffer.concat([tail, buffer.subarray(0, size)]);
					for (const pattern of patterns) if (chunk.includes(pattern.bytes)) found.add(pattern.id);
					tail = Buffer.from(chunk.subarray(Math.max(0, chunk.length - overlap)));
				}
			} finally { closeSync(descriptor); }
			summary.filesScanned++;
			for (const tokenId of found) summary.leaks.push({ path: display, tokenId });
		} catch { summary.complete = false; summary.errors.push(display); }
	}
	for (const [index, root] of roots.entries()) {
		try { lstatSync(root); visit(root, root, "<isolated-" + index + ">"); }
		catch (error) { if (error.code !== "ENOENT") { summary.complete = false; summary.errors.push("<isolated-" + index + ">"); } }
	}
	return summary;
}

export async function scanAiReleaseSecretsWhenSettled(roots, credentialsFile, {
	scan = scanAiReleaseSecrets,
	wait = (milliseconds) => new Promise((resolveWait) => setTimeout(resolveWait, milliseconds)),
	maxAttempts = 21,
} = {}) {
	const leaks = new Map();
	for (let attempt = 1; ; attempt++) {
		const result = scan(roots, credentialsFile);
		for (const leak of result.leaks) leaks.set(JSON.stringify(leak), leak);
		if (result.complete || attempt >= maxAttempts) return { ...result, leaks: [...leaks.values()], attempts: attempt };
		// WebView2 may release profile locks just after the host exits. Wait at
		// most five seconds, then retain the incomplete scan as a gate failure.
		await wait(250);
	}
}

function gitCommit() {
	try {
		return execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPO_ROOT, encoding: "utf8" }).trim();
	} catch {
		return "unknown";
	}
}

function gitWorkingTreeDirty() {
	try {
		return execFileSync("git", ["status", "--porcelain"], { cwd: REPO_ROOT, encoding: "utf8" }).trim().length > 0;
	} catch {
		return null;
	}
}

function summarizeObservations(observations) {
	const summary = {};
	for (const entry of observations) {
		const key = `${entry.fixtureAccount ? `Account ${entry.fixtureAccount} ` : ""}${entry.scenario} ${entry.method} ${entry.path} -> ${entry.status}${entry.outcome ? ` (${entry.outcome})` : ""}`;
		summary[key] = (summary[key] ?? 0) + 1;
	}
	return summary;
}

export function createResponsesProbeObservationChecks(observations) {
	const allResponses = observations.filter((entry) => entry.method === "POST" && entry.path.endsWith("/responses"));
	const abortedHang = allResponses.filter((entry) => entry.scenario === "responses-headers-hang" && entry.outcome === "client-aborted");
	const responses = allResponses.filter((entry) => !(entry.scenario === "responses-headers-hang" && entry.outcome === "client-aborted"));
	// configure runs the 18-case matrix once, then four guarded probes for
	// recovery, stale edit, the edited model and stale deletion. Other actions
	// have their own observations and must not satisfy this matrix.
	const expectedCounts = {
		guarded: 5, noauth: 1,
		"responses-incomplete-budget": 1, "responses-failed": 1,
		"responses-cancelled": 1, "responses-queued": 1, "responses-in-progress": 1,
		"responses-incomplete-filter": 1, "responses-reasoning-only": 1,
		"responses-empty": 1, "responses-refusal": 1, "responses-missing-status": 1,
		"responses-unknown-status": 1, "responses-generation-error": 1,
		"bad-json": 1, "responses-truncated": 1,
		"responses-headers-hang": 1, "responses-budget-unsupported": 1,
	};
	const scenarioChecks = Object.entries(expectedCounts).map(([scenario, expected]) => {
		const actual = responses.filter((entry) => entry.scenario === scenario).length;
		return { id: `fixture:responses-scenario-count:${scenario}`, ok: actual === expected, expected, actual };
	});
	const every = (field, expected) => ({
		id: `fixture:responses-${field}`,
		ok: responses.length > 0 && responses.every((entry) => entry[field] === expected),
		expected,
		actual: [...new Set(responses.map((entry) => entry[field] ?? "missing"))].join(","),
	});
	const authenticated = responses.filter((entry) => entry.scenario !== "noauth");
	const noauth = responses.filter((entry) => entry.scenario === "noauth");
	const guarded = responses.filter((entry) => entry.scenario === "guarded");
	const unsupported = responses.filter((entry) => entry.scenario === "responses-budget-unsupported");
	const hangAborted = abortedHang.length === 1 && abortedHang[0].status === 200;
	return [
		{ id: "fixture:responses-probes-observed", ok: responses.length === 22, expected: 22, actual: responses.length },
		...scenarioChecks,
		{ id: "fixture:responses-scenario-set", ok: responses.every((entry) => Object.hasOwn(expectedCounts, entry.scenario)), expected: "only configured matrix scenarios" },
		{ id: "fixture:responses-models", ok: guarded.filter((entry) => entry.modelId === "loopback-primary").length === 4
			&& guarded.filter((entry) => entry.modelId === "loopback-secondary").length === 1
			&& responses.filter((entry) => entry.scenario !== "guarded").every((entry) => entry.modelId === "loopback-primary"),
			expected: "guarded primary x4 / secondary x1; matrix primary" },
		every("maxOutputTokens", 16),
		every("store", false),
		every("stream", true),
		every("minimalProbeInput", true),
		every("toolsPresent", false),
		{ id: "fixture:responses-http-status", ok: responses.every((entry) => entry.status === (entry.scenario === "responses-budget-unsupported" ? 400 : 200)), expected: "scenario HTTP status retained" },
		{ id: "fixture:responses-synthetic-credential-used", ok: authenticated.length > 0 && authenticated.every((entry) => entry.authorization === "present"), expected: "present", actual: authenticated.length },
		{ id: "fixture:responses-noauth-bounded-keyless-probe", ok: noauth.length === 1 && noauth[0].authorization === "absent"
			&& noauth[0].maxOutputTokens === 16 && noauth[0].toolsPresent === false
			&& noauth[0].minimalProbeInput === true && noauth[0].stream === true && noauth[0].store === false, expected: true },
		{ id: "fixture:responses-budget-rejection-not-retried", ok: unsupported.length === 1 && unsupported[0].maxOutputTokens === 16, expected: 1, actual: unsupported.length },
		{ id: "fixture:responses-headers-hang-request-released", ok: hangAborted, expected: true, actual: hangAborted },
	];
}

export function restrictAiReleaseCoverage(coverage, actions, orchestratorChecks, overallOk) {
	if (overallOk) return coverage;
	const actionPassed = (entry) => String(entry.status).endsWith("-ok")
		&& !entry.error && (entry.failedChecks ?? []).length === 0;
	const failedActions = actions.filter((entry) => !actionPassed(entry)).map((entry) => entry.action);
	const failedChecks = orchestratorChecks.filter((check) => !check.ok).map((check) => check.id);
	return {
		covered: actions.filter(actionPassed).map((entry) => `${entry.action}：${entry.checkCount ?? 0} 项 renderer / native 局部检查`),
		notCovered: [
			"完整发行门禁未通过；局部检查不代表 wire 请求矩阵、输出预算或 secret 扫描通过。",
			...(failedActions.length ? [`未完整通过的动作：${failedActions.join("、")}`] : []),
			...(failedChecks.length ? [`未通过的编排检查：${failedChecks.join("、")}`] : []),
			...coverage.notCovered,
		],
	};
}

export function createConnectionEntryObservationChecks(accountAObservations, accountBObservations) {
	const checks = [];
	for (const [account, entries, expectedModels] of [
		["A", accountAObservations, ["loopback-primary", "loopback-secondary"]],
		["B", accountBObservations, ["loopback-primary"]],
	]) {
		const chat = entries.filter((entry) => entry.scenario === "guarded" && entry.method === "POST"
			&& entry.path.endsWith("/chat/completions") && entry.stream === true);
		checks.push({
			id: `fixture:connection-entry-account-${account}-correct-synthetic-key-and-model`,
			ok: chat.length > 0 && chat.every((entry) => entry.status === 200 && entry.authorization === "present" && expectedModels.includes(entry.modelId)),
			expected: `authenticated successful streaming ${expectedModels.join(",")}`,
			actual: chat.length,
		}, {
			id: `fixture:connection-entry-account-${account}-no-wrong-account-credential`,
			ok: entries.every((entry) => entry.note !== "wrong-token" && entry.note !== "missing-token"),
			expected: true,
			actual: entries.every((entry) => entry.note !== "wrong-token" && entry.note !== "missing-token"),
		});
		for (const modelId of expectedModels) {
			const requests = chat.filter((entry) => entry.modelId === modelId && entry.status === 200 && entry.authorization === "present");
			const minimum = modelId === "loopback-primary" ? 2 : 1;
			checks.push({
				id: `fixture:connection-entry-account-${account}-${modelId}-real-requests`,
				ok: requests.length >= minimum,
				expected: `>=${minimum}`,
				actual: requests.length,
			});
		}
	}
	return checks;
}

export function createModelPoolObservationChecks(action, observations) {
	if (["model-pool-only-save", "model-pool-restart-delete"].includes(action)) {
		return [{ id: `fixture:${action}-no-provider-requests`, ok: observations.length === 0, expected: 0, actual: observations.length }];
	}
	if (action === "model-pool-empty-readd") {
		const chats = observations.filter((entry) => entry.scenario === "guarded" && entry.method === "POST"
			&& entry.path.endsWith("/chat/completions") && entry.modelId === "loopback-primary"
			&& entry.stream === true && entry.status === 200 && entry.authorization === "present"
			&& entry.minimalProbeInput !== true);
		return [{ id: "fixture:model-pool-empty-readd-one-real-chat", ok: chats.length === 1 && observations.length === 1,
			expected: "one authenticated streaming chat", actual: `${chats.length}/${observations.length}` }];
	}
	if (action !== "model-pool-verify-chat") return [];
	const generated = observations.filter((entry) => entry.method === "POST" && entry.path.endsWith("/chat/completions"));
	const verified = generated.filter((entry) => entry.modelId === "loopback-primary" && entry.stream === true && entry.maxTokens === 16 && entry.minimalProbeInput === true);
	const chatted = generated.filter((entry) => entry.modelId === "loopback-secondary" && entry.stream === true);
	return [
		{ id: "fixture:model-pool-save-verified-added-model", ok: verified.length === 1 && verified[0].status === 200, expected: 1, actual: verified.length },
		{ id: "fixture:model-pool-exact-nondefault-model-real-chat", ok: chatted.length === 1 && chatted[0].status === 200, expected: 1, actual: chatted.length },
		{ id: "fixture:model-pool-saved-synthetic-credential-used", ok: generated.length === 2 && generated.every((entry) => entry.authorization === "present"), expected: 2, actual: generated.length },
	];
}

/**
 * ZP-2026-0084 / ZP-2026-0093：故障注入动作之间的交叉断言。
 *
 * renderer 已经逐条断言了降级 / 重试 / 晚到恢复 / 写失败；编排层在此独立核对
 * facts：重启读回的身份必须与注入前 seed 完全一致，晚到恢复必须真的晚于超时，
 * 写失败必须是原生 IO 错误且没有改变 canonical 记录数量。
 */
export function createFaultInjectionActionChecks(actionReports) {
	const factsFor = (action) => actionReports.find((entry) => entry.action === action)?.facts ?? {};
	const seed = factsFor("fault-seed");
	const loadTimeout = factsFor("fault-load-timeout");
	const readDenied = factsFor("fault-settings-read-denied");
	const writeDenied = factsFor("fault-settings-write-denied");
	const restart = factsFor("fault-restart-consistent");
	const checks = [];
	const present = (value) => typeof value === "string" && value.length > 0 && value !== "missing";

	for (const key of ["configurationId", "credentialRef", "modelId"]) {
		const expected = seed[key];
		const actual = restart[key];
		checks.push({
			id: `fault:restart-identity:${key}`,
			ok: present(expected) && expected === actual,
			expected: expected ?? "missing",
			actual: actual ?? "missing",
		});
	}
	checks.push({
		id: "fault:restart-keeps-selection",
		ok: present(restart.configurationId) && restart.lastUsedConfigurationId === restart.configurationId
			&& restart.defaultChatConfigurationId === restart.configurationId,
		expected: restart.configurationId ?? "missing",
		actual: `${restart.lastUsedConfigurationId ?? "missing"}/${restart.defaultChatConfigurationId ?? "missing"}`,
	});
	checks.push({
		id: "fault:load-timeout-degraded-then-ready",
		ok: loadTimeout.transitions === "degraded:timeout,ready" && (loadTimeout.attempts ?? 0) === 2,
		expected: "degraded:timeout,ready with 2 attempts",
		actual: `${loadTimeout.transitions ?? "missing"} / ${loadTimeout.attempts ?? 0}`,
	});
	checks.push({
		id: "fault:load-timeout-late-recovery-beyond-timeout",
		ok: (loadTimeout.lateRecoveryMs ?? -1) >= 2000,
		expected: ">=2000",
		actual: loadTimeout.lateRecoveryMs ?? -1,
	});
	checks.push({
		id: "fault:read-denied-retry-stayed-degraded",
		ok: readDenied.transitions === "degraded:load-failed" && readDenied.attempts === 2,
		expected: "degraded:load-failed after 2 attempts",
		actual: `${readDenied.transitions ?? "missing"} / ${readDenied.attempts ?? 0}`,
	});
	checks.push({
		id: "fault:write-denied-native-io-error",
		ok: /os error \d+|denied/i.test(String(writeDenied.writeError ?? "")),
		expected: "native io error",
		actual: writeDenied.writeError ?? "missing",
	});
	checks.push({
		id: "fault:write-denied-kept-canonical-record-count",
		ok: typeof seed.configurationCount === "number" && writeDenied.configurationCount === seed.configurationCount,
		expected: seed.configurationCount ?? "missing",
		actual: writeDenied.configurationCount ?? "missing",
	});
	return checks;
}

function renderMarkdownReport(report) {
	const lines = [];
	lines.push(`# AI 模型配置发行 E2E 报告（${report.meta.generatedAt}）`);
	lines.push("");
	lines.push("## 运行环境");
	lines.push("");
	lines.push(`- 平台：${report.meta.platform} (${report.meta.arch}, ${report.meta.release})`);
	lines.push(`- Node：${report.meta.node}`);
	lines.push(`- 分支提交：${report.meta.commit}`);
	lines.push(`- 构建时工作树：${report.meta.workingTreeDirty === null ? "未知" : report.meta.workingTreeDirty ? "dirty（包含尚未提交的修改）" : "clean"}`);
	lines.push(`- 隔离 identifier：${report.meta.identifier}`);
	lines.push(`- fixture：${report.meta.fixture}（仅 127.0.0.1，动态端口）`);
	lines.push(`- 已扫描的合成 token：${report.meta.secretsScanned.join(", ")}（stdout / 报告 / credentials.json 之外的隔离文件（含 WebView 持久网页存储；唯一凭据文件排除见 secretScan.skipped））`);
	lines.push(`- 命令：\`${report.meta.entry}\``);
	lines.push(`- 总体结果：**${report.outcome}**`);
	lines.push("");
	lines.push("- 随包 Pi SDK：" + report.meta.runtime.sdkVersion + "；Node：" + report.meta.runtime.node.version + "；协议：" + [report.meta.runtime.protocolVersion, report.meta.runtime.catalogProtocolVersion, report.meta.runtime.operationProtocolVersion].join("/"));
	lines.push("- Secret 扫描：complete=" + report.secretScan.complete + "，文件=" + report.secretScan.filesScanned + "，字节=" + report.secretScan.bytesScanned + "；跳过项及工件 hash 见 JSON。");
	if (report.meta.faultInjection) {
		const injections = report.meta.faultInjection;
		lines.push("- 故障注入：目标 " + injections.settingsFile
			+ "；seam=" + (injections.seam.map((entry) => `${entry.action}:${entry.fault}`).join("、") || "无")
			+ "；file=" + (injections.file.map((entry) => `${entry.action}:${entry.mode}(${entry.detail})`).join("、") || "无"));
	}
	lines.push("");
	lines.push("## App 动作结果");
	lines.push("");
	for (const action of report.actions) {
		const failed = (action.failedChecks ?? []).length > 0;
		const passed = String(action.status).endsWith("-ok") && !failed && !action.error;
		lines.push(`### ${action.action}: ${action.status}${failed ? `（${action.failedChecks.length} 项失败）` : passed ? "（全部通过）" : action.status === "skipped" ? "（未执行）" : "（动作失败）"}`);
		if (action.error) lines.push("- Error: " + redactFixtureSecrets(action.error));
		if (action.facts && !passed) lines.push("- Facts: " + redactFixtureSecrets(JSON.stringify(action.facts)));
		if (failed) {
			for (const check of action.failedChecks) {
				lines.push(`- FAIL \`${check.id}\` expected=${JSON.stringify(check.expected)} actual=${JSON.stringify(check.actual)}`);
			}
		}
		for (const check of action.checks ?? []) {
			lines.push(`- ${check.ok ? "PASS" : "FAIL"} \`${check.id}\`${check.actual !== undefined ? ` actual=${JSON.stringify(check.actual)}` : ""}`);
		}
	}
	lines.push("");
	lines.push("## 编排层检查");
	lines.push("");
	for (const check of report.orchestratorChecks) {
		lines.push(`- ${check.ok ? "PASS" : "FAIL"} \`${check.id}\`${check.actual !== undefined ? ` actual=${JSON.stringify(check.actual)}` : ""}`);
	}
	lines.push("");
	lines.push("## fixture 观察（脱敏：方法 / 路径 / 状态 / 是否携带 Authorization / model id / 输出预算）");
	lines.push("");
	for (const [key, count] of Object.entries(report.fixtureObservationSummary)) {
		lines.push(`- ${key} × ${count}`);
	}
	const responses = report.fixtureObservations.filter((entry) => entry.method === "POST" && entry.path.endsWith("/responses"));
	for (const entry of responses) {
		lines.push(`- Responses ${entry.scenario}: model=${entry.modelId}, max_output_tokens=${entry.maxOutputTokens}, store=${entry.store}, stream=${entry.stream}, minimalProbeInput=${entry.minimalProbeInput}${entry.outcome ? `, outcome=${entry.outcome}` : ""}`);
	}
	lines.push("");
	lines.push("## 覆盖范围");
	lines.push("");
	lines.push("已覆盖（本机 WebView 路线）：");
	for (const item of report.coverage.covered) {
		lines.push(`- ${item}`);
	}
	lines.push("");
	lines.push("未覆盖 / 明确排除：");
	for (const item of report.coverage.notCovered) {
		lines.push(`- ${item}`);
	}
	lines.push("");
	return lines.join("\n");
}

async function main() {
	const filterActions = process.argv.includes("--action")
		? String(process.argv[process.argv.indexOf("--action") + 1] ?? "").split(",").filter(Boolean)
		: undefined;
	if (process.argv.includes("--help")) {
		console.log("usage: npm run ops:ai-release-e2e [--action <a1,a2,...>]");
		console.log("       --action 只运行列出的动作（新隔离目录，须包含所需前置动作）；完整门禁必须全量运行。");
		return;
	}
	if (!((platform() === "darwin" && arch() === "arm64") || (platform() === "win32" && arch() === "x64"))) {
		throw new Error("ai release e2e requires macOS Apple Silicon or Windows x64");
	}
	if (filterActions && (!filterActions.length || filterActions.some((action) => !AI_RELEASE_E2E_ACTIONS.includes(action)))) throw new Error("unknown or empty action filter");

	const fixture = startAiLoopbackProviderFixture();
	const { host, port } = await fixture.address();
	const fixtureOrigin = `http://${host}:${port}`;
	log(`loopback fixture listening on ${fixtureOrigin}`);
	const accountBFixture = startAiLoopbackProviderFixture({ token: AI_LOOPBACK_FIXTURE_STALE_TOKEN });
	const accountBAddress = await accountBFixture.address();
	const accountBOrigin = `http://${accountBAddress.host}:${accountBAddress.port}`;

	const originalConf = readFileSync(TAURI_CONF, "utf8");
	// Tauri rejects executable paths with symlink ancestors (macOS /var).
	const configRoot = createAiReleaseTemporaryDirectory("zpet-ai-release-e2e-config-");
	const configOverlay = join(configRoot, "tauri.e2e.json");
	const externalData = platform() === "win32"
		? [join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), E2E_IDENTIFIER), join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), E2E_IDENTIFIER)]
		: [join(homedir(), "Library", "Application Support", E2E_IDENTIFIER)];
	if (externalData.some((directory) => existsSync(directory))) throw new Error("isolated identifier collision");
	/**
	 * canonical AI 设置文件的候选根目录：
	 * - 隔离 HOME 下的 AppLocalData（macOS `Library/Application Support`，
	 *   Windows `AppData/Local` 与 `AppData/Roaming`）——进程 HOME 被改写时的实际位置；
	 * - `externalData`——若平台忽略 HOME（Windows known folder），文件会落到真实
	 *   用户目录，注入必须同样命中。
	 */
	const appDataCandidates = (home) => platform() === "win32"
		? [
			join(home, "AppData", "Local", E2E_IDENTIFIER), join(home, "AppData", "Roaming", E2E_IDENTIFIER),
			...externalData,
		]
		: [join(home, "Library", "Application Support", E2E_IDENTIFIER), ...externalData];
	let binary, runtimeReceipt, secretScan;
	let restored = false;
	let e2eHome = null;
	const restoreConf = () => {
		if (!restored) {
			restored = true;
			rmSync(configRoot, { recursive: true, force: true });
		}
	};
	const cleanup = () => {
		restoreConf();
		if (e2eHome && existsSync(e2eHome)) {
			rmSync(e2eHome, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
		}
		for (const directory of externalData) rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
	};
	const interrupt = async (code) => {
		await Promise.all([...activeChildren].map(killProcessGroup));
		cleanup(); await fixture.close(); await accountBFixture.close(); process.exit(code);
	};
	process.on("exit", cleanup);
	process.on("SIGINT", () => { void interrupt(130); });
	process.on("SIGTERM", () => { void interrupt(143); });

	const conf = JSON.parse(originalConf);
	if (conf.identifier !== "com.qzq.zpet") {
		throw new Error(`unexpected production identifier snapshot: ${conf.identifier}`);
	}
	const overlay = createE2eCapabilityOverlay({
		capabilitiesDirectory: join(REPO_ROOT, "src-tauri", "capabilities"), identifier: E2E_IDENTIFIER,
	});
	overlay.bundle = { createUpdaterArtifacts: false };
	// The shell turns a chat window close request into a collapse and keeps the window
	// (ZP-2026-0186). The connection-entry action reopens the chat window cold inside one
	// process, so the driver in `main` destroys it explicitly; only this isolated artifact grants that.
	overlay.app.security.capabilities.push({
		identifier: "ai-release-e2e-destroy", local: true, windows: ["main"], permissions: ["core:window:allow-destroy"],
	});
	if (platform() === "darwin") {
		// The harness orchestrates long probes in a window that can be covered
		// by other apps. Keep only this isolated test WebView running offscreen.
		overlay.app.windows = conf.app.windows.map((window) => ({ ...window, backgroundThrottling: "disabled" }));
	}
	writeFileSync(configOverlay, JSON.stringify(overlay, null, 2));
	log(`identifier switched to ${E2E_IDENTIFIER}`);

	e2eHome = createAiReleaseTemporaryDirectory("zpet-ai-release-e2e-home-");
	prepareAiReleaseProfile(e2eHome);
	log(`isolated credentials HOME: ${e2eHome}`);

	const actionReports = [];
	const orchestratorChecks = [];
	const allStdout = [];
	const allFixtureObservations = [];
	let aborted = false;
	const buildSnapshot = { commit: gitCommit(), workingTreeDirty: gitWorkingTreeDirty() };
	/** 隔离 AppLocalData 里的 canonical AI 设置文件；由 fault-seed 建好后定位。 */
	let faultTargetFile = null;
	const faultInjections = [];

	try {
		if (!existsSync(DEBUG_BINARY)) {
			log("building debug binary (first run may take a while)...");
		}
		await run(process.execPath, [join(REPO_ROOT, "node_modules", "@tauri-apps", "cli", "tauri.js"), "build", "--debug",
			...(platform() === "darwin" ? ["--bundles", "app"] : ["--no-bundle"]), "--config", configOverlay], {
			timeoutMs: BUILD_TIMEOUT_MS,
			env: { CARGO_TARGET_DIR, VITE_ZPET_NATIVE_SURFACE_SPIKE: "", VITE_ZPET_DCOMP_PERSIST: "", VITE_ZPET_DCOMP_FLIP_SMOKE: "" },
		});
		if (platform() === "darwin") {
			const app = join(configRoot, "installed", "z-pet.app");
			mkdirSync(dirname(app), { recursive: true });
			cpSync(join(CARGO_TARGET_DIR, "debug", "bundle", "macos", "z-pet.app"), app, { recursive: true });
			binary = join(app, "Contents", "MacOS", "z-pet");
		} else {
			const installed = join(configRoot, "installed");
			mkdirSync(installed);
			binary = join(installed, "z-pet.exe");
			cpSync(DEBUG_BINARY, binary);
			cpSync(join(REPO_ROOT, "src-tauri", "binaries", "zpet-node-x86_64-pc-windows-msvc.exe"), join(installed, "zpet-node.exe"));
			for (const name of ["pi", "skills"]) cpSync(join(REPO_ROOT, "src-tauri", "resources", name), join(installed, name), { recursive: true });
		}
		runtimeReceipt = await inspectAiReleaseRuntime({ binary, env: createAiReleaseEnvironment(e2eHome, fixtureOrigin, "fresh", join(configRoot, "runtime-result.json")) });
		assertCheck(orchestratorChecks, "runtime:bundled-pi-ready", runtimeReceipt.selfCheck.ok, true, runtimeReceipt.selfCheck.ok);

		for (const action of AI_RELEASE_E2E_ACTIONS) {
			if (filterActions && !filterActions.includes(action)) {
				continue;
			}
			if (aborted) {
				actionReports.push({ action, status: "skipped", checks: [], failedChecks: [] });
				continue;
			}
			fixture.clearObservations();
			accountBFixture.clearObservations();
			log(`running app action: ${action}`);
			const actionFixtureOrigin = action === "connection-entry"
				? `${fixtureOrigin}?account-b=${encodeURIComponent(accountBOrigin)}`
				: fixtureOrigin;
			const resultFile = join(e2eHome, "result-" + action + ".json");
			// ---- 真实文件系统故障注入（读 / 写权限） ----------------------
			const injectionMode = AI_RELEASE_FAULT_FILE_INJECTIONS[action];
			let activePreviousMode;
			if (injectionMode) {
				if (!faultTargetFile) {
					assertCheck(orchestratorChecks, "fault:" + action + ":target-file", false, "located canonical ai-settings.json", "missing");
					actionReports.push({ action, status: "skipped", checks: [], failedChecks: [{ id: action + ":fault-target", ok: false }] });
					aborted = true;
					continue;
				}
				const applied = applyAiSettingsFault(faultTargetFile, injectionMode);
				assertCheck(orchestratorChecks, "fault:" + action + ":fs-injection-effective", applied.effective, true, applied.detail);
				faultInjections.push({ action, mode: injectionMode, effective: applied.effective, detail: applied.detail });
				activePreviousMode = applied.previousMode;
				if (!applied.effective) {
					// 注入无效（例如以 root 运行）时不能把"没注入"当成通过。
					clearAiSettingsFault(faultTargetFile, injectionMode, { previousMode: applied.previousMode });
					actionReports.push({ action, status: "skipped", checks: [], failedChecks: [{ id: action + ":fault-ineffective", ok: false }] });
					aborted = true;
					continue;
				}
			}
			const seamFault = AI_RELEASE_FAULT_SEAM_ENV[action];
			let runResult;
			try {
				runResult = await runE2eBinary(binary, action, e2eHome, actionFixtureOrigin, resultFile,
					seamFault ? { env: { ZPET_AI_PERSISTENCE_E2E_FAULT: seamFault } } : {});
			} finally {
				if (injectionMode && faultTargetFile) {
					clearAiSettingsFault(faultTargetFile, injectionMode, { previousMode: activePreviousMode });
					// 恢复本身也要验证：一次没恢复干净的注入会污染后续动作。
					const restored = verifyAiSettingsFault(faultTargetFile, injectionMode);
					assertCheck(orchestratorChecks, "fault:" + action + ":fs-injection-cleared", restored.effective === false,
						"read and write permitted again", restored.detail);
				}
			}
			const { result: report, stdout, stderr } = runResult;
			for (const [label, source] of [["A", fixture], ["B", accountBFixture]]) {
				const coverage = source.observationCoverage();
				assertCheck(orchestratorChecks, "fixture:" + action + ":account-" + label + "-complete", coverage.complete, 0, coverage.dropped);
			}
			allStdout.push(stdout, stderr);
			const validChecks = Array.isArray(report?.checks) && report.checks.length > 0
				&& report.checks.every((check) => typeof check?.id === "string" && typeof check?.ok === "boolean");
			if (!runResult.valid || runResult.exitCode !== 0 || runResult.timedOut || runResult.overflow
				|| report?.operation !== action || !validChecks) {
				actionReports.push({ action, status: "invalid-result", checks: [], failedChecks: [{ id: action + ":complete-result", ok: false,
					expected: "matching complete result and clean exit", actual: { exitCode: runResult.exitCode, timedOut: runResult.timedOut, overflow: runResult.overflow, validChecks } }] });
				log("action " + action + ": invalid-result (exit " + runResult.exitCode + ")");
				if (stderr.trim()) log("action " + action + " stderr tail:\n" + stderr.slice(-3000));
				actionReports.at(-1).facts = {
					stderrTail: redactFixtureSecrets(stderr.slice(-3000)),
					stdoutTail: redactFixtureSecrets(stdout.slice(-3000)),
					frames: runResult.frames?.length ?? 0,
				};
				aborted = true;
				continue;
			}

			const failedChecks = (report.checks ?? []).filter((check) => !check.ok);
			actionReports.push({
				action,
				status: report.status,
				facts: report.facts ?? {},
				checkCount: (report.checks ?? []).length,
				failedChecks,
				error: report.error,
				checks: report.checks ?? [],
			});
			log(`action ${action}: ${report.status} (${(report.checks ?? []).length - failedChecks.length}/${(report.checks ?? []).length} checks ok)`);
			if (report.error) {
				log(`action ${action} error: ${report.error}`);
			}
			if (failedChecks.length > 0 || typeof report.status !== "string" || !report.status.endsWith("-ok")) {
				aborted = true;
			}
			if (report.error || failedChecks.length > 0) {
				// 失败时附带进程 stderr 尾部，帮助定位二级窗口 / 原生错误。
				const stderrTail = stderr.slice(-1500).trim();
				if (stderrTail) {
					log(`action ${action} stderr tail:\n${stderrTail}`);
				}
			}

			// ---- 编排层 fixture 观察 / secret 断言 -----------------------
			const observations = fixture.observations();
			// fault-seed 之后才能定位 canonical 设置文件（由该动作真实落盘）。
			if (action === "fault-seed" && !aborted) {
				// 非默认 identifier 的实例由壳层隔离到 application support 下的 profile；
				// 设置文件在其 data/settings 分区（ZP-2026-0181）。
				const located = findAiSettingsFile(
					appDataCandidates(e2eHome).map((root) => join(root, "profile", "data", "settings")),
				);
				assertCheck(orchestratorChecks, "fault:canonical-settings-file-located", Boolean(located.file), 1,
					located.file ? "<isolated-profile>/data/settings/ai-settings.json" : located.error);
				if (located.file) faultTargetFile = located.file;
				else aborted = true;
			}
			allFixtureObservations.push(...observations.map((entry) => ({ action, ...(action === "connection-entry" ? { fixtureAccount: "A" } : {}), ...entry })));
			for (const check of createModelPoolObservationChecks(action, observations)) {
				assertCheck(orchestratorChecks, check.id, check.ok, check.expected, check.actual);
			}
			if (action === "connection-entry") {
				const accountBObservations = accountBFixture.observations();
				allFixtureObservations.push(...accountBObservations.map((entry) => ({ action, fixtureAccount: "B", ...entry })));
				for (const check of createConnectionEntryObservationChecks(observations, accountBObservations)) {
					assertCheck(orchestratorChecks, check.id, check.ok, check.expected, check.actual);
				}
			}
			if (action === "configure") {
				for (const check of createResponsesProbeObservationChecks(observations)) {
					assertCheck(orchestratorChecks, check.id, check.ok, check.expected, check.actual);
				}
				const guardedChats = observations.filter((entry) =>
					entry.scenario === "guarded" && entry.method === "POST" && entry.path.endsWith("/chat/completions"));
				assertCheck(orchestratorChecks, "fixture:guarded-chats-sent-authorization",
					guardedChats.length > 0 && guardedChats.every((entry) => entry.authorization === "present"),
					"present", guardedChats.length > 0 ? guardedChats[0].authorization : "no-request");
				const staleKeyRejections = observations.filter((entry) => entry.note === "wrong-token");
				assertCheck(orchestratorChecks, "fixture:stale-key-rejected",
					staleKeyRejections.length > 0, ">0", staleKeyRejections.length);
				const noauthCalls = observations.filter((entry) => entry.scenario === "noauth");
				assertCheck(orchestratorChecks, "fixture:noauth-never-received-authorization",
					noauthCalls.length > 0 && noauthCalls.every((entry) => entry.authorization === "absent"),
					"absent", noauthCalls.length > 0 ? noauthCalls[0].authorization : "no-request");
				const codingDiscovery = observations.filter((entry) =>
					entry.scenario === "zhipu" && entry.method === "GET" && entry.path.startsWith("/api/coding/paas/v4/models"));
				assertCheck(orchestratorChecks, "fixture:zhipu-coding-discovery-path",
					codingDiscovery.length > 0, ">0", codingDiscovery.length);
				const outOfPlan = observations.filter((entry) => entry.note === "out-of-plan-model");
				assertCheck(orchestratorChecks, "fixture:zhipu-out-of-plan-model-observed",
					outOfPlan.length > 0, ">0", outOfPlan.length);
				const serializedObservations = JSON.stringify(observations);
				for (const secret of AI_LOOPBACK_FIXTURE_SECRET_TOKENS) {
					assertCheck(orchestratorChecks, `fixture:observations-never-contain-secret[${secret.id}]`,
						serializedObservations.includes(secret.value) === false, false,
						serializedObservations.includes(secret.value));
				}
			}
			if (action === "restart") {
				const firstMessage = observations.filter((entry) =>
					entry.scenario === "guarded" && entry.method === "POST" && entry.path.endsWith("/chat/completions")
					&& entry.authorization === "present" && entry.modelId === "loopback-primary");
				assertCheck(orchestratorChecks, "fixture:restart-first-message-used-saved-credential",
					firstMessage.length > 0, ">0", firstMessage.length);
			}
			if (action === "cross-window") {
				const chatWindowTest = observations.filter((entry) =>
					entry.scenario === "guarded" && entry.authorization === "present");
				assertCheck(orchestratorChecks, "fixture:cross-window-test-from-second-window",
					chatWindowTest.length > 0, ">0", chatWindowTest.length);
			}
		}

		// ---- 故障注入的跨动作一致性（重启读回 / 晚到窗口 / 写失败） ------
		for (const check of createFaultInjectionActionChecks(actionReports)) {
			assertCheck(orchestratorChecks, check.id, check.ok, check.expected, check.actual);
		}

		// ---- secret 泄漏扫描 -------------------------------------------
		// 逐一扫描 fixture 导出的全部合成 token：轮换场景里的“旧 Key”与
		// “当前 Key”一样，都不能进入 stdout、报告或 credentials.json 之外的
		// 任何隔离文件（ZP-2026-0093 阶段审查收口）。
		const allStdoutText = allStdout.join("\n");
		for (const secret of AI_LOOPBACK_FIXTURE_SECRET_TOKENS) {
			assertCheck(orchestratorChecks, `secret:not-in-app-stdout[${secret.id}]`,
				allStdoutText.includes(secret.value) === false, false,
				allStdoutText.includes(secret.value));
		}
		// Browser profiles contain business Local Storage / IndexedDB; scan them too.
		secretScan = await scanAiReleaseSecretsWhenSettled([e2eHome, ...externalData], join(e2eHome, ".zpet", "credentials.json"));
		assertCheck(orchestratorChecks, "secret:all-business-files-scanned", secretScan.complete, true, secretScan.complete);
		for (const secret of AI_LOOPBACK_FIXTURE_SECRET_TOKENS) {
			const leaks = secretScan.leaks.filter((entry) => entry.tokenId === secret.id);
			assertCheck(orchestratorChecks, "secret:not-in-isolated-home-outside-credentials-file[" + secret.id + "]", leaks.length === 0, 0, leaks.length);
		}

		const report = {
			schema: "zpet-ai-release-e2e/2",
			meta: {
				generatedAt: new Date().toISOString(),
				platform: platform(),
				release: release(),
				arch: arch(),
				node: process.version,
				...buildSnapshot,
				identifier: E2E_IDENTIFIER,
				binary: "<isolated-installed-app>",
				runtime: runtimeReceipt,
				runMode: filterActions ? "subset" : "full",
				fixture: fixtureOrigin,
				...(actionReports.some((entry) => entry.action === "connection-entry") ? { connectionEntryAccountBFixture: accountBOrigin } : {}),
				entry: `npm run ops:ai-release-e2e${filterActions ? ` -- --action ${filterActions.join(",")}` : ""}`,
				renderer: "WebView（DComp 不在默认门禁内）",
				/** 已扫描的合成 token 清单（只含 id，绝不写入值）。 */
				secretsScanned: AI_LOOPBACK_FIXTURE_SECRET_TOKENS.map((secret) => secret.id),
				/** 故障注入手段：seam = 验收视图注入，file = 隔离 profile 真实权限注入。 */
				faultInjection: {
					settingsFile: "<isolated-profile>/data/settings/ai-settings.json",
					seam: Object.entries(AI_RELEASE_FAULT_SEAM_ENV).map(([action, fault]) => ({ action, fault, mechanism: "canonical-store-seam" })),
					file: faultInjections,
				},
			},
			outcome: "pending",
			secretScan,
			actions: actionReports,
			orchestratorChecks,
			fixtureObservationSummary: summarizeObservations(allFixtureObservations),
			fixtureObservations: allFixtureObservations,
			coverage: {
				covered: [
					"全新安装 / 无配置 / 首启向导 offer / 聊天 readiness blocked（fresh）",
					"真实模型池首次添加 / 仅保存零请求 / 已有服务复用追加 / 保存后验证 / 精确非默认模型 composer 回复（model-pool-only-save / model-pool-verify-chat）",
					"真实 renderer 删除全部模型含最后一项 / 服务与凭据保留 / 冷启动仍为空 / 复用服务重新添加后新对话使用唯一模型发送（model-pool-restart-delete / model-pool-empty-readd）",
					"API Key 推荐路径保存→错 Key 失败→轮换修复→连接测试验证（configure）",
					"无 Key 本地 OpenAI-compatible 服务保存、测试与首条消息（configure）",
					"智谱 BigModel / Z.ai 通用与 Coding Plan endpoint、/models 发现与套餐外模型（configure）",
					"HTTP 401 / 402 / 403 / 429 / 5xx / 超时 / DNS / 连接拒绝 / 坏响应（configure 失败矩阵）",
					"原生 Responses completed / 预算耗尽但有文本通过；failed / cancelled / queued / in_progress / 过滤 / reasoning-only / refusal / 空文本 / 缺失或未知状态 / error / 坏 JSON / 提前 EOF 失败（configure）",
					"Responses 每次 wire 请求为 max_output_tokens=16、store=false、stream=true 与固定合成输入；预算不支持时不去掉预算重试；headers 后挂起超时并释放请求（configure）",
					"Responses 验证状态、失败后模型保留与修复；编辑 / 删除后的在途旧结果拒绝；冷启动读回有效验证记录（configure / restart）",
					"保存后旧测试结果失效（testRevision）与旧 Key 不被误用（configure）",
					"流式首块后失败→修复后完成（configure）",
					"冷重启读回连接 / 验证状态 / 凭据并发送首条消息（restart）",
					"跨窗口设置刷新（pet-chat 标签第二窗口 refresh，cross-window）",
					"凭据密封 / 恢复（pet-console 标签第二窗口，脱敏摘要，backup）",
					"真实模型池 -> 新 / 已有聊天窗口 -> 非默认模型无需选模 -> composer/native streaming 双 loopback 账号发送，旧历史保留与关闭重开（connection-entry）",
					"隔离 profile 加载超时：canonical 加载挂起 → degraded(timeout) → 真实控制台只读失败表面（重试按钮、隐藏添加模型）→ 点击重试恢复 → 旧 attempt 晚到结果不覆盖已就绪实例（fault-load-timeout）",
					"隔离 profile 晚到恢复：第二 pet-chat 窗口同一超时故障、不重试，靠晚到 ready 自行恢复并读到同一 canonical 记录（fault-load-timeout 二级窗口）",
					"隔离 profile 读权限失败：真实 EACCES → degraded(load-failed)（非 timeout）→ 重试仍降级、控制台保持只读失败表面 → 第二 pet-chat 窗口同因降级（无主/从窗口双状态，fault-settings-read-denied）",
					"隔离 profile 磁盘写入失败：canonical 文件只读 → 保存后 flush 抛原生 IO 错误 → 草稿保留在内存 → 磁盘重读后失败记录不存在、基线与计数不变（fault-settings-write-denied）",
					"故障恢复后冷启动一致：读回与注入前相同的 configurationId / credentialRef / model 与选模，且失败的写入仍不存在（fault-restart-consistent）",
					"删除连接与本机凭据（cleanup）",
					"IPC 边界：批量明文命令不可调用、refs 列表无值、备份命令窗口边界（configure）",
					"全部合成 token（当前 Key 与轮换旧 Key）不出现在 stdout / 报告 / credentials.json 之外的隔离文件（含 WebView 持久网页存储；唯一凭据文件排除见 secretScan.skipped）",
				],
				notCovered: [
					"真实 Provider（真实账号 / 真实账单）——按任务约束只可作为显式补充，未在本门禁中执行",
					"非本次运行平台的桌面 E2E；各支持平台需分别保存完整回执，Linux 不在官方发行范围",
					"DComp 渲染模式（按仓库约定不作为默认发行门禁）",
					"安装器（dmg / nsis）级安装→卸载→重装链路（本门禁使用隔离 debug 安装布局；macOS 为构建 .app，Windows 为独立暂存工件，均非安装器验收）",
					"操作系统 Accessibility 层输入；connection-entry 经真实 DOM composer 触发发送与 native streaming",
					"加载超时以 canonical store seam 注入（真实 store + 生产状态机，延迟 / 挂起首个 attempt）；文件系统权限只能制造立即失败、无法制造慢加载",
					"本机凭据文件（`~/.zpet/credentials.json`）的读 / 写权限故障未注入：Rust 侧在读写前会把目录 / 文件权限重设为 0700 / 0600，chmod 类注入会被应用自身治好，不能作为有效故障证据",
					"崩溃 / 掉电导致的部分写入与文件损坏（非权限类磁盘故障）",
				],
			},
		};
		if (filterActions?.length === 1 && filterActions[0] === "connection-entry" && actionReports[0]?.status === "connection-entry-ok") {
			report.coverage.covered = [
				"真实模型池 -> shell 新建 WebView pet-chat -> 显式模型 -> 实际 composer/native streaming 发送",
				"已有 pet-chat -> 第二服务的同名模型 -> 精确模型无需选模 -> 不同 loopback endpoint 和不同合成凭据真实发送",
				"真实模型总览 A2 行 -> 新建 pet-chat -> A1/A2 中直接使用 A2 无需 picker -> 实际 model=loopback-secondary；连接测试模型及固定默认仍是 A1",
				"真实 A/B 同名模型行 -> 已有 pet-chat 无需 picker -> 两个 loopback endpoint 和独立合成凭据分别真实发送 loopback-primary",
				"SQLite 会话 selection、旧 A 历史、canonical lastUsedModel、固定默认分离与普通关闭重开恢复",
				"两个 loopback fixture 分别校验合成 token，观察 endpoint、model id、stream 与 Authorization 存在性",
				"合成 token 不出现在 stdout、报告或隔离 HOME 的 credentials.json 之外",
			];
			report.coverage.notCovered = [
				"完整 ZP-2026-0093 发行矩阵；本次仅运行 connection-entry 动作",
				"真实 Provider / 真实账号、其他平台、DComp、安装器级验收",
				"草稿 / 附件 / streaming 忙碌竞态、bootstrap 晚到与存储失败由定向自动测试和 UI 验收覆盖",
			];
		} else if (filterActions || aborted) {
			report.coverage.covered = actionReports.filter((entry) => String(entry.status).endsWith("-ok"))
				.map((entry) => `${entry.action}：${entry.checkCount ?? 0} 项 renderer / native 检查`);
			report.coverage.notCovered.unshift(`本次未完整通过的动作：${AI_RELEASE_E2E_ACTIONS.filter((action) => !actionReports.some((entry) => entry.action === action && String(entry.status).endsWith("-ok"))).join("、")}`);
		}

		// 报告本身也要过 secret 扫描：序列化初版 → 并入检查 → 计算终态 → 重新序列化写盘。
		const serializedReportForScan = JSON.stringify(report);
		for (const secret of AI_LOOPBACK_FIXTURE_SECRET_TOKENS) {
			assertCheck(orchestratorChecks, `secret:not-in-report[${secret.id}]`,
				serializedReportForScan.includes(secret.value) === false, false,
				serializedReportForScan.includes(secret.value));
		}

		const overallOk = actionReports.length === (filterActions ? new Set(filterActions).size : AI_RELEASE_E2E_ACTIONS.length) && actionReports.every((entry) => (entry.failedChecks ?? []).length === 0 && String(entry.status).endsWith("-ok"))
			&& orchestratorChecks.every((check) => check.ok);
		report.outcome = overallOk ? (filterActions ? "partial-pass" : "pass") : "fail";
		report.coverage = restrictAiReleaseCoverage(report.coverage, actionReports, orchestratorChecks, overallOk);

		const reportDir = join(REPORT_ROOT, report.meta.generatedAt.replace(/[:.]/g, "-"));
		mkdirSync(reportDir, { recursive: true });
		writeFileSync(join(reportDir, "report.json"), redactFixtureSecrets( `${JSON.stringify(report, null, 2)}\n`));
		writeFileSync(join(reportDir, "report.md"), redactFixtureSecrets( `${renderMarkdownReport(report)}\n`));
		log(`report written to ${reportDir.replace(REPO_ROOT + "/", "")}`);

		if (!overallOk) {
			log("FAILED: P0 scenario checks did not all pass; release gate must block");
			process.exitCode = 1;
		} else {
			log(filterActions ? "SUBSET CHECKS PASSED — full release gate not verified" : "ALL CHECKS PASSED");
		}
	} catch (error) {
		const generatedAt = new Date().toISOString();
		const failedReport = { schema: "zpet-ai-release-e2e/2", outcome: "fail", meta: { generatedAt, ...buildSnapshot, platform: platform(), arch: arch(), runtime: runtimeReceipt ?? null },
			actions: actionReports, orchestratorChecks, error: redactFixtureSecrets(error.message), coverage: { covered: [], notCovered: ["run aborted before complete acceptance"] } };
		const failureDirectory = join(REPORT_ROOT, generatedAt.replace(/[:.]/g, "-"));
		mkdirSync(failureDirectory, { recursive: true });
		writeFileSync(join(failureDirectory, "report.json"), redactFixtureSecrets(JSON.stringify(failedReport, null, 2)) + "\n");
		log("FAILED: " + failedReport.error + "; failure report: " + failureDirectory);
		process.exitCode = 1;
	} finally {
		await Promise.all([...activeChildren].map(killProcessGroup));
		cleanup();
		await fixture.close();
		await accountBFixture.close();
		log("isolated HOME / AppLocalData removed, fixture closed, tauri.conf.json restored");
	}
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isDirectRun) {
	main().catch((error) => {
		console.error(`[ai-release-e2e] FAILED: ${error.message}`);
		process.exit(1);
	});
}
