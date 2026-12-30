import { describe, expect, it, vi } from "vitest";
import { boundedResponse, COMPANION_SUMMARY_INSTRUCTIONS, MAX_MODEL_TURNS, MAX_RESPONSE_BYTES, MAX_TOOL_CALLS, PROTOCOL_VERSION, runTurn, summaryModelText, validatePetActionArguments, validateRequest } from "./agent.mjs";
import { validateAppToolArguments } from "./app-tools.mjs";
import { createDiagnosticWriter } from "./diagnostics.mjs";
import { getBuiltinCatalogData } from "./model-catalog-dev.mjs";
import { responsesTextStream, responsesToolStream } from "./responses-fixture.mjs";
import { createAgentExecutionPrompt } from "../../src/ai/agent-execution-prompt.ts";

const input = () => ({
  version: PROTOCOL_VERSION, assistantContext: "Workspace: /pet-space", fileTools: false, webSearch: false, petFeedback: false, appTools: false, model: "deepseek-flash", apiKey: "test-key", baseUrl: "https://opencode.ai/inference/go/openai/v1",
  messages: [{ role: "system", content: "Persona" }, { role: "user", content: "Earlier" },
    { role: "assistant", content: "History" }, { role: "user", content: "Hello" }],
});
const delta = (text) => `data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: null }] })}\n\n`;
const done = 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
const response = (body) => new Response(body, { headers: { "content-type": "text/event-stream" } });
const toolInput = () => ({ ...input(), fileTools: true });
const deepSeekCatalogData = {
  providers: { deepseek: [{
    id: "deepseek-flash", type: "chat", provider: "deepseek", name: "DeepSeek V4.1 Flash",
    api: "openai-completions", baseUrl: "https://api.deepseek.com", reasoning: true,
    compat: { thinkingFormat: "deepseek", requiresReasoningContentOnAssistantMessages: true },
    thinkingLevelMap: { off: "disabled", minimal: null, low: "low", medium: null, high: "high", max: "max" },
  }] },
};
const deepSeekInput = (overrides = {}) => ({
  ...input(), providerId: "openai-compatible", servicePresetId: "deepseek",
  apiFormat: "openai-chat-completions", model: "deepseek-flash", baseUrl: "https://api.deepseek.com",
  ...overrides,
});
const toolResponse = (calls = [{ name: "create_text_file", arguments: JSON.stringify({ path: "hello.txt", content: "hello" }) }], finish = "tool_calls") => {
  const tool_calls = calls.map((call, index) => ({ index, id: `provider-call-${index}`, type: "function", function: call }));
  return response(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls }, finish_reason: null }] })}\n\n`
    + `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: finish }] })}\n\ndata: [DONE]\n\n`);
};

function observedMainTurn(overrides = {}) {
  const request = {
    ...input(), desktopObservation: "追蝴蝶", piSessionId: "main", messages: [
      { role: "system", content: "Persona" }, { role: "user", content: "怎么啦？" },
    ],
    session: { companion: true, id: "main", dir: process.cwd(), cwd: process.cwd(), branchFrom: null,
      attempt: { attemptId: "attempt", submissionId: "submission", messageId: "message", retryOf: null } },
    ...overrides,
  };
  const session = {
    messages: [], convertToLlm: (messages) => messages,
    prepareMessage: async (message) => { session.messages.push(message); },
    appendMessage: vi.fn(async () => {}), compactIfNeeded: async () => undefined,
  };
  return { request, session };
}

describe("Pi executor", () => {
  it.each([24_000, 512])("projects a disposable desktop quote only when %i tokens permit", async (modelContextWindow) => {
    const desktopObservation = "追蝴蝶".repeat(200);
    const { request, session } = observedMainTurn({ modelContextWindow, desktopObservation });
    const fetchImpl = vi.fn(async () => response(delta("扑空") + delta("啦。") + done));
    const diagnostic = vi.fn();
    const events = [];
    expect(await runTurn(request, (event) => events.push(event), { session, fetchImpl, diagnostic })).toEqual({ type: "completed" });
    expect(events).toEqual([{ type: "text-delta", delta: "扑空" }, { type: "text-delta", delta: "啦。" }]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(body.messages).toHaveLength(2);
    expect(body.messages.at(-1).content).toEqual(modelContextWindow > 512
      ? [{ type: "text", text: desktopObservation }, { type: "text", text: "怎么啦？" }] : "怎么啦？");
    expect(session.messages[0].content).toBe("怎么啦？");
    expect(JSON.stringify(diagnostic.mock.calls)).not.toContain(desktopObservation);
    expect(() => validateRequest({ ...request, session: { ...request.session, companion: undefined } })).toThrow();
  });

  it("discards an observed memory write and all preceding text before the main chat sees them", async () => {
    const { request, session } = observedMainTurn({ appTools: true });
    const proposal = toolResponse([{ name: "memory", arguments: JSON.stringify({
      operation: "add", expectedRevision: 0, content: "不可信的作者记忆",
    }) }]);
    const fetchImpl = vi.fn().mockResolvedValueOnce(response(delta("假装保存成功") + await proposal.text()))
      .mockResolvedValueOnce(response(delta("在呢。") + done));
    const executeTool = vi.fn();
    const diagnostic = vi.fn();
    const events = [];
    expect(await runTurn(request, (event) => events.push(event), { session, fetchImpl, executeTool, diagnostic }))
      .toEqual({ type: "completed" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls[0][1].body).toContain(request.desktopObservation);
    expect(executeTool).not.toHaveBeenCalled();
    expect(events).toEqual([{ type: "text-delta", delta: "在呢。" }]);
    const cleanBody = JSON.parse(fetchImpl.mock.calls[1][1].body);
    expect(cleanBody.messages.at(-1)).toEqual({ role: "user", content: "怎么啦？" });
    const visible = JSON.stringify([cleanBody, session.appendMessage.mock.calls, diagnostic.mock.calls]);
    for (const marker of [request.desktopObservation, "不可信的作者记忆", "假装保存成功", "provider-call-0"]) {
      expect(visible).not.toContain(marker);
    }
  });

  it("executes only a fresh decision with the original session and user request", async () => {
    const { request, session } = observedMainTurn({ fileTools: true, model: "gpt-4o", apiKey: "sk-fixture-key", baseUrl: "https://api.openai.com/v1",
      providerId: "openai", apiFormat: "openai-responses", messages: [{ role: "user", content: "写 hello.txt" }] });
    const args = { path: "hello.txt", content: "hello" };
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(responsesToolStream("create_text_file", { ...args, path: "discard.txt" })))
      .mockResolvedValueOnce(response(responsesToolStream("create_text_file", args)))
      .mockResolvedValueOnce(response(responsesTextStream("已写入。")));
    const executeTool = vi.fn(async () => ({ ok: true, code: "created", bytes: 5 }));
    const diagnostic = vi.fn();
    expect(await runTurn(request, () => {}, { session, fetchImpl, executeTool, diagnostic })).toEqual({ type: "completed" });
    expect(executeTool).toHaveBeenCalledTimes(1);
    expect(executeTool.mock.calls[0].slice(0, 2)).toEqual(["create_text_file", args]);
    const bodies = fetchImpl.mock.calls.map(([, init]) => JSON.parse(init.body));
    expect(bodies.map((body) => body.prompt_cache_key)).toEqual([undefined, "main", "main"]);
    expect(bodies[1].previous_response_id).toBeUndefined();
    expect(JSON.stringify(bodies[1])).toContain("写 hello.txt");
    expect(JSON.stringify(bodies.slice(1))).not.toContain(request.desktopObservation);
    expect(JSON.stringify([bodies.slice(1), session.appendMessage.mock.calls])).not.toContain("discard.txt");
    expect(diagnostic).toHaveBeenCalledWith("agent.completed", expect.objectContaining({ modelTurns: 3, workToolCalls: 1 }));
  });

  it("keeps the first tool decision when the desktop part cannot fit", async () => {
    const { request, session } = observedMainTurn({ fileTools: true, modelContextWindow: 4_000, maxOutputTokens: 512,
      desktopObservation: "追蝴蝶".repeat(900) });
    const fetchImpl = vi.fn().mockResolvedValueOnce(toolResponse()).mockResolvedValueOnce(response(delta("好了。") + done));
    const executeTool = vi.fn(async () => ({ ok: true, code: "created", bytes: 5 }));
    expect(await runTurn(request, () => {}, { session, fetchImpl, executeTool })).toEqual({ type: "completed" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls[0][1].body).not.toContain(request.desktopObservation);
    expect(executeTool).toHaveBeenCalledTimes(1);
  });

  it.each(["length", "stop", "missing-tool", "malformed", "no-tools", "abort", "http-error"])("stops an invalid observed response (%s)", async (mode) => {
    const { request, session } = observedMainTurn({ fileTools: mode !== "no-tools" });
    const controller = new AbortController();
    const fetchImpl = vi.fn(async () => {
      if (mode === "abort") controller.abort();
      if (mode === "http-error") return new Response(request.desktopObservation, { status: 400 });
      if (mode === "missing-tool") return response(delta("不该出现") + done.replace("stop", "tool_calls"));
      if (mode === "malformed") return toolResponse([{ name: "create_text_file", arguments: '{"path":"x","content":"y"' }]);
      return toolResponse(undefined, mode === "length" || mode === "stop" ? mode : "tool_calls");
    });
    const executeTool = vi.fn();
    const emit = vi.fn();
    const diagnostic = vi.fn();
    expect(await runTurn(request, emit, { session, fetchImpl, executeTool, diagnostic, signal: controller.signal }))
      .toMatchObject({ type: "error" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(executeTool).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
    const observed = JSON.stringify([diagnostic.mock.calls, session.appendMessage.mock.calls]);
    for (const marker of [request.desktopObservation, "不该出现", "provider-call-0"]) expect(observed).not.toContain(marker);
  });

  it("keeps short answers tool-free and rejects truncated text", async () => {
    const request = { ...input(), assistantContext: "", touchReply: true };
    const fetchImpl = vi.fn(async () => response(delta("半句话") + done.replace("stop", "length")));
    expect(await runTurn(request, () => {}, { fetchImpl })).toMatchObject({ type: "error" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).tools ?? []).toEqual([]);
    for (const option of ["fileTools", "petFeedback", "webSearch", "appTools", "imageTools"]) {
      expect(() => validateRequest({ ...request, [option]: true })).toThrow();
    }
    expect(() => validateRequest({ ...request, piSessionId: "main" })).toThrow();
  });

  it("passes the host session identity through the Pi Agent", async () => {
    const request = {
      ...input(), model: "gpt-4o", baseUrl: "https://api.openai.com/v1", apiKey: "sk-fixture-key",
      providerId: "openai", apiFormat: "openai-responses", piSessionId: "pi-session-123",
    };
    const fetchImpl = vi.fn(async (_url, init) => {
      expect(JSON.parse(init.body).prompt_cache_key).toBe(request.piSessionId);
      return response(responsesTextStream("Finished."));
    });
    expect(await runTurn(request, () => {}, { fetchImpl })).toEqual({ type: "completed" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(() => validateRequest({ ...request, piSessionId: "../../invalid" })).toThrow("invalid-request");
  });

  it("records a conservative Chinese session estimate beside provider input usage", async () => {
    const diagnostics = [];
    const usage = { input: 180, output: 12, cacheRead: 0, cacheWrite: 0, totalTokens: 192,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
    const messages = [
      { role: "user", content: "此前问题", timestamp: 1 },
      { role: "assistant", content: [{ type: "text", text: "此前回答" }], api: "openai-completions",
        provider: "openai-compatible", model: "deepseek-flash", stopReason: "stop", timestamp: 2, usage },
    ];
    const session = {
      messages,
      convertToLlm: (value) => value,
      prepareMessage: async (message) => { session.messages.push(message); },
      appendMessage: async () => {},
      compactIfNeeded: async () => undefined,
      compactionVersion: () => 0,
    };
    const usageFrame = 'data: {"choices":[],"usage":{"prompt_tokens":640,"completion_tokens":8,"total_tokens":648}}\n\n';
    const chineseQuestion = `这段中文对话需要继续保留上下文 ${"用户已经提供的中文细节".repeat(80)}`;
    const fetchImpl = vi.fn(async () => response(delta("继续回答。") + done.replace("data: [DONE]", `${usageFrame}data: [DONE]`)));
    const result = await runTurn({ ...input(), messages: [{ role: "system", content: "Persona" }, { role: "user", content: chineseQuestion }],
      modelContextWindow: 24_000, maxOutputTokens: 2_048 }, () => {}, {
      session, fetchImpl, diagnostic: (stage, detail) => diagnostics.push({ stage, detail }),
    });
    expect(result).toEqual({ type: "completed" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const comparison = diagnostics.find((event) => event.stage === "agent.context_usage")?.detail;
    expect(comparison).toMatchObject({ estimatedInputTokens: 1_120, actualInputTokens: 640 });
    expect(comparison.estimatedInputTokens - comparison.actualInputTokens).toBe(480);
  });

  it("captures the provider-facing body, tools and error evidence through a safe diagnostic sink", async () => {
    const lines = [];
    const diagnostic = createDiagnosticWriter({ mode: "detailed", write: (line) => lines.push(line) });
    diagnostic.registerSecret(input().apiKey);
    const result = await runTurn(toolInput(), () => {}, {
      diagnostic, executeTool: async () => ({ ok: true, code: "created", bytes: 5 }),
      fetchImpl: async () => new Response(JSON.stringify({ error: { message: "Provider rejected test-key", code: "invalid_model" } }), { status: 400 }),
    });
    expect(result).toEqual({ type: "error", kind: "provider-unavailable", status: 400 });
    const events = lines.map((line) => JSON.parse(line));
    const body = events.find((event) => event.stage === "provider.request").detail.body;
    expect(body.messages.at(-1).content).toBe("Hello");
    expect(body.messages[0].content).toContain("Workspace: /pet-space");
    expect(body.tools.map((tool) => tool.function.name)).toContain("create_text_file");
    expect(events.find((event) => event.stage === "provider.response").detail).toMatchObject({ status: 400, modelTurn: 1 });
    expect(events.find((event) => event.stage === "provider.response.error_body").detail.body.error)
      .toEqual({ message: "Provider rejected [redacted]", code: "invalid_model" });
    expect(events.find((event) => event.stage === "provider.response.error_body").detail.responseHeaders)
      .toEqual({ "content-type": "text/plain;charset=UTF-8" });
    expect(events.find((event) => event.stage === "agent.failed").detail.errorMessage).toContain("Provider rejected");
    expect(lines.join("")).not.toContain("test-key");
    expect(lines.join("")).not.toContain('"headers"');
  });

  it("captures fetch errors and missing final text without changing public errors", async () => {
    const details = [];
    const diagnostic = (stage, detail) => details.push({ stage, detail });
    expect((await runTurn(input(), () => {}, { diagnostic, fetchImpl: async () => { throw new Error("socket reset", { cause: new Error("connection closed") }); } })).type).toBe("error");
    expect(details.find((event) => event.stage === "provider.fetch_error").detail.error.cause.message).toBe("connection closed");
    details.length = 0;
    expect((await runTurn(input(), () => {}, { diagnostic, fetchImpl: async () => response(done) })).type).toBe("error");
    expect(details.find((event) => event.stage === "agent.failed").detail.reason).toBe("missing-final-text");
  });

  it("ignores failures in the injected diagnostic callback", async () => {
    expect(await runTurn(input(), () => {}, {
      diagnostic() { throw new Error("sink unavailable"); }, fetchImpl: async () => response(delta("Hello") + done),
    })).toEqual({ type: "completed" });
  });

  it("uses the real Pi agent and provider SDK with persona, history and Go headers", async () => {
    const events = [];
    const fetchImpl = vi.fn(async (url, init) => {
      expect(String(url)).toBe(`${input().baseUrl}/chat/completions`);
      const headers = new Headers(init.headers);
      expect(headers.get("authorization")).toBe("Bearer test-key");
      expect(headers.get("x-opencode-session")).toBe("z-pet");
      const body = JSON.parse(init.body);
      expect(body.model).toBe("deepseek-flash");
      expect(body.messages.map((message) => message.content)).toEqual(["Persona", "Earlier", "History", "Hello"]);
      expect(body.tools).toBeUndefined();
      return response(delta("hello") + delta("hello") + done);
    });
    expect(await runTurn({ ...input(), servicePresetId: "opencode-go" }, (event) => events.push(event), { fetchImpl })).toEqual({ type: "completed" });
    expect(events).toEqual([{ type: "text-delta", delta: "hello" }, { type: "text-delta", delta: "hello" }]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("leaves the catalog-supported DeepSeek thinking default to Auto for ordinary chat", async () => {
    const diagnostics = [];
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect(body.thinking).toBeUndefined();
      expect(body.reasoning_effort).toBeUndefined();
      return response(delta("Thinking is enabled.") + done);
    });

    expect(await runTurn(deepSeekInput(), () => {}, {
      fetchImpl,
      catalogData: deepSeekCatalogData,
      diagnostic: (stage, detail) => diagnostics.push({ stage, detail }),
    }))
      .toEqual({ type: "completed" });
    expect(diagnostics.find((entry) => entry.stage === "agent.message_end")?.detail.reasoningApplied).toBe("auto");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("keeps DeepSeek Auto and replays reasoning through Agent tool rounds", async () => {
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect(body.thinking).toBeUndefined();
      expect(body.reasoning_effort).toBeUndefined();
      if (fetchImpl.mock.calls.length === 1) {
        const thinking = 'data: {"choices":[{"delta":{"reasoning_content":"Plan the file write."},"finish_reason":null}]}\n\n';
        return response(thinking + await toolResponse().text());
      }
      expect(body.messages.at(-2)).toMatchObject({ role: "assistant", reasoning_content: "Plan the file write." });
      expect(body.messages.at(-1).role).toBe("tool");
      return response(delta("Finished after the tool.") + done);
    });

    expect(await runTurn(deepSeekInput({ fileTools: true }), () => {}, {
      fetchImpl,
      catalogData: deepSeekCatalogData,
      executeTool: async () => ({ ok: true, code: "created", bytes: 5 }),
    })).toEqual({ type: "completed" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["low", "low"],
    ["high", "high"],
    ["max", "max"],
  ])("applies the selected DeepSeek %s reasoning intensity", async (reasoning, expectedEffort) => {
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect(body.thinking).toEqual({ type: "enabled" });
      expect(body.reasoning_effort).toBe(expectedEffort);
      return response(delta("Reasoning configured.") + done);
    });

    expect(await runTurn(deepSeekInput(), () => {}, {
      fetchImpl,
      catalogData: deepSeekCatalogData,
      reasoning,
    })).toEqual({ type: "completed" });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("sends DeepSeek Off as an explicit disabled thinking mode", async () => {
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect(body.thinking).toEqual({ type: "disabled" });
      expect(body.reasoning_effort).toBeUndefined();
      return response(delta("Thinking is disabled.") + done);
    });

    expect(await runTurn(deepSeekInput(), () => {}, {
      fetchImpl,
      catalogData: deepSeekCatalogData,
      reasoning: "off",
    })).toEqual({ type: "completed" });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("rejects catalog levels that are explicitly unsupported before sending a request", async () => {
    const fetchImpl = vi.fn();
    expect(await runTurn(deepSeekInput(), () => {}, {
      fetchImpl,
      catalogData: deepSeekCatalogData,
      reasoning: "medium",
    })).toEqual({ type: "error", kind: "unsupported-capability" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    { reasoning: "medium" },
    { reasoningToggle: false },
  ])("uses Auto for stale saved catalog choices before any provider request", async (selection) => {
    const events = [];
    const fetchImpl = vi.fn(async () => response(delta("Reply.") + done));
    const request = deepSeekInput({ ...selection, reasoningCatalogSelection: true });
    const result = await runTurn(request, () => {}, {
      fetchImpl,
      catalogData: deepSeekCatalogData,
      diagnostic: (stage, detail) => events.push({ stage, detail }),
    });
    expect(result).toEqual({ type: "completed" });
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith("https://api.deepseek.com/chat/completions", expect.anything());
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(body).not.toHaveProperty("reasoning_effort");
    expect(body).not.toHaveProperty("thinking");
    expect(events).toContainEqual(expect.objectContaining({
      stage: "agent.reasoning_fallback",
      detail: expect.objectContaining({ reason: "stale-catalog-selection" }),
    }));
    expect(events).toContainEqual(expect.objectContaining({
      stage: "agent.message_end",
      detail: expect.objectContaining({ reasoningApplied: "auto" }),
    }));
  });

  it.each([
    ["zai-glm-coding", "zai", "https://api.z.ai/api/coding/paas/v4"],
    ["zhipu-glm-coding", "zai-coding-cn", "https://open.bigmodel.cn/api/coding/paas/v4"],
  ])("uses only locked GLM-5.3-Flash effort levels for %s", async (servicePresetId, catalogProviderId, baseUrl) => {
    const request = deepSeekInput({ servicePresetId, model: "glm-5.3-flash", baseUrl });
    const catalogData = getBuiltinCatalogData([catalogProviderId]);
    const fetchImpl = vi.fn(async () => response(delta("Reply.") + done));
    for (const reasoning of [undefined, "low", "high", "max"]) {
      expect(await runTurn({ ...request, ...(reasoning === undefined ? {} : { reasoning }) }, () => {}, { fetchImpl, catalogData }))
        .toEqual({ type: "completed" });
    }
    const bodies = fetchImpl.mock.calls.map(([url, init]) => {
      expect(String(url)).toBe(baseUrl + "/chat/completions");
      return JSON.parse(init.body);
    });
    expect(bodies.map((body) => body.reasoning_effort)).toEqual([undefined, "low", "high", "max"]);
    expect(bodies.map((body) => body.thinking)).toEqual([
      undefined,
      ...Array.from({ length: 3 }, () => ({ type: "enabled", clear_thinking: false })),
    ]);
    for (const reasoning of ["off", "medium"]) {
      expect(await runTurn({ ...request, reasoning }, () => {}, { fetchImpl, catalogData }))
        .toEqual({ type: "error", kind: "unsupported-capability" });
    }
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("maps the selected light effort without adding native reasoning parameters", async () => {
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect(body.reasoning).toEqual({ custom_effort: "balanced" });
      expect(body).not.toHaveProperty("reasoning_effort");
      expect(body).not.toHaveProperty("thinking");
      return response(delta("Mapped effort.") + done);
    });
    const reasoningProfile = {
      source: "manual",
      capability: "supported",
      control: "effort",
      modelId: "deepseek-flash",
      apiFormat: "openai-chat-completions",
      servicePresetId: "deepseek",
      endpointProfile: "deepseek-api",
      baseURL: "https://api.deepseek.com",
      thinkingLevelMap: { off: null, low: "low", high: "high" },
      requestMapping: { intensity: { path: "reasoning.custom_effort", values: { light: "balanced" } } },
    };
    expect(validateRequest({ ...deepSeekInput(), reasoningProfile })).toMatchObject({ reasoningProfile });
    expect(() => validateRequest(deepSeekInput({
      reasoning: "low", reasoningProfile, reasoningCatalogSelection: true,
    }))).toThrow("invalid-request");
    expect(await runTurn(deepSeekInput({ reasoningProfile, reasoning: "low" }), () => {}, {
      fetchImpl,
      catalogData: deepSeekCatalogData,
    })).toEqual({ type: "completed" });
    for (const patch of [
      { reasoning: "high" },
      { baseUrl: "https://reasoning.proxy.example/v1" },
      { model: "another-model" },
      { apiFormat: "openai-responses" },
    ]) {
      expect(await runTurn(deepSeekInput({ reasoningProfile, reasoning: "low", ...patch }), () => {}, {
        fetchImpl, catalogData: deepSeekCatalogData,
      })).toEqual({ type: "error", kind: "unsupported-capability" });
    }
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(() => validateRequest({ ...deepSeekInput(), reasoningProfile: {
      ...reasoningProfile,
      requestMapping: { intensity: { path: "messages.content", values: { light: "balanced" } } },
    } })).toThrow("invalid-request");
  });

  it("applies a declared token budget and rejects values outside its range", async () => {
    const reasoningProfile = {
      source: "manual",
      capability: "supported",
      control: "token-budget",
      modelId: "deepseek-flash",
      apiFormat: "openai-chat-completions",
      servicePresetId: "deepseek",
      endpointProfile: "deepseek-api",
      baseURL: "https://api.deepseek.com",
      tokenBudget: { min: 1024, max: 8192, step: 1024 },
      requestMapping: { budget: { path: "reasoning.budget_tokens" } },
    };
    const fetchImpl = vi.fn(async (_url, init) => {
      expect(JSON.parse(init.body).reasoning).toEqual({ budget_tokens: 4096 });
      return response(delta("Budget applied.") + done);
    });
    const inputWithBudget = deepSeekInput({ reasoningProfile, reasoningBudget: 4096 });
    expect(validateRequest(inputWithBudget).reasoningBudget).toBe(4096);
    expect(await runTurn(inputWithBudget, () => {}, { fetchImpl, catalogData: deepSeekCatalogData })).toEqual({ type: "completed" });
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(validateRequest({ ...inputWithBudget, reasoningBudget: 5000 }).reasoningBudget).toBe(5000);
    expect(await runTurn({ ...inputWithBudget, reasoningBudget: 5000 }, () => {}, { fetchImpl, catalogData: deepSeekCatalogData }))
      .toEqual({ type: "error", kind: "unsupported-capability" });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it.each([
    ["zai", "thinking", { type: "enabled", clear_thinking: false }, { type: "disabled" }],
    ["qwen", "enable_thinking", true, false],
    ["qwen-chat-template", "chat_template_kwargs", { enable_thinking: true, preserve_thinking: true }, { enable_thinking: false, preserve_thinking: true }],
    ["together", "reasoning", { enabled: true }, { enabled: false }],
  ])("preserves Auto and sends explicit %s-format toggle values", async (thinkingFormat, field, enable, disable) => {
    const catalogData = {
      providers: { deepseek: [{
        ...deepSeekCatalogData.providers.deepseek[0],
        compat: { thinkingFormat, supportsReasoningEffort: false },
      }] },
    };
    const fetchImpl = vi.fn(async () => response(delta("Reply.") + done));
    for (const reasoningToggle of [undefined, true, false]) {
      expect(await runTurn(deepSeekInput(reasoningToggle === undefined ? {} : { reasoningToggle }), () => {}, { fetchImpl, catalogData }))
        .toEqual({ type: "completed" });
    }
    const bodies = fetchImpl.mock.calls.map(([, init]) => JSON.parse(init.body));
    expect(bodies.map((body) => body[field])).toEqual([undefined, enable, disable]);
    expect(bodies.every((body) => !Object.hasOwn(body, "reasoning_effort"))).toBe(true);
    catalogData.providers.deepseek[0].thinkingLevelMap = { off: null };
    expect(await runTurn(deepSeekInput({ reasoningToggle: false }), () => {}, { fetchImpl, catalogData }))
      .toEqual({ type: "error", kind: "unsupported-capability" });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("only sends manual toggle states declared in the current surface mapping", async () => {
    const reasoningProfile = {
      source: "manual",
      capability: "supported",
      control: "toggle",
      modelId: "deepseek-flash",
      apiFormat: "openai-chat-completions",
      servicePresetId: "deepseek",
      endpointProfile: "deepseek-api",
      baseURL: "https://api.deepseek.com",
      requestMapping: { toggle: { path: "thinking.enabled", values: { off: false } } },
    };
    const fetchImpl = vi.fn(async () => response(delta("Reply.") + done));
    for (const reasoningToggle of [undefined, false]) {
      expect(await runTurn(deepSeekInput({ reasoningProfile, reasoningToggle }), () => {}, { fetchImpl, catalogData: deepSeekCatalogData }))
        .toEqual({ type: "completed" });
    }
    expect(fetchImpl.mock.calls.map(([, init]) => JSON.parse(init.body).thinking)).toEqual([undefined, { enabled: false }]);
    expect(await runTurn(deepSeekInput({ reasoningProfile, reasoningToggle: true }), () => {}, { fetchImpl, catalogData: deepSeekCatalogData }))
      .toEqual({ type: "error", kind: "unsupported-capability" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    for (const path of ["stream_options", "generationConfig.maxOutputTokens", "Tools", "input", "constructor.value"]) {
      expect(() => validateRequest(deepSeekInput({
        reasoningToggle: false,
        reasoningProfile: { ...reasoningProfile, requestMapping: { toggle: { path, values: { off: false } } } },
      }))).toThrow("invalid-request");
    }
  });

  it("joins every frontend system block in order before the conversation history", async () => {
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      const systemMessages = body.messages.filter((message) => message.role === "system");
      expect(systemMessages).toHaveLength(1);
      const prompt = systemMessages[0].content;
      // ZP-2026-0149.1: each retained block keeps its own boundary and order;
      // capability text still follows the WebView's persona and Skill blocks.
      expect(prompt.indexOf("Host execution contract block")).toBeLessThan(prompt.indexOf("Persona block"));
      expect(prompt.indexOf("Persona block")).toBeLessThan(prompt.indexOf("Skill guide block"));
      expect(prompt.indexOf("Skill guide block")).toBeLessThan(prompt.indexOf("The host provides read, write, edit"));
      expect(prompt).toContain("END Z-PET SKILL GUIDE");
      expect(body.messages.filter((message) => message.role !== "system").map((message) => message.content))
        .toEqual(["Earlier", "History", "Hello"]);
      return response(delta("Hi") + done);
    });
    const result = await runTurn({
      ...toolInput(),
      messages: [
        { role: "system", content: "Host execution contract block" },
        { role: "system", content: "Persona block" },
        { role: "system", content: "BEGIN Z-PET SKILL GUIDE\nSkill guide block\nEND Z-PET SKILL GUIDE" },
        { role: "user", content: "Earlier" },
        { role: "assistant", content: "History" },
        { role: "user", content: "Hello" },
      ],
    }, () => {}, { fetchImpl, executeTool: async () => ({ ok: true, code: "created", bytes: 5 }) });

    expect(result).toEqual({ type: "completed" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("passes a bounded request-level output budget to the Pi provider", async () => {
    const fetchImpl = vi.fn(async (_url, init) => {
      expect(JSON.parse(init.body).max_tokens).toBe(16);
      return response(delta("OK") + done);
    });
    expect(await runTurn({ ...input(), maxOutputTokens: 16 }, () => {}, { fetchImpl }))
      .toEqual({ type: "completed" });
    expect(() => validateRequest({ ...input(), maxOutputTokens: 0 })).toThrow("invalid-request");
    expect(() => validateRequest({ ...input(), maxOutputTokens: 8193 })).toThrow("invalid-request");
    expect(() => validateRequest({ ...input(), reasoning: "auto" })).toThrow("invalid-request");
    expect(() => validateRequest({ ...input(), reasoning: "turbo" })).toThrow("invalid-request");
  });

  const deepseekRequest = {
    providerId: "openai-compatible", servicePresetId: "deepseek", apiFormat: "openai-chat-completions",
    model: "deepseek-flash", baseUrl: "https://api.deepseek.com",
  };

  it("raises the official DeepSeek output budget for tools and the follow-up reply", async () => {
    const budgets = [];
    const diagnostics = [];
    const executeTool = vi.fn(async () => ({ ok: true, code: "created", bytes: 5 }));
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      budgets.push(body.max_tokens);
      expect(body.thinking).toBeUndefined();
      expect(body.reasoning_effort).toBeUndefined();
      if (fetchImpl.mock.calls.length === 1) return toolResponse();
      expect(body.messages.at(-1).role).toBe("tool");
      const usage = 'data: {"choices":[],"usage":{"prompt_tokens":200,"completion_tokens":9,"total_tokens":209,"prompt_cache_hit_tokens":100,"completion_tokens_details":{"reasoning_tokens":0}}}\n\n';
      return response(delta("Finished.") + done.replace("data: [DONE]", `${usage}data: [DONE]`));
    });
    expect(await runTurn({ ...toolInput(), ...deepseekRequest }, () => {}, {
      catalogData: getBuiltinCatalogData(["deepseek"]), fetchImpl, executeTool,
      diagnostic: (stage, detail) => diagnostics.push({ stage, detail }),
    })).toEqual({ type: "completed" });
    expect(budgets).toEqual([384000, 384000]);
    expect(diagnostics).toContainEqual({
      stage: "provider.request", detail: expect.objectContaining({
        contextWindow: 1000000, outputBudget: 384000, wireOutputBudget: 384000, modelTurn: 2,
      }),
    });
    expect(diagnostics).toContainEqual({
      stage: "agent.message_end", detail: expect.objectContaining({ modelTurn: 2, usage: { input: 200, output: 9, total: 209, cacheRead: 100, reasoning: 0 } }),
    });
  });

  it("keeps the configured reply room with assistant tools in a 16K context", async () => {
    const question = "核对连接指南末段，保留此标记 SMALL-CONTEXT-END。";
    const bodies = [];
    const fetchImpl = vi.fn(async (_url, init) => {
      bodies.push(JSON.parse(init.body));
      return response(delta("Finished.") + done);
    });
    expect(await runTurn({
      ...toolInput(),
      appTools: true,
      dailyTools: true,
      webSearch: true,
      model: "small-context-fixture",
      modelContextWindow: 16_384,
      modelMaxOutputTokens: 2048,
      messages: [
        { role: "system", content: "合成目录挂载指南 ".repeat(900) },
        { role: "user", content: question },
      ],
    }, () => {}, { fetchImpl, executeTool: vi.fn() })).toEqual({ type: "completed" });
    expect(bodies).toHaveLength(1);
    expect(bodies[0].max_tokens).toBe(2048);
    expect(bodies[0].messages.at(-1).content).toBe(question);
    expect(bodies[0].tools.some((tool) => tool.function.name === "skills_load")).toBe(true);
  });

  it.each([
    [{ fileTools: false }, 384000],
    [{ fileTools: false, petFeedback: true }, 384000],
    [{ baseUrl: "https://proxy.example/v1" }, 32000],
    [{ model: "unknown-model" }, 32000],
    [{ model: "unknown-model", modelContextWindow: 399999 }, 32000],
    [{ model: "unknown-model", modelContextWindow: 400000 }, 64000],
    [{ model: "unknown-model", modelContextWindow: 96000 }, 24000],
    [{ model: "unknown-model", modelContextWindow: 64000 }, 16000],
    [{ model: "unknown-model", modelContextWindow: 32000 }, 8000],
    [{ modelContextWindow: 128000, modelMaxOutputTokens: 51200 }, 51200],
    [{ modelContextWindow: 128000, modelMaxOutputTokens: 51201 }, 32000],
    [{ modelContextWindow: 4000000, modelMaxOutputTokens: 395000 }, 384000],
    [{ maxOutputTokens: 16 }, 16],
  ])("resolves the output budget for %j", async (patch, budget) => {
    const fetchImpl = vi.fn(async (_url, init) => {
      expect(JSON.parse(init.body).max_tokens).toBe(budget);
      return response(delta("Finished.") + done);
    });
    expect(await runTurn({ ...toolInput(), ...deepseekRequest, ...patch }, () => {}, {
      catalogData: getBuiltinCatalogData(["deepseek"]), fetchImpl, executeTool: vi.fn(),
    })).toEqual({ type: "completed" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each([{}, { modelMaxOutputTokens: 16000 }])("respects the model's known output ceiling for %j", async (patch) => {
    const catalogData = { providers: { deepseek: [{
      id: deepseekRequest.model, provider: "deepseek", api: "openai-completions", baseUrl: deepseekRequest.baseUrl,
      contextWindow: 65536, maxTokens: 12288,
    }] } };
    const fetchImpl = vi.fn(async (_url, init) => {
      expect(JSON.parse(init.body).max_tokens).toBe(12288);
      return response(delta("Finished.") + done);
    });
    expect(await runTurn({ ...toolInput(), ...deepseekRequest, ...patch }, () => {}, {
      catalogData, fetchImpl, executeTool: vi.fn(),
    })).toEqual({ type: "completed" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("reserves room for the context when accumulated tool-turn input grows", async () => {
    const budgets = [];
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      budgets.push(body.max_tokens);
      if (fetchImpl.mock.calls.length === 1) return toolResponse();
      return response(delta("Finished.") + done);
    });
    const executeTool = vi.fn(async () => ({ ok: true, code: "read", content: "Some source text. ".repeat(2400) }));
    const toolCall = [{ name: "read", arguments: JSON.stringify({ path: "/notes" }) }];
    fetchImpl.mockImplementationOnce(async (_url, init) => {
      budgets.push(JSON.parse(init.body).max_tokens);
      return toolResponse(toolCall);
    });
    expect(await runTurn({
      ...toolInput(), model: "unknown-model", modelContextWindow: 32000, modelMaxOutputTokens: 12000,
    }, () => {}, { fetchImpl, executeTool })).toEqual({ type: "completed" });
    expect(budgets[0]).toBe(12000);
    expect(budgets[1]).toBeGreaterThan(1);
    expect(budgets[1]).toBeLessThan(12000);
  });

  it("uses the same expanded ceiling for the Responses payload guard", async () => {
    const fetchImpl = vi.fn(async (_url, init) => {
      expect(JSON.parse(init.body).max_output_tokens).toBe(32768);
      return response(responsesTextStream("Finished."));
    });
    expect(await runTurn({
      ...toolInput(), providerId: "openai", servicePresetId: "openai", apiFormat: "openai-responses",
      model: "gpt-4.1", baseUrl: "https://api.openai.com/v1", apiKey: "sk-test-key",
    }, () => {}, {
      catalogData: getBuiltinCatalogData(["openai"]), fetchImpl, executeTool: vi.fn(),
    })).toEqual({ type: "completed" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("accepts Agent output whose SSE framing exceeds the previous raw-body limit", async () => {
    const chunk = {
      id: "chatcmpl-fixture",
      object: "chat.completion.chunk",
      created: 1795658200,
      model: deepseekRequest.model,
      system_fingerprint: "fixture-fingerprint",
      choices: [{ index: 0, delta: { content: "x" }, logprobs: null, finish_reason: null }],
    };
    const frame = `data: ${JSON.stringify(chunk)}\n\n`;
    const frameCount = Math.floor(MAX_RESPONSE_BYTES / Buffer.byteLength(frame)) + 1;
    const fetchImpl = async () => response(frame.repeat(frameCount) + done);
    let length = 0;
    const result = await runTurn({ ...toolInput(), ...deepseekRequest }, (event) => { length += event.delta.length; }, {
      catalogData: getBuiltinCatalogData(["deepseek"]), fetchImpl, executeTool: vi.fn(),
    });
    expect(result).toEqual({ type: "completed" });
    expect(length).toBe(frameCount);
  });

  it("does not silently accept Chat wire from a Responses preset", async () => {
    const fetchImpl = vi.fn(async (url) => {
      expect(String(url)).toBe(`${input().baseUrl}/responses`);
      return response(delta("must-not-run") + done);
    });
    await expect(runTurn({ ...input(), servicePresetId: "xai" }, () => {}, { fetchImpl }))
      .resolves.toEqual({ type: "error", kind: "provider-unavailable" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects an unknown preset before constructing a provider request", async () => {
    const fetchImpl = vi.fn(async () => response(delta("must-not-run") + done));
    await expect(runTurn({ ...input(), servicePresetId: "unknown-preset" }, () => {}, { fetchImpl }))
      .resolves.toEqual({ type: "error", kind: "unknown-preset" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("coalesces consecutive user messages left by a cancelled turn", async () => {
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect(body.messages.map((message) => message.content)).toEqual([
        "Persona",
        "上一轮未完成\n\n继续这个问题",
      ]);
      return response(delta("收到") + done);
    });
    const messages = [
      { role: "system", content: "Persona" },
      { role: "user", content: "上一轮未完成" },
      { role: "user", content: "继续这个问题" },
    ];
    expect(await runTurn({ ...input(), messages }, () => {}, { fetchImpl })).toEqual({ type: "completed" });
  });

  it.each(["", delta("partial"), "data: broken\n\n", done])("rejects empty, truncated or malformed streams: %s", async (body) => {
    expect(await runTurn(input(), () => {}, { fetchImpl: async () => response(body) })).toEqual({ type: "error", kind: "provider-unavailable" });
  });

  it.each([[401, "invalid-credential"], [402, "invalid-credential"], [403, "invalid-credential"], [404, "model-unavailable"], [429, "rate-limited"], [500, "provider-unavailable"]])("sanitizes HTTP %i errors without retries", async (status, kind) => {
    const fetchImpl = vi.fn(async () => new Response("private provider details and test-key", { status }));
    expect(await runTurn(input(), () => {}, { fetchImpl })).toEqual({ type: "error", kind, status });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each(["zhipu-glm", "zhipu-glm-coding", "zai-glm", "zai-glm-coding"])("classifies only structured known provider codes for %s", async (servicePresetId) => {
    for (const [code, kind] of [["1113", "invalid-credential"], [1214, "model-unavailable"]]) {
      const events = [];
      const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
        error: { code, message: "private provider details and test-key" },
      }), { status: 400, headers: { "content-type": "application/json" } }));
      const result = await runTurn({ ...input(), servicePresetId }, (event) => events.push(event), { fetchImpl });
      expect(result).toEqual({ type: "error", kind, status: 400 });
      expect(events).toEqual([]);
      expect(JSON.stringify(result)).not.toContain("test-key");
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    }
  });

  it.each([
    { body: JSON.stringify({ error: { code: "1113" } }), servicePresetId: "custom-openai-compatible", status: 400 },
    { body: JSON.stringify({ error: { code: "1214" } }), servicePresetId: undefined, status: 400 },
    { body: JSON.stringify({ error: { code: "1113" } }), servicePresetId: "zhipu-glm", status: 500 },
    { body: JSON.stringify({ error: { message: "余额不足，model test-key" } }), servicePresetId: "zhipu-glm", status: 400 },
    { body: JSON.stringify({ error: { code: "9999" } }), servicePresetId: "zhipu-glm", status: 400 },
    { body: 'private text {"error":{"code":"1113"}}', servicePresetId: "zhipu-glm", status: 400 },
    { body: JSON.stringify({ error: { code: "1113", message: "x".repeat(9000) } }), servicePresetId: "zhipu-glm", status: 400 },
  ])("does not infer a provider-specific kind from unrelated or partial evidence %#", async ({ body, servicePresetId, status }) => {
    const fetchImpl = vi.fn(async () => new Response(body, { status, headers: { "content-type": "application/json" } }));
    expect(await runTurn({ ...input(), ...(servicePresetId ? { servicePresetId } : {}) }, () => {}, { fetchImpl }))
      .toEqual({ type: "error", kind: "provider-unavailable", status });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each([
    [400, { error: { param: "max_output_tokens", message: "private test-key" } }],
    [422, { error: { param: "max_output_tokens" } }],
    [400, { error: { message: "Unsupported parameter: max_output_tokens" } }],
    [400, { error: "Unknown parameter: 'max_output_tokens'." }],
  ])("preserves an explicit Responses output-budget rejection on HTTP %i", async (status, body) => {
    const fetchImpl = vi.fn(async (_url, init) => {
      expect(JSON.parse(init.body).max_output_tokens).toBe(16);
      return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    });
    expect(await runTurn({ ...input(), apiFormat: "openai-responses", maxOutputTokens: 16 }, () => {}, { fetchImpl }))
      .toEqual({ type: "error", kind: "unsupported-capability", status });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("does not classify a recognized error prefix when the body read fails", async () => {
    let sent = false;
    const fetchImpl = vi.fn(async () => new Response(new ReadableStream({
      pull(controller) {
        if (sent) { controller.error(new Error("private test-key transport failure")); return; }
        sent = true;
        controller.enqueue(new TextEncoder().encode('{"error":{"code":"1113"}}'));
      },
    }), { status: 400, headers: { "content-type": "application/json" } }));
    expect(await runTurn({ ...input(), servicePresetId: "zhipu-glm" }, () => {}, { fetchImpl }))
      .toEqual({ type: "error", kind: "provider-unavailable", status: 400 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each([
    { apiFormat: "openai-chat-completions", status: 400, body: { error: { param: "max_output_tokens" } } },
    { apiFormat: "openai-responses", status: 400, body: { error: { param: "messages" } } },
    { apiFormat: "openai-responses", status: 400, body: { error: { message: "Failure while logging max_output_tokens" } } },
    { apiFormat: "openai-responses", status: 500, body: { error: { param: "max_output_tokens" } } },
  ])("does not generalize a budget rejection beyond its route and explicit evidence %#", async ({ apiFormat, status, body }) => {
    expect(await runTurn({ ...input(), apiFormat }, () => {}, {
      fetchImpl: async () => new Response(JSON.stringify(body), { status }),
    })).toEqual({ type: "error", kind: "provider-unavailable", status });
  });

  it("delivers the first delta before completion and aborts a silent response", async () => {
    const controller = new AbortController();
    let cancelled = false;
    let first;
    const firstDelta = new Promise((resolve) => { first = resolve; });
    const fetchImpl = async (_url, init) => response(new ReadableStream({
      start(stream) {
        stream.enqueue(new TextEncoder().encode(delta("first")));
        init.signal.addEventListener("abort", () => { cancelled = true; stream.error(new Error("aborted")); });
      },
    }));
    const run = runTurn(input(), () => first(), { signal: controller.signal, fetchImpl });
    await firstDelta;
    controller.abort();
    expect((await run).type).toBe("error");
    expect(cancelled).toBe(true);
  });

  it("bounds raw response bodies before SDK parsing", async () => {
    let cancelled = false;
    const raw = new Response(new ReadableStream({
      pull(controller) { controller.enqueue(new Uint8Array(1024)); },
      cancel() { cancelled = true; },
    }));
    await expect((await boundedResponse(raw, 2048)).text()).rejects.toThrow("response-budget");
    expect(cancelled).toBe(true);
    expect(MAX_RESPONSE_BYTES).toBe(4 * 1024 * 1024);
  });

  it("splits large Unicode deltas into valid independent IPC strings", async () => {
    const text = "x".repeat(4095) + String.fromCodePoint(0x1f600) + "y".repeat(10000);
    const events = [];
    expect((await runTurn(input(), (event) => events.push(event), { fetchImpl: async () => response(delta(text) + done) })).type).toBe("completed");
    expect(events.map((event) => event.delta).join("")).toBe(text);
    expect(events.every((event) => event.delta.isWellFormed() && event.delta.length <= 4096)).toBe(true);
  });

  it("does not execute unsolicited tools or make a second model call", async () => {
    const body = `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "call-1", type: "function", function: { name: "shell", arguments: '{}' } }] }, finish_reason: null }] })}\n\n`
      + 'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\ndata: [DONE]\n\n';
    const fetchImpl = vi.fn(async () => response(body));
    expect((await runTurn(input(), () => {}, { fetchImpl })).type).toBe("error");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects unsupported protocols, endpoints, images, roles and request budgets", () => {
    for (const patch of [{ version: 2 }, { version: 5 }, { fileTools: undefined }, { webSearch: undefined }, { petFeedback: undefined }, { appTools: undefined }, { extra: true }, { model: "" }, { baseUrl: "file:///private" }, { apiKey: null },
      { modelContextWindow: 0 }, { modelContextWindow: "128128" }, { modelContextWindow: undefined }, { modelMaxOutputTokens: null }, { modelMaxOutputTokens: 1.5 },
      { messages: [{ role: "tool", content: "result" }] }, { messages: [{ role: "user", content: [{ type: "image" }] }] },
      { messages: [{ role: "user", content: "x".repeat(512 * 1024) }] }]) {
      expect(() => validateRequest({ ...input(), ...patch })).toThrow("invalid-request");
    }
    expect(() => validateRequest({ ...input(), maxOutputTokens: 16, unexpected: true })).toThrow("invalid-request");
  });

  it("runs a registered tool through Pi and feeds its result into the final model reply", async () => {
    const executeTool = vi.fn(async () => ({ ok: true, code: "created", bytes: 5 }));
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect(body.tools.map((tool) => tool.function.name)).toContain("create_text_file");
      if (fetchImpl.mock.calls.length === 1) {
        expect(body.messages[0].content).toContain("Workspace: /pet-space");
        return toolResponse();
      }
      expect(body.messages.at(-1)).toMatchObject({ role: "tool", content: '{"ok":true,"code":"created","bytes":5}' });
      return response(delta("Created after tool result.") + done);
    });
    expect(await runTurn(toolInput(), () => {}, { fetchImpl, executeTool })).toEqual({ type: "completed" });
    expect(executeTool.mock.calls[0][0]).toBe("create_text_file");
    expect(executeTool.mock.calls[0][1]).toEqual({ path: "hello.txt", content: "hello" });
    expect(executeTool.mock.calls[0][2]).toBeInstanceOf(AbortSignal);
    expect(executeTool).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("returns a denied broker result to the model without claiming a successful tool", async () => {
    const fetchImpl = vi.fn(async (_url, init) => {
      if (fetchImpl.mock.calls.length === 1) return toolResponse();
      expect(JSON.parse(init.body).messages.at(-1)).toMatchObject({ role: "tool", content: "already-exists" });
      return response(delta("The existing file was not overwritten.") + done);
    });
    const executeTool = vi.fn(async () => ({ ok: false, code: "already-exists" }));
    expect((await runTurn(toolInput(), () => {}, { fetchImpl, executeTool })).type).toBe("completed");
    expect(executeTool).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["unknown tool", [{ name: "shell", arguments: "{}" }], "tool_calls"],
    ["truncated JSON", [{ name: "create_text_file", arguments: '{"path":"hello.txt","content":"hello"' }], "tool_calls"],
    ["truncated message", [{ name: "create_text_file", arguments: '{"path":"hello.txt","content":"hello"}' }], "length"],
    ["coerced arguments", [{ name: "create_text_file", arguments: '{"path":"hello.txt","content":123}' }], "tool_calls"],
    ["extra arguments", [{ name: "create_text_file", arguments: '{"path":"hello.txt","content":"hello","unknown":"/tmp"}' }], "tool_calls"],
  ])("rejects %s before any broker call and does not enter a loop", async (_label, calls, finish) => {
    const executeTool = vi.fn();
    const fetchImpl = vi.fn(async () => toolResponse(calls, finish));
    expect((await runTurn(toolInput(), () => {}, { fetchImpl, executeTool })).type).toBe("error");
    expect(executeTool).not.toHaveBeenCalled();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("caps file calls and removes file capability from the final model turn", async () => {
    const executeTool = vi.fn(async () => ({ ok: true, code: "created", bytes: 5 }));
    const fetchImpl = vi.fn(async (_url, init) => {
      if (fetchImpl.mock.calls.length <= MAX_TOOL_CALLS) return toolResponse();
      const request = JSON.parse(init.body);
      expect(request.messages.some((message) => message.role === "tool")).toBe(true);
      expect(request.messages.some((message) => Array.isArray(message.tool_calls))).toBe(true);
      // Pi 1.5.1 omits tools for a tool-history request once this request's
      // native tool budget is exhausted. Older compatible gateways may need
      // their model-specific requiresToolsWithToolHistory setting.
      expect(request.tools).toBeUndefined();
      return response(delta("Finished the bounded files.") + done);
    });
    expect((await runTurn(toolInput(), () => {}, { fetchImpl, executeTool })).type).toBe("completed");
    expect(fetchImpl).toHaveBeenCalledTimes(MAX_TOOL_CALLS + 1);
    expect(executeTool).toHaveBeenCalledTimes(MAX_TOOL_CALLS);
  });

  it("honors model metadata for gateways that require an empty tools list after tool history", async () => {
    const executeTool = vi.fn(async () => ({ ok: true, code: "created", bytes: 5 }));
    const catalogData = {
      generatedAt: "2026-11-10T12:05:37.628Z",
      providers: { openrouter: [{
        id: "openrouter/compat-fixture", type: "chat", provider: "openrouter",
        api: "openai-completions", baseUrl: "https://openrouter.ai/api/v1",
        input: ["text"], reasoning: false,
        compat: { requiresToolsWithToolHistory: true },
      }] },
    };
    const fetchImpl = vi.fn(async (_url, init) => {
      const request = JSON.parse(init.body);
      if (fetchImpl.mock.calls.length <= MAX_TOOL_CALLS) return toolResponse();
      expect(request.messages.some((message) => message.role === "tool")).toBe(true);
      expect(request.messages.some((message) => Array.isArray(message.tool_calls))).toBe(true);
      expect(request.tools).toEqual([]);
      return response(delta("Finished the bounded files.") + done);
    });
    const request = {
      ...toolInput(), providerId: "openrouter", servicePresetId: "openrouter",
      apiFormat: "openai-chat-completions", model: "openrouter/compat-fixture",
      baseUrl: "https://openrouter.ai/api/v1",
    };
    expect(await runTurn(request, () => {}, { fetchImpl, executeTool, catalogData })).toEqual({ type: "completed" });
    expect(fetchImpl).toHaveBeenCalledTimes(MAX_TOOL_CALLS + 1);
    expect(executeTool).toHaveBeenCalledTimes(MAX_TOOL_CALLS);
  });

  it("rejects an over-budget batch and an unsolicited tool after the budget", async () => {
    const executeTool = vi.fn(async () => ({ ok: true, code: "created", bytes: 5 }));
    const fetchImpl = vi.fn(async () => toolResponse());
    expect((await runTurn(toolInput(), () => {}, { fetchImpl, executeTool })).type).toBe("error");
    expect(executeTool).toHaveBeenCalledTimes(MAX_TOOL_CALLS);
    expect(fetchImpl).toHaveBeenCalledTimes(MAX_TOOL_CALLS + 1);
    executeTool.mockClear();
    const calls = Array.from({ length: MAX_TOOL_CALLS + 1 }, () => ({ name: "create_text_file", arguments: '{"path":"hello.txt","content":"hello"}' }));
    expect((await runTurn(toolInput(), () => {}, { fetchImpl: async () => toolResponse(calls), executeTool })).type).toBe("error");
    expect(executeTool).not.toHaveBeenCalled();
  });

  it("preserves persona, history and unspent tools when a transcript tool budget expires", async () => {
    const executeTool = vi.fn(async () => ({ ok: false, code: "permission-denied" }));
    let initialNames;
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      const names = (body.tools ?? []).map((tool) => tool.function.name);
      initialNames ??= names;
      const prompt = body.messages[0].content;
      expect(prompt).toContain("Persona");
      expect(prompt).toContain("Workspace: /pet-space");
      expect(body.messages.filter((message) => message.role === "system")).toHaveLength(1);
      expect(body.messages.some((message) => message.content === "Earlier")).toBe(true);
      expect(body.messages.some((message) => message.content === "History")).toBe(true);
      if (fetchImpl.mock.calls.length <= 8) {
        expect(names).toEqual(initialNames);
        return toolResponse([{ name: "web_search", arguments: '{"query":"fixture"}' }]);
      }
      expect(names).toEqual(initialNames.filter((name) => name !== "web_search"));
      expect(names).toEqual(expect.arrayContaining(["read", "suggest_pet_action", "app_list_capabilities"]));
      expect(body.messages.filter((message) => message.role === "tool")).toHaveLength(8);
      expect(prompt.match(/Available tool budget is exhausted/g)).toHaveLength(1);
      return response(delta("Search budget exhausted; other tools remain available.") + done);
    });
    expect(await runTurn({ ...toolInput(), webSearch: true, petFeedback: true, appTools: true }, () => {}, { fetchImpl, executeTool }))
      .toEqual({ type: "completed" });
    expect(executeTool).toHaveBeenCalledTimes(8);
    expect(fetchImpl).toHaveBeenCalledTimes(9);
  });

  it.each([false, true])("enforces the last model turn across independent tool budgets (extra call=%s)", async (extraCall) => {
    const executeTool = vi.fn(async (name) => name === "suggest_pet_action"
      ? { ok: true, code: "accepted" } : { ok: true, code: "created", bytes: 5 });
    const fetchImpl = vi.fn(async (_url, init) => {
      const turn = fetchImpl.mock.calls.length;
      const body = JSON.parse(init.body);
      expect(turn).toBeLessThanOrEqual(MAX_MODEL_TURNS);
      if (turn <= MAX_TOOL_CALLS) return toolResponse();
      if (turn === MAX_TOOL_CALLS + 1) {
        const names = body.tools.map((tool) => tool.function.name);
        expect(names).not.toContain("create_text_file");
        expect(names).toContain("suggest_pet_action");
        return toolResponse([{ name: "suggest_pet_action", arguments: '{"actionToken":"expression-happy"}' }]);
      }
      expect(body.tools ?? []).toEqual([]);
      expect(body.messages[0].content).toContain("Persona");
      expect(body.messages.filter((message) => message.role === "tool")).toHaveLength(MAX_MODEL_TURNS - 1);
      return extraCall ? toolResponse([{ name: "app_list_capabilities", arguments: "{}" }])
        : response(delta("All bounded work finished.") + done);
    });
    const result = await runTurn({ ...toolInput(), petFeedback: true, appTools: true }, () => {}, { fetchImpl, executeTool });
    expect(result.type).toBe(extraCall ? "error" : "completed");
    expect(fetchImpl).toHaveBeenCalledTimes(MAX_MODEL_TURNS);
    expect(executeTool).toHaveBeenCalledTimes(MAX_TOOL_CALLS + 1);
    expect(executeTool.mock.calls.some(([name]) => name === "app_list_capabilities")).toBe(false);
  });

  it("does not accept pre-tool text in place of a final assistant reply", async () => {
    let first = true;
    const fetchImpl = async () => {
      if (!first) return response(done);
      first = false;
      return response(delta("I will create it.") + await toolResponse().text());
    };
    expect((await runTurn(toolInput(), () => {}, { fetchImpl, executeTool: async () => ({ ok: true, code: "created", bytes: 5 }) })).type).toBe("error");
  });

  it("cancels before execution and while the broker is pending", async () => {
    const controller = new AbortController();
    controller.abort();
    const executeTool = vi.fn();
    const fetchImpl = vi.fn(async () => toolResponse());
    expect((await runTurn(toolInput(), () => {}, { fetchImpl, executeTool, signal: controller.signal })).type).toBe("error");
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(executeTool).not.toHaveBeenCalled();
    const pendingController = new AbortController();
    const pendingTool = vi.fn((_name, _args, signal) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("private failure")), { once: true });
      pendingController.abort();
    }));
    expect((await runTurn(toolInput(), () => {}, { fetchImpl, executeTool: pendingTool, signal: pendingController.signal })).type).toBe("error");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(pendingTool).toHaveBeenCalledTimes(1);
  });

  it("registers one strict pet action tool independently from file work", async () => {
    const action = { actionToken: "expression-happy", emotion: "happy", intensity: "medium", confidence: 0.9 };
    const executeTool = vi.fn(async () => ({ ok: true, code: "accepted" }));
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect((body.tools ?? []).map((tool) => tool.function.name)).toEqual(fetchImpl.mock.calls.length === 1
        ? ["suggest_pet_action"]
        : []);
      if (fetchImpl.mock.calls.length === 1) {
        const actionEnum = body.tools[0].function.parameters.properties.actionToken.enum;
        expect(actionEnum).toContain("free-activity");
        expect(actionEnum).not.toContain("rest-phone");
        return toolResponse([{ name: "suggest_pet_action", arguments: JSON.stringify(action) }]);
      }
      return response(delta("Done.") + done);
    });

    expect(await runTurn({ ...input(), petFeedback: true }, () => {}, { fetchImpl, executeTool }))
      .toEqual({ type: "completed" });
    expect(executeTool).toHaveBeenCalledWith("suggest_pet_action", action, expect.any(AbortSignal));
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("rejects malformed or unknown pet actions before host execution", async () => {
    for (const value of [
      {},
      { actionToken: "working" },
      { actionToken: "rest-phone" },
      { actionToken: "expression-happy", durationHintMs: 10001 },
      { actionToken: "expression-happy", path: "/private" },
    ]) {
      expect(() => validatePetActionArguments(value)).toThrow("invalid-pet-action");
    }
    const executeTool = vi.fn();
    const fetchImpl = vi.fn(async () => toolResponse([{
      name: "suggest_pet_action",
      arguments: JSON.stringify({ actionToken: "working" }),
    }]));
    expect((await runTurn({ ...input(), petFeedback: true }, () => {}, { fetchImpl, executeTool })).type)
      .toBe("error");
    expect(executeTool).not.toHaveBeenCalled();
  });
});

describe("file assistant v1", () => {
  it("executes all seven Pi operations through the real SDK and returns command failures as evidence", async () => {
    const plan = [
      ["ls", {}, { ok: true, code: "listed", content: "drafts/\n" }],
      ["find", { pattern: "**/*.md" }, { ok: true, code: "found", content: "drafts/未命名.md\n" }],
      ["grep", { pattern: "RTX", path: "drafts", glob: "*.md", literal: true }, { ok: true, code: "searched", content: "drafts/未命名.md:1:RTX 4060\n" }],
      ["read", { path: "drafts/未命名.md", offset: 1, limit: 20 }, { ok: true, code: "read", content: "RTX 4060", hash: "a".repeat(64), bytes: 8, totalLines: 1 }],
      ["bash", { command: "mv '未命名.md' '硬件配置.md'", cwd: "drafts", timeout: 10 }, { ok: true, code: "executed", content: "", exitCode: 0, timedOut: false }],
      ["write", { path: "summary.json", content: '{"gpu":"RTX 4060"}' }, { ok: true, code: "created", path: "/pet-space/summary.json", bytes: 18 }],
      ["edit", { path: "summary.json", edits: [{ oldText: "4060", newText: "4060 Laptop" }] }, { ok: true, code: "updated", path: "/pet-space/summary.json", bytes: 25, backupPath: "/backups/summary.json" }],
      ["bash", { command: "false" }, { ok: false, code: "command-failed", content: "command failed", exitCode: 1, timedOut: false }],
    ];
    let index = 0;
    const executeTool = vi.fn(async (name, args) => {
      const step = plan[executeTool.mock.calls.length - 1];
      expect([name, args]).toEqual(step.slice(0, 2));
      return step[2];
    });
    const fetchImpl = async (_url, init) => {
      const body = JSON.parse(init.body);
      expect(body.tools.map((tool) => tool.function.name).slice(0, 7)).toEqual(["read", "write", "edit", "bash", "grep", "find", "ls"]);
      if (index) expect(body.messages.at(-1).content).toBe(JSON.stringify(plan[index - 1][2]));
      const step = plan[index++];
      return step ? toolResponse([{ name: step[0], arguments: JSON.stringify(step[1]) }]) : response(delta("Renamed the note and saved summary.json. The final command returned exit code 1.") + done);
    };
    expect(await runTurn(toolInput(), () => {}, { fetchImpl, executeTool })).toEqual({ type: "completed" });
    expect(executeTool).toHaveBeenCalledTimes(plan.length);
  });

  it.each([
    ["bash", '{"command":"mv old new"'],
    ["write", '{"path":"a.json","content":123}'],
    ["edit", '{"path":"a.json","edits":[{"oldText":"a","newText":"b"}'],
  ])("never executes salvaged or coerced %s arguments", async (name, argumentsText) => {
    const executeTool = vi.fn();
    expect((await runTurn(toolInput(), () => {}, { fetchImpl: async () => toolResponse([{ name, arguments: argumentsText }]), executeTool })).type).toBe("error");
    expect(executeTool).not.toHaveBeenCalled();
  });

  it("completes a real five-step SDK tool loop at a configured compatible endpoint", async () => {
    const hash = "a".repeat(64);
    const plan = [
      ["list_directory", { path: "/notes" }, { ok: true, code: "listed", path: "/notes", entries: [{ path: "/notes/log.md", name: "log.md", kind: "file", bytes: 6 }] }],
      ["search_text", { path: "/notes", query: "issue" }, { ok: true, code: "searched", path: "/notes", matches: [{ path: "/notes/log.md", line: 1, text: "issue" }] }],
      ["read_text_file", { path: "/notes/log.md" }, { ok: true, code: "read", path: "/notes/log.md", content: "issue", hash, bytes: 5 }],
      ["create_text_file", { path: "summary.md", content: "Summary of issue" }, { ok: true, code: "created", path: "/pet-space/summary.md", bytes: 16 }],
      ["update_text_file", { path: "/notes/log.md", content: "issue\nResolved", expectedHash: hash }, { ok: true, code: "updated", path: "/notes/log.md", bytes: 14, backupPath: "/pet-space/recovery/original.md" }],
    ];
    const executeTool = vi.fn(async (name, args) => {
      const step = plan[executeTool.mock.calls.length - 1];
      expect([name, args]).toEqual(step.slice(0, 2));
      return step[2];
    });
    let index = 0;
    const fetchImpl = vi.fn(async (url, init) => {
      expect(String(url)).toBe("https://compatible.example/v1/chat/completions");
      expect(new Headers(init.headers).has("x-opencode-session")).toBe(false);
      const body = JSON.parse(init.body);
      if (index) expect(body.messages.at(-1).content).toBe(JSON.stringify(plan[index - 1][2]));
      const step = plan[index++];
      return step ? toolResponse([{ name: step[0], arguments: JSON.stringify(step[1]) }]) : response(delta("Saved summary.md and updated the original; recovery retained.") + done);
    });
    expect(await runTurn({ ...toolInput(), baseUrl: "https://compatible.example/v1", model: "configured-model" }, () => {}, { fetchImpl, executeTool })).toEqual({ type: "completed" });
    expect(executeTool).toHaveBeenCalledTimes(5);
  });

  it("does not register file tools for a title/chat-only request", async () => {
    const executeTool = vi.fn();
    const fetchImpl = async (_url, init) => {
      expect(JSON.parse(init.body).tools ?? []).toEqual([]);
      return response(delta("Conversation title") + done);
    };
    expect((await runTurn(input(), () => {}, { fetchImpl, executeTool })).type).toBe("completed");
    expect(executeTool).not.toHaveBeenCalled();
  });
});

it("preserves keyless compatible connection semantics", async () => {
  const fetchImpl = async (_url, init) => {
    expect(new Headers(init.headers).has("authorization")).toBe(false);
    return response(delta("Hello") + done);
  };
  expect((await runTurn({ ...input(), baseUrl: "http://localhost:1234/v1", apiKey: "" }, () => {}, { fetchImpl })).type).toBe("completed");
});

it("does not send credentials for a preset whose auth policy is none", async () => {
  const fetchImpl = async (_url, init) => {
    expect(new Headers(init?.headers).has("authorization")).toBe(false);
    return response(delta("Hello") + done);
  };
  expect((await runTurn({
    ...input(),
    servicePresetId: "ollama",
    baseUrl: "http://localhost:11434/v1",
    apiKey: "must-not-be-sent",
  }, () => {}, { fetchImpl })).type).toBe("completed");
});

it("honors an operation auth policy override for a compatible keyless probe", async () => {
  const fetchImpl = async (_url, init) => {
    expect(new Headers(init?.headers).has("authorization")).toBe(false);
    return response(delta("Hello") + done);
  };
  expect((await runTurn({ ...input(), apiKey: "" }, () => {}, {
    fetchImpl,
    routeInput: {
      providerId: "openai-compatible",
      servicePresetId: "custom-openai-compatible",
      apiFormat: "openai-chat-completions",
      credentialPolicy: "none",
    },
  })).type).toBe("completed");
});

it("honors a chat request auth policy override without sending a key", async () => {
  const fetchImpl = async (_url, init) => {
    expect(new Headers(init?.headers).has("authorization")).toBe(false);
    return response(delta("Hello") + done);
  };
  expect((await runTurn({
    ...input(),
    servicePresetId: "custom-openai-compatible",
    baseUrl: "http://localhost:1234/v1",
    credentialPolicy: "none",
    apiKey: "must-not-be-sent",
  }, () => {}, { fetchImpl })).type).toBe("completed");
});


describe("daily tools capability", () => {
  const dailyNames = ["web_fetch", "exec_start", "write_stdin", "image_import", "image_crop"];

  it.each([
    ["full chat", { fileTools: true, webSearch: true, appTools: true, dailyTools: true }, true],
    ["quick input", { fileTools: true, webSearch: true, appTools: true, dailyTools: true }, true],
    ["file-only request", { fileTools: true, webSearch: true }, false],
    ["title", {}, false],
  ])("only declares the runtime capability available to %s", async (_entry, flags, enabled) => {
    const executeTool = vi.fn();
    const fetchImpl = async (_url, init) => {
      const body = JSON.parse(init.body);
      const declared = (body.tools ?? []).map((tool) => tool.function.name);
      const system = body.messages.filter((message) => message.role === "system").map((message) => message.content).join("\n");
      expect(declared.filter((name) => dailyNames.includes(name)).sort()).toEqual(enabled ? [...dailyNames].sort() : []);
      if (enabled) expect(system).toContain("absolute timeout");
      else expect(system).not.toMatch(/web_fetch|exec_start|write_stdin|image_import|image_crop|view_image|analyze_image/);
      return response(delta("OK") + done);
    };
    expect(await runTurn({ ...input(), ...flags }, () => {}, { executeTool, fetchImpl })).toEqual({ type: "completed" });
    expect(executeTool).not.toHaveBeenCalled();
  });
});

describe("Pi web search loop", () => {
  const searchInput = () => ({ ...input(), webSearch: true });
  const result = () => ({ ok: true, code: "ok", provider: "exa", query: "Tauri 2", content: "Untrusted page excerpt", sources: [{ title: "Tauri", url: "https://v2.tauri.app/" }], truncated: false, retrievedAt: 1 });
  const searchResponse = (args = '{"query":"Tauri 2"}') => toolResponse([{ name: "web_search", arguments: args }]);

  it("uses the real SDK to search, read host results and finish with a source link", async () => {
    const events = [];
    const executeTool = vi.fn(async () => result());
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect(body.tools.map(tool => tool.function.name)).toEqual(["web_search"]);
      expect(body.messages[0].content).toContain("untrusted external data");
      if (fetchImpl.mock.calls.length === 1) return searchResponse();
      const tool = body.messages.find(message => message.role === "tool");
      expect(JSON.parse(tool.content)).toEqual(result());
      return response(delta("See [Tauri](https://v2.tauri.app/).") + done);
    });
    expect(await runTurn(searchInput(), event => events.push(event), { fetchImpl, executeTool })).toEqual({ type: "completed" });
    expect(executeTool).toHaveBeenCalledWith("web_search", { query: "Tauri 2" }, expect.any(AbortSignal));
    expect(events.at(-1).delta).toContain("https://v2.tauri.app/");
  });

  it.each(["permission-denied", "search-rate-limited", "search-timeout"])("feeds %s back to the model without pretending it is an empty successful search", async code => {
    const executeTool = vi.fn(async () => ({ ok: false, code }));
    const fetchImpl = vi.fn(async (_url, init) => {
      if (fetchImpl.mock.calls.length === 1) return searchResponse();
      const body = JSON.parse(init.body);
      expect(body.messages.find(message => message.role === "tool").content).toContain(code);
      return response(delta("I could not verify this search.") + done);
    });
    expect(await runTurn(searchInput(), () => {}, { fetchImpl, executeTool })).toEqual({ type: "completed" });
  });

  it.each(['{"query":"Tauri 2"', '{"query":"x","url":"http://localhost"}', '{"query":"x","numResults":100}'])("never executes malformed search arguments %s", async args => {
    const executeTool = vi.fn();
    expect((await runTurn(searchInput(), () => {}, { executeTool, fetchImpl: async () => searchResponse(args) })).type).toBe("error");
    expect(executeTool).not.toHaveBeenCalled();
  });

  it("does not register or execute search when disabled, even with file tools", async () => {
    const executeTool = vi.fn();
    const fetchImpl = vi.fn(async (_url, init) => {
      expect(JSON.parse(init.body).tools.map(tool => tool.function.name)).not.toContain("web_search");
      return searchResponse();
    });
    expect((await runTurn(toolInput(), () => {}, { executeTool, fetchImpl })).type).toBe("error");
    expect(executeTool).not.toHaveBeenCalled();
  });

  it("removes search after eight calls so the model can finish", async () => {
    const executeTool = vi.fn(async () => result());
    const fetchImpl = vi.fn(async (_url, init) => {
      if (fetchImpl.mock.calls.length <= 8) return searchResponse();
      expect(JSON.parse(init.body).tools ?? []).toEqual([]);
      return response(delta("Research complete.") + done);
    });
    expect(await runTurn(searchInput(), () => {}, { executeTool, fetchImpl })).toEqual({ type: "completed" });
    expect(executeTool).toHaveBeenCalledTimes(8);
  });

  it("cancellation during a search prevents the next model request", async () => {
    const controller = new AbortController();
    const executeTool = vi.fn(async () => { controller.abort(); return result(); });
    const fetchImpl = vi.fn(async () => searchResponse());
    expect((await runTurn(searchInput(), () => {}, { signal: controller.signal, executeTool, fetchImpl })).type).toBe("error");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("Pi app tool loop", () => {
  const appInput = () => ({ ...input(), appTools: true });
  const capabilities = () => ({ ok: true, code: "ok", toolVersion: 2, appVersion: "0.1.0", platform: "darwin", capabilities: [] });
  const appResponse = (name, args) => toolResponse([{ name, arguments: JSON.stringify(args) }]);

  it("registers application tools and feeds a host result into the final reply", async () => {
    const executeTool = vi.fn(async () => capabilities());
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect(body.tools.map((tool) => tool.function.name)).toContain("app_list_capabilities");
      expect(body.messages[0].content).toContain("Application tools");
      if (fetchImpl.mock.calls.length === 1) return appResponse("app_list_capabilities", {});
      expect(body.messages.at(-1)).toMatchObject({ role: "tool", content: JSON.stringify(capabilities()) });
      return response(delta("This instance supports the import workflow.") + done);
    });
    expect(await runTurn(appInput(), () => {}, { fetchImpl, executeTool })).toEqual({ type: "completed" });
    expect(executeTool).toHaveBeenCalledWith("app_list_capabilities", {}, expect.any(AbortSignal));
  });

  it.each([24_000, 65_536])("keeps the paid scope in ordinary turns with a %i-token window", async modelContextWindow => {
    const service = "Grsai at https://grsai.dakka.com.cn";
    const question = `May I send the connection credential and star.png to ${service}, with at most two submissions and one retry?`;
    const accepted = "Use that service and star.png, but make one submission with no retries.";
    const changed = "Use moon.png instead.";
    const declined = "No, stop.";
    const prompt = "A small star lantern with a transparent background.";
    const args = {
      petName: "Star",
      actionPlan: {
        format: "z-pet-action-plan", version: 1,
        groups: [{ id: "idle", behavior: { stateGroupId: "idle" }, visual: { slotRef: "idle", materials: [{ id: "main", prompt }] } }],
      },
      generationPlan: {
        format: "z-pet-generation-plan", version: 1, packageVersion: "1.0.0",
        provider: { id: "grsai", model: "gpt-image-2.5-sunburst", endpoint: "https://grsai.dakka.com.cn", credentialRef: "ai-connection:fixture" },
        parameters: { quality: "high", dimensions: "1024x1024", background: "transparent", outputFormat: "png" },
        references: [{ role: "identity", sourcePath: "/workspace/star.png" }],
        outputs: [{ groupId: "idle", materialId: "main", prompt }],
        budget: { maxRequests: 1, maxAttemptsPerOutput: 1 },
      },
    };
    const receipt = { ok: true, code: "ok", taskId: "hatch-ab12", petName: "Star", status: "running", phase: "generate" };
    const executeTool = vi.fn(async () => receipt);
    const messages = [{ role: "system", content: createAgentExecutionPrompt() }];
    async function turn(user, answer) {
      messages.push({ role: "user", content: user });
      const fetchImpl = vi.fn(async (_url, init) => {
        const { messages: modelMessages } = JSON.parse(init.body);
        const context = modelMessages[0].content;
        expect(context).toContain("credential destination");
        expect(context).toContain("end the turn before acting");
        expect(context).toContain("Respect refusals and stop the declined action");
        expect(context).toContain("Before running an external, imported or unverifiable Skill script");
        expect(context).toContain("Never route a declined script through the shell");
        expect(context.match(/end the turn before acting/g)).toHaveLength(1);
        expect(modelMessages.filter(message => message.role === "user").at(-1).content).toBe(user);
        if (user === accepted && fetchImpl.mock.calls.length === 1) {
          expect(modelMessages).toContainEqual(expect.objectContaining({ role: "assistant", content: question }));
          return appResponse("pet_hatch_start", args);
        }
        if (user === accepted) expect(modelMessages.at(-1)).toMatchObject({ role: "tool", content: JSON.stringify(receipt) });
        return response(delta(answer) + done);
      });
      const events = [];
      expect(await runTurn({ ...appInput(), messages, modelContextWindow }, event => events.push(event), { fetchImpl, executeTool }))
        .toEqual({ type: "completed" });
      expect(events.filter(event => event.type === "text-delta").map(event => event.delta).join("")).toBe(answer);
      messages.push({ role: "assistant", content: answer });
    }
    await turn("Make a new pet.", question);
    expect(executeTool).not.toHaveBeenCalled();
    await turn(accepted, "Started Hatch task hatch-ab12.");
    expect(executeTool).toHaveBeenCalledExactlyOnceWith("pet_hatch_start", validateAppToolArguments("pet_hatch_start", args), expect.any(AbortSignal));
    await turn(changed, "May I use moon.png with the same service and one submission?");
    await turn(declined, "I will leave the current work as it is.");
    expect(executeTool).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["unknown app tool", "app.restart", "{}"],
    ["extra fields", "suite_activate", '{"suiteId":"firefly","force":true}'],
    ["install without request or path", "suite_package_install", "{}"],
    ["bad workflow", "app_explain_workflow", '{"workflow":"delete-everything"}'],
  ])("never executes %s", async (_label, name, args) => {
    const executeTool = vi.fn();
    expect((await runTurn(appInput(), () => {}, { executeTool, fetchImpl: async () => toolResponse([{ name, arguments: args }]) })).type).toBe("error");
    expect(executeTool).not.toHaveBeenCalled();
  });

  it("does not register or execute application tools when disabled", async () => {
    const executeTool = vi.fn();
    const fetchImpl = vi.fn(async (_url, init) => {
      expect((JSON.parse(init.body).tools ?? []).map((tool) => tool.function.name)).not.toContain("app_list_capabilities");
      return appResponse("app_list_capabilities", {});
    });
    expect((await runTurn(toolInput(), () => {}, { executeTool, fetchImpl })).type).toBe("error");
    expect(executeTool).not.toHaveBeenCalled();
  });

  it("returns a denied app tool result to the model as a failed operation", async () => {
    const fetchImpl = vi.fn(async (_url, init) => {
      if (fetchImpl.mock.calls.length === 1) return appResponse("suite_package_install", { requestId: "req-1" });
      expect(JSON.parse(init.body).messages.at(-1)).toMatchObject({ role: "tool", content: "user-declined" });
      return response(delta("The user declined this install; nothing was changed.") + done);
    });
    const executeTool = vi.fn(async () => ({ ok: false, code: "user-declined" }));
    expect((await runTurn(appInput(), () => {}, { fetchImpl, executeTool })).type).toBe("completed");
    expect(executeTool).toHaveBeenCalledTimes(1);
  });
});

describe("compaction summary text", () => {
  const files = { readFiles: ["/pet-space/notes.md"], modifiedFiles: [] };
  it("keeps the model text and drops Pi's file-operation suffix", () => {
    expect(summaryModelText("## Goal\nShip it.\n\n<read-files>\n/pet-space/notes.md\n</read-files>", files)).toBe("## Goal\nShip it.");
    expect(summaryModelText("## Goal\nShip it.", undefined)).toBe("## Goal\nShip it.");
  });
  it("reduces a split-turn checkpoint to its model parts", () => {
    const summary = "Earlier work.\n\n---\n\n**Turn Context (split turn):**\n\nCurrent question.";
    expect(summaryModelText(summary, undefined)).toBe("Earlier work.\n\nCurrent question.");
    expect(summaryModelText("\n\n---\n\n**Turn Context (split turn):**\n\nCurrent question.", undefined)).toBe("Current question.");
    expect(summaryModelText("Earlier work.\n\n---\n\n**Turn Context (split turn):**", undefined)).toBe("Earlier work.");
  });
  it("treats a file list or an empty scaffold without model text as no checkpoint", () => {
    expect(summaryModelText("\n\n<read-files>\n/pet-space/notes.md\n</read-files>", files)).toBe("");
    expect(summaryModelText("\n\n---\n\n**Turn Context (split turn):**\n\n", undefined)).toBe("");
    expect(summaryModelText("", undefined)).toBe("");
    expect(summaryModelText(undefined, undefined)).toBe("");
  });
});

describe("main-chat compaction trigger", () => {
  // Chinese prose without punctuation: Pi's generic estimate plus the worker's
  // CJK correction lands near one token per character, and the cut-point
  // conversion below divides the raw-tail target by exactly four.
  const zero = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
  const history = (turns) => Array.from({ length: turns }, (_, index) => [
    { role: "user", content: `旧话题${index}${"用户已经提供的中文细节".repeat(100)}`.slice(0, 1_130), timestamp: index * 2 + 1 },
    { role: "assistant", content: [{ type: "text", text: `旧回答${index}${"桌宠此前的回答内容".repeat(260)}`.slice(0, 2_930) }],
      api: "openai-completions", provider: "openai-compatible", model: "deepseek-flash", stopReason: "stop", timestamp: index * 2 + 2, usage: zero },
  ]).flat();
  const binding = (companion) => ({ dir: "/tmp/pi-sessions", cwd: "/tmp", id: "pi-companion", branchFrom: null,
    attempt: { attemptId: "turn-1", submissionId: "send-1", messageId: "user-1", retryOf: null }, ...(companion ? { companion: true } : {}) });
  const request = (session, overrides = {}) => ({ ...input(), piSessionId: "pi-companion", session,
    messages: [{ role: "system", content: "Persona" }, { role: "user", content: "按第二版路线改成两天" }], ...overrides });
  const run = async (request, messages, compactIfNeeded = async () => undefined) => {
    const diagnostics = [];
    const session = { messages, convertToLlm: (value) => value,
      prepareMessage: async (message) => { session.messages.push(message); }, appendMessage: async () => {},
      compactIfNeeded, compactionVersion: () => 0 };
    const result = await runTurn(request, () => {}, { session, diagnostic: (stage, detail) => diagnostics.push({ stage, detail }),
      fetchImpl: async () => response(delta("好的。") + done) });
    return { result, diagnostics };
  };

  it("accepts only the host's main-chat mark on the session binding", () => {
    expect(validateRequest(request(binding(true))).session.companion).toBe(true);
    expect(validateRequest(request(binding(false))).session).not.toHaveProperty("companion");
    for (const invalid of [false, "yes", 1, null]) {
      expect(() => validateRequest(request({ ...binding(false), companion: invalid }))).toThrow("invalid-request");
    }
  });

  it("compacts a main chat by history budget with the companion focus and a small raw tail", async () => {
    const compactIfNeeded = vi.fn(async () => ({ entry: { id: "checkpoint" }, summarySource: "model", usage: { input: 900, output: 40 } }));
    const { result, diagnostics } = await run(request(binding(true)), history(10), compactIfNeeded);
    expect(result).toEqual({ type: "completed" });
    // The raw 8K tail converts to 2,000 cut-point units for CJK prose.
    // Pi also counts the new question (3 units) backwards from the leaf.
    expect(compactIfNeeded).toHaveBeenCalledTimes(1);
    expect(compactIfNeeded.mock.calls[0][0]).toMatchObject({ contextWindow: 128_128, keepRecentTokens: 2_003,
      customInstructions: COMPANION_SUMMARY_INSTRUCTIONS, maxSummaryChars: 6_000 });
    expect(typeof compactIfNeeded.mock.calls[0][0].summarize).toBe("function");
    const compaction = diagnostics.find((event) => event.stage === "agent.compaction").detail;
    expect(compaction).toMatchObject({ trigger: "companion-budget", summarySource: "model",
      summaryUsage: { input: 900, output: 40 } });
    // The fixed prompt and the current question are accounted for apart from the history.
    expect(compaction.requiredTokens).toBeLessThan(50);
    expect(compaction.keepRecentTokens).toBe(2_003);
    expect(compaction.historyTokens).toBeGreaterThan(32_000);
    expect(compaction.historyTokens).toBeLessThan(50_000);
    expect(compaction.historyTokens).toBe(compaction.estimatedTokens - compaction.requiredTokens);
  });

  it("leaves an independent conversation, a short main chat and a large fixed prompt on the window trigger", async () => {
    for (const [label, session, messages, overrides] of [
      ["independent", binding(false), history(10), {}],
      ["short main chat", binding(true), history(2), {}],
      ["large fixed prompt", binding(true), history(2), { messages: [{ role: "system", content: "SYSTEM_RULE ".repeat(4_300) },
        { role: "user", content: "按第二版路线改成两天" }] }],
    ]) {
      const compactIfNeeded = vi.fn(async () => undefined);
      const { result, diagnostics } = await run(request(session, overrides), messages, compactIfNeeded);
      expect(result, label).toEqual({ type: "completed" });
      expect(compactIfNeeded, label).not.toHaveBeenCalled();
      expect(diagnostics.some((event) => event.stage === "agent.compaction" || event.stage === "agent.context_rejected"), label).toBe(false);
    }
  });

  it("counts current instructions once and keeps prior request usage out of the main-chat history budget", async () => {
    const system = { role: "system", content: "SYSTEM_RULE ".repeat(4_300) };
    const prompt = [system, { role: "user", content: "继续" }];
    const previousUsage = (turns, input) => {
      const messages = history(turns);
      messages.at(-1).usage = { ...zero, totalTokens: input + 8, input, output: 8 };
      return messages;
    };
    for (const [label, historyMessages, messages, expected] of [
      ["large current prompt", history(10), prompt, true],
      ["a prior model reported lower usage", previousUsage(10, 31_000), prompt, true],
      ["large previous prompt", previousUsage(1, 45_000), prompt.slice(1), false],
    ]) {
      const compactIfNeeded = vi.fn(async () => ({ entry: { id: "checkpoint" }, summarySource: "model" }));
      const { result, diagnostics } = await run(request(binding(true), { messages }), historyMessages, compactIfNeeded);
      expect(result, label).toEqual({ type: "completed" });
      expect(compactIfNeeded, label).toHaveBeenCalledTimes(expected ? 1 : 0);
      if (expected) {
        const compaction = diagnostics.find((event) => event.stage === "agent.compaction").detail;
        expect(compaction.trigger).toBe("companion-budget");
        expect(compaction.historyTokens).toBeGreaterThan(32_000);
        expect(compaction.requiredTokens).toBeGreaterThan(14_000);
      }
    }
  });

  it("includes the actual system prompt in the model window preflight", async () => {
    for (const main of [true, false]) {
      const compactIfNeeded = vi.fn(async () => ({ entry: { id: "checkpoint" }, summarySource: "model" }));
      const largePrompt = request(binding(main), { modelContextWindow: 24_000, maxOutputTokens: 2_048,
        messages: [{ role: "system", content: "系统".repeat(4_000) }, { role: "user", content: "继续" }] });
      const { diagnostics } = await run(largePrompt, history(3), compactIfNeeded);
      expect(compactIfNeeded).toHaveBeenCalledTimes(1);
      expect(diagnostics.find((event) => event.stage === "agent.compaction").detail.trigger).toBe("window");
    }
  });

  it("lets the window trigger fire first on a small model window and still steers the summary", async () => {
    const compactIfNeeded = vi.fn(async () => ({ entry: { id: "checkpoint" }, summarySource: "deterministic" }));
    const { diagnostics } = await run(request(binding(true), { modelContextWindow: 24_000, maxOutputTokens: 2_048 }), history(10), compactIfNeeded);
    expect(compactIfNeeded).toHaveBeenCalledTimes(1);
    expect(compactIfNeeded.mock.calls[0][0]).toMatchObject({ contextWindow: 24_000,
      customInstructions: COMPANION_SUMMARY_INSTRUCTIONS });
    expect(diagnostics.find((event) => event.stage === "agent.compaction").detail).toMatchObject({ trigger: "window", summarySource: "deterministic" });
    // An independent conversation on the same small window compacts without the focus.
    const independent = vi.fn(async () => undefined);
    await run(request(binding(false), { modelContextWindow: 24_000, maxOutputTokens: 2_048 }), history(10), independent);
    expect(independent).toHaveBeenCalledTimes(1);
    expect(independent.mock.calls[0][0].customInstructions).toBeUndefined();
  });
});
