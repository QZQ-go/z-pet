import { describe, expect, it } from "vitest";
import { createDiagnosticWriter, diagnosticBody, diagnosticEndpoint, diagnosticResponseHeaders, MAX_DIAGNOSTIC_BYTES, MAX_DIAGNOSTIC_EVENT_BYTES } from "./diagnostics.mjs";
import { boundedResponse } from "./agent.mjs";

const capture = (mode = "detailed") => {
  const lines = [];
  const diagnostic = createDiagnosticWriter({ mode, write: (line) => lines.push(line) });
  return { diagnostic, lines, events: () => lines.map((line) => JSON.parse(line)) };
};

describe("Pi developer diagnostic isolation", () => {
  it("retains useful request/error details while redacting credentials recursively", () => {
    const { diagnostic, lines, events } = capture();
    diagnostic.registerSecret("fixture-private-credential");
    const error = new Error("provider denied fixture-private-credential", { cause: new Error("Bearer an-unregistered-secret") });
    diagnostic("provider.request", {
      messages: [{ role: "user", content: "Explain this failure" }],
      apiKey: "another-private-key", nested: { access_token: "private-token", headers: { authorization: "private-header" } },
      note: 'sk-notregistered123 apiKey="unknown-secret" data:image/png;base64,secret-image-data',
      error,
    });
    const result = lines.join("");
    for (const secret of ["fixture-private-credential", "an-unregistered-secret", "another-private-key", "private-token", "private-header", "sk-notregistered123", "unknown-secret", "secret-image-data"]) expect(result).not.toContain(secret);
    expect(events()[0].detail.messages[0].content).toBe("Explain this failure");
    expect(events()[0].detail.error).toMatchObject({ name: "Error", message: "provider denied [redacted]", cause: { message: "Bearer [redacted]" } });
    expect(events()[0].detail.error.stack).toContain("Error:");
  });

  it.each(["off", "metadata", undefined, "true"])("writes nothing in %s mode", (mode) => {
    const { diagnostic, lines } = capture(mode ?? "");
    const payload = { get body() { throw new Error("disabled diagnostics must not inspect data"); } };
    diagnostic.registerSecret("key");
    diagnostic("request", payload);
    expect(diagnostic.enabled).toBe(false);
    expect(lines).toEqual([]);
  });

  it("caps each JSONL event and the entire worker without breaking JSON", () => {
    const { diagnostic, lines } = capture();
    for (let i = 0; i < 1000; i++) diagnostic("provider.request", { content: "汉字\"".repeat(50_000) });
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.length).toBeLessThan(1000);
    expect(lines.every((line) => Buffer.byteLength(line) <= MAX_DIAGNOSTIC_EVENT_BYTES)).toBe(true);
    expect(lines.reduce((sum, line) => sum + Buffer.byteLength(line), 0)).toBeLessThanOrEqual(MAX_DIAGNOSTIC_BYTES);
    expect(lines.slice(0, -1).every((line) => JSON.parse(line).detail.truncated)).toBe(true);
    expect(JSON.parse(lines.at(-1))).toMatchObject({ stage: "diagnostic.truncated", detail: { reason: "worker-diagnostic-budget" } });
  });

  it("does not leak a credential crossing the string truncation boundary", () => {
    const { diagnostic, lines } = capture();
    const secret = "distinctive-private-value-for-boundary";
    diagnostic.registerSecret(secret);
    diagnostic("test", { content: "x".repeat(24 * 1024 - 10) + secret + "tail" });
    expect(lines.join("")).not.toContain("distinctive");
  });

  it("omits binary and accessors and handles cycles and long error chains", () => {
    const { diagnostic, events } = capture();
    const item = { binary: new Uint8Array([1, 2]), get unsafe() { throw new Error("getter"); } };
    item.circular = item;
    let error = new Error("root");
    for (let i = 0; i < 20; i++) error = new Error(`cause ${i}`, { cause: error });
    diagnostic("test", { item, error });
    expect(events()[0].detail.item).toEqual({ binary: "[binary omitted]", unsafe: "[accessor omitted]", circular: "[circular]" });
    expect(JSON.stringify(events())).not.toContain('"message":"root"');
  });

  it("does not fail if its diagnostic destination throws", () => {
    const diagnostic = createDiagnosticWriter({ mode: "detailed", write() { throw new Error("broken pipe"); } });
    expect(() => diagnostic("test", { content: "hello" })).not.toThrow();
  });

  it("records only safe endpoint metadata and bounds body parsing", () => {
    expect(diagnosticEndpoint("https://user:password@provider.test/private-route/chat/completions?api_key=secret#secret"))
      .toEqual({ origin: "https://provider.test", operation: "chat/completions" });
    expect(diagnosticBody("x".repeat(1024 * 1024 + 1))).toMatchObject({ omitted: "body-budget" });
    expect(diagnosticBody(new Uint8Array([1]))).toEqual({ omitted: "non-text-body" });
  });

  it("omits provider wire image payloads while keeping neighboring text and tool arguments", () => {
    const body = JSON.stringify({
      model: "claude-fixture",
      messages: [
        { role: "user", content: [
          { type: "text", text: "describe" },
          { type: "image", source: { type: "base64", media_type: "image/png", data: "QUJD" }, cache_control: { type: "ephemeral" } },
        ] },
      ],
      tools: [{ name: "bash", command: { command: "ls" } }],
    });
    const parsed = diagnosticBody(body);
    const content = parsed.messages[0].content;
    expect(content[0]).toEqual({ type: "text", text: "describe" });
    expect(content[1]).toEqual({ omitted: true, reason: "image-content" });
    expect(parsed.tools).toEqual([{ name: "bash", command: { command: "ls" } }]);
    expect(JSON.stringify(parsed)).not.toContain("QUJD");

    // OpenAI and Gemini wire shapes are omitted through the same boundary.
    expect(JSON.stringify(diagnosticBody(JSON.stringify({
      input: [{ role: "user", content: [{ type: "input_text", text: "hi" }, { type: "input_image", image_url: "data:image/png;base64,QUJD" }] }],
    })))).not.toContain("QUJD");
    expect(JSON.stringify(diagnosticBody(JSON.stringify({
      contents: [{ role: "user", parts: [{ text: "hi" }, { inlineData: { mimeType: "image/png", data: "QUJD" } }] }],
    })))).not.toContain("QUJD");
  });

  it("keeps an allowlisted failure-header digest and never a credential-bearing header", () => {
    const headers = new Headers({
      "content-type": "application/json",
      "retry-after": "30",
      "x-ratelimit-remaining-requests": "0",
      "cf-ray": "8f1a2b3c4d5e",
      "x-opencode-session": "z-pet",
      "x-opencode-plan": "go",
      authorization: "Bearer private-credential",
      "set-cookie": "session=private-credential",
      "x-internal-debug": "unlisted",
    });
    const digest = diagnosticResponseHeaders(headers);
    expect(digest).toEqual({
      "content-type": "application/json",
      "retry-after": "30",
      "x-ratelimit-remaining-requests": "0",
      "cf-ray": "8f1a2b3c4d5e",
      "x-opencode-plan": "go",
    });
    expect(JSON.stringify(digest)).not.toContain("private-credential");
    expect(JSON.stringify(digest)).not.toContain("z-pet");
  });

  it("bounds the header digest and survives unusable input", () => {
    const many = Object.fromEntries(Array.from({ length: 40 }, (_value, index) => [`x-ratelimit-slot-${index}`, "x".repeat(400)]));
    const digest = diagnosticResponseHeaders(many);
    expect(Object.keys(digest)).toHaveLength(16);
    expect(Object.values(digest).every((value) => value.length === 200)).toBe(true);
    expect(diagnosticResponseHeaders(new Headers({ "x-internal-debug": "unlisted" }))).toEqual({ omitted: "no-allowlisted-headers" });
    expect(diagnosticResponseHeaders(undefined)).toEqual({ omitted: "no-allowlisted-headers" });
  });
});

describe("bounded error response preview", () => {
  it("retains SDK response text and captures only the first 8 KiB", async () => {
    const previews = [];
    const text = "first " + "x".repeat(20_000);
    const response = await boundedResponse(new Response(text, { status: 500 }), 32_000, (detail) => previews.push(detail));
    expect(await response.text()).toBe(text);
    expect(previews).toHaveLength(1);
    expect(previews[0].truncated).toBe(true);
    expect(previews[0].body).toBe("first [truncated]");
  });

  it("omits binary bodies and a credential split at the preview boundary", async () => {
    const { diagnostic, lines, events } = capture();
    diagnostic.registerSecret("private-credential-crosses-boundary");
    for (const raw of [
      new Response("fixture " + "x".repeat(8150) + ' "apiKey":"private-credential-crosses-boundary"', { status: 500 }),
      new Response(new Uint8Array([1, 2, 3, 4]), { status: 500, headers: { "content-type": "application/octet-stream" } }),
    ]) {
      await (await boundedResponse(raw, 32_000, (detail) => diagnostic("preview", detail))).text();
    }
    expect(lines.join("")).not.toContain("private-credential");
    expect(events()[1].detail.body).toEqual({ omitted: "non-text-body" });
  });

  it("still enforces the SDK body budget and reports the read error", async () => {
    const previews = [];
    let cancelled = false;
    const response = await boundedResponse(new Response(new ReadableStream({
      pull(controller) { controller.enqueue(new Uint8Array(1024).fill(97)); },
      cancel() { cancelled = true; },
    }), { status: 500 }), 2048, (detail) => previews.push(detail));
    await expect(response.text()).rejects.toThrow("response-budget");
    expect(cancelled).toBe(true);
    expect(previews).toHaveLength(1);
    expect(previews[0].error.message).toBe("response-budget");
    expect(previews[0].body.length).toBeLessThanOrEqual(8192);
  });
});
