import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PI_RESPONSES_FIXTURE_CHAT_OUTPUT_TOKENS, PI_RESPONSES_FIXTURE_MODEL, PI_RESPONSES_FIXTURE_TOKEN } from "./pi-responses-webview-fixture.mjs";
import { PI_RESPONSES_WEBVIEW_ACTIONS, createPiResponsesWebviewOverlay, parsePiResponsesResult, createPiResponsesObservationChecks, projectPiResponsesDiagnostics, createPiResponsesDiagnosticChecks, scanPiResponsesSecrets } from "./run-pi-responses-webview-e2e.mjs";

function observations() {
  return ["probe", "chat", "title", "cancel", "failure"].map((scenario, index) => ({
    requestStartOrder: scenario === "failure" ? 6 : index + 1, requestStartedAtMs: 1000 + index * 100,
    ...(scenario === "cancel" ? { abortOrder: 5, abortedAtMs: 1350 } : {}),
    scenario, method: "POST", path: "/v1/responses", queryPresent: false, modelId: PI_RESPONSES_FIXTURE_MODEL, authorization: "present", authorizationValid: true,
    stream: true, store: false, maxOutputTokens: scenario === "probe" ? 16 : PI_RESPONSES_FIXTURE_CHAT_OUTPUT_TOKENS, toolCount: 0, inputCount: 1, minimalProbeInput: scenario === "probe",
    status: scenario === "failure" ? 503 : 200, termination: scenario === "cancel" ? "client-aborted" : scenario === "failure" ? "http-error" : "completed", aborted: scenario === "cancel",
  }));
}

describe("Pi Responses WebView runner gates", () => {
  it("requires three process phases with zero requests while saving or reopening", () => {
    expect(PI_RESPONSES_WEBVIEW_ACTIONS).toEqual(["pi-responses-save", "pi-responses-run", "pi-responses-reopen"]);
    for (const action of ["pi-responses-save", "pi-responses-reopen"]) {
      expect(createPiResponsesObservationChecks(action, []).every((entry) => entry.ok)).toBe(true);
      expect(createPiResponsesObservationChecks(action, observations()).every((entry) => entry.ok)).toBe(false);
    }
  });

  it("detects retries, wrong protocol, wrong auth, dropped budget and unreleased cancellation", () => {
    expect(createPiResponsesObservationChecks("pi-responses-run", observations()).filter((entry) => !entry.ok)).toEqual([]);
    for (const mutate of [
      (entries) => entries.push(entries[4]),
      (entries) => { entries[1].path = "/v1/chat/completions"; },
      (entries) => { entries[1].authorizationValid = false; },
      (entries) => { entries[0].maxOutputTokens = 8192; },
      (entries) => { entries[1].maxOutputTokens = 8192; },
      (entries) => { entries[2].toolCount = 1; },
      (entries) => { entries[3].aborted = false; },
    ]) { const entries = observations(); mutate(entries); expect(createPiResponsesObservationChecks("pi-responses-run", entries).every((entry) => entry.ok)).toBe(false); }
  });

  it("rejects cancellation released only after the following request or process exit", () => {
    const entries = observations();
    const cancelled = entries.find((entry) => entry.scenario === "cancel");
    cancelled.abortOrder = 7; cancelled.abortedAtMs = 1500;
    expect(createPiResponsesObservationChecks("pi-responses-run", entries).find((entry) => entry.id === "fixture:cancel-released-before-next-request").ok).toBe(false);
    cancelled.abortOrder = 5; cancelled.abortedAtMs = 1350;
    expect(createPiResponsesObservationChecks("pi-responses-run", entries).find((entry) => entry.id === "fixture:cancel-released-before-next-request").ok).toBe(true);
  });

  it("parses a complete output buffer and rejects absent, duplicate, malformed or wrong-action frames", () => {
    const result = { operation: "pi-responses-save", ok: true, checks: [{ id: "saved", ok: true }] };
    const frame = `prefix ZPET_E2E_RESULT:${JSON.stringify(result)}\n`;
    expect(parsePiResponsesResult(frame, result.operation).checks.every((entry) => entry.ok)).toBe(true);
    for (const output of ["", frame + frame, frame + "ZPET_E2E_RESULT:{\n"]) expect(parsePiResponsesResult(output, result.operation).checks.every((entry) => entry.ok)).toBe(false);
    expect(parsePiResponsesResult(frame, "pi-responses-run").checks.every((entry) => entry.ok)).toBe(false);
  });

  it("treats the same payload on stdout and the Windows result file as one frame", () => {
    const result = { operation: "pi-responses-save", ok: true, checks: [{ id: "saved", ok: true }] };
    const frame = `ZPET_E2E_RESULT:${JSON.stringify(result)}\n`;
    const directory = mkdtempSync(join(tmpdir(), "zpet-pi-responses-result-"));
    const resultFile = join(directory, "pi-responses-save.result.json");
    try {
      writeFileSync(resultFile, JSON.stringify(result));
      expect(parsePiResponsesResult(frame, result.operation, resultFile).checks.every((entry) => entry.ok)).toBe(true);
      expect(parsePiResponsesResult("", result.operation, resultFile).checks.every((entry) => entry.ok)).toBe(true);
      writeFileSync(resultFile, JSON.stringify({ ...result, ok: false }));
      expect(parsePiResponsesResult(frame, result.operation, resultFile).checks.every((entry) => entry.ok)).toBe(false);
      writeFileSync(resultFile, JSON.stringify(result));
      expect(parsePiResponsesResult(frame + frame, result.operation, resultFile).checks.every((entry) => entry.ok)).toBe(false);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("adds narrow test-only permissions using the existing capability overlay", () => {
    const overlay = createPiResponsesWebviewOverlay(join(import.meta.dirname, "..", "src-tauri", "capabilities"), "com.qzq.zpet.pi-responses-123");
    expect(overlay.identifier).toBe("com.qzq.zpet.pi-responses-123");
    expect(overlay.app.security.capabilities).toContainEqual(expect.objectContaining({ identifier: "ai-store-e2e", windows: ["main"] }));
    expect(overlay.app.security.capabilities).toContainEqual(expect.objectContaining({ identifier: "pi-responses-webview-e2e", windows: ["main", "pet-chat"], permissions: ["core:path:allow-resolve-directory", "core:window:allow-set-min-size", "core:window:allow-set-max-size"] }));
  });

  it("projects diagnostics without request/response bodies and requires complete Pi evidence", () => {
    const projected = projectPiResponsesDiagnostics({ coverage: { complete: true, filesDiscovered: 1, filesRead: 1, warnings: [] }, requests: [{
      requestId: "request-1", backend: "pi", outcome: "completed", coverage: { complete: true, warnings: [] }, stages: ["request-start", "request-end"],
      events: [{ stage: "worker-diagnostic", data: { stage: "provider.request", detail: { endpoint: { operation: "responses" }, body: { model: PI_RESPONSES_FIXTURE_MODEL, input: [{ role: "user", content: "Reply with a short confirmation." }], extra: PI_RESPONSES_FIXTURE_TOKEN } } } }, { stage: "request-end" }],
    }] });
    expect(JSON.stringify(projected)).not.toContain(PI_RESPONSES_FIXTURE_TOKEN);
    expect(JSON.stringify(projected)).not.toContain("Reply with a short confirmation");
    expect(projected.requests[0].providerRequests[0].scenario).toBe("probe");
    expect(createPiResponsesDiagnosticChecks(projected).find((entry) => entry.id === "diagnostics:five-outbound-requests").ok).toBe(false);
    projected.requests[0].backend = "native-http";
    expect(createPiResponsesDiagnosticChecks(projected).find((entry) => entry.id === "diagnostics:pi-only").ok).toBe(false);
  });

  it("distinguishes bounded content omission from missing lifecycle evidence", () => {
    const report = { coverage: { complete: false, filesDiscovered: 1, filesRead: 1, warnings: ["Incomplete evidence: private-path"] }, requests: [{
      coverage: { complete: false, warnings: ["Capture contains explicit omission or truncation markers; detailed content is incomplete."] },
      events: [{ stage: "worker-diagnostic", data: { stage: "provider.request", detail: { body: { tools: [{ schema: { omitted: true, reason: "depth-limit" } }] } } } }], stages: [],
    }] };
    expect(projectPiResponsesDiagnostics(report).coverage).toMatchObject({ complete: false, structuralComplete: true });
    report.requests[0].coverage.warnings.push("No recorded request-end event; this may be active, interrupted or incompletely captured.");
    expect(projectPiResponsesDiagnostics(report).coverage.structuralComplete).toBe(false);
    report.requests[0].coverage.warnings.pop();
    report.coverage.filesRead = 0;
    expect(projectPiResponsesDiagnostics(report).coverage.structuralComplete).toBe(false);
  });

  it.each([
    { stage: "capture-limit", data: { omitted: true, reason: "request-byte-limit" } },
    { stage: "worker-diagnostic", data: { omitted: true, reason: "entry-byte-limit" } },
    { stage: "worker-diagnostic", data: { stage: "diagnostic.truncated", detail: { reason: "worker-diagnostic-budget" } } },
    { stage: "worker-diagnostic", data: { stage: "provider.request", detail: { truncated: true, preview: "bounded preview" } } },
  ])("rejects omitted lifecycle evidence even if a reader only emits the content warning: $stage", (event) => {
    const report = { coverage: { complete: false, filesDiscovered: 1, filesRead: 1, warnings: ["Incomplete evidence: private-path"] }, requests: [{
      coverage: { complete: false, warnings: ["Capture contains explicit omission or truncation markers; detailed content is incomplete."] }, events: [event], stages: [event.stage],
    }] };
    expect(projectPiResponsesDiagnostics(report).coverage.structuralComplete).toBe(false);
  });

  it("exempts only the credential file and finds token leaks in persisted data", () => {
    const root = mkdtempSync(join(tmpdir(), "zpet-responses-scan-test-"));
    try {
      mkdirSync(join(root, ".zpet"));
      const credentials = join(root, ".zpet", "credentials.json"); writeFileSync(credentials, PI_RESPONSES_FIXTURE_TOKEN);
      writeFileSync(join(root, "settings.json"), "{}");
      expect(scanPiResponsesSecrets(root, credentials)).toMatchObject({ complete: true, scannedFiles: 1, leakedPaths: [] });
      writeFileSync(join(root, "diagnostics.jsonl"), PI_RESPONSES_FIXTURE_TOKEN);
      expect(scanPiResponsesSecrets(root, credentials).leakedPaths).toEqual(["diagnostics.jsonl"]);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it("reports registered platform artifacts instead of scanning them as business data", () => {
    const root = mkdtempSync(join(tmpdir(), "zpet-responses-scan-platform-"));
    try {
      mkdirSync(join(root, "webview2", "EBWebView", "Default", "Code Cache", "js"), { recursive: true });
      writeFileSync(join(root, "webview2", "EBWebView", "Default", "Code Cache", "js", "cache_0"), PI_RESPONSES_FIXTURE_TOKEN);
      writeFileSync(join(root, "settings.json"), "{}");
      expect(scanPiResponsesSecrets(root, undefined, ["webview2"])).toMatchObject({
        complete: true, scannedFiles: 1, leakedPaths: [], platformArtifacts: ["webview2"],
      });
      writeFileSync(join(root, "diagnostics.jsonl"), PI_RESPONSES_FIXTURE_TOKEN);
      expect(scanPiResponsesSecrets(root, undefined, ["webview2"]).leakedPaths).toEqual(["diagnostics.jsonl"]);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});
