export type AiChatErrorKind =
  | "missing-credential"
  | "invalid-credential"
  | "provider-unavailable"
  | "model-unavailable"
  | "rate-limited"
  | "request-timeout"
  | "unsupported-capability"
  | "unknown"

export type AiPetEmotion = "happy" | "sad" | "shy" | "confused" | "sleepy" | "neutral"
export type AiPetEmotionIntensity = "low" | "medium" | "high"
export type AiPetEmotionReason = "user-message" | "assistant-reply" | "provider-error"

export type AiChatStartedEvent = {
  type: "chat-started"
  conversationId: string
  messageId: string
  suiteId: string
  providerId: string
  modelId: string
}

export type AiChatTextDeltaEvent = {
  type: "chat-text-delta"
  conversationId: string
  messageId: string
  delta: string
}

export type AiChatCompletedEvent = {
  type: "chat-completed"
  conversationId: string
  messageId: string
}

export type AiChatFailedEvent = {
  type: "chat-failed"
  conversationId: string
  error: AiChatErrorKind
  recoverable: boolean
}

export type AiPetEmotionSuggestedEvent = {
  type: "pet-emotion-suggested"
  conversationId: string
  emotion: AiPetEmotion
  intensity: AiPetEmotionIntensity
  reason: AiPetEmotionReason
}

export type AiChatEvent =
  | AiChatStartedEvent
  | AiChatTextDeltaEvent
  | AiChatCompletedEvent
  | AiChatFailedEvent
  | AiPetEmotionSuggestedEvent

export type CreateChatStartedInput = Omit<AiChatStartedEvent, "type">
export type CreateChatTextDeltaInput = Omit<AiChatTextDeltaEvent, "type">
export type CreateChatCompletedInput = Omit<AiChatCompletedEvent, "type">
export type CreateChatFailedInput = Omit<AiChatFailedEvent, "type" | "recoverable"> & {
  recoverable?: boolean
}
export type CreatePetEmotionSuggestedInput = Omit<AiPetEmotionSuggestedEvent, "type">

const DEFAULT_RECOVERABLE_ERRORS: ReadonlySet<AiChatErrorKind> = new Set([
  "missing-credential",
  "provider-unavailable",
  "model-unavailable",
  "rate-limited",
  "request-timeout",
  "unknown",
])

export function createChatStartedEvent(input: CreateChatStartedInput): AiChatStartedEvent {
  return {
    type: "chat-started",
    ...input,
  }
}

export function createChatTextDeltaEvent(input: CreateChatTextDeltaInput): AiChatTextDeltaEvent {
  return {
    type: "chat-text-delta",
    ...input,
  }
}

export function createChatCompletedEvent(input: CreateChatCompletedInput): AiChatCompletedEvent {
  return {
    type: "chat-completed",
    ...input,
  }
}

export function createChatFailedEvent(input: CreateChatFailedInput): AiChatFailedEvent {
  return {
    type: "chat-failed",
    conversationId: input.conversationId,
    error: input.error,
    recoverable: input.recoverable ?? DEFAULT_RECOVERABLE_ERRORS.has(input.error),
  }
}

export function createPetEmotionSuggestedEvent(
  input: CreatePetEmotionSuggestedInput,
): AiPetEmotionSuggestedEvent {
  return {
    type: "pet-emotion-suggested",
    ...input,
  }
}
