import { describe, expect, test } from "vitest"

import {
  ZAI_GLM_CODING_SERVICE_PRESET_BASE_URL,
  ZAI_GLM_SERVICE_PRESET_BASE_URL,
  ZHIPU_GLM_CODING_SERVICE_PRESET_BASE_URL,
  ZHIPU_GLM_SERVICE_PRESET_BASE_URL,
} from "./ai-service-preset-catalog"
import {
  getAiZhipuEndpointMismatch,
  getAiZhipuRouteRepairAdvice,
  resolveAiZhipuRouteDescriptor,
} from "./ai-zhipu-route"

describe("AI zhipu route descriptor", () => {
  test("resolves the four zhipu service modes from explicit presets", () => {
    expect(resolveAiZhipuRouteDescriptor({ servicePresetId: "zhipu-glm" })).toEqual({
      region: "bigmodel",
      mode: "general",
      servicePresetId: "zhipu-glm",
      baseURL: ZHIPU_GLM_SERVICE_PRESET_BASE_URL,
    })
    expect(resolveAiZhipuRouteDescriptor({ servicePresetId: "zhipu-glm-coding" })).toEqual({
      region: "bigmodel",
      mode: "coding",
      servicePresetId: "zhipu-glm-coding",
      baseURL: ZHIPU_GLM_CODING_SERVICE_PRESET_BASE_URL,
    })
    expect(resolveAiZhipuRouteDescriptor({ servicePresetId: "zai-glm" })).toEqual({
      region: "zai",
      mode: "general",
      servicePresetId: "zai-glm",
      baseURL: ZAI_GLM_SERVICE_PRESET_BASE_URL,
    })
    expect(resolveAiZhipuRouteDescriptor({ servicePresetId: "zai-glm-coding" })).toEqual({
      region: "zai",
      mode: "coding",
      servicePresetId: "zai-glm-coding",
      baseURL: ZAI_GLM_CODING_SERVICE_PRESET_BASE_URL,
    })
  })

  test("resolves zhipu routes from pasted endpoint URLs and ignores other services", () => {
    expect(
      resolveAiZhipuRouteDescriptor({
        baseURL: `${ZHIPU_GLM_CODING_SERVICE_PRESET_BASE_URL}/chat/completions`,
      })?.mode,
    ).toBe("coding")
    expect(
      resolveAiZhipuRouteDescriptor({
        baseURL: `${ZAI_GLM_SERVICE_PRESET_BASE_URL}/models`,
      })?.region,
    ).toBe("zai")
    expect(resolveAiZhipuRouteDescriptor({ baseURL: "https://api.deepseek.com" })).toBeUndefined()
    expect(resolveAiZhipuRouteDescriptor({ servicePresetId: "deepseek" })).toBeUndefined()
    expect(resolveAiZhipuRouteDescriptor({})).toBeUndefined()
  })
})

describe("AI zhipu endpoint mismatch advice", () => {
  test("flags a coding preset pointed at the general endpoint", () => {
    const mismatch = getAiZhipuEndpointMismatch({
      servicePresetId: "zhipu-glm-coding",
      baseURL: ZHIPU_GLM_SERVICE_PRESET_BASE_URL,
    })

    expect(mismatch?.expectedBaseURL).toBe(ZHIPU_GLM_CODING_SERVICE_PRESET_BASE_URL)
    expect(mismatch?.actualBaseURL).toBe(ZHIPU_GLM_SERVICE_PRESET_BASE_URL)
    expect(mismatch?.message).toContain("Coding 套餐必须使用")
    expect(mismatch?.message).toContain(ZHIPU_GLM_CODING_SERVICE_PRESET_BASE_URL)
    expect(mismatch?.message).not.toMatch(/api[_-]?key|secret|token|bearer/i)
  })

  test("flags a general preset pointed at the coding endpoint with the counterpart hint", () => {
    const mismatch = getAiZhipuEndpointMismatch({
      servicePresetId: "zai-glm",
      baseURL: `${ZAI_GLM_CODING_SERVICE_PRESET_BASE_URL}/`,
    })

    expect(mismatch?.actualBaseURL).toBe(ZAI_GLM_CODING_SERVICE_PRESET_BASE_URL)
    expect(mismatch?.message).toContain("Coding Plan 预设")
    expect(mismatch?.message).toContain(ZAI_GLM_CODING_SERVICE_PRESET_BASE_URL)
  })

  test("keeps silent when the preset and endpoint agree or the address is custom", () => {
    expect(
      getAiZhipuEndpointMismatch({
        servicePresetId: "zhipu-glm-coding",
        baseURL: `${ZHIPU_GLM_CODING_SERVICE_PRESET_BASE_URL}/models`,
      }),
    ).toBeUndefined()
    expect(
      getAiZhipuEndpointMismatch({
        servicePresetId: "zhipu-glm",
        baseURL: "https://zhipu-proxy.internal/v4",
      }),
    ).toBeUndefined()
    expect(getAiZhipuEndpointMismatch({ servicePresetId: "deepseek" })).toBeUndefined()
  })
})

describe("AI zhipu repair advice", () => {
  test("maps wrong account type on the coding endpoint to a credential repair", () => {
    const advice = getAiZhipuRouteRepairAdvice({
      errorKind: "invalid-credential",
      servicePresetId: "zhipu-glm-coding",
      baseURL: ZHIPU_GLM_CODING_SERVICE_PRESET_BASE_URL,
    })

    expect(advice?.field).toBe("credential")
    expect(advice?.message).toContain("编程套餐专用 Key")
    expect(advice?.message).toContain("不通用")
    expect(advice?.message).not.toMatch(/api[_-]?key\s*[:=]|secret|bearer\s+/i)
  })

  test("maps model permission gaps on the coding endpoint to a model repair", () => {
    const advice = getAiZhipuRouteRepairAdvice({
      errorKind: "model-unavailable",
      servicePresetId: "zai-glm-coding",
      baseURL: ZAI_GLM_CODING_SERVICE_PRESET_BASE_URL,
    })

    expect(advice?.field).toBe("modelId")
    expect(advice?.message).toContain("套餐范围")
    expect(advice?.message).toContain("GLM-5.3")
  })

  test("maps quota exhaustion on the coding endpoint to the plan reset semantics", () => {
    const advice = getAiZhipuRouteRepairAdvice({
      errorKind: "rate-limited",
      baseURL: ZAI_GLM_CODING_SERVICE_PRESET_BASE_URL,
    })

    expect(advice?.field).toBe("summary")
    expect(advice?.message).toContain("5 小时")
  })

  test("maps balance-style failures on the general endpoint to the coding endpoint hint", () => {
    const advice = getAiZhipuRouteRepairAdvice({
      errorKind: "invalid-credential",
      servicePresetId: "zhipu-glm",
      baseURL: ZHIPU_GLM_SERVICE_PRESET_BASE_URL,
    })

    expect(advice?.field).toBe("credential")
    expect(advice?.message).toContain("通用地址不会使用套餐额度")
    expect(advice?.message).toContain(ZHIPU_GLM_CODING_SERVICE_PRESET_BASE_URL)
  })

  test("endpoint mismatch wins over error-kind advice and non-zhipu routes stay silent", () => {
    expect(
      getAiZhipuRouteRepairAdvice({
        errorKind: "model-unavailable",
        servicePresetId: "zhipu-glm-coding",
        baseURL: ZHIPU_GLM_SERVICE_PRESET_BASE_URL,
      })?.field,
    ).toBe("baseURL")
    expect(
      getAiZhipuRouteRepairAdvice({
        errorKind: "invalid-credential",
        servicePresetId: "deepseek",
        baseURL: "https://api.deepseek.com",
      }),
    ).toBeUndefined()
    expect(
      getAiZhipuRouteRepairAdvice({
        errorKind: "request-timeout",
        servicePresetId: "zhipu-glm",
        baseURL: ZHIPU_GLM_SERVICE_PRESET_BASE_URL,
      }),
    ).toBeUndefined()
  })
})
