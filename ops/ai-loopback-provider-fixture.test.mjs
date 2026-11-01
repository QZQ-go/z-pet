import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { runProbe } from "./pi/probe-worker.mjs";
import { PROTOCOL_VERSION, runTurn } from "./pi/agent.mjs";

import {
	AI_LOOPBACK_FIXTURE_STALE_TOKEN,
	AI_LOOPBACK_FIXTURE_TOKEN,
	hashSyntheticUserText,
	startAiLoopbackProviderFixture,
} from "./ai-loopback-provider-fixture.mjs";

// ZP-2026-0093：loopback provider fixture 的确定性契约测试。
// 只使用 127.0.0.1 动态端口；断言各 scenario 的 HTTP 形状与脱敏观察。

let fixture;
let origin;

beforeAll(async () => {
	fixture = startAiLoopbackProviderFixture();
	const address = await fixture.address();
	origin = `http://${address.host}:${address.port}`;
});

afterAll(async () => {
	await fixture.close();
});

function url(scenario, path = "/v1") {
	return `${origin}/${scenario}${path}`;
}

async function postJson(target, body, headers = {}) {
	return fetch(target, {
		method: "POST",
		headers: { "content-type": "application/json", ...headers },
		body: JSON.stringify(body),
	});
}

function chatBody(model = "loopback-primary", stream = false) {
	return {
		model,
		messages: [{ role: "user", content: "fixture contract test" }],
		stream,
		max_tokens: 16,
	};
}

function responsesProbeBody(stream = false) {
	return {
		model: "loopback-primary",
		input: [{ role: "user", content: [{ type: "input_text", text: "Reply with a short confirmation." }] }],
		max_output_tokens: 16,
		store: false,
		stream,
	};
}

function piProbe(scenario, overrides = {}) {
	return {
		version: 7, requestId: `fixture-${scenario}`, operation: "probe",
		providerId: "openai-compatible", servicePresetId: "custom-openai-compatible",
		apiFormat: "openai-responses", credentialPolicy: "required",
		model: "loopback-primary", apiKey: AI_LOOPBACK_FIXTURE_TOKEN,
		baseURL: url(scenario), ...overrides,
	};
}

describe("loopback fixture: 最小成功响应", () => {
	test("非流式 chat completions 返回带 assistant 文本的成功响应", async () => {
		const response = await postJson(url("ok", "/v1/chat/completions"), chatBody());
		expect(response.status).toBe(200);
		const body = await response.json();
		expect(body.choices[0].message.content).toBe("loopback reply");
	});

	test("流式 chat completions 返回 SSE 增量并以 [DONE] 结束", async () => {
		const response = await postJson(url("ok", "/v1/chat/completions"), chatBody("loopback-primary", true));
		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toContain("text/event-stream");
		const text = await response.text();
		expect(text).toContain("\"content\":\"loopback \"");
		expect(text).toContain("\"finish_reason\":\"stop\"");
		expect(text.trimEnd().endsWith("data: [DONE]")).toBe(true);
	});

	test("/models 返回两个模型", async () => {
		const response = await fetch(url("ok", "/v1/models"));
		expect(response.status).toBe(200);
		const body = await response.json();
		expect(body.data.map((model) => model.id).sort()).toEqual(["loopback-primary", "loopback-secondary"]);
	});

	test("/responses 返回 Responses 形状", async () => {
		const response = await postJson(url("ok", "/v1/responses"), { model: "loopback-primary", input: "x" });
		expect(response.status).toBe(200);
		const body = await response.json();
		expect(body.status).toBe("completed");
		expect(body.output[0].content[0].text).toBe("loopback reply");
	});
});

describe("loopback fixture: Responses 生成证据", () => {
	test("预算耗尽场景仍有显式 incomplete 终态与 assistant 文本", async () => {
		const response = await postJson(url("responses-incomplete-budget", "/v1/responses"), responsesProbeBody());
		expect(response.status).toBe(200);
		const body = await response.json();
		expect(body.status).toBe("incomplete");
		expect(body.incomplete_details.reason).toBe("max_output_tokens");
		expect(body.output[0].role).toBe("assistant");
		expect(body.output[0].content[0].text).toBe("loopback reply");
	});

	test.each([
		["responses-failed", "failed"],
		["responses-cancelled", "cancelled"],
		["responses-queued", "queued"],
		["responses-in-progress", "in_progress"],
		["responses-incomplete-filter", "incomplete"],
		["responses-missing-status", undefined],
		["responses-unknown-status", "unknown"],
	])("%s 用部分文本与不合格状态重现 2xx 假成功", async (scenario, status) => {
		const response = await postJson(url(scenario, "/v1/responses"), responsesProbeBody());
		expect(response.status).toBe(200);
		const body = await response.json();
		expect(body.status).toBe(status);
		expect(body.output[0].content[0].text).toBe("loopback reply");
		if (scenario === "responses-incomplete-filter") {
			expect(body.incomplete_details.reason).toBe("content_filter");
		}
	});

	test.each(["responses-reasoning-only", "responses-empty", "responses-refusal"])("%s 不含 assistant output_text", async (scenario) => {
		const response = await postJson(url(scenario, "/v1/responses"), responsesProbeBody());
		expect(response.status).toBe(200);
		const body = await response.json();
		expect(body.output.flatMap((item) => item.content ?? []).some((part) => part.type === "output_text")).toBe(false);
	});

	test("completed 但携带 error 的场景保留生成错误证据", async () => {
		const response = await postJson(url("responses-generation-error", "/v1/responses"), responsesProbeBody());
		const body = await response.json();
		expect(body.status).toBe("completed");
		expect(body.error.code).toBe("server_error");
	});

	test("不支持预算的场景拒绝预算请求，能检测错误的无预算重试", async () => {
		const response = await postJson(url("responses-budget-unsupported", "/v1/responses"), responsesProbeBody());
		expect(response.status).toBe(400);
		expect((await response.json()).error.message).toContain("max_output_tokens");
		const unbounded = responsesProbeBody();
		delete unbounded.max_output_tokens;
		const withoutBudget = await postJson(url("responses-budget-unsupported", "/v1/responses"), unbounded);
		expect(withoutBudget.status).toBe(200);
	});

	test.each([false, true])("headers 后挂起仅在客户端中止时释放读取（stream=%s）", async (stream) => {
		const controller = new AbortController();
		const response = await fetch(url("responses-headers-hang", "/v1/responses"), {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(responsesProbeBody(stream)),
			signal: controller.signal,
		});
		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toBe(stream ? "text/event-stream" : "application/json");
		const bodyRead = response.text();
		controller.abort();
		await expect(bodyRead).rejects.toThrow();
	});

	test.each([false, true])("提前 EOF 保留 200 headers，读取正文失败（stream=%s）", async (stream) => {
		const response = await postJson(url("responses-truncated", "/v1/responses"), responsesProbeBody(stream));
		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toBe(stream ? "text/event-stream" : "application/json");
		await expect(response.text()).rejects.toThrow();
	});

	test.each([
		["ok", "response.completed", "completed"],
		["responses-incomplete-budget", "response.incomplete", "incomplete"],
		["responses-failed", "response.failed", "failed"],
		["responses-cancelled", "response.completed", "cancelled"],
		["responses-queued", "response.completed", "queued"],
		["responses-missing-status", "response.completed", undefined],
	])("%s 的 SSE 保留具体终态而非通用解析失败", async (scenario, type, status) => {
		const response = await postJson(url(scenario, "/v1/responses"), responsesProbeBody(true));
		expect(response.headers.get("content-type")).toBe("text/event-stream");
		const frames = (await response.text()).trim().split("\n\n").map((frame) => JSON.parse(frame.slice("data: ".length)));
		expect(frames[0].type).toBe("response.created");
		expect(frames.some((frame) => frame.type === "response.output_text.delta")).toBe(true);
		expect(frames.at(-1).type).toBe(type);
		expect(frames.at(-1).response.status).toBe(status);
		expect(frames.at(-1).response.output[0].role).toBe("assistant");
	});

	test("Responses 请求预算 / store / stream / 合成输入观察保持脱敏", async () => {
		fixture.clearObservations();
		const response = await postJson(url("guarded", "/v1/responses"), responsesProbeBody(true), { authorization: `Bearer ${AI_LOOPBACK_FIXTURE_TOKEN}` });
		await response.text();
		expect(fixture.observations()).toEqual([expect.objectContaining({
			maxOutputTokens: 16,
			store: false,
			stream: true,
			minimalProbeInput: true,
			toolsPresent: false,
			authorization: "present",
		})]);
		const serialized = JSON.stringify(fixture.observations());
		expect(serialized).not.toContain(AI_LOOPBACK_FIXTURE_TOKEN);
		expect(serialized).not.toContain("Reply with a short confirmation.");
	});

	test.each(["guarded", "responses-incomplete-budget"])("真实 Pi probe 接受 %s 的 SSE 终态", async (scenario) => {
		fixture.clearObservations();
		await expect(runProbe(piProbe(scenario))).resolves.toEqual({ status: "completed", hasAssistantText: true });
		expect(fixture.observations()).toEqual([expect.objectContaining({
			scenario, path: "/v1/responses", stream: true, maxOutputTokens: 16,
			store: false, minimalProbeInput: true, toolsPresent: false, authorization: "present",
		})]);
	});

	test.each([
		"responses-failed", "responses-cancelled", "responses-queued", "responses-in-progress",
		"responses-incomplete-filter", "responses-reasoning-only", "responses-empty", "responses-refusal",
		"responses-missing-status", "responses-unknown-status", "responses-generation-error",
		"responses-truncated", "bad-json",
	])("真实 Pi probe 拒绝 %s 且不重放", async (scenario) => {
		fixture.clearObservations();
		await expect(runProbe(piProbe(scenario))).rejects.toThrow();
		expect(fixture.observations().filter((entry) => entry.scenario === scenario)).toHaveLength(1);
	});

	test.each(["openai-responses", "openai-chat-completions"])("真实 Pi %s probe 保持无鉴权与固定预算", async (apiFormat) => {
		fixture.clearObservations();
		await expect(runProbe(piProbe("noauth", { apiFormat, credentialPolicy: "none" })))
			.resolves.toEqual({ status: "completed", hasAssistantText: true });
		const [observed] = fixture.observations();
		expect(fixture.observations()).toHaveLength(1);
		expect(observed).toMatchObject({ authorization: "absent", stream: true, minimalProbeInput: true, toolsPresent: false });
		expect(apiFormat === "openai-responses" ? observed.maxOutputTokens : observed.maxTokens).toBe(16);
		expect(JSON.stringify(observed)).not.toContain(AI_LOOPBACK_FIXTURE_TOKEN);
	});

	test("probe 观察拒绝旧 prompt、多余消息与工具声明", async () => {
		fixture.clearObservations();
		for (const body of [
			{ ...responsesProbeBody(), instructions: "old probe instructions" },
			{ ...responsesProbeBody(), input: [{ role: "user", content: "z-pet connection test" }] },
			{ ...responsesProbeBody(), input: [...responsesProbeBody().input, { role: "user", content: "extra" }] },
			{ ...responsesProbeBody(), tools: [] },
		]) {
			await (await postJson(url("ok", "/v1/responses"), body)).text();
		}
		expect(fixture.observations()).toHaveLength(4);
		expect(fixture.observations().every((entry) => entry.minimalProbeInput === false)).toBe(true);
	});
});

describe("loopback fixture: 凭据行为", () => {
	test("guarded 接受正确 token", async () => {
		const response = await postJson(
			url("guarded", "/v1/chat/completions"),
			chatBody(),
			{ authorization: `Bearer ${AI_LOOPBACK_FIXTURE_TOKEN}` },
		);
		expect(response.status).toBe(200);
	});

	test("guarded 拒绝缺失 / 错误 token（401）", async () => {
		const missing = await postJson(url("guarded", "/v1/chat/completions"), chatBody());
		expect(missing.status).toBe(401);
		const wrong = await postJson(
			url("guarded", "/v1/chat/completions"),
			chatBody(),
			{ authorization: `Bearer ${AI_LOOPBACK_FIXTURE_STALE_TOKEN}` },
		);
		expect(wrong.status).toBe(401);
	});

	test.each(["", "Bearer", "Bearer anything"])("noauth 拒绝存在的 Authorization 头 %j，接受无鉴权请求", async (authorization) => {
		fixture.clearObservations();
		const withAuth = await postJson(url("noauth", "/v1/chat/completions"), chatBody(), { authorization });
		expect(withAuth.status).toBe(401);
		expect(fixture.observations()[0]).toMatchObject({ authorization: "present", note: "unexpected-authorization" });
		const withoutAuth = await postJson(url("noauth", "/v1/chat/completions"), chatBody());
		expect(withoutAuth.status).toBe(200);
	});
});

describe("loopback fixture: desktop input opt-in observation", () => {
	test("records only a hash and Unicode scalar count for synthetic user text", async () => {
		const observedFixture = startAiLoopbackProviderFixture({ captureSyntheticUser: true });
		try {
			const text = "中文 mixed，emoji 🐱‍👤";
			const address = await observedFixture.address();
			const response = await fetch(`http://${address.host}:${address.port}/ok/v1/chat/completions`, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ model: "loopback-primary", messages: [{ role: "user", content: text }] }),
			});
			expect(response.status).toBe(200);
			expect(observedFixture.observations()).toEqual([expect.objectContaining({
				userMessageCount: 1,
				userTextSha256: hashSyntheticUserText(text),
				userTextScalarCount: [...text].length,
			})]);
			expect(JSON.stringify(observedFixture.observations())).not.toContain(text);
		} finally {
			await observedFixture.close();
		}
	});
});

describe("loopback fixture: HTTP 状态与模型目录变化", () => {
	test.each([
		{ scenario: "status-402", apiFormat: "openai-chat-completions", path: "/v1", status: 402, kind: "invalid-credential", providerMessage: "Insufficient credit balance" },
		{ scenario: "zhipu", apiFormat: "openai-chat-completions", path: "/api/coding/paas/v4", servicePresetId: "zhipu-glm-coding", model: "glm-5.5-air", status: 400, kind: "model-unavailable", providerMessage: "模型不存在或暂未开放" },
		{ scenario: "zhipu-balance", apiFormat: "openai-chat-completions", path: "/api/paas/v4", servicePresetId: "zhipu-glm", model: "glm-5.3", status: 400, kind: "invalid-credential", providerMessage: "余额不足，请充值后重试" },
		{ scenario: "responses-budget-unsupported", apiFormat: "openai-responses", path: "/v1", status: 400, kind: "unsupported-capability", providerMessage: "Unsupported parameter: max_output_tokens" },
	])("真实 Pi probe 保留 $scenario 的分类、HTTP 状态与单请求边界", async ({ scenario, apiFormat, path, servicePresetId, model, status, kind, providerMessage }) => {
		fixture.clearObservations();
		const failure = await runProbe(piProbe(scenario, {
			apiFormat, baseURL: url(scenario, path),
			...(servicePresetId ? { servicePresetId } : {}),
			...(model ? { model } : {}),
		})).catch((error) => error);
		expect(failure).toBeInstanceOf(Error);
		expect(failure.message).toBe(kind);
		expect(failure.statusCode).toBe(status);
		const observations = fixture.observations();
		expect(observations).toHaveLength(1);
		expect(observations[0]).toMatchObject({
			scenario, method: "POST", status, stream: true, authorization: "present",
			path: `${path}/${apiFormat === "openai-responses" ? "responses" : "chat/completions"}`,
			minimalProbeInput: true, toolsPresent: false,
		});
		expect(apiFormat === "openai-responses" ? observations[0].maxOutputTokens : observations[0].maxTokens).toBe(16);
		const exposed = JSON.stringify({ failure: { message: failure.message, statusCode: failure.statusCode, stack: failure.stack }, observations });
		for (const privateValue of [AI_LOOPBACK_FIXTURE_TOKEN, AI_LOOPBACK_FIXTURE_STALE_TOKEN, providerMessage, "Reply with a short confirmation."]) {
			expect(exposed).not.toContain(privateValue);
		}
	});

	test.each([
		["status-401", 401],
		["status-402", 402],
		["status-403", 403],
		["status-429", 429],
		["status-500", 500],
		["status-503", 503],
	])("%s 返回对应状态", async (scenario, expected) => {
		const response = await postJson(url(scenario, "/v1/chat/completions"), chatBody());
		expect(response.status).toBe(expected);
	});

	test("status-402 body 表达余额不足", async () => {
		const response = await postJson(url("status-402", "/v1/chat/completions"), chatBody());
		const body = await response.json();
		expect(body.error.message).toContain("credit balance");
	});

	test("model-not-found 返回 404 且 body 提到 model", async () => {
		const response = await postJson(url("model-not-found", "/v1/chat/completions"), chatBody("missing-model"));
		expect(response.status).toBe(404);
		const body = await response.json();
		expect(body.error.message).toContain("model");
	});

	test("empty-models 返回空 data 列表", async () => {
		const response = await fetch(url("empty-models", "/v1/models"));
		expect(response.status).toBe(200);
		const body = await response.json();
		expect(body.data).toEqual([]);
	});

	test("extra-models 返回套餐外额外模型", async () => {
		const response = await fetch(url("extra-models", "/v1/models"));
		const body = await response.json();
		const ids = body.data.map((model) => model.id);
		expect(ids).toContain("glm-5.3");
		expect(ids).toContain("glm-5.5-air");
		expect(ids.length).toBeGreaterThan(2);
	});

	test("models-unauthorized 对 /models 返回 401 但聊天可用", async () => {
		const models = await fetch(url("models-unauthorized", "/v1/models"));
		expect(models.status).toBe(401);
		const chat = await postJson(url("models-unauthorized", "/v1/chat/completions"), chatBody());
		expect(chat.status).toBe(200);
	});

	test("models-missing 对 /models 返回 404 但聊天可用", async () => {
		const models = await fetch(url("models-missing", "/v1/models"));
		expect(models.status).toBe(404);
		const chat = await postJson(url("models-missing", "/v1/chat/completions"), chatBody());
		expect(chat.status).toBe(200);
	});

	test("bad-json 返回 200 但 body 不是合法 JSON", async () => {
		const response = await postJson(url("bad-json", "/v1/chat/completions"), chatBody());
		expect(response.status).toBe(200);
		const text = await response.text();
		expect(text).toBe("not-json{");
	});
});

describe("loopback fixture: 智谱路线", () => {
	test("通用路径 /api/paas/v4 返回成功与通用目录", async () => {
		const chat = await postJson(url("zhipu", "/api/paas/v4/chat/completions"), chatBody("glm-5.3"));
		expect(chat.status).toBe(200);
		const models = await fetch(url("zhipu", "/api/paas/v4/models"));
		const body = await models.json();
		expect(body.data.map((model) => model.id)).toContain("glm-5.1");
	});

	test("Coding 路径套餐内模型可用且目录包含套餐外候选", async () => {
		const chat = await postJson(url("zhipu", "/api/coding/paas/v4/chat/completions"), chatBody("glm-5.3-flash"));
		expect(chat.status).toBe(200);
		const models = await fetch(url("zhipu", "/api/coding/paas/v4/models"));
		const body = await models.json();
		const ids = body.data.map((model) => model.id);
		expect(ids).toContain("glm-5.3");
		expect(ids).toContain("glm-5.5-air");
	});

	test("Coding 路径套餐外模型返回 400 与模型不可用 body", async () => {
		const response = await postJson(url("zhipu", "/api/coding/paas/v4/chat/completions"), chatBody("glm-5.5-air"));
		expect(response.status).toBe(400);
		const body = await response.json();
		expect(body.error.message).toContain("模型");
	});

	test("zhipu-balance 返回 1113 余额不足", async () => {
		const response = await postJson(url("zhipu-balance", "/api/paas/v4/chat/completions"), chatBody("glm-5.3"));
		expect(response.status).toBe(400);
		const body = await response.json();
		expect(body.error.code).toBe("1113");
		expect(body.error.message).toContain("余额不足");
	});
});

describe("loopback fixture: 流式首块后失败", () => {
	test("真实 Pi 首块后中断分类明确，同一连接修复 endpoint 后可恢复", async () => {
		fixture.clearObservations();
		const request = {
			version: PROTOCOL_VERSION, providerId: "openai-compatible", servicePresetId: "custom-openai-compatible",
			apiFormat: "openai-chat-completions", credentialPolicy: "required",
			model: "loopback-primary", apiKey: AI_LOOPBACK_FIXTURE_TOKEN, baseUrl: url("stream-flap"),
			maxOutputTokens: 16, assistantContext: "", fileTools: false, webSearch: false, petFeedback: false, appTools: false,
			messages: [{ role: "user", content: "Synthetic stream recovery check" }],
		};
		const partial = [];
		expect(await runTurn(request, (event) => partial.push(event)))
			.toEqual({ type: "error", kind: "provider-unavailable" });
		expect(partial.filter((event) => event.type === "text-delta").map((event) => event.delta).join("")).toBe("partial");
		const recovered = [];
		expect(await runTurn({ ...request, baseUrl: url("guarded") }, (event) => recovered.push(event)))
			.toEqual({ type: "completed" });
		expect(recovered.filter((event) => event.type === "text-delta").map((event) => event.delta).join("")).toBe("loopback reply");
		expect(fixture.observations()).toEqual([
			expect.objectContaining({ scenario: "stream-flap", stream: true, modelId: request.model, authorization: "present" }),
			expect.objectContaining({ scenario: "guarded", status: 200, stream: true, modelId: request.model, authorization: "present" }),
		]);
	});

	test("stream-flap 发送首块后中断连接", async () => {
		const response = await postJson(url("stream-flap", "/v1/chat/completions"), chatBody("loopback-primary", true));
		expect(response.status).toBe(200);
		// 半截事件后连接被销毁：读取体必须以失败告终，且正文不含 [DONE] 终止标记。
		let text = "";
		let readFailed = false;
		try {
			for await (const chunk of response.body) {
				text += Buffer.from(chunk).toString("utf8");
			}
		} catch {
			readFailed = true;
		}
		expect(readFailed).toBe(true);
		expect(text).toContain("partial");
		expect(text).not.toContain("[DONE]");
	});

	test("stream-flap 非流式返回 500", async () => {
		const response = await postJson(url("stream-flap", "/v1/chat/completions"), chatBody());
		expect(response.status).toBe(500);
	});
});

describe("loopback fixture: 脱敏观察", () => {
	test("观察只含方法 / 路径 / 状态 / Authorization 存在性与 model id", async () => {
		fixture.clearObservations();
		await postJson(
			url("guarded", "/v1/chat/completions"),
			chatBody("loopback-primary"),
			{ authorization: `Bearer ${AI_LOOPBACK_FIXTURE_TOKEN}` },
		);
		// 轮换旧 Key 同样不得进入观察日志（阶段审查收口）。
		await postJson(
			url("guarded", "/v1/chat/completions"),
			chatBody("loopback-primary"),
			{ authorization: `Bearer ${AI_LOOPBACK_FIXTURE_STALE_TOKEN}` },
		);
		await fetch(url("ok", "/v1/models"));
		const observations = fixture.observations();
		expect(observations).toHaveLength(3);
		const serialized = JSON.stringify(observations);
		expect(serialized).not.toContain(AI_LOOPBACK_FIXTURE_TOKEN);
		expect(serialized).not.toContain(AI_LOOPBACK_FIXTURE_STALE_TOKEN);
		expect(serialized).not.toContain("fixture contract test");
		expect(observations[0]).toMatchObject({
			scenario: "guarded",
			method: "POST",
			path: "/v1/chat/completions",
			status: 200,
			authorization: "present",
			modelId: "loopback-primary",
		});
		expect(observations[1]).toMatchObject({
			scenario: "guarded",
			status: 401,
			authorization: "present",
		});
		expect(observations[2]).toMatchObject({
			scenario: "ok",
			method: "GET",
			path: "/v1/models",
			authorization: "absent",
		});
	});

	test("fixture 控制端点返回观察并支持清空", async () => {
		const before = await fetch(`${origin}/__fixture/observations`);
		const body = await before.json();
		expect(Array.isArray(body.observations)).toBe(true);
		const cleared = await fetch(`${origin}/__fixture/observations`, { method: "DELETE" });
		expect((await cleared.json()).cleared).toBe(true);
		expect(fixture.observations()).toHaveLength(0);
	});

	test("未知 scenario 返回 404 并记录 unknown-scenario", async () => {
		const response = await fetch(url("does-not-exist", "/v1/models"));
		expect(response.status).toBe(404);
		expect(fixture.observations().some((entry) => entry.note === "unknown-scenario")).toBe(true);
	});
});


describe("bounded observation evidence", () => {
	// 501 次串行请求在 Windows 上单次 fetch 更慢（每请求都要建连），默认 5s 会误判超时。
	test("overflow is explicit and clear resets both evidence and completeness", async () => {
		const isolated = startAiLoopbackProviderFixture();
		try {
			const base = await isolated.baseUrl("noauth");
			for (let i = 0; i < 501; i++) {
				const response = await fetch(base + "/models");
				await response.arrayBuffer();
			}
			expect(isolated.observationCoverage()).toEqual({ complete: false, dropped: 1 });
			expect(isolated.observations()).toHaveLength(500);
			expect(isolated.observations()[0].index).toBe(1);
			expect(isolated.observations().at(-1).index).toBe(500);
			isolated.clearObservations();
			expect(isolated.observations()).toEqual([]);
			expect(isolated.observationCoverage()).toEqual({ complete: true, dropped: 0 });
		} finally { await isolated.close(); }
	}, 30000);
});
