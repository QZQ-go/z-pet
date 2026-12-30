import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { openAIResponsesApi } from "@earendil-works/pi-ai/api/openai-responses.lazy";
import { anthropicMessagesApi } from "@earendil-works/pi-ai/api/anthropic-messages.lazy";
import { googleGenerativeAIApi } from "@earendil-works/pi-ai/api/google-generative-ai.lazy";
import { clampMaxTokensToContext } from "@earendil-works/pi-ai/api/simple-options";
import { diagnosticBody, diagnosticEndpoint, diagnosticResponseHeaders, diagnosticResponsePreview } from "./diagnostics.mjs";
import { readBundledCatalogData, resolveCatalogModelMetadata } from "./model-catalog-runtime.mjs";
import { createConnectionApiKeyAuth, createConnectionCredentialStore } from "./connection-auth.mjs";
import { piBaseUrlForRoute, providerIdForPreset, resolveModelRoute } from "./model-resolver.mjs";
import {
  applyManualReasoningMapping, CATALOG_CHAT_TOGGLE_FORMATS, resolveManualReasoningMapping,
} from "./reasoning-request.mjs";

import { isPositiveSafeInteger, resolveTurnContextBudget } from "./context-budget.mjs";

export const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const MAX_PROVIDER_RESPONSE_BYTES = 256 * 1024 * 1024;
const PROVIDER_BYTES_PER_OUTPUT_TOKEN = 512;
const GOOGLE_THINKING_LEVEL_COMPAT_MODELS = new Set(["gemini-pro-latest", "gemini-robotics-er-2-preview"]);

function supportsRequestedReasoning(model, requested) {
  return model.reasoning && typeof model.thinkingLevelMap?.[requested] === "string"
    && model.thinkingLevelMap[requested].length > 0;
}

const ZHIPU_ERROR_PRESETS = new Set(["zhipu-glm", "zhipu-glm-coding", "zai-glm", "zai-glm-coding"]);

function errorKind(status, body, route) {
  if (status === 401 || status === 402 || status === 403) return "invalid-credential";
  if (status === 404) return "model-unavailable";
  if (status === 429) return "rate-limited";
  if (status === 408 || status === 504) return "request-timeout";
  // Only a complete bounded JSON error envelope may refine an HTTP failure.
  // Arbitrary prose or unrelated 400s must not guess a credential/model problem.
  const error = body && typeof body === "object" && !Array.isArray(body) ? body.error : undefined;
  const structured = error && typeof error === "object" && !Array.isArray(error) ? error : undefined;
  if (status === 400 && ZHIPU_ERROR_PRESETS.has(route?.servicePresetId)) {
    if (structured?.code === "1113" || structured?.code === 1113) return "invalid-credential";
    if (structured?.code === "1214" || structured?.code === 1214) return "model-unavailable";
  }
  if ((status === 400 || status === 422) && route?.api === "openai-responses") {
    const message = typeof error === "string" ? error : structured?.message;
    const rejectsBudget = structured?.param === "max_output_tokens"
      || (typeof message === "string" && message.length <= 512
        && /^(?:unsupported|unknown|unrecognized) parameter:?\s*['"]?max_output_tokens['"]?\.?$/i.test(message.trim()));
    if (rejectsBudget) return "unsupported-capability";
  }
  return "provider-unavailable";
}

// Enforce a raw-body budget before the provider SDK accumulates SSE or error bodies.
export async function boundedResponse(response, limit = MAX_RESPONSE_BYTES, observeErrorBody) {
  if (!response.body) return response;
  const reader = response.body.getReader();
  let bytes = 0;
  // Tap the stream rather than cloning it: a clone may buffer the entire SDK branch.
  const preview = observeErrorBody ? new Uint8Array(8192) : undefined;
  let previewBytes = 0;
  let observed = false;
  const observe = (error) => {
    if (!preview || observed) return;
    observed = true;
    try { observeErrorBody({ body: diagnosticResponsePreview(new TextDecoder().decode(preview.subarray(0, previewBytes)), bytes > previewBytes, response.headers.get("content-type")), truncated: bytes > previewBytes, ...(error ? { error } : {}) }); }
    catch { /* Observability never interrupts response consumption. */ }
  };
  const body = new ReadableStream({
    async pull(controller) {
      try {
        const chunk = await reader.read();
        if (chunk.done) { observe(); controller.close(); return; }
        bytes += chunk.value.byteLength;
        if (preview && previewBytes < preview.length) {
          const fragment = chunk.value.subarray(0, preview.length - previewBytes);
          preview.set(fragment, previewBytes);
          previewBytes += fragment.byteLength;
        }
        if (bytes > limit) {
          observe(new Error("response-budget"));
          await reader.cancel();
          controller.error(new Error("response-budget"));
          return;
        }
        controller.enqueue(chunk.value);
      } catch (error) {
        observe(error);
        controller.error(new Error("response-read"));
      }
    },
    cancel: () => { observe(new Error("response-cancelled")); return reader.cancel(); },
  });
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}

// A session caller supplies the effective Pi history and receives new messages.
// The request then contains only the transient context and current user message.
function readOutputBudget(payload) {
  return payload?.max_output_tokens ?? payload?.max_completion_tokens ?? payload?.max_tokens ?? payload?.config?.maxOutputTokens;
}

export async function resolveProviderRequest(request, {
  routeInput, catalogData, reasoning, hasWorkTools, fetchImpl, diagnose, capture, getModelTurns, requireAssistantOutputText,
}) {
  const routeOverrides = routeInput && typeof routeInput === "object" && !Array.isArray(routeInput)
    ? routeInput
    : {};
  const providerId = typeof routeOverrides.providerId === "string" && routeOverrides.providerId.trim()
    ? routeOverrides.providerId.trim()
    : request.providerId ?? providerIdForPreset(request.servicePresetId) ?? "openai-compatible";
  const route = resolveModelRoute({
    servicePresetId: routeOverrides.servicePresetId ?? request.servicePresetId,
    providerId,
    modelId: routeOverrides.modelId ?? request.model,
    apiFormat: routeOverrides.apiFormat ?? request.apiFormat,
    credentialPolicy: routeOverrides.credentialPolicy ?? request.credentialPolicy,
    baseURL: routeOverrides.baseURL ?? request.baseUrl,
  });
  if (route.reason) {
    diagnose("agent.route_error", { reason: route.reason, providerId, servicePresetId: request.servicePresetId });
    return { type: "error", kind: route.reason };
  }
  if (!["openai-completions", "openai-responses", "anthropic-messages", "google-generative-ai"].includes(route.api)
    || (route.api === "openai-responses" && request.maxOutputTokens !== undefined && request.maxOutputTokens < 16)) {
    diagnose("agent.route_error", { reason: "unsupported-capability", api: route.api, providerId, servicePresetId: request.servicePresetId });
    return { type: "error", kind: "unsupported-capability" };
  }
  if (route.authPolicy === "required" && !request.apiKey.trim()) {
    diagnose("agent.route_error", { reason: "missing-credential", providerId, servicePresetId: request.servicePresetId });
    return { type: "error", kind: "missing-credential" };
  }
  const connectionApiKey = route.authPolicy === "none" ? "" : request.apiKey;
  const modelBaseUrl = piBaseUrlForRoute(route) ?? request.baseUrl;
  const catalogModel = route.servicePresetId
    ? resolveCatalogModelMetadata({ servicePresetId: route.servicePresetId, baseUrl: modelBaseUrl, model: route.wireModelId, api: route.api }, catalogData ?? await readBundledCatalogData())
    : undefined;
  const { contextWindow: catalogContextWindow, maxTokens: modelOutputLimit, ...catalogCompatibility } = catalogModel ?? {};
  const profile = request.reasoningProfile;
  const toggle = request.reasoningToggle;
  const budget = request.reasoningBudget;
  const manualMapping = resolveManualReasoningMapping(profile, route, { effort: reasoning, toggle, budget });
  const contextBudget = resolveTurnContextBudget(request, { catalogContextWindow, modelOutputLimit, hasWorkTools });
  const { contextWindow, outputBudget } = contextBudget;
  // Token-sized SSE events carry framing overhead independent of the decoded output.
  const providerResponseLimit = Math.min(
    MAX_PROVIDER_RESPONSE_BYTES, Math.max(MAX_RESPONSE_BYTES, outputBudget * PROVIDER_BYTES_PER_OUTPUT_TOKEN),
  );
  // The host gates image parts on explicit vision metadata. Declaring the input
  // modality keeps Pi's downgradeUnsupportedImages from silently swapping user
  // images or tool-result images for a placeholder text block. An image-capable
  // route (imageTools) declares the modality up front because a view_image call
  // may attach pixels to a later model turn.
  const hasRequestImages = request.imageTools === true || request.messages.some((message) => Array.isArray(message.parts)
    && message.parts.some((part) => part?.type === "image"));
  const model = {
    id: route.wireModelId, name: route.wireModelId, provider: route.upstreamProviderId, api: route.api,
    baseUrl: modelBaseUrl, reasoning: false,
    input: hasRequestImages ? ["text", "image"] : ["text"],
    contextWindow,
    maxTokens: outputBudget,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    ...(route.api === "openai-completions" ? { compat: { supportsStore: false, supportsDeveloperRole: false, supportsReasoningEffort: false, maxTokensField: "max_tokens" } } : {}),
    ...catalogCompatibility,
  };
  const requestedReasoning = reasoning ?? (toggle === undefined ? undefined : toggle ? "on" : "off")
    ?? (budget === undefined ? undefined : "token-budget");
  const catalogToggleFormat = model.reasoning && route.api === "openai-completions"
    && CATALOG_CHAT_TOGGLE_FORMATS.has(model.compat?.thinkingFormat) ? model.compat.thinkingFormat : undefined;
  const catalogToggle = !profile && toggle !== undefined && catalogToggleFormat
    && (toggle || model.thinkingLevelMap?.off !== null) ? toggle : undefined;
  const catalogEffort = !profile && reasoning !== undefined && supportsRequestedReasoning(model, reasoning) ? reasoning : undefined;
  // Pi 1.5.2 routes these official models through dynamic thinkingBudget.
  // Their trusted catalog maps explicit GenerateContent thinkingLevel values.
  const googleThinkingLevel = route.catalogProviderId === "google" && route.api === "google-generative-ai"
    && GOOGLE_THINKING_LEVEL_COMPAT_MODELS.has(model.id) && catalogEffort !== undefined
    ? model.thinkingLevelMap[catalogEffort].toUpperCase()
    : undefined;
  let appliedReasoning = requestedReasoning ?? "auto";
  if (requestedReasoning !== undefined && !manualMapping && catalogEffort === undefined && catalogToggle === undefined) {
    if (!request.reasoningCatalogSelection) {
      diagnose("agent.reasoning_rejected", { requested: requestedReasoning, reason: "unsupported-selection", api: route.api });
      return { type: "error", kind: "unsupported-capability" };
    }
    appliedReasoning = "auto";
    diagnose("agent.reasoning_fallback", { requested: requestedReasoning, reason: "stale-catalog-selection", api: route.api });
  }
  const useProviderDefault = catalogEffort === undefined && catalogToggle === undefined;
  const autoModel = useProviderDefault && model.reasoning ? {
    ...model,
    thinkingLevelMap: { ...(model.thinkingLevelMap ?? {}), off: null },
  } : model;
  const toggleModel = catalogToggle === undefined ? undefined : {
    ...model,
    compat: { ...model.compat, supportsReasoningEffort: false },
  };
  const { createModels, createProvider } = await import("@earendil-works/pi-ai");
  const credentials = createConnectionCredentialStore(model.provider, connectionApiKey);
  const models = createModels({
    credentials,
    authContext: { env: async () => undefined, fileExists: async () => false },
  });
  // A user-configured compatible endpoint has no Pi catalog identity. Register it through Pi's
  // provider factory; SDK wire behavior and auth resolution still stay inside Models.
  models.setProvider(createProvider({ id: model.provider, models: [model],
    auth: { apiKey: createConnectionApiKeyAuth({ allowKeyless: true }) },
    api: route.api === "openai-responses" ? openAIResponsesApi()
      : route.api === "anthropic-messages" ? anthropicMessagesApi()
        : route.api === "google-generative-ai" ? googleGenerativeAIApi()
          : openAICompletionsApi() }));

  // Headers every provider request carries, including Pi's compaction summary.
  const requestHeaders = { ...(model.provider === "opencode-go" || request.baseUrl?.startsWith("https://opencode.ai/")
    // The Go gateway requires a session header on every endpoint family,
    // including the native-protocol inference routes used by A/G bases.
    ? { "x-opencode-session": "z-pet" } : {}), "user-agent": "z-pet/0.2.0" };
  // "turn" for the assistant loop; "compaction-summary" while Pi summarizes.
  let status;
  let responseFailureKind;
  let wireOutputBudget;
  let summaryOutputBudget;
  let providerPurpose = "turn";
  let summaryWireOutputBudget;
  const providerFetch = async (url, init) => {
    let requestInit = init;
    if (catalogEffort === "off" && model.compat?.thinkingFormat === "deepseek" && typeof init?.body === "string") {
      try {
        const body = JSON.parse(init.body);
        if (body && typeof body === "object" && !Array.isArray(body)) {
          body.thinking = { type: "disabled" };
          delete body.reasoning_effort;
          requestInit = { ...init, body: JSON.stringify(body) };
        }
      } catch {
        // Preserve the SDK's request if its serialized body is not JSON.
      }
    }
    if (manualMapping) {
      try {
        requestInit = { ...requestInit, body: applyManualReasoningMapping(requestInit?.body, manualMapping) };
      } catch {
        responseFailureKind = "unsupported-capability";
        throw new Error("invalid-reasoning-mapping");
      }
    }
    const headers = new Headers(init?.headers);
    // Pi requires a value internally; keyless connections still send no auth header.
    if (!connectionApiKey) headers.delete("authorization");
    const turn = getModelTurns();
    const started = performance.now();
    if (capture) diagnose("provider.request", {
      modelTurn: turn,
      purpose: providerPurpose,
      endpoint: diagnosticEndpoint(url),
      method: init?.method ?? "POST",
      contextWindow,
      outputBudget: providerPurpose === "compaction-summary" ? summaryOutputBudget : outputBudget,
      ...(isPositiveSafeInteger(wireOutputBudget) && providerPurpose === "turn" ? { wireOutputBudget } : {}),
      ...(isPositiveSafeInteger(summaryWireOutputBudget) && providerPurpose === "compaction-summary" ? { wireOutputBudget: summaryWireOutputBudget } : {}),
      body: diagnosticBody(requestInit?.body),
    });
    try {
      const response = await fetchImpl(url, { ...requestInit, headers, redirect: "error" });
      status = response.status;
      responseFailureKind = undefined;
      diagnose("provider.response", { modelTurn: turn, purpose: providerPurpose, status, elapsedMs: Math.round(performance.now() - started) });
      return boundedResponse(response, response.ok ? providerResponseLimit : MAX_RESPONSE_BYTES, !response.ok
        ? (detail) => {
          // Reuse the 8 KiB stream tap; never clone or accumulate a second body.
          // Partial/cancelled/oversized evidence cannot refine the public kind.
          if (!detail.truncated && !detail.error) responseFailureKind = errorKind(response.status, detail.body, route);
          if (capture) diagnose("provider.response.error_body", {
            modelTurn: turn, purpose: providerPurpose, status: response.status, responseHeaders: diagnosticResponseHeaders(response.headers), ...detail,
          });
        } : undefined);
    } catch (error) {
      diagnose("provider.fetch_error", { modelTurn: turn, purpose: providerPurpose, elapsedMs: Math.round(performance.now() - started), error });
      throw error;
    }
  };

  function installGlobalFetch() {
    // The Google adapter rejects a per-call fetch but honors the
    // module-global one. The worker serves one host request, so install the
    // same reference and restore it only once the agent is idle.
    if (route.api !== "google-generative-ai") return undefined;
    const previousFetch = globalThis.fetch;
    globalThis.fetch = providerFetch;
    return () => { globalThis.fetch = previousFetch; };
  }

  function streamWithReasoning(selected, context, options) {
    const { maxTokens } = options;
    const streamOptions = { ...options, headers: requestHeaders, fetch: providerFetch };
    if (["MINIMAL", "LOW", "MEDIUM", "HIGH"].includes(googleThinkingLevel)) {
      return models.stream(selected, context, {
        ...streamOptions,
        maxTokens: clampMaxTokensToContext(selected, context, maxTokens),
        thinking: { enabled: true, level: googleThinkingLevel },
      });
    }
    if (catalogEffort !== undefined || (!model.reasoning && !toggleModel)) {
      return models.streamSimple(selected, context, {
        ...streamOptions,
        // Pi's Anthropic streamSimple off-selection builds an invalid budget.
        reasoning: route.api === "anthropic-messages" && catalogEffort === "off" ? undefined : catalogEffort,
      });
    }
    // Use the native adapter to avoid streamSimple translating an absent choice to Off.
    const requestModel = toggleModel ?? autoModel;
    streamOptions.maxTokens = clampMaxTokensToContext(requestModel, context, maxTokens);
    if (catalogToggle === true) streamOptions.reasoningEffort = "low";
    return models.stream(requestModel, context, streamOptions);
  }

  function streamTurn(selected, context, options, maxTokens) {
    status = undefined;
    responseFailureKind = undefined;
    wireOutputBudget = undefined;
    let responsesTerminalSeen = false;
    const streamOptions = {
      ...options, env: {}, maxTokens, maxRetries: 0, timeoutMs: 120000,
      onPayload: (payload) => {
        if (useProviderDefault && catalogToggleFormat) {
          if (catalogToggleFormat === "zai") delete payload.thinking;
          else if (catalogToggleFormat === "qwen") delete payload.enable_thinking;
          else if (catalogToggleFormat === "qwen-chat-template") delete payload.chat_template_kwargs;
          else if (catalogToggleFormat === "together") delete payload.reasoning;
        }
        wireOutputBudget = readOutputBudget(payload);
        // SDK auth heuristics can omit max_output_tokens on Responses.
        if (route.api === "openai-responses" && (!isPositiveSafeInteger(wireOutputBudget)
          || wireOutputBudget > maxTokens)) throw new Error("response-budget-contract");
      },
      ...(route.api === "openai-responses" ? { onProviderStreamEvent: (event) => {
        // Observe Pi's public event hook; wire parsing stays in the SDK.
        // A terminal is final and its event type must agree with its status.
        if (responsesTerminalSeen) throw new Error("event-after-responses-terminal");
        if (["response.completed", "response.incomplete", "response.failed"].includes(event.type)) {
          responsesTerminalSeen = true;
          const completed = event.type === "response.completed" && event.response?.status === "completed";
          const truncated = event.type === "response.incomplete"
            && event.response?.status === "incomplete" && event.response?.incomplete_details?.reason === "max_output_tokens";
          diagnose("provider.terminal", { type: event.type, status: event.response?.status, reason: event.response?.incomplete_details?.reason });
          if ((!completed && !truncated) || event.response?.error) throw new Error("invalid-responses-terminal");
          // The connection-test contract requires assistant output_text; a
          // refusal, reasoning-only item or user echo is not a probe success.
          if (requireAssistantOutputText) {
            const hasAssistantText = (typeof event.response?.output_text === "string" && event.response.output_text.trim())
              || event.response?.output?.some?.((item) => item.type === "message" && item.role === "assistant"
                && item.content?.some?.((part) => part.type === "output_text" && typeof part.text === "string" && part.text.trim()));
            if (!hasAssistantText) throw new Error("invalid-responses-assistant-text");
          }
        }
      } } : {}),
    };
    return streamWithReasoning(selected, context, streamOptions);
  }

  async function withSummaryRequest(outputLimit, summarize) {
    providerPurpose = "compaction-summary";
    summaryOutputBudget = outputLimit;
    const saved = { status, responseFailureKind, wireOutputBudget };
    try {
      const stream = (selected, context, options) => {
        summaryWireOutputBudget = undefined;
        return streamWithReasoning(selected, context, {
          ...options,
          onPayload: (payload) => { summaryWireOutputBudget = readOutputBudget(payload); },
        });
      };
      return await summarize(stream, () => ({
        ...(status !== undefined ? { status } : {}),
        ...(responseFailureKind ? { failureKind: responseFailureKind } : {}),
      }));
    } finally {
      providerPurpose = "turn";
      ({ status, responseFailureKind, wireOutputBudget } = saved);
    }
  }

  function rejectContext() {
    responseFailureKind = "context-over-limit";
    return new Error(responseFailureKind);
  }

  function turnFailure() {
    return {
      status,
      terminal: { type: "error", kind: responseFailureKind ?? errorKind(status), ...(status >= 400 ? { status } : {}) },
    };
  }

  return {
    route, model, contextBudget, appliedReasoning, installGlobalFetch,
    streamTurn, withSummaryRequest, rejectContext, turnFailure,
  };
}
