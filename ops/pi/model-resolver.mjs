import bindingsDocument from "../../src/ai/ai-provider-bindings.json" with { type: "json" };

const API_FORMATS = new Set([
  "openai-responses",
  "openai-chat-completions",
  "anthropic-messages",
  "gemini-generate-content",
]);

export function listModelBindings() {
  return Object.entries(bindingsDocument.bindings).map(([servicePresetId, binding]) => ({
    servicePresetId,
    ...binding,
    ...(binding.catalogProviderId ? { catalogProviderId: binding.catalogProviderId } : {}),
    status: binding.status ?? "supported",
    supported: [...binding.supported],
  }));
}

export function getModelBinding(servicePresetId) {
  if (typeof servicePresetId !== "string" || !servicePresetId.trim()) return undefined;
  const id = servicePresetId.trim();
  const binding = bindingsDocument.bindings[id];
  return binding ? { servicePresetId: id, ...binding } : undefined;
}

// The product provider id is not stored in the worker binding document. Keep
// the small translation here so chat, probe, and auth-status do not each infer
// a provider from endpoint strings or model names.
export function providerIdForPreset(servicePresetId) {
  const binding = getModelBinding(servicePresetId);
  if (!binding) return undefined;
  if (binding.upstreamProviderId === "openai") return "openai";
  if (binding.upstreamProviderId === "anthropic") return "anthropic";
  if (binding.upstreamProviderId === "google") return "gemini";
  if (binding.upstreamProviderId === "openrouter") return "openrouter";
  return "openai-compatible";
}

export function resolveModelRoute(input) {
  if (!input || typeof input !== "object") throw new Error("invalid-model-route");
  const requestedPresetId = typeof input.servicePresetId === "string" && input.servicePresetId.trim()
    ? input.servicePresetId.trim()
    : undefined;
  const binding = requestedPresetId ? bindingsDocument.bindings[requestedPresetId] : undefined;
  const preset = binding ? { id: requestedPresetId, ...binding } : undefined;
  const providerId = typeof input.providerId === "string" ? input.providerId.trim() : "";
  const modelId = typeof input.modelId === "string" ? input.modelId.trim() : "";
  if (!providerId || !modelId) throw new Error("invalid-model-route");
  const hasUnsupportedApiFormat = input.apiFormat !== undefined
    && (typeof input.apiFormat !== "string" || !API_FORMATS.has(input.apiFormat));
  const apiFormat = typeof input.apiFormat === "string" && API_FORMATS.has(input.apiFormat)
    ? input.apiFormat
    : defaultApiFormat(providerId, binding?.api);
  const baseURL = typeof input.baseURL === "string" && input.baseURL.trim()
    ? input.baseURL.trim()
    : typeof input.defaultBaseURL === "string" && input.defaultBaseURL.trim()
      ? input.defaultBaseURL.trim()
      : undefined;
  const reason = requestedPresetId && !binding
    ? "unknown-preset"
    : preset && !isProviderCompatible(providerId, preset.upstreamProviderId)
      ? "provider-mismatch"
      : hasUnsupportedApiFormat
        ? "unsupported-api"
        : !isApiCompatible(apiFormat, preset?.api, preset?.id, providerId)
          ? "unsupported-api"
          : providerId === "openai-compatible" && !baseURL
            ? "missing-base-url"
            : undefined;
  const fallback = preset ?? {
    upstreamProviderId: providerId,
    api: defaultPiApi(providerId),
    endpointProfile: "legacy-unbound",
    authPolicy: "optional",
    supported: ["text", "tools"],
    status: "legacy-only",
  };
  const canOverrideAuthPolicy = requestedPresetId === "custom-openai-compatible"
    || (!requestedPresetId && providerId === "openai-compatible");
  return {
    servicePresetId: requestedPresetId,
    providerId,
    modelId,
    wireModelId: typeof input.upstreamModelId === "string" && input.upstreamModelId.trim() ? input.upstreamModelId.trim() : modelId,
    apiFormat,
    api: resolvePiApi(apiFormat, fallback.api),
    upstreamProviderId: fallback.upstreamProviderId,
    catalogProviderId: fallback.catalogProviderId,
    endpointProfile: fallback.endpointProfile,
    authPolicy: canOverrideAuthPolicy && ["required", "optional", "none"].includes(input.credentialPolicy)
      ? input.credentialPolicy
      : fallback.authPolicy,
    supported: [...fallback.supported],
    status: fallback.status ?? "supported",
    ...(baseURL ? { baseURL } : {}),
    ...(reason ? { reason } : {}),
  };
}

// The Anthropic SDK appends `/v1/messages` to the client root, while z-pet
// saves the official profile with the `/v1` suffix. Convert exactly that
// suffix so the final request URL stays identical; any other proxy shape is
// forwarded untouched instead of guessing a different endpoint.
export function piBaseUrlForRoute(route) {
  if (typeof route?.baseURL !== "string" || !route.baseURL) return undefined;
  if (route.api !== "anthropic-messages") return route.baseURL;
  return route.baseURL.replace(/\/v1\/?$/, "");
}

function defaultApiFormat(providerId, bindingApi) {
  if (bindingApi === "openai-responses") return "openai-responses";
  if (bindingApi === "openai-completions") return "openai-chat-completions";
  if (bindingApi === "anthropic-messages") return "anthropic-messages";
  if (bindingApi === "google-generative-ai") return "gemini-generate-content";
  if (providerId === "openai") return "openai-responses";
  if (providerId === "anthropic") return "anthropic-messages";
  if (providerId === "gemini") return "gemini-generate-content";
  return "openai-chat-completions";
}

function defaultPiApi(providerId) {
  if (providerId === "openai") return "openai-responses";
  if (providerId === "anthropic") return "anthropic-messages";
  if (providerId === "gemini") return "google-generative-ai";
  return "openai-completions";
}

function resolvePiApi(apiFormat, fallback) {
  if (apiFormat === "openai-responses") return "openai-responses";
  if (apiFormat === "anthropic-messages") return "anthropic-messages";
  if (apiFormat === "gemini-generate-content") return "google-generative-ai";
  return apiFormat === "openai-chat-completions" ? "openai-completions" : fallback;
}

function isApiCompatible(apiFormat, api, servicePresetId, providerId) {
  if (!api) return true;
  // An openai-compatible connection accepts every wire format. The settings UI
  // exposes the single-model A/G protocol overrides per model, the connection
  // always carries a user-provided root, and the host route gate allows the
  // same set — so the worker must not reject what the product can send.
  if (providerId === "openai-compatible") return true;
  // An explicit model override changes only the API, never its connection,
  // credential scope, model id or endpoint. Other protocols stay outside P2b.
  if (["openai", "openrouter", "xai", "custom-openai-compatible"].includes(servicePresetId)
    && ["openai-responses", "openai-chat-completions"].includes(apiFormat)
    && ["openai-responses", "openai-completions"].includes(api)) return true;
  return (apiFormat === "openai-responses" && api === "openai-responses")
    || (apiFormat === "openai-chat-completions" && api === "openai-completions")
    || (apiFormat === "anthropic-messages" && api === "anthropic-messages")
    || (apiFormat === "gemini-generate-content" && api === "google-generative-ai");
}

function isProviderCompatible(providerId, upstreamProviderId) {
  if (providerId === "openai-compatible") return upstreamProviderId === "openai-compatible" || upstreamProviderId === "deepseek" || upstreamProviderId === "moonshotai" || upstreamProviderId === "groq" || upstreamProviderId === "xai" || upstreamProviderId === "zai" || upstreamProviderId === "zai-coding-cn" || upstreamProviderId === "opencode-go";
  if (providerId === "openai") return upstreamProviderId === "openai";
  if (providerId === "anthropic") return upstreamProviderId === "anthropic";
  if (providerId === "gemini") return upstreamProviderId === "google";
  if (providerId === "openrouter") return upstreamProviderId === "openrouter";
  return true;
}
