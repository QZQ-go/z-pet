import { ANTHROPIC_RECOMMENDED_MODELS, GEMINI_RECOMMENDED_MODELS } from "./ai-provider-catalog"
import type { AiApiFormat } from "./ai-model-routing"
import type { AiModelDiscoveryConfig } from "./ai-model-discovery"
import type { AiTextStreamProviderId } from "./ai-provider-registry"

export const AI_SERVICE_PRESET_IDS = [
  "openai",
  "anthropic",
  "gemini",
  "openrouter",
  "deepseek",
  "qwen-dashscope",
  "moonshot-kimi",
  "siliconflow",
  "groq",
  "mistral",
  "perplexity",
  "minimax",
  "xai",
  "zhipu-glm",
  "zhipu-glm-coding",
  "zai-glm",
  "zai-glm-coding",
  "volcengine-doubao",
  "baidu-qianfan",
  "tencent-hunyuan",
  "ollama",
  "lm-studio",
  "llama-cpp",
  "vllm",
  "custom-openai-compatible",
  "opencode-go",
] as const

export type AiServicePresetId = (typeof AI_SERVICE_PRESET_IDS)[number]
export type AiCredentialPolicy = "required" | "optional" | "none"

/**
 * ZP-2026-0088：内置推荐模型目录的发布版本（随目录内容更新递增）。
 * 推荐项是静态快照，不代表账号当前可用；UI 必须把它展示为"未逐一验证"。
 * 更新于 ZP-2026-0090（智谱套餐拆分）和 ZP-2026-0129（OpenCode Go endpoint / 推荐模型调整）；
 * 2026-10-23 更正 DeepSeek 官方 flash 条目：官方 `/models` 实测只有 `deepseek-flash` / `deepseek-v4-pro`。
 */
export const AI_RECOMMENDED_MODEL_CATALOG_REVISION = "2026-11-20.1"

export function getAiRecommendedModelCatalogRevision(): string {
  return AI_RECOMMENDED_MODEL_CATALOG_REVISION
}

export function isAiCredentialPolicy(value: unknown): value is AiCredentialPolicy {
  return value === "required" || value === "optional" || value === "none"
}

/**
 * ZP-2026-0087：仅自定义 OpenAI 兼容服务允许连接级覆盖认证模式；
 * 其余预设的认证语义由目录统一维护，不接受快照覆盖。
 */
export function resolveAiServicePresetCredentialPolicy(
  servicePreset: AiServicePresetDescriptor,
  authPolicyOverride?: AiCredentialPolicy,
): AiCredentialPolicy {
  return servicePreset.id === "custom-openai-compatible" && authPolicyOverride
    ? authPolicyOverride
    : servicePreset.credentialPolicy
}

export type AiServicePresetDescriptor = {
  id: AiServicePresetId
  displayName: string
  providerId: AiTextStreamProviderId
  credentialPolicy: AiCredentialPolicy
  defaultModelId: string
  recommendedModelIds: readonly string[]
  defaultApiFormat: AiApiFormat
  supportedApiFormats: readonly AiApiFormat[]
  defaultBaseURL?: string
  modelDiscovery: AiModelDiscoveryConfig
  baseURLPlaceholder?: string
  helpURL?: string
  note?: string
}

export const OPENCODE_GO_SERVICE_PRESET_BASE_URL = "https://opencode.ai/inference/go/openai/v1"
const LEGACY_OPENCODE_GO_SERVICE_PRESET_BASE_URL = "https://opencode.ai/zen/go/v1"
export const DEEPSEEK_SERVICE_PRESET_BASE_URL = "https://api.deepseek.com"
export const QWEN_DASHSCOPE_SERVICE_PRESET_BASE_URL = "https://dashscope.aliyuncs.com/compatible-mode/v1"
export const MOONSHOT_KIMI_SERVICE_PRESET_BASE_URL = "https://api.moonshot.ai/v1"
export const SILICONFLOW_SERVICE_PRESET_BASE_URL = "https://api.siliconflow.cn/v1"
export const GROQ_SERVICE_PRESET_BASE_URL = "https://api.groq.com/openai/v1"
export const MISTRAL_SERVICE_PRESET_BASE_URL = "https://api.mistral.ai/v1"
export const PERPLEXITY_SERVICE_PRESET_BASE_URL = "https://api.perplexity.ai"
export const MINIMAX_SERVICE_PRESET_BASE_URL = "https://api.minimax.io/v1"
export const XAI_SERVICE_PRESET_BASE_URL = "https://api.x.ai/v1"
export const ZHIPU_GLM_SERVICE_PRESET_BASE_URL = "https://open.bigmodel.cn/api/paas/v4"
export const ZHIPU_GLM_CODING_SERVICE_PRESET_BASE_URL = "https://open.bigmodel.cn/api/coding/paas/v4"
export const ZAI_GLM_SERVICE_PRESET_BASE_URL = "https://api.z.ai/api/paas/v4"
export const ZAI_GLM_CODING_SERVICE_PRESET_BASE_URL = "https://api.z.ai/api/coding/paas/v4"
export const VOLCENGINE_DOUBAO_SERVICE_PRESET_BASE_URL = "https://ark.cn-beijing.volces.com/api/v3"
export const BAIDU_QIANFAN_SERVICE_PRESET_BASE_URL = "https://qianfan.baidubce.com/v2"
export const TENCENT_HUNYUAN_SERVICE_PRESET_BASE_URL = "https://api.hunyuan.cloud.tencent.com/v1"
export const OLLAMA_SERVICE_PRESET_BASE_URL = "http://localhost:11434/v1"
export const LM_STUDIO_SERVICE_PRESET_BASE_URL = "http://localhost:1234/v1"
export const LLAMA_CPP_SERVICE_PRESET_BASE_URL = "http://localhost:8080/v1"
export const VLLM_SERVICE_PRESET_BASE_URL = "http://localhost:8000/v1"

const AI_SERVICE_PRESETS: Record<AiServicePresetId, AiServicePresetDescriptor> = {
  openai: {
    id: "openai",
    displayName: "OpenAI",
    providerId: "openai",
    credentialPolicy: "required",
    defaultModelId: "gpt-4o-mini",
    recommendedModelIds: ["gpt-4o-mini", "gpt-4.1-mini"],
    defaultApiFormat: "openai-responses",
    supportedApiFormats: ["openai-responses", "openai-chat-completions"],
    modelDiscovery: { type: "openai-models" },
  },
  anthropic: {
    id: "anthropic",
    displayName: "Anthropic",
    providerId: "anthropic",
    credentialPolicy: "required",
    defaultModelId: ANTHROPIC_RECOMMENDED_MODELS[0],
    recommendedModelIds: ANTHROPIC_RECOMMENDED_MODELS,
    defaultApiFormat: "anthropic-messages",
    supportedApiFormats: ["anthropic-messages"],
    defaultBaseURL: "https://api.anthropic.com/v1",
    modelDiscovery: { type: "none", reason: "Anthropic models are managed manually for now." },
    helpURL: "https://platform.claude.com/docs/en/about-claude/model-deprecations",
    note: "Anthropic 将于 2026 年 11 月 30 日停用 claude-sonnet-4-5。使用该模型的会话可添加 claude-sonnet-4-6，再到聊天窗口切换。",
  },
  gemini: {
    id: "gemini",
    displayName: "Google Gemini",
    providerId: "gemini",
    credentialPolicy: "required",
    defaultModelId: GEMINI_RECOMMENDED_MODELS[0],
    recommendedModelIds: GEMINI_RECOMMENDED_MODELS,
    defaultApiFormat: "gemini-generate-content",
    supportedApiFormats: ["gemini-generate-content"],
    modelDiscovery: { type: "none", reason: "Gemini models are managed manually for now." },
    helpURL: "https://aistudio.google.com/docs/deprecations",
    note: "Gemini 2.5 Flash 和 Pro 仅供此前使用过相应模型的账号访问。2026 年 12 月 1 日起，Google 会分别转到 3.5 Flash-Lite 和 3.8 Flash，并按新模型计费。可添加替代模型，再到聊天窗口切换。",
  },
  openrouter: {
    id: "openrouter",
    displayName: "OpenRouter",
    providerId: "openrouter",
    credentialPolicy: "required",
    defaultModelId: "openai/gpt-4o-mini",
    recommendedModelIds: ["openai/gpt-4o-mini", "anthropic/claude-sonnet-4"],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions", "openai-responses"],
    modelDiscovery: { type: "openrouter-models" },
  },
  deepseek: {
    id: "deepseek",
    displayName: "DeepSeek",
    providerId: "openai-compatible",
    credentialPolicy: "required",
    defaultModelId: "deepseek-flash",
    recommendedModelIds: ["deepseek-flash", "deepseek-v4-pro"],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: DEEPSEEK_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "none", reason: "DeepSeek documents current model IDs directly; use built-in recommendations or add models manually." },
    baseURLPlaceholder: DEEPSEEK_SERVICE_PRESET_BASE_URL,
    helpURL: "https://platform.deepseek.com",
  },
  "qwen-dashscope": {
    id: "qwen-dashscope",
    displayName: "Qwen / DashScope",
    providerId: "openai-compatible",
    credentialPolicy: "required",
    defaultModelId: "qwen-plus",
    recommendedModelIds: ["qwen-plus", "qwen3.6-plus", "qwen-turbo"],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: QWEN_DASHSCOPE_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "none", reason: "DashScope documents model lists separately; use built-in recommendations or add models manually." },
    baseURLPlaceholder: QWEN_DASHSCOPE_SERVICE_PRESET_BASE_URL,
    helpURL: "https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope",
    note: "默认使用北京地域 OpenAI Chat 接口；新加坡或美国地域可在 API 地址中改为对应 DashScope endpoint。",
  },
  "moonshot-kimi": {
    id: "moonshot-kimi",
    displayName: "Moonshot / Kimi",
    providerId: "openai-compatible",
    credentialPolicy: "required",
    defaultModelId: "kimi-k2.6",
    recommendedModelIds: ["kimi-k2.6", "kimi-k2.5", "moonshot-v1-128k-vision-preview"],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: MOONSHOT_KIMI_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "openai-models" },
    baseURLPlaceholder: MOONSHOT_KIMI_SERVICE_PRESET_BASE_URL,
    helpURL: "https://platform.kimi.ai/docs/api/overview",
  },
  siliconflow: {
    id: "siliconflow",
    displayName: "SiliconFlow",
    providerId: "openai-compatible",
    credentialPolicy: "required",
    defaultModelId: "Qwen/Qwen3-235B-A22B",
    recommendedModelIds: [
      "Qwen/Qwen3-235B-A22B",
      "deepseek-ai/DeepSeek-R1",
      "Qwen/Qwen3-Coder-480B-A35B-Instruct",
    ],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: SILICONFLOW_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "openai-models" },
    baseURLPlaceholder: SILICONFLOW_SERVICE_PRESET_BASE_URL,
    helpURL: "https://docs.siliconflow.cn/en/api-reference/chat-completions/chat-completions",
  },
  groq: {
    id: "groq",
    displayName: "Groq",
    providerId: "openai-compatible",
    credentialPolicy: "required",
    defaultModelId: "llama-3.3-70b-versatile",
    recommendedModelIds: ["llama-3.3-70b-versatile", "openai/gpt-oss-120b", "llama-3.1-8b-instant"],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: GROQ_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "openai-models" },
    baseURLPlaceholder: GROQ_SERVICE_PRESET_BASE_URL,
    helpURL: "https://console.groq.com/docs/overview",
  },
  mistral: {
    id: "mistral",
    displayName: "Mistral AI",
    providerId: "openai-compatible",
    credentialPolicy: "required",
    defaultModelId: "mistral-small-latest",
    recommendedModelIds: ["mistral-small-latest", "mistral-medium-latest", "mistral-large-latest"],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: MISTRAL_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "openai-models" },
    baseURLPlaceholder: MISTRAL_SERVICE_PRESET_BASE_URL,
    helpURL: "https://docs.mistral.ai/api/",
  },
  perplexity: {
    id: "perplexity",
    displayName: "Perplexity",
    providerId: "openai-compatible",
    credentialPolicy: "required",
    defaultModelId: "sonar",
    recommendedModelIds: ["sonar", "sonar-pro", "sonar-reasoning-pro", "sonar-deep-research"],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: PERPLEXITY_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "none", reason: "Perplexity documents the supported Sonar model IDs directly; use built-in recommendations or add models manually." },
    baseURLPlaceholder: PERPLEXITY_SERVICE_PRESET_BASE_URL,
    helpURL: "https://docs.perplexity.ai/guides/chat-completions-guide",
  },
  minimax: {
    id: "minimax",
    displayName: "MiniMax",
    providerId: "openai-compatible",
    credentialPolicy: "required",
    defaultModelId: "MiniMax-M3",
    recommendedModelIds: ["MiniMax-M3", "MiniMax-M2.7", "MiniMax-M2.7-highspeed"],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: MINIMAX_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "openai-models" },
    baseURLPlaceholder: MINIMAX_SERVICE_PRESET_BASE_URL,
    helpURL: "https://platform.minimax.io/docs/api-reference/text-openai-api",
    note: "MiniMax 官方也提供 Anthropic-compatible 入口；本预设先使用 OpenAI Chat Completions 兼容接口。",
  },
  xai: {
    id: "xai",
    displayName: "xAI",
    providerId: "openai-compatible",
    credentialPolicy: "required",
    defaultModelId: "grok-4.3",
    recommendedModelIds: ["grok-4.3", "grok-build-0.1", "grok-latest"],
    defaultApiFormat: "openai-responses",
    supportedApiFormats: ["openai-responses", "openai-chat-completions"],
    defaultBaseURL: XAI_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "openai-models" },
    baseURLPlaceholder: XAI_SERVICE_PRESET_BASE_URL,
    helpURL: "https://docs.x.ai/overview",
  },
  "zhipu-glm": {
    id: "zhipu-glm",
    displayName: "智谱 GLM（BigModel 通用 API）",
    providerId: "openai-compatible",
    credentialPolicy: "required",
    defaultModelId: "glm-5.3",
    recommendedModelIds: ["glm-5.3", "glm-5.2", "glm-5.1", "glm-5v-turbo"],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: ZHIPU_GLM_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "openai-models" },
    baseURLPlaceholder: ZHIPU_GLM_SERVICE_PRESET_BASE_URL,
    helpURL: "https://docs.bigmodel.cn/cn/guide/develop/openai/introduction",
    note: "通用 API 按量计费或消耗资源包 / 账户余额；GLM Coding Plan 编程套餐有专属 API 地址，请改选「智谱 GLM Coding Plan」预设，不能用本通用地址走套餐额度。海外账号请选择 Z.ai 预设。",
  },
  "zhipu-glm-coding": {
    id: "zhipu-glm-coding",
    displayName: "智谱 GLM Coding Plan（BigModel）",
    providerId: "openai-compatible",
    credentialPolicy: "required",
    defaultModelId: "glm-5.3",
    recommendedModelIds: ["glm-5.3", "glm-5.3-flash"],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: ZHIPU_GLM_CODING_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "openai-models" },
    baseURLPlaceholder: ZHIPU_GLM_CODING_SERVICE_PRESET_BASE_URL,
    helpURL: "https://docs.bigmodel.cn/cn/coding-plan/quick-start",
    note: "GLM Coding Plan 编程套餐专用 API 地址，不能替换为通用地址 open.bigmodel.cn/api/paas/v4。套餐 Key 需在 BigModel 编程套餐页面创建，团队套餐 Key 与平台其他 Key 不通用。官方文档当前列出的套餐模型为 GLM-5.3 / GLM-5.3-Flash；远端模型列表可能包含套餐外模型，启用前请核对套餐范围。海外订阅请选择 Z.ai Coding Plan 预设。",
  },
  "zai-glm": {
    id: "zai-glm",
    displayName: "智谱 GLM（Z.ai 通用 API）",
    providerId: "openai-compatible",
    credentialPolicy: "required",
    defaultModelId: "glm-5.3",
    recommendedModelIds: ["glm-5.3", "glm-5.2", "glm-5.1", "glm-5v-turbo"],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: ZAI_GLM_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "openai-models" },
    baseURLPlaceholder: ZAI_GLM_SERVICE_PRESET_BASE_URL,
    helpURL: "https://docs.z.ai/guides/develop/http/introduction",
    note: "Z.ai 是智谱面向海外的开放平台，通用 API 按量计费或使用 API usage bundle；国内账号请选择 BigModel 预设。GLM Coding Plan 订阅请改选「Z.ai Coding Plan」预设，通用地址不会使用套餐额度。",
  },
  "zai-glm-coding": {
    id: "zai-glm-coding",
    displayName: "智谱 GLM Coding Plan（Z.ai）",
    providerId: "openai-compatible",
    credentialPolicy: "required",
    defaultModelId: "glm-5.3",
    recommendedModelIds: ["glm-5.3", "glm-5.3-flash"],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: ZAI_GLM_CODING_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "openai-models" },
    baseURLPlaceholder: ZAI_GLM_CODING_SERVICE_PRESET_BASE_URL,
    helpURL: "https://docs.z.ai/devpack/quick-start",
    note: "Z.ai GLM Coding Plan 编程套餐专用 API 地址，不能替换为通用地址 api.z.ai/api/paas/v4。套餐 Key 需在 Z.ai 编程套餐页面创建（团队套餐 Key 与平台其他 Key 不通用）。官方文档当前列出的套餐模型为 GLM-5.3 / GLM-5.3-Flash；远端模型列表可能包含套餐外模型，启用前请核对套餐范围。国内订阅请选择 BigModel Coding Plan 预设。",
  },
  "volcengine-doubao": {
    id: "volcengine-doubao",
    displayName: "火山方舟 / 豆包",
    providerId: "openai-compatible",
    credentialPolicy: "required",
    defaultModelId: "doubao-seed-2-0-lite-260215",
    recommendedModelIds: [
      "doubao-seed-2-0-lite-260215",
      "doubao-seed-2-0-mini-260215",
      "doubao-seed-2-0-pro-260215",
      "doubao-seed-2-0-code-preview-260215",
    ],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: VOLCENGINE_DOUBAO_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "none", reason: "火山方舟模型由官方模型列表和控制台 endpoint 管理；使用内置推荐或手动添加模型。" },
    baseURLPlaceholder: VOLCENGINE_DOUBAO_SERVICE_PRESET_BASE_URL,
    helpURL: "https://www.volcengine.com/docs/82379/1330626",
    note: "默认使用北京地域火山方舟 OpenAI-compatible API；如使用自定义推理接入点，请确认模型 ID 与 endpoint 配置一致。",
  },
  "baidu-qianfan": {
    id: "baidu-qianfan",
    displayName: "百度文心 / 千帆",
    providerId: "openai-compatible",
    credentialPolicy: "required",
    defaultModelId: "ernie-5.1",
    recommendedModelIds: ["ernie-5.1", "ernie-5.0", "ernie-4.5-turbo-128k", "ernie-x1.1"],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: BAIDU_QIANFAN_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "openai-models" },
    baseURLPlaceholder: BAIDU_QIANFAN_SERVICE_PRESET_BASE_URL,
    helpURL: "https://cloud.baidu.com/doc/qianfan-api/s/3m7of64lb",
    note: "默认使用国内千帆 ModelBuilder v2 API；国际站 endpoint 可通过自定义 OpenAI 兼容服务配置。",
  },
  "tencent-hunyuan": {
    id: "tencent-hunyuan",
    displayName: "腾讯混元",
    providerId: "openai-compatible",
    credentialPolicy: "required",
    defaultModelId: "hunyuan-turbos-latest",
    recommendedModelIds: [
      "hunyuan-turbos-latest",
      "hunyuan-t1-latest",
      "hunyuan-2.0-instruct-20251111",
      "hunyuan-2.0-thinking-20251109",
    ],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: TENCENT_HUNYUAN_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "none", reason: "腾讯混元 OpenAI 兼容文档引用产品模型列表；使用内置推荐或手动添加模型。" },
    baseURLPlaceholder: TENCENT_HUNYUAN_SERVICE_PRESET_BASE_URL,
    helpURL: "https://cloud.tencent.com/document/product/1729/111007",
    note: "腾讯云提示混元能力将逐步迁移至新平台；后续平台入口可作为独立预设评估。",
  },
  ollama: {
    id: "ollama",
    displayName: "Ollama",
    providerId: "openai-compatible",
    credentialPolicy: "none",
    defaultModelId: "llama3.2",
    recommendedModelIds: ["llama3.2", "qwen2.5", "gemma3"],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: OLLAMA_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "openai-models" },
    baseURLPlaceholder: OLLAMA_SERVICE_PRESET_BASE_URL,
    helpURL: "https://docs.ollama.com/openai",
    note: "Ollama 默认本机服务不需要 API Key；如改接带鉴权的代理，可改用自定义 OpenAI 兼容服务。",
  },
  "lm-studio": {
    id: "lm-studio",
    displayName: "LM Studio",
    providerId: "openai-compatible",
    credentialPolicy: "none",
    defaultModelId: "local-model",
    recommendedModelIds: ["local-model"],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: LM_STUDIO_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "openai-models" },
    baseURLPlaceholder: LM_STUDIO_SERVICE_PRESET_BASE_URL,
    helpURL: "https://lmstudio.ai/docs/developer/openai-compat",
    note: "LM Studio 本机服务器默认不需要 API Key；请先在 LM Studio 中启动本地 server。",
  },
  "llama-cpp": {
    id: "llama-cpp",
    displayName: "llama.cpp",
    providerId: "openai-compatible",
    credentialPolicy: "none",
    defaultModelId: "local-model",
    recommendedModelIds: ["local-model"],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: LLAMA_CPP_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "openai-models" },
    baseURLPlaceholder: LLAMA_CPP_SERVICE_PRESET_BASE_URL,
    helpURL: "https://github.com/ggml-org/llama.cpp/tree/master/tools/server",
    note: "llama.cpp server 可提供 OpenAI-compatible API；默认本机服务不需要 API Key。",
  },
  vllm: {
    id: "vllm",
    displayName: "vLLM",
    providerId: "openai-compatible",
    credentialPolicy: "optional",
    defaultModelId: "local-model",
    recommendedModelIds: ["local-model"],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: VLLM_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "openai-models" },
    baseURLPlaceholder: VLLM_SERVICE_PRESET_BASE_URL,
    helpURL: "https://docs.vllm.ai/en/latest/serving/openai_compatible_server.html",
    note: "vLLM OpenAI-compatible server 默认可本机无 Key 使用；若启动时配置了 --api-key，请在这里保存该 Key。",
  },
  "custom-openai-compatible": {
    id: "custom-openai-compatible",
    displayName: "自定义 OpenAI 兼容服务",
    providerId: "openai-compatible",
    credentialPolicy: "required",
    defaultModelId: "gpt-4o-mini",
    recommendedModelIds: ["gpt-4o-mini", "gpt-4.1-mini", "local-model"],
    defaultApiFormat: "openai-responses",
    supportedApiFormats: ["openai-responses", "openai-chat-completions"],
    modelDiscovery: { type: "openai-models" },
    baseURLPlaceholder: "https://api.example.com/v1",
  },
  "opencode-go": {
    id: "opencode-go",
    displayName: "OpenCode Go",
    providerId: "openai-compatible",
    credentialPolicy: "required",
    defaultModelId: "kimi-k3",
    recommendedModelIds: [
      "kimi-k3",
      "kimi-k2.7-code",
      "deepseek-v4.1-flash",
      "deepseek-v4-pro",
      "glm-5.3-flash",
    ],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: OPENCODE_GO_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "openai-models" },
    baseURLPlaceholder: OPENCODE_GO_SERVICE_PRESET_BASE_URL,
    helpURL: "https://opencode.ai/v2/docs/console/go",
    note: "OpenCode Go 使用单独的订阅端点和官方模型表；当前默认 kimi-k3。旧版 /zen/go/v1 地址已停用，保存的旧 Go 地址会自动迁移到当前 Go Chat Completions 地址。Go 模型列表可能与按量模型不同；额外用量需在控制台单独启用。",
  },
}

export function listAiServicePresets(): AiServicePresetDescriptor[] {
  return AI_SERVICE_PRESET_IDS.map((presetId) => ({ ...AI_SERVICE_PRESETS[presetId] }))
}

export function getAiServicePreset(presetId: AiServicePresetId): AiServicePresetDescriptor {
  return { ...AI_SERVICE_PRESETS[presetId] }
}

export function isAiServicePresetId(value: unknown): value is AiServicePresetId {
  return typeof value === "string" && AI_SERVICE_PRESET_IDS.includes(value as AiServicePresetId)
}

export function normalizeAiServiceBaseURL(baseURL: string | undefined): string | undefined {
  const trimmed = baseURL?.trim().replace(/\/+$/, "")
  if (!trimmed) {
    return undefined
  }

  const normalized = ["/chat/completions", "/responses", "/messages", "/models"].reduce(
    (current, suffix) => current.endsWith(suffix) ? current.slice(0, -suffix.length).replace(/\/+$/, "") : current,
    trimmed,
  )
  return normalized.replace(/\/+$/, "") === LEGACY_OPENCODE_GO_SERVICE_PRESET_BASE_URL
    ? OPENCODE_GO_SERVICE_PRESET_BASE_URL
    : normalized
}

export function inferAiServicePresetId(input: {
  providerId: AiTextStreamProviderId
  baseURL?: string
}): AiServicePresetId {
  const normalizedBaseURL = normalizeAiServiceBaseURL(input.baseURL)

  if (
    input.providerId === "openai-compatible"
    && normalizedBaseURL === OPENCODE_GO_SERVICE_PRESET_BASE_URL
  ) {
    return "opencode-go"
  }

  if (input.providerId === "openai-compatible") {
    const matchedPreset = listAiServicePresets().find(
      (preset) => preset.providerId === "openai-compatible"
        && preset.id !== "custom-openai-compatible"
        && normalizeAiServiceBaseURL(preset.defaultBaseURL) === normalizedBaseURL,
    )

    if (matchedPreset) {
      return matchedPreset.id
    }
  }

  if (input.providerId === "openai-compatible") {
    return "custom-openai-compatible"
  }

  return input.providerId
}

export function getAiCredentialPolicyForSettings(input: {
  providerId: AiTextStreamProviderId
  servicePresetId?: AiServicePresetId
  baseURL?: string
  authPolicy?: AiCredentialPolicy
}): AiCredentialPolicy {
  const servicePresetId = input.servicePresetId ?? inferAiServicePresetId(input)
  const servicePreset = getAiServicePreset(servicePresetId)

  return servicePreset.providerId === input.providerId
    ? resolveAiServicePresetCredentialPolicy(servicePreset, input.authPolicy)
    : "required"
}
