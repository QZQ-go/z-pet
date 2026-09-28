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

/** ZP-2026-0087：地址栏留空视为使用默认地址，摘要按此规则展示生效 endpoint。 */
export function getEffectiveAiApiBaseURL(
  baseURL: string | undefined,
  defaultBaseURL: string | undefined,
): string | undefined {
  return normalizeAiServiceBaseURL(baseURL)
    ?? normalizeAiServiceBaseURL(defaultBaseURL);
}

export type AiApiBaseURLValidation =
  | { severity: "error"; message: string }
  | { severity: "note"; message: string };

/**
 * ZP-2026-0087：保存/测试前的 API 地址校验。
 * error 阻断保存与测试；note 说明保存时的规范化行为（自动去掉端点后缀/尾斜杠）。
 */
export function validateAiApiBaseURLInput(
  baseURL: string | undefined,
): AiApiBaseURLValidation | null {
  const trimmed = baseURL?.trim();
  if (!trimmed) {
    return null;
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return {
      severity: "error",
      message: "API 地址无法识别：请填写以 http:// 或 https:// 开头的完整地址。",
    };
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return {
      severity: "error",
      message: "API 地址仅支持 http/https 协议。",
    };
  }

  if (!url.hostname) {
    return {
      severity: "error",
      message: "API 地址缺少主机名。",
    };
  }

  // API roots are joined with a provider endpoint path by the native runners.
  // Credentials in userinfo/query and fragments would either leak into the
  // persisted app settings or turn that path join into a different request
  // URL, so reject them before the draft can be saved.
  if (url.username || url.password) {
    return {
      severity: "error",
      message: "API 地址不能包含用户名或密码，请把认证信息填写到 Key 字段。",
    };
  }

  if (url.search || url.hash) {
    return {
      severity: "error",
      message: "API 地址不能包含查询参数或片段，请填写不带 ? 或 # 的 API 根地址。",
    };
  }

  if (trimmed !== normalizeAiServiceBaseURL(trimmed)) {
    return {
      severity: "note",
      message: "将按 API 根地址保存：结尾的端点后缀（如 /chat/completions）或多余斜杠会自动去掉。",
    };
  }

  return null;
}

export function shouldRenderApiAddressField({
  aiSettings,
  servicePreset,
  defaultBaseURL,
  isEditingApiAddress = false,
}: {
  aiSettings: Pick<AiSettingsSnapshot, "baseURL">;
  servicePreset: AiServicePresetDescriptor;
  defaultBaseURL: string | undefined;
  isEditingApiAddress?: boolean;
}): boolean {
  return servicePreset.id === "custom-openai-compatible"
    || servicePreset.id === "opencode-go"
    || servicePreset.credentialPolicy !== "required"
    || hasCustomApiBaseURL(aiSettings.baseURL, defaultBaseURL)
    || isEditingApiAddress;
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
