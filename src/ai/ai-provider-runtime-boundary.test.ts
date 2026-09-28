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
    // ZP-2026-0085：桌面默认 intent store——只持有 ref 存在性，明文按需
    // 单项解析，不再整表读进 WebView。
    expect(persistenceBootstrapSource).toContain("createTauriLocalFileAiCredentialIntentDriver")
    expect(persistenceBootstrapSource).toContain("createIntentAiCredentialStore")
    expect(persistenceBootstrapSource).not.toContain("createTauriLocalFileAiCredentialPersistence")
    expect(persistenceBootstrapSource).not.toContain("createPersistentAiCredentialStore")
    expect(persistenceBootstrapSource).not.toContain("createTauriKeychainAiCredentialPersistence")
    expect(responderSource).toContain("getDefaultAiPersistenceBootstrap")
    expect(responderSource).not.toContain("createIntentAiCredentialStore")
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
    // ZP-2026-0085：批量 secret-return / 整表写入命令不再出现在 AI 命令面；
    // 凭据 IPC 只保留单项 intent 命令。
    expect(tauriAiCommandSource).not.toContain("ai_read_local_credentials")
    expect(tauriAiCommandSource).not.toContain("ai_write_local_credentials")
    expect(tauriAiCommandSource).not.toContain("fn ai_get_credential")
    expect(tauriAiCommandSource).toContain("ai_save_local_credential")
    expect(tauriAiCommandSource).toContain("ai_delete_local_credential")
    expect(tauriAiCommandSource).toContain("ai_list_local_credential_refs")
    expect(tauriAiCommandSource).toContain("authorize_ai_credential_mutation")
    expect(tauriAiCommandSource).toContain("authorize_ai_credential_resolution")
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
