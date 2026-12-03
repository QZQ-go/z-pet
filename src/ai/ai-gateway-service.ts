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
import { createTauriAiConnectionTestRunner } from "./ai-tauri-connection-test-runner"
import {
  type AiChatTraceAppender,
  type AiChatStreamMessage,
  type AiImageAnalysisRouteSnapshot,
  type AiTextStreamRunner,
  streamAiTextChat,
} from "./ai-gateway"
import type {
  AiApiFormat,
  AiModelRouteModelMetadata,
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
  /** ZP-2026-0159 C：请求开始时解析的图像理解路线快照；未配置时省略。 */
  imageAnalysisRoute?: AiImageAnalysisRouteSnapshot
  skillsSnapshotId?: string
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
  const testConnection = input.testConnection ?? createTauriAiConnectionTestRunner()

  return {
    async *streamTextChat(chatInput) {
      const provider = getAiProvider(chatInput.providerId)
      const storedConfigured = input.credentialStore.getCredentialStatus(
        chatInput.credentialRef ?? provider.id,
        provider.id,
      ).status === "configured"
      // ZP-2026-0129 retirement: every desktop route crosses the native
      // credential boundary, so plaintext keys are never resolved into the
      // WebView for an in-page SDK fetch.
      const credential = resolveAiCredential({
        providerId: provider.id,
        credentialRef: chatInput.credentialRef,
        storedKey: undefined,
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
      const storedConfigured = input.credentialStore.getCredentialStatus(
        connectionInput.credentialRef ?? provider.id,
        provider.id,
      ).status === "configured"
      // Native boundary only: the probe command resolves the credential
      // itself, so the WebView never reads back a plaintext key.
      const credential = resolveAiCredential({
        providerId: provider.id,
        credentialRef: connectionInput.credentialRef,
        storedKey: undefined,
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

      return testConnection(connectionInput)
    },
  }
}
