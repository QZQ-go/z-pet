import type {
  AiChatErrorKind,
  AiChatEvent,
  AiPetEmotion,
  AiPetEmotionIntensity,
  PetActionIntent,
} from "./ai-chat-events"
import {
  createChatCompletedEvent,
  createChatFailedEvent,
  createChatStartedEvent,
  createChatTextDeltaEvent,
  createPetActionSuggestedEvent,
  createPetEmotionSuggestedEvent,
} from "./ai-chat-events"
import type { AiCredentialResult } from "./ai-credential-boundary"
import { resolveAiModelRoute } from "./ai-model-routing"
import type { AiTextStreamProviderId } from "./ai-provider-registry"

export type AiTextOnlyChatMessage = {
  role: "system" | "user" | "assistant"
  content: string
}

export type AiTextStreamRequest = {
  providerId: AiTextStreamProviderId
  modelId: string
  apiKey?: string
  baseURL?: string
  messages: readonly AiTextOnlyChatMessage[]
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

function suggestPetEmotionFromAssistantReply(
  reply: string,
): { emotion: AiPetEmotion; intensity: AiPetEmotionIntensity } | undefined {
  const normalizedReply = reply.toLowerCase()

  if (/开心|高兴|谢谢|太好|真好|喜欢/.test(reply) || /happy|thanks|thank you|glad|great|awesome/.test(normalizedReply)) {
    return { emotion: "happy", intensity: "medium" }
  }

  if (/抱歉|难过|伤心|委屈/.test(reply) || /sorry|sad|upset/.test(normalizedReply)) {
    return { emotion: "sad", intensity: "low" }
  }

  if (/害羞|不好意思/.test(reply) || /shy|blush/.test(normalizedReply)) {
    return { emotion: "shy", intensity: "low" }
  }

  if (/困了|想睡|休息/.test(reply) || /sleepy|tired/.test(normalizedReply)) {
    return { emotion: "sleepy", intensity: "low" }
  }

  if (/不确定|困惑|没明白/.test(reply) || /confused|not sure/.test(normalizedReply)) {
    return { emotion: "confused", intensity: "low" }
  }

  return undefined
}

function suggestPetActionIntentFromAssistantReply(
  reply: string,
  input: Pick<StreamAiTextChatInput, "conversationId" | "suiteId">,
): PetActionIntent | undefined {
  const normalizedReply = reply.toLowerCase()

  if (/星星眼|表情动作|播放.*动作|做.*动作|开心挥手|挥手|蹦跶|跳舞/.test(reply) || /play.*action|pet action|happy action|wave|dance/.test(normalizedReply)) {
    return {
      schemaVersion: 1,
      conversationId: input.conversationId,
      suiteId: input.suiteId,
      source: "classifier",
      reason: "assistant-reply",
      actionToken: "expression",
      emotion: "happy",
      intensity: "medium",
      fallbackEmotion: "happy",
      confidence: 0.7,
    }
  }

  if (/害羞|不好意思/.test(reply) || /shy|blush/.test(normalizedReply)) {
    return {
      schemaVersion: 1,
      conversationId: input.conversationId,
      suiteId: input.suiteId,
      source: "classifier",
      reason: "assistant-reply",
      actionToken: "feedback-shy",
      emotion: "shy",
      intensity: "low",
      fallbackEmotion: "shy",
      confidence: 0.7,
    }
  }

  if (/摸摸头|摸头|拍拍头/.test(reply) || /head pat|pat my head/.test(normalizedReply)) {
    return {
      schemaVersion: 1,
      conversationId: input.conversationId,
      suiteId: input.suiteId,
      source: "classifier",
      reason: "assistant-reply",
      actionToken: "feedback-head-pat",
      emotion: "happy",
      intensity: "low",
      fallbackEmotion: "happy",
      confidence: 0.7,
    }
  }

  return undefined
}

function getLatestUserMessage(messages: readonly AiTextOnlyChatMessage[]): string | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]

    if (message?.role === "user") {
      return message.content
    }
  }

  return undefined
}

function isExplicitPetActionRequest(message: string | undefined): boolean {
  if (!message) {
    return false
  }

  const normalizedMessage = message.toLowerCase()

  return (
    /播放|展示|表演|做.*动作|动作|表情|摸摸头|摸头|拍拍头|害羞一下|唱歌|哭一下|生气一下|星星眼/.test(message)
    || /play|show|perform|do.*action|pet action|expression|reaction|head pat|pat my head|sing|cry|angry|starry eyes/.test(normalizedMessage)
  )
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

  const isNativeOpenAiCompatibleCredentialBoundary =
    runTextStream.usesNativeCredentialBoundary && resolveAiModelRoute(input.providerId, input.modelId).usesNativeCredentialBoundary

  if (input.credential.status === "missing" && !isNativeOpenAiCompatibleCredentialBoundary) {
    yield createChatFailedEvent({
      conversationId: input.conversationId,
      error: input.credential.error,
    })
    return
  }

  try {
    const request: AiTextStreamRequest = {
      providerId: input.providerId,
      modelId: input.modelId,
      baseURL: input.baseURL,
      messages: input.messages,
    }

    if (input.credential.status === "available" && !isNativeOpenAiCompatibleCredentialBoundary) {
      request.apiKey = input.credential.key
    }

    const textStream = runTextStream(request)

    let hasTextDelta = false
    let assistantReply = ""
    let hasPetActionSuggestion = false
    let firstPetActionIntent: PetActionIntent | undefined
    for await (const chunk of textStream) {
      if (typeof chunk !== "string") {
        if (chunk.type === "pet-action-suggestion") {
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
      assistantReply += delta
      yield createChatTextDeltaEvent({
        conversationId: input.conversationId,
        messageId: input.messageId,
        delta,
      })
    }

    if (!hasTextDelta && !hasPetActionSuggestion) {
      yield createChatFailedEvent({
        conversationId: input.conversationId,
        error: "unknown",
      })
      return
    }

    if (!hasTextDelta && hasPetActionSuggestion) {
      hasTextDelta = true
      assistantReply = createToolOnlyPetActionAcknowledgement(firstPetActionIntent)
      yield createChatTextDeltaEvent({
        conversationId: input.conversationId,
        messageId: input.messageId,
        delta: assistantReply,
      })
    }

    const suggestedEmotion = suggestPetEmotionFromAssistantReply(assistantReply)
    if (suggestedEmotion) {
      yield createPetEmotionSuggestedEvent({
        conversationId: input.conversationId,
        emotion: suggestedEmotion.emotion,
        intensity: suggestedEmotion.intensity,
        reason: "assistant-reply",
      })
    }

    const suggestedActionIntent = hasPetActionSuggestion
      ? undefined
      : isExplicitPetActionRequest(getLatestUserMessage(input.messages))
        ? suggestPetActionIntentFromAssistantReply(assistantReply, input)
        : undefined
    if (suggestedActionIntent) {
      yield createPetActionSuggestedEvent({
        conversationId: input.conversationId,
        intent: suggestedActionIntent,
      })
    }
  } catch (error) {
    yield createChatFailedEvent({
      conversationId: input.conversationId,
      error: mapProviderErrorToChatError(error),
    })
    return
  }

  yield createChatCompletedEvent({
    conversationId: input.conversationId,
    messageId: input.messageId,
  })
}
