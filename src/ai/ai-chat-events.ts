export type AiChatErrorKind =
  | "missing-credential"
  | "invalid-credential"
  | "provider-unavailable"
  | "model-unavailable"
  | "rate-limited"
  | "request-timeout"
  | "unsupported-capability"
  | "unknown"

export type AiChatFailureStage = "credential" | "request-build" | "chat-request" | "stream-parse"

export type AiChatFailureDiagnosticSummary = {
  providerId: string
  modelId: string
  apiFormat?: string
  endpointKind?: string
  baseURLOrigin?: string
  credentialSource?: string
  statusCode?: number
  errorKind: AiChatErrorKind
  failureStage: AiChatFailureStage
}

export type AiPetEmotion = "happy" | "sad" | "shy" | "confused" | "sleepy" | "neutral"
export type AiPetEmotionIntensity = "low" | "medium" | "high"
export type AiPetEmotionReason = "user-message" | "assistant-reply" | "provider-error"

export type PetActionIntentSource = "llm-tool-call" | "assistant-emoji" | "structured-output" | "classifier" | "mcp" | "local-rule"
export type PetActionIntentReason = "user-message" | "assistant-reply" | "provider-error" | "external-agent" | "local-context"
export type PetActionInterruptPolicy = "never" | "if-idle" | "if-lower-priority"

export type PetActionIntent = {
  schemaVersion: 1
  conversationId: string
  suiteId: string
  source: PetActionIntentSource
  reason: PetActionIntentReason
  actionToken?: string
  emotion?: AiPetEmotion
  intensity?: AiPetEmotionIntensity
  durationHintMs?: number
  interruptPolicy?: PetActionInterruptPolicy
  fallbackEmotion?: AiPetEmotion
  confidence?: number
}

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

export type AiChatCancelledEvent = {
  type: "chat-cancelled"
  conversationId: string
  messageId: string
}

export type AiChatFailedEvent = {
  type: "chat-failed"
  conversationId: string
  messageId?: string
  error: AiChatErrorKind
  recoverable: boolean
  providerId?: string
  modelId?: string
  apiFormat?: string
  diagnosticSummary?: AiChatFailureDiagnosticSummary
}

export type AiPetEmotionSuggestedEvent = {
  type: "pet-emotion-suggested"
  conversationId: string
  emotion: AiPetEmotion
  intensity: AiPetEmotionIntensity
  reason: AiPetEmotionReason
}

export type AiPetActionSuggestedEvent = {
  type: "pet-action-suggested"
  conversationId: string
  intent: PetActionIntent
}

export type AiChatEvent =
  | AiChatStartedEvent
  | AiChatTextDeltaEvent
  | AiChatCompletedEvent
  | AiChatCancelledEvent
  | AiChatFailedEvent
  | AiPetEmotionSuggestedEvent
  | AiPetActionSuggestedEvent

export type CreateChatStartedInput = Omit<AiChatStartedEvent, "type">
export type CreateChatTextDeltaInput = Omit<AiChatTextDeltaEvent, "type">
export type CreateChatCompletedInput = Omit<AiChatCompletedEvent, "type">
export type CreateChatFailedInput = Omit<AiChatFailedEvent, "type" | "recoverable"> & {
  recoverable?: boolean
}
export type CreatePetEmotionSuggestedInput = Omit<AiPetEmotionSuggestedEvent, "type">
export type CreatePetActionSuggestedInput = Omit<AiPetActionSuggestedEvent, "type">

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

export function createChatCancelledEvent(input: Omit<AiChatCancelledEvent, "type">): AiChatCancelledEvent {
  return { type: "chat-cancelled", ...input }
}

export function createChatFailedEvent(input: CreateChatFailedInput): AiChatFailedEvent {
  const event: AiChatFailedEvent = {
    type: "chat-failed",
    conversationId: input.conversationId,
    error: input.error,
    recoverable: input.recoverable ?? DEFAULT_RECOVERABLE_ERRORS.has(input.error),
  }

  if (input.messageId !== undefined) {
    event.messageId = input.messageId
  }
  if (input.providerId !== undefined) {
    event.providerId = input.providerId
  }
  if (input.modelId !== undefined) {
    event.modelId = input.modelId
  }
  if (input.apiFormat !== undefined) {
    event.apiFormat = input.apiFormat
  }
  if (input.diagnosticSummary !== undefined) {
    event.diagnosticSummary = input.diagnosticSummary
  }

  return event
}

export function createPetEmotionSuggestedEvent(
  input: CreatePetEmotionSuggestedInput,
): AiPetEmotionSuggestedEvent {
  return {
    type: "pet-emotion-suggested",
    ...input,
  }
}

export function createPetActionSuggestedEvent(
  input: CreatePetActionSuggestedInput,
): AiPetActionSuggestedEvent {
  return {
    type: "pet-action-suggested",
    ...input,
  }
}
