import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import {
  AUTH_STATUS_OPERATION,
  AUTH_STATUS_PROTOCOL_VERSION,
  AUTH_STATUS_READY_FRAME,
  resolveAuthStatus,
  runAuthStatusWorker,
  validateAuthStatusRequest,
} from "./auth-status-worker.mjs";

const request = (overrides = {}) => ({
  version: AUTH_STATUS_PROTOCOL_VERSION,
  requestId: "auth-status-test",
  operation: AUTH_STATUS_OPERATION,
  providerId: "openai-compatible",
  servicePresetId: "custom-openai-compatible",
  apiFormat: "openai-chat-completions",
  baseURL: "https://provider.example/v1",
  credentialPolicy: "required",
  credentialStatus: "missing",
  ...overrides,
});

describe("Pi auth-status operation", () => {
  it("uses a stable v7 ready handshake", () => {
    expect(AUTH_STATUS_READY_FRAME).toMatchObject({
      version: AUTH_STATUS_PROTOCOL_VERSION,
      event: { type: "ready", sdk: "1.3.0" },
    });
  });

  it("reports required credentials as missing without receiving a secret", () => {
    const result = resolveAuthStatus(request());
    expect(result).toMatchObject({ status: "missing", authType: "api-key", source: "connection" });
    expect(JSON.stringify(result)).not.toMatch(/apiKey|authorization|secret|token/i);
  });

  it("reports configured credentials and keeps the source connection-scoped", () => {
    expect(resolveAuthStatus(request({ credentialStatus: "configured" }))).toMatchObject({
      status: "configured", authType: "api-key", source: "connection",
    });
  });

  it("uses the binding policy for fixed presets instead of trusting a caller override", () => {
    expect(resolveAuthStatus(request({
      providerId: "openai",
      servicePresetId: "openai",
      apiFormat: "openai-responses",
      baseURL: "https://api.openai.com/v1",
      credentialPolicy: "optional",
      credentialStatus: "missing",
    })).status).toBe("missing");
  });

  it.each([
    ["optional", "missing", { status: "configured", authType: "keyless", source: "none" }],
    ["none", "unavailable", { status: "configured", authType: "keyless", source: "none" }],
  ])("allows %s policy to use a keyless connection", (credentialPolicy, credentialStatus, expected) => {
    expect(resolveAuthStatus(request({ credentialPolicy, credentialStatus }))).toMatchObject(expected);
  });

  it.each([
    ["required", "missing", { status: "missing", authType: "api-key", source: "connection" }],
    ["optional", "missing", { status: "configured", authType: "keyless", source: "none" }],
    ["none", "configured", { status: "configured", authType: "keyless", source: "none" }],
  ])("honors explicit %s policy for an unbound compatible connection", (credentialPolicy, credentialStatus, expected) => {
    expect(resolveAuthStatus(request({ servicePresetId: undefined, credentialPolicy, credentialStatus }))).toMatchObject({
      ...expected,
      binding: { endpointProfile: "legacy-unbound", authPolicy: credentialPolicy },
    });
  });

  it("surfaces credential-store failure and route mismatch as unavailable", () => {
    expect(resolveAuthStatus(request({ credentialStatus: "unavailable" }))).toMatchObject({
      status: "unavailable", authType: "api-key", source: "unavailable",
    });
    expect(resolveAuthStatus(request({ servicePresetId: "openai", providerId: "openai-compatible" }))).toMatchObject({
      status: "unavailable", reason: "provider-mismatch", source: "unavailable",
    });
  });

  it("rejects secret-shaped and unknown input fields", () => {
    expect(() => validateAuthStatusRequest({ ...request(), apiKey: "must-not-enter" })).toThrow("invalid-auth-status-request");
    expect(() => validateAuthStatusRequest({ ...request(), authorization: "Bearer must-not-enter" })).toThrow("invalid-auth-status-request");
    expect(() => validateAuthStatusRequest({ ...request(), credentialStatus: "unknown" })).toThrow("invalid-auth-status-request");
  });

  it("emits exactly one ready frame followed by one operation result", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const chunks = [];
    output.on("data", (chunk) => chunks.push(chunk));
    const running = runAuthStatusWorker({ input, output });
    input.end(`${JSON.stringify(request({ requestId: "worker-test", credentialStatus: "configured" }))}\n`);
    await running;
    const frames = Buffer.concat(chunks).toString("utf8").trim().split("\n").map(JSON.parse);
    expect(frames).toHaveLength(2);
    expect(frames[0]).toMatchObject({ version: 7, event: { type: "ready", sdk: "1.3.0" } });
    expect(frames[1]).toMatchObject({
      version: 7,
      event: {
        type: "operation-result",
        requestId: "worker-test",
        operation: "auth-status",
        result: { status: "configured", authType: "api-key", source: "connection" },
      },
    });
  });
});
