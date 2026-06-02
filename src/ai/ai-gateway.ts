import type {
  AiChatErrorKind,
  AiChatEvent,
  PetActionIntent,
} from "./ai-chat-events"
import {
  createChatCompletedEvent,
  createChatFailedEvent,
  createChatStartedEvent,
  createChatTextDeltaEvent,
  createPetActionSuggestedEvent,
} from "./ai-chat-events"
import type { AiCredentialResult } from "./ai-credential-boundary"
import type { AiCredentialRef } from "./ai-credential-store"
import { resolveAiModelRoute } from "./ai-model-routing"
import type { AiApiFormat, AiModelRouteModelMetadata } from "./ai-model-routing"
import { AI_PET_ACTION_TOOL_CALLS_ENABLED } from "./ai-pet-action-tool-call-policy"
import type { AiTextStreamProviderId } from "./ai-provider-registry"
import { createEmojiEmotionPetActionIntent, extractEmojiEmotionSignal } from "./emoji-emotion-router"

export type AiTextOnlyChatMessage = {
  role: "system" | "user" | "assistant"
  content: string
}

export type AiChatMessagePart =
  | { type: "text"; text: string }
  | {
      type: "image"
      attachmentId: string
      mediaType: "image/png" | "image/jpeg" | "image/webp"
      name: string
      sizeBytes: number
      width?: number
      height?: number
      dataUrl?: string
    }

export type AiChatMessage = {
  role: "system" | "user" | "assistant"
  content?: string
  parts: readonly AiChatMessagePart[]
}

export type AiChatStreamMessage = AiTextOnlyChatMessage | AiChatMessage

export type AiTextStreamRequest = {
  providerId: AiTextStreamProviderId
  modelId: string
  apiFormat?: AiApiFormat
  model?: AiModelRouteModelMetadata | null
  credentialRef?: AiCredentialRef
  apiKey?: string
  baseURL?: string
  messages: readonly AiChatStreamMessage[]
}

export type AiTextStreamPetActionSuggestion = Pick<
  PetActionIntent,
  "actionToken" | "emotion" | "intensity" | "durationHintMs" | "interruptPolicy" | "fallbackEmotion" | "confidence"
>

export type AiTextStreamChunk = string | {
  type: "pet-action-suggestion"
  intent: AiTextStreamPetActionSuggestion
}

export type AiTextStreamRunner = ((request: AiTextStreamRequest) => AsyncIterable<AiTextStreamChunk>) & {
  usesNativeCredentialBoundary?: boolean
}

export class AiTextStreamError extends Error {
  readonly chatErrorKind: AiChatErrorKind

  constructor(chatErrorKind: AiChatErrorKind) {
    super(chatErrorKind)
    this.chatErrorKind = chatErrorKind
  }
}

const DEFAULT_TOOL_ONLY_PET_ACTION_ACKNOWLEDGEMENT = "好呀，我摆出了开心表情～"

function getPetActionDisplayName(actionToken: string | undefined): string | undefined {
  if (actionToken === "expression") {
    return "星星眼表情"
  }

  if (actionToken === "expression-singing") {
    return "唱歌表情"
  }

  if (actionToken === "expression-crying") {
    return "大哭表情"
  }

  if (actionToken === "expression-angry") {
    return "生气表情"
  }

  if (actionToken === "expression-happy") {
    return "开心表情"
  }

  if (actionToken === "expression-sleepy") {
    return "困倦表情"
  }

  if (actionToken === "expression-smug") {
    return "得意表情"
  }

  if (actionToken === "expression-confused") {
    return "疑惑表情"
  }

  if (actionToken === "feedback-shy") {
    return "害羞反应"
  }

  if (actionToken === "feedback-head-pat") {
    return "摸头反应"
  }

  if (actionToken === "rest-phone") {
    return "玩手机休息动作"
  }

  if (actionToken === "rest-tiptoe") {
    return "踮脚休息动作"
  }

  if (actionToken === "rest-popsicle") {
    return "吃冰棍休息动作"
  }

  if (actionToken === "rest-looking") {
    return "张望休息动作"
  }

  return undefined
}

function createToolOnlyPetActionAcknowledgement(intent: PetActionIntent | undefined): string {
  const actionName = getPetActionDisplayName(intent?.actionToken)

  if (!actionName) {
    return DEFAULT_TOOL_ONLY_PET_ACTION_ACKNOWLEDGEMENT
  }

  return `好呀，我摆出了${actionName}～`
}

function getProviderChatErrorKind(error: unknown): AiChatErrorKind | undefined {
  if (error instanceof AiTextStreamError) {
    return error.chatErrorKind
  }

  return undefined
}

function getProviderErrorStatusCode(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null || !("statusCode" in error)) {
    return undefined
  }

  const statusCode = error.statusCode
  return typeof statusCode === "number" ? statusCode : undefined
}

function mapProviderErrorToChatError(error: unknown): AiChatErrorKind {
  const chatErrorKind = getProviderChatErrorKind(error)
  if (chatErrorKind) {
    return chatErrorKind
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

function createPetActionIntentFromStreamSuggestion(
  suggestion: AiTextStreamPetActionSuggestion,
  input: Pick<StreamAiTextChatInput, "conversationId" | "suiteId">,
): PetActionIntent {
  const intent: PetActionIntent = {
    schemaVersion: 1,
    conversationId: input.conversationId,
    suiteId: input.suiteId,
    source: "llm-tool-call",
    reason: "assistant-reply",
  }

  if (suggestion.actionToken !== undefined) {
    intent.actionToken = suggestion.actionToken
  }

  if (suggestion.emotion !== undefined) {
    intent.emotion = suggestion.emotion
  }

  if (suggestion.intensity !== undefined) {
    intent.intensity = suggestion.intensity
  }

  if (suggestion.durationHintMs !== undefined) {
    intent.durationHintMs = suggestion.durationHintMs
  }

  if (suggestion.interruptPolicy !== undefined) {
    intent.interruptPolicy = suggestion.interruptPolicy
  }

  if (suggestion.fallbackEmotion !== undefined) {
    intent.fallbackEmotion = suggestion.fallbackEmotion
  }

  if (suggestion.confidence !== undefined) {
    intent.confidence = suggestion.confidence
  }

  return intent
}

export type StreamAiTextChatInput = {
  conversationId: string
  messageId: string
  suiteId: string
  providerId: AiTextStreamProviderId
  modelId: string
  apiFormat?: AiApiFormat
  model?: AiModelRouteModelMetadata | null
  baseURL?: string
  credentialRef?: AiCredentialRef
  credential: AiCredentialResult
  messages: readonly AiChatStreamMessage[]
}

function isAiChatMessage(message: AiChatStreamMessage): message is AiChatMessage {
  return Array.isArray((message as AiChatMessage).parts)
}

export function getAiChatMessageTextContent(message: AiChatStreamMessage): string {
  if (typeof message.content === "string") {
    return message.content
  }

  if (!isAiChatMessage(message)) {
    return ""
  }

  return message.parts
    .filter((part): part is Extract<AiChatMessagePart, { type: "text" }> => part.type === "text")
    .map((part) => part.text)
    .join("")
}

export function toAiTextOnlyChatMessages(messages: readonly AiChatStreamMessage[]): AiTextOnlyChatMessage[] {
  return messages.map((message) => ({
    role: message.role,
    content: getAiChatMessageTextContent(message),
  }))
}

function hasImageParts(messages: readonly AiChatStreamMessage[]): boolean {
  return messages.some((message) => isAiChatMessage(message) && message.parts.some((part) => part.type === "image"))
}

function hasInvalidImageParts(messages: readonly AiChatStreamMessage[]): boolean {
  for (const message of messages) {
    if (!isAiChatMessage(message)) {
      continue
    }

    for (const part of message.parts) {
      if (part.type !== "image") {
        continue
      }

      if (
        !part.attachmentId.trim()
        || !part.name.trim()
        || part.sizeBytes <= 0
        || !part.dataUrl
        || !part.dataUrl.startsWith(`data:${part.mediaType};base64,`)
      ) {
        return true
      }
    }
  }

  return false
}

export async function* streamAiTextChat(
  input: StreamAiTextChatInput,
  runTextStream: AiTextStreamRunner,
): AsyncGenerator<AiChatEvent> {
  const route = resolveAiModelRoute({
    providerId: input.providerId,
    modelId: input.modelId,
    apiFormat: input.apiFormat,
    model: input.model,
  })

  function createFailedEvent(error: AiChatErrorKind): AiChatEvent {
    return createChatFailedEvent({
      conversationId: input.conversationId,
      messageId: input.messageId,
      error,
      providerId: route.providerId,
      modelId: route.modelId,
      apiFormat: route.apiFormat,
    })
  }

  yield createChatStartedEvent({
    conversationId: input.conversationId,
    messageId: input.messageId,
    suiteId: input.suiteId,
    providerId: input.providerId,
    modelId: input.modelId,
  })

  const isNativeOpenAiCompatibleCredentialBoundary =
    runTextStream.usesNativeCredentialBoundary && route.usesNativeCredentialBoundary

  if (input.credential.status === "missing" && !isNativeOpenAiCompatibleCredentialBoundary) {
    yield createFailedEvent(input.credential.error)
    return
  }

  try {
    const route = resolveAiModelRoute({
      providerId: input.providerId,
      modelId: input.modelId,
      apiFormat: input.apiFormat,
      model: input.model,
    })
    const includesImages = hasImageParts(input.messages)
    if (includesImages && (!route.vision || hasInvalidImageParts(input.messages))) {
      yield createChatFailedEvent({
        conversationId: input.conversationId,
        error: "unsupported-capability",
        recoverable: true,
      })
      return
    }

    const request: AiTextStreamRequest = {
      providerId: input.providerId,
      modelId: input.modelId,
      apiFormat: input.apiFormat,
      model: input.model,
      credentialRef: input.credentialRef,
      baseURL: input.baseURL,
      messages: input.messages,
    }

    if (input.credential.status === "available" && !isNativeOpenAiCompatibleCredentialBoundary) {
      request.apiKey = input.credential.key
    }

    const textStream = runTextStream(request)

    let hasTextDelta = false
    let hasPetActionSuggestion = false
    let firstPetActionIntent: PetActionIntent | undefined
    let assistantReplyText = ""
    for await (const chunk of textStream) {
      if (typeof chunk !== "string") {
        if (chunk.type === "pet-action-suggestion") {
          if (!AI_PET_ACTION_TOOL_CALLS_ENABLED) {
            continue
          }

          hasPetActionSuggestion = true
          const intent = createPetActionIntentFromStreamSuggestion(chunk.intent, input)
          firstPetActionIntent ??= intent
          yield createPetActionSuggestedEvent({
            conversationId: input.conversationId,
            intent,
          })
        }
        continue
      }

      const delta = chunk
      if (delta.trim().length === 0) {
        continue
      }

      hasTextDelta = true
      assistantReplyText += delta
      yield createChatTextDeltaEvent({
        conversationId: input.conversationId,
        messageId: input.messageId,
        delta,
      })
    }

    if (!hasTextDelta && !hasPetActionSuggestion) {
      yield createFailedEvent("unknown")
      return
    }

    if (!hasTextDelta && hasPetActionSuggestion) {
      hasTextDelta = true
      const assistantReply = createToolOnlyPetActionAcknowledgement(firstPetActionIntent)
      assistantReplyText = assistantReply
      yield createChatTextDeltaEvent({
        conversationId: input.conversationId,
        messageId: input.messageId,
        delta: assistantReply,
      })
    }

    const emojiEmotionSignal = extractEmojiEmotionSignal(assistantReplyText)
    if (emojiEmotionSignal) {
      yield createPetActionSuggestedEvent({
        conversationId: input.conversationId,
        intent: createEmojiEmotionPetActionIntent(emojiEmotionSignal, {
          conversationId: input.conversationId,
          suiteId: input.suiteId,
        }),
      })
    }

  } catch (error) {
    yield createFailedEvent(mapProviderErrorToChatError(error))
    return
  }

  yield createChatCompletedEvent({
    conversationId: input.conversationId,
    messageId: input.messageId,
  })
}
