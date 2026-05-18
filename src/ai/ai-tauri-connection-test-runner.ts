import { invoke as tauriInvoke } from "@tauri-apps/api/core"

import type { AiChatErrorKind } from "./ai-chat-events"
import {
  type AiConnectionDiagnostic,
  type AiConnectionTestRequest,
  type AiConnectionTestRunner,
  getAiConnectionApiFormat,
  getAiConnectionEndpointKind,
  redactAiConnectionBaseURL,
} from "./ai-connection-diagnostic"

export const AI_TAURI_TEST_CONNECTION_COMMAND = "ai_test_connection"

export type AiTauriConnectionTestInvoker = (
  command: string,
  args?: Record<string, unknown>,
) => Promise<unknown>

export type CreateTauriAiConnectionTestRunnerInput = {
  invoke?: AiTauriConnectionTestInvoker
}

type TauriConnectionTestCommandArgs = {
  providerId: AiConnectionTestRequest["providerId"]
  modelId: string
  apiFormat?: AiConnectionTestRequest["apiFormat"]
  credentialRef?: AiConnectionTestRequest["credentialRef"]
  baseUrl?: string
}

function isAiChatErrorKind(value: unknown): value is AiChatErrorKind {
  return (
    value === "missing-credential" ||
    value === "invalid-credential" ||
    value === "provider-unavailable" ||
    value === "model-unavailable" ||
    value === "rate-limited" ||
    value === "request-timeout" ||
    value === "unsupported-capability" ||
    value === "unknown"
  )
}

function createTauriConnectionTestCommandArgs(
  request: AiConnectionTestRequest,
): TauriConnectionTestCommandArgs {
  return {
    providerId: request.providerId,
    modelId: request.modelId,
    apiFormat: request.apiFormat,
    credentialRef: request.credentialRef,
    baseUrl: request.baseURL,
  }
}

export function createTauriAiConnectionTestRunner(
  input: CreateTauriAiConnectionTestRunnerInput = {},
): AiConnectionTestRunner {
  const invoke = input.invoke ?? ((command, args) => tauriInvoke(command, args))

  return async function runTauriConnectionTest(request) {
    try {
      const diagnostic = await invoke(
        AI_TAURI_TEST_CONNECTION_COMMAND,
        createTauriConnectionTestCommandArgs(request),
      ) as AiConnectionDiagnostic
      return {
        ...diagnostic,
        apiFormat: diagnostic.apiFormat ?? getAiConnectionApiFormat(request.providerId, request.modelId, request.apiFormat),
      }
    } catch (error) {
      return {
        ok: false,
        providerId: request.providerId,
        modelId: request.modelId,
        baseURL: redactAiConnectionBaseURL(request.baseURL),
        apiFormat: getAiConnectionApiFormat(request.providerId, request.modelId, request.apiFormat),
        endpointKind: getAiConnectionEndpointKind(request.providerId, request.modelId, request.apiFormat),
        credentialSource: "z-pet-local-file",
        errorKind: isAiChatErrorKind(error) ? error : "provider-unavailable",
      }
    }
  }
}
