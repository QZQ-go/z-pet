export type AiChatErrorKind =
  | "missing-credential"
  | "missing-base-url"
  | "invalid-credential"
  | "provider-unavailable"
  | "model-unavailable"
  | "rate-limited"
  | "request-timeout"
  | "unsupported-capability"
  | "context-over-limit"
  | "pi-node-missing"
  | "pi-node-invalid"
  | "pi-node-version"
  | "pi-runtime-invalid"
  | "pi-config-invalid"
  | "unknown"

const AI_CHAT_ERROR_KINDS: Record<AiChatErrorKind, true> = {
  "missing-credential": true,
  "missing-base-url": true,
  "invalid-credential": true,
  "provider-unavailable": true,
  "model-unavailable": true,
  "rate-limited": true,
  "request-timeout": true,
  "unsupported-capability": true,
  "context-over-limit": true,
  "pi-node-missing": true,
  "pi-node-invalid": true,
  "pi-node-version": true,
  "pi-runtime-invalid": true,
  "pi-config-invalid": true,
  unknown: true,
}

export function isAiChatErrorKind(value: unknown): value is AiChatErrorKind {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(AI_CHAT_ERROR_KINDS, value)
}

export type AiChatFailureStage =
  | "credential"
  | "request-build"
  | "chat-request"
  | "stream-parse"
  | "worker-start"
  | "worker-protocol"
  | "worker-execution"
  | "channel"
  | "persistence"

export type AiChatFailureDiagnosticSummary = {
  providerId: string
  modelId: string
  apiFormat?: string
  endpointKind?: string
  baseURLOrigin?: string
  credentialSource?: string
  statusCode?: number
  /** Per-attempt native ID; retries of the same message get a new ID. */
  requestId?: string
  /** Bounded internal error code, independent of the user-facing error category. */
  causeCode?: string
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

export type AiChatTurnIdentity = { turnId?: string }
export type AiChatTurnPhase = "idle" | "starting" | "streaming" | "stopping" | "completed" | "failed" | "cancelled"
export type AiChatCancellationReason = "user-stop" | "session-switch" | "suite-switch" | "superseded" | "disposed"

export type AiChatStartedEvent = AiChatTurnIdentity & {
  type: "chat-started"
  conversationId: string
  messageId: string
  suiteId: string
  providerId: string
  modelId: string
}

export type AiChatTextDeltaEvent = AiChatTurnIdentity & {
  type: "chat-text-delta"
  conversationId: string
  messageId: string
  delta: string
}

export type AiChatExecutionCategory = "work"
export type AiChatExecutionOutcome = "succeeded" | "failed" | "cancelled"

export type AiChatExecutionStartedEvent = AiChatTurnIdentity & {
  type: "chat-execution-started"
  conversationId: string
  messageId: string
  executionId: string
  category: AiChatExecutionCategory
}

export type AiChatExecutionEndedEvent = AiChatTurnIdentity & {
  type: "chat-execution-ended"
  conversationId: string
  messageId: string
  executionId: string
  category: AiChatExecutionCategory
  outcome: AiChatExecutionOutcome
}

export type AiChatCompletedEvent = AiChatTurnIdentity & {
  type: "chat-completed"
  conversationId: string
  messageId: string
}

export type AiChatCancelledEvent = AiChatTurnIdentity & {
  type: "chat-cancelled"
  conversationId: string
  messageId: string
  reason?: AiChatCancellationReason
}

export type AiChatFailedEvent = AiChatTurnIdentity & {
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

export type AiPetEmotionSuggestedEvent = AiChatTurnIdentity & {
  type: "pet-emotion-suggested"
  conversationId: string
  emotion: AiPetEmotion
  intensity: AiPetEmotionIntensity
  reason: AiPetEmotionReason
}

export type AiPetActionSuggestedEvent = AiChatTurnIdentity & {
  type: "pet-action-suggested"
  conversationId: string
  messageId?: string
  intent: PetActionIntent
}

export type AiChatEvent =
  | AiChatStartedEvent
  | AiChatTextDeltaEvent
  | AiChatExecutionStartedEvent
  | AiChatExecutionEndedEvent
  | AiChatCompletedEvent
  | AiChatCancelledEvent
  | AiChatFailedEvent
  | AiPetEmotionSuggestedEvent
  | AiPetActionSuggestedEvent

export function isAiChatTerminalPhase(phase: AiChatTurnPhase): boolean {
  return phase === "completed" || phase === "failed" || phase === "cancelled"
}

export function isAiChatTerminalEvent(event: AiChatEvent): boolean {
  return event.type === "chat-completed" || event.type === "chat-failed" || event.type === "chat-cancelled"
}

export function transitionAiChatTurnPhase(phase: AiChatTurnPhase, event: AiChatEvent): AiChatTurnPhase {
  if (isAiChatTerminalPhase(phase)) return phase
  if (event.type === "chat-cancelled") return "cancelled"
  if (phase === "stopping") return phase
  if (event.type === "chat-completed") return "completed"
  if (event.type === "chat-failed") return "failed"
  if (event.type === "chat-text-delta" && event.delta.length) return "streaming"
  if (event.type === "chat-started" && phase === "idle") return "starting"
  return phase
}

export type CreateChatStartedInput = Omit<AiChatStartedEvent, "type">
export type CreateChatTextDeltaInput = Omit<AiChatTextDeltaEvent, "type">
export type CreateChatExecutionStartedInput = Omit<AiChatExecutionStartedEvent, "type">
export type CreateChatExecutionEndedInput = Omit<AiChatExecutionEndedEvent, "type">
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
  "context-over-limit",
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

export function createChatExecutionStartedEvent(
  input: CreateChatExecutionStartedInput,
): AiChatExecutionStartedEvent {
  return { type: "chat-execution-started", ...input }
}

export function createChatExecutionEndedEvent(
  input: CreateChatExecutionEndedInput,
): AiChatExecutionEndedEvent {
  return { type: "chat-execution-ended", ...input }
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
  if (input.turnId !== undefined) {
    event.turnId = input.turnId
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
