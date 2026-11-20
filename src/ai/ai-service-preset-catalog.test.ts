import { describe, expect, test } from "vitest"

import {
  AI_SERVICE_PRESET_IDS,
  DEEPSEEK_SERVICE_PRESET_BASE_URL,
  GROQ_SERVICE_PRESET_BASE_URL,
  MINIMAX_SERVICE_PRESET_BASE_URL,
  MISTRAL_SERVICE_PRESET_BASE_URL,
  MOONSHOT_KIMI_SERVICE_PRESET_BASE_URL,
  OLLAMA_SERVICE_PRESET_BASE_URL,
  OPENCODE_GO_SERVICE_PRESET_BASE_URL,
  PERPLEXITY_SERVICE_PRESET_BASE_URL,
  QWEN_DASHSCOPE_SERVICE_PRESET_BASE_URL,
  SILICONFLOW_SERVICE_PRESET_BASE_URL,
  LM_STUDIO_SERVICE_PRESET_BASE_URL,
  LLAMA_CPP_SERVICE_PRESET_BASE_URL,
  BAIDU_QIANFAN_SERVICE_PRESET_BASE_URL,
  TENCENT_HUNYUAN_SERVICE_PRESET_BASE_URL,
  VOLCENGINE_DOUBAO_SERVICE_PRESET_BASE_URL,
  VLLM_SERVICE_PRESET_BASE_URL,
  XAI_SERVICE_PRESET_BASE_URL,
  ZHIPU_GLM_SERVICE_PRESET_BASE_URL,
  ZHIPU_GLM_CODING_SERVICE_PRESET_BASE_URL,
  ZAI_GLM_SERVICE_PRESET_BASE_URL,
  ZAI_GLM_CODING_SERVICE_PRESET_BASE_URL,
  getAiServicePreset,
  getAiCredentialPolicyForSettings,
  inferAiServicePresetId,
  listAiServicePresets,
  type AiServicePresetId,
} from "./ai-service-preset-catalog"
import { AI_TEXT_STREAM_PROVIDER_IDS } from "./ai-provider-registry"

const OPENAI_COMPATIBLE_SERVICE_PRESET_IDS = [
  "deepseek",
  "qwen-dashscope",
  "moonshot-kimi",
  "siliconflow",
  "groq",
  "mistral",
  "perplexity",
  "minimax",
  "xai",
  "zhipu-glm",
  "zhipu-glm-coding",
  "zai-glm",
  "zai-glm-coding",
  "volcengine-doubao",
  "baidu-qianfan",
  "tencent-hunyuan",
  "ollama",
  "lm-studio",
  "llama-cpp",
  "vllm",
  "custom-openai-compatible",
  "opencode-go",
] as const satisfies readonly AiServicePresetId[]

describe("AI service preset catalog", () => {
  test("keeps service preset descriptors internally consistent", () => {
    const presets = listAiServicePresets()

    expect(presets.map((preset) => preset.id)).toEqual(AI_SERVICE_PRESET_IDS)

    for (const preset of presets) {
      expect(AI_TEXT_STREAM_PROVIDER_IDS).toContain(preset.providerId)
      expect(preset.displayName.trim()).toBe(preset.displayName)
      expect(preset.displayName.length).toBeGreaterThan(0)
      expect(preset.defaultModelId.length).toBeGreaterThan(0)
      expect(preset.recommendedModelIds).toContain(preset.defaultModelId)
      expect(preset.supportedApiFormats).toContain(preset.defaultApiFormat)
      expect(["required", "optional", "none"]).toContain(preset.credentialPolicy)
      expect(preset.modelDiscovery.type).toMatch(/^(none|openai-models|openrouter-models)$/u)
      expect(JSON.stringify(preset)).not.toMatch(/apiKey|secret|token/i)
    }
  })

  test("maps OpenAI-compatible service brands without adding provider ids", () => {
    expect(
      Object.fromEntries(
        OPENAI_COMPATIBLE_SERVICE_PRESET_IDS.map((presetId) => {
          const preset = getAiServicePreset(presetId)
          return [presetId, preset.providerId]
        }),
      ),
    ).toEqual({
      deepseek: "openai-compatible",
      "qwen-dashscope": "openai-compatible",
      "moonshot-kimi": "openai-compatible",
      siliconflow: "openai-compatible",
      groq: "openai-compatible",
      mistral: "openai-compatible",
      perplexity: "openai-compatible",
      minimax: "openai-compatible",
      xai: "openai-compatible",
      "zhipu-glm": "openai-compatible",
      "zhipu-glm-coding": "openai-compatible",
      "zai-glm": "openai-compatible",
      "zai-glm-coding": "openai-compatible",
      "volcengine-doubao": "openai-compatible",
      "baidu-qianfan": "openai-compatible",
      "tencent-hunyuan": "openai-compatible",
      ollama: "openai-compatible",
      "lm-studio": "openai-compatible",
      "llama-cpp": "openai-compatible",
      vllm: "openai-compatible",
      "custom-openai-compatible": "openai-compatible",
      "opencode-go": "openai-compatible",
    })
  })

  test("keeps OpenAI-compatible service preset defaults explicit", () => {
    const snapshot = Object.fromEntries(
      OPENAI_COMPATIBLE_SERVICE_PRESET_IDS.map((presetId) => {
        const preset = getAiServicePreset(presetId)

        return [
          preset.id,
          {
            providerId: preset.providerId,
            defaultModelId: preset.defaultModelId,
            recommendedModelIds: preset.recommendedModelIds,
            defaultBaseURL: preset.defaultBaseURL,
            defaultApiFormat: preset.defaultApiFormat,
            supportedApiFormats: preset.supportedApiFormats,
            modelDiscovery: preset.modelDiscovery,
          },
        ]
      }),
    )

    expect(snapshot).toEqual({
      deepseek: {
        providerId: "openai-compatible",
        defaultModelId: "deepseek-flash",
        recommendedModelIds: ["deepseek-flash", "deepseek-v4-pro"],
        defaultBaseURL: DEEPSEEK_SERVICE_PRESET_BASE_URL,
        defaultApiFormat: "openai-chat-completions",
        supportedApiFormats: ["openai-chat-completions"],
        modelDiscovery: {
          type: "none",
          reason: "DeepSeek documents current model IDs directly; use built-in recommendations or add models manually.",
        },
      },
      "qwen-dashscope": {
        providerId: "openai-compatible",
        defaultModelId: "qwen-plus",
        recommendedModelIds: ["qwen-plus", "qwen3.6-plus", "qwen-turbo"],
        defaultBaseURL: QWEN_DASHSCOPE_SERVICE_PRESET_BASE_URL,
        defaultApiFormat: "openai-chat-completions",
        supportedApiFormats: ["openai-chat-completions"],
        modelDiscovery: {
          type: "none",
          reason: "DashScope documents model lists separately; use built-in recommendations or add models manually.",
        },
      },
      "moonshot-kimi": {
        providerId: "openai-compatible",
        defaultModelId: "kimi-k2.6",
        recommendedModelIds: ["kimi-k2.6", "kimi-k2.5", "moonshot-v1-128k-vision-preview"],
        defaultBaseURL: MOONSHOT_KIMI_SERVICE_PRESET_BASE_URL,
        defaultApiFormat: "openai-chat-completions",
        supportedApiFormats: ["openai-chat-completions"],
        modelDiscovery: { type: "openai-models" },
      },
      siliconflow: {
        providerId: "openai-compatible",
        defaultModelId: "Qwen/Qwen3-235B-A22B",
        recommendedModelIds: [
          "Qwen/Qwen3-235B-A22B",
          "deepseek-ai/DeepSeek-R1",
          "Qwen/Qwen3-Coder-480B-A35B-Instruct",
        ],
        defaultBaseURL: SILICONFLOW_SERVICE_PRESET_BASE_URL,
        defaultApiFormat: "openai-chat-completions",
        supportedApiFormats: ["openai-chat-completions"],
        modelDiscovery: { type: "openai-models" },
      },
      groq: {
        providerId: "openai-compatible",
        defaultModelId: "llama-3.3-70b-versatile",
        recommendedModelIds: ["llama-3.3-70b-versatile", "openai/gpt-oss-120b", "llama-3.1-8b-instant"],
        defaultBaseURL: GROQ_SERVICE_PRESET_BASE_URL,
        defaultApiFormat: "openai-chat-completions",
        supportedApiFormats: ["openai-chat-completions"],
        modelDiscovery: { type: "openai-models" },
      },
      mistral: {
        providerId: "openai-compatible",
        defaultModelId: "mistral-small-latest",
        recommendedModelIds: ["mistral-small-latest", "mistral-medium-latest", "mistral-large-latest"],
        defaultBaseURL: MISTRAL_SERVICE_PRESET_BASE_URL,
        defaultApiFormat: "openai-chat-completions",
        supportedApiFormats: ["openai-chat-completions"],
        modelDiscovery: { type: "openai-models" },
      },
      perplexity: {
        providerId: "openai-compatible",
        defaultModelId: "sonar",
        recommendedModelIds: ["sonar", "sonar-pro", "sonar-reasoning-pro", "sonar-deep-research"],
        defaultBaseURL: PERPLEXITY_SERVICE_PRESET_BASE_URL,
        defaultApiFormat: "openai-chat-completions",
        supportedApiFormats: ["openai-chat-completions"],
        modelDiscovery: {
          type: "none",
          reason: "Perplexity documents the supported Sonar model IDs directly; use built-in recommendations or add models manually.",
        },
      },
      minimax: {
        providerId: "openai-compatible",
        defaultModelId: "MiniMax-M3",
        recommendedModelIds: ["MiniMax-M3", "MiniMax-M2.7", "MiniMax-M2.7-highspeed"],
        defaultBaseURL: MINIMAX_SERVICE_PRESET_BASE_URL,
        defaultApiFormat: "openai-chat-completions",
        supportedApiFormats: ["openai-chat-completions"],
        modelDiscovery: { type: "openai-models" },
      },
      xai: {
        providerId: "openai-compatible",
        defaultModelId: "grok-4.3",
        recommendedModelIds: ["grok-4.3", "grok-build-0.1", "grok-latest"],
        defaultBaseURL: XAI_SERVICE_PRESET_BASE_URL,
        defaultApiFormat: "openai-responses",
        supportedApiFormats: ["openai-responses", "openai-chat-completions"],
        modelDiscovery: { type: "openai-models" },
      },
      "zhipu-glm": {
        providerId: "openai-compatible",
        defaultModelId: "glm-5.3",
        recommendedModelIds: ["glm-5.3", "glm-5.2", "glm-5.1", "glm-5v-turbo"],
        defaultBaseURL: ZHIPU_GLM_SERVICE_PRESET_BASE_URL,
        defaultApiFormat: "openai-chat-completions",
        supportedApiFormats: ["openai-chat-completions"],
        modelDiscovery: { type: "openai-models" },
      },
      "zhipu-glm-coding": {
        providerId: "openai-compatible",
        defaultModelId: "glm-5.3",
        recommendedModelIds: ["glm-5.3", "glm-5.3-flash"],
        defaultBaseURL: ZHIPU_GLM_CODING_SERVICE_PRESET_BASE_URL,
        defaultApiFormat: "openai-chat-completions",
        supportedApiFormats: ["openai-chat-completions"],
        modelDiscovery: { type: "openai-models" },
      },
      "zai-glm": {
        providerId: "openai-compatible",
        defaultModelId: "glm-5.3",
        recommendedModelIds: ["glm-5.3", "glm-5.2", "glm-5.1", "glm-5v-turbo"],
        defaultBaseURL: ZAI_GLM_SERVICE_PRESET_BASE_URL,
        defaultApiFormat: "openai-chat-completions",
        supportedApiFormats: ["openai-chat-completions"],
        modelDiscovery: { type: "openai-models" },
      },
      "zai-glm-coding": {
        providerId: "openai-compatible",
        defaultModelId: "glm-5.3",
        recommendedModelIds: ["glm-5.3", "glm-5.3-flash"],
        defaultBaseURL: ZAI_GLM_CODING_SERVICE_PRESET_BASE_URL,
        defaultApiFormat: "openai-chat-completions",
        supportedApiFormats: ["openai-chat-completions"],
        modelDiscovery: { type: "openai-models" },
      },
      "volcengine-doubao": {
        providerId: "openai-compatible",
        defaultModelId: "doubao-seed-2-0-lite-260215",
        recommendedModelIds: [
          "doubao-seed-2-0-lite-260215",
          "doubao-seed-2-0-mini-260215",
          "doubao-seed-2-0-pro-260215",
          "doubao-seed-2-0-code-preview-260215",
        ],
        defaultBaseURL: VOLCENGINE_DOUBAO_SERVICE_PRESET_BASE_URL,
        defaultApiFormat: "openai-chat-completions",
        supportedApiFormats: ["openai-chat-completions"],
        modelDiscovery: {
          type: "none",
          reason: "火山方舟模型由官方模型列表和控制台 endpoint 管理；使用内置推荐或手动添加模型。",
        },
      },
      "baidu-qianfan": {
        providerId: "openai-compatible",
        defaultModelId: "ernie-5.1",
        recommendedModelIds: ["ernie-5.1", "ernie-5.0", "ernie-4.5-turbo-128k", "ernie-x1.1"],
        defaultBaseURL: BAIDU_QIANFAN_SERVICE_PRESET_BASE_URL,
        defaultApiFormat: "openai-chat-completions",
        supportedApiFormats: ["openai-chat-completions"],
        modelDiscovery: { type: "openai-models" },
      },
      "tencent-hunyuan": {
        providerId: "openai-compatible",
        defaultModelId: "hunyuan-turbos-latest",
        recommendedModelIds: [
          "hunyuan-turbos-latest",
          "hunyuan-t1-latest",
          "hunyuan-2.0-instruct-20251111",
          "hunyuan-2.0-thinking-20251109",
        ],
        defaultBaseURL: TENCENT_HUNYUAN_SERVICE_PRESET_BASE_URL,
        defaultApiFormat: "openai-chat-completions",
        supportedApiFormats: ["openai-chat-completions"],
        modelDiscovery: {
          type: "none",
          reason: "腾讯混元 OpenAI 兼容文档引用产品模型列表；使用内置推荐或手动添加模型。",
        },
      },
      ollama: {
        providerId: "openai-compatible",
        defaultModelId: "llama3.2",
        recommendedModelIds: ["llama3.2", "qwen2.5", "gemma3"],
        defaultBaseURL: OLLAMA_SERVICE_PRESET_BASE_URL,
        defaultApiFormat: "openai-chat-completions",
        supportedApiFormats: ["openai-chat-completions"],
        modelDiscovery: { type: "openai-models" },
      },
      "lm-studio": {
        providerId: "openai-compatible",
        defaultModelId: "local-model",
        recommendedModelIds: ["local-model"],
        defaultBaseURL: LM_STUDIO_SERVICE_PRESET_BASE_URL,
        defaultApiFormat: "openai-chat-completions",
        supportedApiFormats: ["openai-chat-completions"],
        modelDiscovery: { type: "openai-models" },
      },
      "llama-cpp": {
        providerId: "openai-compatible",
        defaultModelId: "local-model",
        recommendedModelIds: ["local-model"],
        defaultBaseURL: LLAMA_CPP_SERVICE_PRESET_BASE_URL,
        defaultApiFormat: "openai-chat-completions",
        supportedApiFormats: ["openai-chat-completions"],
        modelDiscovery: { type: "openai-models" },
      },
      vllm: {
        providerId: "openai-compatible",
        defaultModelId: "local-model",
        recommendedModelIds: ["local-model"],
        defaultBaseURL: VLLM_SERVICE_PRESET_BASE_URL,
        defaultApiFormat: "openai-chat-completions",
        supportedApiFormats: ["openai-chat-completions"],
        modelDiscovery: { type: "openai-models" },
      },
      "custom-openai-compatible": {
        providerId: "openai-compatible",
        defaultModelId: "gpt-4o-mini",
        recommendedModelIds: ["gpt-4o-mini", "gpt-4.1-mini", "local-model"],
        defaultBaseURL: undefined,
        defaultApiFormat: "openai-responses",
        supportedApiFormats: ["openai-responses", "openai-chat-completions"],
        modelDiscovery: { type: "openai-models" },
      },
      "opencode-go": {
        providerId: "openai-compatible",
        defaultModelId: "kimi-k3",
        recommendedModelIds: [
          "kimi-k3",
          "kimi-k2.7-code",
          "deepseek-v4.1-flash",
          "deepseek-v4-pro",
          "glm-5.3-flash",
        ],
        defaultBaseURL: OPENCODE_GO_SERVICE_PRESET_BASE_URL,
        defaultApiFormat: "openai-chat-completions",
        supportedApiFormats: ["openai-chat-completions"],
        modelDiscovery: { type: "openai-models" },
      },
    })

    expect(getAiServicePreset("deepseek").helpURL).toBe("https://platform.deepseek.com")
  })

  test("infers branded OpenAI-compatible presets from their default API roots", () => {
    expect(inferAiServicePresetId({
      providerId: "openai-compatible",
      baseURL: `${DEEPSEEK_SERVICE_PRESET_BASE_URL}/chat/completions`,
    })).toBe("deepseek")
    expect(inferAiServicePresetId({
      providerId: "openai-compatible",
      baseURL: `${QWEN_DASHSCOPE_SERVICE_PRESET_BASE_URL}/chat/completions`,
    })).toBe("qwen-dashscope")
    expect(inferAiServicePresetId({
      providerId: "openai-compatible",
      baseURL: `${MOONSHOT_KIMI_SERVICE_PRESET_BASE_URL}/models`,
    })).toBe("moonshot-kimi")
    expect(inferAiServicePresetId({
      providerId: "openai-compatible",
      baseURL: `${SILICONFLOW_SERVICE_PRESET_BASE_URL}/models`,
    })).toBe("siliconflow")
    expect(inferAiServicePresetId({
      providerId: "openai-compatible",
      baseURL: `${GROQ_SERVICE_PRESET_BASE_URL}/models`,
    })).toBe("groq")
    expect(inferAiServicePresetId({
      providerId: "openai-compatible",
      baseURL: `${MISTRAL_SERVICE_PRESET_BASE_URL}/chat/completions`,
    })).toBe("mistral")
    expect(inferAiServicePresetId({
      providerId: "openai-compatible",
      baseURL: `${PERPLEXITY_SERVICE_PRESET_BASE_URL}/models`,
    })).toBe("perplexity")
    expect(inferAiServicePresetId({
      providerId: "openai-compatible",
      baseURL: `${MINIMAX_SERVICE_PRESET_BASE_URL}/chat/completions`,
    })).toBe("minimax")
    expect(inferAiServicePresetId({
      providerId: "openai-compatible",
      baseURL: `${XAI_SERVICE_PRESET_BASE_URL}/models`,
    })).toBe("xai")
    // ZP-2026-0090：智谱通用 / Coding Plan 与 Z.ai 海外端点各自独立识别。
    expect(inferAiServicePresetId({
      providerId: "openai-compatible",
      baseURL: `${ZHIPU_GLM_SERVICE_PRESET_BASE_URL}/chat/completions`,
    })).toBe("zhipu-glm")
    expect(inferAiServicePresetId({
      providerId: "openai-compatible",
      baseURL: `${ZHIPU_GLM_CODING_SERVICE_PRESET_BASE_URL}/models`,
    })).toBe("zhipu-glm-coding")
    expect(inferAiServicePresetId({
      providerId: "openai-compatible",
      baseURL: `${ZAI_GLM_SERVICE_PRESET_BASE_URL}/models`,
    })).toBe("zai-glm")
    expect(inferAiServicePresetId({
      providerId: "openai-compatible",
      baseURL: `${ZAI_GLM_CODING_SERVICE_PRESET_BASE_URL}/chat/completions`,
    })).toBe("zai-glm-coding")
    expect(inferAiServicePresetId({
      providerId: "openai-compatible",
      baseURL: `${OLLAMA_SERVICE_PRESET_BASE_URL}/models`,
    })).toBe("ollama")
    expect(inferAiServicePresetId({
      providerId: "openai-compatible",
      baseURL: `${LM_STUDIO_SERVICE_PRESET_BASE_URL}/models`,
    })).toBe("lm-studio")
    expect(inferAiServicePresetId({
      providerId: "openai-compatible",
      baseURL: `${LLAMA_CPP_SERVICE_PRESET_BASE_URL}/models`,
    })).toBe("llama-cpp")
    expect(inferAiServicePresetId({
      providerId: "openai-compatible",
      baseURL: `${VLLM_SERVICE_PRESET_BASE_URL}/models`,
    })).toBe("vllm")
  })

  test("marks local services with non-required credential policies", () => {
    expect(getAiServicePreset("ollama").credentialPolicy).toBe("none")
    expect(getAiServicePreset("lm-studio").credentialPolicy).toBe("none")
    expect(getAiServicePreset("llama-cpp").credentialPolicy).toBe("none")
    expect(getAiServicePreset("vllm").credentialPolicy).toBe("optional")
    expect(getAiServicePreset("custom-openai-compatible").credentialPolicy).toBe("required")
  })

  // ZP-2026-0087：认证模式解析——只有自定义 OpenAI 兼容服务接受连接级覆盖。
  test("resolves credential policies with custom-service auth overrides", () => {
    expect(getAiCredentialPolicyForSettings({
      providerId: "openai-compatible",
      servicePresetId: "custom-openai-compatible",
      authPolicy: "none",
    })).toBe("none")
    expect(getAiCredentialPolicyForSettings({
      providerId: "openai-compatible",
      servicePresetId: "custom-openai-compatible",
      authPolicy: "optional",
    })).toBe("optional")
    expect(getAiCredentialPolicyForSettings({
      providerId: "openai-compatible",
      servicePresetId: "custom-openai-compatible",
      authPolicy: "required",
    })).toBe("required")
    expect(getAiCredentialPolicyForSettings({
      providerId: "openai-compatible",
      servicePresetId: "custom-openai-compatible",
    })).toBe("required")
    // 未显式选择 service preset 时按 baseURL 推断，推断为自定义服务仍接受覆盖。
    expect(getAiCredentialPolicyForSettings({
      providerId: "openai-compatible",
      baseURL: "http://gateway.internal/v1",
      authPolicy: "none",
    })).toBe("none")
    // 品牌预设忽略覆盖。
    expect(getAiCredentialPolicyForSettings({
      providerId: "openai-compatible",
      servicePresetId: "deepseek",
      authPolicy: "none",
    })).toBe("required")
    // provider 与预设不匹配时保持失败关闭语义。
    expect(getAiCredentialPolicyForSettings({
      providerId: "anthropic",
      servicePresetId: "custom-openai-compatible",
      authPolicy: "none",
    })).toBe("required")
  })
})
