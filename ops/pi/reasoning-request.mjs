import protectedPathSegments from "../../src/ai/ai-reasoning-protected-paths.json" with { type: "json" };

const LEVELS = new Set(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
const INTENSITY_MAPPING_KEYS = new Set(["off", "minimal", "light", "medium", "high", "xhigh", "max"]);
const API_FORMATS = new Set(["openai-responses", "openai-chat-completions", "anthropic-messages", "gemini-generate-content"]);
const PROFILE_KEYS = new Set(["source", "capability", "control", "modelId", "apiFormat", "servicePresetId", "endpointProfile", "baseURL", "thinkingFormat", "thinkingLevelMap", "tokenBudget", "requestMapping"]);
const PROTECTED_PATH_SEGMENTS = new Set(protectedPathSegments);
export const CATALOG_CHAT_TOGGLE_FORMATS = new Set(["zai", "qwen", "qwen-chat-template", "together"]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasOnlyKeys(value, keys) {
  return isRecord(value) && Object.keys(value).every((key) => keys.has(key));
}

function isSafePath(path) {
  return typeof path === "string" && path.length <= 256
    && path.split(".").every((segment) => /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(segment)
      && !PROTECTED_PATH_SEGMENTS.has(segment.toLowerCase().replace(/[-_]/g, "")));
}

function isJsonScalar(value) {
  return value === null || typeof value === "boolean"
    || (typeof value === "string" && value.length <= 128) || Number.isFinite(value);
}

function isValueMapping(mapping, keys) {
  return hasOnlyKeys(mapping, new Set(["path", "values"])) && isSafePath(mapping.path)
    && isRecord(mapping.values) && Object.keys(mapping.values).length > 0
    && Object.entries(mapping.values).every(([key, value]) => keys.has(key) && isJsonScalar(value));
}

function isBudgetRange(budget) {
  return hasOnlyKeys(budget, new Set(["min", "max", "step"]))
    && Number.isSafeInteger(budget.min) && Number.isSafeInteger(budget.max)
    && budget.min > 0 && budget.max >= budget.min && budget.max <= 1_000_000
    && (budget.step === undefined || (Number.isSafeInteger(budget.step) && budget.step > 0 && budget.step <= budget.max));
}

export function isValidReasoningProfile(profile) {
  if (!hasOnlyKeys(profile, PROFILE_KEYS) || profile.source !== "manual"
    || !["unknown", "unsupported", "supported"].includes(profile.capability)
    || !["toggle", "effort", "token-budget"].includes(profile.control)
    || !API_FORMATS.has(profile.apiFormat)
    || typeof profile.modelId !== "string" || !profile.modelId.trim() || profile.modelId.length > 256
    || typeof profile.servicePresetId !== "string" || !/^[a-z0-9-]{1,96}$/.test(profile.servicePresetId)
    || typeof profile.endpointProfile !== "string" || !/^[a-z0-9-]{1,128}$/.test(profile.endpointProfile)
    || typeof profile.baseURL !== "string" || !profile.baseURL || profile.baseURL.length > 2048
    || (profile.thinkingFormat !== undefined && (typeof profile.thinkingFormat !== "string" || !/^[a-z-]{1,32}$/.test(profile.thinkingFormat)))) return false;
  if (profile.thinkingLevelMap !== undefined && (!isRecord(profile.thinkingLevelMap)
    || Object.entries(profile.thinkingLevelMap).some(([key, value]) => !LEVELS.has(key)
      || (value !== null && (typeof value !== "string" || !value || value.length > 32))))) return false;
  if (profile.tokenBudget !== undefined && !isBudgetRange(profile.tokenBudget)) return false;
  const mapping = profile.requestMapping;
  return mapping === undefined || (
    hasOnlyKeys(mapping, new Set(["intensity", "toggle", "budget"]))
    && (mapping.intensity === undefined || isValueMapping(mapping.intensity, INTENSITY_MAPPING_KEYS))
    && (mapping.toggle === undefined || isValueMapping(mapping.toggle, new Set(["on", "off"])))
    && (mapping.budget === undefined || (hasOnlyKeys(mapping.budget, new Set(["path"])) && isSafePath(mapping.budget.path)))
  );
}

export function resolveManualReasoningMapping(profile, route, { effort, toggle, budget }) {
  if (profile?.capability !== "supported" || profile.modelId !== route.wireModelId
    || profile.servicePresetId !== route.servicePresetId || profile.apiFormat !== route.apiFormat
    || profile.endpointProfile !== route.endpointProfile || profile.baseURL !== route.baseURL) return undefined;

  if (profile.control === "effort" && effort !== undefined) {
    const mapping = profile.requestMapping?.intensity;
    const level = effort === "low" ? "light" : effort;
    if (!mapping || typeof profile.thinkingLevelMap?.[effort] !== "string" || !Object.hasOwn(mapping.values, level)) return undefined;
    return { path: mapping.path, value: mapping.values[level] };
  }
  if (profile.control === "toggle" && toggle !== undefined) {
    const mapping = profile.requestMapping?.toggle;
    const state = toggle ? "on" : "off";
    if (!mapping || !Object.hasOwn(mapping.values, state)) return undefined;
    return { path: mapping.path, value: mapping.values[state] };
  }
  if (profile.control === "token-budget" && budget !== undefined) {
    const mapping = profile.requestMapping?.budget;
    const range = profile.tokenBudget;
    if (!mapping || !range || budget < range.min || budget > range.max || (budget - range.min) % (range.step ?? 1) !== 0) return undefined;
    return { path: mapping.path, value: budget };
  }
  return undefined;
}

export function applyManualReasoningMapping(body, { path, value }) {
  const output = JSON.parse(body);
  if (!isRecord(output)) throw new Error("invalid-reasoning-body");
  const segments = path.split(".");
  const key = segments.pop();
  let parent = output;
  for (const segment of segments) {
    if (!Object.hasOwn(parent, segment)) parent[segment] = {};
    if (!isRecord(parent[segment])) throw new Error("invalid-reasoning-path");
    parent = parent[segment];
  }
  if (Object.hasOwn(parent, key) && !isJsonScalar(parent[key])) throw new Error("invalid-reasoning-path");
  parent[key] = value;
  return JSON.stringify(output);
}
