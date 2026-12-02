import { describe, expect, test } from "vitest"

import type { AiChatErrorKind } from "./ai-chat-events"
import {
  AI_CONNECTION_TEST_MAX_PROBE_OUTPUT_TOKENS,
  describeAiConnectionTestRisk,
  formatAiConnectionRepairTargetLabel,
  resolveAiConnectionFailureRecovery,
  resolveAiConnectionVerification,
  type AiConnectionRepairTarget,
} from "./ai-connection-test-semantics"
import type { AiSettingsConfiguration } from "./ai-settings-store"

function configuration(
  overrides: Partial<AiSettingsConfiguration> = {},
): AiSettingsConfiguration {
  return {
    id: "test-connection",
    credentialRef: "ai-connection:test-connection",
    providerId: "openai",
    modelId: "saved-model",
    modelIds: ["saved-model"],
    models: [{ id: "saved-model", enabled: true, source: "legacy" }],
    testRevision: 1,
    ...overrides,
  }
}

describe("connection test risk disclosure (ZP-2026-0089)", () => {
  test("discloses the real request, quota and rate-limit risk before triggering", () => {
    const disclosure = describeAiConnectionTestRisk()

    expect(disclosure.probeKind).toBe("minimal-generation")
    expect(disclosure.sendsRealRequest).toBe(true)
    expect(disclosure.mayConsumeQuota).toBe(true)
    expect(disclosure.mayTriggerRateLimit).toBe(true)
    expect(disclosure.maxProbeOutputTokens).toBe(AI_CONNECTION_TEST_MAX_PROBE_OUTPUT_TOKENS)
    // 文案必须同时点到真实请求与额度 / 限流风险。
    expect(disclosure.summary).toContain("真实请求")
    expect(disclosure.summary).toContain("一句固定提示")
    expect(disclosure.summary).toContain("通常最多输出 16 token")
    expect(disclosure.summary).toContain("部分 Chat Completions 推理模型最多 256 token")
    expect(disclosure.summary).toContain("额度")
    expect(disclosure.summary).toContain("限流")
  })
})

describe("connection verification status (ZP-2026-0089)", () => {
  test("distinguishes saved / unverified / verified / recent-failure / credential-unreadable", () => {
    const testedAt = "2026-09-27T00:00:00.000Z"

    // 已保存：必填 Key 未保存，发送前提缺失。
    const saved = resolveAiConnectionVerification({
      configuration: configuration(),
      credentialStatus: "missing",
    })
    expect(saved).toMatchObject({ status: "saved" })
    expect(saved.label).toContain("已保存")
    expect(saved.label).toContain("API Key")

    // 未验证：结构完整（含凭据），但所选模型没有测试记录。
    expect(resolveAiConnectionVerification({
      configuration: configuration(),
      credentialStatus: "configured",
    })).toMatchObject({ status: "unverified", label: "未验证" })

    // 已验证：所选模型最近一次测试通过。
    expect(resolveAiConnectionVerification({
      configuration: configuration({
        connectionTest: { modelId: "saved-model", testedAt, ok: true },
      }),
      credentialStatus: "configured",
    })).toMatchObject({ status: "verified", label: "已验证" })

    // 最近失败：所选模型最近一次测试失败，连接仍保持可用。
    expect(resolveAiConnectionVerification({
      configuration: configuration({
        connectionTest: { modelId: "saved-model", testedAt, ok: false, errorKind: "invalid-credential" },
      }),
      credentialStatus: "configured",
    })).toMatchObject({ status: "recent-failure", label: "最近测试失败" })

    // 凭据不可读：本机凭据存储暂不可读。
    expect(resolveAiConnectionVerification({
      configuration: configuration(),
      credentialStatus: "unavailable",
    })).toMatchObject({ status: "credential-unreadable", label: "凭据不可读" })
  })

  test("ignores historical tests recorded for a different model", () => {
    const verification = resolveAiConnectionVerification({
      configuration: configuration({
        connectionTest: { modelId: "other-model", testedAt: "2026-09-27T00:00:00.000Z", ok: true },
      }),
      credentialStatus: "configured",
    })

    expect(verification.status).toBe("unverified")
    expect(verification.connectionTest?.modelId).toBe("other-model")
  })

  test("prefers the selected model's result over another model's most recent test", () => {
    const verification = resolveAiConnectionVerification({
      configuration: configuration({
        modelTests: [{ modelId: "saved-model", testedAt: "2026-10-18T01:00:00.000Z", ok: true }],
        connectionTest: { modelId: "other-model", testedAt: "2026-10-18T02:00:00.000Z", ok: false, errorKind: "model-unavailable" },
      }),
      credentialStatus: "configured",
    })
    expect(verification.status).toBe("verified")
    expect(verification.connectionTest?.modelId).toBe("saved-model")
  })

  test("credential read failures block the verdict, but a missing key does not mask test history", () => {
    const testedAt = "2026-09-27T00:00:00.000Z"
    const withFailure = configuration({
      connectionTest: { modelId: "saved-model", testedAt, ok: false, errorKind: "invalid-credential" },
    })

    // 凭据不可读是降级存储状态，优先于一切验证结论。
    expect(resolveAiConnectionVerification({
      configuration: withFailure,
      credentialStatus: "unavailable",
    }).status).toBe("credential-unreadable")

    // 测试是历史事实：缺 Key 不掩盖“最近测试失败”，可用性由凭据行 / readiness 表达。
    expect(resolveAiConnectionVerification({
      configuration: withFailure,
      credentialStatus: "missing",
    }).status).toBe("recent-failure")

    // 无需 Key 的本地服务：凭据缺失不影响验证语义。
    expect(resolveAiConnectionVerification({
      configuration: configuration({
        providerId: "openai-compatible",
        servicePresetId: "ollama",
        baseURL: "http://localhost:11434/v1",
        connectionTest: { modelId: "saved-model", testedAt, ok: true },
      }),
      credentialStatus: "missing",
    })).toMatchObject({ status: "verified" })
  })
})

describe("connection failure recovery mapping (ZP-2026-0089)", () => {
  const MAIN_REPAIR_TARGETS: AiConnectionRepairTarget[] = [
    "api-key",
    "base-url",
    "model",
    "permission",
    "api-format",
    "network",
  ]

  test.each<[string, AiChatErrorKind | undefined, AiConnectionRepairTarget]>([
    ["missing key", "missing-credential", "api-key"],
    ["rejected key", "invalid-credential", "api-key"],
    ["forbidden key", "invalid-credential", "permission"],
    ["missing base url", "missing-base-url", "base-url"],
    ["model gone", "model-unavailable", "model"],
    ["rate limited", "rate-limited", "permission"],
    ["timeout", "request-timeout", "network"],
    ["transport failure", "provider-unavailable", "base-url"],
    ["protocol mismatch", "unsupported-capability", "api-format"],
    ["unclassified", "unknown", "network"],
  ])("maps %s to a primary repair direction", (_name, errorKind, expectedTarget) => {
    const recovery = resolveAiConnectionFailureRecovery({
      errorKind,
      statusCode: expectedTarget === "permission" ? 403 : undefined,
    })

    expect(MAIN_REPAIR_TARGETS).toContain(recovery.primaryTarget)
    expect(recovery.primaryTarget).toBe(expectedTarget)
    expect(recovery.secondaryTargets.every((target) => MAIN_REPAIR_TARGETS.includes(target))).toBe(true)
    expect(recovery.message.length).toBeGreaterThan(0)
  })

  test("distinguishes 401 from 403 for invalid credentials", () => {
    expect(resolveAiConnectionFailureRecovery({ errorKind: "invalid-credential", statusCode: 401 }).primaryTarget)
      .toBe("api-key")
    expect(resolveAiConnectionFailureRecovery({ errorKind: "invalid-credential", statusCode: 403 }).primaryTarget)
      .toBe("permission")
    expect(resolveAiConnectionFailureRecovery({ errorKind: "invalid-credential" }).primaryTarget)
      .toBe("api-key")
  })

  test("formats repair target labels for user-facing surfaces", () => {
    expect(formatAiConnectionRepairTargetLabel("api-key")).toContain("API Key")
    expect(formatAiConnectionRepairTargetLabel("base-url")).toContain("API 地址")
    expect(formatAiConnectionRepairTargetLabel("api-format")).toContain("兼容")
  })
})
