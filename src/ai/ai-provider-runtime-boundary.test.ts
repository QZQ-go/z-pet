import { readFileSync } from "node:fs"

import { describe, expect, test } from "vitest"

function readProjectFile(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8")
}

describe("AI provider runtime boundary", () => {
  test("keeps the default chat responder on the Tauri native streaming runner", () => {
    const responderSource = readProjectFile("../pet-chat-ai-responder.ts")

    expect(responderSource).toContain("createTauriAiTextStreamRunner")
  })

  test("uses the local z-pet credentials file as the default persisted AI credential backend", () => {
    const mainSource = readProjectFile("../main.ts")
    const responderSource = readProjectFile("../pet-chat-ai-responder.ts")

    expect(mainSource).toContain("createTauriLocalFileAiCredentialPersistence")
    expect(mainSource).not.toContain("createTauriKeychainAiCredentialPersistence")
    expect(responderSource).toContain("createTauriLocalFileAiCredentialPersistence")
    expect(responderSource).not.toContain("createTauriKeychainAiCredentialPersistence")
  })

  test("keeps provider modules lazy until the chat view mounts", () => {
    const mainSource = readProjectFile("../main.ts")
    const bootstrapSource = readProjectFile("../pet-chat-bootstrap.ts")

    expect(mainSource).toContain("mountDefaultPetChatApp")
    expect(bootstrapSource).toMatch(/import\(\s*["']\.\/pet-chat-ai-responder["']\s*\)/)
    expect(bootstrapSource).not.toContain("from './pet-chat-ai-responder'")
    expect(bootstrapSource).not.toContain('from "./pet-chat-ai-responder"')
  })

  test("exposes native OpenAI-compatible chat only behind the AI gateway runner boundary", () => {
    const tauriLibSource = readProjectFile("../../src-tauri/src/lib.rs")
    const cargoManifest = readProjectFile("../../src-tauri/Cargo.toml")

    expect(tauriLibSource).toContain("ai_complete_text_chat")
    expect(tauriLibSource).toContain("OpenAiResponsesRequest")
    expect(tauriLibSource).toContain("/responses")
    expect(tauriLibSource).not.toContain("/chat/completions")
    expect(cargoManifest).toContain("reqwest")
  })

  test("exposes native connection diagnostics without moving credentials into TypeScript args", () => {
    const tauriLibSource = readProjectFile("../../src-tauri/src/lib.rs")
    const diagnosticRunnerSource = readProjectFile("./ai-tauri-connection-test-runner.ts")

    expect(tauriLibSource).toContain("ai_test_connection")
    expect(tauriLibSource).toContain("ai_read_local_credentials")
    expect(tauriLibSource).toContain("AI_LOCAL_CREDENTIALS_FILE")
    expect(tauriLibSource).toContain("AiConnectionDiagnostic")
    expect(tauriLibSource).toContain("AI_CONNECTION_TEST_TIMEOUT")
    expect(tauriLibSource).toContain(".timeout(AI_CONNECTION_TEST_TIMEOUT)")
    expect(tauriLibSource).toContain("request-timeout")
    expect(tauriLibSource).toContain("credential_source")
    expect(tauriLibSource).toContain("redact_ai_connection_base_url")
    expect(diagnosticRunnerSource).toContain("AI_TAURI_TEST_CONNECTION_COMMAND")
    expect(diagnosticRunnerSource).not.toContain("apiKey:")
    expect(diagnosticRunnerSource).not.toContain("request.apiKey")
  })
})
