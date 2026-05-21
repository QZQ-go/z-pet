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
    const route = resolveAiModelRoute({
      providerId: request.providerId,
      modelId: request.modelId,
      apiFormat: request.apiFormat,
      model: request.model,
    })
    if (route.usesNativeCredentialBoundary) {
      return nativeRunner(request)
    }

    return sdkRunner(request)
  }
}
