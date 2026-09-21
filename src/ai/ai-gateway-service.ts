import type { AiChatEvent } from "./ai-chat-events"
import {
  type AiConnectionDiagnostic,
  type AiConnectionTestRunner,
  getAiConnectionApiFormat,
  getAiConnectionEndpointKind,
  redactAiConnectionBaseURL,
} from "./ai-connection-diagnostic"
import { resolveAiCredential } from "./ai-credential-boundary"
import type { AiCredentialRef, AiCredentialStore } from "./ai-credential-store"
import { createDefaultAiConnectionTestRunner } from "./ai-default-connection-test-runner"
import {
  type AiChatTraceAppender,
  type AiChatStreamMessage,
  type AiTextStreamRunner,
  streamAiTextChat,
} from "./ai-gateway"
import { type AiApiFormat, type AiModelRouteModelMetadata, resolveAiModelRoute } from "./ai-model-routing"
import { type AiTextStreamProviderId, getAiProvider } from "./ai-provider-registry"
import type { AiCredentialPolicy } from "./ai-service-preset-catalog"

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
  apiFormat?: AiApiFormat
  model?: AiModelRouteModelMetadata | null
  credentialRef?: AiCredentialRef
  credentialPolicy?: AiCredentialPolicy
  baseURL?: string
  signal?: AbortSignal
  messages: readonly AiChatStreamMessage[]
  traceId?: string
  appendTrace?: AiChatTraceAppender
}

export type AiGatewayServiceConnectionTestInput = {
  providerId: AiTextStreamProviderId
  modelId: string
  apiFormat?: AiApiFormat
  model?: AiModelRouteModelMetadata | null
  credentialRef?: AiCredentialRef
  credentialPolicy?: AiCredentialPolicy
  baseURL?: string
}

export type AiGatewayService = {
  streamTextChat: (input: AiGatewayServiceTextChatInput) => AsyncIterable<AiChatEvent>
  testConnection: (input: AiGatewayServiceConnectionTestInput) => Promise<AiConnectionDiagnostic>
}

export function createAiGatewayService(input: CreateAiGatewayServiceInput): AiGatewayService {
  const testConnection = input.testConnection ?? createDefaultAiConnectionTestRunner()

  return {
    streamTextChat(chatInput) {
      const provider = getAiProvider(chatInput.providerId)
      const credential = resolveAiCredential({
        providerId: provider.id,
        credentialRef: chatInput.credentialRef,
        storedKey: input.credentialStore.getCredential(chatInput.credentialRef ?? provider.id, provider.id),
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
        credentialRef: connectionInput.credentialRef,
        storedKey: input.credentialStore.getCredential(connectionInput.credentialRef ?? provider.id, provider.id),
        env: input.env,
        envVarNames: provider.credentialEnvVars,
      })

      if (credential.status === "missing" && (connectionInput.credentialPolicy ?? "required") === "required") {
        return {
          ok: false,
          providerId: connectionInput.providerId,
          modelId: connectionInput.modelId,
          baseURL: redactAiConnectionBaseURL(connectionInput.baseURL),
          apiFormat: getAiConnectionApiFormat(connectionInput.providerId, connectionInput.modelId, connectionInput.apiFormat, connectionInput.model),
          endpointKind: getAiConnectionEndpointKind(connectionInput.providerId, connectionInput.modelId, connectionInput.apiFormat, connectionInput.model),
          credentialSource: "missing",
          errorKind: credential.error,
        }
      }

      const route = resolveAiModelRoute({
        providerId: connectionInput.providerId,
        modelId: connectionInput.modelId,
        apiFormat: connectionInput.apiFormat,
        model: connectionInput.model,
      })

      if (credential.status === "missing" && !route.usesNativeCredentialBoundary) {
        return {
          ok: false,
          providerId: connectionInput.providerId,
          modelId: connectionInput.modelId,
          baseURL: redactAiConnectionBaseURL(connectionInput.baseURL),
          apiFormat: route.apiFormat,
          endpointKind: route.endpointKind,
          credentialSource: "missing",
          errorKind: credential.error,
        }
      }

      const diagnostic = await testConnection({
        ...connectionInput,
        ...(credential.status === "available" ? { apiKey: credential.key } : {}),
      })

      if (route.usesNativeCredentialBoundary) {
        return diagnostic
      }

      return {
        ...diagnostic,
        credentialSource: credential.status === "available"
          ? (credential.source === "env" ? "env-var" : "stored")
          : diagnostic.credentialSource,
      }
    },
  }
}
