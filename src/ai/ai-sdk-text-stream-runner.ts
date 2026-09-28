import { throwIfAiChatAborted } from "./ai-chat-cancellation"
import type { streamText, ToolSet } from "ai"

import type { AiTextOnlyChatMessage, AiTextStreamChunk, AiTextStreamRequest, AiTextStreamRunner } from "./ai-gateway"
import { AiTextStreamError } from "./ai-gateway"
import { toAiTextOnlyChatMessages } from "./ai-gateway"
import { resolveAiModelRoute } from "./ai-model-routing"
import { isAiPetActionToolCallRuntimeEnabled } from "./ai-pet-action-tool-call-policy"
import type { AiTextStreamProviderId } from "./ai-provider-registry"
import {
  createSuggestPetActionToolJsonSchema,
  parseSuggestPetActionToolInput,
  SUGGEST_PET_ACTION_TOOL_NAME,
  type SuggestPetActionToolInput,
} from "./pet-action-tool-schema"

export type AiSdkProviderFactoryInput = {
  apiKey: string
  baseURL?: string
}

export type AiSdkProviderFactory<TModel> = (input: AiSdkProviderFactoryInput) => (modelId: string) => TModel

export type AiSdkProviderFactoryMap<TModel> = Record<AiTextStreamProviderId, AiSdkProviderFactory<TModel>>

export type AiSdkStreamTextInput<TModel> = {
  model: TModel
  messages: readonly AiTextOnlyChatMessage[]
  abortSignal?: AbortSignal
  tools?: AiSdkToolSet
  /** ZP-2026-0089：请求级输出上限，连接测试 probe 用它限制费用暴露。 */
  maxOutputTokens?: number
}

export type AiSdkStreamPart = {
  type: string
  text?: unknown
  error?: unknown
  toolName?: unknown
  input?: unknown
  toolCallId?: unknown
  providerMetadata?: unknown
  output?: unknown
}

export type AiSdkStreamTextResult = {
  textStream: AsyncIterable<string>
  fullStream?: AsyncIterable<AiSdkStreamPart>
}

export type AiSdkStreamText<TModel> = (input: AiSdkStreamTextInput<TModel>) => AiSdkStreamTextResult

export type AiSdkToolSet = ToolSet

export type CreateAiSdkTextStreamRunnerInput<TModel> = {
  providerFactories: AiSdkProviderFactoryMap<TModel>
  streamText: AiSdkStreamText<TModel>
}

export function createAiSdkTextStreamRunner<TModel>(
  input: CreateAiSdkTextStreamRunnerInput<TModel>,
): AiTextStreamRunner {
  return async function* runAiSdkTextStream(request) {
    throwIfAiChatAborted(request.signal)
    const route = resolveAiModelRoute({
      providerId: request.providerId,
      modelId: request.modelId,
      apiFormat: request.apiFormat,
      model: request.model,
    })
    const createModel = input.providerFactories[request.providerId]
    const model = createModel({ apiKey: requireAiTextStreamApiKey(request), baseURL: request.baseURL })(route.modelId)
    const streamInput: AiSdkStreamTextInput<TModel> = {
      model,
      messages: toAiTextOnlyChatMessages(request.messages),
      ...(request.signal ? { abortSignal: request.signal } : {}),
      ...(request.maxOutputTokens ? { maxOutputTokens: request.maxOutputTokens } : {}),
    }

    const enablePetActionTools = !request.disablePetActionTools && isAiPetActionToolCallRuntimeEnabled(route)

    if (enablePetActionTools) {
      streamInput.tools = await createAiSdkPetActionTools()
    }

    try {
      throwIfAiChatAborted(request.signal)
      yield* streamAiSdkTextResult(input.streamText(streamInput), { parsePetActionTools: enablePetActionTools })
    } catch (error) {
      throwIfAiChatAborted(request.signal)
      if (!enablePetActionTools || !isAiSdkToolUnsupportedError(error)) {
        throw error
      }

      yield* streamAiSdkTextResult(input.streamText({ ...streamInput, tools: undefined }), { parsePetActionTools: false })
    }
  }
}

function requireAiTextStreamApiKey(request: AiTextStreamRequest): string {
  if (!request.apiKey) {
    throw new AiTextStreamError("missing-credential")
  }

  return request.apiKey
}

async function* streamAiSdkTextResult(
  result: AiSdkStreamTextResult,
  options: { parsePetActionTools: boolean } = { parsePetActionTools: false },
): AsyncGenerator<AiTextStreamChunk> {
  if (!result.fullStream) {
    yield* result.textStream
    return
  }

  const reasoningDeltas: string[] = []
  let hasTextDelta = false
  let hasPetActionSuggestion = false

  for await (const part of result.fullStream) {
    if (part.type === "error") {
      throw part.error instanceof Error ? part.error : new Error("AI SDK stream error")
    }

    if ((part.type === "text-delta" || part.type === "text") && typeof part.text === "string") {
      hasTextDelta = true
      yield part.text
      continue
    }

    if ((part.type === "reasoning-delta" || part.type === "reasoning") && typeof part.text === "string") {
      reasoningDeltas.push(part.text)
    }

    if (options.parsePetActionTools && part.type === "tool-call" && part.toolName === SUGGEST_PET_ACTION_TOOL_NAME) {
      const intent = parseSuggestPetActionToolInput(part.input)
      if (intent) {
        hasPetActionSuggestion = true
        yield {
          type: "pet-action-suggestion",
          intent,
        }
      }
    }
  }

  if (!hasTextDelta && !hasPetActionSuggestion) {
    yield* reasoningDeltas
  }
}

async function createAiSdkPetActionTools(): Promise<AiSdkToolSet> {
  const { jsonSchema, tool } = await import("ai")
  const createJsonSchema = jsonSchema<SuggestPetActionToolInput>

  return {
    [SUGGEST_PET_ACTION_TOOL_NAME]: tool<SuggestPetActionToolInput>({
      description: "Suggest a safe desktop pet expression or action. The application decides whether and how to play it.",
      inputSchema: createJsonSchema(createSuggestPetActionToolJsonSchema() as Parameters<typeof createJsonSchema>[0]),
    }),
  }
}

function getErrorStatusCode(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null || !("statusCode" in error)) {
    return undefined
  }

  const statusCode = error.statusCode
  return typeof statusCode === "number" ? statusCode : undefined
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }

  return typeof error === "string" ? error : ""
}

function isAiSdkToolUnsupportedError(error: unknown): boolean {
  const statusCode = getErrorStatusCode(error)
  if (statusCode === 400 || statusCode === 404 || statusCode === 422) {
    return true
  }

  const message = getErrorMessage(error).toLowerCase()
  return message.includes("tool") && (
    message.includes("unsupported")
    || message.includes("not support")
    || message.includes("unknown parameter")
    || message.includes("invalid parameter")
  )
}

type DefaultAiSdkStreamTextInput = Parameters<typeof streamText>[0]
type DefaultAiSdkModel = DefaultAiSdkStreamTextInput["model"]

async function createDefaultAiSdkModel(request: AiTextStreamRequest): Promise<DefaultAiSdkModel> {
  const apiKey = requireAiTextStreamApiKey(request)
  const route = resolveAiModelRoute({
    providerId: request.providerId,
    modelId: request.modelId,
    apiFormat: request.apiFormat,
    model: request.model,
  })

  if (route.transport === "sdk-openai") {
    const { createOpenAI } = await import("@ai-sdk/openai")
    return createOpenAI({ apiKey })(route.modelId)
  }

  if (route.transport === "sdk-anthropic") {
    const { createAnthropic } = await import("@ai-sdk/anthropic")
    return createAnthropic({ apiKey })(route.modelId)
  }

  if (route.transport === "sdk-google") {
    const { createGoogleGenerativeAI } = await import("@ai-sdk/google")
    return createGoogleGenerativeAI({ apiKey })(route.modelId)
  }

  if (route.transport === "sdk-openrouter") {
    const { createOpenRouter } = await import("@openrouter/ai-sdk-provider")
    return createOpenRouter({ apiKey })(route.modelId)
  }

  const { createOpenAICompatible } = await import("@ai-sdk/openai-compatible")
  return createOpenAICompatible({
    name: request.providerId,
    apiKey,
    baseURL: request.baseURL ?? "",
  })(route.modelId)
}

export function createDefaultAiSdkTextStreamRunner(): AiTextStreamRunner {
  return async function* runDefaultAiSdkTextStream(request) {
    throwIfAiChatAborted(request.signal)
    const [{ streamText }, model] = await Promise.all([
      import("ai"),
      createDefaultAiSdkModel(request),
    ])
    throwIfAiChatAborted(request.signal)
    const route = resolveAiModelRoute({
      providerId: request.providerId,
      modelId: request.modelId,
      apiFormat: request.apiFormat,
      model: request.model,
    })
    const enablePetActionTools = !request.disablePetActionTools && isAiPetActionToolCallRuntimeEnabled(route)
    const streamInput: Parameters<typeof streamText>[0] = {
      model,
      messages: toAiTextOnlyChatMessages(request.messages),
      ...(request.signal ? { abortSignal: request.signal } : {}),
      ...(request.maxOutputTokens ? { maxOutputTokens: request.maxOutputTokens } : {}),
      ...(enablePetActionTools ? { tools: await createAiSdkPetActionTools() } : {}),
    }

    try {
      throwIfAiChatAborted(request.signal)
      yield* streamAiSdkTextResult(streamText(streamInput), { parsePetActionTools: enablePetActionTools })
    } catch (error) {
      throwIfAiChatAborted(request.signal)
      if (!enablePetActionTools || !isAiSdkToolUnsupportedError(error)) {
        throw error
      }

      yield* streamAiSdkTextResult(streamText({
        ...streamInput,
        tools: undefined,
      }), { parsePetActionTools: false })
    }
  }
}
