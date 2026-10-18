import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import { AI_LOOPBACK_FIXTURE_SECRET_TOKENS, AI_LOOPBACK_FIXTURE_SCENARIO_IDS } from "./ai-loopback-provider-fixture.mjs";
import { AI_RELEASE_E2E_ACTIONS, createConnectionEntryObservationChecks, createModelPoolObservationChecks, createResponsesProbeObservationChecks } from "./run-ai-release-e2e.mjs";
import { createE2eFailureMatrix, createE2eResponsesProbeMatrix } from "../src/bootstrap/e2e-ai-persistence-view";
import { resolveAiConnectionFailureRecovery } from "../src/ai/ai-connection-test-semantics";

// ZP-2026-0093：发行 E2E 的确定性契约测试。
// 把 ops 编排、E2E view 的期望矩阵与 0089 的前端语义契约对齐，
// 防止场景、期望分类与修复方向在三处漂移。

const matrix = createE2eFailureMatrix("http://127.0.0.1:65530");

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
});

describe("真实模型池提交与 provider 请求证据", () => {
	test.each(["model-pool-only-save", "model-pool-restart-delete", "model-pool-empty-readd"])("%s 不得产生 provider 请求", (action) => {
		expect(createModelPoolObservationChecks(action, []).every((check) => check.ok)).toBe(true);
		expect(createModelPoolObservationChecks(action, [{ method: "POST", path: "/v1/chat/completions" }]).every((check) => check.ok)).toBe(false);
	});

	test("保存只验证新增主模型，真实 composer 使用显式次模型", () => {
		const observation = { method: "POST", path: "/v1/chat/completions", status: 200, authorization: "present" };
		const entries = [
			{ ...observation, modelId: "loopback-primary", stream: false },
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
				expectedOk: false, expectedKind: "provider-unavailable", expectedStatusCode: 200,
			});
		}
		expect(responsesMatrix.find((scenario) => scenario.id === "responses-headers-hang")).toMatchObject({
			expectedKind: "request-timeout", expectedStatusCode: 200,
		});
		expect(responsesMatrix.find((scenario) => scenario.id === "responses-budget-unsupported")).toMatchObject({
			expectedKind: "unsupported-capability", expectedStatusCode: 400,
		});
	});

	function observations() {
		const probe = {
			method: "POST", path: "/v1/responses", status: 200, modelId: "loopback-primary",
			authorization: "present", maxOutputTokens: 16, store: false, stream: false, minimalProbeInput: true,
		};
		return [
			{ ...probe, scenario: "guarded" },
			{ ...probe, scenario: "noauth", authorization: "absent" },
			{ ...probe, scenario: "responses-budget-unsupported", status: 400 },
			{ ...probe, scenario: "responses-headers-hang", outcome: "body-hung" },
			{ ...probe, scenario: "responses-headers-hang", outcome: "client-aborted" },
		];
	}

	test("编排层接受真实预算 / 合成输入与请求释放事实", () => {
		expect(createResponsesProbeObservationChecks(observations()).every((check) => check.ok)).toBe(true);
	});

	test.each([
		["maxOutputTokens", undefined], ["maxOutputTokens", 32], ["store", true], ["stream", true], ["minimalProbeInput", false],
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
		entries.push({ ...entries[2], maxOutputTokens: undefined, status: 200 });
		expect(createResponsesProbeObservationChecks(entries)
			.find((check) => check.id === "fixture:responses-budget-rejection-not-retried").ok).toBe(false);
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

	test("强制 native 后端，避免 Pi 资源自检差异破坏确定性", () => {
		expect(source).toContain("ZPET_AI_BACKEND: \"native\"");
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
