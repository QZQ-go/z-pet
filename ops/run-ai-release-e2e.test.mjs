import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, test, vi } from "vitest";

import { AI_LOOPBACK_FIXTURE_SECRET_TOKENS, AI_LOOPBACK_FIXTURE_SCENARIO_IDS } from "./ai-loopback-provider-fixture.mjs";
import { AI_RELEASE_E2E_ACTIONS, AI_RELEASE_FAULT_FILE_INJECTIONS, AI_RELEASE_FAULT_SEAM_ENV, createAiReleaseEnvironment, createAiReleaseTemporaryDirectory, createConnectionEntryObservationChecks, createFaultInjectionActionChecks, createModelPoolObservationChecks, createResponsesProbeObservationChecks, killProcessGroup, parseAiReleaseResult, prepareAiReleaseProfile, restrictAiReleaseCoverage, run, runE2eBinary, scanAiReleaseSecrets, scanAiReleaseSecretsWhenSettled } from "./run-ai-release-e2e.mjs";
import { createE2eFailureMatrix, createE2eResponsesProbeMatrix } from "../src/bootstrap/e2e-ai-persistence-view";
import { resolveAiConnectionFailureRecovery } from "../src/ai/ai-connection-test-semantics";

// ZP-2026-0093：发行 E2E 的确定性契约测试。
// 把 ops 编排、E2E view 的期望矩阵与 0089 的前端语义契约对齐，
// 防止场景、期望分类与修复方向在三处漂移。

const matrix = createE2eFailureMatrix("http://127.0.0.1:65530");
const temporaryDirectories = [];
function temporaryDirectory() {
	const directory = mkdtempSync(join(tmpdir(), "zpet ai release regression "));
	temporaryDirectories.push(directory);
	return directory;
}
afterEach(() => {
	for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("发行 E2E 完整结果解析", () => {
	const completed = { operation: "configure", status: "configure-ok", checks: [{ id: "配置完成", ok: true }], facts: { label: "中文与😀" } };
	const observe = { operation: "observe", status: "observe-chat-ready", checks: [], facts: { stage: "ready" } };
	const frame = (value) => "ZPET_E2E_RESULT:" + JSON.stringify(value) + String.fromCharCode(10);

	test("从完整缓冲区解析被分块的 JSON，保留中文并忽略观察帧", () => {
		const line = frame(completed);
		const stdout = ["startup log", frame(observe), line.slice(0, 11), line.slice(11, 45), line.slice(45), frame(observe)].join("");
		const parsed = parseAiReleaseResult(stdout);
		expect(parsed.valid).toBe(true);
		expect(parsed.result).toEqual(completed);
		expect(parsed.frames).toHaveLength(3);
	});

	test("结果文件与 stdout 相同是同一回执，Windows 可仅使用文件", () => {
		const file = join(temporaryDirectory(), "result.json");
		writeFileSync(file, JSON.stringify(completed));
		expect(parseAiReleaseResult(frame(observe) + frame(completed), file)).toMatchObject({ valid: true, result: completed });
		expect(parseAiReleaseResult(frame(observe), file)).toMatchObject({ valid: true, result: completed });
	});

	test("双载体冲突、重复主帧与任何损坏回执均拒绝", () => {
		const file = join(temporaryDirectory(), "result.json");
		writeFileSync(file, JSON.stringify({ ...completed, status: "configure-failed" }));
		expect(parseAiReleaseResult(frame(completed), file).valid).toBe(false);
		writeFileSync(file, JSON.stringify(completed));
		expect(parseAiReleaseResult(frame(completed) + frame(completed), file).valid).toBe(false);
		expect(parseAiReleaseResult(frame(completed) + "ZPET_E2E_RESULT:{", file).valid).toBe(false);
		writeFileSync(file, "incomplete JSON {");
		expect(parseAiReleaseResult(frame(completed), file).valid).toBe(false);
	});

	test("无帧、仅观察帧、仅观察结果文件均不能当作完成", () => {
		const file = join(temporaryDirectory(), "result.json");
		expect(parseAiReleaseResult("unrelated logs").valid).toBe(false);
		expect(parseAiReleaseResult(frame(observe)).valid).toBe(false);
		writeFileSync(file, JSON.stringify(observe));
		expect(parseAiReleaseResult("", file).valid).toBe(false);
	});

	test.each([null, true, "not a receipt", [], {}])("非主结果形状不能成为有效帧：%j", (value) => {
		expect(parseAiReleaseResult(frame(value)).valid).toBe(false);
	});
});

describe("发行 E2E 进程环境隔离", () => {
	test.each(["darwin", "win32"])("清理 %s 的执行覆盖、代理和真实 provider 凭据", (targetPlatform) => {
		const home = temporaryDirectory();
		const parent = { HOME: "/real/home", USERPROFILE: "C:/real/profile", PATH: "/developer/bin",
			ZPET_PI_NODE: "/private/node", ZPET_PI_LIVE_ACCEPTANCE: "1", ZPET_AI_BACKEND: "native",
			NODE_OPTIONS: "--require secret-module", NODE_PATH: "private-modules", HTTPS_PROXY: "http://proxy", http_proxy: "http://proxy", ALL_PROXY: "socks://proxy",
			OPENAI_API_KEY: "real-key-placeholder", ANTHROPIC_ACCESS_TOKEN: "real-token-placeholder", SERVICE_AUTH_TOKEN: "real-token-placeholder",
			VITE_ZPET_DCOMP_PERSIST: "1", VITE_ZPET_NATIVE_SURFACE_SPIKE: "1", ZPET_DCOMP_SOLID_SMOKE: "1", SystemRoot: "C:/Windows", KEEP_PUBLIC_SETTING: "yes" };
		const original = { ...parent };
		const resultFile = join(home, "result.json");
		const env = createAiReleaseEnvironment(home, "http://127.0.0.1:45678", "configure", resultFile, parent, targetPlatform);
		expect(parent).toEqual(original);
		expect(env).toMatchObject({ HOME: home, ZPET_AI_PERSISTENCE_E2E: "1", ZPET_AI_PERSISTENCE_E2E_ACTION: "configure", ZPET_AI_E2E_FIXTURE_BASE: "http://127.0.0.1:45678", ZPET_E2E_RESULT_FILE: resultFile, ZPET_E2E_EXIT: "1", ZPET_CHAT_DIAGNOSTICS: "off", NO_PROXY: "127.0.0.1,localhost", KEEP_PUBLIC_SETTING: "yes" });
		for (const name of ["ZPET_PI_NODE", "ZPET_PI_LIVE_ACCEPTANCE", "ZPET_AI_BACKEND", "NODE_OPTIONS", "NODE_PATH", "HTTPS_PROXY", "http_proxy", "ALL_PROXY", "OPENAI_API_KEY", "ANTHROPIC_ACCESS_TOKEN", "SERVICE_AUTH_TOKEN", "VITE_ZPET_DCOMP_PERSIST", "VITE_ZPET_NATIVE_SURFACE_SPIKE", "ZPET_DCOMP_SOLID_SMOKE"]) expect(env).not.toHaveProperty(name);
		if (targetPlatform === "win32") expect(env).toMatchObject({ USERPROFILE: home, APPDATA: join(home, "AppData", "Roaming"), LOCALAPPDATA: join(home, "AppData", "Local"), WEBVIEW2_USER_DATA_FOLDER: join(home, "webview2"), SystemRoot: "C:/Windows" });
		else expect(env.PATH).toBe("/usr/bin:/bin");
	});

	test("Windows 大小写变体和 SDK 账号文件入口不能继承到验收进程", () => {
		const names = ["openai_api_key", "Anthropic_Api_Key", "anthropic_oauth_token", "GOOGLE_APPLICATION_CREDENTIALS"];
		const parent = Object.fromEntries(names.map((name) => [name, "private-placeholder"]));
		const home = temporaryDirectory();
		const env = createAiReleaseEnvironment(home, "http://127.0.0.1:45678", "fresh", join(home, "result.json"), parent, "win32");
		for (const name of names) expect(env).not.toHaveProperty(name);
	});
});

describe("发行 E2E 流式 secret 扫描", () => {
	function scan(root, credentialsFile = join(root, "credentials.json")) {
		return scanAiReleaseSecrets([root], credentialsFile, AI_LOOPBACK_FIXTURE_SECRET_TOKENS);
	}

	test("超过 8 MiB 的文件尾部和多于十二层目录仍逐 token 扫描", () => {
		const root = temporaryDirectory();
		const token = AI_LOOPBACK_FIXTURE_SECRET_TOKENS[0];
		const big = Buffer.alloc(9 * 1024 * 1024, 0);
		big.write(token.value, big.length - Buffer.byteLength(token.value));
		writeFileSync(join(root, "large.bin"), big);
		const nested = join(root, ...Array.from({ length: 18 }, (_, i) => "level-" + i));
		mkdirSync(nested, { recursive: true });
		writeFileSync(join(nested, "deep.txt"), token.value);
		const result = scan(root);
		expect(result).toMatchObject({ complete: true, filesScanned: 2, bytesScanned: big.length + Buffer.byteLength(token.value) });
		expect(result.leaks).toHaveLength(2);
		expect(result.leaks.every((entry) => entry.tokenId === token.id)).toBe(true);
	});

	test("64 KiB 块边界上的轮换前后 token 均被检测且报告不含值或绝对路径", () => {
		const root = temporaryDirectory();
		for (const [index, token] of AI_LOOPBACK_FIXTURE_SECRET_TOKENS.entries()) {
			const offset = 64 * 1024 - Math.floor(Buffer.byteLength(token.value) / 2);
			const bytes = Buffer.alloc(offset + Buffer.byteLength(token.value) + 100, 0);
			bytes.write(token.value, offset);
			writeFileSync(join(root, "boundary-" + index + ".bin"), bytes);
		}
		const result = scan(root);
		expect(result.complete).toBe(true);
		expect(result.leaks.map((entry) => entry.tokenId).sort()).toEqual(AI_LOOPBACK_FIXTURE_SECRET_TOKENS.map((entry) => entry.id).sort());
		expect(JSON.stringify(result)).not.toContain(root);
		for (const token of AI_LOOPBACK_FIXTURE_SECRET_TOKENS) expect(JSON.stringify(result)).not.toContain(token.value);
	});

	test("仅豁免精确凭据文件，旧备份仍扫描；重复扫描根不重复计数", () => {
		const root = temporaryDirectory();
		const credentials = join(root, "credentials.json");
		const values = AI_LOOPBACK_FIXTURE_SECRET_TOKENS.map((entry) => entry.value).join("|");
		writeFileSync(credentials, values); writeFileSync(credentials + ".backup", values);
		const result = scanAiReleaseSecrets([root, root], credentials);
		expect(result).toMatchObject({ complete: true, filesScanned: 1 });
		expect(result.skipped).toEqual([{ path: "<isolated-0>/credentials.json", reason: "credential-store" }]);
		expect(result.leaks.map((entry) => entry.tokenId).sort()).toEqual(AI_LOOPBACK_FIXTURE_SECRET_TOKENS.map((entry) => entry.id).sort());
	});

	test("Windows WebView 持久网页存储完整扫描，包括 UTF16 编码 token", () => {
		const root = temporaryDirectory();
		const browserStorage = join(root, "webview2", "Default", "Local Storage", "leveldb");
		mkdirSync(browserStorage, { recursive: true });
		writeFileSync(join(browserStorage, "data.ldb"), Buffer.from(AI_LOOPBACK_FIXTURE_SECRET_TOKENS[0].value, "utf16le"));
		const result = scan(root);
		expect(result).toMatchObject({ complete: true, filesScanned: 1, skipped: [] });
		expect(result.leaks).toEqual([{ path: "<isolated-0>/webview2/Default/Local Storage/leveldb/data.ldb", tokenId: AI_LOOPBACK_FIXTURE_SECRET_TOKENS[0].id }]);
	});

	test.skipIf(process.platform === "win32")("内部和断链根 symlink 未被扫描时不能报告 complete", () => {
		const root = temporaryDirectory();
		const alias = join(root, "unscanned-link");
		symlinkSync(join(root, "absent-target"), alias);
		expect(scan(root)).toMatchObject({ complete: false, filesScanned: 0 });
		const rootOnly = scanAiReleaseSecrets([alias], join(root, "credentials.json"));
		expect(rootOnly.complete).toBe(false);
		expect(rootOnly.errors).toHaveLength(1);
	});
});

describe("发行 E2E 动作顺序", () => {
	test("fresh 先于 configure，restart 依赖 configure，cleanup 收尾", () => {
		const indexOf = (action) => AI_RELEASE_E2E_ACTIONS.indexOf(action);
		expect(indexOf("fresh")).toBeGreaterThanOrEqual(0);
		expect(indexOf("fresh")).toBeLessThan(indexOf("configure"));
		expect(indexOf("configure")).toBeLessThan(indexOf("restart"));
		expect(indexOf("cleanup")).toBe(AI_RELEASE_E2E_ACTIONS.length - 1);
	});

	test("包含跨窗口与备份动作", () => {
		expect(AI_RELEASE_E2E_ACTIONS).toContain("cross-window");
		expect(AI_RELEASE_E2E_ACTIONS).toContain("backup");
	});

	test("真实添加与删空冷启动链路先于历史发行矩阵", () => {
		const lifecycle = ["model-pool-only-save", "model-pool-verify-chat", "model-pool-restart-delete", "model-pool-empty-readd"];
		expect(AI_RELEASE_E2E_ACTIONS.slice(1, 5)).toEqual(lifecycle);
		expect(AI_RELEASE_E2E_ACTIONS.indexOf(lifecycle.at(-1))).toBeLessThan(AI_RELEASE_E2E_ACTIONS.indexOf("configure"));
	});

	test("故障注入在正常链路之后、cleanup 之前，且 seed 先于所有注入", () => {
		const indexOf = (action) => AI_RELEASE_E2E_ACTIONS.indexOf(action);
		const order = [
			"connection-entry", "fault-seed", "fault-load-timeout",
			"fault-settings-read-denied", "fault-settings-write-denied", "fault-restart-consistent", "cleanup",
		];
		for (const [index, action] of order.entries()) {
			expect(indexOf(action), action).toBeGreaterThan(-1);
			if (index > 0) expect(indexOf(order[index - 1]), `${order[index - 1]} < ${action}`).toBeLessThan(indexOf(action));
		}
	});
});

describe("故障注入手段", () => {
	test("读 / 写权限走隔离 profile 真实文件注入，加载超时走 canonical seam", () => {
		expect(AI_RELEASE_FAULT_FILE_INJECTIONS).toEqual({
			"fault-settings-read-denied": "read-denied",
			"fault-settings-write-denied": "write-denied",
		});
		expect(AI_RELEASE_FAULT_SEAM_ENV).toEqual({ "fault-load-timeout": "load-hang" });
		for (const action of [...Object.keys(AI_RELEASE_FAULT_FILE_INJECTIONS), ...Object.keys(AI_RELEASE_FAULT_SEAM_ENV)]) {
			expect(AI_RELEASE_E2E_ACTIONS, action).toContain(action);
		}
	});

	test("故障动作与 seam 注入参数在 release 构建中被拒绝", () => {
		const libSource = readFileSync(join(import.meta.dirname, "..", "src-tauri", "src", "lib.rs"), "utf8");
		// 故障动作与 desktop-input 等外部驱动入口同属 debug-only 验收面。
		expect(libSource).toContain('action.starts_with("fault-")');
		// seam 注入参数只在 debug 分支里透传给验收视图。
		expect(libSource).toMatch(/if cfg!\(debug_assertions\) \{[\s\S]*ZPET_AI_PERSISTENCE_E2E_FAULT/);
	});
});

describe("故障注入跨动作断言", () => {
	const baseline = {
		serviceName: "zpet-e2e-fault-baseline",
		configurationId: "ai-connection:fault-baseline",
		credentialRef: "ai-connection:fault-baseline",
		modelId: "fault-model",
		lastUsedConfigurationId: "ai-connection:fault-baseline",
		defaultChatConfigurationId: "ai-connection:fault-baseline",
		configurationCount: 12,
	};
	function facts(overrides = {}) {
		return {
			"fault-seed": { ...baseline },
			"fault-load-timeout": { ...baseline, transitions: "degraded:timeout,ready", attempts: 2, lateRecoveryMs: 2500 },
			"fault-settings-read-denied": { transitions: "degraded:load-failed", attempts: 2 },
			"fault-settings-write-denied": { ...baseline, writeError: "Permission denied (os error 13)" },
			"fault-restart-consistent": { ...baseline },
			...overrides,
		};
	}
	function reports(overrides = {}) {
		const byAction = facts(overrides);
		return AI_RELEASE_E2E_ACTIONS
			.filter((action) => byAction[action])
			.map((action) => ({ action, status: action + "-ok", facts: byAction[action], checkCount: 1, failedChecks: [] }));
	}
	const check = (entries, id) => entries.find((entry) => entry.id === id);

	test("正常注入事实全部通过（身份、晚到窗口、原生写错误）", () => {
		const checks = createFaultInjectionActionChecks(reports());
		expect(checks.every((entry) => entry.ok)).toBe(true);
		expect(checks.map((entry) => entry.id)).toContain("fault:restart-identity:configurationId");
		expect(checks.map((entry) => entry.id)).toContain("fault:load-timeout-late-recovery-beyond-timeout");
	});

	test.each(["configurationId", "credentialRef", "modelId"])("重启后 %s 与注入前不一致即阻断", (key) => {
		const checks = createFaultInjectionActionChecks(reports({
			"fault-restart-consistent": { ...baseline, [key]: "ai-connection:other" },
		}));
		expect(check(checks, `fault:restart-identity:${key}`).ok).toBe(false);
	});

	test("重启后选模漂移或失败的写入复活都阻断", () => {
		const selectionDrift = createFaultInjectionActionChecks(reports({
			"fault-restart-consistent": { ...baseline, lastUsedConfigurationId: "ai-connection:other" },
		}));
		expect(check(selectionDrift, "fault:restart-keeps-selection").ok).toBe(false);

		const revived = createFaultInjectionActionChecks(reports({
			"fault-restart-consistent": { ...baseline, modelId: "missing", configurationId: "missing" },
		}));
		expect(check(revived, "fault:restart-identity:configurationId").ok).toBe(false);
	});

	test("重试没产生第二次尝试、晚到恢复早于超时、写错误非原生 IO 都阻断", () => {
		const noRetry = createFaultInjectionActionChecks(reports({
			"fault-load-timeout": { ...baseline, transitions: "degraded:timeout,ready", attempts: 1, lateRecoveryMs: 2500 },
		}));
		expect(check(noRetry, "fault:load-timeout-degraded-then-ready").ok).toBe(false);

		const earlyLate = createFaultInjectionActionChecks(reports({
			"fault-load-timeout": { ...baseline, transitions: "degraded:timeout,ready", attempts: 2, lateRecoveryMs: 800 },
		}));
		expect(check(earlyLate, "fault:load-timeout-late-recovery-beyond-timeout").ok).toBe(false);

		const syntheticError = createFaultInjectionActionChecks(reports({
			"fault-settings-write-denied": { ...baseline, writeError: "simulated failure" },
		}));
		expect(check(syntheticError, "fault:write-denied-native-io-error").ok).toBe(false);

		const changedCount = createFaultInjectionActionChecks(reports({
			"fault-settings-write-denied": { ...baseline, configurationCount: 13, writeError: "Access is denied. (os error 5)" },
		}));
		expect(check(changedCount, "fault:write-denied-kept-canonical-record-count").ok).toBe(false);
	});

	test("读权限失败重试后如果出现第二种状态（伪装恢复）即阻断", () => {
		const checks = createFaultInjectionActionChecks(reports({
			"fault-settings-read-denied": { transitions: "degraded:load-failed,ready", attempts: 2 },
		}));
		expect(check(checks, "fault:read-denied-retry-stayed-degraded").ok).toBe(false);
	});
});

describe("真实模型池提交与 provider 请求证据", () => {
	test.each(["model-pool-only-save", "model-pool-restart-delete"])("%s 不得产生 provider 请求", (action) => {
		expect(createModelPoolObservationChecks(action, []).every((check) => check.ok)).toBe(true);
		expect(createModelPoolObservationChecks(action, [{ method: "POST", path: "/v1/chat/completions" }]).every((check) => check.ok)).toBe(false);
	});

	test("重新添加后只由新会话发送一次，保存不发测试请求", () => {
		const chat = { scenario: "guarded", method: "POST", path: "/guarded/v1/chat/completions", status: 200,
			authorization: "present", modelId: "loopback-primary", stream: true };
		const probe = { ...chat, maxTokens: 16, minimalProbeInput: true };
		const accepted = (entries) => createModelPoolObservationChecks("model-pool-empty-readd", entries).every((check) => check.ok);
		expect(accepted([chat])).toBe(true);
		expect(accepted([chat, probe])).toBe(false);
		expect(accepted([probe])).toBe(false);
		expect(accepted([])).toBe(false);
	});

	test("保存只验证新增主模型，真实 composer 使用显式次模型", () => {
		const observation = { method: "POST", path: "/v1/chat/completions", status: 200, authorization: "present" };
		const entries = [
			{ ...observation, modelId: "loopback-primary", stream: true, maxTokens: 16, minimalProbeInput: true },
			{ ...observation, modelId: "loopback-secondary", stream: true },
		];
		expect(createModelPoolObservationChecks("model-pool-verify-chat", entries).every((check) => check.ok)).toBe(true);
		expect(createModelPoolObservationChecks("model-pool-verify-chat", entries.slice(1)).every((check) => check.ok)).toBe(false);
		entries.push(entries[0]);
		expect(createModelPoolObservationChecks("model-pool-verify-chat", entries).every((check) => check.ok)).toBe(false);
	});
});

describe("原生 Responses E2E 契约", () => {
	const responsesMatrix = createE2eResponsesProbeMatrix("http://127.0.0.1:65530");

	test("矩阵覆盖合法生成证据及 2xx 假成功，所有路径均由 fixture 实现", () => {
		expect(new Set(responsesMatrix.map((scenario) => scenario.id)).size).toBe(responsesMatrix.length);
		for (const scenario of responsesMatrix) {
			expect(AI_LOOPBACK_FIXTURE_SCENARIO_IDS).toContain(new URL(scenario.baseURL).pathname.split("/")[1]);
		}
		expect(responsesMatrix.filter((scenario) => scenario.expectedOk).map((scenario) => scenario.id)).toEqual([
			"completed", "noauth-completed", "responses-incomplete-budget",
		]);
		for (const id of [
			"responses-failed", "responses-cancelled", "responses-queued", "responses-in-progress",
			"responses-incomplete-filter", "responses-reasoning-only", "responses-empty", "responses-refusal",
			"responses-missing-status", "responses-unknown-status", "responses-generation-error", "responses-truncated",
		]) {
			expect(responsesMatrix.find((scenario) => scenario.id === id)).toMatchObject({
				expectedOk: false, expectedKind: "provider-unavailable", expectedStatusCode: null, expectedHttpStatus: 200,
			});
		}
		expect(responsesMatrix.find((scenario) => scenario.id === "responses-headers-hang")).toMatchObject({
			expectedKind: "request-timeout", expectedStatusCode: null, expectedHttpStatus: 200,
		});
		expect(responsesMatrix.find((scenario) => scenario.id === "responses-budget-unsupported")).toMatchObject({
			expectedKind: "unsupported-capability", expectedStatusCode: 400,
		});
	});

	function observations() {
		const probe = {
			method: "POST", path: "/v1/responses", status: 200, modelId: "loopback-primary",
			authorization: "present", maxOutputTokens: 16, store: false, stream: true, minimalProbeInput: true, toolsPresent: false,
		};
		return [
			...responsesMatrix.map((scenario) => ({ ...probe,
				scenario: new URL(scenario.baseURL).pathname.split("/")[1],
				status: scenario.expectedHttpStatus, authorization: scenario.credentialPolicy === "none" ? "absent" : "present",
				...(scenario.id === "responses-headers-hang" ? { outcome: "body-hung" } : {}),
			})),
			// Recovery, in-flight edit, edited-model retest and in-flight deletion.
			...["loopback-primary", "loopback-primary", "loopback-secondary", "loopback-primary"]
				.map((modelId) => ({ ...probe, scenario: "guarded", modelId })),
			{ ...probe, scenario: "responses-headers-hang", outcome: "client-aborted" },
		];
	}

	test("编排层接受真实预算 / 合成输入与请求释放事实", () => {
		expect(observations()).toHaveLength(23); // 22 requests plus the hang release receipt.
		expect(createResponsesProbeObservationChecks(observations()).every((check) => check.ok)).toBe(true);
	});

	test.each(responsesMatrix.map((scenario) => new URL(scenario.baseURL).pathname.split("/")[1]))("缺失任一必需场景 %s 均阻止验收", (scenario) => {
		const entries = observations().filter((entry) => entry.scenario !== scenario);
		expect(createResponsesProbeObservationChecks(entries).find((check) => check.id === `fixture:responses-scenario-count:${scenario}`).ok).toBe(false);
	});

	test("重复、未知场景和缺少一个 guarded 恢复请求均不能代替完整矩阵", () => {
		const entries = observations();
		for (const changed of [
			[...entries, { ...entries[0] }],
			[...entries.slice(1), { ...entries[0], scenario: "unexpected-scenario" }],
			entries.slice(1),
		]) expect(createResponsesProbeObservationChecks(changed).every((check) => check.ok)).toBe(false);
		const onlyOldMinimum = entries.filter((entry) => ["guarded", "responses-budget-unsupported", "responses-headers-hang"].includes(entry.scenario));
		expect(createResponsesProbeObservationChecks(onlyOldMinimum).every((check) => check.ok)).toBe(false);
	});

	test.each([["authorization", "present"], ["maxOutputTokens", 32], ["toolsPresent", true]])("noauth 的 %s 漂移独立阻止验收", (field, value) => {
		const entries = observations();
		entries.find((entry) => entry.scenario === "noauth")[field] = value;
		expect(createResponsesProbeObservationChecks(entries).find((check) => check.id === "fixture:responses-noauth-bounded-keyless-probe").ok).toBe(false);
	});

	test("在途编辑后的真实 secondary 模型请求不能被 primary 代替", () => {
		const entries = observations();
		entries.find((entry) => entry.modelId === "loopback-secondary").modelId = "loopback-primary";
		expect(createResponsesProbeObservationChecks(entries).find((check) => check.id === "fixture:responses-models").ok).toBe(false);
	});

	test.each([
		["maxOutputTokens", undefined], ["maxOutputTokens", 32], ["store", true], ["stream", false], ["minimalProbeInput", false], ["toolsPresent", true],
	])("缺失或错误的 %s wire 事实会阻止发行验收", (field, value) => {
		const entries = observations();
		entries[0][field] = value;
		expect(createResponsesProbeObservationChecks(entries).find((check) => check.id === `fixture:responses-${field}`).ok).toBe(false);
	});

	test("没有请求、未释放挂起请求、去掉预算重试都不能通过", () => {
		expect(createResponsesProbeObservationChecks([]).every((check) => check.ok)).toBe(false);
		expect(createResponsesProbeObservationChecks(observations().filter((entry) => entry.outcome !== "client-aborted"))
			.find((check) => check.id === "fixture:responses-headers-hang-request-released").ok).toBe(false);
		const entries = observations();
		entries.push({ ...entries.find((entry) => entry.scenario === "responses-budget-unsupported"), maxOutputTokens: undefined, status: 200 });
		expect(createResponsesProbeObservationChecks(entries)
			.find((check) => check.id === "fixture:responses-budget-rejection-not-retried").ok).toBe(false);
	});
});

describe("发行 E2E 覆盖声明与最终证据一致", () => {
	const coverage = { covered: ["完整矩阵、每次预算16及无secret泄漏"], notCovered: ["0084实机故障注入"] };
	const actions = () => AI_RELEASE_E2E_ACTIONS.map((action) => ({ action, status: action + "-ok", checkCount: 7, failedChecks: [] }));

	test("只有全部证据通过才保留既有全量或筛选运行覆盖", () => {
		expect(restrictAiReleaseCoverage(coverage, actions(), [{ id: "wire", ok: true }], true)).toBe(coverage);
		const subset = { covered: ["connection-entry局部验收"], notCovered: ["完整发行矩阵"] };
		expect(restrictAiReleaseCoverage(subset, actions().slice(-2, -1), [], true)).toBe(subset);
	});

	test.each(["fixture:responses-maxOutputTokens", "secret:not-in-app-stdout[current]", "secret:all-business-files-scanned", "secret:not-in-report[current]"])("renderer全通过但%s失败也不能声称完整预算或无泄漏", (id) => {
		const result = restrictAiReleaseCoverage(coverage, actions(), [{ id, ok: false }], false);
		expect(result.covered).toHaveLength(AI_RELEASE_E2E_ACTIONS.length);
		expect(result.covered.every((entry) => entry.endsWith("局部检查"))).toBe(true);
		expect(result.covered).not.toContain(coverage.covered[0]);
		expect(result.notCovered).toContain("未通过的编排检查：" + id);
		expect(result.notCovered).toContain("0084实机故障注入");
	});

	test("超时、未执行及错误回执不能进入已覆盖列表", () => {
		const entries = actions();
		entries[1].status = "model-pool-only-save-error";
		entries[2].status = "skipped";
		entries[3].error = "failed after checks";
		entries[4].failedChecks = [{ id: "one", ok: false }];
		const result = restrictAiReleaseCoverage(coverage, entries, [], false);
		expect(result.covered).toHaveLength(AI_RELEASE_E2E_ACTIONS.length - 4);
		expect(result.notCovered.some((entry) => entry.includes("model-pool-only-save"))).toBe(true);
	});
});

describe("真实模型行聊天 E2E 请求证据", () => {
	function observation(modelId) {
		return { scenario: "guarded", method: "POST", path: "/v1/chat/completions", status: 200, authorization: "present", stream: true, modelId };
	}
	function observations() {
		return {
			accountA: [observation("loopback-primary"), observation("loopback-secondary"), observation("loopback-primary")],
			accountB: [observation("loopback-primary"), observation("loopback-primary")],
		};
	}

	test("分别要求原连接入口与模型行的同名发送，以及 A2 的真实请求", () => {
		const { accountA, accountB } = observations();
		expect(createConnectionEntryObservationChecks(accountA, accountB).every((check) => check.ok)).toBe(true);
	});

	test("仅有 A/B 同名模型不能证明多模型连接中的显式 A2", () => {
		const { accountA, accountB } = observations();
		const checks = createConnectionEntryObservationChecks(accountA.filter((entry) => entry.modelId !== "loopback-secondary"), accountB);
		expect(checks.find((check) => check.id === "fixture:connection-entry-account-A-loopback-secondary-real-requests").ok).toBe(false);
	});

	test.each(["A", "B"])("账号 %s 缺失或错误凭据都阻断验收", (account) => {
		const { accountA, accountB } = observations();
		const entries = account === "A" ? accountA : accountB;
		entries.push({ ...observation("loopback-primary"), status: 401, note: "wrong-token" });
		expect(createConnectionEntryObservationChecks(accountA, accountB)
			.find((check) => check.id === `fixture:connection-entry-account-${account}-no-wrong-account-credential`).ok).toBe(false);
	});

	test("未成功、未携带凭据或非流式 A2 请求不能冒充真实 composer 发送", () => {
		for (const edit of [{ status: 401 }, { authorization: "absent" }, { stream: false }]) {
			const { accountA, accountB } = observations();
			Object.assign(accountA[1], edit);
			expect(createConnectionEntryObservationChecks(accountA, accountB)
				.find((check) => check.id === "fixture:connection-entry-account-A-loopback-secondary-real-requests").ok).toBe(false);
		}
	});
});

describe("失败矩阵与 0089 语义契约", () => {
	test("场景 id 唯一", () => {
		const ids = matrix.map((scenario) => scenario.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	test("每个期望错误类别都能映射到一个主要修复方向", () => {
		for (const scenario of matrix) {
			const recovery = resolveAiConnectionFailureRecovery({ errorKind: scenario.expectedKind });
			expect(
				typeof recovery.primaryTarget,
				`${scenario.id} (${scenario.expectedKind}) 应有修复方向`,
			).toBe("string");
			expect(recovery.message.length).toBeGreaterThan(0);
		}
	});

	test("覆盖 P0 要求的失败类别集合", () => {
		const kinds = new Set(matrix.map((scenario) => scenario.expectedKind));
		for (const required of [
			"invalid-credential",
			"rate-limited",
			"provider-unavailable",
			"model-unavailable",
			"request-timeout",
		]) {
			expect(kinds, `失败矩阵应覆盖 ${required}`).toContain(required);
		}
	});

	test("矩阵引用的 fixture 场景都在 fixture 支持清单内", () => {
		const known = new Set(AI_LOOPBACK_FIXTURE_SCENARIO_IDS);
		const fixtureOrigin = "http://127.0.0.1:65530/";
		for (const scenario of matrix) {
			if (!scenario.baseURL.startsWith(fixtureOrigin)) {
				continue;
			}
			const scenarioId = scenario.baseURL.slice(fixtureOrigin.length).split("/")[0];
			expect(
				known.has(scenarioId),
				`fixture 未实现场景 ${scenarioId}`,
			).toBe(true);
		}
	});

	test("超时与 DNS / 连接拒绝不依赖 fixture 场景（客户端侧错误）", () => {
		const hang = matrix.find((scenario) => scenario.id === "timeout");
		expect(hang.baseURL).toContain("/hang/");
		expect(matrix.find((scenario) => scenario.id === "dns-failure").baseURL).toMatch(/\.invalid\//);
		expect(matrix.find((scenario) => scenario.id === "connection-refused").baseURL).toBe("http://127.0.0.1:9/v1");
	});
});

describe("编排脚本契约（静态）", () => {
	const source = readFileSync(join(import.meta.dirname, "run-ai-release-e2e.mjs"), "utf8");

	test("identifier 修改有 exit / SIGINT / SIGTERM 恢复钩子", () => {
		expect(source).toContain('process.on("exit"');
		expect(source).toContain('process.on("SIGINT"');
		expect(source).toContain('process.on("SIGTERM"');
		expect(source).toContain("restoreConf");
	});

	test("运行前校验随包 Pi 和 Node，且不恢复旧后端选择", () => {
		expect(source).toContain("await inspectAiReleaseRuntime");
		expect(source).not.toContain('ZPET_AI_BACKEND: "native"');
	});

	test("secret 扫描覆盖 fixture 导出的全部合成 token（stdout / 隔离 HOME / 报告）", () => {
		// 阶段审查收口：轮换场景的“旧 Key”与“当前 Key”都要逐一扫描，
		// 不能只扫常量中的一个 token。
		expect(source).toContain("AI_LOOPBACK_FIXTURE_SECRET_TOKENS");
		for (const scan of [
			"secret:not-in-app-stdout[",
			"secret:not-in-isolated-home-outside-credentials-file[",
			"secret:not-in-report[",
		]) {
			expect(source).toContain(scan);
		}
		// 三个扫描域都以 fixture 导出的清单为循环源，而不是硬编码单个值。
		expect(source.match(/for \(const secret of AI_LOOPBACK_FIXTURE_SECRET_TOKENS\)/g)?.length).toBeGreaterThanOrEqual(4);
	});

	test("fixture 合成 token 清单：id 唯一、值非空互不相同", () => {
		expect(AI_LOOPBACK_FIXTURE_SECRET_TOKENS.length).toBeGreaterThanOrEqual(2);
		const ids = AI_LOOPBACK_FIXTURE_SECRET_TOKENS.map((secret) => secret.id);
		const values = AI_LOOPBACK_FIXTURE_SECRET_TOKENS.map((secret) => secret.value);
		expect(new Set(ids).size).toBe(ids.length);
		expect(new Set(values).size).toBe(values.length);
		for (const value of values) {
			expect(value.length).toBeGreaterThan(0);
		}
		// 值本身不得出现在编排脚本里（扫描用导入值，不复制字面量）。
		for (const value of values) {
			expect(source).not.toContain(value);
		}
	});

	test("报告记录已扫描 token 的 id 清单（只含 id，不含值）", () => {
		expect(source).toContain("secretsScanned: AI_LOOPBACK_FIXTURE_SECRET_TOKENS.map((secret) => secret.id)");
	});

	test("任何失败都以非零码退出（发行硬门禁）", () => {
		expect(source).toContain("process.exitCode = 1");
		expect(source).toContain("release gate must block");
	});

	test("报告写入 local/（不入库）且包含平台 / 版本 / 命令 / 未覆盖清单", () => {
		expect(source).toContain('join(REPO_ROOT, "local", "e2e", "ai-release-e2e")');
		expect(source).toContain("platform: platform()");
		expect(source).toContain("commit: gitCommit()");
		expect(source).toContain("notCovered");
	});
});


describe("installed fixture canonical paths", () => {
	test("normal temporary directory is canonical", () => {
		const directory = createAiReleaseTemporaryDirectory("app-", temporaryDirectory());
		expect(realpathSync(directory)).toBe(directory);
	});
	test.skipIf(process.platform === "win32")("symlink ancestors never reach Tauri executable startup", () => {
		const root = temporaryDirectory();
		const real = join(root, "real");
		const alias = join(root, "alias");
		mkdirSync(real);
		symlinkSync(real, alias, "dir");
		const directory = createAiReleaseTemporaryDirectory("app-", alias);
		expect(realpathSync(directory)).toBe(directory);
		expect(directory.startsWith(realpathSync(real) + "/app-")).toBe(true);
	});
});


describe("post-exit browser lock scan", () => {
	test("retries transient unreadable files and never discards an already observed leak", async () => {
		let attempts = 0;
		const leak = { path: "<isolated-0>/webview2/storage", tokenId: "fixture-token" };
		const waits = [];
		const result = await scanAiReleaseSecretsWhenSettled([], "credentials.json", {
			scan: () => ++attempts === 1 ? { complete: false, errors: ["locked"], leaks: [leak] } : { complete: true, errors: [], leaks: [] },
			wait: async (milliseconds) => { waits.push(milliseconds); },
		});
		expect(result).toEqual({ complete: true, errors: [], leaks: [leak], attempts: 2 });
		expect(waits).toEqual([250]);
	});
	test("permanent scan failure remains incomplete after a bounded retry window", async () => {
		let attempts = 0;
		const result = await scanAiReleaseSecretsWhenSettled([], "credentials.json", {
			scan: () => { attempts++; return { complete: false, errors: ["locked"], leaks: [] }; },
			wait: async () => {},
		});
		expect(attempts).toBe(21);
		expect(result).toMatchObject({ complete: false, errors: ["locked"], attempts: 21 });
	});
});


describe("fresh Windows test profile", () => {
	test("prepares only user level Known Folder roots before native app startup", () => {
		const home = temporaryDirectory();
		prepareAiReleaseProfile(home, "win32");
		for (const kind of ["Roaming", "Local"]) {
			expect(existsSync(join(home, "AppData", kind))).toBe(true);
			expect(existsSync(join(home, "AppData", kind, "com.qzq.zpet.ai-release"))).toBe(false);
		}
		expect(existsSync(join(home, ".zpet"))).toBe(false);
		expect(existsSync(join(home, "ai-settings.json"))).toBe(false);
	});
	test("does not introduce Windows roots into a macOS test home", () => {
		const home = temporaryDirectory();
		prepareAiReleaseProfile(home, "darwin");
		expect(existsSync(join(home, "AppData"))).toBe(false);
	});
});


describe("Windows cache compatibility junction", () => {
	test.skipIf(process.platform === "win32")("scans the exact same-profile target, without bypassing its contents", () => {
		const root = realpathSync(temporaryDirectory());
		const cache = join(root, "AppData", "Local", "Microsoft", "Windows", "INetCache");
		const target = join(cache, "IE");
		mkdirSync(target, { recursive: true });
		symlinkSync(target, join(cache, "Content.IE5"), "dir");
		writeFileSync(join(target, "entry"), AI_LOOPBACK_FIXTURE_SECRET_TOKENS[0].value);
		const result = scanAiReleaseSecrets([root], join(root, "credentials.json"), AI_LOOPBACK_FIXTURE_SECRET_TOKENS, "win32");
		expect(result).toMatchObject({ complete: true, filesScanned: 1, skipped: [] });
		expect(result.leaks).toHaveLength(1);
	});
	test.skipIf(process.platform === "win32")("rejects an identical alias pointing outside its declared target", () => {
		const root = realpathSync(temporaryDirectory());
		const cache = join(root, "AppData", "Local", "Microsoft", "Windows", "INetCache");
		mkdirSync(cache, { recursive: true });
		symlinkSync(temporaryDirectory(), join(cache, "Content.IE5"), "dir");
		expect(scanAiReleaseSecrets([root], join(root, "credentials.json"), AI_LOOPBACK_FIXTURE_SECRET_TOKENS, "win32").complete).toBe(false);
	});
});

describe("bounded E2E child cleanup", () => {
	const completed = { operation: "fresh", status: "fresh-ok", checks: [{ id: "ready", ok: true }] };
	function fakeChild(exitCode = null) {
		return Object.assign(new EventEmitter(), {
			pid: 4321, exitCode, signalCode: null, stdout: new PassThrough(), stderr: new PassThrough(),
			kill: vi.fn(() => true), unref: vi.fn(),
		});
	}
	function close(child, code = 0) {
		child.exitCode = code; child.emit("close", code);
	}
	function captureReceipt(child) {
		child.stdout.emit("data", "ZPET_E2E_RESULT:" + JSON.stringify(completed) + "\n");
	}
	function launch(child, killer, options = {}) {
		const spawnKill = vi.fn(() => killer);
		const result = runE2eBinary("/isolated/app", "fresh", "/isolated/home", "http://127.0.0.1:1", undefined, {
			spawnProcess: () => child, timeoutMs: 100,
			killOptions: { targetPlatform: "win32", spawnKill, graceMs: 20 }, ...options,
		});
		return { result, spawnKill };
	}
	afterEach(() => { vi.useRealTimers(); });

	test("normal close preserves complete output and never starts termination", async () => {
		vi.useFakeTimers();
		const child = fakeChild();
		const { result, spawnKill } = launch(child, fakeChild());
		captureReceipt(child); close(child);
		expect(await result).toMatchObject({ valid: true, result: completed, exitCode: 0, timedOut: false, overflow: false });
		expect(spawnKill).not.toHaveBeenCalled();
		expect(child.stdout.destroyed).toBe(false);
		expect(vi.getTimerCount()).toBe(0);
	});

	test("fault seam env only reaches the action that requests it", async () => {
		vi.useFakeTimers();
		const seen = [];
		const launchWithEnv = async (action, env) => {
			const child = fakeChild();
			const pending = runE2eBinary("/isolated/app", action, "/isolated/home", "http://127.0.0.1:1", undefined, {
				timeoutMs: 100, spawnProcess: (_command, _args, options) => { seen.push(options.env); return child; },
				...(env ? { env } : {}),
			});
			captureReceipt(child); close(child);
			await pending;
		};
		await launchWithEnv("fault-load-timeout", { ZPET_AI_PERSISTENCE_E2E_FAULT: "load-hang" });
		await launchWithEnv("fault-settings-read-denied");
		expect(seen[0].ZPET_AI_PERSISTENCE_E2E_FAULT).toBe("load-hang");
		expect(seen[0].ZPET_AI_PERSISTENCE_E2E_ACTION).toBe("fault-load-timeout");
		expect(seen[0].HOME).toBe("/isolated/home");
		expect(seen[1].ZPET_AI_PERSISTENCE_E2E_FAULT).toBeUndefined();
		expect(seen[1].ZPET_AI_PERSISTENCE_E2E_ACTION).toBe("fault-settings-read-denied");
	});

	test.each(["parent-already-gone", "taskkill-never-closes"])("exited parent with inherited output pipes settles as timeout: %s", async (mode) => {
		vi.useFakeTimers();
		const child = fakeChild(0), killer = fakeChild();
		const { result, spawnKill } = launch(child, killer);
		const onSettled = vi.fn();
		void result.then(onSettled);
		captureReceipt(child); // Even a success frame and exit(0) do not override timeout.
		await vi.advanceTimersByTimeAsync(100);
		if (mode === "parent-already-gone") close(killer, 128);
		await vi.advanceTimersByTimeAsync(19);
		expect(onSettled).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(await result).toMatchObject({ valid: true, exitCode: 0, timedOut: true, overflow: false });
		expect(spawnKill).toHaveBeenCalledExactlyOnceWith("taskkill", ["/pid", "4321", "/T", "/F"], { stdio: "ignore", windowsHide: true });
		expect(child.stdout.destroyed).toBe(true); expect(child.stderr.destroyed).toBe(true);
		expect(child.unref).toHaveBeenCalledOnce();
		if (mode === "taskkill-never-closes") {
			expect(killer.kill).toHaveBeenCalledWith("SIGKILL"); expect(killer.unref).toHaveBeenCalledOnce();
		}
		close(child); child.emit("error", new Error("late close error"));
		expect(onSettled).toHaveBeenCalledOnce();
		expect(vi.getTimerCount()).toBe(0);
	});

	test("taskkill and target close share one grace period, including thrown signals", async () => {
		vi.useFakeTimers();
		const child = fakeChild(), killer = fakeChild();
		child.kill.mockImplementation(() => { throw new Error("cannot signal target"); });
		const spawnKill = vi.fn(() => killer);
		const pending = killProcessGroup(child, { targetPlatform: "win32", spawnKill, graceMs: 20 });
		expect(killProcessGroup(child)).toBe(pending);
		await vi.advanceTimersByTimeAsync(20);
		expect(await pending).toEqual({ closed: false, cleanupTimedOut: true });
		expect(spawnKill).toHaveBeenCalledOnce();
		expect(child.stdout.destroyed).toBe(true); expect(killer.unref).toHaveBeenCalledOnce();
		expect(vi.getTimerCount()).toBe(0);
	});

	test("POSIX failed group signal and absent close cannot make cleanup unbounded", async () => {
		vi.useFakeTimers();
		const child = fakeChild();
		child.kill.mockImplementation(() => { throw new Error("cannot signal target"); });
		const killGroup = vi.fn(() => { throw new Error("group absent"); });
		const pending = killProcessGroup(child, { targetPlatform: "darwin", killGroup, graceMs: 20 });
		await vi.advanceTimersByTimeAsync(20);
		expect(await pending).toEqual({ closed: false, cleanupTimedOut: true });
		expect(killGroup).toHaveBeenCalledExactlyOnceWith(-4321, "SIGKILL");
		expect(child.stdout.destroyed).toBe(true); expect(child.unref).toHaveBeenCalledOnce();
	});

	test("overflow cleanup only starts once and synchronous close cannot turn it into success", async () => {
		vi.useFakeTimers();
		const child = fakeChild(0), killer = fakeChild();
		const originalDestroy = child.stdout.destroy.bind(child.stdout);
		vi.spyOn(child.stdout, "destroy").mockImplementation(() => { close(child); return originalDestroy(); });
		const { result, spawnKill } = launch(child, killer);
		captureReceipt(child);
		child.stdout.emit("data", "x".repeat(16 * 1024 * 1024 + 1));
		child.stderr.emit("data", "more overflowing output");
		await vi.advanceTimersByTimeAsync(20);
		expect(await result).toMatchObject({ valid: true, exitCode: 0, timedOut: false, overflow: true });
		expect(spawnKill).toHaveBeenCalledOnce();
		child.emit("error", new Error("late cleanup error"));
		expect(vi.getTimerCount()).toBe(0);
	});

	test("build command rejects on timeout even with acceptAnyExit and parent exit zero", async () => {
		vi.useFakeTimers();
		const child = fakeChild(0), killer = fakeChild();
		const pending = run("isolated-build", [], { spawnProcess: () => child, timeoutMs: 100, acceptAnyExit: true,
			killOptions: { targetPlatform: "win32", spawnKill: () => killer, graceMs: 20 } });
		const rejected = expect(pending).rejects.toThrow("command failed (timeout)");
		await vi.advanceTimersByTimeAsync(120);
		await rejected;
		expect(child.stdout.destroyed).toBe(true); expect(killer.unref).toHaveBeenCalledOnce();
		expect(vi.getTimerCount()).toBe(0);
	});
});
