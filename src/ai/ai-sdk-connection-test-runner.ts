import type { AiConnectionDiagnostic, AiConnectionTestRunner } from "./ai-connection-diagnostic"
import { getAiConnectionApiFormat, getAiConnectionEndpointKind, redactAiConnectionBaseURL } from "./ai-connection-diagnostic"
import { type AiTextStreamRunner, AiTextStreamError } from "./ai-gateway"
import { createDefaultAiSdkTextStreamRunner } from "./ai-sdk-text-stream-runner"

export type CreateAiSdkConnectionTestRunnerInput = {
  runTextStream?: AiTextStreamRunner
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

  return async function runAiSdkConnectionTest(request) {
    const credentialSource = request.apiKey ? "stored" : "missing"

    try {
      // ZP-2026-0089：消费到流的终态再判定成功。流式响应在首块之后仍可能立即
      // 失败（中断、限流、解析错误），只收到流开始不构成"连接可用"的证据。
      for await (const _chunk of runTextStream({
        providerId: request.providerId,
        modelId: request.modelId,
        apiFormat: request.apiFormat,
        model: request.model,
        apiKey: request.apiKey,
        baseURL: request.baseURL,
        messages: [{ role: "user", content: "z-pet connection test" }],
      })) {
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
        statusCode: getProviderErrorStatusCode(error),
        errorKind: getChatErrorKind(error),
      }
    }
  }
}
