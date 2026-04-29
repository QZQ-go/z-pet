import type { AiChatEvent } from "./ai-chat-events"
import { resolveAiCredential } from "./ai-credential-boundary"
import type { AiCredentialStore } from "./ai-credential-store"
import {
  type AiTextOnlyChatMessage,
  type AiTextStreamRunner,
  streamAiTextChat,
} from "./ai-gateway"
import { type AiTextStreamProviderId, getAiProvider } from "./ai-provider-registry"

export type AiGatewayServiceTextStreamRunner = AiTextStreamRunner

export type CreateAiGatewayServiceInput = {
  env: Readonly<Record<string, string | undefined>>
  credentialStore: AiCredentialStore
  runTextStream: AiGatewayServiceTextStreamRunner
}

export type AiGatewayServiceTextChatInput = {
  conversationId: string
  messageId: string
  suiteId: string
  providerId: AiTextStreamProviderId
  modelId: string
  baseURL?: string
  messages: readonly AiTextOnlyChatMessage[]
}

export type AiGatewayService = {
  streamTextChat: (input: AiGatewayServiceTextChatInput) => AsyncIterable<AiChatEvent>
}

export function createAiGatewayService(input: CreateAiGatewayServiceInput): AiGatewayService {
  return {
    streamTextChat(chatInput) {
      const provider = getAiProvider(chatInput.providerId)
      const credential = resolveAiCredential({
        providerId: provider.id,
        storedKey: input.credentialStore.getCredential(provider.id),
        env: input.env,
        envVarNames: provider.credentialEnvVars,
      })

      return streamAiTextChat(
        {
          ...chatInput,
          credential,
        },
        input.runTextStream,
      )
    },
  }
}
