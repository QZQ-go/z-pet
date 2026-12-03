import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { catalogModelMatchesRoute, catalogThinkingLevelMap } from "./model-catalog-core.mjs";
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
    candidate?.id === request.model && catalogModelMatchesRoute(candidate, binding.catalogProviderId, api, request.baseUrl));
  if (!model) return undefined;
  const metadata = {};
  if (Number.isSafeInteger(model.contextWindow) && model.contextWindow > 0) metadata.contextWindow = model.contextWindow;
  if (Number.isSafeInteger(model.maxTokens) && model.maxTokens > 0) metadata.maxTokens = model.maxTokens;
  if (typeof model.reasoning === "boolean") metadata.reasoning = model.reasoning;
  const compat = boundedCompat(model.compat);
  const thinkingLevelMap = catalogThinkingLevelMap(model);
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

function boundedCompat(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const result = {};
  for (const key of COMPAT_BOOLEAN_KEYS) if (typeof value[key] === "boolean") result[key] = value[key];
  if (value.maxTokensField === "max_tokens" || value.maxTokensField === "max_completion_tokens") result.maxTokensField = value.maxTokensField;
  if (typeof value.thinkingFormat === "string" && /^[a-z-]{1,32}$/.test(value.thinkingFormat)) result.thinkingFormat = value.thinkingFormat;
  return Object.keys(result).length ? result : undefined;
}
