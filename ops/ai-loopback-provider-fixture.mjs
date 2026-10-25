#!/usr/bin/env node
// ZP-2026-0093：AI loopback provider fixture。
//
// 一个只监听 127.0.0.1、动态端口的本地 HTTP 服务，用来给桌面发行 E2E 提供
// 可重放、确定性的 provider 行为，不依赖真实网络、真实 Key 或真实账单：
//   - 以 URL 首段作为 scenario id（例如 http://127.0.0.1:<port>/guarded/v1），
//     同一 fixture 可同时服务多个行为，切换行为只换 baseURL，不需要改服务状态；
//   - 覆盖最小成功响应、SSE 流式（含首块后中断）、HTTP 401/402/403/429/5xx、
//     /models 变化 / 空列表 / 额外模型、模型不存在、套餐外模型、余额不足、
//     挂起（超时）、连接拒绝与坏 JSON；
//   - `guarded` 场景只接受固定合成 token（见 AI_LOOPBACK_FIXTURE_TOKEN），
//     用于验证凭据轮换后旧 Key 不再可用；
//   - `noauth` 场景拒绝任何 Authorization 头，用于验证无 Key 本地服务不会
//     收到空 Bearer；
//   - 观察日志只记录脱敏事实（方法、路径、状态码、是否携带 Authorization、
//     请求中的 model id 与 stream 标记），绝不记录 secret、header 值或聊天正文。
//
// 该 fixture 同时被 `ops/run-ai-release-e2e.mjs`（桌面 E2E 编排）和
// `ops/ai-loopback-provider-fixture.test.mjs`（契约测试）复用。

import { createHash } from "node:crypto";
import { createServer } from "node:http";

/** 固定合成 token：仅是 loopback 行为开关，不是任何真实服务的凭据格式。 */
export const AI_LOOPBACK_FIXTURE_TOKEN = "zpet-e2e-loopback-token";

/** 旧 token：凭据轮换场景中代表“已被替换的旧 Key”。 */
export const AI_LOOPBACK_FIXTURE_STALE_TOKEN = "zpet-e2e-loopback-stale-token";

/**
 * fixture 的全部合成 token（id + 值）。发行 E2E 的 secret 扫描逐一覆盖：
 * 轮换场景里“旧 Key”与“当前 Key”一样都是不能泄漏的合成值。
 * 报告 / 检查 id 只使用 `id`，绝不写入 `value`。
 */
export const AI_LOOPBACK_FIXTURE_SECRET_TOKENS = [
	{ id: "fixture-token", value: AI_LOOPBACK_FIXTURE_TOKEN },
	{ id: "fixture-stale-token", value: AI_LOOPBACK_FIXTURE_STALE_TOKEN },
];

/** Stable, low-sensitivity identity for a synthetic user message. */
export function hashSyntheticUserText(text) {
	return createHash("sha256").update(text, "utf8").digest("hex");
}

function collectUserTexts(body) {
	const texts = [];
	for (const message of Array.isArray(body?.messages) ? body.messages : []) {
		if (message?.role !== "user") continue;
		if (typeof message.content === "string") {
			texts.push(message.content);
		} else if (Array.isArray(message.content)) {
			for (const part of message.content) {
				if (typeof part?.text === "string") texts.push(part.text);
			}
		}
	}
	for (const item of Array.isArray(body?.input) ? body.input : []) {
		if (item?.role !== "user") continue;
		if (typeof item.content === "string") texts.push(item.content);
		else if (Array.isArray(item.content)) {
			for (const part of item.content) {
				if (typeof part?.text === "string") texts.push(part.text);
			}
		}
	}
	return texts;
}

/** fixture 支持的全部 scenario id；供契约测试核对场景覆盖。 */
export const AI_LOOPBACK_FIXTURE_SCENARIO_IDS = [
	"ok",
	"guarded",
	"noauth",
	"extra-models",
	"empty-models",
	"models-unauthorized",
	"models-missing",
	"model-not-found",
	"status-401",
	"status-402",
	"status-403",
	"status-429",
	"status-500",
	"status-503",
	"zhipu",
	"zhipu-balance",
	"stream-flap",
	"bad-json",
	"hang",
	"responses-incomplete-budget",
	"responses-failed",
	"responses-cancelled",
	"responses-queued",
	"responses-in-progress",
	"responses-incomplete-filter",
	"responses-reasoning-only",
	"responses-empty",
	"responses-refusal",
	"responses-missing-status",
	"responses-unknown-status",
	"responses-generation-error",
	"responses-headers-hang",
	"responses-truncated",
	"responses-budget-unsupported",
];

const MAX_BODY_BYTES = 1024 * 1024;
const MAX_OBSERVATIONS = 500;

const ZHIPU_PLAN_MODELS = ["glm-5.3", "glm-5.3-flash"];
const ZHIPU_CODING_EXTRA_MODELS = [
	"glm-5.5-air",
	"glm-5.2",
	"embedding-3",
	"cogview-4",
];

function sseChunk(payload) {
	return `data: ${JSON.stringify(payload)}\n\n`;
}

function chatCompletionChunk(model, delta, finishReason = null) {
	return {
		id: `chatcmpl-loopback`,
		object: "chat.completion.chunk",
		created: 1_700_000_000,
		model,
		choices: [{ index: 0, delta, finish_reason: finishReason }],
	};
}

function chatCompletionBody(model, stream) {
	return {
		id: "chatcmpl-loopback",
		object: stream ? "chat.completion.chunk" : "chat.completion",
		created: 1_700_000_000,
		model,
		choices: [
			{
				index: 0,
				message: stream ? undefined : { role: "assistant", content: "loopback reply" },
				delta: stream ? { role: "assistant" } : undefined,
				finish_reason: "stop",
			},
		],
		usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
	};
}

function responsesBody(model) {
	return {
		id: "resp-loopback",
		object: "response",
		created_at: 1_700_000_000,
		model,
		status: "completed",
		output: [
			{
				type: "message",
				id: "msg-loopback",
				role: "assistant",
				content: [{ type: "output_text", text: "loopback reply" }],
			},
		],
		usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
	};
}

function responsesScenarioBody(model, scenario) {
	const body = responsesBody(model);
	switch (scenario) {
		case "responses-incomplete-budget":
			body.status = "incomplete";
			body.incomplete_details = { reason: "max_output_tokens" };
			break;
		case "responses-failed":
			body.status = "failed";
			body.error = { code: "server_error", message: "Synthetic generation failure" };
			break;
		case "responses-cancelled":
			body.status = "cancelled";
			break;
		case "responses-queued":
			body.status = "queued";
			break;
		case "responses-in-progress":
			body.status = "in_progress";
			break;
		case "responses-incomplete-filter":
			body.status = "incomplete";
			body.incomplete_details = { reason: "content_filter" };
			break;
		case "responses-reasoning-only":
			body.status = "incomplete";
			body.incomplete_details = { reason: "max_output_tokens" };
			body.output = [{ type: "reasoning", summary: [{ type: "summary_text", text: "Synthetic reasoning" }] }];
			break;
		case "responses-empty":
			body.output = [];
			break;
		case "responses-refusal":
			body.output[0].content = [{ type: "refusal", refusal: "Synthetic refusal" }];
			break;
		case "responses-missing-status":
			delete body.status;
			break;
		case "responses-unknown-status":
			body.status = "unknown";
			break;
		case "responses-generation-error":
			body.error = { code: "server_error", message: "Synthetic generation failure" };
			break;
	}
	return body;
}

/** Pi consumes Responses SSE; retain JSON for callers explicitly requesting it. */
function responsesStreamBody(body, { omitTerminal = false } = {}) {
	const events = [{ type: "response.created", response: { id: body.id, status: "in_progress" } }];
	for (const [index, item] of (body.output ?? []).entries()) {
		events.push({ type: "response.output_item.added", output_index: index, item: { ...item, content: [] } });
		for (const [contentIndex, part] of (item.content ?? []).entries()) {
			if (part.type === "output_text") {
				events.push({ type: "response.output_text.delta", output_index: index, content_index: contentIndex, delta: part.text });
			}
		}
		events.push({ type: "response.output_item.done", output_index: index, item });
	}
	if (!omitTerminal) {
		const type = body.status === "incomplete" ? "response.incomplete"
			: body.status === "failed" ? "response.failed" : "response.completed";
		events.push({ type, response: body });
	}
	return events.map(sseChunk).join("");
}

function isMinimalPiProbe(body, endpoint) {
	if (body?.tools !== undefined || body?.instructions !== undefined) return false;
	const messages = endpoint === "responses" ? body?.input : body?.messages;
	if (!Array.isArray(messages) || messages.length !== 1 || messages[0]?.role !== "user") return false;
	const content = messages[0].content;
	return content === "Reply with a short confirmation."
		|| (Array.isArray(content) && content.length === 1
			&& content[0]?.type === (endpoint === "responses" ? "input_text" : "text")
			&& content[0]?.text === "Reply with a short confirmation.");
}

function modelsBody(ids) {
	return { object: "list", data: ids.map((id) => ({ id, object: "model", owned_by: "loopback" })) };
}

function errorBody(message, code) {
	const error = { message };
	if (code !== undefined) {
		error.code = String(code);
	}
	return JSON.stringify({ error });
}

/**
 * 解析 `/\<scenario>/\<rest...>` 形式的路径。scenario 是行为开关，
 * rest 保持原始路径（兼容任意官方路径形状，例如 /api/coding/paas/v4）。
 */
function parseScenarioPath(pathname) {
	if (!pathname.startsWith("/")) {
		return { scenario: "", rest: "" };
	}
	const withoutLeading = pathname.slice(1);
	const separator = withoutLeading.indexOf("/");
	if (separator < 0) {
		return { scenario: withoutLeading, rest: "" };
	}
	return {
		scenario: withoutLeading.slice(0, separator),
		rest: `/${withoutLeading.slice(separator + 1)}`,
	};
}

function classifyEndpoint(rest, method) {
	if (method === "GET" && rest.endsWith("/models")) {
		return "models";
	}
	if (method === "POST" && rest.endsWith("/chat/completions")) {
		return "chat-completions";
	}
	if (method === "POST" && rest.endsWith("/responses")) {
		return "responses";
	}
	return "unknown";
}

export function startAiLoopbackProviderFixture(options = {}) {
	const token = options.token ?? AI_LOOPBACK_FIXTURE_TOKEN;
	const observations = [];
	let droppedObservations = 0;
	let closed = false;

	function record(entry) {
		if (observations.length >= MAX_OBSERVATIONS) {
			observations.shift();
			droppedObservations += 1;
		}
		observations.push({
			index: observations.length + droppedObservations,
			...entry,
		});
	}

	function readRequestBody(request) {
		return new Promise((resolve) => {
			let size = 0;
			const chunks = [];
			request.on("data", (chunk) => {
				size += chunk.length;
				if (size > MAX_BODY_BYTES) {
					request.destroy();
					resolve(null);
					return;
				}
				chunks.push(chunk);
			});
			request.on("end", () => {
				resolve(Buffer.concat(chunks).toString("utf8"));
			});
			request.on("error", () => resolve(null));
		});
	}

	function sendJson(response, status, body) {
		const payload = typeof body === "string" ? body : JSON.stringify(body);
		response.writeHead(status, {
			"content-type": "application/json",
			"content-length": Buffer.byteLength(payload),
		});
		response.end(payload);
	}

	function sendStreamingReply(response, model) {
		response.writeHead(200, {
			"content-type": "text/event-stream",
			"cache-control": "no-cache",
		});
		response.write(sseChunk(chatCompletionChunk(model, { role: "assistant" })));
		response.write(sseChunk(chatCompletionChunk(model, { content: "loopback " })));
		response.write(sseChunk(chatCompletionChunk(model, { content: "reply" })));
		response.write(sseChunk(chatCompletionChunk(model, {}, "stop")));
		response.write("data: [DONE]\n\n");
		response.end();
	}

	function sendResponsesReply(response, body, stream) {
		if (!stream) return sendJson(response, 200, body);
		response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
		response.end(responsesStreamBody(body));
	}

	/** SSE 首块后中断：先发一个正常增量，再写半截事件并直接断开连接。 */
	function sendStreamFlap(response, model) {
		response.writeHead(200, {
			"content-type": "text/event-stream",
			"cache-control": "no-cache",
		});
		response.write(sseChunk(chatCompletionChunk(model, { role: "assistant" })));
		response.write(sseChunk(chatCompletionChunk(model, { content: "partial" })));
		// 半截 JSON + 立即销毁 socket，客户端必须把这次流判定为失败终态。
		response.write('data: {"choices":[{"delta":{"co');
		setTimeout(() => {
			response.destroy();
		}, 20);
	}

	async function handleProviderRequest(request, response, scenario, rest) {
		const method = request.method ?? "GET";
		const endpoint = classifyEndpoint(rest, method);
		const authorization = request.headers.authorization;
		const hasAuthorization = Object.hasOwn(request.headers, "authorization");
		const rawBody = method === "POST" ? await readRequestBody(request) : null;
		let body = null;
		if (rawBody) {
			try {
				body = JSON.parse(rawBody);
			} catch {
				body = null;
			}
		}
		const modelId = typeof body?.model === "string" ? body.model : undefined;
		const stream = body?.stream === true;
		const syntheticUserTexts = options.captureSyntheticUser ? collectUserTexts(body) : [];
		const base = {
			scenario,
			method,
			path: rest,
			authorization: hasAuthorization ? "present" : "absent",
			...(modelId ? { modelId } : {}),
			...(typeof body?.stream === "boolean" ? { stream: body.stream } : {}),
			...(typeof body?.max_output_tokens === "number" ? { maxOutputTokens: body.max_output_tokens } : {}),
			...(typeof body?.max_tokens === "number" ? { maxTokens: body.max_tokens } : {}),
			...(typeof body?.store === "boolean" ? { store: body.store } : {}),
			...(options.captureSyntheticUser && syntheticUserTexts.length > 0 ? {
				userMessageCount: syntheticUserTexts.length,
				userTextSha256: hashSyntheticUserText(syntheticUserTexts.at(-1)),
				userTextScalarCount: [...syntheticUserTexts.at(-1)].length,
			} : {}),
			...(endpoint === "responses" || endpoint === "chat-completions" ? {
				minimalProbeInput: isMinimalPiProbe(body, endpoint),
				toolsPresent: body?.tools !== undefined,
			} : {}),
		};

		const finish = (status, extra = {}) => {
			record({ ...base, status, ...extra });
			return status;
		};

		const requireToken = () => {
			if (authorization === `Bearer ${token}`) {
				return true;
			}
			finish(401, { note: hasAuthorization ? "wrong-token" : "missing-token" });
			sendJson(response, 401, errorBody("Invalid API key provided", "1002"));
			return false;
		};

		switch (scenario) {
			case "ok": {
				finish(200);
				if (endpoint === "models") {
					sendJson(response, 200, modelsBody(["loopback-primary", "loopback-secondary"]));
				} else if (endpoint === "chat-completions") {
					if (stream) {
						sendStreamingReply(response, modelId ?? "loopback-primary");
					} else {
						sendJson(response, 200, chatCompletionBody(modelId ?? "loopback-primary", false));
					}
				} else if (endpoint === "responses") {
					sendResponsesReply(response, responsesBody(modelId ?? "loopback-primary"), stream);
				} else {
					sendJson(response, 404, errorBody("Unknown endpoint"));
				}
				return;
			}
			case "guarded": {
				if (!requireToken()) {
					return;
				}
				finish(200);
				if (endpoint === "models") {
					sendJson(response, 200, modelsBody(["loopback-primary", "loopback-secondary"]));
				} else if (endpoint === "chat-completions") {
					if (stream) {
						sendStreamingReply(response, modelId ?? "loopback-primary");
					} else {
						sendJson(response, 200, chatCompletionBody(modelId ?? "loopback-primary", false));
					}
				} else if (endpoint === "responses") {
					sendResponsesReply(response, responsesBody(modelId ?? "loopback-primary"), stream);
				} else {
					sendJson(response, 404, errorBody("Unknown endpoint"));
				}
				return;
			}
			case "noauth": {
				if (hasAuthorization) {
					// 无 Key 本地服务不应收到（空）Authorization 头。
					finish(401, { note: "unexpected-authorization" });
					sendJson(response, 401, errorBody("This endpoint does not accept Authorization headers"));
					return;
				}
				finish(200);
				if (endpoint === "models") {
					sendJson(response, 200, modelsBody(["local-model-a", "local-model-b"]));
				} else if (endpoint === "chat-completions") {
					if (stream) {
						sendStreamingReply(response, modelId ?? "local-model-a");
					} else {
						sendJson(response, 200, chatCompletionBody(modelId ?? "local-model-a", false));
					}
				} else if (endpoint === "responses") {
					sendResponsesReply(response, responsesBody(modelId ?? "local-model-a"), stream);
				} else {
					sendJson(response, 404, errorBody("Unknown endpoint"));
				}
				return;
			}
			case "responses-incomplete-budget":
			case "responses-failed":
			case "responses-cancelled":
			case "responses-queued":
			case "responses-in-progress":
			case "responses-incomplete-filter":
			case "responses-reasoning-only":
			case "responses-empty":
			case "responses-refusal":
			case "responses-missing-status":
			case "responses-unknown-status":
			case "responses-generation-error": {
				finish(200);
				sendResponsesReply(response, responsesScenarioBody(modelId ?? "loopback-primary", scenario), stream);
				return;
			}
			case "responses-budget-unsupported": {
				const status = body?.max_output_tokens === undefined ? 200 : 400;
				finish(status);
				if (status === 200) sendResponsesReply(response, responsesBody(modelId ?? "loopback-primary"), stream);
				else sendJson(response, status, errorBody("Unsupported parameter: max_output_tokens"));
				return;
			}
			case "responses-headers-hang": {
				finish(200, { outcome: "body-hung" });
				response.writeHead(200, { "content-type": stream ? "text/event-stream" : "application/json" });
				response.flushHeaders();
				response.on("close", () => record({ ...base, status: 200, outcome: "client-aborted" }));
				return;
			}
			case "responses-truncated": {
				finish(200, { outcome: "body-truncated" });
				if (stream) {
					response.writeHead(200, { "content-type": "text/event-stream" });
					response.write(responsesStreamBody(responsesBody(modelId ?? "loopback-primary"), { omitTerminal: true }));
					response.write('data: {"type":"response.completed","response":');
				} else {
					response.writeHead(200, { "content-type": "application/json", "content-length": 256 });
					response.write('{"status":"completed","output":');
				}
				setTimeout(() => response.destroy(), 20);
				return;
			}
			case "extra-models": {
				finish(200);
				if (endpoint === "models") {
					sendJson(response, 200, modelsBody([...ZHIPU_PLAN_MODELS, ...ZHIPU_CODING_EXTRA_MODELS]));
				} else if (endpoint === "chat-completions") {
					sendJson(response, 200, chatCompletionBody(modelId ?? "glm-5.3", false));
				} else {
					sendJson(response, 404, errorBody("Unknown endpoint"));
				}
				return;
			}
			case "empty-models": {
				if (endpoint === "models") {
					finish(200);
					sendJson(response, 200, modelsBody([]));
					return;
				}
				finish(200);
				sendJson(response, 200, chatCompletionBody(modelId ?? "loopback-primary", false));
				return;
			}
			case "models-unauthorized": {
				if (endpoint === "models") {
					finish(401);
					sendJson(response, 401, errorBody("Invalid API key provided", "1002"));
					return;
				}
				finish(200);
				sendJson(response, 200, chatCompletionBody(modelId ?? "loopback-primary", false));
				return;
			}
			case "models-missing": {
				if (endpoint === "models") {
					finish(404);
					sendJson(response, 404, errorBody("Unknown endpoint"));
					return;
				}
				finish(200);
				sendJson(response, 200, chatCompletionBody(modelId ?? "loopback-primary", false));
				return;
			}
			case "model-not-found": {
				if (endpoint === "models") {
					finish(200);
					sendJson(response, 200, modelsBody(["loopback-primary"]));
					return;
				}
				finish(404);
				sendJson(response, 404, errorBody("The model does not exist or you do not have access to it", "model_not_found"));
				return;
			}
			case "status-401":
				finish(401);
				sendJson(response, 401, errorBody("Invalid API key provided", "1002"));
				return;
			case "status-402":
				finish(402);
				sendJson(response, 402, errorBody("Insufficient credit balance", "insufficient_quota"));
				return;
			case "status-403":
				finish(403);
				sendJson(response, 403, errorBody("该 API Key 无权访问此资源", "403"));
				return;
			case "status-429":
				finish(429);
				response.writeHead(429, {
					"content-type": "application/json",
					"retry-after": "1",
				});
				response.end(errorBody("Rate limit reached for requests", "rate_limit_exceeded"));
				return;
			case "status-500":
				finish(500);
				sendJson(response, 500, errorBody("Internal server error"));
				return;
			case "status-503":
				finish(503);
				sendJson(response, 503, errorBody("Service unavailable"));
				return;
			case "zhipu-balance":
				finish(400);
				sendJson(response, 400, errorBody("余额不足，请充值后重试", "1113"));
				return;
			case "stream-flap": {
				finish(200, { note: "stream-flap" });
				if (stream) {
					sendStreamFlap(response, modelId ?? "loopback-primary");
				} else {
					sendJson(response, 500, errorBody("Stream failed after first chunk"));
				}
				return;
			}
			case "bad-json": {
				finish(200, { note: "bad-json" });
				response.writeHead(200, { "content-type": "application/json" });
				response.end("not-json{");
				return;
			}
			case "hang": {
				// 不响应，等待客户端超时；记录挂起观察。
				record({ ...base, status: 0, outcome: "hung" });
				request.on("close", () => {
					record({ ...base, status: 0, outcome: "client-aborted" });
				});
				return;
			}
			case "zhipu": {
				const isCoding = rest.startsWith("/api/coding/");
				if (endpoint === "models") {
					finish(200);
					sendJson(
						response,
						200,
						modelsBody(
							isCoding
								? [...ZHIPU_PLAN_MODELS, ...ZHIPU_CODING_EXTRA_MODELS]
								: ["glm-5.3", "glm-5.2", "glm-5.1", "glm-5v-turbo"],
						),
					);
					return;
				}
				if (isCoding && modelId && !ZHIPU_PLAN_MODELS.includes(modelId)) {
					// 套餐外模型：官方语义是账号无权使用该模型。
					finish(400, { note: "out-of-plan-model" });
					sendJson(response, 400, errorBody("模型不存在或暂未开放", "1214"));
					return;
				}
				finish(200);
				if (endpoint === "chat-completions") {
					if (stream) {
						sendStreamingReply(response, modelId ?? "glm-5.3");
					} else {
						sendJson(response, 200, chatCompletionBody(modelId ?? "glm-5.3", false));
					}
				} else {
					sendJson(response, 404, errorBody("Unknown endpoint"));
				}
				return;
			}
			default: {
				record({ ...base, status: 404, note: "unknown-scenario" });
				sendJson(response, 404, errorBody(`Unknown fixture scenario: ${scenario}`));
			}
		}
	}

	const server = createServer((request, response) => {
		const url = new URL(request.url ?? "/", `http://127.0.0.1`);
		if (url.pathname === "/__fixture/observations") {
			if (request.method === "DELETE") {
				observations.length = 0;
			droppedObservations = 0;
				sendJson(response, 200, { cleared: true });
				return;
			}
			sendJson(response, 200, { observations, droppedObservations });
			return;
		}
		const { scenario, rest } = parseScenarioPath(url.pathname);
		void handleProviderRequest(request, response, scenario, rest).catch(() => {
			if (!response.headersSent) {
				sendJson(response, 500, errorBody("fixture failure"));
			} else {
				response.destroy();
			}
		});
	});

	const listen = new Promise((resolveListen, rejectListen) => {
		server.once("error", rejectListen);
		server.listen(options.port ?? 0, options.host ?? "127.0.0.1", () => {
			resolveListen(server.address());
		});
	});

	return {
		/** 监听地址（仅 127.0.0.1）。 */
		async address() {
			const address = await listen;
			return { host: address.address, port: address.port };
		},
		/** 构造某 scenario 的 API 根地址；pathPrefix 支持官方路径形状。 */
		async baseUrl(scenario, pathPrefix = "/v1") {
			const { host, port } = await this.address();
			const prefix = pathPrefix.startsWith("/") ? pathPrefix : `/${pathPrefix}`;
			return `http://${host}:${port}/${scenario}${prefix === "/" ? "" : prefix}`;
		},
		observations() {
			return [...observations];
		},
		observationCoverage() {
			return { complete: droppedObservations === 0, dropped: droppedObservations };
		},
		clearObservations() {
			observations.length = 0;
			droppedObservations = 0;
		},
		async close() {
			if (closed) {
				return;
			}
			closed = true;
			await listen;
			await new Promise((resolveClose) => {
				server.close(() => resolveClose());
				for (const socket of server.connections ?? new Set()) {
					socket.destroy();
				}
			});
		},
	};
}

/** CLI 自检：`node ops/ai-loopback-provider-fixture.mjs --self-check`。 */
async function main() {
	if (!process.argv.includes("--self-check")) {
		console.log("usage: node ops/ai-loopback-provider-fixture.mjs --self-check");
		process.exitCode = 2;
		return;
	}
	const fixture = startAiLoopbackProviderFixture();
	const base = await fixture.baseUrl("ok");
	const response = await fetch(`${base}/models`);
	const body = await response.json();
	if (response.status !== 200 || body.data?.length !== 2) {
		throw new Error(`self-check failed: unexpected /models response ${JSON.stringify(body)}`);
	}
	const observations = fixture.observations();
	if (observations.length !== 1 || observations[0].authorization !== "absent") {
		throw new Error(`self-check failed: unexpected observations ${JSON.stringify(observations)}`);
	}
	await fixture.close();
	console.log(`[ai-loopback-fixture] self-check ok (${base})`);
}

const isDirectRun = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isDirectRun) {
	main().catch((error) => {
		console.error(`[ai-loopback-fixture] FAILED: ${error.message}`);
		process.exit(1);
	});
}
