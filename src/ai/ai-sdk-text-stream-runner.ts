import type { streamText } from "ai"

import type { AiTextOnlyChatMessage, AiTextStreamRequest, AiTextStreamRunner } from "./ai-gateway"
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

export type AiSdkStreamText<TModel> = (input: AiSdkStreamTextInput<TModel>) => {
  textStream: AsyncIterable<string>
}

export type CreateAiSdkTextStreamRunnerInput<TModel> = {
  providerFactories: AiSdkProviderFactoryMap<TModel>
  streamText: AiSdkStreamText<TModel>
}

export function createAiSdkTextStreamRunner<TModel>(
  input: CreateAiSdkTextStreamRunnerInput<TModel>,
): AiTextStreamRunner {
  return (request) => {
    const createModel = input.providerFactories[request.providerId]
    const model = createModel({ apiKey: request.apiKey, baseURL: request.baseURL })(request.modelId)
    const result = input.streamText({ model, messages: request.messages })

    return result.textStream
  }
}

type DefaultAiSdkStreamTextInput = Parameters<typeof streamText>[0]
type DefaultAiSdkModel = DefaultAiSdkStreamTextInput["model"]

async function createDefaultAiSdkModel(request: AiTextStreamRequest): Promise<DefaultAiSdkModel> {
  if (request.providerId === "openai") {
    const { createOpenAI } = await import("@ai-sdk/openai")
    return createOpenAI({ apiKey: request.apiKey })(request.modelId)
  }

  if (request.providerId === "anthropic") {
    const { createAnthropic } = await import("@ai-sdk/anthropic")
    return createAnthropic({ apiKey: request.apiKey })(request.modelId)
  }

  if (request.providerId === "gemini") {
    const { createGoogleGenerativeAI } = await import("@ai-sdk/google")
    return createGoogleGenerativeAI({ apiKey: request.apiKey })(request.modelId)
  }

  if (request.providerId === "openrouter") {
    const { createOpenRouter } = await import("@openrouter/ai-sdk-provider")
    return createOpenRouter({ apiKey: request.apiKey })(request.modelId)
  }

  const { createOpenAICompatible } = await import("@ai-sdk/openai-compatible")
  return createOpenAICompatible({
    name: "openai-compatible",
    apiKey: request.apiKey,
    baseURL: request.baseURL ?? "",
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

    for await (const delta of result.textStream) {
      yield delta
    }
  }
}
