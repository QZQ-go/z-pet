import { describe, expect, test } from "vitest"

import {
  AI_SETTINGS_KEY,
  type AiSettingsConfiguration,
  createDefaultAiSettingsSnapshot,
  createMemoryAiSettingsStore,
  createStorageAiSettingsStore,
  sanitizeAiSettingsSnapshot,
  resolveAiModelSelection,
  resolveAiModelPoolCandidates,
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
      if (key !== "models" && key !== "testRevision" && key !== "connectionTest" && key !== "modelTests") {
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
  test("migrates legacy selection into a stable ordered model pool and retains disabled members", () => {
    const store = createMemoryAiSettingsStore({
      configurations: [
        { id: "first", credentialRef: "ai-connection:first", providerId: "openai", modelId: "a", modelIds: ["a", "b"] },
        { id: "second", credentialRef: "ai-connection:second", providerId: "anthropic", modelId: "c", modelIds: ["c"] },
      ],
      lastUsedModel: { configurationId: "second", modelId: "c" },
    })
    expect(store.getModelPoolOrder()).toEqual([
      { configurationId: "second", modelId: "c" },
      { configurationId: "first", modelId: "a" },
      { configurationId: "first", modelId: "b" },
    ])
    const reordered = [
      { configurationId: "first", modelId: "b" },
      { configurationId: "first", modelId: "a" },
      { configurationId: "second", modelId: "c" },
    ]
    store.setModelPoolOrder(reordered)
    expect(createMemoryAiSettingsStore({ configurations: store.getConfigurations(), modelPoolOrder: store.getModelPoolOrder() })
      .getModelPoolOrder()).toEqual(reordered)
    store.saveConfiguration({ ...store.getConfigurations()[0], models: store.getConfigurations()[0].models.map((model) => ({ ...model, enabled: false })) })
    expect(store.getModelPoolOrder()).toEqual(reordered)
    store.setModelPoolOrder([...reordered, reordered[0], { configurationId: "missing", modelId: "stale" }])
    expect(store.getModelPoolOrder()).toEqual(reordered)
  })

  test("migrates the enabled legacy fixed default ahead of the recent model", () => {
    const store = createMemoryAiSettingsStore({
      configurations: [
        { id: "first", credentialRef: "ai-connection:first", providerId: "openai", modelId: "a" },
        { id: "second", credentialRef: "ai-connection:second", providerId: "anthropic", modelId: "b" },
      ],
      defaultChatModel: { configurationId: "first", modelId: "a" },
      lastUsedModel: { configurationId: "second", modelId: "b" },
    })
    expect(store.getModelPoolOrder()).toEqual([
      { configurationId: "first", modelId: "a" },
      { configurationId: "second", modelId: "b" },
    ])
  })

  test("returns enabled candidates without removing disabled pool members", () => {
    const store = createMemoryAiSettingsStore({ configurations: [
      { id: "first", credentialRef: "ai-connection:first", providerId: "openai", modelId: "a", modelIds: ["a", "b"] },
    ] })
    const [first, second] = store.getModelPoolOrder()
    store.saveConfiguration({ ...store.getConfigurations()[0], models: store.getConfigurations()[0].models.map((model) => ({ ...model, enabled: model.id !== "a" })) })
    expect(resolveAiModelPoolCandidates(store).map(({ configuration, model }) => [configuration.id, model.id]))
      .toEqual([[second.configurationId, second.modelId]])
    expect(store.getModelPoolOrder()).toEqual([first, second])
  })

  test("creates the default OpenAI settings snapshot", () => {
    expect(createDefaultAiSettingsSnapshot()).toEqual({
      providerId: "openai",
      modelId: "gpt-6.2-sol",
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
      modelId: "gpt-6.2-sol",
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

  // ZP-2026-0087：自定义 OpenAI 兼容服务的连接级认证模式。
  test("persists non-default auth policies only for custom OpenAI-compatible services", () => {
    expect(sanitizeAiSettingsSnapshot({
      providerId: "openai-compatible",
      servicePresetId: "custom-openai-compatible",
      modelId: "local-model",
      baseURL: "http://gateway.internal/v1",
      authPolicy: "none",
    })).toMatchObject({
      servicePresetId: "custom-openai-compatible",
      authPolicy: "none",
    })
    expect(sanitizeAiSettingsSnapshot({
      providerId: "openai-compatible",
      servicePresetId: "custom-openai-compatible",
      modelId: "local-model",
      baseURL: "http://gateway.internal/v1",
      authPolicy: "optional",
    })).toMatchObject({ authPolicy: "optional" })
    // "required" 是预设默认值，保持快照省略。
    expect(sanitizeAiSettingsSnapshot({
      providerId: "openai-compatible",
      servicePresetId: "custom-openai-compatible",
      modelId: "local-model",
      baseURL: "http://gateway.internal/v1",
      authPolicy: "required",
    })).not.toHaveProperty("authPolicy")
    // 品牌预设不接受认证模式覆盖。
    expect(sanitizeAiSettingsSnapshot({
      providerId: "openai-compatible",
      servicePresetId: "deepseek",
      modelId: "deepseek-v4-flash",
      authPolicy: "none",
    })).not.toHaveProperty("authPolicy")
    expect(sanitizeAiSettingsSnapshot({
      providerId: "openai-compatible",
      servicePresetId: "custom-openai-compatible",
      modelId: "local-model",
      baseURL: "http://gateway.internal/v1",
      authPolicy: "bogus",
    })).not.toHaveProperty("authPolicy")
  })

  test("keeps the custom auth policy on the active configuration snapshot", () => {
    const store = createMemoryAiSettingsStore()
    const saved = store.saveConfiguration({
      providerId: "openai-compatible",
      servicePresetId: "custom-openai-compatible",
      serviceName: "内网网关",
      modelId: "local-model",
      baseURL: "http://gateway.internal/v1",
      authPolicy: "none",
    })
    store.setLastUsedModel({ configurationId: saved.id, modelId: "local-model" })

    expect(saved.authPolicy).toBe("none")
    expect(store.getSnapshot()).toMatchObject({ authPolicy: "none" })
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
      baseURL: "https://opencode.ai/inference/go/openai/v1",
    })

    expect(sanitizeAiSettingsSnapshot({
      providerId: "openai-compatible",
      servicePresetId: "opencode-go",
      modelId: "kimi-k3",
      baseURL: "https://opencode.ai/zen/go/v1",
    })).toMatchObject({
      servicePresetId: "opencode-go",
      modelId: "kimi-k3",
      baseURL: "https://opencode.ai/inference/go/openai/v1",
    })

    expect(sanitizeAiSettingsSnapshot({
      providerId: "openai-compatible",
      modelId: "kimi-k3",
      baseURL: "https://opencode.ai/zen/go/v1/",
    })).toMatchObject({
      servicePresetId: "opencode-go",
      baseURL: "https://opencode.ai/inference/go/openai/v1",
    })

    expect(sanitizeAiSettingsSnapshot({
      providerId: "opencode-go",
      modelId: "deepseek-v4-flash",
    })).toEqual({
      providerId: "openai-compatible",
      servicePresetId: "opencode-go",
      modelId: "deepseek-v4-flash",
      apiFormat: "openai-chat-completions",
      baseURL: "https://opencode.ai/inference/go/openai/v1",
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
      providerId: "openai-compatible",
      modelId: "local-model",
      apiFormat: "openai-chat-completions",
      baseURL: "http://localhost:11434/v1",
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
      modelId: "gpt-5.4",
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
      apiFormat: "anthropic-messages",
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

    // ZP-2026-0129: the retired SDK adapter format is no longer a supported
    // override, so a legacy value is dropped instead of persisted.
    expect(sanitizeAiSettingsSnapshot({
      providerId: "gemini",
      modelId: "gemini-2.5-flash",
      apiFormat: "ai-sdk-adapter-fallback",
    })).toEqual({
      providerId: "gemini",
      modelId: "gemini-2.5-flash",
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
        thinkingIntensity: "off",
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
        added: true,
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
          added: true,
          enabled: true,
          source: "manual",
          apiFormat: "anthropic-messages",
          thinkingIntensity: "off",
          modelAlias: "local",
          upstreamModelId: "provider-local-model",
        },
      {
        id: "disabled-model",
        added: false,
        enabled: false,
        source: "remote",
      },
    ])
  })

  test("preserves the existing intensity settings and persists bounded reasoning profiles", () => {
    const store = createMemoryAiSettingsStore()
    const valid = store.saveConfiguration({
      providerId: "openai-compatible",
      servicePresetId: "deepseek",
      modelId: "deepseek-flash",
      apiFormat: "openai-chat-completions",
      baseURL: "https://api.deepseek.com",
      models: [{
        id: "deepseek-flash",
        enabled: true,
        source: "recommended",
        thinkingIntensity: "light",
        reasoningProfile: {
          source: "catalog",
          capability: "supported",
          control: "effort",
          apiFormat: "openai-chat-completions",
          servicePresetId: "deepseek",
          endpointProfile: "deepseek-api",
          baseURL: "https://api.deepseek.com",
          thinkingLevelMap: { off: null, low: "low", medium: "medium", high: "high", max: "max", bogus: "unsafe" },
          requestMapping: {
            intensity: {
              path: "reasoning.custom_effort",
              values: { light: "balanced", high: "deep", invalid: "drop" },
            },
          },
        },
      }],
    })
    expect(valid.models[0].thinkingIntensity).toBe("light")
    expect(valid.models[0].reasoningProfile).toEqual({
      source: "catalog",
      capability: "supported",
      control: "effort",
      apiFormat: "openai-chat-completions",
      servicePresetId: "deepseek",
      endpointProfile: "deepseek-api",
      baseURL: "https://api.deepseek.com",
      thinkingLevelMap: { off: null, low: "low", medium: "medium", high: "high", max: "max" },
      requestMapping: { intensity: { path: "reasoning.custom_effort", values: { light: "balanced", high: "deep" } } },
    })

    const invalid = store.saveConfiguration({
      ...valid,
      id: "invalid-thinking-intensity",
      credentialRef: "ai-connection:invalid-thinking-intensity",
      serviceName: "Invalid thinking intensity",
      models: [{ ...valid.models[0], thinkingIntensity: "turbo" as never }],
    })
    expect(invalid.models[0].thinkingIntensity).toBeUndefined()
  })

  test("keeps nested reasoning profiles isolated from returned configuration objects", () => {
    const store = createMemoryAiSettingsStore()
    const saved = store.saveConfiguration({
      providerId: "openai-compatible",
      servicePresetId: "custom-openai-compatible",
      apiFormat: "openai-chat-completions",
      baseURL: "https://proxy.example/v1",
      modelId: "model-a",
      models: [{
        id: "model-a", enabled: true,
        reasoningProfile: {
          source: "manual", capability: "supported", control: "effort", modelId: "model-a",
          apiFormat: "openai-chat-completions", servicePresetId: "custom-openai-compatible",
          endpointProfile: "custom-compatible", baseURL: "https://proxy.example/v1",
          thinkingLevelMap: { high: "high" },
          requestMapping: { intensity: { path: "reasoning.effort", values: { high: "advanced" } } },
        },
      }],
    })

    saved.models[0].reasoningProfile!.thinkingLevelMap!.high = null
    const [read] = store.getConfigurations()
    read.models[0].reasoningProfile!.requestMapping!.intensity!.values.high = "modified"
    expect(store.getConfigurations()[0].models[0].reasoningProfile).toMatchObject({
      thinkingLevelMap: { high: "high" },
      requestMapping: { intensity: { values: { high: "advanced" } } },
    })
  })

  test("refreshes catalog profiles without invalidating pending tests or touching manual profiles", () => {
    const store = createMemoryAiSettingsStore()
    const catalogProfile = {
      source: "catalog", capability: "supported", control: "effort", modelId: "model-a",
      apiFormat: "openai-responses", servicePresetId: "openai", endpointProfile: "openai-api",
      baseURL: "https://api.openai.com/v1", thinkingLevelMap: { high: "high" },
    } as const
    const manualProfile = {
      ...catalogProfile, source: "manual", modelId: "model-b",
      requestMapping: { intensity: { path: "reasoning.effort", values: { high: "advanced" } } },
    }
    const saved = store.saveConfiguration({
      providerId: "openai", servicePresetId: "openai", modelId: "alias-a",
      models: [{ id: "alias-a", upstreamModelId: "model-a", enabled: true, thinkingIntensity: "high" },
        { id: "model-b", enabled: true, reasoningProfile: manualProfile }],
    })
    const updates = new Map([["alias-a", catalogProfile], ["model-b", undefined]])
    expect(store.refreshCatalogReasoningProfiles!(saved, updates)).toBe(true)
    expect(store.refreshCatalogReasoningProfiles!(saved, new Map([["alias-a", undefined]]))).toBe(false)
    expect(store.recordConnectionTest(saved.id, {
      modelId: "alias-a", ok: true, testedAt: "2026-11-30T00:00:00Z",
    }, saved.testRevision)).toBe(true)
    expect(store.getConfigurations()[0].models).toMatchObject([
      { id: "alias-a", reasoningProfile: catalogProfile, thinkingIntensity: "high" },
      { id: "model-b", reasoningProfile: manualProfile },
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
      baseURL: "https://opencode.ai/inference/go/openai/v1",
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
        {
          id: "gemini-3-flash",
          enabled: true,
          source: "manual",
          apiFormat: "gemini-generate-content",
        },
      ],
    })

    expect(configuration.models).toContainEqual({
      id: "minimax-m2.7",
      added: true,
      enabled: true,
      source: "manual",
      apiFormat: "anthropic-messages",
    })
    expect(configuration.models).toContainEqual({
      id: "gemini-3-flash",
      added: true,
      enabled: true,
      source: "manual",
      apiFormat: "gemini-generate-content",
    })
    store.setLastUsedModel({ configurationId: configuration.id, modelId: "minimax-m2.7" })
    expect(withoutCredentialRefs(store.getSnapshot())).toMatchObject({
      providerId: "openai-compatible",
      servicePresetId: "opencode-go",
      modelId: "minimax-m2.7",
      apiFormat: "openai-chat-completions",
      baseURL: "https://opencode.ai/inference/go/openai/v1",
    })
  })

  test("deletes configurations without changing the stored default or recent selection", () => {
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
    expect(store.getLastUsedModel()).toBeNull()
    expect(resolveAiModelSelection(store)).toMatchObject({ id: compatibleConfig.id, modelId: "local-model" })
    expect(resolveAiModelSelection(store, { configurationId: anthropicConfig.id, modelId: anthropicConfig.modelId })).toBeUndefined()
  })
})

describe("model pool lifecycle", () => {
  test("projects only enabled legacy models into the pool and honors explicit membership", () => {
    const configuration = createMemoryAiSettingsStore({ configurations: [{
      providerId: "openai", modelId: "obsolete", modelIds: ["obsolete", "candidate"],
      models: [
        { id: "legacy-enabled", enabled: true, source: "remote" },
        { id: "candidate", enabled: false, source: "manual" },
        { id: "paused", added: true, enabled: false, source: "recommended" },
        { id: "not-added", added: false, enabled: true, source: "remote" },
      ],
    }] }).getConfigurations()[0]
    expect(configuration.models).toEqual([
      { id: "legacy-enabled", added: true, enabled: true, source: "remote" },
      { id: "candidate", added: false, enabled: false, source: "manual" },
      { id: "paused", added: true, enabled: false, source: "recommended" },
      { id: "not-added", added: false, enabled: false, source: "remote" },
    ])
    expect(configuration.modelIds).toEqual(["legacy-enabled"])
  })

  test("allows deletion of the last model without resurrecting stale model fields on reload", () => {
    const storage = createStorageStub()
    const store = createStorageAiSettingsStore(storage)
    const original = store.saveConfiguration({ providerId: "openai", modelId: "only-model" })
    const selection = { configurationId: original.id, modelId: original.modelId }
    store.setDefaultChatModel(selection)
    store.setTitleTaskModel(selection)
    store.recordConnectionTest(original.id, { modelId: original.modelId, ok: true, testedAt: "2026-10-18T03:00:00Z" }, original.testRevision)
    const emptied = store.saveConfiguration({ ...store.getConfigurations()[0], models: [] })
    expect(emptied).toMatchObject({ id: original.id, credentialRef: original.credentialRef, models: [], modelIds: [] })
    expect(emptied.modelTests).toBeUndefined()
    expect(store.getLastUsedModel()).toBeNull()
    expect(store.getDefaultChatModel()).toBeNull()
    expect(store.getTitleTaskModel()).toBeNull()
    const reloaded = createStorageAiSettingsStore(storage)
    expect(reloaded.getConfigurations()[0].models).toEqual([])
    expect(reloaded.getConfigurations()[0].modelIds).toEqual([])
    expect(resolveAiModelSelection(reloaded)).toBeUndefined()
    const { models: _models, ...serviceOnlyEdit } = reloaded.getConfigurations()[0]
    expect(reloaded.saveConfiguration({ ...serviceOnlyEdit, serviceName: "Renamed empty service" }).models).toEqual([])
    const restored = reloaded.saveConfiguration({ ...reloaded.getConfigurations()[0],
      models: [{ id: original.modelId, added: true, enabled: true, source: "manual" }] })
    expect(restored.id).toBe(original.id)
    expect(restored.credentialRef).toBe(original.credentialRef)
    expect(restored.models).toHaveLength(1)
    expect(reloaded.getDefaultChatModel()).toBeNull()
  })

  test("keeps a disabled member through reload while removing its active references", () => {
    const storage = createStorageStub()
    const store = createStorageAiSettingsStore(storage)
    const original = store.saveConfiguration({ providerId: "openai", modelId: "paused" })
    const selection = { configurationId: original.id, modelId: "paused" }
    store.setDefaultChatModel(selection)
    store.setTitleTaskModel(selection)
    store.saveConfiguration({ ...original, models: original.models.map((model) => ({ ...model, enabled: false })) })
    const reloaded = createStorageAiSettingsStore(storage)
    expect(reloaded.getConfigurations()[0].models).toEqual([{ id: "paused", added: true, enabled: false, source: "legacy" }])
    expect(reloaded.getConfigurations()[0].modelIds).toEqual([])
    expect(reloaded.getLastUsedModel()).toBeNull()
    expect(reloaded.getDefaultChatModel()).toBeNull()
    expect(reloaded.getTitleTaskModel()).toBeNull()
  })

  test("does not select the first provider-returned model when adding several at once", () => {
    const store = createMemoryAiSettingsStore()
    store.saveConfiguration({ providerId: "openai", modelId: "first", models: [
      { id: "first", added: true, enabled: true, source: "remote" },
      { id: "second", added: true, enabled: true, source: "remote" },
    ] })
    expect(store.getLastUsedModel()).toBeNull()
    expect(store.getDefaultChatModel()).toBeNull()
    expect(resolveAiModelSelection(store)).toBeUndefined()
  })
})

describe("per-model recent validation", () => {
  const testedAt = "2026-10-18T03:00:00.000Z"

  test("maps a legacy connection result only to its tested model and keeps one result per member", () => {
    const original = createMemoryAiSettingsStore().saveConfiguration({ providerId: "openai", modelId: "first", models: [
      { id: "first", enabled: true, source: "manual" },
      { id: "second", enabled: true, source: "manual" },
      { id: "candidate", enabled: false, source: "remote" },
    ] })
    const store = createMemoryAiSettingsStore({ configurations: [{ ...original,
      connectionTest: { modelId: "first", ok: true, testedAt, rawResponse: "secret" },
    }] })
    expect(store.getConfigurations()[0].modelTests).toEqual([{ modelId: "first", ok: true, testedAt }])
    store.recordConnectionTest(original.id, { modelId: "second", ok: false, errorKind: "model-unavailable", testedAt }, original.testRevision)
    store.recordConnectionTest(original.id, { modelId: "first", ok: false, errorKind: "request-timeout", testedAt }, original.testRevision)
    const configuration = store.getConfigurations()[0]
    expect(configuration.modelTests).toHaveLength(2)
    expect(configuration.modelTests?.find((record) => record.modelId === "first")).toMatchObject({ ok: false, errorKind: "request-timeout" })
    configuration.modelTests![0].ok = true
    expect(store.getConfigurations()[0].modelTests?.find((record) => record.modelId === "second")?.ok).toBe(false)
    expect(store.recordConnectionTest(original.id, { modelId: "candidate", ok: true, testedAt }, original.testRevision)).toBe(false)
    expect(JSON.stringify(store.getConfigurations())).not.toContain("secret")
  })

  test("preserves labels, invalidates changed model routes independently and rejects late results", () => {
    const store = createMemoryAiSettingsStore()
    const original = store.saveConfiguration({ providerId: "openai-compatible", modelId: "first", baseURL: "https://example.test/v1", models: [
      { id: "first", enabled: true, source: "manual" },
      { id: "second", enabled: true, source: "manual" },
    ] })
    for (const modelId of ["first", "second"]) store.recordConnectionTest(original.id, { modelId, ok: true, testedAt }, original.testRevision)
    const renamed = store.saveConfiguration({ ...store.getConfigurations()[0], serviceName: "Renamed service",
      models: store.getConfigurations()[0].models.map((model) => ({ ...model, displayName: "Renamed model" })) })
    expect(renamed.modelTests).toHaveLength(2)
    expect(store.recordConnectionTest(original.id, { modelId: "first", ok: false, testedAt }, original.testRevision)).toBe(false)
    const rerouted = store.saveConfiguration({ ...renamed,
      models: renamed.models.map((model) => model.id === "first" ? { ...model, apiFormat: "anthropic-messages" } : model) })
    expect(rerouted.modelTests).toEqual([{ modelId: "second", ok: true, testedAt }])
    const keyChanged = store.saveConfiguration(rerouted, { invalidateTests: true })
    expect(keyChanged.modelTests).toBeUndefined()
    expect(keyChanged.connectionTest).toBeUndefined()
  })
})

describe("conversation model selections", () => {
  test("saving or testing a second connection never changes the last-used model", () => {
    const store = createMemoryAiSettingsStore()
    const first = store.saveConfiguration({ providerId: "openai", modelId: "first" })
    const second = store.saveConfiguration({ providerId: "anthropic", modelId: "second" })
    const selected = { configurationId: first.id, modelId: "first" }
    expect(store.getLastUsedModel()).toEqual(selected)
    store.recordConnectionTest(second.id, { modelId: "second", ok: false, testedAt: "2026-09-16T06:00:00Z", errorKind: "invalid-credential" }, second.testRevision)
    expect(resolveAiModelSelection(store)?.id).toBe(first.id)
    expect(store.getLastUsedModel()).toEqual(selected)
    store.setLastUsedModel({ configurationId: second.id, modelId: "second" })
    expect(resolveAiModelSelection(store)?.id).toBe(second.id)
    expect(store.getConfigurations().find((item) => item.id === first.id)?.modelId).toBe("first")
  })

  test("resolves explicit session, fixed default and recent selections independently", () => {
    const store = createMemoryAiSettingsStore()
    const first = store.saveConfiguration({ providerId: "openai", modelId: "first", modelIds: ["first", "alternate"] })
    const second = store.saveConfiguration({ providerId: "anthropic", modelId: "second" })
    store.setDefaultChatModel({ configurationId: first.id, modelId: "alternate" })
    store.setLastUsedModel({ configurationId: second.id, modelId: "second" })
    expect(resolveAiModelSelection(store)?.modelId).toBe("alternate")
    expect(resolveAiModelSelection(store, store.getLastUsedModel())?.modelId).toBe("second")
    expect(resolveAiModelSelection(store, null)).toBeUndefined()
    expect(store.getConfigurations()[0].modelId).toBe("first")
    store.setDefaultChatModel(null)
    expect(resolveAiModelSelection(store)?.modelId).toBe("second")
  })

  test("rejects deleted or disabled session references even when a new chat can use the replacement", () => {
    const store = createMemoryAiSettingsStore({
      activeConfigurationId: null,
      configurations: [{ providerId: "openai", modelId: "first" }],
    })
    const first = store.getConfigurations()[0]
    expect(store.getLastUsedModel()).toBeNull()
    const explicit = { configurationId: first.id, modelId: "first" }
    expect(resolveAiModelSelection(store, explicit)?.modelId).toBe("first")
    store.setLastUsedModel(explicit)
    store.setDefaultChatModel(explicit)
    store.saveConfiguration({ ...first, models: [{ id: "first", enabled: false, source: "manual" }] })
    expect(resolveAiModelSelection(store, explicit)).toBeUndefined()
    expect(resolveAiModelSelection(store)).toBeUndefined()
    expect(store.getDefaultChatModel()).toBeNull()
    store.deleteConfiguration(first.id)
    store.saveConfiguration({ providerId: "anthropic", modelId: "replacement" })
    expect(resolveAiModelSelection(store, explicit)).toBeUndefined()
    expect(resolveAiModelSelection(store)?.modelId).toBe("replacement")
  })

  test("automatically resolves a sole enabled candidate with or without prior choices", () => {
    const single = createMemoryAiSettingsStore({ configurations: [{ providerId: "openai", modelId: "only" }] })
    expect(resolveAiModelSelection(single)?.modelId).toBe("only")
    single.setLastUsedModel(null)
    expect(resolveAiModelSelection(single)?.modelId).toBe("only")
    expect(resolveAiModelSelection(single, null)).toBeUndefined()
    expect(single.getLastUsedModel()).toBeNull()
    expect(resolveAiModelSelection(createMemoryAiSettingsStore())).toBeUndefined()
    const multiple = createMemoryAiSettingsStore({ configurations: [{ providerId: "openai", modelId: "one", modelIds: ["one", "two"] }] })
    expect(resolveAiModelSelection(multiple)).toBeUndefined()
  })

  test("migrates legacy activation into last used and preserves explicit null across reload", () => {
    const storage = createStorageStub()
    storage.setItem(AI_SETTINGS_KEY, JSON.stringify({ activeConfigurationId: "old", configurations: [
      { id: "old", providerId: "openai", modelId: "original" },
      { id: "alternate", providerId: "openai", modelId: "alternate" },
    ] }))
    const store = createStorageAiSettingsStore(storage)
    expect(store.getLastUsedModel()).toEqual({ configurationId: store.getConfigurations()[0].id, modelId: "original" })
    store.setLastUsedModel(null)
    const reloaded = createStorageAiSettingsStore(storage)
    expect(reloaded.getLastUsedModel()).toBeNull()
    expect(resolveAiModelSelection(reloaded)).toBeUndefined()
    expect(JSON.parse(storage.getItem(AI_SETTINGS_KEY)!)).not.toHaveProperty("activeConfigurationId")
  })

  test.each([
    ["openrouter__openai%2Fgpt-4o-mini__", { providerId: "openrouter", modelId: "openai/gpt-4o-mini" }],
    ["openai-compatible__local__format%3Aopenai-chat-completions__https%3A%2F%2Fexample.com%2Fv1", {
      providerId: "openai-compatible", modelId: "local", apiFormat: "openai-chat-completions", baseURL: "https://example.com/v1",
    }],
  ])("recovers the selected legacy model ID %s when entries omit their id", (activeConfigurationId, selected) => {
    const storage = createStorageStub()
    storage.setItem(AI_SETTINGS_KEY, JSON.stringify({
      activeConfigurationId,
      configurations: [{ providerId: "anthropic", modelId: "unselected" }, selected],
    }))
    const store = createStorageAiSettingsStore(storage)
    expect(resolveAiModelSelection(store)).toMatchObject(selected)
    expect(store.getLastUsedModel()).toEqual({ configurationId: store.getConfigurations()[1].id, modelId: selected.modelId })
    store.setDefaultChatModel(null)
    expect(resolveAiModelSelection(createStorageAiSettingsStore(storage))).toMatchObject(selected)
  })

  test("does not restore a deleted legacy reference as the recent model", () => {
    const store = createMemoryAiSettingsStore({
      activeConfigurationId: "openrouter__deleted-model__",
      configurations: [{ providerId: "openrouter", modelId: "available-model" }],
    })
    expect(store.getLastUsedModel()).toBeNull()
    expect(resolveAiModelSelection(store)?.modelId).toBe("available-model")
  })

  test("keeps stable connection identity, credentials and route metadata when selecting or editing", () => {
    const store = createMemoryAiSettingsStore()
    const original = store.saveConfiguration({
      providerId: "openai-compatible", serviceName: "Bridge", modelId: "default", baseURL: "https://example.com/v1", apiFormat: "openai-responses",
      models: [{ id: "alternate", enabled: true, source: "manual", apiFormat: "anthropic-messages", upstreamModelId: "claude-custom", supportsVision: true }],
    })
    const selection = { configurationId: original.id, modelId: "alternate" }
    const resolved = resolveAiModelSelection(store, selection)!
    expect(resolved).toMatchObject({ id: original.id, credentialRef: original.credentialRef, modelId: "alternate", apiFormat: "openai-responses" })
    expect(resolved.models.find((model) => model.id === "alternate")).toMatchObject({ apiFormat: "anthropic-messages", upstreamModelId: "claude-custom", supportsVision: true })
    store.setLastUsedModel(selection)
    const edited = store.saveConfiguration({ ...original, serviceName: "Renamed", baseURL: "https://new.example.com/v1" })
    expect(edited.id).toBe(original.id)
    expect(edited.credentialRef).toBe(original.credentialRef)
    expect(store.getConfigurations()).toHaveLength(1)
    expect(resolveAiModelSelection(store, selection)?.baseURL).toBe("https://new.example.com/v1")
    expect(createMemoryAiSettingsStore({ configurations: store.getConfigurations(), lastUsedModel: selection }).getLastUsedModel()).toEqual(selection)
  })

  test("round-trips an official OpenAI model Responses override without changing connection identity or selections", () => {
    const storage = createStorageStub()
    const store = createStorageAiSettingsStore(storage)
    const secret = "synthetic-openai-key-must-not-persist"
    const original = store.saveConfiguration({
      providerId: "openai",
      servicePresetId: "openai",
      serviceName: "Official OpenAI",
      modelId: "saved-model-alias",
      credentialRef: "ai-connection:official-openai-stable",
      apiKey: secret,
      models: [
        { id: "saved-model-alias", enabled: true, source: "manual", upstreamModelId: "exact-upstream-model" },
        { id: "untouched-model", enabled: true, source: "manual" },
      ],
    })
    const selection = { configurationId: original.id, modelId: "saved-model-alias" }
    const lastUsed = { configurationId: original.id, modelId: "untouched-model" }
    store.setDefaultChatModel(selection)
    store.setTitleTaskModel(selection)
    store.setLastUsedModel(lastUsed)

    const editingStore = createStorageAiSettingsStore(storage)
    const saved = editingStore.getConfigurations()[0]
    expect(saved).toEqual(original)
    const edited = editingStore.saveConfiguration({
      ...saved,
      apiKey: secret,
      models: saved.models.map((model) => model.id === selection.modelId
        ? { ...model, apiFormat: "openai-responses" }
        : model),
    })

    const reloaded = createStorageAiSettingsStore(storage)
    expect(reloaded.getConfigurations()).toEqual([edited])
    expect(edited).toMatchObject({
      id: original.id,
      providerId: "openai",
      servicePresetId: "openai",
      credentialRef: original.credentialRef,
      modelIds: original.modelIds,
    })
    expect(edited.baseURL).toBeUndefined()
    expect(edited.models.find((model) => model.id === "untouched-model")).toEqual(
      original.models.find((model) => model.id === "untouched-model"),
    )
    expect(reloaded.getDefaultChatModel()).toEqual(selection)
    expect(reloaded.getTitleTaskModel()).toEqual(selection)
    expect(reloaded.getLastUsedModel()).toEqual(lastUsed)
    const resolved = resolveAiModelSelection(reloaded)!
    expect(resolved).toMatchObject({ id: original.id, credentialRef: original.credentialRef, modelId: selection.modelId })
    expect(resolved.models.find((model) => model.id === selection.modelId)).toMatchObject({
      id: "saved-model-alias",
      upstreamModelId: "exact-upstream-model",
      apiFormat: "openai-responses",
      source: "manual",
      enabled: true,
    })
    const persisted = storage.getItem(AI_SETTINGS_KEY)!
    expect(persisted).not.toContain(secret)
    expect(persisted).not.toContain('"apiKey"')
  })

  test("persists only sanitized historical test data and rejects stale diagnostics after every save", () => {
    const storage = createStorageStub()
    const store = createStorageAiSettingsStore(storage)
    const original = store.saveConfiguration({ providerId: "openai", modelId: "first" })
    const result = { modelId: "first", ok: false, testedAt: "2026-09-16T06:00:00Z", errorKind: "invalid-credential" as const, rawResponse: "secret" }
    expect(store.recordConnectionTest(original.id, result, original.testRevision)).toBe(true)
    expect(store.getConfigurations()[0].connectionTest).toEqual({ modelId: "first", ok: false, testedAt: "2026-09-16T06:00:00.000Z", errorKind: "invalid-credential" })
    expect(storage.getItem(AI_SETTINGS_KEY)).not.toContain("secret")
    expect(resolveAiModelSelection(store)?.id).toBe(original.id)
    const edited = store.saveConfiguration(original, { invalidateTests: true })
    expect(edited.testRevision).toBeGreaterThan(original.testRevision)
    expect(edited.connectionTest).toBeUndefined()
    expect(store.recordConnectionTest(original.id, result, original.testRevision)).toBe(false)
    expect(store.recordConnectionTest(original.id, { ...result, modelId: "missing" }, edited.testRevision)).toBe(false)
    expect(store.getConfigurations()[0].connectionTest).toBeUndefined()
    expect(store.recordConnectionTest(original.id, { ...result, ok: true }, edited.testRevision)).toBe(true)
    const reloaded = createStorageAiSettingsStore(storage)
    expect(reloaded.getConfigurations()[0].connectionTest).toEqual({ modelId: "first", ok: true, testedAt: "2026-09-16T06:00:00.000Z" })
    const clone = reloaded.getConfigurations()[0]
    clone.connectionTest!.ok = false
    expect(reloaded.getConfigurations()[0].connectionTest?.ok).toBe(true)
  })

  // ZP-2026-0089：编辑模型、地址或协议后，旧测试记录必须立即失效——
  // 历史测试不能被误读为当前配置的可用性证据。
  test.each([
    ["model set", (configuration: AiSettingsConfiguration) => ({ ...configuration, models: [{ id: "second", enabled: true, source: "manual" }] })],
    ["base url", (configuration: AiSettingsConfiguration) => ({ ...configuration, providerId: "openai-compatible", baseURL: "https://moved.example.com/v1" })],
    ["api format", (configuration: AiSettingsConfiguration) => ({ ...configuration, providerId: "openai-compatible", apiFormat: "openai-chat-completions", baseURL: "https://example.com/v1" })],
  ])("invalidates the recorded test after editing the %s", (_name, edit) => {
    const store = createMemoryAiSettingsStore()
    const original = store.saveConfiguration({
      providerId: "openai-compatible", serviceName: "Probe", modelId: "first", baseURL: "https://example.com/v1", apiFormat: "openai-responses",
      models: [{ id: "first", enabled: true, source: "manual" }],
    })
    expect(store.recordConnectionTest(original.id, { modelId: "first", ok: true, testedAt: "2026-09-27T10:00:00.000Z" }, original.testRevision)).toBe(true)

    const edited = store.saveConfiguration(edit(original))
    expect(edited.testRevision).toBeGreaterThan(original.testRevision)
    expect(edited.connectionTest).toBeUndefined()
    expect(store.getConfigurations().find((item) => item.id === original.id)?.connectionTest).toBeUndefined()
    // 旧 revision 的在途测试结果也不能再写入。
    expect(store.recordConnectionTest(original.id, { modelId: "first", ok: true, testedAt: "2026-09-27T10:05:00.000Z" }, original.testRevision)).toBe(false)
  })

  // ZP-2026-0088：连接级 discovery 记录——目录版本、最近发现时间与失效原因随连接持久化。
  test("sanitizes and persists the connection discovery record", () => {
    const storage = createStorageStub()
    const store = createStorageAiSettingsStore(storage)
    const saved = store.saveConfiguration({
      providerId: "openai-compatible",
      modelId: "kept-model",
      baseURL: "https://api.example.com/v1",
      discovery: {
        lastSeenAt: "2026-09-27T08:00:00.000Z",
        lastRefreshAt: "2026-09-27T08:05:00.000Z",
        errorKind: "rate-limited",
        statusCode: 429,
        modelCount: 12,
        catalogVersion: "catalog:12:1a2b3c4d",
      },
    })

    expect(saved.discovery).toEqual({
      lastSeenAt: "2026-09-27T08:00:00.000Z",
      lastRefreshAt: "2026-09-27T08:05:00.000Z",
      errorKind: "rate-limited",
      statusCode: 429,
      modelCount: 12,
      catalogVersion: "catalog:12:1a2b3c4d",
    })
    expect(createStorageAiSettingsStore(storage).getConfigurations()[0].discovery).toEqual(saved.discovery)

    // 非法字段被丢弃：未知错误类别、越界状态码、负数量与空字符串都不落盘。
    const dirty = createMemoryAiSettingsStore({
      configurations: [{
        ...saved,
        discovery: {
          lastSeenAt: "  ",
          errorKind: "not-an-error",
          statusCode: 99999,
          modelCount: -3,
          catalogVersion: "",
          lastRefreshAt: "2026-09-27T09:00:00.000Z",
        },
      }],
    })
    expect(dirty.getConfigurations()[0].discovery).toEqual({
      lastRefreshAt: "2026-09-27T09:00:00.000Z",
    })
  })

  test("keeps discovery record fields when the snapshot round-trips", () => {
    expect(sanitizeAiSettingsSnapshot({
      providerId: "openai",
      modelId: "gpt-4o-mini",
      discovery: { lastSeenAt: "2026-09-27T08:00:00.000Z", modelCount: 3, catalogVersion: "catalog:3:abcd0000" },
    }).discovery).toEqual({
      lastSeenAt: "2026-09-27T08:00:00.000Z",
      modelCount: 3,
      catalogVersion: "catalog:3:abcd0000",
    })
    expect(sanitizeAiSettingsSnapshot({ providerId: "openai", modelId: "gpt-4o-mini", discovery: {} }).discovery).toBeUndefined()
  })
})
