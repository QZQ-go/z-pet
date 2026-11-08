import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { createDiagnosticWriter } from "./diagnostics.mjs";
import {
  MAX_OPERATION_REQUEST_BYTES,
  operationWorkerIsMain,
  readSingleRequest,
  runOperationWorker,
} from "./operation-worker.mjs";

const request = { version: 7, requestId: "operation-test", operation: "fixture" };

function inputOf(value) {
  const input = new PassThrough();
  input.end(value);
  return input;
}

describe("Pi v7 operation worker", () => {
  it("rejects malformed UTF-8 instead of replacing it in request text", async () => {
    const invalid = Buffer.concat([Buffer.from('{"value":"'), Buffer.from([0xff]), Buffer.from('"}\n')]);
    await expect(readSingleRequest(inputOf(invalid))).rejects.toThrow("operation-request-utf8");
  });

  it("rejects multiple, malformed and over-budget requests", async () => {
    await expect(readSingleRequest(inputOf("{}\n{}\n"))).rejects.toThrow("operation-request-count");
    await expect(readSingleRequest(inputOf("not-json\n"))).rejects.toThrow("operation-request-json");
    await expect(readSingleRequest(inputOf(" ".repeat(MAX_OPERATION_REQUEST_BYTES + 1)))).rejects.toThrow("operation-request-budget");
  });

  it("recognizes the CLI entrypoint across Windows and space-containing paths", () => {
    expect(operationWorkerIsMain("auth-status-worker.mjs", "/tmp/z-pet build/auth-status-worker.mjs")).toBe(true);
    expect(operationWorkerIsMain("auth-status-worker.mjs", "C:\\z-pet build\\auth-status-worker.mjs")).toBe(true);
    expect(operationWorkerIsMain("auth-status-worker.mjs", "/tmp/auth-status.test.mjs")).toBe(false);
  });

  it("bounds a silent request input and emits no successful terminal frame", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    let result = "";
    output.on("data", (chunk) => { result += chunk; });
    const running = runOperationWorker({
      operation: "fixture",
      validate: (value) => value,
      execute: async () => ({ ok: true }),
      input,
      output,
      deadlineMs: 10,
    });
    await expect(running).rejects.toThrow("operation-timeout");
    expect(result).not.toContain("operation-result");
    expect(input.destroyed).toBe(true);
  });

  it("rejects a cancelled operation even if the implementation resolves later", async () => {
    const input = inputOf(`${JSON.stringify(request)}\n`);
    const output = new PassThrough();
    let result = "";
    output.on("data", (chunk) => { result += chunk; });
    const controller = new AbortController();
    const running = runOperationWorker({
      operation: "fixture",
      validate: (value) => value,
      execute: async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
        return { ok: true };
      },
      input,
      output,
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(new Error("fixture-cancelled")), 5);
    await expect(running).rejects.toThrow("fixture-cancelled");
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(result).not.toContain("operation-result");
    expect(result).toContain('"type":"error"');
    expect(result).toContain('"kind":"provider-unavailable"');
  });

  it("emits only an allowlisted error kind after a validated request", async () => {
    const input = inputOf(`${JSON.stringify(request)}\n`);
    const output = new PassThrough();
    let result = "";
    output.on("data", (chunk) => { result += chunk; });
    const running = runOperationWorker({
      operation: "fixture",
      validate: (value) => value,
      execute: async () => { throw new Error("provider secret: fixture-key"); },
      input,
      output,
    });
    await expect(running).rejects.toThrow("provider secret");
    const frames = result.trim().split("\n").map(JSON.parse);
    expect(frames).toHaveLength(2);
    expect(frames[1]).toEqual({
      version: 7,
      event: { type: "error", requestId: "operation-test", operation: "fixture", kind: "provider-unavailable" },
    });
    expect(result).not.toContain("fixture-key");
  });

  it("attaches only a bounded HTTP status to allowlisted error kinds", async () => {
    for (const [status, present] of [[429, true], [700, false], ["private", false]]) {
      const input = inputOf(`${JSON.stringify(request)}\n`);
      const output = new PassThrough();
      let result = "";
      output.on("data", (chunk) => { result += chunk; });
      const running = runOperationWorker({
        operation: "fixture",
        validate: (value) => value,
        execute: async () => { throw Object.assign(new Error("rate-limited"), { status }); },
        input,
        output,
      });
      await expect(running).rejects.toThrow("rate-limited");
      const frame = result.trim().split("\n").map(JSON.parse)[1];
      expect(frame.event).toEqual(present
        ? { type: "error", requestId: "operation-test", operation: "fixture", kind: "rate-limited", status: 429 }
        : { type: "error", requestId: "operation-test", operation: "fixture", kind: "rate-limited" });
    }
  });

  it.each([undefined, "off", "detailed"])("keeps operation diagnostics gated and secrets redacted in %s mode", async (mode) => {
    const lines = [];
    const diagnostic = createDiagnosticWriter({ mode, write: (line) => lines.push(line) });
    const output = new PassThrough();
    let result = "";
    output.on("data", (chunk) => { result += chunk; });
    await expect(runOperationWorker({
      operation: "fixture", validate: (value) => value,
      input: inputOf(`${JSON.stringify({ ...request, apiKey: "exact-private-key" })}\n`), output, diagnostic,
      execute: async (_request, context) => {
        context.diagnostic("provider.request", { body: { prompt: "fixed probe", echoed: "exact-private-key" } });
        throw new Error("provider rejected exact-private-key");
      },
    })).rejects.toThrow("provider rejected");
    expect(result).not.toContain("exact-private-key");
    expect(lines.join("")).not.toContain("exact-private-key");
    if (mode === "detailed") {
      expect(lines.map((line) => JSON.parse(line).stage)).toEqual(["operation.request", "provider.request", "operation.exception"]);
      expect(lines.join("")).toContain("[redacted]");
    } else expect(lines).toEqual([]);
  });
});
