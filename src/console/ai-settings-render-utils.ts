import { listAiProviders } from "../ai/ai-provider-registry";
import { resolveAiModelRoute } from "../ai/ai-model-routing";
import type { AiApiFormat, AiModelRoute } from "../ai/ai-model-routing";
import {
  getAiServicePreset,
  inferAiServicePresetId,
  listAiServicePresets,
  normalizeAiServiceBaseURL,
  type AiServicePresetDescriptor,
} from "../ai/ai-service-preset-catalog";
import type {
  AiConnectionModel,
  AiSettingsSnapshot,
} from "../ai/ai-settings-store";

export function getAiProviderDisplayName(providerId: string): string {
  return listAiProviders().find((candidate) => candidate.id === providerId)
    ?.displayName ?? providerId;
}

export function getAiServiceName(
  providerId: string,
  servicePresetId: string | undefined,
  serviceName: string | undefined,
): string {
  if (serviceName?.trim()) {
    return serviceName.trim();
  }

  const servicePreset = listAiServicePresets().find(
    (candidate) => candidate.id === servicePresetId,
  );
  return servicePreset?.displayName ?? getAiProviderDisplayName(providerId);
}

export function getAiSettingsModelRoute(
  aiSettings: Pick<AiSettingsSnapshot, "providerId" | "modelId" | "apiFormat"> & {
    models?: readonly AiConnectionModel[];
  },
  modelId = aiSettings.modelId,
): AiModelRoute {
  return resolveAiModelRoute({
    providerId: aiSettings.providerId,
    modelId,
    apiFormat: aiSettings.apiFormat,
    model: getAiConnectionModelMetadata(aiSettings.models ?? [], modelId),
  });
}

export function formatAiBasicEmotionFeedbackCapability(): string {
  return "基础表情反馈可用";
}

export function formatAiApiFormatLabel(
  apiFormat: AiApiFormat | undefined,
): string {
  if (apiFormat === "openai-responses") {
    return "OpenAI Responses";
  }
  if (apiFormat === "openai-chat-completions") {
    return "OpenAI Chat Completions";
  }
  if (apiFormat === "anthropic-messages") {
    return "Anthropic Messages";
  }
  if (apiFormat === "gemini-generate-content") {
    return "Gemini GenerateContent";
  }
  if (apiFormat === "ai-sdk-adapter-fallback") {
    return "SDK 兼容模式";
  }
  return "跟随服务商";
}

export function getAiConnectionModelMetadata(
  models: readonly AiConnectionModel[],
  modelId: string,
): AiConnectionModel | null {
  return models.find((model) => model.id === modelId) ?? null;
}

export function getServicePresetForSettings(
  aiSettings: Pick<AiSettingsSnapshot, "providerId" | "servicePresetId" | "baseURL">,
): AiServicePresetDescriptor {
  const inferredPresetId = inferAiServicePresetId({
    providerId: aiSettings.providerId,
    baseURL: aiSettings.baseURL,
  });
  const servicePresetId = aiSettings.servicePresetId ?? inferredPresetId;
  const servicePreset = getAiServicePreset(servicePresetId);

  return servicePreset.providerId === aiSettings.providerId
    ? servicePreset
    : getAiServicePreset(inferredPresetId);
}

export function getDefaultApiBaseURLForSettings(
  provider: ReturnType<typeof listAiProviders>[number] | undefined,
  servicePreset: AiServicePresetDescriptor,
): string | undefined {
  return servicePreset.defaultBaseURL ?? provider?.defaultBaseURL;
}

export function hasCustomApiBaseURL(
  baseURL: string | undefined,
  defaultBaseURL: string | undefined,
): boolean {
  const normalizedBaseURL = normalizeAiServiceBaseURL(baseURL);
  if (!normalizedBaseURL) {
    return false;
  }

  const normalizedDefaultBaseURL = normalizeAiServiceBaseURL(defaultBaseURL);
  return normalizedBaseURL !== normalizedDefaultBaseURL;
}

export function shouldRenderApiAddressField({
  aiSettings,
  servicePreset,
  defaultBaseURL,
}: {
  aiSettings: Pick<AiSettingsSnapshot, "baseURL">;
  servicePreset: AiServicePresetDescriptor;
  defaultBaseURL: string | undefined;
}): boolean {
  return servicePreset.id === "custom-openai-compatible"
    || servicePreset.id === "opencode-go"
    || servicePreset.credentialPolicy !== "required"
    || hasCustomApiBaseURL(aiSettings.baseURL, defaultBaseURL);
}

export function getAiApiFormatOptions(
  providerId: AiSettingsSnapshot["providerId"],
  servicePreset: AiServicePresetDescriptor | undefined,
): readonly AiApiFormat[] {
  if (servicePreset && servicePreset.providerId === providerId) {
    return servicePreset.supportedApiFormats;
  }

  return listAiProviders().find((candidate) => candidate.id === providerId)
    ?.supportedApiFormats ?? ["ai-sdk-adapter-fallback"];
}
