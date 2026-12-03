import { isAiChatAbortError, throwIfAiChatAborted, withAiChatCancellation } from "./ai-chat-cancellation"
import type {
  AiChatFailureDiagnosticSummary,
  AiChatErrorKind,
  AiChatEvent,
  PetActionIntent,
} from "./ai-chat-events"
import {
  createChatCancelledEvent,
  createChatCompletedEvent,
  createChatExecutionEndedEvent,
  createChatExecutionStartedEvent,
  createChatFailedEvent,
  createChatStartedEvent,
  createChatTextDeltaEvent,
  createPetActionSuggestedEvent,
} from "./ai-chat-events"
import type { AiCredentialResult } from "./ai-credential-boundary"
import type { AiCredentialRef } from "./ai-credential-store"
import type { AiServicePresetId } from "./ai-service-preset-catalog"
import { resolveAiModelRoute } from "./ai-model-routing"
import type { AiApiFormat, AiModelRouteModelMetadata } from "./ai-model-routing"
import { AI_PET_ACTION_TOOL_CALLS_ENABLED } from "./ai-pet-action-tool-call-policy"
import type { AiTextStreamProviderId } from "./ai-provider-registry"
import type { AiCredentialPolicy } from "./ai-service-preset-catalog"
import { createEmojiEmotionPetActionIntent, extractEmojiEmotionSignal } from "./emoji-emotion-router"
import { getPetActionCapabilityLabel } from "../suite/pet-action-capability-registry"
import type { AppendAiChatTraceInput } from "../chat/pet-chat-observability"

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
  /** Local pet identity for native assistant work; never derived from model output. */
  suiteId?: string
  providerId: AiTextStreamProviderId
  servicePresetId?: AiServicePresetId
  modelId: string
  apiFormat?: AiApiFormat
  model?: AiModelRouteModelMetadata | null
  credentialRef?: AiCredentialRef
  credentialPolicy?: AiCredentialPolicy
  apiKey?: string
  baseURL?: string
  disablePetActionTools?: boolean
  /** ZP-2026-0159 C：委托分析路线快照；见 StreamAiTextChatInput。 */
  skillsSnapshotId?: string
  imageAnalysisRoute?: AiImageAnalysisRouteSnapshot
  /**
   * ZP-2026-0089：SDK fallback 路线的请求级输出上限（AI SDK `maxOutputTokens`）。
   * SDK fallback 的连接测试用它限制默认 16 token 预算。普通聊天不设置，
   * 输出长度仍由 provider / 模型默认值决定。
   */
  maxOutputTokens?: number
  messages: readonly AiChatStreamMessage[]
  signal?: AbortSignal
  trace?: AiTextStreamRequestTraceContext
}

export type AiTextStreamRequestTraceContext = {
  traceId: string
  conversationId: string
  messageId: string
  appendTrace?: AiChatTraceAppender
}

export type AiTextStreamPetActionSuggestion = Pick<
  PetActionIntent,
  "actionToken" | "emotion" | "intensity" | "durationHintMs" | "interruptPolicy" | "fallbackEmotion" | "confidence"
>

export type AiTextStreamChunk =
  | string
  | {
      type: "pet-action-suggestion"
      intent: AiTextStreamPetActionSuggestion
      trustedSource?: "pi-pet-feedback"
    }
  | {
      type: "chat-execution-started"
      executionId: string
      category: "work"
    }
  | {
      type: "chat-execution-ended"
      executionId: string
      category: "work"
      outcome: "succeeded" | "failed" | "cancelled"
    }

export type AiTextStreamRunner = ((request: AiTextStreamRequest) => AsyncIterable<AiTextStreamChunk>) & {
  usesNativeCredentialBoundary?: boolean
}

export type AiChatTraceAppender = (input: AppendAiChatTraceInput) => void
export type AiTextStreamFailureSource = "native-runner" | "provider-response"

export class AiTextStreamError extends Error {
  readonly chatErrorKind: AiChatErrorKind
  readonly failureSource?: AiTextStreamFailureSource
  readonly diagnosticSummary?: AiChatFailureDiagnosticSummary

  constructor(
    chatErrorKind: AiChatErrorKind,
    failureSource?: AiTextStreamFailureSource,
    diagnosticSummary?: AiChatFailureDiagnosticSummary,
  ) {
    super(chatErrorKind)
    this.chatErrorKind = chatErrorKind
    this.failureSource = failureSource
    this.diagnosticSummary = diagnosticSummary
  }
}

const DEFAULT_TOOL_ONLY_PET_ACTION_ACKNOWLEDGEMENT = "好呀，我摆出了开心表情～"

function getPetActionDisplayName(actionToken: string | undefined): string | undefined {
  return getPetActionCapabilityLabel(actionToken)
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

function getTextStreamFailureSource(error: unknown): AiTextStreamFailureSource {
  if (error instanceof AiTextStreamError) {
    if (error.failureSource) return error.failureSource
    return error.chatErrorKind === "unknown" || error.chatErrorKind === "missing-credential" || error.chatErrorKind.startsWith("pi-")
      ? "native-runner" : "provider-response"
  }

  return getProviderErrorStatusCode(error) !== undefined ? "provider-response" : "native-runner"
}

function getTextStreamDiagnosticSummary(error: unknown): AiChatFailureDiagnosticSummary | undefined {
  if (error instanceof AiTextStreamError) {
    return error.diagnosticSummary
  }

  return undefined
}

function createTraceDiagnosticPayloadSummary(
  diagnosticSummary: AiChatFailureDiagnosticSummary | undefined,
): Record<string, string | number | undefined> {
  if (!diagnosticSummary) {
    return {}
  }

  return {
    diagnosticProviderId: diagnosticSummary.providerId,
    diagnosticModelId: diagnosticSummary.modelId,
    diagnosticApiFormat: diagnosticSummary.apiFormat,
    diagnosticEndpointKind: diagnosticSummary.endpointKind,
    diagnosticBaseURLOrigin: diagnosticSummary.baseURLOrigin,
    diagnosticCredentialSource: diagnosticSummary.credentialSource,
    diagnosticStatusCode: diagnosticSummary.statusCode,
    diagnosticFailureStage: diagnosticSummary.failureStage,
    requestId: diagnosticSummary.requestId,
    diagnosticCauseCode: diagnosticSummary.causeCode,
  }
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

  return statusCode !== undefined ? "provider-unavailable" : "unknown"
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
  servicePresetId?: AiServicePresetId
  modelId: string
  apiFormat?: AiApiFormat
  model?: AiModelRouteModelMetadata | null
  baseURL?: string
  credentialRef?: AiCredentialRef
  credentialPolicy?: AiCredentialPolicy
  credential: AiCredentialResult
  messages: readonly AiChatStreamMessage[]
  signal?: AbortSignal
  traceId?: string
  appendTrace?: AiChatTraceAppender
  /**
   * ZP-2026-0159 C：请求开始时解析的图像理解用途路线快照。原生侧把它
   * 冻结到 assistant 任务上，供 analyze_image 的无工具子请求使用；
   * 未配置时省略，模型不会看到该工具。
   */
  skillsSnapshotId?: string
  imageAnalysisRoute?: AiImageAnalysisRouteSnapshot
}

/**
 * ZP-2026-0159 C：委托分析模型的在途路线快照。字段与主聊天路线同源
 * （settings 配置投影），不携带凭据明文；原生侧自行解析凭据。
 */
export type AiImageAnalysisRouteSnapshot = {
  providerId: AiTextStreamProviderId
  modelId: string
  apiFormat?: AiApiFormat
  baseURL?: string
  credentialRef?: AiCredentialRef
  credentialPolicy?: AiCredentialPolicy
  servicePresetId?: AiServicePresetId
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

function summarizeMessages(messages: readonly AiChatStreamMessage[]): {
  visibleMessageCount: number
  userImagePartCount: number
  imageMediaTypes: string[]
  imageSizeBytes: number[]
  imageDimensions: string[]
  imageHasDataUrl: boolean[]
} {
  const imageParts = messages.flatMap((message) => {
    if (!isAiChatMessage(message) || message.role !== "user") {
      return []
    }

    return message.parts.filter((part): part is Extract<AiChatMessagePart, { type: "image" }> =>
      part.type === "image",
    )
  })

  return {
    visibleMessageCount: messages.length,
    userImagePartCount: imageParts.length,
    imageMediaTypes: imageParts.map((part) => part.mediaType),
    imageSizeBytes: imageParts.map((part) => part.sizeBytes),
    imageDimensions: imageParts.map((part) =>
      part.width && part.height ? `${part.width}x${part.height}` : "unknown",
    ),
    imageHasDataUrl: imageParts.map((part) => Boolean(part.dataUrl)),
  }
}

function countInvalidImageParts(messages: readonly AiChatStreamMessage[]): number {
  let invalidImagePartCount = 0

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
        invalidImagePartCount += 1
      }
    }
  }

  return invalidImagePartCount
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
  const traceId = input.traceId ?? `chat:${input.conversationId}:${input.messageId}`

  function appendTrace(inputTrace: Omit<AppendAiChatTraceInput, "traceId" | "conversationId" | "messageId">): void {
    if (!input.appendTrace) {
      return
    }

    input.appendTrace({
      ...inputTrace,
      traceId,
      conversationId: input.conversationId,
      messageId: input.messageId,
    })
  }

  function createFailedEvent(
    error: AiChatErrorKind,
    diagnosticSummary?: AiChatFailureDiagnosticSummary,
  ): AiChatEvent {
    return createChatFailedEvent({
      conversationId: input.conversationId,
      messageId: input.messageId,
      error,
      providerId: route.providerId,
      modelId: route.modelId,
      apiFormat: route.apiFormat,
      diagnosticSummary,
    })
  }

  if (input.signal?.aborted) {
    yield createChatCancelledEvent(input)
    return
  }

  yield createChatStartedEvent({
    conversationId: input.conversationId,
    messageId: input.messageId,
    suiteId: input.suiteId,
    providerId: input.providerId,
    modelId: input.modelId,
  })

  if (input.signal?.aborted) {
    yield createChatCancelledEvent(input)
    return
  }

  appendTrace({
    step: "route-resolution",
    result: "ok",
    payloadSummary: {
      providerId: route.providerId,
      modelId: route.modelId,
      apiFormat: route.apiFormat,
      transport: route.transport,
      endpointKind: route.endpointKind,
      routeVision: route.vision,
      modelSupportsVision: input.model?.supportsVision ?? null,
    },
  })

  const isNativeOpenAiCompatibleCredentialBoundary =
    runTextStream.usesNativeCredentialBoundary && route.usesNativeCredentialBoundary

  const credentialPolicy = input.credentialPolicy ?? "required"

  if (input.credential.status === "missing" && credentialPolicy === "required" && !isNativeOpenAiCompatibleCredentialBoundary) {
    appendTrace({
      step: "gateway-preflight",
      result: "failed",
      reason: input.credential.error,
      payloadSummary: {
        includesImages: hasImageParts(input.messages),
        invalidImagePartCount: countInvalidImageParts(input.messages),
        failedSource: "gateway-preflight",
        errorKind: input.credential.error,
      },
    })
    yield createFailedEvent(input.credential.error)
    return
  }

  try {
    const includesImages = hasImageParts(input.messages)
    const invalidImagePartCount = countInvalidImageParts(input.messages)
    appendTrace({
      step: "gateway-preflight",
      result: includesImages && (!route.vision || invalidImagePartCount > 0) ? "failed" : "ok",
      reason: includesImages && !route.vision
        ? "route-vision-disabled"
        : invalidImagePartCount > 0
          ? "invalid-image-parts"
          : undefined,
      payloadSummary: {
        includesImages,
        invalidImagePartCount,
        failedSource: includesImages && (!route.vision || invalidImagePartCount > 0)
          ? "gateway-preflight"
          : null,
      },
    })

    if (includesImages && (!route.vision || invalidImagePartCount > 0)) {
      yield createFailedEvent("unsupported-capability")
      return
    }

    const request: AiTextStreamRequest = {
      suiteId: input.suiteId,
      providerId: input.providerId,
      servicePresetId: input.servicePresetId,
      modelId: input.modelId,
      apiFormat: input.apiFormat,
      model: input.model,
      credentialRef: input.credentialRef,
      credentialPolicy: input.credentialPolicy,
      baseURL: input.baseURL,
      messages: input.messages,
      ...(input.skillsSnapshotId ? { skillsSnapshotId: input.skillsSnapshotId } : {}),
      ...(input.imageAnalysisRoute ? { imageAnalysisRoute: input.imageAnalysisRoute } : {}),
      ...(input.signal ? { signal: input.signal } : {}),
      trace: {
        traceId,
        conversationId: input.conversationId,
        messageId: input.messageId,
        ...(input.appendTrace ? { appendTrace: input.appendTrace } : {}),
      },
    }

    if (input.credential.status === "available" && !isNativeOpenAiCompatibleCredentialBoundary && input.credential.key) {
      request.apiKey = input.credential.key
    }

    appendTrace({
      step: "runner-dispatch",
      result: "ok",
      payloadSummary: {
        runner: route.usesNativeCredentialBoundary ? "native" : "sdk",
        endpointKind: route.endpointKind,
        transport: route.transport,
        sendsImageParts: includesImages,
        ...summarizeMessages(input.messages),
      },
    })

    const textStream = runTextStream(request)

    let hasTextDelta = false
    let leadingWhitespace = ""
    let hasPetActionSuggestion = false
    let firstPetActionIntent: PetActionIntent | undefined
    let assistantReplyText = ""
    for await (const chunk of withAiChatCancellation(textStream, input.signal)) {
      if (typeof chunk !== "string") {
        if (chunk.type === "pet-action-suggestion") {
          if (!AI_PET_ACTION_TOOL_CALLS_ENABLED && chunk.trustedSource !== "pi-pet-feedback") {
            continue
          }

          hasPetActionSuggestion = true
          const intent = createPetActionIntentFromStreamSuggestion(chunk.intent, input)
          firstPetActionIntent ??= intent
          yield createPetActionSuggestedEvent({
            conversationId: input.conversationId,
            messageId: input.messageId,
            intent,
          })
        } else if (chunk.type === "chat-execution-started") {
          yield createChatExecutionStartedEvent({
            conversationId: input.conversationId,
            messageId: input.messageId,
            executionId: chunk.executionId,
            category: chunk.category,
          })
        } else if (chunk.type === "chat-execution-ended") {
          yield createChatExecutionEndedEvent({
            conversationId: input.conversationId,
            messageId: input.messageId,
            executionId: chunk.executionId,
            category: chunk.category,
            outcome: chunk.outcome,
          })
        }
        continue
      }

      if (chunk.length === 0) {
        continue
      }
      if (!hasTextDelta && chunk.trim().length === 0) {
        leadingWhitespace += chunk
        continue
      }

      const delta = leadingWhitespace + chunk
      leadingWhitespace = ""
      hasTextDelta = true
      assistantReplyText += delta
      yield createChatTextDeltaEvent({
        conversationId: input.conversationId,
        messageId: input.messageId,
        delta,
      })
    }

    throwIfAiChatAborted(input.signal)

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

    throwIfAiChatAborted(input.signal)
    const emojiEmotionSignal = extractEmojiEmotionSignal(assistantReplyText)
    if (emojiEmotionSignal && !hasPetActionSuggestion) {
      yield createPetActionSuggestedEvent({
        conversationId: input.conversationId,
        messageId: input.messageId,
        intent: createEmojiEmotionPetActionIntent(emojiEmotionSignal, {
          conversationId: input.conversationId,
          suiteId: input.suiteId,
        }),
      })
    }

  } catch (error) {
    if (input.signal?.aborted || isAiChatAbortError(error)) {
      yield createChatCancelledEvent(input)
      return
    }
    const errorKind = mapProviderErrorToChatError(error)
    const diagnosticSummary = getTextStreamDiagnosticSummary(error)
    appendTrace({
      step: "runner-dispatch",
      result: "failed",
      reason: errorKind,
      payloadSummary: {
        failedSource: getTextStreamFailureSource(error),
        errorKind,
        ...createTraceDiagnosticPayloadSummary(diagnosticSummary),
      },
    })
    yield createFailedEvent(errorKind, diagnosticSummary)
    return
  }

  if (input.signal?.aborted) {
    yield createChatCancelledEvent(input)
    return
  }
  yield createChatCompletedEvent({
    conversationId: input.conversationId,
    messageId: input.messageId,
  })
}
