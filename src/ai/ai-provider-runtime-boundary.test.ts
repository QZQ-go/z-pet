import { readFileSync } from "node:fs"

import { describe, expect, test } from "vitest"

function readProjectFile(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8")
}

describe("AI provider runtime boundary", () => {
  test("keeps the default chat responder on the AI SDK streaming runner", () => {
    const responderSource = readProjectFile("../pet-chat-ai-responder.ts")

    expect(responderSource).toContain("createDefaultAiSdkTextStreamRunner")
    expect(responderSource).not.toContain("createTauriAiTextStreamRunner")
  })

  test("does not expose a native OpenAI-compatible chat command that bypasses the AI SDK adapter", () => {
    const tauriLibSource = readProjectFile("../../src-tauri/src/lib.rs")
    const cargoManifest = readProjectFile("../../src-tauri/Cargo.toml")

    expect(tauriLibSource).not.toContain("ai_complete_text_chat")
    expect(tauriLibSource).not.toContain("OpenAiCompatibleChatRequest")
    expect(cargoManifest).not.toContain("reqwest")
  })
})
