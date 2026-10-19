import { catalogBindingSummary } from "./model-catalog-core.mjs";
import { resolveModelRoute } from "./model-resolver.mjs";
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
  "ai-sdk-adapter-fallback",
]);
const AUTH_POLICIES = new Set(["required", "optional", "none"]);
const CREDENTIAL_STATUSES = new Set(["configured", "missing", "unavailable"]);
const REQUEST_KEYS = new Set([
  "version", "requestId", "operation", "providerId", "servicePresetId", "apiFormat", "baseURL", "modelId",
  "credentialPolicy", "credentialStatus",
]);

export const AUTH_STATUS_READY_FRAME = {
  version: AUTH_STATUS_PROTOCOL_VERSION,
  event: { type: "ready", sdk: "1.3.0" },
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
    || typeof value.credentialStatus !== "string" || !CREDENTIAL_STATUSES.has(value.credentialStatus)) {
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

export async function runAuthStatusWorker(options = {}) {
  return runOperationWorker({
    ...options,
    operation: AUTH_STATUS_OPERATION,
    validate: validateAuthStatusRequest,
    execute: resolveAuthStatus,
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
