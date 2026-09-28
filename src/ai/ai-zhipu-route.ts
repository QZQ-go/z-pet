import type { AiChatErrorKind } from "./ai-chat-events"
import {
  ZAI_GLM_CODING_SERVICE_PRESET_BASE_URL,
  ZAI_GLM_SERVICE_PRESET_BASE_URL,
  ZHIPU_GLM_CODING_SERVICE_PRESET_BASE_URL,
  ZHIPU_GLM_SERVICE_PRESET_BASE_URL,
  normalizeAiServiceBaseURL,
  type AiServicePresetId,
} from "./ai-service-preset-catalog"

/**
 * ZP-2026-0090：智谱连接路线的非敏感描述与脱敏修复建议。
 *
 * 事实来源（2026-09-28 核对，官方文档）：
 * - BigModel 通用 API 根地址 `https://open.bigmodel.cn/api/paas/v4`（OpenAI Chat Completions 兼容）。
 * - BigModel GLM Coding Plan 专用根地址 `https://open.bigmodel.cn/api/coding/paas/v4`，
 *   官方明确该端点不能替换为通用端点；用通用端点调用套餐 Key 会按量扣余额或报「1113 余额不足」。
 * - Z.ai 通用 API 根地址 `https://api.z.ai/api/paas/v4`；Coding Plan 专用根地址
 *   `https://api.z.ai/api/coding/paas/v4`，两条平台规则与 BigModel 对应一致。
 * - 套餐 Key 在各平台编程套餐页面创建；团队套餐 Key 与平台其他 Key 不通用。
 *
 * 本模块只输出静态文案与已知端点路径，不接触凭据、请求 payload 或 provider 原始响应，
 * 可被连接表单 / 连接卡片（ZP-2026-0091 重排）与聊天失败摘要（ZP-2026-0093）直接消费。
 */

export type AiZhipuRouteRegion = "bigmodel" | "zai"
export type AiZhipuRouteMode = "general" | "coding"

export type AiZhipuRouteDescriptor = {
  region: AiZhipuRouteRegion
  mode: AiZhipuRouteMode
  servicePresetId: AiServicePresetId
  /** 该路线的官方 API 根地址（非敏感）。 */
  baseURL: string
}

export type AiZhipuRouteEndpointMismatch = {
  /** 当前预设期望的官方 API 根地址。 */
  expectedBaseURL: string
  /** 当前实际生效（规整后）的 API 根地址。 */
  actualBaseURL: string
  message: string
}

export type AiZhipuRouteRepairAdvice = {
  /** 与连接表单字段反馈对应的可修正位置；ZP-2026-0091 卡片重排可直接复用该契约。 */
  field: "credential" | "baseURL" | "modelId" | "summary"
  message: string
}

const ZHIPU_ROUTE_PRESETS: Partial<
  Record<AiServicePresetId, { region: AiZhipuRouteRegion; mode: AiZhipuRouteMode; baseURL: string }>
> = {
  "zhipu-glm": { region: "bigmodel", mode: "general", baseURL: ZHIPU_GLM_SERVICE_PRESET_BASE_URL },
  "zhipu-glm-coding": { region: "bigmodel", mode: "coding", baseURL: ZHIPU_GLM_CODING_SERVICE_PRESET_BASE_URL },
  "zai-glm": { region: "zai", mode: "general", baseURL: ZAI_GLM_SERVICE_PRESET_BASE_URL },
  "zai-glm-coding": { region: "zai", mode: "coding", baseURL: ZAI_GLM_CODING_SERVICE_PRESET_BASE_URL },
}

const ZHIPU_ROUTE_BASE_URLS: { baseURL: string; route: AiZhipuRouteDescriptor }[] = [
  { baseURL: ZHIPU_GLM_SERVICE_PRESET_BASE_URL, route: { region: "bigmodel", mode: "general", servicePresetId: "zhipu-glm", baseURL: ZHIPU_GLM_SERVICE_PRESET_BASE_URL } },
  { baseURL: ZHIPU_GLM_CODING_SERVICE_PRESET_BASE_URL, route: { region: "bigmodel", mode: "coding", servicePresetId: "zhipu-glm-coding", baseURL: ZHIPU_GLM_CODING_SERVICE_PRESET_BASE_URL } },
  { baseURL: ZAI_GLM_SERVICE_PRESET_BASE_URL, route: { region: "zai", mode: "general", servicePresetId: "zai-glm", baseURL: ZAI_GLM_SERVICE_PRESET_BASE_URL } },
  { baseURL: ZAI_GLM_CODING_SERVICE_PRESET_BASE_URL, route: { region: "zai", mode: "coding", servicePresetId: "zai-glm-coding", baseURL: ZAI_GLM_CODING_SERVICE_PRESET_BASE_URL } },
]

/**
 * 解析一条连接是否命中智谱路线。优先使用显式 service preset，
 * 其次按规整后的 API 根地址识别（覆盖手动改地址或自定义兼容服务场景）。
 */
export function resolveAiZhipuRouteDescriptor(input: {
  servicePresetId?: AiServicePresetId
  baseURL?: string
}): AiZhipuRouteDescriptor | undefined {
  const presetRoute = input.servicePresetId
    ? ZHIPU_ROUTE_PRESETS[input.servicePresetId]
    : undefined
  if (presetRoute) {
    return {
      region: presetRoute.region,
      mode: presetRoute.mode,
      baseURL: presetRoute.baseURL,
      servicePresetId: input.servicePresetId as AiServicePresetId,
    }
  }

  const normalizedBaseURL = normalizeAiServiceBaseURL(input.baseURL)
  if (!normalizedBaseURL) {
    return undefined
  }

  return ZHIPU_ROUTE_BASE_URLS.find(
    (candidate) => candidate.baseURL === normalizedBaseURL,
  )?.route
}

function formatAiZhipuRouteLabel(route: AiZhipuRouteDescriptor): string {
  return route.region === "bigmodel" ? "BigModel" : "Z.ai"
}

function getAiZhipuCounterpartBaseURL(route: AiZhipuRouteDescriptor): string {
  if (route.region === "bigmodel") {
    return route.mode === "coding"
      ? ZHIPU_GLM_SERVICE_PRESET_BASE_URL
      : ZHIPU_GLM_CODING_SERVICE_PRESET_BASE_URL
  }

  return route.mode === "coding"
    ? ZAI_GLM_SERVICE_PRESET_BASE_URL
    : ZAI_GLM_CODING_SERVICE_PRESET_BASE_URL
}

/**
 * 按连接上下文解析智谱路线：显式预设优先，其次按地址识别。
 */
function getAiZhipuRouteForContext(input: {
  servicePresetId?: AiServicePresetId
  baseURL?: string
}): AiZhipuRouteDescriptor | undefined {
  if (!input.servicePresetId) {
    return resolveAiZhipuRouteDescriptor(input)
  }

  const presetRoute = ZHIPU_ROUTE_PRESETS[input.servicePresetId]
  return presetRoute
    ? {
        region: presetRoute.region,
        mode: presetRoute.mode,
        baseURL: presetRoute.baseURL,
        servicePresetId: input.servicePresetId,
      }
    : undefined
}

/**
 * 检测「预设模式 / 平台」与实际 API 地址不一致的可修正错误。
 * 只在当前地址命中另一条已知智谱官方端点时提示，不干扰自定义代理 / 网关地址；
 * 只比较规整后的非敏感根地址，不读取凭据或请求内容。
 */
export function getAiZhipuEndpointMismatch(input: {
  servicePresetId?: AiServicePresetId
  baseURL?: string
}): AiZhipuRouteEndpointMismatch | undefined {
  const route = getAiZhipuRouteForContext(input)
  if (!route) {
    return undefined
  }

  const actualBaseURL = normalizeAiServiceBaseURL(input.baseURL)
  if (!actualBaseURL || actualBaseURL === route.baseURL) {
    return undefined
  }

  // 只有粘贴了另一条已知智谱官方端点才判定为模式 / 平台错配。
  const actualRoute = resolveAiZhipuRouteDescriptor({ baseURL: actualBaseURL })
  if (!actualRoute || actualRoute.servicePresetId === route.servicePresetId) {
    return undefined
  }

  const expectedLabel = route.mode === "coding"
    ? `GLM Coding Plan 专用地址 ${route.baseURL}`
    : `通用 API 地址 ${route.baseURL}`
  const actualDescription = actualRoute.mode === "coding" ? "Coding Plan 专用地址" : "通用 API 地址"

  return {
    expectedBaseURL: route.baseURL,
    actualBaseURL,
    message: route.mode === "coding"
      ? `该连接选择了 Coding Plan 预设，但当前 API 地址是${actualDescription}（${actualBaseURL}）。Coding 套餐必须使用${expectedLabel}，通用地址不会消耗套餐额度，会按量扣费或报余额不足。`
      : `该连接选择了通用 API 预设，但当前 API 地址是${actualDescription}（${actualBaseURL}）。通用 / 按量计费请使用${expectedLabel}；要走 GLM Coding Plan 套餐额度请改用 ${formatAiZhipuRouteLabel(route)} Coding Plan 预设（${getAiZhipuCounterpartBaseURL(route)}）。`,
  }
}

/**
 * 把智谱路线上的失败映射为具体、脱敏的修复建议。
 * 输入只有错误类别与非敏感连接事实（预设、地址），不包含 provider 原始响应。
 */
export function getAiZhipuRouteRepairAdvice(input: {
  errorKind?: AiChatErrorKind
  servicePresetId?: AiServicePresetId
  baseURL?: string
}): AiZhipuRouteRepairAdvice | undefined {
  const mismatch = getAiZhipuEndpointMismatch(input)
  if (mismatch) {
    return { field: "baseURL", message: mismatch.message }
  }

  const route = getAiZhipuRouteForContext(input)
  if (!route) {
    return undefined
  }

  const platformLabel = formatAiZhipuRouteLabel(route)

  if (route.mode === "coding") {
    if (input.errorKind === "invalid-credential") {
      return {
        field: "credential",
        message: `Coding Plan 端点需要编程套餐专用 Key：个人套餐在 ${platformLabel} 的「套餐概览」创建，团队套餐 Key 与平台其他 Key 不通用。请确认 Key 来源与端点匹配后重新保存。`,
      }
    }
    if (input.errorKind === "model-unavailable") {
      return {
        field: "modelId",
        message: `该模型可能不在 Coding 套餐范围内。官方文档当前列出的套餐模型是 GLM-5.3 与 GLM-5.3-Flash，远端列表可能包含套餐外模型；请切换套餐内模型，或改用 ${platformLabel} 通用 API 连接按量调用。`,
      }
    }
    if (input.errorKind === "rate-limited") {
      return {
        field: "summary",
        message: "Coding 套餐额度按每 5 小时 + 每周限额恢复，耗尽后不会自动扣账号余额；请等待额度恢复或升级套餐后再试。",
      }
    }
    return undefined
  }

  if (input.errorKind === "invalid-credential") {
    return {
      field: "credential",
      message: `请确认使用的是 ${platformLabel} 开放平台 API Key。如果你持有的是 GLM Coding Plan（编程套餐），通用地址不会使用套餐额度：请改用 ${platformLabel} Coding Plan 专用地址 ${getAiZhipuCounterpartBaseURL(route)}，或为通用 API 充值 / 购买资源包。`,
    }
  }
  if (input.errorKind === "model-unavailable") {
    return {
      field: "modelId",
      message: `请确认模型 ID 来自 ${platformLabel} 的模型概览或远端模型列表；若该模型属于 Coding 套餐专属，请改用 ${platformLabel} Coding Plan 连接。`,
    }
  }

  return undefined
}
