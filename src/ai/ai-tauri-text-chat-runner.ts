import { invoke as tauriInvoke } from "@tauri-apps/api/core"

import type { AiChatErrorKind } from "./ai-chat-events"
import { AiTextStreamError, type AiTextStreamRequest, type AiTextStreamRunner } from "./ai-gateway"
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
  baseURL?: string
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
  return {
    providerId: request.providerId,
    modelId: request.modelId,
    baseURL: request.baseURL,
    messages: request.messages,
  }
}

export function createTauriAiTextStreamRunner(
  input: CreateTauriAiTextStreamRunnerInput = {},
): AiTextStreamRunner {
  const invoke = input.invoke ?? ((command, args) => tauriInvoke(command, args))
  const fallbackRunner = input.fallbackRunner ?? createDefaultAiSdkTextStreamRunner()

  const runner: AiTextStreamRunner = async function* runTauriTextStream(request) {
    if (request.providerId !== "openai-compatible") {
      yield* fallbackRunner(request)
      return
    }

    try {
      const response = await invoke(AI_TAURI_TEXT_CHAT_COMMAND, createTauriTextChatCommandArgs(request))
      if (typeof response === "string") {
        yield response
      }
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
