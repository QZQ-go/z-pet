import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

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

  test("exposes chat only through the Pi gateway runner boundary", () => {
    const tauriAiCommandSource = readTauriAiCommandSources()
    const cargoManifest = readProjectFile("../../src-tauri/Cargo.toml")

    expect(tauriAiCommandSource).toContain("ai_complete_text_chat")
    // ZP-2026-0129 retirement: the hand-written provider wire types and the
    // genai crate are gone; the locked Pi worker owns every protocol.
    expect(tauriAiCommandSource).toContain("pi_transport")
    expect(tauriAiCommandSource).toContain("OPENCODE_GO_BASE_URL")
    expect(tauriAiCommandSource).not.toContain("OpenAiResponsesRequest")
    expect(tauriAiCommandSource).not.toContain("genai_transport")
    expect(tauriAiCommandSource).not.toContain(".config/opencode")
    expect(tauriAiCommandSource).not.toContain("opencode.json")
    expect(tauriAiCommandSource).not.toContain("auth.json")
    expect(cargoManifest).toContain("reqwest")
    expect(cargoManifest).not.toContain("genai")
  })

  test("exposes native connection diagnostics without moving credentials into TypeScript args", () => {
    const tauriAiCommandSource = readTauriAiCommandSources()
    const diagnosticRunnerSource = readProjectFile("./ai-tauri-connection-test-runner.ts")
    const authStatusRunnerSource = readProjectFile("./ai-tauri-auth-status-runner.ts")

    expect(tauriAiCommandSource).toContain("ai_test_connection")
    expect(tauriAiCommandSource).toContain("ai_get_auth_status")
    // ZP-2026-0085：批量 secret-return / 整表写入命令不再出现在 AI 命令面。
    // ZP-2026-0165：单项明文解析命令也已退役，AI 命令面没有任何 secret 读回入口。
    expect(tauriAiCommandSource).not.toContain("ai_read_local_credentials")
    expect(tauriAiCommandSource).not.toContain("ai_write_local_credentials")
    expect(tauriAiCommandSource).not.toContain("ai_resolve_local_credential")
    expect(tauriAiCommandSource).not.toContain("authorize_ai_credential_resolution")
    expect(tauriAiCommandSource).not.toMatch(/fn ai_get_credential\b(?!_storage_health)/)
    expect(tauriAiCommandSource).toContain("ai_save_local_credential")
    expect(tauriAiCommandSource).toContain("ai_delete_local_credential")
    expect(tauriAiCommandSource).toContain("ai_list_local_credential_refs")
    expect(tauriAiCommandSource).toContain("authorize_ai_credential_mutation")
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
    expect(authStatusRunnerSource).toContain("AI_TAURI_AUTH_STATUS_COMMAND")
    expect(authStatusRunnerSource).not.toContain("apiKey:")
    expect(authStatusRunnerSource).not.toContain("request.apiKey")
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

  test("registers only intent credential commands on the Tauri handler (ZP-2026-0085)", () => {
    const tauriLibSource = readProjectFile("../../src-tauri/src/lib.rs")

    // 已移除的批量 secret-return / 整表写入 / 单项明文解析命令不得回到
    // invoke handler（行尾逗号锚定，避免误伤 ai_get_credential_storage_health）。
    for (const removedCommand of [
      "ai::ai_get_credential,",
      "ai::ai_set_credential,",
      "ai::ai_delete_credential,",
      "ai::ai_read_local_credentials,",
      "ai::ai_write_local_credentials,",
      "ai::ai_resolve_local_credential,",
    ]) {
      expect(tauriLibSource).not.toContain(removedCommand)
    }

    for (const intentCommand of [
      "ai::ai_save_local_credential,",
      "ai::ai_delete_local_credential,",
      "ai::ai_list_local_credential_refs,",
      "ai::ai_has_chat_credential,",
    ]) {
      expect(tauriLibSource).toContain(intentCommand)
    }
  })

  test("keeps credential values out of production frontend command references (ZP-2026-0085)", () => {
    // fileURLToPath 保留平台原生分隔符；URL pathname 在 Windows 上会得到
    // "/C:/..." 并被解析成 "C:\C:\..." 之类的无效路径。
    const frontendRoot = fileURLToPath(new URL("../", import.meta.url))
    const violations: string[] = []
    // 批量 secret-return 命令名不得再被任何前端生产源码引用；测试文件可以
    // 引用命令名做静态断言，但不允许引用旧实现工厂。
    const forbidden = [
      "createTauriKeychainAiCredentialPersistence",
      "createTauriLocalFileAiCredentialPersistence(",
    ]

    const walk = (directory: string): string[] => {
      const entries = readdirSync(directory, { withFileTypes: true })
      const files: string[] = []
      for (const entry of entries) {
        const entryPath = path.join(directory, entry.name)
        if (entry.isDirectory()) {
          files.push(...walk(entryPath))
        } else if (entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) {
          files.push(entryPath)
        }
      }
      return files
    }

    for (const file of walk(frontendRoot)) {
      const source = readFileSync(file, "utf8")
      if (forbidden.some((token) => source.includes(token))) {
        violations.push(file)
      }
    }
    // 已移除的命令字符串同样不得出现在任何生产源码里。
    const allFiles = [...walk(frontendRoot)]
    for (const file of allFiles) {
      const source = readFileSync(file, "utf8")
      if (
        source.includes("ai_read_local_credentials")
        || source.includes("ai_write_local_credentials")
        || source.includes("ai_resolve_local_credential")
      ) {
        violations.push(file)
      }
    }

    expect(
      violations,
      "以下前端文件仍引用已移除的凭据命令；请改用 intent 命令（ai_save_local_credential / ai_delete_local_credential / ai_list_local_credential_refs）：" +
        violations.join("、"),
    ).toEqual([])
  })

  test("keeps credential values out of native command diagnostics (ZP-2026-0085)", () => {
    const aiCommandSource = readProjectFile("../../src-tauri/src/commands/ai.rs")

    // 诊断 payload 只允许 ref 名与布尔存在性信号；凭据值变量不得进入
    // serde_json::json! payload（运行时由 record_ai_string_command_diagnostic 统一落库）。
    expect(aiCommandSource).toContain('"credentialPresent"')
    expect(aiCommandSource).toContain('"hasCredentialRef"')
    expect(aiCommandSource).not.toMatch(/"credential"\s*:\s*[a-z_][a-z0-9_]*,?\s*(credential|[a-z_]*key)/i)
    // 凭据值变量不得进入任何命令诊断 payload（ZP-2026-0165 后 renderer
    // 也没有解析明文的 IPC，返回值只能来自原生内部请求路径）。
    expect(aiCommandSource).not.toContain('"credentialValue"')
  })
})
