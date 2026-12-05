import { Channel, invoke as tauriInvoke } from "@tauri-apps/api/core"
import { createAiChatAbortError, isAiChatAbortError, throwIfAiChatAborted } from "./ai-chat-cancellation"
import { isAiChatErrorKind } from "./ai-chat-events"

import type {
  AiChatFailureDiagnosticSummary,
  AiChatFailureStage,
  AiChatErrorKind,
  AiPetEmotion,
  AiPetEmotionIntensity,
  PetActionInterruptPolicy,
  AiChatCancellationReason,
} from "./ai-chat-events"
import { AiTextStreamError } from "./ai-gateway"
import type {
  AiTextStreamChunk,
  AiTextStreamFailureSource,
  AiTextStreamPetActionSuggestion,
  AiTextStreamRequest,
  AiTextStreamRunner,
} from "./ai-gateway"
import {
  getAiConnectionApiFormat,
  getAiConnectionEndpointKind,
  redactAiConnectionBaseURL,
} from "./ai-connection-diagnostic"
import { resolveAiModelRoute } from "./ai-model-routing"
import { asPiThinkingLevel, getAiModelReasoningToggleOptions, getAiModelThinkingBudgetRange, isAiModelReasoningIntensitySupported, isAiThinkingBudgetInRange, resolveAiReasoningProfile } from "./ai-model-reasoning-capabilities"
import { getAiServicePreset, normalizeAiServiceBaseURL } from "./ai-service-preset-catalog"
import { isAiPetActionToolCallRuntimeEnabled } from "./ai-pet-action-tool-call-policy"
import type { AiImageAnalysisRouteSnapshot } from "./ai-gateway"

export const AI_TAURI_TEXT_CHAT_COMMAND = "ai_complete_text_chat"
export const AI_TAURI_STREAM_TEXT_CHAT_COMMAND = "ai_stream_text_chat"
export const AI_TAURI_CANCEL_TEXT_CHAT_COMMAND = "ai_cancel_text_chat"

export type AiTauriTextChatInvoker = (command: string, args?: Record<string, unknown>) => Promise<unknown>

export type CreateTauriAiTextStreamRunnerInput = {
  invoke?: AiTauriTextChatInvoker
  streamInvoke?: AiTauriTextChatInvoker
}

type TauriTextChatCommandArgs = {
  suiteId?: string
  skillsSnapshotId?: string
  providerId: AiTextStreamRequest["providerId"]
  servicePresetId?: AiTextStreamRequest["servicePresetId"]
  modelId: string
  reasoning?: "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max"
  reasoningBudget?: number
  reasoningToggle?: boolean
  reasoningCatalogSelection?: boolean
  reasoningProfile?: NonNullable<AiTextStreamRequest["model"]>["reasoningProfile"]
  apiFormat?: AiTextStreamRequest["apiFormat"]
  credentialRef?: AiTextStreamRequest["credentialRef"]
  credentialPolicy?: AiTextStreamRequest["credentialPolicy"]
  baseUrl?: string
  enablePetActionTools: boolean
  // ZP-2026-0159 B: only explicit vision metadata (never model-name guesses)
  // lets the host declare the image tools to the assistant worker.
  modelSupportsImages: boolean
  // ZP-2026-0159 C: frozen snapshot of the image-understanding purpose for
  // delegated analyze_image sub-requests; omitted when unconfigured.
  imageAnalysis?: {
    providerId: AiImageAnalysisRouteSnapshot["providerId"]
    modelId: string
    apiFormat?: AiImageAnalysisRouteSnapshot["apiFormat"]
    baseUrl?: string
    credentialRef?: AiImageAnalysisRouteSnapshot["credentialRef"]
    credentialPolicy?: AiImageAnalysisRouteSnapshot["credentialPolicy"]
    servicePresetId?: AiImageAnalysisRouteSnapshot["servicePresetId"]
  }
  messages: AiTextStreamRequest["messages"]
}

function readNativeChatError(error: unknown): {
  kind: AiChatErrorKind
  source: AiTextStreamFailureSource
  diagnosticSummary?: Partial<AiChatFailureDiagnosticSummary>
} | undefined {
  if (isAiChatErrorKind(error)) {
    return {
      kind: error,
      source: "provider-response",
    }
  }

  if (!isRecord(error)) {
    return undefined
  }

  const kind = error.kind ?? error.errorKind
  const source = error.source ?? error.failedSource
  const diagnosticSummary = readNativeChatDiagnosticSummary(error.diagnosticSummary)
  if (typeof kind !== "string" && !diagnosticSummary) {
    return undefined
  }

  const normalizedKind = isAiChatErrorKind(kind) ? kind : "unknown"
  const causeCode = diagnosticSummary?.causeCode ?? readNativeCauseCode(error.causeCode) ?? readNativeCauseCode(kind)
  const stage = diagnosticSummary?.failureStage
  const localFailure = stage !== undefined && stage !== "chat-request" && stage !== "stream-parse"
  return {
    kind: normalizedKind,
    source: source === "native-runner" || localFailure || (normalizedKind === "unknown" && source !== "provider-response")
      ? "native-runner" : "provider-response",
    diagnosticSummary: {
      ...diagnosticSummary,
      errorKind: normalizedKind,
      ...(causeCode ? { causeCode } : {}),
    },
  }
}

function readNativeCauseCode(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 96 || value.startsWith("sk-")) return undefined
  return /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(value) ? value : undefined
}

function readNativeRequestId(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 128 || value.startsWith("sk-")) return undefined
  return /^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/.test(value) ? value : undefined
}

function isAiChatFailureStage(value: unknown): value is AiChatFailureStage {
  return (
    value === "credential" ||
    value === "request-build" ||
    value === "chat-request" ||
    value === "stream-parse" ||
    value === "worker-start" ||
    value === "worker-protocol" ||
    value === "worker-execution" ||
    value === "channel" ||
    value === "persistence"
  )
}

function readPositiveInteger(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return undefined
  }

  const normalized = Math.trunc(value)
  return normalized > 0 ? normalized : undefined
}

function readNativeChatDiagnosticSummary(
  value: unknown,
): Partial<AiChatFailureDiagnosticSummary> | undefined {
  if (!isRecord(value)) {
    return undefined
  }

  const summary: Partial<AiChatFailureDiagnosticSummary> = {}
  const requestId = readNativeRequestId(value.requestId)
  const causeCode = readNativeCauseCode(value.causeCode)
  if (requestId) summary.requestId = requestId
  if (causeCode) summary.causeCode = causeCode

  if (typeof value.providerId === "string" && value.providerId.trim()) {
    summary.providerId = value.providerId.trim()
  }
  if (typeof value.modelId === "string" && value.modelId.trim()) {
    summary.modelId = value.modelId.trim()
  }
  if (typeof value.apiFormat === "string" && value.apiFormat.trim()) {
    summary.apiFormat = value.apiFormat.trim()
  }
  if (typeof value.endpointKind === "string" && value.endpointKind.trim()) {
    summary.endpointKind = value.endpointKind.trim()
  }
  if (typeof value.baseURLOrigin === "string" && value.baseURLOrigin.trim()) {
    summary.baseURLOrigin = value.baseURLOrigin.trim()
  }
  if (typeof value.credentialSource === "string" && value.credentialSource.trim()) {
    summary.credentialSource = value.credentialSource.trim()
  }

  const statusCode = readPositiveInteger(value.statusCode)
  if (statusCode !== undefined) {
    summary.statusCode = statusCode
  }
  if (isAiChatErrorKind(value.errorKind)) {
    summary.errorKind = value.errorKind
  }
  if (isAiChatFailureStage(value.failureStage)) {
    summary.failureStage = value.failureStage
  }

  return Object.keys(summary).length > 0 ? summary : undefined
}

function createNativeChatFailureDiagnosticSummary(
  request: AiTextStreamRequest,
  kind: AiChatErrorKind,
  partial?: Partial<AiChatFailureDiagnosticSummary>,
): AiChatFailureDiagnosticSummary {
  const route = resolveAiModelRoute({
    providerId: request.providerId,
    modelId: request.modelId,
    apiFormat: request.apiFormat,
    model: request.model,
  })

  return {
    providerId: partial?.providerId ?? route.providerId,
    modelId: partial?.modelId ?? route.modelId,
    apiFormat: partial?.apiFormat ?? getAiConnectionApiFormat(request.providerId, request.modelId, request.apiFormat, request.model),
    endpointKind: partial?.endpointKind ?? getAiConnectionEndpointKind(request.providerId, request.modelId, request.apiFormat, request.model),
    baseURLOrigin: partial?.baseURLOrigin ?? redactAiConnectionBaseURL(request.baseURL),
    credentialSource: partial?.credentialSource ?? "z-pet-local-file",
    ...(partial?.statusCode !== undefined ? { statusCode: partial.statusCode } : {}),
    ...(partial?.requestId ? { requestId: partial.requestId } : {}),
    ...(partial?.causeCode ? { causeCode: partial.causeCode } : {}),
    errorKind: partial?.errorKind ?? kind,
    failureStage: partial?.failureStage ?? "chat-request",
  }
}

function createTraceDiagnosticPayloadSummary(
  diagnosticSummary: AiChatFailureDiagnosticSummary,
): Record<string, string | number | undefined> {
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


export function createTauriTextChatCommandArgs(request: AiTextStreamRequest): TauriTextChatCommandArgs {
  const route = resolveAiModelRoute({
    providerId: request.providerId,
    modelId: request.modelId,
    apiFormat: request.apiFormat,
    model: request.model,
  })
  const reasoningRoute = {
    providerId: request.providerId,
    servicePresetId: request.servicePresetId,
    modelId: request.modelId,
    apiFormat: route.apiFormat,
    baseURL: request.baseURL,
    model: request.model ?? {},
  }
  const intensity = request.model?.thinkingIntensity
  const profile = resolveAiReasoningProfile(reasoningRoute)
  // Existing DeepSeek selections predate persisted catalog profiles. Recover the
  // selected value on the original route and let the current worker catalog verify it.
  const deepSeek = getAiServicePreset("deepseek")
  const legacyDeepSeekSelection = !request.model?.reasoningProfile
    && request.servicePresetId === deepSeek.id
    && request.providerId === deepSeek.providerId
    && route.apiFormat === deepSeek.defaultApiFormat
    && deepSeek.recommendedModelIds.includes(route.modelId)
    && normalizeAiServiceBaseURL(request.baseURL ?? deepSeek.defaultBaseURL) === deepSeek.defaultBaseURL
  const reasoning = intensity && intensity !== "auto"
    && (isAiModelReasoningIntensitySupported(reasoningRoute, intensity) || legacyDeepSeekSelection)
    ? asPiThinkingLevel(intensity)
    : undefined
  const budgetRange = getAiModelThinkingBudgetRange(reasoningRoute)
  const budget = request.model?.thinkingBudgetTokens
  const reasoningBudget = budgetRange && isAiThinkingBudgetInRange(budget, budgetRange) ? budget : undefined
  const toggle = request.model?.thinkingToggle
  const reasoningToggle = toggle && toggle !== "auto"
    && getAiModelReasoningToggleOptions(reasoningRoute).some((option) => option.value === toggle)
    ? toggle === "on"
    : undefined
  const hasReasoningOverride = reasoning !== undefined || reasoningBudget !== undefined || reasoningToggle !== undefined

  return {
    providerId: request.providerId,
    ...(request.servicePresetId ? { servicePresetId: request.servicePresetId } : {}),
    modelId: route.modelId,
    ...(reasoning ? { reasoning } : {}),
    ...(hasReasoningOverride && profile?.source === "manual" ? { reasoningProfile: profile } : {}),
    ...(hasReasoningOverride && (profile?.source === "catalog" || legacyDeepSeekSelection) ? { reasoningCatalogSelection: true } : {}),
    ...(reasoningBudget ? { reasoningBudget } : {}),
    ...(reasoningToggle === undefined ? {} : { reasoningToggle }),
    ...(request.suiteId ? { suiteId: request.suiteId } : {}),
    apiFormat: request.apiFormat || request.model?.apiFormat || hasReasoningOverride ? route.apiFormat : undefined,
    ...(request.credentialRef ? { credentialRef: request.credentialRef } : {}),
    credentialPolicy: request.credentialPolicy,
    baseUrl: request.baseURL,
    enablePetActionTools: !request.disablePetActionTools && isAiPetActionToolCallRuntimeEnabled(route),
    modelSupportsImages: route.vision,
    ...(request.skillsSnapshotId ? { skillsSnapshotId: request.skillsSnapshotId } : {}),
    ...(request.imageAnalysisRoute ? {
      imageAnalysis: {
        providerId: request.imageAnalysisRoute.providerId,
        modelId: request.imageAnalysisRoute.modelId,
        ...(request.imageAnalysisRoute.apiFormat ? { apiFormat: request.imageAnalysisRoute.apiFormat } : {}),
        ...(request.imageAnalysisRoute.baseURL ? { baseUrl: request.imageAnalysisRoute.baseURL } : {}),
        ...(request.imageAnalysisRoute.credentialRef ? { credentialRef: request.imageAnalysisRoute.credentialRef } : {}),
        ...(request.imageAnalysisRoute.credentialPolicy ? { credentialPolicy: request.imageAnalysisRoute.credentialPolicy } : {}),
        ...(request.imageAnalysisRoute.servicePresetId ? { servicePresetId: request.imageAnalysisRoute.servicePresetId } : {}),
      },
    } : {}),
    messages: request.messages,
  }
}

function summarizeNativeRunnerRequest(request: AiTextStreamRequest): {
  visibleMessageCount: number
  imagePartCount: number
  sendsImageParts: boolean
  imageMediaTypes: string[]
  imageSizeBytes: number[]
  imageDimensions: string[]
  imageHasDataUrl: boolean[]
} {
  const imageParts = request.messages.flatMap((message) => {
    if (!Array.isArray((message as { parts?: unknown }).parts)) {
      return []
    }

    return (message as { parts: readonly unknown[] }).parts.filter((part): part is {
      type: "image"
      mediaType: string
      sizeBytes: number
      width?: number
      height?: number
      dataUrl?: string
    } => {
      const candidate = part as { type?: unknown }
      return candidate.type === "image"
    })
  })

  return {
    visibleMessageCount: request.messages.length,
    imagePartCount: imageParts.length,
    sendsImageParts: imageParts.length > 0,
    imageMediaTypes: imageParts.map((part) => part.mediaType),
    imageSizeBytes: imageParts.map((part) => part.sizeBytes),
    imageDimensions: imageParts.map((part) =>
      part.width && part.height ? `${part.width}x${part.height}` : "unknown",
    ),
    imageHasDataUrl: imageParts.map((part) => Boolean(part.dataUrl)),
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

type NativeStreamEvent = {
  requestId?: unknown
  type?: unknown
  delta?: unknown
  intent?: unknown
  executionId?: unknown
  category?: unknown
  outcome?: unknown
  source?: unknown
  cancellationReason?: unknown
}

function readExecutionId(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const executionId = value.trim()
  return executionId.length > 0 && executionId.length <= 128 ? executionId : undefined
}

export function readModelTokenLimit(value: number | undefined): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 0xffff_ffff
    ? value
    : undefined
}

async function* streamNativeChatChannel(
  invoke: AiTauriTextChatInvoker,
  request: AiTextStreamRequest,
  requestId: string,
): AsyncGenerator<AiTextStreamChunk> {
  let terminal: "completed" | "cancelled" | undefined
  let cancellationReason: AiChatCancellationReason | undefined
  let commandSettled = false
  let commandError: unknown
  const queue: AiTextStreamChunk[] = []
  let wake: (() => void) | undefined
  const channel = new Channel<NativeStreamEvent>((event) => {
    if (event.requestId !== undefined && event.requestId !== requestId) return
    if (terminal) return
    if (event.type === "text-delta" && typeof event.delta === "string") queue.push(event.delta)
    else if (event.type === "pet-action-suggestion") {
      const intent = parseNativePetActionSuggestion(event.intent)
      if (intent) queue.push({
        type: "pet-action-suggestion",
        intent,
        ...(event.source === "pi-pet-feedback" ? { trustedSource: "pi-pet-feedback" as const } : {}),
      })
    } else if (event.type === "chat-execution-started") {
      const executionId = readExecutionId(event.executionId)
      if (executionId && event.category === "work") {
        queue.push({ type: "chat-execution-started", executionId, category: "work" })
      }
    } else if (event.type === "chat-execution-ended") {
      const executionId = readExecutionId(event.executionId)
      if (
        executionId &&
        event.category === "work" &&
        (event.outcome === "succeeded" || event.outcome === "failed" || event.outcome === "cancelled")
      ) {
        queue.push({
          type: "chat-execution-ended",
          executionId,
          category: "work",
          outcome: event.outcome,
        })
      }
    } else if (event.type === "cancelled") {
      terminal ??= "cancelled"
      if (event.cancellationReason === "suite-switch") cancellationReason = "suite-switch"
    }
    else if (event.type === "completed") terminal ??= "completed"
    wake?.(); wake = undefined
  })
  const cancel = () => {
    void invoke(AI_TAURI_CANCEL_TEXT_CHAT_COMMAND, { requestId }).catch(() => undefined)
    wake?.(); wake = undefined
  }
  request.signal?.addEventListener("abort", cancel, { once: true })
  const command = createTauriTextChatCommandArgs(request)
  const modelContextWindow = readModelTokenLimit(request.model?.contextWindowTokens)
  const modelMaxOutputTokens = readModelTokenLimit(request.model?.maxOutputTokens)
  const pending = invoke(AI_TAURI_STREAM_TEXT_CHAT_COMMAND, {
    ...command,
    ...(modelContextWindow === undefined ? {} : { modelContextWindow }),
    ...(modelMaxOutputTokens === undefined ? {} : { modelMaxOutputTokens }),
    requestId,
    ...(request.trace ? { diagnosticContext: {
      traceId: request.trace.traceId,
      conversationId: request.trace.conversationId,
      messageId: request.trace.messageId,
    } } : {}),
    onEvent: channel as unknown as Record<string, unknown>,
  })
  // Abort may race with command registration. Re-send after registration dispatch,
  // and always settle the local generator even when the native task is waiting.
  if (request.signal?.aborted) cancel()
  void pending.then(
    () => { commandSettled = true; wake?.(); wake = undefined },
    (error) => { commandSettled = true; commandError = error; wake?.(); wake = undefined },
  )
  try {
    while (true) {
      while (queue.length) yield queue.shift()!
      if (terminal === "cancelled") throw createAiChatAbortError(cancellationReason)
      if (terminal === "completed") break
      throwIfAiChatAborted(request.signal)
      if (commandError !== undefined) throw commandError
      if (commandSettled) throw {
        kind: "unknown",
        source: "native-runner",
        diagnosticSummary: { failureStage: "channel", causeCode: "native-stream-ended-without-terminal-event" },
      }
      await new Promise<void>((resolve) => { wake = resolve })
    }
    await pending
  } finally {
    request.signal?.removeEventListener("abort", cancel)
    if (terminal !== "completed") cancel()
  }
}

export function createTauriAiTextStreamRunner(
  input: CreateTauriAiTextStreamRunnerInput = {},
): AiTextStreamRunner {
  const invoke = input.invoke ?? ((command, args) => tauriInvoke(command, args))
  const streamInvoke = input.streamInvoke ?? (input.invoke ? undefined : ((command, args) => tauriInvoke(command, args)))

  const runner: AiTextStreamRunner = async function* runTauriTextStream(request) {
    const route = resolveAiModelRoute({
      providerId: request.providerId,
      modelId: request.modelId,
      apiFormat: request.apiFormat,
      model: request.model,
    })

    // A retry of the same message is a new task and must not inherit its grants.
    const requestId = streamInvoke ? `chat-${crypto.randomUUID()}` : undefined
    try {
      request.trace?.appendTrace?.({
        traceId: request.trace.traceId,
        conversationId: request.trace.conversationId,
        messageId: request.trace.messageId,
        step: "runner-dispatch",
        result: "ok",
        sourceWindow: "tauri",
        payloadSummary: {
          runner: "native",
          command: streamInvoke ? AI_TAURI_STREAM_TEXT_CHAT_COMMAND : AI_TAURI_TEXT_CHAT_COMMAND,
          ...(requestId ? { requestId } : {}),
          endpointKind: route.endpointKind,
          transport: route.transport,
          ...summarizeNativeRunnerRequest(request),
        },
      })
      if (streamInvoke && requestId) {
        yield* streamNativeChatChannel(streamInvoke, request, requestId)
        return
      }
      const response = await invoke(AI_TAURI_TEXT_CHAT_COMMAND, createTauriTextChatCommandArgs(request))
      yield* streamNativeChatResponse(response)
    } catch (error) {
      if (isAiChatAbortError(error)) {
        throw error
      }

      const nativeError = readNativeChatError(error) ?? {
        kind: "unknown" as const,
        source: "native-runner" as const,
        diagnosticSummary: {
          causeCode: "native-invoke-failed",
          failureStage: streamInvoke ? "channel" as const : "chat-request" as const,
        },
      }
      const diagnosticSummary = createNativeChatFailureDiagnosticSummary(
        request,
        nativeError.kind,
        { ...nativeError.diagnosticSummary, ...(requestId ? { requestId } : {}) },
      )
      request.trace?.appendTrace?.({
        traceId: request.trace.traceId,
        conversationId: request.trace.conversationId,
        messageId: request.trace.messageId,
        step: "runner-dispatch",
        result: "failed",
        sourceWindow: "tauri",
        reason: nativeError.kind,
        payloadSummary: {
          failedSource: nativeError.source,
          errorKind: nativeError.kind,
          ...createTraceDiagnosticPayloadSummary(diagnosticSummary),
        },
      })
      throw new AiTextStreamError(
        nativeError.kind,
        nativeError.source,
        diagnosticSummary,
      )
    }
  }

  runner.usesNativeCredentialBoundary = true
  return runner
}
