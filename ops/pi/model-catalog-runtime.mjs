import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getModelBinding } from "./model-resolver.mjs";

let bundledCatalog;

export async function readBundledCatalogData() {
  if (!bundledCatalog) {
    bundledCatalog = readFile(path.join(path.dirname(fileURLToPath(import.meta.url)), "model-catalog-data.json"), "utf8")
      .then((value) => JSON.parse(value))
      .catch(() => ({}));
  }
  return bundledCatalog;
}

export function resolveCatalogModelMetadata(request, catalogData = {}) {
  const binding = getModelBinding(request?.servicePresetId);
  const api = request?.api ?? binding?.api;
  if (!binding?.catalogProviderId || !["openai-completions", "openai-responses", "anthropic-messages", "google-generative-ai"].includes(api)) return undefined;
  const model = catalogData?.providers?.[binding.catalogProviderId]?.find?.((candidate) =>
    candidate?.id === request.model && candidate?.provider === binding.catalogProviderId && candidate?.api === api);
  if (!model) return undefined;
  // Responses metadata is executable compatibility policy: never apply the
  // official profile to a user-overridden proxy merely because ids match.
  // The Anthropic / Gemini official endpoints carry the same risk, so all
  // provider-scoped APIs require the converted base to match the catalog root.
  if (api !== "openai-completions" && model.baseUrl !== request.baseUrl) return undefined;
  const metadata = {};
  if (typeof model.baseUrl === "string" && model.baseUrl === request.baseUrl) {
    if (Number.isSafeInteger(model.contextWindow) && model.contextWindow > 0) metadata.contextWindow = model.contextWindow;
    if (Number.isSafeInteger(model.maxTokens) && model.maxTokens > 0) metadata.maxTokens = model.maxTokens;
  }
  if (typeof model.reasoning === "boolean") metadata.reasoning = model.reasoning;
  const compat = boundedCompat(model.compat);
  const thinkingLevelMap = boundedThinkingLevelMap(model.thinkingLevelMap);
  if (compat) metadata.compat = compat;
  if (thinkingLevelMap) metadata.thinkingLevelMap = thinkingLevelMap;
  return Object.keys(metadata).length ? metadata : undefined;
}

const COMPAT_BOOLEAN_KEYS = [
  "supportsStore", "supportsDeveloperRole", "supportsReasoningEffort",
  "supportsStrictMode", "supportsMidConvoSystemMessages",
  "requiresReasoningContentOnAssistantMessages", "requiresToolsWithToolHistory",
  "forceAdaptiveThinking",
];
const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

function boundedCompat(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const result = {};
  for (const key of COMPAT_BOOLEAN_KEYS) if (typeof value[key] === "boolean") result[key] = value[key];
  if (value.maxTokensField === "max_tokens" || value.maxTokensField === "max_completion_tokens") result.maxTokensField = value.maxTokensField;
  if (typeof value.thinkingFormat === "string" && /^[a-z-]{1,32}$/.test(value.thinkingFormat)) result.thinkingFormat = value.thinkingFormat;
  return Object.keys(result).length ? result : undefined;
}

function boundedThinkingLevelMap(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const result = {};
  for (const level of THINKING_LEVELS) {
    if (value[level] === null || (typeof value[level] === "string" && value[level].length <= 32)) result[level] = value[level];
  }
  return Object.keys(result).length ? result : undefined;
}
