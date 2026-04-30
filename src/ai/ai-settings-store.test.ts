import { describe, expect, test } from "vitest"

import {
  AI_SETTINGS_KEY,
  createDefaultAiSettingsSnapshot,
  createStorageAiSettingsStore,
  sanitizeAiSettingsSnapshot,
} from "./ai-settings-store"

function createStorageStub(): Storage {
  const map = new Map<string, string>()

  return {
    get length() {
      return map.size
    },
    clear() {
      map.clear()
    },
    getItem(key) {
      return map.get(key) ?? null
    },
    key(index) {
      return Array.from(map.keys())[index] ?? null
    },
    removeItem(key) {
      map.delete(key)
    },
    setItem(key, value) {
      map.set(key, value)
    },
  }
}

describe("AI settings store", () => {
  test("creates the default OpenAI-compatible settings snapshot", () => {
    expect(createDefaultAiSettingsSnapshot()).toEqual({
      providerId: "openai-compatible",
      modelId: "openai/gpt-5.5",
      baseURL: "https://api.wecodemaster.com/v1",
    })
  })

  test("sanitizes provider, model, and OpenAI-compatible baseURL settings", () => {
    expect(sanitizeAiSettingsSnapshot({
      providerId: "openai-compatible",
      modelId: " local-model ",
      baseURL: " http://localhost:11434/v1 ",
    })).toEqual({
      providerId: "openai-compatible",
      modelId: "local-model",
      baseURL: "http://localhost:11434/v1",
    })
    expect(sanitizeAiSettingsSnapshot({ providerId: "unknown", modelId: "" })).toEqual({
      providerId: "openai-compatible",
      modelId: "openai/gpt-5.5",
      baseURL: "https://api.wecodemaster.com/v1",
    })
  })

  test("fills the default OpenAI-compatible baseURL when it is missing", () => {
    expect(sanitizeAiSettingsSnapshot({
      providerId: "openai-compatible",
      modelId: "openai/gpt-5.5",
    })).toEqual({
      providerId: "openai-compatible",
      modelId: "openai/gpt-5.5",
      baseURL: "https://api.wecodemaster.com/v1",
    })
  })

  test("persists app-scoped AI settings without storing API keys", () => {
    const storage = createStorageStub()
    const store = createStorageAiSettingsStore(storage)

    store.setSnapshot({
      providerId: "anthropic",
      modelId: "claude-sonnet-4-5",
      baseURL: "https://ignored.example/v1",
      apiKey: "secret-key-that-must-not-persist",
    })

    expect(store.getSnapshot()).toEqual({
      providerId: "anthropic",
      modelId: "claude-sonnet-4-5",
    })
    expect(storage.getItem(AI_SETTINGS_KEY)).not.toContain("secret-key-that-must-not-persist")
  })
})
