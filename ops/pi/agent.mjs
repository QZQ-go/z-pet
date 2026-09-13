import { Agent } from "@earendil-works/pi-agent-core";
import { streamSimple } from "@earendil-works/pi-ai/api/openai-completions";

export const PROTOCOL_VERSION = 1;
export const MAX_REQUEST_BYTES = 512 * 1024;
export const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const GO_BASE_URL = "https://opencode.ai/zen/go/v1";

export function validateRequest(value) {
  if (value?.version !== PROTOCOL_VERSION || value.baseUrl !== GO_BASE_URL
    || !["deepseek-flash", "kimi-k3"].includes(value.model)
    || typeof value.apiKey !== "string" || !value.apiKey.trim()
    || !Array.isArray(value.messages) || value.messages.length === 0 || value.messages.length > 128
    || value.messages.some((message) => !["system", "user", "assistant"].includes(message?.role)
      || typeof message.content !== "string" || !message.content.trim())
    || value.messages.at(-1).role !== "user"
    || Buffer.byteLength(JSON.stringify(value)) > MAX_REQUEST_BYTES) {
    throw new Error("invalid-request");
  }
  return value;
}

function errorKind(status) {
  if (status === 401 || status === 403) return "invalid-credential";
  if (status === 404) return "model-unavailable";
  if (status === 429) return "rate-limited";
  if (status === 408 || status === 504) return "request-timeout";
  return "provider-unavailable";
}

// Enforce a raw-body budget before the provider SDK accumulates SSE or error bodies.
export async function boundedResponse(response, limit = MAX_RESPONSE_BYTES) {
  if (!response.body) return response;
  const reader = response.body.getReader();
  let bytes = 0;
  const body = new ReadableStream({
    async pull(controller) {
      try {
        const chunk = await reader.read();
        if (chunk.done) { controller.close(); return; }
        bytes += chunk.value.byteLength;
        if (bytes > limit) {
          await reader.cancel();
          controller.error(new Error("response-budget"));
          return;
        }
        controller.enqueue(chunk.value);
      } catch {
        controller.error(new Error("response-read"));
      }
    },
    cancel: () => reader.cancel(),
  });
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}

export async function runTurn(input, emit, { signal, fetchImpl = globalThis.fetch } = {}) {
  const request = validateRequest(input);
  let status;
  let hasText = false;
  let failed = false;
  let bytes = 0;
  const model = {
    id: request.model, name: request.model, provider: "opencode-go", api: "openai-completions",
    baseUrl: request.baseUrl, reasoning: false, input: ["text"],
    // Local request limits, not advertised model capacities or subscription prices.
    contextWindow: 32768, maxTokens: 8192,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    compat: { supportsStore: false, supportsDeveloperRole: false, supportsReasoningEffort: false, maxTokensField: "max_tokens" },
  };
  const messages = request.messages.filter((message) => message.role !== "system").map((message) => {
    if (message.role === "user") return { ...message, timestamp: Date.now() };
    return {
      role: "assistant", content: [{ type: "text", text: message.content }],
      api: model.api, provider: model.provider, model: model.id, stopReason: "stop", timestamp: Date.now(),
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { ...model.cost, total: 0 } },
    };
  });
  const agent = new Agent({
    initialState: {
      systemPrompt: request.messages.filter((message) => message.role === "system").map((message) => message.content).join("\n\n"),
      model, messages: messages.slice(0, -1), tools: [],
    },
    streamFn: (selected, context, options) => streamSimple(selected, context, {
      ...options, apiKey: request.apiKey, env: {}, maxTokens: 8192, maxRetries: 0, timeoutMs: 120000,
      headers: { "x-opencode-session": "z-pet", "user-agent": "z-pet/0.1.0" },
      fetch: async (url, init) => {
        const response = await fetchImpl(url, { ...init, redirect: "error" });
        status = response.status;
        return boundedResponse(response);
      },
    }),
    // The experiment must not grow a tool loop on an unsolicited tool call.
    beforeToolCall: () => ({ block: true, reason: "Tools are disabled." }),
    shouldStopAfterTurn: () => true,
  });
  agent.subscribe(async (event) => {
    if (event.type === "message_update") {
      const update = event.assistantMessageEvent;
      if (update.type === "text_delta" || update.type === "thinking_delta" || update.type === "toolcall_delta") {
        bytes += Buffer.byteLength(update.delta);
        if (bytes > MAX_RESPONSE_BYTES || update.type === "toolcall_delta") { failed = true; agent.abort(); return; }
      }
      if (update.type === "text_delta" && update.delta && !signal?.aborted) {
        hasText ||= update.delta.trim().length > 0;
        // Bound individual JSONL frames even if a provider sends one very large delta.
        for (let offset = 0; offset < update.delta.length;) {
          let end = Math.min(offset + 4096, update.delta.length);
          const last = update.delta.charCodeAt(end - 1);
          if (end < update.delta.length && last >= 0xd800 && last <= 0xdbff) end--;
          await emit({ type: "text-delta", delta: update.delta.slice(offset, end) });
          offset = end;
        }
      }
    }
    if (event.type === "message_end" && event.message.role === "assistant") {
      failed ||= !["stop", "length"].includes(event.message.stopReason)
        || event.message.content.some((part) => part.type === "toolCall");
    }
  });
  const abort = () => agent.abort();
  signal?.addEventListener("abort", abort, { once: true });
  try {
    if (signal?.aborted) return { type: "error", kind: "provider-unavailable" };
    await agent.prompt(messages.at(-1));
    if (failed || !hasText || signal?.aborted || agent.state.errorMessage) {
      return { type: "error", kind: errorKind(status), ...(status >= 400 ? { status } : {}) };
    }
    return { type: "completed" };
  } catch {
    return { type: "error", kind: errorKind(status), ...(status >= 400 ? { status } : {}) };
  } finally {
    signal?.removeEventListener("abort", abort);
    agent.abort();
    await agent.waitForIdle();
  }
}
