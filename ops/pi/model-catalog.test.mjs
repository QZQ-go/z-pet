import { describe, expect, it } from "vitest";
import { CATALOG_PAGE_SIZE, createPiModelCatalog, listPiModelCatalogPage, toCatalogModel } from "./model-catalog.mjs";
import { getBuiltinCatalogData } from "./model-catalog-dev.mjs";
import {
  CATALOG_READY_FRAME,
  CATALOG_PROTOCOL_VERSION,
  runCatalogListOperation,
  validateCatalogRequest,
} from "./model-catalog-worker.mjs";

describe("Pi model catalog", () => {
  const catalogData = getBuiltinCatalogData(["openai", "openrouter"]);
  it("returns a bounded, secret-free binding summary without a model filter", () => {
    const page = listPiModelCatalogPage({
      providerId: "openai",
      servicePresetId: "openai",
    }, catalogData);
    expect(page.models.length).toBeGreaterThan(0);
    expect(page.binding).toMatchObject({
      servicePresetId: "openai",
      providerId: "openai",
      upstreamProviderId: "openai",
      endpointProfile: "openai-api",
    });
    expect(JSON.stringify(page)).not.toMatch(/"(?:apiKey|authorization|secret)"/i);
    expect(page.models[0]).not.toHaveProperty("cost");
  });

  it("includes the recent models from the Pi 1.5.2 provider snapshot", () => {
    expect(catalogData.generatedAt).toBe("2026-11-10T12:05:37.628Z");
    const openaiModels = catalogData.providers.openai.map((model) => model.id);
    const openrouterModels = catalogData.providers.openrouter.map((model) => model.id);
    expect(openaiModels).toContain("gpt-6.1-terra");
    expect(openrouterModels).toContain("anthropic/claude-fable-5.2");
    expect(openrouterModels).toContain("minimax/minimax-m3.1-flash");
    expect(openrouterModels).toContain("moonshotai/kimi-k3.1-pro");
  });

  it("binds pagination cursors to the exact catalog filter and route identity", () => {
    const first = listPiModelCatalogPage({
      providerId: "openrouter",
      servicePresetId: "openrouter",
    }, catalogData);
    expect(first.models).toHaveLength(CATALOG_PAGE_SIZE);
    expect(first.nextCursor).toEqual(expect.any(String));
    const second = listPiModelCatalogPage({
      providerId: "openrouter",
      servicePresetId: "openrouter",
      cursor: first.nextCursor,
    }, catalogData);
    expect(second.models[0].id).not.toBe(first.models[0].id);
    expect(() => listPiModelCatalogPage({
      providerId: "openrouter",
      servicePresetId: "openrouter",
      modelId: "anthropic/claude-fable-5",
      cursor: first.nextCursor,
    }, catalogData)).toThrow("invalid-cursor");
  });

  it("keeps unknown tool capability separate from strict-mode support", () => {
    expect(toCatalogModel({
      id: "model",
      provider: "provider",
      input: ["text"],
      compat: { supportsStrictMode: false },
    })).toMatchObject({ supportsVision: false, supportsToolCalls: "unknown" });
    expect(toCatalogModel({
      id: "model",
      provider: "provider",
      compat: { supportsStrictMode: true },
    })).toMatchObject({ supportsToolCalls: true });
    expect(toCatalogModel({ id: "model", provider: " " })).toBeUndefined();
  });

  it("preserves the upstream Chat Completions tool-history compatibility flag", () => {
    const model = { id: "gateway-model", type: "chat", provider: "openrouter", compat: { requiresToolsWithToolHistory: true } };
    expect(toCatalogModel(model)?.compat).toEqual({ requiresToolsWithToolHistory: true });
    expect(createPiModelCatalog({ providerId: "openrouter", servicePresetId: "openrouter" }, {
      generatedAt: Date.now(),
      providers: { openrouter: [model] },
    }).models[0].compat).toEqual({ requiresToolsWithToolHistory: true });
  });

  it("projects only bounded execution metadata", () => {
    expect(toCatalogModel({
      id: "deepseek-chat",
      provider: "deepseek",
      api: "openai-completions",
      reasoning: true,
      compat: {
        supportsDeveloperRole: false,
        supportsReasoningEffort: false,
        maxTokensField: "max_tokens",
        thinkingFormat: "deepseek",
        secret: "must-not-enter-catalog",
      },
      thinkingLevelMap: { off: null, low: "low", max: "max", extra: "drop" },
    })).toMatchObject({
      reasoning: true,
      compat: {
        supportsDeveloperRole: false,
        supportsReasoningEffort: false,
        maxTokensField: "max_tokens",
        thinkingFormat: "deepseek",
      },
      thinkingLevelMap: { off: null, low: "low", max: "max" },
    });
    expect(JSON.stringify(toCatalogModel({
      id: "deepseek-chat", provider: "deepseek", compat: { secret: "must-not-enter-catalog" },
    }))).not.toContain("secret");
  });

  it("does not project a catalog across a provider or API mismatch", () => {
    const page = listPiModelCatalogPage({
      providerId: "openai-compatible",
      servicePresetId: "openai",
      apiFormat: "openai-chat-completions",
      baseURL: "https://provider.example/v1",
    }, catalogData);
    expect(page.binding).toMatchObject({ status: "supported" });
    expect(page.models).toEqual([]);
  });
});

describe("catalog-list worker operation", () => {
  it("defines a versioned ready handshake before the operation result", () => {
    expect(CATALOG_READY_FRAME).toMatchObject({
      version: CATALOG_PROTOCOL_VERSION,
      event: { type: "ready", sdk: "1.5.2" },
    });
  });

  it("accepts only the keyless bounded request and returns an operation result", () => {
    const request = validateCatalogRequest({
      version: CATALOG_PROTOCOL_VERSION,
      requestId: "catalog-test",
      operation: "catalog-list",
      providerId: "openai",
      servicePresetId: "openai",
    });
    expect(request).not.toHaveProperty("apiKey");
    const frame = runCatalogListOperation(request);
    expect(frame).toMatchObject({
      version: CATALOG_PROTOCOL_VERSION,
      event: { type: "operation-result", requestId: "catalog-test", operation: "catalog-list" },
    });
  });

  it("rejects unknown fields and credential-shaped input", () => {
    expect(() => validateCatalogRequest({
      version: CATALOG_PROTOCOL_VERSION,
      requestId: "catalog-test",
      operation: "catalog-list",
      providerId: "openai",
      apiKey: "must-not-enter-catalog",
    })).toThrow("invalid-catalog-request");
    expect(() => validateCatalogRequest({
      version: CATALOG_PROTOCOL_VERSION,
      requestId: "catalog-test",
      operation: "catalog-list",
      providerId: "openai",
      apiFormat: "not-a-pi-api",
    })).toThrow("invalid-catalog-request");
  });
});
