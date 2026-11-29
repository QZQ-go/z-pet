import { describe, expect, it } from "vitest";
import { validateSearchArguments, validateSearchResult, webSearchTool, MAX_SEARCH_CONTENT_BYTES, validateWebFetchArguments, validateWebFetchResult, webFetchTool } from "./web-tools.mjs";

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

describe("public web fetch contract", () => {
  const result = {
    ok: true, code: "ok", requestedUrl: "https://docs.example/start",
    url: "https://docs.example/official", status: 200, contentType: "text/html",
    title: "Official docs", content: "설명", truncated: false, retrievedAt: 4,
    images: [{ url: "https://cdn.example/reference.png", alt: "Reference" }],
  };

  it("forwards an exact URL-only request to the host", async () => {
    const args = { url: result.requestedUrl };
    const signal = new AbortController().signal;
    const tool = webFetchTool((name, passed, forwardedSignal) => {
      expect([name, passed, forwardedSignal]).toEqual(["web_fetch", args, signal]);
      return result;
    });
    expect(await tool.execute("tool-1", args, signal)).toEqual(result);
    for (const bad of [{}, { ...args, headers: {} }, { url: "file:///local" },
      { url: "https://user:pass@docs.example/" }, { url: "http://docs.example:8080/" },
      { url: "https://docs.example/\n" }, { url: "https://docs.example/" + "界".repeat(1400) }]) {
      expect(() => validateWebFetchArguments(bad)).toThrow("invalid-web-fetch-arguments");
    }
  });

  it("validates actual source, response metadata and bounded image candidates", () => {
    expect(validateWebFetchResult(result)).toEqual(result);
    expect(validateWebFetchResult({ ok: false, code: "web-timeout" })).toEqual({ ok: false, code: "web-timeout" });
    for (const patch of [{ status: 404 }, { status: 206 }, { url: "data:text/plain,record" },
      { contentType: "application/octet-stream" }, { retrievedAt: -1 }, { title: "字".repeat(342) },
      { content: "x".repeat(24577) }, { images: [{ url: "https://docs.example/image", alt: "", bytes: "data" }] }]) {
      expect(() => validateWebFetchResult({ ...result, ...patch })).toThrow("invalid-web-fetch-result");
    }
  });
});
