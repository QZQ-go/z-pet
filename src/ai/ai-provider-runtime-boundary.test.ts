import { readdirSync, readFileSync } from "node:fs"

import { describe, expect, test } from "vitest"

function readProjectFile(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8")
}

function readProjectDirectorySources(path: string): string {
  const directoryUrl = new URL(path, import.meta.url)
  return readdirSync(directoryUrl, { withFileTypes: true })
    .flatMap((entry) => {
      const entryPath = `${path.replace(/\/$/, "")}/${entry.name}`
      if (entry.isDirectory()) {
        return readProjectDirectorySources(entryPath)
      }
      if (!entry.isFile() || !entry.name.endsWith(".rs")) {
        return []
      }
      return readProjectFile(entryPath)
    })
    .join("\n")
}

function readTauriAiCommandSources(): string {
  return [
    readProjectFile("../../src-tauri/src/commands/ai.rs"),
    readProjectDirectorySources("../../src-tauri/src/commands/ai"),
  ].join("\n")
}

describe("AI provider runtime boundary", () => {
  test("keeps the default chat responder on the Tauri native streaming runner", () => {
    const responderSource = readProjectFile("../chat/pet-chat-ai-responder.ts")

    expect(responderSource).toContain("createTauriAiTextStreamRunner")
  })

  test("uses the local z-pet credentials file as the default persisted AI credential backend", () => {
    const mainSource = readProjectFile("../main.ts")
    const persistenceBootstrapSource = readProjectFile("./ai-persistence-bootstrap.ts")
    const responderSource = readProjectFile("../chat/pet-chat-ai-responder.ts")

    expect(mainSource).not.toContain("createTauriLocalFileAiCredentialPersistence")
    expect(mainSource).not.toContain("createPersistentAiCredentialStore")
    // ZP-2026-0084：canonical 凭据持久化由统一 bootstrap 模块拥有；
    // responder 兜底复用窗口级共享 bootstrap，不再自建持久化实例。
    expect(persistenceBootstrapSource).toContain("createTauriLocalFileAiCredentialPersistence")
    expect(persistenceBootstrapSource).toContain("createPersistentAiCredentialStore")
    expect(persistenceBootstrapSource).not.toContain("createTauriKeychainAiCredentialPersistence")
    expect(responderSource).toContain("getDefaultAiPersistenceBootstrap")
    expect(responderSource).not.toContain("createPersistentAiCredentialStore")
    expect(responderSource).not.toContain("createTauriKeychainAiCredentialPersistence")
  })

  test("keeps provider modules lazy until the chat view mounts", () => {
    const mainSource = readProjectFile("../main.ts")
    const chatViewSource = readProjectFile("../bootstrap/chat-view.ts")
    const galleryPreviewViewSource = readProjectFile("../bootstrap/gallery-preview-view.ts")
    const playgroundViewSource = readProjectFile("../bootstrap/playground-view.ts")
    const bootstrapSource = readProjectFile("../chat/pet-chat-bootstrap.ts")
    const consoleBootstrapSource = readProjectFile("../bootstrap/console-app.ts")
    const rootConsoleBootstrapSource = readProjectFile("../pet-console-bootstrap.ts")

    expect(mainSource).toMatch(/import\(\s*["']\.\/bootstrap\/console-view["']\s*\)/)
    expect(mainSource).toMatch(/import\(\s*["']\.\/bootstrap\/chat-view["']\s*\)/)
    expect(mainSource).toMatch(/import\(\s*["']\.\/bootstrap\/playground-view["']\s*\)/)
    expect(mainSource).toMatch(/import\(\s*["']\.\/bootstrap\/gallery-preview-view["']\s*\)/)
    expect(mainSource).not.toMatch(/from\s+["']\.\/pet-console-app["']/)
    expect(chatViewSource).toMatch(/import\(\s*["']\.\.\/chat\/pet-chat-bootstrap["']\s*\)/)
    expect(playgroundViewSource).toMatch(/import\(\s*["']\.\.\/playground\/pet-playground-app["']\s*\)/)
    expect(galleryPreviewViewSource).toMatch(/import\(\s*["']\.\.\/gallery\/pet-gallery-preview-app["']\s*\)/)
    expect(mainSource).not.toMatch(/import\(\s*["']\.\/ai\/ai-credential-store["']\s*\)/)
    expect(mainSource).not.toMatch(/from\s+["']\.\/ai\/ai-credential-store["']/)
    expect(bootstrapSource).toMatch(/import\(\s*["']\.\/pet-chat-ai-responder["']\s*\)/)
    expect(bootstrapSource).not.toContain("from './pet-chat-ai-responder'")
    expect(bootstrapSource).not.toContain('from "./pet-chat-ai-responder"')
    expect(consoleBootstrapSource).toContain("mountPetConsoleApp")
    expect(rootConsoleBootstrapSource).toMatch(/from\s+["']\.\/bootstrap\/console-app["']/)
  })

  test("exposes native OpenAI-compatible and OpenCode Go chat only behind the AI gateway runner boundary", () => {
    const tauriAiCommandSource = readTauriAiCommandSources()
    const cargoManifest = readProjectFile("../../src-tauri/Cargo.toml")

    expect(tauriAiCommandSource).toContain("ai_complete_text_chat")
    expect(tauriAiCommandSource).toContain("OpenAiResponsesRequest")
    expect(tauriAiCommandSource).toContain("/responses")
    expect(tauriAiCommandSource).toContain("/chat/completions")
    expect(tauriAiCommandSource).toContain("OPENCODE_GO_BASE_URL")
    expect(tauriAiCommandSource).not.toContain(".config/opencode")
    expect(tauriAiCommandSource).not.toContain("opencode.json")
    expect(tauriAiCommandSource).not.toContain("auth.json")
    expect(cargoManifest).toContain("reqwest")
  })

  test("exposes native connection diagnostics without moving credentials into TypeScript args", () => {
    const tauriAiCommandSource = readTauriAiCommandSources()
    const diagnosticRunnerSource = readProjectFile("./ai-tauri-connection-test-runner.ts")

    expect(tauriAiCommandSource).toContain("ai_test_connection")
    expect(tauriAiCommandSource).toContain("ai_read_local_credentials")
    expect(tauriAiCommandSource).toContain("AI_LOCAL_CREDENTIALS_FILE")
    expect(tauriAiCommandSource).toContain("AiConnectionDiagnostic")
    expect(tauriAiCommandSource).toContain("AI_CONNECTION_TEST_TIMEOUT")
    expect(tauriAiCommandSource).toContain(".timeout(AI_CONNECTION_TEST_TIMEOUT)")
    expect(tauriAiCommandSource).toContain("request-timeout")
    expect(tauriAiCommandSource).toContain("credential_source")
    expect(tauriAiCommandSource).toContain("redact_ai_connection_base_url")
    expect(diagnosticRunnerSource).toContain("AI_TAURI_TEST_CONNECTION_COMMAND")
    expect(diagnosticRunnerSource).not.toContain("apiKey:")
    expect(diagnosticRunnerSource).not.toContain("request.apiKey")
  })

  test("keeps OpenCode Go model suggestions static without native catalog fetching", () => {
    const consoleBootstrapSource = readProjectFile("../bootstrap/console-app.ts")
    const tauriLibSource = readProjectFile("../../src-tauri/src/lib.rs")
    const tauriAiCommandSource = readTauriAiCommandSources()

    expect(consoleBootstrapSource).not.toContain("createTauriAiModelCatalogFetcher")
    expect(consoleBootstrapSource).not.toContain("aiModelListFetcher")
    expect(tauriLibSource).not.toContain("ai_fetch_public_model_catalog")
    expect(tauriAiCommandSource).not.toContain("ai_fetch_public_model_catalog")
    expect(tauriLibSource).not.toContain("OPENCODE_GO_PUBLIC_MODELS_ENDPOINT")
    expect(tauriAiCommandSource).not.toContain("OPENCODE_GO_PUBLIC_MODELS_ENDPOINT")
    expect(tauriLibSource).not.toContain("AI_LOCAL_HTTP_PROXY")
    expect(tauriAiCommandSource).not.toContain("AI_LOCAL_HTTP_PROXY")
    expect(tauriLibSource).not.toContain("127.0.0.1:7890")
    expect(tauriAiCommandSource).not.toContain("127.0.0.1:7890")
  })
})
