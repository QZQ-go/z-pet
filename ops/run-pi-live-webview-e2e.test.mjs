import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
	createIsolatedCredentialsFile,
	createPiLiveAcceptanceOverlay,
	createPiLiveDiagnosticChecks,
	mergePiLiveAcceptanceConfig,
	readLiveAcceptanceDiagnostics,
	resolveAppData,
	resolvePiArtifactDirectory,
	scanPiLiveSecrets,
	snapshotIdentityDirectory,
	validateAcceptanceKey,
  parseArguments,
  validatePiLiveAcceptanceTarget,
} from "./run-pi-live-webview-e2e.mjs";

const MODEL = "qwen3.8-flash";
const KEY = "oc_sk_fixture_live_acceptance_key_0001";
const EXPECTED = { probe: 1, chat: 1, title: 1, model: MODEL };
const CHAT_STAGES = ["request-start", "backend-selected", "worker-started", "first-output", "completed", "request-end"];
const OPERATION_STAGES = ["request-start", "backend-selected", "operation-start", "worker-started", "worker-ready", "worker-exit", "operation-end", "request-end"];

function tempDirectory(prefix) {
	return mkdtempSync(join(tmpdir(), prefix));
}

/** 低敏诊断库的最小真实形态：backend 只在 backend-selected、outcome 只在 request-end。 */
function writeDiagnosticsDatabase(path, { connectionTests = [], requests = [] }) {
	const database = new DatabaseSync(path);
	database.exec("CREATE TABLE diagnostic_events (id INTEGER PRIMARY KEY AUTOINCREMENT, category TEXT, payload_json TEXT)");
	const insert = database.prepare("INSERT INTO diagnostic_events (category, payload_json) VALUES (?, ?)");
	for (const test of connectionTests) insert.run("ai-connection-test", JSON.stringify(test));
	for (const request of requests) {
		for (const stage of request.stages) {
			insert.run("ai-chat-request", JSON.stringify({
				requestId: request.requestId, messageId: request.messageId, providerId: request.providerId,
				modelId: request.modelId, stage,
				...(stage === "backend-selected" ? { backend: request.backend ?? "pi" } : {}),
				...(stage === "request-start" ? { contentCapture: request.contentCapture ?? false } : {}),
				...(stage === "request-end" ? { outcome: request.outcome ?? "completed" } : {}),
			}));
		}
	}
	database.close();
}

function liveDiagnostics({ model = MODEL, backend = "pi", stages = CHAT_STAGES, probeStages = OPERATION_STAGES, outcome = "completed", contentCapture = false, probe = { result: "success", errorKind: null, servicePresetId: "opencode-go", endpointKind: "chat-completions", apiFormat: "openai-chat-completions" } } = {}) {
	const directory = tempDirectory("zpet-live-diagnostics-");
	const path = join(directory, "diagnostics.sqlite");
	writeDiagnosticsDatabase(path, {
		connectionTests: [probe],
		requests: [
			{ requestId: "connection-test-1", messageId: null, providerId: "openai-compatible", modelId: model, stages: probeStages, backend, outcome, contentCapture },
			{ requestId: "chat-1", messageId: "message-1", providerId: "openai-compatible", modelId: model, stages, backend, outcome, contentCapture },
			{ requestId: "chat-2", messageId: "title-task", providerId: "openai-compatible", modelId: model, stages, backend, outcome, contentCapture },
		],
	});
	return { directory, diagnostics: readLiveAcceptanceDiagnostics(path) };
}

describe("Pi live WebView acceptance runner", () => {
	it('only enables the explicitly selected alternate endpoint for memory acceptance', () => {
		const baseURL = 'https://memory-provider.example/v1';
		expect(validatePiLiveAcceptanceTarget({ memory: true, baseURL })).toEqual({
			servicePresetId: 'custom-openai-compatible', apiFormat: 'openai-chat-completions',
		});
		expect(() => validatePiLiveAcceptanceTarget({ memory: false, baseURL })).toThrow('explicitly supported endpoint');
		for (const invalid of ['http://memory-provider.example/v1', 'https://user@memory-provider.example/v1', 'https://memory-provider.example/v1?key=secret', 'https://memory-provider.example/v1#fragment', 'malformed']) {
			expect(() => validatePiLiveAcceptanceTarget({ memory: true, baseURL: invalid })).toThrow('explicitly supported endpoint');
		}
	});
	it('accepts explicit authoring HTTPS and verifies one chat without title or probe', () => {
        expect(validatePiLiveAcceptanceTarget({ authoring: true, baseURL: 'https://api.deepseek.com' })).toEqual({ servicePresetId: 'custom-openai-compatible', apiFormat: 'openai-chat-completions' });
        expect(() => validatePiLiveAcceptanceTarget({ authoring: true, baseURL: 'http://api.deepseek.com' })).toThrow();
        const diagnostics = { connectionTests: [], contentCaptureEnabled: false, requests: [{ requestId: 'image-turn', messageId: 'image-message', providerId: 'openai-compatible', modelId: 'deepseek-flash', backends: ['pi'], stages: CHAT_STAGES, outcome: 'completed', terminalCount: 1 }] };
        expect(createPiLiveDiagnosticChecks(diagnostics, { probe: 0, chat: 1, title: 0, model: 'deepseek-flash' }).every((check) => check.ok)).toBe(true);
        diagnostics.requests.push({ ...diagnostics.requests[0], requestId: 'unexpected-title', messageId: 'title-task' });
        expect(createPiLiveDiagnosticChecks(diagnostics, { probe: 0, chat: 1, title: 0, model: 'deepseek-flash' }).some((check) => !check.ok)).toBe(true);
    });
	it("writes the isolated credential file in the host credential format", () => {
		const parsed = JSON.parse(createIsolatedCredentialsFile("ai-connection:pi-live-acceptance", KEY));
		expect(parsed).toEqual({ version: 1, providers: { "ai-connection:pi-live-acceptance": { type: "apiKey", value: KEY } } });
	});

	it.each([["", "rejects an empty key"], ["too-short", "rejects a short key"], [`${KEY} with space`, "rejects a malformed key"]])(
		"validates the acceptance key (%#)",
		(value) => {
			expect(() => validateAcceptanceKey(value)).toThrow("explicit provider key");
		},
	);

	it("accepts a realistic subscription key", () => {
		expect(validateAcceptanceKey(` ${KEY}\n`)).toBe(KEY);
	});

	it("keeps every production capability and adds the acceptance grants", () => {
		const directory = tempDirectory("zpet-live-caps-");
		try {
			writeFileSync(join(directory, "default.json"), JSON.stringify({ identifier: "default" }));
			writeFileSync(join(directory, "pet-chat.json"), JSON.stringify({ identifier: "pet-chat" }));
			const overlay = createPiLiveAcceptanceOverlay(directory, "com.qzq.zpet.ci");
			expect(overlay.identifier).toBe("com.qzq.zpet.ci");
			expect(overlay.app.security.capabilities).toContainEqual("default");
			expect(overlay.app.security.capabilities).toContainEqual("pet-chat");
			expect(overlay.app.security.capabilities).toContainEqual(expect.objectContaining({
				identifier: "pi-live-acceptance", windows: ["main", "pet-chat", "pet-quick-input"],
				permissions: ["core:path:allow-resolve-directory"],
			}));
			expect(overlay.app.security.capabilities).toContainEqual(expect.objectContaining({
				identifier: "ai-store-e2e", windows: ["main"],
				permissions: expect.arrayContaining(["store:allow-reload", "store:allow-save"]),
			}));
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
	});

	it("merges the CI identity with the acceptance grants without dropping either", () => {
		const merged = mergePiLiveAcceptanceConfig(
			{ productName: "z-pet-ci", mainBinaryName: "z-pet-ci", identifier: "com.qzq.zpet.ci" },
			{ identifier: "com.qzq.zpet.ci", app: { security: { capabilities: ["default"] } } },
		);
		expect(merged).toMatchObject({
			productName: "z-pet-ci", mainBinaryName: "z-pet-ci", identifier: "com.qzq.zpet.ci",
			app: { security: { capabilities: ["default"] } },
		});
	});

	it("prefers the isolated HOME data directory when the acceptance identity wrote there", () => {
		const home = tempDirectory("zpet-live-home-");
		// Windows keeps Local / Roaming AppData apart and adds the real user profile as
		// a second candidate; macOS has one Application Support directory and no
		// user-profile fallback.
		const localRoot = process.platform === "win32" ? join(home, "AppData", "Local") : join(home, "Library", "Application Support");
		const roamingRoot = process.platform === "win32" ? join(home, "AppData", "Roaming") : localRoot;
		try {
			mkdirSync(join(localRoot, "com.qzq.zpet.ci"), { recursive: true });
			const resolved = resolveAppData(home, "com.qzq.zpet.ci");
			expect(resolved.source).toBe("isolated");
			expect(resolved.local).toBe(join(localRoot, "com.qzq.zpet.ci"));
			expect(resolved.roaming).toBe(join(roamingRoot, "com.qzq.zpet.ci"));
			expect(resolved.localRoot).toBe(localRoot);
			expect(resolved.roamingRoot).toBe(roamingRoot);
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	});

	it("resolves macOS bundle resources and otherwise uses executable-adjacent resources", () => {
		const mac = process.platform === "darwin";
		const directory = join(tmpdir(), "z-pet-ci");
		const exe = mac ? "/Applications/z-pet-ci.app/Contents/MacOS/z-pet-ci" : join(directory, "z-pet-ci.exe");
		const expected = mac ? "/Applications/z-pet-ci.app/Contents/Resources/pi" : join(directory, "pi");
		expect(resolvePiArtifactDirectory(exe).split("\\").join("/")).toBe(expected.split("\\").join("/"));
	});

	it.skipIf((process.platform === "darwin" && process.arch === "arm64") || (process.platform === "win32" && process.arch === "x64"))(
		"rejects unsupported native acceptance hosts before reading credentials or launching an app", () => {
			const result = spawnSync(process.execPath, ["ops/run-pi-live-webview-e2e.mjs", "--exe", "unused-acceptance-binary"], { encoding: "utf8" });
			expect(result.status).toBe(1);
			expect(result.stderr).toContain("Pi live WebView acceptance requires macOS Apple Silicon or Windows x64");
		});

	it("snapshots an identity directory state without reading file contents", () => {
		const directory = tempDirectory("zpet-live-state-");
		try {
			expect(snapshotIdentityDirectory(join(directory, "absent"))).toEqual({ exists: false, files: 0, bytes: 0, newestMtimeMs: 0 });
			mkdirSync(join(directory, "nested"), { recursive: true });
			writeFileSync(join(directory, "a.json"), "{}");
			writeFileSync(join(directory, "nested", "b.json"), "{\"x\":1}");
			const state = snapshotIdentityDirectory(directory);
			expect(state).toMatchObject({ exists: true, files: 2, bytes: 9 });
			expect(state.newestMtimeMs).toBeGreaterThan(0);
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
	});

	it("accepts a complete live evidence set from the low-sensitivity diagnostics database", () => {
		const { directory, diagnostics } = liveDiagnostics();
		try {
			expect(diagnostics.requests).toHaveLength(3);
			expect(diagnostics.connectionTests).toHaveLength(1);
			expect(diagnostics.contentCaptureEnabled).toBe(false);
			expect(createPiLiveDiagnosticChecks(diagnostics, EXPECTED).every((entry) => entry.ok)).toBe(true);
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
	});

	it.each([
		["a different model", { model: "kimi-k3" }],
		["a non-pi backend", { backend: "native" }],
		["a failed request", { outcome: "failed" }],
		["a request without a terminal", { stages: CHAT_STAGES.slice(0, -1) }],
		["a probe without operation stages", { probeStages: ["request-start", "request-end"] }],
		["content capture enabled", { contentCapture: true }],
		["a failed connection probe", { probe: { result: "failed", errorKind: "invalid-credential" } }],
		["a probe on another preset", { probe: { result: "success", errorKind: null, servicePresetId: "custom-openai-compatible", endpointKind: "chat-completions", apiFormat: "openai-chat-completions" } }],
	])("rejects live evidence with %s", (_label, override) => {
		const { directory, diagnostics } = liveDiagnostics(override);
		try {
			expect(createPiLiveDiagnosticChecks(diagnostics, EXPECTED).some((entry) => !entry.ok)).toBe(true);
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
	});

	it("detects the live key outside the seeded credential file only", () => {
		const root = tempDirectory("zpet-live-secret-");
		try {
			const credentials = join(root, ".zpet", "credentials.json");
			mkdirSync(join(root, ".zpet"), { recursive: true });
			writeFileSync(credentials, createIsolatedCredentialsFile("ai-connection:pi-live-acceptance", KEY));
			writeFileSync(join(root, "settings.json"), "{}");
			expect(scanPiLiveSecrets(root, KEY, credentials)).toMatchObject({ leakedPaths: [], complete: true });
			writeFileSync(join(root, "leak.log"), `Authorization: Bearer ${KEY}`);
			expect(scanPiLiveSecrets(root, KEY, credentials).leakedPaths).toEqual(["leak.log"]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});


describe("Pi memory live acceptance mode", () => {
  it("requires explicit memory opt-in and keeps the default acceptance bounded", () => {
    expect(parseArguments(["--exe", "/tmp/isolated-zpet"]).memory).toBe(false);
    expect(parseArguments(["--exe", "/tmp/isolated-zpet", "--memory"]).memory).toBe(true);
  });
  it("uses the same recorded model for the expanded memory sample", () => {
    const { directory, diagnostics } = liveDiagnostics();
    try {
      const expanded = {
        ...diagnostics,
        requests: [
          ...diagnostics.requests,
          ...Array.from({ length: 5 }, (_, index) => ({ ...diagnostics.requests[1], requestId: `memory-${index}` })),
          { ...diagnostics.requests[2], requestId: "memory-second-title" },
        ],
      };
      expect(createPiLiveDiagnosticChecks(expanded, { probe: 1, chat: 6, title: 2, model: MODEL }).every((entry) => entry.ok)).toBe(true);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  });
});


it("validates memory samples without the unrelated 16-token connection probe", () => {
  const { directory, diagnostics } = liveDiagnostics();
  try {
    const requests = diagnostics.requests.filter((request) => request.messageId);
    expect(createPiLiveDiagnosticChecks({ ...diagnostics, requests, connectionTests: [] }, { probe: 0, chat: 1, title: 1, model: MODEL }).every((entry) => entry.ok)).toBe(true);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
