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
import { resolveAiCredentialKey } from "./ai-credential-store"
import { createDefaultAiConnectionTestRunner } from "./ai-default-connection-test-runner"
import {
  type AiChatTraceAppender,
  type AiChatStreamMessage,
  type AiTextStreamRunner,
  streamAiTextChat,
} from "./ai-gateway"
import {
  type AiApiFormat,
  type AiModelRouteModelMetadata,
  resolveAiModelRoute,
} from "./ai-model-routing"
import { type AiTextStreamProviderId, getAiProvider } from "./ai-provider-registry"
import type { AiCredentialPolicy } from "./ai-service-preset-catalog"
import type { AiServicePresetId } from "./ai-service-preset-catalog"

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
  servicePresetId?: AiServicePresetId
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
  servicePresetId?: AiServicePresetId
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
    async *streamTextChat(chatInput) {
      const provider = getAiProvider(chatInput.providerId)
      const route = resolveAiModelRoute({
        providerId: chatInput.providerId,
        modelId: chatInput.modelId,
        apiFormat: chatInput.apiFormat,
        model: chatInput.model,
      })
      const usesNativeCredentialBoundary =
        Boolean(input.runTextStream.usesNativeCredentialBoundary)
        && route.usesNativeCredentialBoundary
      const credentialQuery = {
        providerId: provider.id,
        ...(chatInput.credentialRef ? { credentialRef: chatInput.credentialRef } : {}),
      }
      const storedConfigured = input.credentialStore.getCredentialStatus(
        chatInput.credentialRef ?? provider.id,
        provider.id,
      ).status === "configured"
      // sdk fetch 路径实时解析单个明文；native 路径保持无明文。
      const storedKey = usesNativeCredentialBoundary
        ? undefined
        : await resolveAiCredentialKey(input.credentialStore, credentialQuery)
      const credential = resolveAiCredential({
        providerId: provider.id,
        credentialRef: chatInput.credentialRef,
        storedKey,
        storedConfigured,
        env: input.env,
        envVarNames: provider.credentialEnvVars,
      })

      yield* streamAiTextChat(
        {
          ...chatInput,
          credential,
        },
        input.runTextStream,
      )
    },
    async testConnection(connectionInput) {
      const provider = getAiProvider(connectionInput.providerId)
      const route = resolveAiModelRoute({
        providerId: connectionInput.providerId,
        modelId: connectionInput.modelId,
        apiFormat: connectionInput.apiFormat,
        model: connectionInput.model,
      })
      const credentialQuery = {
        providerId: provider.id,
        ...(connectionInput.credentialRef ? { credentialRef: connectionInput.credentialRef } : {}),
      }
      const storedConfigured = input.credentialStore.getCredentialStatus(
        connectionInput.credentialRef ?? provider.id,
        provider.id,
      ).status === "configured"
      const storedKey = route.usesNativeCredentialBoundary
        ? undefined
        : await resolveAiCredentialKey(input.credentialStore, credentialQuery)
      const credential = resolveAiCredential({
        providerId: provider.id,
        credentialRef: connectionInput.credentialRef,
        storedKey,
        storedConfigured,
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
        ...(credential.status === "available" && credential.key ? { apiKey: credential.key } : {}),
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
