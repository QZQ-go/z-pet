import probeBudget from "../../src/ai/ai-connection-probe-budget.json" with { type: "json" };
import { PROTOCOL_VERSION, runTurn } from "./agent.mjs";
import { readBundledCatalogData, resolveCatalogModelMetadata } from "./model-catalog-runtime.mjs";
import { resolveModelRoute } from "./model-resolver.mjs";
import {
  OPERATION_PROTOCOL_VERSION,
  operationWorkerIsMain,
  runOperationWorker,
} from "./operation-worker.mjs";
import { PI_SDK_VERSION } from "./sdk-version.mjs";

export const PROBE_OPERATION = "probe";
export const PROBE_PROTOCOL_VERSION = OPERATION_PROTOCOL_VERSION;
export const PROBE_MAX_OUTPUT_TOKENS = probeBudget.defaultMaxOutputTokens;
export const PROBE_PROMPT = "Reply with a short confirmation.";
export const PROBE_READY_FRAME = {
  version: PROBE_PROTOCOL_VERSION,
  event: { type: "ready", sdk: PI_SDK_VERSION },
};

const API_FORMATS = new Set(["openai-responses", "openai-chat-completions", "anthropic-messages", "gemini-generate-content"]);
const AUTH_POLICIES = new Set(["required", "optional", "none"]);
const REQUEST_KEYS = new Set([
  "version", "requestId", "operation", "providerId", "servicePresetId", "apiFormat", "baseURL", "model", "apiKey", "credentialPolicy",
]);

export function validateProbeRequest(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).some((key) => !REQUEST_KEYS.has(key))
    || value.version !== PROBE_PROTOCOL_VERSION
    || value.operation !== PROBE_OPERATION
    || typeof value.requestId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(value.requestId)
    || typeof value.providerId !== "string" || !value.providerId.trim() || value.providerId.length > 128
    || (value.servicePresetId !== undefined && (typeof value.servicePresetId !== "string" || value.servicePresetId.length > 128))
    || (value.apiFormat !== undefined && (typeof value.apiFormat !== "string" || !API_FORMATS.has(value.apiFormat)))
    || typeof value.baseURL !== "string" || value.baseURL.length > 2048 || !safeBaseURL(value.baseURL)
    || typeof value.model !== "string" || !value.model.trim() || value.model.length > 256
    || typeof value.apiKey !== "string" || value.apiKey.length > 4096
    || (value.credentialPolicy !== undefined && (typeof value.credentialPolicy !== "string" || !AUTH_POLICIES.has(value.credentialPolicy)))) {
    throw new Error("invalid-probe-request");
  }
  return {
    version: PROBE_PROTOCOL_VERSION,
    operation: PROBE_OPERATION,
    requestId: value.requestId,
    providerId: value.providerId.trim(),
    ...(value.servicePresetId !== undefined ? { servicePresetId: value.servicePresetId.trim() } : {}),
    ...(value.apiFormat !== undefined ? { apiFormat: value.apiFormat } : {}),
    baseURL: value.baseURL.trim(),
    model: value.model.trim(),
    apiKey: value.apiKey,
    ...(value.credentialPolicy !== undefined ? { credentialPolicy: value.credentialPolicy } : {}),
  };
}

export async function runProbe(request, { run = runTurn, fetchImpl, signal, catalogData, diagnostic } = {}) {
  request = validateProbeRequest(request);
  const route = resolveModelRoute({ ...request, modelId: request.model });
  if (route.reason) throw new Error(route.reason);
  if (!["openai-completions", "openai-responses", "anthropic-messages", "google-generative-ai"].includes(route.api)) throw new Error("unsupported-capability");
  if (route.authPolicy === "required" && !request.apiKey.trim()) throw new Error("missing-credential");
  const catalog = catalogData ?? await readBundledCatalogData();
  const reasoningChat = route.api === "openai-completions" && resolveCatalogModelMetadata({
    servicePresetId: route.servicePresetId,
    baseUrl: route.baseURL,
    model: route.wireModelId,
    api: route.api,
  }, catalog)?.reasoning === true;
  const maxOutputTokens = reasoningChat
    ? probeBudget.reasoningChatMaxOutputTokens
    : PROBE_MAX_OUTPUT_TOKENS;
  const apiKey = route.authPolicy === "none" ? "" : request.apiKey;
  const activeSignal = signal ?? new AbortController().signal;
  const events = [];
  const result = await run({
    version: PROTOCOL_VERSION,
    model: request.model,
    baseUrl: request.baseURL,
    apiKey,
    ...(request.servicePresetId ? { servicePresetId: request.servicePresetId } : {}),
    maxOutputTokens,
    assistantContext: "",
    fileTools: false,
    webSearch: false,
    petFeedback: false,
    appTools: false,
    messages: [{ role: "user", content: PROBE_PROMPT }],
  }, (event) => {
    events.push(event);
  }, {
    signal: activeSignal,
    fetchImpl,
    catalogData: catalog,
    diagnostic,
    requireAssistantOutputText: true,
    // Keep the operation's resolved route and credential policy intact when
    // it enters the shared turn executor. Without this, a keyless custom
    // preset is re-resolved from its binding and incorrectly becomes required.
    routeInput: {
      providerId: request.providerId,
      ...(request.servicePresetId ? { servicePresetId: request.servicePresetId } : {}),
      modelId: request.model,
      ...(request.apiFormat ? { apiFormat: request.apiFormat } : {}),
      ...(request.credentialPolicy ? { credentialPolicy: request.credentialPolicy } : {}),
      baseURL: request.baseURL,
    },
  });
  if (activeSignal.aborted) throw activeSignal.reason instanceof Error ? activeSignal.reason : new Error("operation-cancelled");
  const text = events.filter((event) => event.type === "text-delta").map((event) => event.delta).join("");
  if (result?.type !== "completed") {
    const error = new Error(result?.kind || "probe-failed");
    if (Number.isInteger(result?.status) && result.status >= 100 && result.status <= 599) {
      error.statusCode = result.status;
    }
    throw error;
  }
  if (!text.trim()) throw new Error("probe-empty-text");
  return { status: "completed", hasAssistantText: true };
}

export async function runProbeWorker({ run = runTurn, fetchImpl, catalogData, ...options } = {}) {
  return runOperationWorker({
    ...options,
    deadlineMs: options.deadlineMs ?? 35_000,
    operation: PROBE_OPERATION,
    validate: validateProbeRequest,
    execute: (request, context) => runProbe(request, { run, fetchImpl, catalogData, ...context }),
  });
}

function safeBaseURL(value) {
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:")
      && !url.username && !url.password && !url.search && !url.hash;
  } catch {
    return false;
  }
}

if (operationWorkerIsMain("probe-worker.mjs")) {
  try {
    await runProbeWorker();
  } catch {
    process.stderr.write("probe worker failed\n");
    process.exitCode = 1;
  }
}
