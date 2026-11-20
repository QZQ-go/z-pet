import { invoke as tauriInvoke } from "@tauri-apps/api/core"

import { isAiChatErrorKind } from "./ai-chat-events"
import {
  type AiConnectionDiagnostic,
  type AiConnectionTestRequest,
  type AiConnectionTestRunner,
  getAiConnectionApiFormat,
  getAiConnectionEndpointKind,
  redactAiConnectionBaseURL,
} from "./ai-connection-diagnostic"
import { resolveAiModelRoute } from "./ai-model-routing"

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
  servicePresetId?: AiConnectionTestRequest["servicePresetId"]
  modelId: string
  apiFormat?: AiConnectionTestRequest["apiFormat"]
  credentialRef?: AiConnectionTestRequest["credentialRef"]
  credentialPolicy?: AiConnectionTestRequest["credentialPolicy"]
  baseUrl?: string
}

function createTauriConnectionTestCommandArgs(
  request: AiConnectionTestRequest,
): TauriConnectionTestCommandArgs {
  const route = resolveAiModelRoute({
    providerId: request.providerId,
    modelId: request.modelId,
    apiFormat: request.apiFormat,
    model: request.model,
  })

  return {
    providerId: request.providerId,
    servicePresetId: request.servicePresetId,
    modelId: route.modelId,
    apiFormat: request.apiFormat || request.model?.apiFormat ? route.apiFormat : undefined,
    ...(request.credentialRef ? { credentialRef: request.credentialRef } : {}),
    credentialPolicy: request.credentialPolicy,
    baseUrl: request.baseURL,
  }
}

export function createTauriAiConnectionTestRunner(
  input: CreateTauriAiConnectionTestRunnerInput = {},
): AiConnectionTestRunner {
  const invoke = input.invoke ?? ((command, args) => tauriInvoke(command, args))

  return async function runTauriConnectionTest(request) {
    try {
      const args = createTauriConnectionTestCommandArgs(request)
      const diagnostic = await invoke(AI_TAURI_TEST_CONNECTION_COMMAND, args) as AiConnectionDiagnostic
      return {
        ...diagnostic,
        // The native probe echoes the upstream ID. Settings own the local model ID.
        modelId: diagnostic.modelId === args.modelId ? request.modelId : diagnostic.modelId,
        apiFormat: diagnostic.apiFormat ?? getAiConnectionApiFormat(request.providerId, request.modelId, request.apiFormat, request.model),
      }
    } catch (error) {
      return {
        ok: false,
        providerId: request.providerId,
        modelId: request.modelId,
        baseURL: redactAiConnectionBaseURL(request.baseURL),
        apiFormat: getAiConnectionApiFormat(request.providerId, request.modelId, request.apiFormat, request.model),
        endpointKind: getAiConnectionEndpointKind(request.providerId, request.modelId, request.apiFormat, request.model),
        credentialSource: "z-pet-local-file",
        errorKind: isAiChatErrorKind(error) ? error : "provider-unavailable",
      }
    }
  }
}
