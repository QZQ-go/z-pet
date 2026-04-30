import type { AiChatEvent } from "./ai-chat-events"
import {
  type AiConnectionDiagnostic,
  type AiConnectionTestRunner,
  getAiConnectionEndpointKind,
  redactAiConnectionBaseURL,
} from "./ai-connection-diagnostic"
import { resolveAiCredential } from "./ai-credential-boundary"
import type { AiCredentialStore } from "./ai-credential-store"
import {
  type AiTextOnlyChatMessage,
  type AiTextStreamRunner,
  streamAiTextChat,
} from "./ai-gateway"
import { type AiTextStreamProviderId, getAiProvider } from "./ai-provider-registry"
import { createTauriAiConnectionTestRunner } from "./ai-tauri-connection-test-runner"

export type AiGatewayServiceTextStreamRunner = AiTextStreamRunner

export type CreateAiGatewayServiceInput = {
  env: Readonly<Record<string, string | undefined>>
  credentialStore: AiCredentialStore
  runTextStream: AiGatewayServiceTextStreamRunner
  testConnection?: AiConnectionTestRunner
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

export type AiGatewayServiceConnectionTestInput = {
  providerId: AiTextStreamProviderId
  modelId: string
  baseURL?: string
}

export type AiGatewayService = {
  streamTextChat: (input: AiGatewayServiceTextChatInput) => AsyncIterable<AiChatEvent>
  testConnection: (input: AiGatewayServiceConnectionTestInput) => Promise<AiConnectionDiagnostic>
}

export function createAiGatewayService(input: CreateAiGatewayServiceInput): AiGatewayService {
  const testConnection = input.testConnection ?? createTauriAiConnectionTestRunner()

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
    async testConnection(connectionInput) {
      const provider = getAiProvider(connectionInput.providerId)
      const credential = resolveAiCredential({
        providerId: provider.id,
        storedKey: input.credentialStore.getCredential(provider.id),
        env: input.env,
        envVarNames: provider.credentialEnvVars,
      })

      if (credential.status === "missing") {
        return {
          ok: false,
          providerId: connectionInput.providerId,
          modelId: connectionInput.modelId,
          baseURL: redactAiConnectionBaseURL(connectionInput.baseURL),
          endpointKind: getAiConnectionEndpointKind(connectionInput.providerId),
          credentialSource: "missing",
          errorKind: credential.error,
        }
      }

      return testConnection({
        ...connectionInput,
        apiKey: credential.key,
      })
    },
  }
}
