import { createHash } from "node:crypto";
import { piBaseUrlForRoute, resolveModelRoute } from "./model-resolver.mjs";
import { PI_SDK_VERSION } from "./sdk-version.mjs";

export const CATALOG_SCHEMA_VERSION = 1;
export const CATALOG_PAGE_SIZE = 100;
export const CATALOG_PAGE_BYTES = 48 * 1024;
export const CATALOG_OPERATION = "catalog-list";

/**
 * Project a provider catalog without importing Pi's provider registry. The
 * caller supplies the model source so production can use a build snapshot.
 */
export function createPiModelCatalog(input = {}, options = {}) {
  const rawModelId = typeof input.modelId === "string" ? input.modelId.trim() : "";
  const route = resolveModelRoute({ ...input, modelId: rawModelId || "__catalog__" });
  const modelFilter = rawModelId || undefined;
  const getModels = typeof options.getModels === "function" ? options.getModels : () => [];
  const catalogUsable = !["unknown-preset", "provider-mismatch", "unsupported-api"].includes(route.reason);
  const sourceModels = catalogUsable && route.catalogProviderId ? getModels(route.catalogProviderId) : [];
  const sdkBaseUrl = piBaseUrlForRoute(route);
  const models = (Array.isArray(sourceModels) ? sourceModels : [])
    .filter((model) => model?.type === "chat")
    .map((model) => {
      const projected = toCatalogModel(model);
      if (!projected) return undefined;
      if (catalogModelMatchesRoute(model, route.catalogProviderId, route.api, sdkBaseUrl)) {
        return { ...projected, reasoningBaseUrl: sdkBaseUrl };
      }
      const { reasoning, thinkingLevelMap, ...entry } = projected;
      return entry;
    })
    .filter(Boolean)
    .filter((model) => !modelFilter || model.id === modelFilter)
    .sort((a, b) => a.id.localeCompare(b.id));
  const generatedAt = options.generatedAt ?? undefined;
  const revision = createCatalogRevision(route, models, generatedAt);
  return {
    schemaVersion: CATALOG_SCHEMA_VERSION,
    sdkVersion: PI_SDK_VERSION,
    catalogRevision: revision,
    ...(generatedAt ? { generatedAt: new Date(generatedAt).toISOString() } : {}),
    profileId: route.endpointProfile,
    upstreamProviderId: route.upstreamProviderId,
    models,
    route,
  };
}

export function listPiModelCatalogPage(input = {}, options = {}) {
  const catalog = createPiModelCatalog(input, options);
  const modelFilter = typeof input.modelId === "string" && input.modelId.trim() ? input.modelId.trim() : undefined;
  const identity = cursorIdentity(catalog, modelFilter);
  const offset = readCursor(input.cursor, identity, catalog.models.length);
  const page = [];
  let nextOffset = offset;
  for (; nextOffset < catalog.models.length && page.length < CATALOG_PAGE_SIZE; nextOffset += 1) {
    const candidate = pageDto(catalog, [...page, catalog.models[nextOffset]]);
    if (Buffer.byteLength(JSON.stringify(candidate)) > CATALOG_PAGE_BYTES) {
      if (page.length === 0) throw new Error("catalog-model-too-large");
      break;
    }
    page.push(catalog.models[nextOffset]);
  }
  const nextCursor = nextOffset < catalog.models.length
    ? writeCursor({ ...identity, offset: nextOffset })
    : undefined;
  return { ...pageDto(catalog, page), ...(nextCursor ? { nextCursor } : {}) };
}

export function catalogBindingSummary(route) {
  return {
    ...(route.servicePresetId ? { servicePresetId: route.servicePresetId } : {}),
    providerId: route.providerId,
    upstreamProviderId: route.upstreamProviderId,
    ...(route.catalogProviderId ? { catalogProviderId: route.catalogProviderId } : {}),
    api: route.api,
    apiFormat: route.apiFormat,
    endpointProfile: route.endpointProfile,
    authPolicy: route.authPolicy,
    supported: [...route.supported],
    status: route.status,
    ...(route.reason ? { reason: route.reason } : {}),
  };
}

export function toCatalogModel(model) {
  if (!model || typeof model.id !== "string" || !model.id.trim() || typeof model.provider !== "string" || !model.provider.trim()) return undefined;
  const compat = boundedCompat(model.compat);
  const thinkingLevelMap = catalogThinkingLevelMap(model);
  return {
    id: model.id.trim(),
    providerId: model.provider.trim(),
    ...(typeof model.name === "string" && model.name.trim() ? { displayName: model.name.trim() } : {}),
    ...(isPiApi(model.api) ? { api: model.api } : {}),
    ...(positive(model.contextWindow) ? { contextWindowTokens: model.contextWindow } : {}),
    ...(positive(model.maxTokens) ? { maxOutputTokens: model.maxTokens } : {}),
    supportsVision: Array.isArray(model.input) ? model.input.includes("image") : "unknown",
    supportsToolCalls: toolCapability(model),
    ...(typeof model.reasoning === "boolean" ? { reasoning: model.reasoning } : {}),
    ...(compat ? { compat } : {}),
    ...(thinkingLevelMap ? { thinkingLevelMap } : {}),
  };
}

export function catalogModelMatchesRoute(model, catalogProviderId, api, sdkBaseUrl) {
  return Boolean(sdkBaseUrl && model?.provider === catalogProviderId
    && model.api === api && model.baseUrl === sdkBaseUrl);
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

export function catalogThinkingLevelMap(model) {
  const map = boundedThinkingLevelMap(model.thinkingLevelMap);
  // Preserve the confirmed DeepSeek Off setting from ZP-2026-0180. A catalog
  // entry with an explicit null still declares Off unsupported.
  if (model.provider === "deepseek" && model.baseUrl === "https://api.deepseek.com"
    && model.api === "openai-completions" && model.reasoning && model.compat?.thinkingFormat === "deepseek"
    && map?.off === undefined) {
    return { off: "disabled", ...map };
  }
  return map;
}

function toolCapability(model) {
  if (model.supportsToolCalls === true || model.compat?.supportsStrictMode === true) return true;
  // Strict schemas and ordinary tool calls are different capabilities.
  if (model.supportsToolCalls === false) return false;
  return "unknown";
}

function createCatalogRevision(route, models, generatedAt) {
  const hash = createHash("sha256");
  hash.update(JSON.stringify({ sdkVersion: PI_SDK_VERSION, generatedAt: generatedAt ?? null,
    profileId: route.endpointProfile, provider: route.catalogProviderId ?? null, models }));
  return `pi:${PI_SDK_VERSION}:${hash.digest("hex").slice(0, 16)}`;
}

function writeCursor(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function cursorIdentity(catalog, modelFilter) {
  const route = catalog.route;
  return {
    revision: catalog.catalogRevision,
    profileId: catalog.profileId,
    providerId: route.providerId,
    upstreamProviderId: route.upstreamProviderId,
    catalogProviderId: route.catalogProviderId ?? null,
    apiFormat: route.apiFormat,
    modelFilter: modelFilter ?? null,
  };
}

function readCursor(value, identity, modelCount) {
  if (!value) return 0;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (JSON.stringify({ ...parsed, offset: undefined }) !== JSON.stringify(identity)
      || !Number.isInteger(parsed.offset) || parsed.offset < 0 || parsed.offset > modelCount) throw new Error("invalid-cursor");
    return parsed.offset;
  } catch {
    throw new Error("invalid-cursor");
  }
}

function pageDto(catalog, models) {
  return {
    schemaVersion: catalog.schemaVersion,
    sdkVersion: catalog.sdkVersion,
    catalogRevision: catalog.catalogRevision,
    ...(catalog.generatedAt ? { generatedAt: catalog.generatedAt } : {}),
    profileId: catalog.profileId,
    upstreamProviderId: catalog.upstreamProviderId,
    binding: catalogBindingSummary(catalog.route),
    models,
  };
}

function positive(value) {
  return Number.isInteger(value) && value > 0;
}

function isPiApi(value) {
  return value === "openai-completions" || value === "openai-responses" || value === "anthropic-messages" || value === "google-generative-ai";
}
