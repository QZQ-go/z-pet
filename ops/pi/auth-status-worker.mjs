import { catalogBindingSummary } from "./model-catalog-core.mjs";
import { resolveModelRoute } from "./model-resolver.mjs";
import { createModels, createProvider } from "@earendil-works/pi-ai/models";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { openAIResponsesApi } from "@earendil-works/pi-ai/api/openai-responses.lazy";
import { PI_SDK_VERSION } from "./sdk-version.mjs";
import { anthropicMessagesApi } from "@earendil-works/pi-ai/api/anthropic-messages.lazy";
import { googleGenerativeAIApi } from "@earendil-works/pi-ai/api/google-generative-ai.lazy";
import { createConnectionApiKeyAuth, createConnectionCredentialStore } from "./connection-auth.mjs";
import { piBaseUrlForRoute } from "./model-resolver.mjs";
import {
  OPERATION_PROTOCOL_VERSION,
  operationWorkerIsMain,
  runOperationWorker,
} from "./operation-worker.mjs";

export const AUTH_STATUS_OPERATION = "auth-status";
export const AUTH_STATUS_PROTOCOL_VERSION = OPERATION_PROTOCOL_VERSION;

const API_FORMATS = new Set([
  "openai-responses",
  "openai-chat-completions",
  "anthropic-messages",
  "gemini-generate-content",
]);
const AUTH_POLICIES = new Set(["required", "optional", "none"]);
const CREDENTIAL_STATUSES = new Set(["configured", "missing", "unavailable"]);
const REQUEST_KEYS = new Set([
  "version", "requestId", "operation", "providerId", "servicePresetId", "apiFormat", "baseURL", "modelId",
  "credentialPolicy", "credentialStatus", "apiKey",
]);

export const AUTH_STATUS_READY_FRAME = {
  version: AUTH_STATUS_PROTOCOL_VERSION,
  event: { type: "ready", sdk: PI_SDK_VERSION },
};

export function validateAuthStatusRequest(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).some((key) => !REQUEST_KEYS.has(key))
    || value.version !== AUTH_STATUS_PROTOCOL_VERSION
    || value.operation !== AUTH_STATUS_OPERATION
    || typeof value.requestId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(value.requestId)
    || typeof value.providerId !== "string" || !value.providerId.trim() || value.providerId.length > 128
    || (value.servicePresetId !== undefined && (typeof value.servicePresetId !== "string" || value.servicePresetId.length > 128))
    || (value.apiFormat !== undefined && (typeof value.apiFormat !== "string" || !API_FORMATS.has(value.apiFormat)))
    || (value.baseURL !== undefined && (typeof value.baseURL !== "string" || value.baseURL.length > 2048 || !safeBaseURL(value.baseURL)))
    || (value.modelId !== undefined && (typeof value.modelId !== "string" || value.modelId.length > 256))
    || typeof value.credentialPolicy !== "string" || !AUTH_POLICIES.has(value.credentialPolicy)
    || typeof value.credentialStatus !== "string" || !CREDENTIAL_STATUSES.has(value.credentialStatus)
    || (value.apiKey !== undefined && (typeof value.apiKey !== "string" || value.apiKey.length > 4096 || value.credentialPolicy === "none"))) {
    throw new Error("invalid-auth-status-request");
  }
  return {
    version: AUTH_STATUS_PROTOCOL_VERSION,
    operation: AUTH_STATUS_OPERATION,
    requestId: value.requestId,
    providerId: value.providerId.trim(),
    ...(value.servicePresetId !== undefined ? { servicePresetId: value.servicePresetId.trim() } : {}),
    ...(value.apiFormat !== undefined ? { apiFormat: value.apiFormat } : {}),
    ...(value.baseURL !== undefined ? { baseURL: value.baseURL.trim() } : {}),
    ...(value.modelId !== undefined ? { modelId: value.modelId.trim() } : {}),
    credentialPolicy: value.credentialPolicy,
    credentialStatus: value.credentialStatus,
    ...(value.apiKey !== undefined ? { apiKey: value.apiKey } : {}),
  };
}

export function resolveAuthStatus(input) {
  const request = validateAuthStatusRequest(input);
  const route = resolveModelRoute({
    ...request,
    modelId: request.modelId || "__auth-status__",
    credentialPolicy: request.credentialPolicy,
    defaultBaseURL: request.baseURL,
  });
  const authPolicy = route.authPolicy;
  const routeUnavailable = ["unknown-preset", "provider-mismatch", "unsupported-api", "missing-base-url"].includes(route.reason);
  const status = routeUnavailable
    ? "unavailable"
    : authPolicy === "none"
      ? "configured"
      : request.credentialStatus === "unavailable"
        ? "unavailable"
        : authPolicy === "required" && request.credentialStatus === "missing"
          ? "missing"
          : "configured";
  const authType = authPolicy === "none"
    || (authPolicy === "optional" && request.credentialStatus === "missing")
    ? "keyless"
    : "api-key";
  const source = status === "unavailable"
    ? "unavailable"
    : authType === "keyless"
      ? "none"
      : "connection";
  return {
    status,
    authType,
    source,
    binding: catalogBindingSummary(route),
    ...(route.reason ? { reason: route.reason } : {}),
  };
}

function piCheckRoute(route, request) {
  return ["openai-completions", "openai-responses", "anthropic-messages", "google-generative-ai"].includes(route.api)
    && !route.reason
    && route.authPolicy !== "none"
    && typeof request.baseURL === "string"
    && request.baseURL.length > 0
    && request.credentialStatus === "configured"
    && typeof request.apiKey === "string"
    && request.apiKey.trim().length > 0;
}

export async function resolveAuthStatusWithPi(input, { createModelsImpl = createModels, signal } = {}) {
  const request = validateAuthStatusRequest(input);
  const result = resolveAuthStatus(request);
  const route = resolveModelRoute({
    ...request,
    modelId: request.modelId || "__auth-status__",
    credentialPolicy: request.credentialPolicy,
    defaultBaseURL: request.baseURL,
  });
  if (!piCheckRoute(route, request)) return result;

  const providerId = route.upstreamProviderId;
  const credentials = createConnectionCredentialStore(providerId, request.apiKey);
  const models = createModelsImpl({
    credentials,
    authContext: {
      env: async () => undefined,
      fileExists: async () => false,
    },
  });
  const model = {
    id: request.modelId || "__auth-status__",
    name: request.modelId || "__auth-status__",
    provider: providerId,
    api: route.api,
    baseUrl: piBaseUrlForRoute(route) ?? request.baseURL,
    reasoning: false,
    input: ["text"],
    contextWindow: 32768,
    maxTokens: 8192,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    ...(route.api === "openai-completions" ? { compat: { supportsStore: false, supportsDeveloperRole: false, supportsReasoningEffort: false, maxTokensField: "max_tokens" } } : {}),
  };
  models.setProvider(createProvider({
    id: providerId,
    models: [model],
    baseUrl: piBaseUrlForRoute(route) ?? request.baseURL,
    auth: { apiKey: createConnectionApiKeyAuth() },
    api: route.api === "openai-responses" ? openAIResponsesApi()
      : route.api === "anthropic-messages" ? anthropicMessagesApi()
        : route.api === "google-generative-ai" ? googleGenerativeAIApi()
          : openAICompletionsApi(),
  }));
  try {
    const auth = await models.checkAuth(providerId, { signal });
    if (auth) return result;
    return { ...result, status: "missing", source: "connection", reason: "pi-auth-missing" };
  } catch {
    return { ...result, status: "unavailable", source: "unavailable", reason: "pi-auth-unavailable" };
  }
}

export async function runAuthStatusWorker(options = {}) {
  return runOperationWorker({
    ...options,
    operation: AUTH_STATUS_OPERATION,
    validate: validateAuthStatusRequest,
    execute: (request, context) => resolveAuthStatusWithPi(request, { signal: context.signal }),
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

if (operationWorkerIsMain("auth-status-worker.mjs")) {
  try {
    await runAuthStatusWorker();
  } catch {
    process.stderr.write("auth-status worker failed\n");
    process.exitCode = 1;
  }
}
