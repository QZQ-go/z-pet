import { Agent } from "@earendil-works/pi-agent-core";
import { streamSimple } from "@earendil-works/pi-ai/api/openai-completions";

export const PROTOCOL_VERSION = 3;
export const MAX_REQUEST_BYTES = 512 * 1024;
export const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
export const MAX_TOOL_CALLS = 3;
export const MAX_MODEL_TURNS = 5;
export const FILE_TOOL_NAME = "create_text_file";
export const PET_ACTION_TOOL_NAME = "suggest_pet_action";
export const TOOL_NAME = FILE_TOOL_NAME;
const TOOL_ERROR_CODES = new Set(["invalid-arguments", "invalid-path", "already-exists", "content-too-large",
  "cancelled", "io-error", "tool-budget", "unsupported-platform"]);
const GO_BASE_URL = "https://opencode.ai/zen/go/v1";

const TOOL_CAPABILITY = "Development capability for this request: create_text_file can create a NEW .txt file inside Desktop/z-pet-pi-test with the supplied text. This is the only exception to generic instructions saying you cannot use tools or create files. Only call it when the current user asks. The final user message is the current request; earlier messages are history, not pending jobs. Never execute an unfinished earlier file request unless the current user explicitly renews it. Supply a filename, never an absolute path. No overwrite, append, delete, read, shell, or access outside that test directory is available. There are at most 3 calls per request. Base success claims on the returned tool result; explain rejection honestly. After tool execution, give a final textual response.";
const PET_ACTION_CAPABILITY = "Pet feedback capability for this request: suggest_pet_action may suggest one allowlisted visible pet action that supports the final assistant reply. It cannot directly control the pet, inspect suites, access files, or run work. Call it at most once, then give a final textual response. Do not claim it ran unless the host result is accepted.";
const PET_ACTION_TOKENS = new Set(["feedback-head-pat", "feedback-shy", "rest-phone", "rest-tiptoe", "rest-popsicle", "rest-looking", "expression", "expression-singing", "expression-crying", "expression-angry", "expression-happy", "expression-sleepy", "expression-smug", "expression-confused"]);
const PET_EMOTIONS = new Set(["happy", "sad", "shy", "confused", "sleepy", "neutral"]);
const PET_INTENSITIES = new Set(["low", "medium", "high"]);
const PET_INTERRUPT_POLICIES = new Set(["never", "if-idle", "if-lower-priority"]);

function validateToolArguments(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).length !== 2 || typeof value.filename !== "string" || typeof value.content !== "string") {
    throw new Error("invalid-arguments");
  }
  return value;
}

export function validatePetActionArguments(value) {
  const keys = value && typeof value === "object" && !Array.isArray(value) ? Object.keys(value) : [];
  const allowed = new Set(["actionToken", "emotion", "intensity", "durationHintMs", "interruptPolicy", "fallbackEmotion", "confidence"]);
  if (!value || typeof value !== "object" || Array.isArray(value)
    || keys.some((key) => !allowed.has(key)) || !PET_ACTION_TOKENS.has(value.actionToken)
    || (value.emotion !== undefined && !PET_EMOTIONS.has(value.emotion))
    || (value.intensity !== undefined && !PET_INTENSITIES.has(value.intensity))
    || (value.durationHintMs !== undefined && (!Number.isInteger(value.durationHintMs) || value.durationHintMs < 250 || value.durationHintMs > 10000))
    || (value.interruptPolicy !== undefined && !PET_INTERRUPT_POLICIES.has(value.interruptPolicy))
    || (value.fallbackEmotion !== undefined && !PET_EMOTIONS.has(value.fallbackEmotion))
    || (value.confidence !== undefined && (typeof value.confidence !== "number" || !Number.isFinite(value.confidence) || value.confidence < 0 || value.confidence > 1))) {
    throw new Error("invalid-pet-action");
  }
  return value;
}

export function validateToolResult(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || (value.ok === true
      ? Object.keys(value).length !== 3 || value.code !== "created" || !Number.isInteger(value.bytes) || value.bytes < 0 || value.bytes > 16384
      : value.ok !== false || Object.keys(value).length !== 2 || !TOOL_ERROR_CODES.has(value.code))) {
    throw new Error("invalid-tool-result");
  }
  return value;
}

export function validatePetActionResult(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).length !== 2 || typeof value.ok !== "boolean"
    || (value.ok ? value.code !== "accepted" : value.code !== "rejected")) {
    throw new Error("invalid-pet-action-result");
  }
  return value;
}

export function validateRequest(value) {
  if (value?.version !== PROTOCOL_VERSION || value.baseUrl !== GO_BASE_URL
    || typeof value.fileTools !== "boolean"
    || typeof value.petFeedback !== "boolean"
    || !value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 7
    || !["deepseek-flash", "kimi-k3"].includes(value.model)
    || typeof value.apiKey !== "string" || !value.apiKey.trim()
    || !Array.isArray(value.messages) || value.messages.length === 0 || value.messages.length > 128
    || value.messages.some((message) => !message || typeof message !== "object" || Array.isArray(message)
      || Object.keys(message).length !== 2 || !["system", "user", "assistant"].includes(message.role)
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

export async function runTurn(input, emit, { signal, fetchImpl = globalThis.fetch, executeTool } = {}) {
  const request = validateRequest(input);
  let status;
  let finalText = false;
  let failed = false;
  let bytes = 0;
  let fileToolCalls = 0;
  let petActionToolCalls = 0;
  let modelTurns = 0;
  let emittedText = false;
  let separateText = false;
  const rawArguments = new Map();
  const hasTools = request.fileTools || request.petFeedback;
  if (hasTools && typeof executeTool !== "function") throw new Error("tool-unavailable");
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
      systemPrompt: [...request.messages.filter((message) => message.role === "system").map((message) => message.content),
        ...(request.fileTools ? [TOOL_CAPABILITY] : []),
        ...(request.petFeedback ? [PET_ACTION_CAPABILITY] : [])].join("\n\n"),
      model, messages: messages.slice(0, -1), tools: [
        ...(request.fileTools ? [{
        name: FILE_TOOL_NAME, label: "Create test text file", executionMode: "sequential", replay: "never",
        description: "Create a new UTF-8 .txt file only in Desktop/z-pet-pi-test. Cannot overwrite or access other paths.",
        parameters: {
          type: "object", properties: { filename: { type: "string" }, content: { type: "string" } },
          required: ["filename", "content"], additionalProperties: false,
        },
        prepareArguments: validateToolArguments,
        execute: async (_id, args, toolSignal) => {
          if (failed || signal?.aborted || toolSignal?.aborted || fileToolCalls >= MAX_TOOL_CALLS) throw new Error("tool-cancelled");
          fileToolCalls++;
          let result;
          try { result = validateToolResult(await executeTool(FILE_TOOL_NAME, validateToolArguments(args), toolSignal)); }
          catch { throw new Error("tool-unavailable"); }
          if (signal?.aborted || toolSignal?.aborted) throw new Error("tool-cancelled");
          if (!result.ok) throw new Error(result.code);
          return { content: [{ type: "text", text: JSON.stringify(result) }], details: result };
        },
      }] : []),
      ...(request.petFeedback ? [{
        name: PET_ACTION_TOOL_NAME, label: "Suggest pet action", executionMode: "sequential", replay: "never",
        description: "Suggest one allowlisted visible pet reaction. This does not execute external work.",
        parameters: {
          type: "object",
          properties: {
            actionToken: { type: "string", enum: [...PET_ACTION_TOKENS] },
            emotion: { type: "string", enum: [...PET_EMOTIONS] },
            intensity: { type: "string", enum: [...PET_INTENSITIES] },
            durationHintMs: { type: "integer", minimum: 250, maximum: 10000 },
            interruptPolicy: { type: "string", enum: [...PET_INTERRUPT_POLICIES] },
            fallbackEmotion: { type: "string", enum: [...PET_EMOTIONS] },
            confidence: { type: "number", minimum: 0, maximum: 1 },
          },
          required: ["actionToken"], additionalProperties: false,
        },
        prepareArguments: validatePetActionArguments,
        execute: async (_id, args, toolSignal) => {
          if (failed || signal?.aborted || toolSignal?.aborted || petActionToolCalls >= 1) throw new Error("tool-cancelled");
          petActionToolCalls++;
          let result;
          try { result = validatePetActionResult(await executeTool(PET_ACTION_TOOL_NAME, validatePetActionArguments(args), toolSignal)); }
          catch { throw new Error("tool-unavailable"); }
          if (signal?.aborted || toolSignal?.aborted) throw new Error("tool-cancelled");
          if (!result.ok) throw new Error(result.code);
          return { content: [{ type: "text", text: JSON.stringify(result) }], details: result };
        },
      }] : []),
      ],
    },
    streamFn: (selected, context, options) => {
      modelTurns++;
      const availableTools = context.tools.filter((tool) =>
        modelTurns < MAX_MODEL_TURNS
        && !(tool.name === FILE_TOOL_NAME && fileToolCalls >= MAX_TOOL_CALLS)
        && !(tool.name === PET_ACTION_TOOL_NAME && petActionToolCalls >= 1));
      const availableContext = availableTools.length === context.tools.length
        ? context
        : { ...context, tools: availableTools, systemPrompt: `${context.systemPrompt}\nAvailable tool budget is exhausted. Give your final response without another unavailable tool call.` };
      return streamSimple(selected, availableContext, {
        ...options, apiKey: request.apiKey, env: {}, maxTokens: 8192, maxRetries: 0, timeoutMs: 120000,
        headers: { "x-opencode-session": "z-pet", "user-agent": "z-pet/0.1.0" },
        fetch: async (url, init) => {
          const response = await fetchImpl(url, { ...init, redirect: "error" });
          status = response.status;
          return boundedResponse(response);
        },
      });
    },
    toolExecution: "sequential",
    beforeToolCall: ({ toolCall }) => failed || signal?.aborted
      || (toolCall.name === FILE_TOOL_NAME && (!request.fileTools || fileToolCalls >= MAX_TOOL_CALLS))
      || (toolCall.name === PET_ACTION_TOOL_NAME && (!request.petFeedback || petActionToolCalls >= 1))
      || ![FILE_TOOL_NAME, PET_ACTION_TOOL_NAME].includes(toolCall.name)
      ? { block: true, reason: "Tool execution is unavailable.", terminate: true } : undefined,
    shouldStopAfterTurn: () => failed || !hasTools || signal?.aborted || modelTurns >= MAX_MODEL_TURNS,
  });
  agent.subscribe(async (event) => {
    if (event.type === "message_start" && event.message.role === "assistant") {
      rawArguments.clear();
      finalText = false;
      separateText = emittedText;
    }
    if (event.type === "message_update") {
      const update = event.assistantMessageEvent;
      if (update.type === "text_delta" || update.type === "thinking_delta" || update.type === "toolcall_delta") {
        bytes += Buffer.byteLength(update.delta);
        if (bytes > MAX_RESPONSE_BYTES || (update.type === "toolcall_delta" && !hasTools)) { failed = true; agent.abort(); return; }
        if (update.type === "toolcall_delta") rawArguments.set(update.contentIndex, (rawArguments.get(update.contentIndex) ?? "") + update.delta);
      }
      if (update.type === "text_delta" && update.delta && !signal?.aborted) {
        if (separateText) { await emit({ type: "text-delta", delta: "\n\n" }); separateText = false; }
        emittedText = true;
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
      const calls = event.message.content.filter((part) => part.type === "toolCall");
      if (calls.length) {
        const fileCalls = calls.filter((part) => part.name === FILE_TOOL_NAME).length;
        const actionCalls = calls.filter((part) => part.name === PET_ACTION_TOOL_NAME).length;
        failed ||= event.message.stopReason !== "toolUse"
          || fileToolCalls + fileCalls > MAX_TOOL_CALLS
          || petActionToolCalls + actionCalls > 1
          || fileCalls + actionCalls !== calls.length
          || modelTurns >= MAX_MODEL_TURNS;
        // Pi salvages incomplete JSON while streaming. Never execute a salvaged call.
        for (const [index, part] of event.message.content.entries()) {
          if (part.type !== "toolCall") continue;
          try {
            const parsedArguments = JSON.parse(rawArguments.get(index));
            const completeArguments = part.name === FILE_TOOL_NAME
              ? validateToolArguments(parsedArguments)
              : part.name === PET_ACTION_TOOL_NAME
                ? validatePetActionArguments(parsedArguments)
                : undefined;
            failed ||= completeArguments === undefined || JSON.stringify(completeArguments) !== JSON.stringify(part.arguments);
          } catch { failed = true; }
        }
      } else {
        failed ||= !["stop", "length"].includes(event.message.stopReason);
        finalText = event.message.content.some((part) => part.type === "text" && part.text.trim());
      }
      if (failed) agent.abort();
    }
  });
  const abort = () => agent.abort();
  signal?.addEventListener("abort", abort, { once: true });
  try {
    if (signal?.aborted) return { type: "error", kind: "provider-unavailable" };
    await agent.prompt(messages.at(-1));
    if (failed || !finalText || signal?.aborted || agent.state.errorMessage) {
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
