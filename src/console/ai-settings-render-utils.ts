import { listAiProviders } from "../ai/ai-provider-registry";
import { resolveAiModelRoute } from "../ai/ai-model-routing";
import type { AiApiFormat, AiModelRoute } from "../ai/ai-model-routing";
import type { AiModelDiscoveryResult } from "../ai/ai-model-discovery";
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

/**
 * ZP-2026-0088：格式化模型发现时间（本地时区，兼容 ISO 与旧 "unix:<seconds>" 持久化格式）。
 * 无法解析时返回 undefined，由调用方决定是否展示原始值。
 */
export function formatAiModelLastSeenLabel(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) {
    return undefined;
  }

  let date: Date | undefined;
  if (trimmed.startsWith("unix:")) {
    const seconds = Number(trimmed.slice("unix:".length));
    if (Number.isFinite(seconds) && seconds > 0) {
      date = new Date(seconds * 1000);
    }
  } else {
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed)) {
      date = new Date(parsed);
    }
  }

  if (!date || Number.isNaN(date.getTime())) {
    return undefined;
  }

  const pad = (part: number): string => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * ZP-2026-0088：远端发现失败 / 空结果的可恢复提示。
 * 每种错误类别都给出用户可执行的下一步，并明确已保存模型保持不变。
 */
export function getAiModelDiscoveryStatusMessage(
  result: AiModelDiscoveryResult,
): string {
  if (result.ok) {
    return result.models.length > 0
      ? `已发现 ${result.models.length} 个候选模型；勾选后才启用。`
      : "远端返回了空列表：服务端当前没有可见模型，可手动添加模型 ID。";
  }

  const suffix = "已保存模型保持不变。";
  switch (result.errorKind) {
    case "missing-credential":
      return `刷新需要 API Key，填写后重试。${suffix}`;
    case "invalid-credential":
      return `Key 被服务商拒绝（可能过期或无权访问模型列表），更换 Key 后重试。${suffix}`;
    case "model-unavailable":
      return `模型列表接口不存在${result.statusCode ? `（HTTP ${result.statusCode}）` : ""}，请检查 API 地址是否为服务根地址。${suffix}`;
    case "rate-limited":
      return `服务商正在限流${result.statusCode ? `（HTTP ${result.statusCode}）` : ""}，稍后重试即可。${suffix}`;
    case "request-timeout":
      return `刷新超时，请检查网络后重试。${suffix}`;
    case "unsupported-capability":
      return "该服务不支持自动发现模型，可使用内置推荐或手动添加模型 ID。";
    case "provider-unavailable":
      return `服务暂不可达${result.statusCode ? `（HTTP ${result.statusCode}）` : ""}，请检查网络或 API 地址后重试。${suffix}`;
    default:
      return `刷新失败${result.statusCode ? `（HTTP ${result.statusCode}）` : ""}，可重试或手动添加模型 ID。${suffix}`;
  }
}
