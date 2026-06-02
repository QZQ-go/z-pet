import { describe, expect, test } from "vitest"

import {
  AI_SETTINGS_KEY,
  createDefaultAiSettingsSnapshot,
  createMemoryAiSettingsStore,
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

function withoutCredentialRefs<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map(withoutCredentialRefs) as T
  }

  if (value && typeof value === "object") {
    const next: Record<string, unknown> = {}

    for (const [key, item] of Object.entries(value)) {
      if (key !== "credentialRef") {
        next[key] = withoutCredentialRefs(item)
      }
    }

    return next as T
  }

  return value
}

function withoutModelMetadata<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map(withoutModelMetadata) as T
  }

  if (value && typeof value === "object") {
    const next: Record<string, unknown> = {}

    for (const [key, item] of Object.entries(value)) {
      if (key !== "models") {
        next[key] = withoutModelMetadata(item)
      }
    }

    return next as T
  }

  return value
}

function legacyConfigurationShape<T>(value: T): T {
  return withoutModelMetadata(withoutCredentialRefs(value))
}

describe("AI settings store", () => {
  test("creates the default OpenAI settings snapshot", () => {
    expect(createDefaultAiSettingsSnapshot()).toEqual({
      providerId: "openai",
      modelId: "gpt-4o-mini",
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
      providerId: "openai",
      modelId: "gpt-4o-mini",
    })
  })

  test("does not invent a default OpenAI-compatible baseURL when it is missing", () => {
    expect(sanitizeAiSettingsSnapshot({
      providerId: "openai-compatible",
      modelId: "gpt-4o-mini",
    })).toEqual({
      providerId: "openai-compatible",
      modelId: "gpt-4o-mini",
    })
  })

  test("infers and migrates OpenCode Go as a service preset over OpenAI-compatible", () => {
    expect(sanitizeAiSettingsSnapshot({
      providerId: "openai-compatible",
      modelId: "deepseek-v4-flash",
      apiFormat: "openai-chat-completions",
      baseURL: " https://opencode.ai/zen/go/v1/chat/completions ",
    })).toEqual({
      providerId: "openai-compatible",
      servicePresetId: "opencode-go",
      modelId: "deepseek-v4-flash",
      apiFormat: "openai-chat-completions",
      baseURL: "https://opencode.ai/zen/go/v1",
    })

    expect(sanitizeAiSettingsSnapshot({
      providerId: "opencode-go",
      modelId: "deepseek-v4-flash",
    })).toEqual({
      providerId: "openai-compatible",
      servicePresetId: "opencode-go",
      modelId: "deepseek-v4-flash",
      apiFormat: "openai-chat-completions",
      baseURL: "https://opencode.ai/zen/go/v1",
    })
  })

  test("persists explicit non-sensitive API format overrides", () => {
    const store = createMemoryAiSettingsStore()
    const configuration = store.saveConfiguration({
      providerId: "openai-compatible",
      serviceName: "本地模型桥",
      modelId: "local-model",
      apiFormat: "openai-chat-completions",
      baseURL: "http://localhost:11434/v1",
      apiKey: "secret-key-that-must-not-persist",
    })

    expect(withoutCredentialRefs(store.getSnapshot())).toEqual({
      providerId: "openai-compatible",
      modelId: "local-model",
      apiFormat: "openai-chat-completions",
      baseURL: "http://localhost:11434/v1",
    })
    expect(legacyConfigurationShape(store.getConfigurations())).toEqual([
      {
        id: configuration.id,
        providerId: "openai-compatible",
        serviceName: "本地模型桥",
        modelId: "local-model",
        modelIds: ["local-model"],
        apiFormat: "openai-chat-completions",
        baseURL: "http://localhost:11434/v1",
      },
    ])

    const anthropicConfiguration = store.saveConfiguration({
      providerId: "anthropic",
      serviceName: "Anthropic",
      modelId: "claude-sonnet-4-5",
      apiFormat: "anthropic-messages",
      baseURL: "https://anthropic-compatible.example/v1",
      apiKey: "secret-key-that-must-not-persist",
    })

    const geminiConfiguration = store.saveConfiguration({
      providerId: "gemini",
      serviceName: "Google Gemini",
      modelId: "gemini-2.5-flash",
      apiFormat: "gemini-generate-content",
      apiKey: "secret-key-that-must-not-persist",
    })

    expect(withoutCredentialRefs(store.getSnapshot())).toEqual({
      providerId: "gemini",
      modelId: "gemini-2.5-flash",
      apiFormat: "gemini-generate-content",
    })
    const configurations = store.getConfigurations()
    expect(configurations[configurations.length - 2]).toMatchObject({
      id: anthropicConfiguration.id,
      credentialRef: anthropicConfiguration.credentialRef,
      providerId: "anthropic",
      serviceName: "Anthropic",
      modelId: "claude-sonnet-4-5",
      modelIds: ["claude-sonnet-4-5"],
      apiFormat: "anthropic-messages",
      baseURL: "https://anthropic-compatible.example/v1",
    })
    expect(configurations[configurations.length - 1]).toMatchObject({
      id: geminiConfiguration.id,
      credentialRef: geminiConfiguration.credentialRef,
      providerId: "gemini",
      serviceName: "Google Gemini",
      modelId: "gemini-2.5-flash",
      modelIds: ["gemini-2.5-flash"],
      apiFormat: "gemini-generate-content",
    })
  })

  test("keeps custom service names separate from provider routing", () => {
    const store = createMemoryAiSettingsStore()

    const configuration = store.saveConfiguration({
      providerId: "openai-compatible",
      serviceName: "家用 OpenAI 桥接",
      modelId: "local-model",
      baseURL: "http://localhost:11434/v1",
    })

    expect(legacyConfigurationShape(store.getConfigurations())).toEqual([
      {
        id: configuration.id,
        providerId: "openai-compatible",
        serviceName: "家用 OpenAI 桥接",
        modelId: "local-model",
        modelIds: ["local-model"],
        baseURL: "http://localhost:11434/v1",
      },
    ])
    expect(withoutCredentialRefs(store.getSnapshot())).toEqual({
      providerId: "openai-compatible",
      modelId: "local-model",
      baseURL: "http://localhost:11434/v1",
    })
  })

  test("groups models under the same service connection instead of duplicating configurations", () => {
    const store = createMemoryAiSettingsStore()
    const firstConfiguration = store.saveConfiguration({
      providerId: "openai-compatible",
      serviceName: "ICU",
      modelId: "gpt-5.4",
      apiFormat: "openai-responses",
      baseURL: "https://rehdasu.cn/v1",
    })
    const secondConfiguration = store.saveConfiguration({
      providerId: "openai-compatible",
      serviceName: "ICU",
      modelId: "gpt-5.5",
      apiFormat: "openai-responses",
      baseURL: "https://rehdasu.cn/v1",
    })

    expect(secondConfiguration.id).toBe(firstConfiguration.id)
    expect(legacyConfigurationShape(store.getConfigurations())).toEqual([
      {
        id: firstConfiguration.id,
        providerId: "openai-compatible",
        serviceName: "ICU",
        modelId: "gpt-5.5",
        modelIds: ["gpt-5.5", "gpt-5.4"],
        apiFormat: "openai-responses",
        baseURL: "https://rehdasu.cn/v1",
      },
    ])
    expect(withoutCredentialRefs(store.getSnapshot())).toEqual({
      providerId: "openai-compatible",
      modelId: "gpt-5.5",
      apiFormat: "openai-responses",
      baseURL: "https://rehdasu.cn/v1",
    })
  })

  test("groups omitted default API format and explicit default API format as one connection", () => {
    const store = createMemoryAiSettingsStore()
    const firstConfiguration = store.saveConfiguration({
      providerId: "openai-compatible",
      serviceName: "ICU",
      modelId: "gpt-5.4",
      baseURL: "https://rehdasu.cn/v1",
    })
    const secondConfiguration = store.saveConfiguration({
      providerId: "openai-compatible",
      serviceName: "ICU",
      modelId: "gpt-5.5",
      apiFormat: "openai-responses",
      baseURL: "https://rehdasu.cn/v1",
    })

    expect(secondConfiguration.id).toBe(firstConfiguration.id)
    expect(legacyConfigurationShape(store.getConfigurations())).toEqual([
      {
        id: firstConfiguration.id,
        providerId: "openai-compatible",
        serviceName: "ICU",
        modelId: "gpt-5.5",
        modelIds: ["gpt-5.5", "gpt-5.4"],
        apiFormat: "openai-responses",
        baseURL: "https://rehdasu.cn/v1",
      },
    ])
  })

  test("stores an optional title task model by connection and model reference", () => {
    const store = createMemoryAiSettingsStore()
    const configuration = store.saveConfiguration({
      providerId: "openai-compatible",
      serviceName: "ICU",
      modelId: "gpt-5.5",
      modelIds: ["gpt-5.5", "gpt-5.4"],
      models: [
        { id: "gpt-5.5", enabled: true, source: "manual" },
        { id: "gpt-5.4", enabled: true, source: "manual" },
      ],
      apiFormat: "openai-responses",
      baseURL: "https://rehdasu.cn/v1",
      apiKey: "secret-key-that-must-not-persist",
    })

    expect(store.getTitleTaskModel()).toBeNull()
    store.setTitleTaskModel({
      configurationId: configuration.id,
      modelId: "gpt-5.4",
      providerId: "should-not-persist",
      baseURL: "https://should-not-persist.example",
      apiKey: "secret-key-that-must-not-persist",
    })

    expect(store.getTitleTaskModel()).toEqual({
      configurationId: configuration.id,
      modelId: "gpt-5.4",
    })
    expect(JSON.stringify(store.getTitleTaskModel())).not.toContain("secret-key-that-must-not-persist")
    expect(JSON.stringify(store.getTitleTaskModel())).not.toContain("should-not-persist")
  })

  test("drops invalid title task model references when models or configurations disappear", () => {
    const store = createMemoryAiSettingsStore()
    const configuration = store.saveConfiguration({
      providerId: "anthropic",
      serviceName: "Anthropic",
      modelId: "claude-sonnet-4-5",
      models: [
        { id: "claude-sonnet-4-5", enabled: true, source: "recommended" },
        { id: "claude-haiku-4-5", enabled: true, source: "manual" },
      ],
    })

    store.setTitleTaskModel({
      configurationId: configuration.id,
      modelId: "missing-model",
    })
    expect(store.getTitleTaskModel()).toBeNull()

    store.setTitleTaskModel({
      configurationId: configuration.id,
      modelId: "claude-haiku-4-5",
    })
    expect(store.getTitleTaskModel()).toEqual({
      configurationId: configuration.id,
      modelId: "claude-haiku-4-5",
    })

    expect(createMemoryAiSettingsStore({
      activeConfigurationId: configuration.id,
      titleTaskModel: {
        configurationId: configuration.id,
        modelId: "claude-haiku-4-5",
      },
      configurations: [
        {
          ...configuration,
          models: [
            { id: "claude-sonnet-4-5", enabled: true, source: "recommended" },
            { id: "claude-haiku-4-5", enabled: false, source: "manual" },
          ],
        },
      ],
    }).getTitleTaskModel()).toBeNull()

    store.setTitleTaskModel({
      configurationId: configuration.id,
      modelId: "claude-sonnet-4-5",
    })
    store.deleteConfiguration(configuration.id)
    expect(store.getTitleTaskModel()).toBeNull()
  })

  test("assigns connection-level credential refs and preserves explicit refs while merging", () => {
    const store = createMemoryAiSettingsStore()
    const firstConfiguration = store.saveConfiguration({
      providerId: "openai-compatible",
      serviceName: "ICU",
      modelId: "gpt-5.4",
      apiFormat: "openai-responses",
      baseURL: "https://rehdasu.cn/v1",
      credentialRef: "ai-connection:icu-stable",
    })
    const secondConfiguration = store.saveConfiguration({
      providerId: "openai-compatible",
      serviceName: "ICU",
      modelId: "gpt-5.5",
      apiFormat: "openai-responses",
      baseURL: "https://rehdasu.cn/v1",
    })

    expect(secondConfiguration.id).toBe(firstConfiguration.id)
    expect(store.getConfigurations()[0]?.credentialRef).toBe("ai-connection:icu-stable")
    expect(store.getSnapshot().credentialRef).toBe("ai-connection:icu-stable")
  })

  test("drops API format overrides that are not supported by the selected provider preset", () => {
    expect(sanitizeAiSettingsSnapshot({
      providerId: "openai",
      modelId: "gpt-4o-mini",
      apiFormat: "openai-responses",
    })).toEqual({
      providerId: "openai",
      modelId: "gpt-4o-mini",
    })

    expect(sanitizeAiSettingsSnapshot({
      providerId: "gemini",
      modelId: "gemini-2.5-flash",
      apiFormat: "anthropic-messages",
    })).toEqual({
      providerId: "gemini",
      modelId: "gemini-2.5-flash",
    })

    expect(sanitizeAiSettingsSnapshot({
      providerId: "gemini",
      modelId: "gemini-2.5-flash",
      apiFormat: "ai-sdk-adapter-fallback",
    })).toEqual({
      providerId: "gemini",
      modelId: "gemini-2.5-flash",
      apiFormat: "ai-sdk-adapter-fallback",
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

    expect(withoutCredentialRefs(store.getSnapshot())).toEqual({
      providerId: "anthropic",
      modelId: "claude-sonnet-4-5",
      baseURL: "https://ignored.example/v1",
    })
    expect(storage.getItem(AI_SETTINGS_KEY)).not.toContain("secret-key-that-must-not-persist")
  })

  test("saves multiple AI configurations and activates one as the current snapshot", () => {
    const store = createMemoryAiSettingsStore()

    const anthropicConfig = store.saveConfiguration({
      providerId: "anthropic",
      serviceName: "Anthropic",
      modelId: " claude-sonnet-4-5 ",
      apiKey: "secret-key-that-must-not-persist",
    })
    const compatibleConfig = store.saveConfiguration({
      providerId: "openai-compatible",
      serviceName: "OpenAI-compatible endpoint",
      modelId: " local-model ",
      baseURL: " http://localhost:11434/v1 ",
    })

    expect(legacyConfigurationShape(store.getConfigurations())).toEqual([
      {
        id: anthropicConfig.id,
        providerId: "anthropic",
        serviceName: "Anthropic",
        modelId: "claude-sonnet-4-5",
        modelIds: ["claude-sonnet-4-5"],
        baseURL: "https://api.anthropic.com/v1",
      },
      {
        id: compatibleConfig.id,
        providerId: "openai-compatible",
        serviceName: "OpenAI-compatible endpoint",
        modelId: "local-model",
        modelIds: ["local-model"],
        baseURL: "http://localhost:11434/v1",
      },
    ])

    store.activateConfiguration(anthropicConfig.id)

    expect(withoutCredentialRefs(store.getSnapshot())).toEqual({
      providerId: "anthropic",
      modelId: "claude-sonnet-4-5",
      baseURL: "https://api.anthropic.com/v1",
    })
  })

  test("deactivates the current AI configuration without deleting it", () => {
    const store = createMemoryAiSettingsStore()
    const anthropicConfig = store.saveConfiguration({
      providerId: "anthropic",
      serviceName: "Anthropic",
      modelId: "claude-sonnet-4-5",
    })

    store.deactivateConfiguration(anthropicConfig.id)

    expect(store.getActiveConfigurationId()).toBeNull()
    expect(legacyConfigurationShape(store.getConfigurations())).toEqual([
      {
        id: anthropicConfig.id,
        providerId: "anthropic",
        serviceName: "Anthropic",
        modelId: "claude-sonnet-4-5",
        modelIds: ["claude-sonnet-4-5"],
        baseURL: "https://api.anthropic.com/v1",
      },
    ])
    expect(withoutCredentialRefs(store.getSnapshot())).toEqual(createDefaultAiSettingsSnapshot())

    store.deactivateConfiguration(anthropicConfig.id)
    expect(store.getActiveConfigurationId()).toBeNull()
  })

  test("persists saved AI configurations without API keys and migrates legacy snapshots", () => {
    const storage = createStorageStub()
    const store = createStorageAiSettingsStore(storage)

    const savedConfig = store.saveConfiguration({
      providerId: "openai-compatible",
      serviceName: "OpenAI-compatible endpoint",
      modelId: "local-model",
      baseURL: "http://localhost:11434/v1",
      apiKey: "secret-key-that-must-not-persist",
    })
    store.activateConfiguration(savedConfig.id)

    const persisted = storage.getItem(AI_SETTINGS_KEY)
    expect(persisted).not.toContain("secret-key-that-must-not-persist")
    expect(legacyConfigurationShape(createStorageAiSettingsStore(storage).getConfigurations())).toEqual([
      {
        id: savedConfig.id,
        providerId: "openai-compatible",
        serviceName: "OpenAI-compatible endpoint",
        modelId: "local-model",
        modelIds: ["local-model"],
        baseURL: "http://localhost:11434/v1",
      },
    ])

    const legacyStorage = createStorageStub()
    legacyStorage.setItem(AI_SETTINGS_KEY, JSON.stringify({
      providerId: "anthropic",
      modelId: "claude-sonnet-4-5",
      baseURL: "https://ignored.example/v1",
    }))

    expect(legacyConfigurationShape(createStorageAiSettingsStore(legacyStorage).getConfigurations())).toEqual([
      {
        id: expect.any(String),
        providerId: "anthropic",
        serviceName: "Anthropic",
        modelId: "claude-sonnet-4-5",
        modelIds: ["claude-sonnet-4-5"],
        baseURL: "https://ignored.example/v1",
      },
    ])
  })

  test("migrates legacy flat configurations into grouped service connections", () => {
    const legacyStorage = createStorageStub()
    legacyStorage.setItem(AI_SETTINGS_KEY, JSON.stringify({
      activeConfigurationId: "legacy-icu-gpt-5.4",
      configurations: [
        {
          id: "legacy-icu-gpt-5.4",
          providerId: "openai-compatible",
          serviceName: "ICU",
          modelId: "gpt-5.4",
          apiFormat: "openai-responses",
          baseURL: "https://rehdasu.cn/v1",
        },
        {
          id: "legacy-icu-gpt-5.5",
          providerId: "openai-compatible",
          serviceName: "ICU",
          modelId: "gpt-5.5",
          apiFormat: "openai-responses",
          baseURL: "https://rehdasu.cn/v1",
        },
        {
          id: "legacy-opencode-deepseek",
          providerId: "openai-compatible",
          serviceName: "opencode go",
          modelId: "deepseek-v4-flash",
          apiFormat: "openai-chat-completions",
          baseURL: "https://api.opencodigo.example/v1",
        },
        {
          id: "legacy-opencode-glm",
          providerId: "openai-compatible",
          serviceName: "opencode go",
          modelId: "glm-4.5",
          apiFormat: "openai-chat-completions",
          baseURL: "https://api.opencodigo.example/v1",
        },
      ],
    }))

    const store = createStorageAiSettingsStore(legacyStorage)
    const configurations = store.getConfigurations()
    const icuConfiguration = configurations.find((configuration) => configuration.serviceName === "ICU")
    const opencodeConfiguration = configurations.find((configuration) => configuration.serviceName === "opencode go")

    expect(configurations).toHaveLength(2)
    expect(icuConfiguration).toMatchObject({
      providerId: "openai-compatible",
      serviceName: "ICU",
      modelId: "gpt-5.4",
      modelIds: ["gpt-5.4", "gpt-5.5"],
      apiFormat: "openai-responses",
      baseURL: "https://rehdasu.cn/v1",
    })
    expect(opencodeConfiguration).toMatchObject({
      providerId: "openai-compatible",
      serviceName: "opencode go",
      modelId: "glm-4.5",
      modelIds: ["glm-4.5", "deepseek-v4-flash"],
      apiFormat: "openai-chat-completions",
      baseURL: "https://api.opencodigo.example/v1",
    })
    expect(store.getActiveConfigurationId()).toBe(icuConfiguration?.id)
    expect(withoutCredentialRefs(store.getSnapshot())).toEqual({
      providerId: "openai-compatible",
      modelId: "gpt-5.4",
      apiFormat: "openai-responses",
      baseURL: "https://rehdasu.cn/v1",
    })
  })

  test("persists connection model metadata while keeping modelIds compatible", () => {
    const store = createMemoryAiSettingsStore()

    const configuration = store.saveConfiguration({
      providerId: "openai-compatible",
      serviceName: "ICU",
      modelId: "remote-alpha",
      apiFormat: "openai-responses",
      baseURL: "https://api.example.com/v1",
      modelIds: ["remote-alpha", "manual-model"],
      models: [
        {
          id: "remote-alpha",
          displayName: "Remote Alpha",
          enabled: true,
          source: "remote",
          contextWindowTokens: 128000,
          maxOutputTokens: 16000,
          supportsToolCalls: true,
          supportsVision: false,
          lastSeenAt: "2026-05-18T00:00:00.000Z",
        },
      {
        id: "manual-model",
        enabled: true,
        source: "manual",
        apiFormat: "anthropic-messages",
        modelAlias: "local",
        upstreamModelId: "provider-local-model",
      },
        {
          id: "disabled-model",
          enabled: false,
          source: "remote",
        },
      ],
    })

    expect(configuration.modelIds).toEqual(["remote-alpha", "manual-model"])
    expect(configuration.models).toEqual([
      {
        id: "remote-alpha",
        displayName: "Remote Alpha",
        enabled: true,
        source: "remote",
        contextWindowTokens: 128000,
        maxOutputTokens: 16000,
        supportsToolCalls: true,
        supportsVision: false,
        lastSeenAt: "2026-05-18T00:00:00.000Z",
      },
        {
          id: "manual-model",
          enabled: true,
          source: "manual",
          apiFormat: "anthropic-messages",
          modelAlias: "local",
          upstreamModelId: "provider-local-model",
        },
      {
        id: "disabled-model",
        enabled: false,
        source: "remote",
      },
    ])
  })

  test("preserves model-level API format overrides in active snapshots", () => {
    const store = createMemoryAiSettingsStore()
    const configuration = store.saveConfiguration({
      providerId: "openai-compatible",
      servicePresetId: "opencode-go",
      serviceName: "OpenCode Go",
      modelId: "minimax-m2.7",
      apiFormat: "openai-chat-completions",
      baseURL: "https://opencode.ai/zen/go/v1",
      models: [
        {
          id: "deepseek-v4-flash",
          enabled: true,
          source: "recommended",
        },
        {
          id: "minimax-m2.7",
          enabled: true,
          source: "manual",
          apiFormat: "anthropic-messages",
        },
      ],
    })

    expect(configuration.models).toContainEqual({
      id: "minimax-m2.7",
      enabled: true,
      source: "manual",
      apiFormat: "anthropic-messages",
    })
    expect(withoutCredentialRefs(store.getSnapshot())).toMatchObject({
      providerId: "openai-compatible",
      servicePresetId: "opencode-go",
      modelId: "minimax-m2.7",
      apiFormat: "openai-chat-completions",
      baseURL: "https://opencode.ai/zen/go/v1",
    })
  })

  test("deletes configurations and keeps a valid active snapshot", () => {
    const store = createMemoryAiSettingsStore()
    const anthropicConfig = store.saveConfiguration({
      providerId: "anthropic",
      serviceName: "Anthropic",
      modelId: "claude-sonnet-4-5",
    })
    const compatibleConfig = store.saveConfiguration({
      providerId: "openai-compatible",
      serviceName: "OpenAI-compatible endpoint",
      modelId: "local-model",
      baseURL: "http://localhost:11434/v1",
    })
    store.activateConfiguration(anthropicConfig.id)

    store.deleteConfiguration(anthropicConfig.id)

    expect(legacyConfigurationShape(store.getConfigurations())).toEqual([
      {
        id: compatibleConfig.id,
        providerId: "openai-compatible",
        serviceName: "OpenAI-compatible endpoint",
        modelId: "local-model",
        modelIds: ["local-model"],
        baseURL: "http://localhost:11434/v1",
      },
    ])
    expect(withoutCredentialRefs(store.getSnapshot())).toEqual({
      providerId: "openai-compatible",
      modelId: "local-model",
      baseURL: "http://localhost:11434/v1",
    })
  })
})
