import { getBuiltinModelDataGeneratedAt, getBuiltinModels } from "@earendil-works/pi-ai/providers/all";

const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
const COMPAT_BOOLEAN_KEYS = [
  "supportsStore", "supportsDeveloperRole", "supportsReasoningEffort",
  "supportsStrictMode", "supportsMidConvoSystemMessages",
  "requiresReasoningContentOnAssistantMessages", "requiresToolsWithToolHistory",
  "forceAdaptiveThinking",
];

// The full provider registry is a build/development dependency only. Production
// catalog workers consume the bounded JSON snapshot emitted by build-runtime.
export function getBuiltinCatalogData(providerIds) {
  const providers = {};
  for (const providerId of providerIds) {
    providers[providerId] = getBuiltinModels(providerId)
      .filter((model) => model?.type === "chat")
      .map((model) => ({
        id: model.id,
        type: "chat",
        provider: model.provider,
        ...(model.name ? { name: model.name } : {}),
        ...(model.api ? { api: model.api } : {}),
        ...(model.baseUrl ? { baseUrl: model.baseUrl } : {}),
        ...(model.contextWindow ? { contextWindow: model.contextWindow } : {}),
        ...(model.maxTokens ? { maxTokens: model.maxTokens } : {}),
        ...(model.input ? { input: model.input } : {}),
        ...(typeof model.reasoning === "boolean" ? { reasoning: model.reasoning } : {}),
        ...(boundedCompat(model.compat) ? { compat: boundedCompat(model.compat) } : {}),
        ...(boundedThinkingLevelMap(model.thinkingLevelMap) ? { thinkingLevelMap: boundedThinkingLevelMap(model.thinkingLevelMap) } : {}),
      }));
  }
  return { generatedAt: new Date(getBuiltinModelDataGeneratedAt()).toISOString(), providers };
}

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
