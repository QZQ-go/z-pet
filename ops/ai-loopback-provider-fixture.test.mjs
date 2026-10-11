import { afterAll, beforeAll, describe, expect, test } from "vitest";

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

function responsesProbeBody() {
	return {
		model: "loopback-primary",
		instructions: "You are a z-pet connection test responder.",
		input: [{ role: "user", content: [{ type: "input_text", text: "z-pet connection test" }] }],
		max_output_tokens: 16,
		store: false,
		stream: false,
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

	test("headers 后挂起仅在客户端中止时释放读取", async () => {
		const controller = new AbortController();
		const response = await fetch(url("responses-headers-hang", "/v1/responses"), {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(responsesProbeBody()),
			signal: controller.signal,
		});
		expect(response.status).toBe(200);
		const bodyRead = response.text();
		controller.abort();
		await expect(bodyRead).rejects.toThrow();
	});

	test("提前 EOF 保留 200 headers，读取正文失败", async () => {
		const response = await postJson(url("responses-truncated", "/v1/responses"), responsesProbeBody());
		expect(response.status).toBe(200);
		await expect(response.text()).rejects.toThrow();
	});

	test("Responses 请求预算 / store / stream / 合成输入观察保持脱敏", async () => {
		fixture.clearObservations();
		await postJson(url("guarded", "/v1/responses"), responsesProbeBody(), { authorization: `Bearer ${AI_LOOPBACK_FIXTURE_TOKEN}` });
		expect(fixture.observations()).toEqual([expect.objectContaining({
			maxOutputTokens: 16,
			store: false,
			stream: false,
			minimalProbeInput: true,
			authorization: "present",
		})]);
		const serialized = JSON.stringify(fixture.observations());
		expect(serialized).not.toContain(AI_LOOPBACK_FIXTURE_TOKEN);
		expect(serialized).not.toContain("z-pet connection test");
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

	test("noauth 拒绝任何 Authorization 头，接受无鉴权请求", async () => {
		const withAuth = await postJson(url("noauth", "/v1/chat/completions"), chatBody(), { authorization: "Bearer anything" });
		expect(withAuth.status).toBe(401);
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
