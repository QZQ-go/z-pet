import type { AiChatErrorKind } from "./ai-chat-events"
import probeBudget from "./ai-connection-probe-budget.json"
import type { AiSettingsConfiguration } from "./ai-settings-store"
import { getAiCredentialPolicyForSettings } from "./ai-service-preset-catalog"

/**
 * ZP-2026-0089：连接测试语义的数据契约。
 *
 * 这里不发起请求，只回答三件事：
 * 1. 一次连接测试实际上会做什么、有什么费用 / 限流风险（probe 契约）；
 * 2. 一条已保存连接当前处于哪种可验证状态（verification 契约）；
 * 3. 一条失败诊断指向哪个主要修复方向（recovery 契约）。
 *
 * 契约必须保持脱敏：输入输出都不包含明文凭据、provider 原始响应或用户聊天内容。
 */

/**
 * 当前所有连接测试路线（native Responses / chat-completions / Messages /
 * GenerateContent 与 SDK fallback）都使用一句固定提示进行生成探测。
 * 请求级默认预算为 16 token。Pi 的 Chat Completions 路线在内置目录精确
 * 匹配且确认模型支持推理时使用 256 token。Responses 的
 * `max_output_tokens` 包含可见输出与 reasoning。原生 Responses probe（ZP-2026-0113）
 * 有界读取正文，仅接受 completed 或 max_output_tokens 导致的 incomplete，
 * 且必须有非空 assistant 文本；仅 HTTP 2xx 不足以证明生成成功。
 * 便宜的 capability / models probe（GET /models）只被模型发现使用——它证明
 * Key 与 endpoint 可用，但不能证明所选模型真的可生成，因此不作为连接测试的
 * 终态证据；未来若引入免生成 probe，在此扩展联合类型并同步披露文案。
 */
export type AiConnectionTestProbeKind = "minimal-generation"

/** 单次测试请求可能使用的最大输出预算。 */
export const AI_CONNECTION_TEST_MAX_PROBE_OUTPUT_TOKENS = probeBudget.reasoningChatMaxOutputTokens

/**
 * SDK fallback 路线消费 probe 流到终态的时间上限。native 最小请求由 Rust 侧
 * `AI_CONNECTION_TEST_TIMEOUT`（每个候选请求 10s，含 Responses body 读取）约束；
 * 候选兼容重试没有共享的 10s 总时限。SDK 流式路线必须等终态，因此给一个
 * 更宽的排空窗口，超时按 `request-timeout` 上报，不让"测试中"状态永久挂起。
 */
export const AI_CONNECTION_TEST_SDK_PROBE_TIMEOUT_MS = 30_000

export type AiConnectionTestRiskDisclosure = {
  probeKind: AiConnectionTestProbeKind
  /** 测试始终向 provider 发送一次真实请求；"未发送请求即成功"不是合法终态。 */
  sendsRealRequest: true
  /** 最小生成请求按正常流量计费，可能消耗少量额度。 */
  mayConsumeQuota: true
  /** 请求计入服务商限流统计，可能触发限流。 */
  mayTriggerRateLimit: true
  maxProbeOutputTokens: typeof AI_CONNECTION_TEST_MAX_PROBE_OUTPUT_TOKENS
  /** 用户可见的触发前披露文案，不包含 secret 或 provider 私有字段。 */
  summary: string
}

/**
 * 费用 / 限流 / 真实请求风险披露（ZP-2026-0089）。
 * 连接表单页脚的提示和模型池触发测试时的 toast 共用这段文案。
 */
export function describeAiConnectionTestRisk(): AiConnectionTestRiskDisclosure {
  return {
    probeKind: "minimal-generation",
    sendsRealRequest: true,
    mayConsumeQuota: true,
    mayTriggerRateLimit: true,
    maxProbeOutputTokens: AI_CONNECTION_TEST_MAX_PROBE_OUTPUT_TOKENS,
    summary:
      `测试会向所选服务发送一次真实请求，内容是一句固定提示。通常最多输出 ${probeBudget.defaultMaxOutputTokens} token，`
      + `部分 Chat Completions 推理模型最多 ${AI_CONNECTION_TEST_MAX_PROBE_OUTPUT_TOKENS} token。`
      + "请求可能消耗额度并计入限流统计。",
  }
}

/** 同步凭据读取结果；"unavailable" 表示本机凭据暂不可读，不区分原因。 */
export type AiConnectionCredentialReadStatus = "configured" | "missing" | "unavailable"

/**
 * 一条已保存连接的可验证状态。五个状态互斥且按固定优先级解析：
 * 凭据不可读 > 最近测试失败 > 已验证 > 已保存但缺必填 Key > 未验证。
 *
 * - `saved`：连接已落盘，必填 API Key 尚未保存且没有可用的测试记录；
 * - `unverified`：结构完整（含凭据），但所选模型没有测试记录；
 * - `verified` / `recent-failure`：所选模型最近一次测试的终态；测试是
 *   历史事实，凭据缺失不掩盖它（凭据是否可用由 readiness / 卡片凭据行表达）；
 * - `credential-unreadable`：本机凭据存储暂不可读，无法确认 Key 状态。
 */
export type AiConnectionVerificationStatus =
  | "saved"
  | "unverified"
  | "verified"
  | "recent-failure"
  | "credential-unreadable"

export type AiConnectionVerification = {
  status: AiConnectionVerificationStatus
  /** 状态短标签，供连接卡片 / 列表直接展示。 */
  label: string
  /** 可选的长说明（tooltip / 详情层），不包含 secret。 */
  message: string
  /** 存在历史测试记录时附带脱敏摘要字段。 */
  connectionTest?: {
    modelId: string
    testedAt: string
    ok: boolean
    errorKind?: AiChatErrorKind
  }
}

export function resolveAiConnectionVerification(input: {
  configuration: AiSettingsConfiguration
  credentialStatus: AiConnectionCredentialReadStatus
}): AiConnectionVerification {
  const { configuration, credentialStatus } = input

  if (credentialStatus === "unavailable") {
    return {
      status: "credential-unreadable",
      label: "凭据不可读",
      message: "本机凭据存储暂时无法读取，无法确认这条连接的 Key 状态；请稍后重试。",
    }
  }

  const connectionTest = configuration.modelTests?.find((record) => record.modelId === configuration.modelId)
    ?? configuration.connectionTest
  if (connectionTest && connectionTest.modelId === configuration.modelId) {
    if (connectionTest.ok) {
      return {
        status: "verified",
        label: "已验证",
        message: "该模型最近一次连接测试通过；测试是历史记录，不保证服务端永久可用。",
        connectionTest,
      }
    }

    return {
      status: "recent-failure",
      label: "最近测试失败",
      message: `该模型上次连接测试未通过（${connectionTest.errorKind ?? "未知原因"}）；连接保持可用，失败时可按修复方向检查。`,
      connectionTest,
    }
  }

  const requiresCredential =
    getAiCredentialPolicyForSettings(configuration) === "required"
  if (requiresCredential && credentialStatus === "missing") {
    return {
      status: "saved",
      label: "已保存 · 待填写 API Key",
      message: "连接已保存；填写并保存 API Key 后即可用于聊天，无需重新创建连接。",
    }
  }

  return {
    status: "unverified",
    label: "未验证",
    message: "连接已保存且结构完整，但该模型尚未通过连接测试验证；首次发送如不可用会给出具体原因。",
    ...(connectionTest ? { connectionTest } : {}),
  }
}

/** 失败诊断的主要修复方向；每条失败必须能落到其中一个。 */
export type AiConnectionRepairTarget =
  | "api-key"
  | "base-url"
  | "model"
  | "permission"
  | "api-format"
  | "network"

export const AI_CONNECTION_REPAIR_TARGET_LABELS: Record<AiConnectionRepairTarget, string> = {
  "api-key": "API Key",
  "base-url": "API 地址",
  model: "模型",
  permission: "账号权限",
  "api-format": "协议 / 兼容模式",
  network: "网络 / 服务状态",
}

export type AiConnectionFailureRecovery = {
  /** 主要修复方向；用户先改这里。 */
  primaryTarget: AiConnectionRepairTarget
  /** 次要方向，主要方向排查无效时再检查。 */
  secondaryTargets: AiConnectionRepairTarget[]
  /** 面向普通用户的修复指引，已脱敏。 */
  message: string
}

/**
 * 把连接测试失败映射到主要修复方向。输入只需要脱敏诊断字段
 * （errorKind / statusCode），不读 provider 原始响应。
 */
export function resolveAiConnectionFailureRecovery(diagnostic: {
  errorKind?: AiChatErrorKind
  statusCode?: number
}): AiConnectionFailureRecovery {
  switch (diagnostic.errorKind) {
    case "missing-credential":
      return {
        primaryTarget: "api-key",
        secondaryTargets: [],
        message: "请先填写并保存这条连接的 API Key。",
      }
    case "invalid-credential":
      // 403 通常是 Key 本身有效但账号无权访问该服务 / 模型。
      return diagnostic.statusCode === 403
        ? {
            primaryTarget: "permission",
            secondaryTargets: ["api-key"],
            message: "该 Key 无权访问此服务或模型，请确认账号权限或改用有权限的 Key。",
          }
        : {
            primaryTarget: "api-key",
            secondaryTargets: ["permission"],
            message: "请检查 API Key 是否正确，或重新生成后保存。",
          }
    case "missing-base-url":
      return {
        primaryTarget: "base-url",
        secondaryTargets: [],
        message: "请补全这条连接的 API 地址。",
      }
    case "model-unavailable":
      return {
        primaryTarget: "model",
        secondaryTargets: ["permission"],
        message: "请确认模型 ID 可用，或切换为服务商推荐模型后再试。",
      }
    case "rate-limited":
      // 限流属于账号 / 额度侧，不是本机配置错误。
      return {
        primaryTarget: "permission",
        secondaryTargets: [],
        message: "服务当前限流，请稍等后再试。",
      }
    case "request-timeout":
      return {
        primaryTarget: "network",
        secondaryTargets: ["base-url"],
        message: "服务响应超时，请稍后重试或检查网络连接。",
      }
    case "provider-unavailable":
      return {
        primaryTarget: "base-url",
        secondaryTargets: ["network"],
        message: "请检查 API 地址和服务商状态，稍后再测试。",
      }
    case "unsupported-capability":
      return {
        primaryTarget: "api-format",
        secondaryTargets: ["model"],
        message: "当前连接无法完成这项测试，请查看诊断详情确认兼容模式。",
      }
    default:
      return {
        primaryTarget: "network",
        secondaryTargets: ["base-url"],
        message: "请查看诊断详情确认服务商、模型、兼容模式和 API 地址。",
      }
  }
}

export function formatAiConnectionRepairTargetLabel(
  target: AiConnectionRepairTarget,
): string {
  return AI_CONNECTION_REPAIR_TARGET_LABELS[target]
}
