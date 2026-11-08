import { invoke as tauriInvoke } from "@tauri-apps/api/core"

import { isAiChatErrorKind } from "./ai-chat-events"
import {
  type AiModelDiscoveryRequest,
  type AiModelDiscoveryResult,
  type AiModelDiscoveryRunner,
  formatSafeAiModelDiscoveryEndpointPath,
} from "./ai-model-discovery"
import { getAiConnectionApiFormat, redactAiConnectionBaseURL } from "./ai-connection-diagnostic"

export const AI_TAURI_DISCOVER_MODELS_COMMAND = "ai_discover_models"

export type AiTauriModelDiscoveryInvoker = (
  command: string,
  args?: Record<string, unknown>,
) => Promise<unknown>

export type CreateTauriAiModelDiscoveryRunnerInput = {
  invoke?: AiTauriModelDiscoveryInvoker
}

type TauriModelDiscoveryCommandArgs = {
  providerId: AiModelDiscoveryRequest["providerId"]
  servicePresetId?: AiModelDiscoveryRequest["servicePresetId"]
  apiFormat?: AiModelDiscoveryRequest["apiFormat"]
  credentialRef?: AiModelDiscoveryRequest["credentialRef"]
  apiKey?: string
  credentialPolicy?: AiModelDiscoveryRequest["credentialPolicy"]
  baseUrl?: string
  modelDiscovery?: AiModelDiscoveryRequest["modelDiscovery"]
}

function createTauriModelDiscoveryCommandArgs(
  request: AiModelDiscoveryRequest,
): TauriModelDiscoveryCommandArgs {
  return {
    providerId: request.providerId,
    servicePresetId: request.servicePresetId,
    apiFormat: request.apiFormat,
    credentialRef: request.credentialRef,
    ...(request.apiKey ? { apiKey: request.apiKey } : {}),
    credentialPolicy: request.credentialPolicy,
    baseUrl: request.baseURL,
    modelDiscovery: request.modelDiscovery,
  }
}

export function createTauriAiModelDiscoveryRunner(
  input: CreateTauriAiModelDiscoveryRunnerInput = {},
): AiModelDiscoveryRunner {
  const invoke = input.invoke ?? ((command, args) => tauriInvoke(command, args))

  return async function runTauriModelDiscovery(request) {
    try {
      const result = await invoke(
        AI_TAURI_DISCOVER_MODELS_COMMAND,
        createTauriModelDiscoveryCommandArgs(request),
      ) as AiModelDiscoveryResult
      return {
        ...result,
        models: Array.isArray(result.models) ? result.models : [],
        apiFormat: result.apiFormat ?? getAiConnectionApiFormat(request.providerId, "", request.apiFormat),
      }
    } catch (error) {
      const endpointPath = formatSafeAiModelDiscoveryEndpointPath(request.modelDiscovery)

      return {
        ok: false,
        providerId: request.providerId,
        baseURL: redactAiConnectionBaseURL(request.baseURL),
        apiFormat: getAiConnectionApiFormat(request.providerId, "", request.apiFormat),
        ...(endpointPath ? { endpointPath } : {}),
        models: [],
        errorKind: isAiChatErrorKind(error) ? error : "provider-unavailable",
      }
    }
  }
}
