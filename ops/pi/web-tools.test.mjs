import { describe, expect, it } from "vitest";
import { validateSearchArguments, validateSearchResult, webSearchTool, MAX_SEARCH_CONTENT_BYTES } from "./web-tools.mjs";

const searchResult = () => ({ ok: true, code: "ok", provider: "exa", query: "Tauri 2", content: "Tauri documentation excerpt", sources: [{ title: "Tauri", url: "https://v2.tauri.app/" }], truncated: false, retrievedAt: 1 });

describe("web search contract", () => {
  it("exposes bounded public search terms without accepting model-chosen endpoints or credentials", () => {
    expect(validateSearchArguments({ query: "桌面应用 Tauri", numResults: 3 })).toEqual({ query: "桌面应用 Tauri", numResults: 3 });
    expect(webSearchTool(() => {}).name).toBe("web_search");
    for (const args of [null, [], {}, { query: " " }, { query: "x\nprivate" }, { query: "界".repeat(342) },
      { query: "x", numResults: 0 }, { query: "x", numResults: 6 }, { query: "x", numResults: 1.5 },
      { query: "x", url: "http://localhost" }, { query: "x", apiKey: "fixture" }]) {
      expect(() => validateSearchArguments(args)).toThrow("invalid-search-arguments");
    }
  });

  it("accepts source-backed and empty results, and sanitized failures", () => {
    expect(validateSearchResult(searchResult())).toEqual(searchResult());
    expect(validateSearchResult({ ...searchResult(), sources: [], content: "" }).sources).toEqual([]);
    expect(validateSearchResult({ ok: false, code: "search-rate-limited" })).toEqual({ ok: false, code: "search-rate-limited" });
  });

  it("rejects executable links, invalid source objects, oversized output, and extra private fields", () => {
    for (const patch of [{ content: "x".repeat(MAX_SEARCH_CONTENT_BYTES + 1) }, { raw: "private" },
      { sources: [{ title: "bad", url: "javascript:alert(1)" }] }, { sources: [{ title: "bad", url: "https://user:password@example.com" }] },
      { sources: [{ title: "bad", url: "https://example.com", secret: "private" }] }, { retrievedAt: -1 }, { truncated: "true" }]) {
      expect(() => validateSearchResult({ ...searchResult(), ...patch })).toThrow("invalid-search-result");
    }
    expect(() => validateSearchResult({ ok: false, code: "search-unavailable", content: "raw upstream failure" })).toThrow();
  });
});
