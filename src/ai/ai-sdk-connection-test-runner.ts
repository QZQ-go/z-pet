import type { AiConnectionDiagnostic, AiConnectionTestRunner } from "./ai-connection-diagnostic"
import { getAiConnectionApiFormat, getAiConnectionEndpointKind, redactAiConnectionBaseURL } from "./ai-connection-diagnostic"
import {
  AI_CONNECTION_TEST_MAX_PROBE_OUTPUT_TOKENS,
  AI_CONNECTION_TEST_SDK_PROBE_TIMEOUT_MS,
} from "./ai-connection-test-semantics"
import { withAiChatCancellation } from "./ai-chat-cancellation"
import { type AiTextStreamRunner, AiTextStreamError } from "./ai-gateway"
import { createDefaultAiSdkTextStreamRunner } from "./ai-sdk-text-stream-runner"

export type CreateAiSdkConnectionTestRunnerInput = {
  runTextStream?: AiTextStreamRunner
  /** 测试注入用：probe 排空时限；生产默认 AI_CONNECTION_TEST_SDK_PROBE_TIMEOUT_MS。 */
  probeTimeoutMs?: number
}

function getProviderErrorStatusCode(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null || !("statusCode" in error)) {
    return undefined
  }

  return typeof error.statusCode === "number" ? error.statusCode : undefined
}

function getChatErrorKind(error: unknown): AiConnectionDiagnostic["errorKind"] {
  if (error instanceof AiTextStreamError) {
    return error.chatErrorKind
  }

  const statusCode = getProviderErrorStatusCode(error)

  if (statusCode === 400) {
    return "unsupported-capability"
  }

  if (statusCode === 401 || statusCode === 403) {
    return "invalid-credential"
  }

  if (statusCode === 404) {
    return "model-unavailable"
  }

  if (statusCode === 408) {
    return "request-timeout"
  }

  if (statusCode === 429) {
    return "rate-limited"
  }

  return "provider-unavailable"
}

export function createAiSdkConnectionTestRunner(
  input: CreateAiSdkConnectionTestRunnerInput = {},
): AiConnectionTestRunner {
  const runTextStream = input.runTextStream ?? createDefaultAiSdkTextStreamRunner()
  const probeTimeoutMs = input.probeTimeoutMs ?? AI_CONNECTION_TEST_SDK_PROBE_TIMEOUT_MS

  return async function runAiSdkConnectionTest(request) {
    const credentialSource = request.apiKey ? "stored" : "missing"
    // ZP-2026-0089：probe 必须等到终态，但排空不能无限等待——超时按
    // request-timeout 上报，避免"测试中"状态因失联 endpoint 永久挂起。
    const timeoutController = new AbortController()
    const timeout = setTimeout(() => timeoutController.abort(), probeTimeoutMs)

    try {
      // ZP-2026-0089：消费到流的终态再判定成功。流式响应在首块之后仍可能立即
      // 失败（中断、限流、解析错误），只收到流开始不构成"连接可用"的证据。
      // withAiChatCancellation 保证即使适配器不响应 abort，排空循环也会结束。
      for await (const _chunk of withAiChatCancellation(
        runTextStream({
          providerId: request.providerId,
          modelId: request.modelId,
          apiFormat: request.apiFormat,
          model: request.model,
          apiKey: request.apiKey,
          baseURL: request.baseURL,
          // 兑现费用披露：SDK fallback 路线同样以请求级输出上限封顶。
          maxOutputTokens: AI_CONNECTION_TEST_MAX_PROBE_OUTPUT_TOKENS,
          signal: timeoutController.signal,
          messages: [{ role: "user", content: "z-pet connection test" }],
        }),
        timeoutController.signal,
      )) {
        // Drain until the stream completes; any throw lands in the catch below.
      }

      return {
        ok: true,
        providerId: request.providerId,
        modelId: request.modelId,
        baseURL: redactAiConnectionBaseURL(request.baseURL),
        apiFormat: getAiConnectionApiFormat(request.providerId, request.modelId, request.apiFormat, request.model),
        endpointKind: getAiConnectionEndpointKind(request.providerId, request.modelId, request.apiFormat, request.model),
        credentialSource,
      }
    } catch (error) {
      return {
        ok: false,
        providerId: request.providerId,
        modelId: request.modelId,
        baseURL: redactAiConnectionBaseURL(request.baseURL),
        apiFormat: getAiConnectionApiFormat(request.providerId, request.modelId, request.apiFormat, request.model),
        endpointKind: getAiConnectionEndpointKind(request.providerId, request.modelId, request.apiFormat, request.model),
        credentialSource,
        statusCode: timeoutController.signal.aborted ? undefined : getProviderErrorStatusCode(error),
        errorKind: timeoutController.signal.aborted ? "request-timeout" : getChatErrorKind(error),
      }
    } finally {
      clearTimeout(timeout)
    }
  }
}
