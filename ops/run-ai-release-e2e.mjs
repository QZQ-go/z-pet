#!/usr/bin/env node
// ZP-2026-0093：AI 模型配置开源发行 E2E 门禁（编排脚本）。
//
// 在隔离 identifier（com.qzq.zpet.e2e，与 preferences / persistence e2e 共用
// 隔离 AppLocalData 但各自清理）+ 隔离 HOME 下，结合本机 loopback provider
// fixture（ops/ai-loopback-provider-fixture.mjs，仅 127.0.0.1、动态端口）多次
// 启动 debug 二进制，覆盖发行矩阵：
//   1. fresh      全新安装 / 无配置 / 首启向导 offer / 聊天 readiness blocked。
//      model-pool-* 真实添加 / 仅保存 / 保存验证 / 精确模型聊天；冷启动删除
//                   最后模型，再次冷启动确认空池并复用服务重新添加。
//   2. configure  API Key 推荐路径（错 Key→修复→验证）、无 Key 本地服务、
//                 智谱四预设（Coding Plan 发现 / 套餐外模型 / 余额）、失败矩阵、
//                 原生 Responses 生成终态 / 输出预算 / 验证状态、
//                 凭据轮换、旧测试结果失效、流式首块后失败→修复、IPC 边界探针。
//   3. restart    冷启动读回连接 / 验证状态 / 凭据，并用同一连接发首条消息。
//   4. cross-window 主窗口改设置后 pet-chat 标签第二窗口 refresh 读到新状态。
//   5. backup     pet-console 标签第二窗口执行凭据密封 / 恢复（脱敏摘要）。
//   6. connection-entry 真实模型池进入聊天，指定非默认模型和双账号发送与重开。
//   7. cleanup    删除全部 e2e 连接与本机凭据。
//
// 全程不使用真实网络、真实 Key 或真实账单；app stdout 与隔离 HOME 内除
// credentials.json 外的文件都会做 secret 泄漏扫描。结果写入脱敏报告
// （local/e2e/ai-release-e2e/<timestamp>/report.{json,md}，local/ 不入库），
// 任何 P0 检查失败都以非零码退出——发行 checklist 把它作为硬门禁。
//
// 用法：npm run ops:ai-release-e2e

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir, platform, release, arch } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { createE2eCapabilityOverlay } from "./e2e-capability-overlay.mjs";
import {
	AI_LOOPBACK_FIXTURE_SECRET_TOKENS,
	AI_LOOPBACK_FIXTURE_STALE_TOKEN,
	startAiLoopbackProviderFixture,
} from "./ai-loopback-provider-fixture.mjs";

// cargo 不在默认 PATH 时（常见安装位置）补上，避免 tauri CLI 找不到工具链。
const cargoBin = join(homedir(), ".cargo", "bin");
if (cargoBin && !process.env.PATH?.includes(cargoBin)) {
	process.env.PATH = `${cargoBin}:${process.env.PATH ?? ""}`;
}

const REPO_ROOT = resolve(new URL(".", import.meta.url).pathname, "..");
const TAURI_CONF = join(REPO_ROOT, "src-tauri", "tauri.conf.json");
const E2E_IDENTIFIER = "com.qzq.zpet.e2e";
const E2E_APP_DATA = join(homedir(), "Library", "Application Support", E2E_IDENTIFIER);
const CARGO_TARGET_DIR = process.env.CARGO_TARGET_DIR
	? resolve(REPO_ROOT, process.env.CARGO_TARGET_DIR)
	: join(REPO_ROOT, "src-tauri", "target");
const DEBUG_BINARY = join(CARGO_TARGET_DIR, "debug", "z-pet");
const RESULT_PREFIX = "ZPET_E2E_RESULT:";
const BUILD_TIMEOUT_MS = 15 * 60 * 1000;
const RUN_TIMEOUT_MS = 240_000;
const REPORT_ROOT = join(REPO_ROOT, "local", "e2e", "ai-release-e2e");
/** 发行 E2E 的 app 动作顺序；fresh 必须先于 configure，restart 依赖 configure。 */
export const AI_RELEASE_E2E_ACTIONS = [
	"fresh", "model-pool-only-save", "model-pool-verify-chat", "model-pool-restart-delete", "model-pool-empty-readd",
	"configure", "restart", "cross-window", "backup", "connection-entry", "cleanup",
];

function log(message) {
	console.log(`[ai-release-e2e] ${message}`);
}

function run(command, args, options = {}) {
	return new Promise((resolveRun, rejectRun) => {
		const child = spawn(command, args, {
			cwd: REPO_ROOT,
			stdio: ["ignore", "pipe", "pipe"],
			env: { ...process.env, ...options.env },
		});
		let stdout = "";
		let stderr = "";
		const timer = setTimeout(() => {
			child.kill("SIGKILL");
			rejectRun(new Error(`command timed out: ${command} ${args.join(" ")}`));
		}, options.timeoutMs ?? RUN_TIMEOUT_MS);
		child.stdout.on("data", (chunk) => { stdout += chunk; });
		child.stderr.on("data", (chunk) => { stderr += chunk; });
		child.on("error", (error) => {
			clearTimeout(timer);
			rejectRun(error);
		});
		child.on("close", (code) => {
			clearTimeout(timer);
			if (code === 0 || options.acceptAnyExit) {
				resolveRun({ stdout, stderr });
			} else {
				rejectRun(new Error(`command failed (${code}): ${command} ${args.join(" ")}\n${stdout.slice(-2000)}\n${stderr.slice(-2000)}`));
			}
		});
	});
}

function killProcessGroup(child) {
	try {
		process.kill(-child.pid, "SIGTERM");
	} catch {
		child.kill("SIGTERM");
	}
}

/** 启动一次 E2E app 进程并捕获全部 ZPET_E2E_RESULT 行（可能多行）。 */
function runE2eBinary(action, e2eHome, fixtureOrigin) {
	const env = {
		ZPET_AI_PERSISTENCE_E2E: "1",
		ZPET_AI_PERSISTENCE_E2E_ACTION: action,
		ZPET_AI_E2E_FIXTURE_BASE: fixtureOrigin,
		ZPET_E2E_EXIT: "1",
		// 发行 E2E 固定 native / genai 路线，避免 Pi 资源自检差异引入非确定性。
		ZPET_AI_BACKEND: "native",
		HOME: e2eHome,
	};
	return new Promise((resolveRun, rejectRun) => {
		const results = [];
		let stdout = "";
		const child = spawn(DEBUG_BINARY, [], {
			cwd: REPO_ROOT,
			stdio: ["ignore", "pipe", "pipe"],
			env: { ...process.env, ...env },
		});
		const timer = setTimeout(() => {
			killProcessGroup(child);
			rejectRun(new Error(`e2e run timed out: action=${action}`));
		}, RUN_TIMEOUT_MS);
		child.stdout.on("data", (chunk) => {
			stdout += chunk;
			for (const line of String(chunk).split("\n")) {
				const marker = line.indexOf(RESULT_PREFIX);
				if (marker >= 0) {
					try {
						results.push(JSON.parse(line.slice(marker + RESULT_PREFIX.length).trim()));
					} catch {
						// 结果行解析失败时跳过，最终按结果数断言。
					}
				}
			}
		});
		let stderr = "";
		child.stderr.on("data", (chunk) => { stderr += chunk; });
		child.on("error", (error) => {
			clearTimeout(timer);
			rejectRun(error);
		});
		child.on("close", () => {
			clearTimeout(timer);
			resolveRun({ results, stdout, stderr });
		});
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

function collectFilesRecursively(root, files = [], depth = 0) {
	if (depth > 8) {
		return files;
	}
	let entries;
	try {
		entries = readdirSync(root, { withFileTypes: true });
	} catch {
		return files;
	}
	for (const entry of entries) {
		const entryPath = join(root, entry.name);
		if (entry.isDirectory()) {
			collectFilesRecursively(entryPath, files, depth + 1);
		} else if (entry.isFile()) {
			try {
				if (statSync(entryPath).size <= 8 * 1024 * 1024) {
					files.push(entryPath);
				}
			} catch {
				// 不可读文件跳过扫描。
			}
		}
	}
	return files;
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
	const responses = observations.filter((entry) => entry.method === "POST" && entry.path.endsWith("/responses") && !entry.outcome?.includes("aborted"));
	const every = (field, expected) => ({
		id: `fixture:responses-${field}`,
		ok: responses.length > 0 && responses.every((entry) => entry[field] === expected),
		expected,
		actual: [...new Set(responses.map((entry) => entry[field] ?? "missing"))].join(","),
	});
	const authenticated = responses.filter((entry) => entry.scenario !== "noauth");
	const unsupported = responses.filter((entry) => entry.scenario === "responses-budget-unsupported");
	const hangAborted = observations.some((entry) => entry.scenario === "responses-headers-hang" && entry.outcome === "client-aborted");
	return [
		{ id: "fixture:responses-probes-observed", ok: responses.length > 0, expected: ">0", actual: responses.length },
		every("maxOutputTokens", 16),
		every("store", false),
		every("stream", false),
		every("minimalProbeInput", true),
		{ id: "fixture:responses-synthetic-credential-used", ok: authenticated.length > 0 && authenticated.every((entry) => entry.authorization === "present"), expected: "present", actual: authenticated.length },
		{ id: "fixture:responses-budget-rejection-not-retried", ok: unsupported.length === 1 && unsupported[0].maxOutputTokens === 16, expected: 1, actual: unsupported.length },
		{ id: "fixture:responses-headers-hang-request-released", ok: hangAborted, expected: true, actual: hangAborted },
	];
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
	if (["model-pool-only-save", "model-pool-restart-delete", "model-pool-empty-readd"].includes(action)) {
		return [{ id: `fixture:${action}-no-provider-requests`, ok: observations.length === 0, expected: 0, actual: observations.length }];
	}
	if (action !== "model-pool-verify-chat") return [];
	const generated = observations.filter((entry) => entry.method === "POST" && entry.path.endsWith("/chat/completions"));
	const verified = generated.filter((entry) => entry.modelId === "loopback-primary" && entry.stream === false);
	const chatted = generated.filter((entry) => entry.modelId === "loopback-secondary" && entry.stream === true);
	return [
		{ id: "fixture:model-pool-save-verified-added-model", ok: verified.length === 1 && verified[0].status === 200, expected: 1, actual: verified.length },
		{ id: "fixture:model-pool-exact-nondefault-model-real-chat", ok: chatted.length === 1 && chatted[0].status === 200, expected: 1, actual: chatted.length },
		{ id: "fixture:model-pool-saved-synthetic-credential-used", ok: generated.length === 2 && generated.every((entry) => entry.authorization === "present"), expected: 2, actual: generated.length },
	];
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
	lines.push(`- 已扫描的合成 token：${report.meta.secretsScanned.join(", ")}（stdout / 报告 / credentials.json 之外的隔离文件）`);
	lines.push(`- 命令：\`${report.meta.entry}\``);
	lines.push(`- 总体结果：**${report.outcome}**`);
	lines.push("");
	lines.push("## App 动作结果");
	lines.push("");
	for (const action of report.actions) {
		const failed = (action.failedChecks ?? []).length > 0;
		lines.push(`### ${action.action}: ${action.status}${failed ? `（${action.failedChecks.length} 项失败）` : "（全部通过）"}`);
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
		console.log("       --action 只运行列出的动作（不重置隔离数据，供调试复用）；完整门禁必须全量运行。");
		return;
	}
	if (platform() !== "darwin") {
		throw new Error("ai release e2e currently targets macOS (AppLocalData layout + loopback fixture)");
	}

	const fixture = startAiLoopbackProviderFixture();
	const { host, port } = await fixture.address();
	const fixtureOrigin = `http://${host}:${port}`;
	log(`loopback fixture listening on ${fixtureOrigin}`);
	const accountBFixture = startAiLoopbackProviderFixture({ token: AI_LOOPBACK_FIXTURE_STALE_TOKEN });
	const accountBAddress = await accountBFixture.address();
	const accountBOrigin = `http://${accountBAddress.host}:${accountBAddress.port}`;

	const originalConf = readFileSync(TAURI_CONF, "utf8");
	const configRoot = mkdtempSync(join(tmpdir(), "zpet-ai-release-e2e-config-"));
	const configOverlay = join(configRoot, "tauri.e2e.json");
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
			rmSync(e2eHome, { recursive: true, force: true });
		}
		if (existsSync(E2E_APP_DATA)) {
			rmSync(E2E_APP_DATA, { recursive: true, force: true });
		}
	};
	process.on("exit", () => { cleanup(); void fixture.close(); void accountBFixture.close(); });
	process.on("SIGINT", () => { cleanup(); void fixture.close(); void accountBFixture.close(); process.exit(130); });
	process.on("SIGTERM", () => { cleanup(); void fixture.close(); void accountBFixture.close(); process.exit(143); });

	const conf = JSON.parse(originalConf);
	if (conf.identifier !== "com.qzq.zpet") {
		throw new Error(`unexpected production identifier snapshot: ${conf.identifier}`);
	}
	writeFileSync(configOverlay, JSON.stringify(createE2eCapabilityOverlay({
		capabilitiesDirectory: join(REPO_ROOT, "src-tauri", "capabilities"),
		identifier: E2E_IDENTIFIER,
		aiStoreMain: true,
	}), null, 2));
	log(`identifier switched to ${E2E_IDENTIFIER}`);

	if (existsSync(E2E_APP_DATA)) {
		rmSync(E2E_APP_DATA, { recursive: true, force: true });
		log("isolated AppLocalData cleaned");
	}
	e2eHome = mkdtempSync(join(tmpdir(), "zpet-ai-release-e2e-home-"));
	log(`isolated credentials HOME: ${e2eHome}`);

	const actionReports = [];
	const orchestratorChecks = [];
	const allStdout = [];
	const allFixtureObservations = [];
	let aborted = false;
	const buildSnapshot = { commit: gitCommit(), workingTreeDirty: gitWorkingTreeDirty() };

	try {
		if (!existsSync(DEBUG_BINARY)) {
			log("building debug binary (first run may take a while)...");
		}
		await run("npx", ["tauri", "build", "--debug", "--no-bundle", "--config", configOverlay], {
			timeoutMs: BUILD_TIMEOUT_MS,
			env: { CARGO_TARGET_DIR },
		});
		if (!existsSync(DEBUG_BINARY)) {
			throw new Error("debug binary missing after build");
		}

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
			const { results, stdout, stderr } = await runE2eBinary(action, e2eHome, actionFixtureOrigin);
			allStdout.push(stdout, stderr);
			const report = results[results.length - 1];
			for (const trace of results.slice(0, -1)) {
				log(`  observe line: ${trace.status} ${JSON.stringify(trace.facts ?? {})}`);
			}
			if (!report || typeof report.status !== "string") {
				actionReports.push({
					action,
					status: "missing-result",
					checks: [],
					failedChecks: [{ id: `${action}:result-line`, ok: false, expected: "ZPET_E2E_RESULT json", actual: "missing" }],
				});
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
				...(action === "connection-entry" ? { checks: report.checks ?? [] } : {}),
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
		const homeFiles = collectFilesRecursively(e2eHome)
			.filter((file) => file !== join(e2eHome, ".zpet", "credentials.json"));
		for (const secret of AI_LOOPBACK_FIXTURE_SECRET_TOKENS) {
			const leakedFiles = [];
			for (const file of homeFiles) {
				try {
					if (readFileSync(file).includes(secret.value)) {
						leakedFiles.push(file.replace(e2eHome, "<e2e-home>"));
					}
				} catch {
					// 不可读文件跳过。
				}
			}
			assertCheck(orchestratorChecks, `secret:not-in-isolated-home-outside-credentials-file[${secret.id}]`,
				leakedFiles.length === 0, 0, leakedFiles.length);
			if (leakedFiles.length > 0) {
				log(`leaked files for ${secret.id} (paths sanitized): ${leakedFiles.join(", ")}`);
			}
		}

		const report = {
			schema: "zpet-ai-release-e2e/1",
			meta: {
				generatedAt: new Date().toISOString(),
				platform: platform(),
				release: release(),
				arch: arch(),
				node: process.version,
				...buildSnapshot,
				identifier: E2E_IDENTIFIER,
				binary: DEBUG_BINARY,
				fixture: fixtureOrigin,
				...(actionReports.some((entry) => entry.action === "connection-entry") ? { connectionEntryAccountBFixture: accountBOrigin } : {}),
				entry: `npm run ops:ai-release-e2e${filterActions ? ` -- --action ${filterActions.join(",")}` : ""}`,
				renderer: "WebView（DComp 不在默认门禁内）",
				/** 已扫描的合成 token 清单（只含 id，绝不写入值）。 */
				secretsScanned: AI_LOOPBACK_FIXTURE_SECRET_TOKENS.map((secret) => secret.id),
			},
			outcome: "pending",
			actions: actionReports,
			orchestratorChecks,
			fixtureObservationSummary: summarizeObservations(allFixtureObservations),
			fixtureObservations: allFixtureObservations,
			coverage: {
				covered: [
					"全新安装 / 无配置 / 首启向导 offer / 聊天 readiness blocked（fresh）",
					"真实模型池首次添加 / 仅保存零请求 / 已有服务复用追加 / 保存后验证 / 精确非默认模型 composer 回复（model-pool-only-save / model-pool-verify-chat）",
					"真实 renderer 删除全部模型含最后一项 / 服务与凭据保留 / 冷启动仍为空 / 复用服务重新添加（model-pool-restart-delete / model-pool-empty-readd）",
					"API Key 推荐路径保存→错 Key 失败→轮换修复→连接测试验证（configure）",
					"无 Key 本地 OpenAI-compatible 服务保存、测试与首条消息（configure）",
					"智谱 BigModel / Z.ai 通用与 Coding Plan endpoint、/models 发现与套餐外模型（configure）",
					"HTTP 401 / 402 / 403 / 429 / 5xx / 超时 / DNS / 连接拒绝 / 坏响应（configure 失败矩阵）",
					"原生 Responses completed / 预算耗尽但有文本通过；failed / cancelled / queued / in_progress / 过滤 / reasoning-only / refusal / 空文本 / 缺失或未知状态 / error / 坏 JSON / 提前 EOF 失败（configure）",
					"Responses 每次 wire 请求为 max_output_tokens=16、store=false、stream=false 与固定合成输入；预算不支持时不去掉预算重试；headers 后挂起超时并释放请求（configure）",
					"Responses 验证状态、失败后模型保留与修复；编辑 / 删除后的在途旧结果拒绝；冷启动读回有效验证记录（configure / restart）",
					"保存后旧测试结果失效（testRevision）与旧 Key 不被误用（configure）",
					"流式首块后失败→修复后完成（configure）",
					"冷重启读回连接 / 验证状态 / 凭据并发送首条消息（restart）",
					"跨窗口设置刷新（pet-chat 标签第二窗口 refresh，cross-window）",
					"凭据密封 / 恢复（pet-console 标签第二窗口，脱敏摘要，backup）",
					"真实模型池 -> 新 / 已有聊天窗口 -> 非默认模型无需选模 -> composer/native streaming 双 loopback 账号发送，旧历史保留与关闭重开（connection-entry）",
					"删除连接与本机凭据（cleanup）",
					"IPC 边界：批量明文命令不可调用、refs 列表无值、备份命令窗口边界（configure）",
					"全部合成 token（当前 Key 与轮换旧 Key）不出现在 stdout / 报告 / credentials.json 之外的隔离文件",
				],
				notCovered: [
					"真实 Provider（真实账号 / 真实账单）——按任务约束只可作为显式补充，未在本门禁中执行",
					"Windows / Linux 桌面 E2E（脚本当前仅 macOS；AppLocalData 布局与权限路径未在其他平台复验）",
					"DComp 渲染模式（按仓库约定不作为默认发行门禁）",
					"安装器（dmg / nsis）级安装→卸载→重装链路（本门禁使用 debug 二进制 + 隔离 identifier）",
					"操作系统 Accessibility 层输入；connection-entry 经真实 DOM composer 触发发送与 native streaming",
					"持久化加载超时 / 凭据文件权限失败 / 磁盘写入失败的实机注入（由单元与 bootstrap 测试覆盖，未在桌面 E2E 中注入）",
				],
			},
		};
		if (filterActions?.length === 1 && filterActions[0] === "connection-entry") {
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
				"真实 Provider / 真实账号、Windows / Linux、DComp、安装器级验收",
				"草稿 / 附件 / streaming 忙碌竞态、bootstrap 晚到与存储失败由定向自动测试和 UI 验收覆盖",
			];
		} else if (filterActions) {
			report.coverage.covered = actionReports.filter((entry) => entry.status.endsWith("-ok"))
				.map((entry) => `${entry.action}：${entry.checkCount ?? 0} 项 renderer / native 检查`);
			report.coverage.notCovered.unshift(`本次为筛选运行，未执行动作：${AI_RELEASE_E2E_ACTIONS.filter((action) => !filterActions.includes(action)).join("、")}`);
		}

		// 报告本身也要过 secret 扫描：序列化初版 → 并入检查 → 计算终态 → 重新序列化写盘。
		const serializedReportForScan = JSON.stringify(report);
		for (const secret of AI_LOOPBACK_FIXTURE_SECRET_TOKENS) {
			assertCheck(orchestratorChecks, `secret:not-in-report[${secret.id}]`,
				serializedReportForScan.includes(secret.value) === false, false,
				serializedReportForScan.includes(secret.value));
		}

		const overallOk = actionReports.every((entry) => (entry.failedChecks ?? []).length === 0 && String(entry.status).endsWith("-ok"))
			&& orchestratorChecks.every((check) => check.ok);
		report.outcome = overallOk ? "pass" : "fail";

		const reportDir = join(REPORT_ROOT, report.meta.generatedAt.replace(/[:.]/g, "-"));
		mkdirSync(reportDir, { recursive: true });
		writeFileSync(join(reportDir, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
		writeFileSync(join(reportDir, "report.md"), `${renderMarkdownReport(report)}\n`);
		log(`report written to ${reportDir.replace(REPO_ROOT + "/", "")}`);

		if (!overallOk) {
			log("FAILED: P0 scenario checks did not all pass; release gate must block");
			process.exitCode = 1;
		} else {
			log("ALL CHECKS PASSED");
		}
	} finally {
		cleanup();
		await fixture.close();
		await accountBFixture.close();
		log("isolated HOME / AppLocalData removed, fixture closed, tauri.conf.json restored");
	}
}

const isDirectRun = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isDirectRun) {
	main().catch((error) => {
		console.error(`[ai-release-e2e] FAILED: ${error.message}`);
		process.exit(1);
	});
}
