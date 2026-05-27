import { invoke as tauriInvoke } from "@tauri-apps/api/core"

import type {
  AiChatErrorKind,
  AiPetEmotion,
  AiPetEmotionIntensity,
  PetActionInterruptPolicy,
} from "./ai-chat-events"
import { AiTextStreamError } from "./ai-gateway"
import type {
  AiTextStreamChunk,
  AiTextStreamPetActionSuggestion,
  AiTextStreamRequest,
  AiTextStreamRunner,
} from "./ai-gateway"
import { resolveAiModelRoute } from "./ai-model-routing"
import { isAiPetActionToolCallRuntimeEnabled } from "./ai-pet-action-tool-call-policy"
import { createDefaultAiSdkTextStreamRunner } from "./ai-sdk-text-stream-runner"

export const AI_TAURI_TEXT_CHAT_COMMAND = "ai_complete_text_chat"

export type AiTauriTextChatInvoker = (command: string, args?: Record<string, unknown>) => Promise<unknown>

export type CreateTauriAiTextStreamRunnerInput = {
  invoke?: AiTauriTextChatInvoker
  fallbackRunner?: AiTextStreamRunner
}

type TauriTextChatCommandArgs = {
  providerId: AiTextStreamRequest["providerId"]
  modelId: string
  apiFormat?: AiTextStreamRequest["apiFormat"]
  credentialRef?: AiTextStreamRequest["credentialRef"]
  baseUrl?: string
  enablePetActionTools: boolean
  messages: AiTextStreamRequest["messages"]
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

function createTauriTextChatCommandArgs(request: AiTextStreamRequest): TauriTextChatCommandArgs {
  const route = resolveAiModelRoute({
    providerId: request.providerId,
    modelId: request.modelId,
    apiFormat: request.apiFormat,
    model: request.model,
  })

  return {
    providerId: request.providerId,
    modelId: route.modelId,
    apiFormat: request.apiFormat || request.model?.apiFormat ? route.apiFormat : undefined,
    ...(request.credentialRef ? { credentialRef: request.credentialRef } : {}),
    baseUrl: request.baseURL,
    enablePetActionTools: isAiPetActionToolCallRuntimeEnabled(route),
    messages: request.messages,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

function isAiPetEmotion(value: unknown): value is AiPetEmotion {
  return value === "happy" || value === "sad" || value === "shy" || value === "confused" || value === "sleepy" || value === "neutral"
}

function isAiPetEmotionIntensity(value: unknown): value is AiPetEmotionIntensity {
  return value === "low" || value === "medium" || value === "high"
}

function isPetActionInterruptPolicy(value: unknown): value is PetActionInterruptPolicy {
  return value === "never" || value === "if-idle" || value === "if-lower-priority"
}

function parseNativePetActionSuggestion(value: unknown): AiTextStreamPetActionSuggestion | undefined {
  if (!isRecord(value)) {
    return undefined
  }

  const suggestion: AiTextStreamPetActionSuggestion = {}

  if (typeof value.actionToken === "string") {
    suggestion.actionToken = value.actionToken
  }

  if (isAiPetEmotion(value.emotion)) {
    suggestion.emotion = value.emotion
  }

  if (isAiPetEmotionIntensity(value.intensity)) {
    suggestion.intensity = value.intensity
  }

  if (typeof value.durationHintMs === "number") {
    suggestion.durationHintMs = value.durationHintMs
  }

  if (isPetActionInterruptPolicy(value.interruptPolicy)) {
    suggestion.interruptPolicy = value.interruptPolicy
  }

  if (isAiPetEmotion(value.fallbackEmotion)) {
    suggestion.fallbackEmotion = value.fallbackEmotion
  }

  if (typeof value.confidence === "number") {
    suggestion.confidence = value.confidence
  }

  return Object.keys(suggestion).length > 0 ? suggestion : undefined
}

async function* streamNativeChatResponse(response: unknown): AsyncGenerator<AiTextStreamChunk> {
  if (typeof response === "string") {
    yield response
    return
  }

  if (!isRecord(response)) {
    return
  }

  if (typeof response.text === "string" && response.text.length > 0) {
    yield response.text
  }

  if (!Array.isArray(response.petActionSuggestions)) {
    return
  }

  for (const item of response.petActionSuggestions) {
    const intent = parseNativePetActionSuggestion(item)
    if (!intent) {
      continue
    }

    yield {
      type: "pet-action-suggestion",
      intent,
    }
  }
}

export function createTauriAiTextStreamRunner(
  input: CreateTauriAiTextStreamRunnerInput = {},
): AiTextStreamRunner {
  const invoke = input.invoke ?? ((command, args) => tauriInvoke(command, args))
  const fallbackRunner = input.fallbackRunner ?? createDefaultAiSdkTextStreamRunner()

  const runner: AiTextStreamRunner = async function* runTauriTextStream(request) {
    const route = resolveAiModelRoute({
      providerId: request.providerId,
      modelId: request.modelId,
      apiFormat: request.apiFormat,
      model: request.model,
    })

    if (!route.usesNativeCredentialBoundary) {
      yield* fallbackRunner(request)
      return
    }

    try {
      const response = await invoke(AI_TAURI_TEXT_CHAT_COMMAND, createTauriTextChatCommandArgs(request))
      yield* streamNativeChatResponse(response)
    } catch (error) {
      if (isAiChatErrorKind(error)) {
        throw new AiTextStreamError(error)
      }

      throw new AiTextStreamError("provider-unavailable")
    }
  }

  runner.usesNativeCredentialBoundary = true
  return runner
}
