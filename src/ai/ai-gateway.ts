import {
  type AiChatEvent,
  createChatCompletedEvent,
  createChatFailedEvent,
  createChatStartedEvent,
  createChatTextDeltaEvent,
} from "./ai-chat-events"
import type { AiCredentialResult } from "./ai-credential-boundary"
import type { AiTextStreamProviderId } from "./ai-provider-registry"

export type AiTextOnlyChatMessage = {
  role: "system" | "user" | "assistant"
  content: string
}

export type AiTextStreamRequest = {
  providerId: AiTextStreamProviderId
  modelId: string
  apiKey: string
  baseURL?: string
  messages: readonly AiTextOnlyChatMessage[]
}

export type AiTextStreamRunner = (request: AiTextStreamRequest) => AsyncIterable<string>

export type StreamAiTextChatInput = {
  conversationId: string
  messageId: string
  suiteId: string
  providerId: AiTextStreamProviderId
  modelId: string
  baseURL?: string
  credential: AiCredentialResult
  messages: readonly AiTextOnlyChatMessage[]
}

export async function* streamAiTextChat(
  input: StreamAiTextChatInput,
  runTextStream: AiTextStreamRunner,
): AsyncGenerator<AiChatEvent> {
  yield createChatStartedEvent({
    conversationId: input.conversationId,
    messageId: input.messageId,
    suiteId: input.suiteId,
    providerId: input.providerId,
    modelId: input.modelId,
  })

  if (input.credential.status === "missing") {
    yield createChatFailedEvent({
      conversationId: input.conversationId,
      error: input.credential.error,
    })
    return
  }

  try {
    const textStream = runTextStream({
      providerId: input.providerId,
      modelId: input.modelId,
      apiKey: input.credential.key,
      baseURL: input.baseURL,
      messages: input.messages,
    })

    for await (const delta of textStream) {
      yield createChatTextDeltaEvent({
        conversationId: input.conversationId,
        messageId: input.messageId,
        delta,
      })
    }
  } catch {
    yield createChatFailedEvent({
      conversationId: input.conversationId,
      error: "provider-unavailable",
    })
    return
  }

  yield createChatCompletedEvent({
    conversationId: input.conversationId,
    messageId: input.messageId,
  })
}
