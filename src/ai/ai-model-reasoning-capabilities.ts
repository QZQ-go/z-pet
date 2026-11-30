import { resolveAiProviderBinding } from "./ai-provider-bindings"
import type { AiApiFormat } from "./ai-model-routing"
import type { AiConnectionModel, AiModelThinkingIntensity, AiModelThinkingToggle, AiPiThinkingLevel } from "./ai-settings-store"
import { getAiReasoningRouteBaseURL } from "./ai-model-catalog"
import { normalizeAiServiceBaseURL } from "./ai-service-preset-catalog"
import type { AiTextStreamProviderId } from "./ai-provider-catalog"

type ReasoningRoute = {
  providerId: AiTextStreamProviderId
  servicePresetId?: string
  modelId: string
  apiFormat?: AiApiFormat
  baseURL?: string
  model: Pick<AiConnectionModel, "reasoningProfile" | "upstreamModelId">
}

type ReasoningOption<T extends string> = { value: T; label: string }

const AUTO_OPTION = { value: "auto", label: "自动" } as const
const EFFORT_OPTIONS = [
  { value: "off", label: "关闭" },
  { value: "minimal", label: "轻（minimal）" },
  { value: "light", label: "轻" },
  { value: "medium", label: "中" },
  { value: "high", label: "高" },
  { value: "xhigh", label: "极高" },
  { value: "max", label: "最大" },
] as const satisfies readonly ReasoningOption<AiModelThinkingIntensity>[]
const TOGGLE_OPTIONS = [
  { value: "on", label: "开启" },
  { value: "off", label: "关闭" },
] as const
const CATALOG_TOGGLE_FORMATS = new Set(["zai", "qwen", "qwen-chat-template", "together"])

export function resolveAiReasoningProfile(input: ReasoningRoute) {
  const profile = input.model.reasoningProfile
  if (!profile || !input.servicePresetId) return undefined
  const binding = resolveAiProviderBinding({ ...input, upstreamModelId: input.model.upstreamModelId })
  const baseURL = getAiReasoningRouteBaseURL(binding.providerId, binding.baseURL)
  return !binding.reason
    && profile.modelId === binding.wireModelId
    && profile.servicePresetId === binding.servicePresetId
    && profile.apiFormat === binding.apiFormat
    && profile.endpointProfile === binding.endpointProfile
    && normalizeAiServiceBaseURL(profile.baseURL) === baseURL
    ? profile
    : undefined
}

export function getAiModelReasoningOptions(input: ReasoningRoute): ReasoningOption<AiModelThinkingIntensity>[] {
  const profile = resolveAiReasoningProfile(input)
  if (profile?.capability !== "supported" || profile.control !== "effort") return [AUTO_OPTION]

  const map = profile.thinkingLevelMap
  const mapping = profile.requestMapping?.intensity
  const options = EFFORT_OPTIONS.filter(({ value }) => {
    const level = asPiThinkingLevel(value)
    if (profile.source === "manual") {
      return typeof map?.[level] === "string" && !!mapping
        && Object.prototype.hasOwnProperty.call(mapping.values, value)
    }
    return typeof map?.[level] === "string"
  })
  const hasLight = options.some((option) => option.value === "light")
  return [AUTO_OPTION, ...options.map((option) => option.value === "minimal" && !hasLight
    ? { ...option, label: "轻" }
    : option)]
}

export function asPiThinkingLevel(value: Exclude<AiModelThinkingIntensity, "auto">): AiPiThinkingLevel {
  return value === "light" ? "low" : value
}

export function getAiModelReasoningToggleOptions(input: ReasoningRoute): ReasoningOption<AiModelThinkingToggle>[] {
  const profile = resolveAiReasoningProfile(input)
  if (profile?.capability !== "supported" || profile.control !== "toggle") return []
  const mapping = profile.requestMapping?.toggle
  const options = TOGGLE_OPTIONS.filter(({ value }) => profile.source === "manual"
    ? !!mapping && Object.prototype.hasOwnProperty.call(mapping.values, value)
    : profile.apiFormat === "openai-chat-completions" && CATALOG_TOGGLE_FORMATS.has(profile.thinkingFormat ?? "")
      && (value !== "off" || profile.thinkingLevelMap?.off !== null))
  return [AUTO_OPTION, ...options]
}

export function getAiModelThinkingBudgetRange(input: ReasoningRoute) {
  const profile = resolveAiReasoningProfile(input)
  if (profile?.capability !== "supported" || profile.control !== "token-budget"
    || !profile.tokenBudget || !profile.requestMapping?.budget) return undefined
  return profile.tokenBudget
}

export function isAiThinkingBudgetInRange(value: number | undefined, range: { min: number; max: number; step?: number }): value is number {
  return value !== undefined && Number.isSafeInteger(value) && value >= range.min && value <= range.max
    && (value - range.min) % (range.step ?? 1) === 0
}

export function isAiModelReasoningIntensitySupported(input: ReasoningRoute, value: AiModelThinkingIntensity): boolean {
  return getAiModelReasoningOptions(input).some((option) => option.value === value)
}
