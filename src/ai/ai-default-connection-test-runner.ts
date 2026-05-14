import type { AiConnectionTestRunner } from "./ai-connection-diagnostic"
import { resolveAiModelRoute } from "./ai-model-routing"
import { createAiSdkConnectionTestRunner } from "./ai-sdk-connection-test-runner"
import { createTauriAiConnectionTestRunner } from "./ai-tauri-connection-test-runner"

export type CreateDefaultAiConnectionTestRunnerInput = {
  nativeRunner?: AiConnectionTestRunner
  sdkRunner?: AiConnectionTestRunner
}

export function createDefaultAiConnectionTestRunner(
  input: CreateDefaultAiConnectionTestRunnerInput = {},
): AiConnectionTestRunner {
  const nativeRunner = input.nativeRunner ?? createTauriAiConnectionTestRunner()
  const sdkRunner = input.sdkRunner ?? createAiSdkConnectionTestRunner()

  return (request) => {
    const route = resolveAiModelRoute(request.providerId, request.modelId)
    if (route.apiFormat === "openai-responses" || route.apiFormat === "opencode-go-chat-completions") {
      return nativeRunner(request)
    }

    return sdkRunner(request)
  }
}
