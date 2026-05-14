import type { streamText } from "ai"

import type { AiTextOnlyChatMessage, AiTextStreamRequest, AiTextStreamRunner } from "./ai-gateway"
import { AiTextStreamError } from "./ai-gateway"
import { OPENCODE_GO_BASE_URL, resolveAiModelRoute } from "./ai-model-routing"
import type { AiTextStreamProviderId } from "./ai-provider-registry"

export type AiSdkProviderFactoryInput = {
  apiKey: string
  baseURL?: string
}

export type AiSdkProviderFactory<TModel> = (input: AiSdkProviderFactoryInput) => (modelId: string) => TModel

export type AiSdkProviderFactoryMap<TModel> = Record<AiTextStreamProviderId, AiSdkProviderFactory<TModel>>

export type AiSdkStreamTextInput<TModel> = {
  model: TModel
  messages: readonly AiTextOnlyChatMessage[]
}

export type AiSdkStreamPart = {
  type: string
  text?: unknown
  error?: unknown
}

export type AiSdkStreamTextResult = {
  textStream: AsyncIterable<string>
  fullStream?: AsyncIterable<AiSdkStreamPart>
}

export type AiSdkStreamText<TModel> = (input: AiSdkStreamTextInput<TModel>) => AiSdkStreamTextResult

export type CreateAiSdkTextStreamRunnerInput<TModel> = {
  providerFactories: AiSdkProviderFactoryMap<TModel>
  streamText: AiSdkStreamText<TModel>
}

export function createAiSdkTextStreamRunner<TModel>(
  input: CreateAiSdkTextStreamRunnerInput<TModel>,
): AiTextStreamRunner {
  return (request) => {
    const createModel = input.providerFactories[request.providerId]
    const model = createModel({ apiKey: requireAiTextStreamApiKey(request), baseURL: request.baseURL })(request.modelId)
    const result = input.streamText({ model, messages: request.messages })

    return streamAiSdkTextResult(result)
  }
}

function requireAiTextStreamApiKey(request: AiTextStreamRequest): string {
  if (!request.apiKey) {
    throw new AiTextStreamError("missing-credential")
  }

  return request.apiKey
}

async function* streamAiSdkTextResult(result: AiSdkStreamTextResult): AsyncGenerator<string> {
  if (!result.fullStream) {
    yield* result.textStream
    return
  }

  const reasoningDeltas: string[] = []
  let hasTextDelta = false

  for await (const part of result.fullStream) {
    if (part.type === "error") {
      throw new Error("AI SDK stream error")
    }

    if ((part.type === "text-delta" || part.type === "text") && typeof part.text === "string") {
      hasTextDelta = true
      yield part.text
      continue
    }

    if ((part.type === "reasoning-delta" || part.type === "reasoning") && typeof part.text === "string") {
      reasoningDeltas.push(part.text)
    }
  }

  if (!hasTextDelta) {
    yield* reasoningDeltas
  }
}

type DefaultAiSdkStreamTextInput = Parameters<typeof streamText>[0]
type DefaultAiSdkModel = DefaultAiSdkStreamTextInput["model"]

async function createDefaultAiSdkModel(request: AiTextStreamRequest): Promise<DefaultAiSdkModel> {
  const apiKey = requireAiTextStreamApiKey(request)
  const route = resolveAiModelRoute(request.providerId, request.modelId, request.apiFormat)

  if (route.transport === "sdk-openai") {
    const { createOpenAI } = await import("@ai-sdk/openai")
    return createOpenAI({ apiKey })(request.modelId)
  }

  if (route.transport === "sdk-anthropic") {
    const { createAnthropic } = await import("@ai-sdk/anthropic")
    return createAnthropic({
      apiKey,
      baseURL: request.providerId === "opencode-go" ? OPENCODE_GO_BASE_URL : undefined,
    })(request.modelId)
  }

  if (route.transport === "sdk-google") {
    const { createGoogleGenerativeAI } = await import("@ai-sdk/google")
    return createGoogleGenerativeAI({ apiKey })(request.modelId)
  }

  if (route.transport === "sdk-openrouter") {
    const { createOpenRouter } = await import("@openrouter/ai-sdk-provider")
    return createOpenRouter({ apiKey })(request.modelId)
  }

  if (route.transport === "sdk-alibaba") {
    const { createAlibaba } = await import("@ai-sdk/alibaba")
    return createAlibaba({
      apiKey,
      baseURL: OPENCODE_GO_BASE_URL,
    })(request.modelId)
  }

  const { createOpenAICompatible } = await import("@ai-sdk/openai-compatible")
  return createOpenAICompatible({
    name: request.providerId,
    apiKey,
    baseURL: request.providerId === "opencode-go"
      ? OPENCODE_GO_BASE_URL
      : request.baseURL ?? "",
  })(request.modelId)
}

export function createDefaultAiSdkTextStreamRunner(): AiTextStreamRunner {
  return async function* runDefaultAiSdkTextStream(request) {
    const [{ streamText }, model] = await Promise.all([
      import("ai"),
      createDefaultAiSdkModel(request),
    ])
    const result = streamText({
      model,
      messages: [...request.messages],
    })

    for await (const delta of streamAiSdkTextResult(result)) {
      yield delta
    }
  }
}
