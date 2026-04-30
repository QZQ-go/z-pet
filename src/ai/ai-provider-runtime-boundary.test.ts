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

  test("exposes native OpenAI-compatible chat only behind the AI gateway runner boundary", () => {
    const tauriLibSource = readProjectFile("../../src-tauri/src/lib.rs")
    const cargoManifest = readProjectFile("../../src-tauri/Cargo.toml")

    expect(tauriLibSource).toContain("ai_complete_text_chat")
    expect(tauriLibSource).toContain("OpenAiResponsesRequest")
    expect(tauriLibSource).toContain("/responses")
    expect(tauriLibSource).not.toContain("/chat/completions")
    expect(cargoManifest).toContain("reqwest")
  })
})
