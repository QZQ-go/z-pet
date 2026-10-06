import { describe, expect, it, vi } from "vitest";

import {
	createLocalDiagnosticCopy,
	createLocalDiagnosticStore,
	installRendererDiagnostics,
	resolveDiagnosticSurfaceFromView,
	type LocalDiagnosticEvent,
} from "./local-diagnostics";
import {
	clearConsoleLocalDiagnostics,
	createConsoleDiagnosticReportCopy,
	createConsoleLocalDiagnosticCopy,
} from "./local-diagnostics-copy";
import { createAiChatTraceStore } from "../chat/pet-chat-observability";

class MemoryStorage implements Storage {
	private values = new Map<string, string>();

	get length(): number {
		return this.values.size;
	}

	clear(): void {
		this.values.clear();
	}

	getItem(key: string): string | null {
		return this.values.get(key) ?? null;
	}

	key(index: number): string | null {
		return [...this.values.keys()][index] ?? null;
	}

	removeItem(key: string): void {
		this.values.delete(key);
	}

	setItem(key: string, value: string): void {
		this.values.set(key, value);
	}
}

describe("local diagnostics", () => {
	it("keeps a bounded redacted renderer diagnostic buffer", () => {
		let id = 0;
		const store = createLocalDiagnosticStore({
			capacity: 2,
			createId: () => `event-${++id}`,
			now: () => new Date("2026-06-02T00:00:00.000Z"),
		});

		store.append({
			source: "renderer",
			surface: "main",
			category: "first",
			severity: "info",
			message: "first",
		});
		store.append({
			source: "renderer",
			surface: "chat",
			category: "second",
			severity: "error",
			message: "failed with sk-secret123",
			payload: {
				apiKey: "secret",
				path: "/Users/example/private/file.png",
				count: 1,
			},
		});
		store.append({
			source: "renderer",
			surface: "console",
			category: "third",
			severity: "warn",
			message: "third",
		});

		const events = store.listRecent();
		expect(events).toHaveLength(2);
		expect(events[0].id).toBe("event-2");
		expect(events[0].message).toBe("redacted");
		expect(events[0].payload).toEqual({
			apiKey: "[redacted]",
			path: "[redacted]",
			count: 1,
		});
		expect(events[1].id).toBe("event-3");
	});

	it("truncates long multibyte messages without splitting surrogate pairs", () => {
		let id = 0;
		const store = createLocalDiagnosticStore({
			createId: () => `event-${++id}`,
			now: () => new Date("2026-06-02T00:00:00.000Z"),
		});

		const event = store.append({
			source: "renderer",
			surface: "main",
			category: `分类${"🎉".repeat(120)}`,
			severity: "error",
			message: `x${"🎉".repeat(150)}`,
			reason: `原因${"🚀".repeat(150)}`,
			stack: [...Array(12)].map(() => `栈帧👉组合`).join("\n"),
			payload: { detail: `详情${"😀".repeat(150)}` },
		});

		expect(event.category.length).toBeLessThanOrEqual(80);
		expect(event.message.length).toBeLessThanOrEqual(200);
		expect(event.reason?.length).toBeLessThanOrEqual(200);
		expect(event.stack?.split("\n")).toHaveLength(8);

		const detail = event.payload?.detail;
		expect(typeof detail === "string" ? detail.length : 0).toBeLessThanOrEqual(
			160,
		);

		const fields = [
			event.category,
			event.message,
			event.reason ?? "",
			event.stack ?? "",
			typeof detail === "string" ? detail : "",
		];

		for (const field of fields) {
			expect(field.length).toBeGreaterThan(0);
			expect(() => encodeURIComponent(field)).not.toThrow();
		}

		expect(event.message.endsWith("...")).toBe(true);
		expect(event.message.startsWith("x🎉")).toBe(true);
	});

	it("shares diagnostics through best-effort storage", () => {
		const storage = new MemoryStorage();
		const firstStore = createLocalDiagnosticStore({
			storage,
			createId: () => "event-1",
			now: () => new Date("2026-06-02T00:00:00.000Z"),
		});
		const secondStore = createLocalDiagnosticStore({ storage });

		firstStore.append({
			source: "renderer",
			surface: "main",
			category: "renderer-error",
			severity: "error",
			message: "boom",
		});

		expect(secondStore.listRecent()).toEqual([
			expect.objectContaining({
				id: "event-1",
				message: "boom",
			}),
		]);
	});

	it("captures renderer error and unhandled rejection events", async () => {
		const listeners = new Map<string, EventListener>();
		let id = 0;
		const store = createLocalDiagnosticStore({
			createId: () => `event-${++id}`,
			now: () => new Date("2026-06-02T00:00:00.000Z"),
		});
		const appendNative = vi.fn<() => Promise<void>>(() => Promise.resolve());
		const windowObject = {
			addEventListener(type: string, listener: EventListener) {
				listeners.set(type, listener);
			},
			removeEventListener(type: string) {
				listeners.delete(type);
			},
		};

		const uninstall = installRendererDiagnostics({
			surface: "console",
			store,
			appendNative,
			windowObject,
		});

		listeners.get("error")?.({
			message: "script failed",
			error: new Error("script failed"),
			filename: "/Users/example/Project/z-pet/src/main.ts",
			lineno: 12,
			colno: 3,
		} as ErrorEvent);
		listeners.get("unhandledrejection")?.({
			reason: new Error("async failed"),
		} as PromiseRejectionEvent);
		await Promise.resolve();

		expect(store.listRecent()).toEqual([
			expect.objectContaining({
				category: "renderer-error",
				message: "script failed",
				payload: expect.objectContaining({ filename: "[redacted]" }),
			}),
			expect.objectContaining({
				category: "renderer-unhandled-rejection",
				message: "async failed",
			}),
		]);
		expect(appendNative).toHaveBeenCalledTimes(2);

		uninstall();
		expect(listeners.size).toBe(0);
	});

	it("creates a combined local diagnostic copy with native fallback", async () => {
		const store = createLocalDiagnosticStore({
			createId: () => "renderer-event-1",
			now: () => new Date("2026-06-02T00:00:00.000Z"),
		});
		const nativeEvent: LocalDiagnosticEvent = {
			id: "native-event-1",
			createdAt: "2026-06-02T00:00:01.000Z",
			source: "tauri",
			surface: "unknown",
			category: "startup",
			severity: "warn",
			message: "restore failed",
		};
		store.append({
			source: "renderer",
			surface: "console",
			category: "renderer-error",
			severity: "error",
			message: "boom",
		});

		const copy = await createLocalDiagnosticCopy({
			surface: "console",
			store,
			generatedAt: "2026-06-02T00:00:02.000Z",
			invoke: async <T>(command: string) => {
				if (command === "diagnostics_retention_status") {
					return {
						status: "ok",
						eventCount: 1,
						maxTotalEvents: 10000,
						maxProblemEvents: 5000,
						maxInfoEvents: 1000,
						writePruneInterval: 100,
						writeCountSincePrune: 1,
						lastPrunedAt: "2026-06-02T00:00:00Z",
						lastVacuumedAt: null,
						retentionPolicyVersion: "diagnostics-retention-v1",
					} as T;
				}

				return [nativeEvent] as T;
			},
		});
		const parsed = JSON.parse(copy);

		expect(parsed.kind).toBe("z-pet-local-diagnostic");
		expect(parsed.renderer.eventCount).toBe(1);
		expect(parsed.native.status).toBe("ok");
		expect(parsed.native.events[0].id).toBe("native-event-1");
		expect(parsed.diagnosticsDatabase).toMatchObject({
			status: "ok",
			eventCount: 1,
			maxTotalEvents: 10000,
			retentionPolicyVersion: "diagnostics-retention-v1",
		});
	});

	it("creates a unified console diagnostic report with AI sections", async () => {
		const chatTraceStore = createAiChatTraceStore({
			createId: () => "trace-event-1",
			now: () => new Date("2026-06-02T00:00:03.000Z"),
		});
		chatTraceStore.append({
			traceId: "round-1",
			step: "chat-lifecycle",
			result: "failed",
			reason: "failed with sk-secret123456",
			payloadSummary: {
				apiKey: "sk-secret123456",
				actionToken: "feedback-thinking",
			},
		});

		const copy = await createConsoleDiagnosticReportCopy("console", {
			chatTraceStore,
			generatedAt: "2026-06-02T00:00:04.000Z",
			localDiagnosticCopy: async () =>
				JSON.stringify({
					kind: "z-pet-local-diagnostic",
					generatedAt: "2026-06-02T00:00:02.000Z",
					surface: "console",
					renderer: {
						eventCount: 1,
						events: [
							{
								id: "renderer-event-1",
								createdAt: "2026-06-02T00:00:01.000Z",
								source: "renderer",
								surface: "console",
								category: "renderer-error",
								severity: "error",
								message: "boom",
							},
						],
					},
					native: {
						status: "ok",
						eventCount: 1,
						events: [
							{
								id: "native-event-1",
								createdAt: "2026-06-02T00:00:02.000Z",
								source: "tauri",
								surface: "unknown",
								category: "startup",
								severity: "warn",
								message: "restore failed",
							},
						],
					},
					diagnosticsDatabase: {
						status: "ok",
						eventCount: 1,
						maxTotalEvents: 10000,
						maxProblemEvents: 5000,
						maxInfoEvents: 1000,
						writePruneInterval: 100,
						writeCountSincePrune: 1,
						retentionPolicyVersion: "diagnostics-retention-v1",
					},
					notes: [],
				}),
			aiFailureDiagnostics: [
				{
					errorCode: "model-unavailable",
					providerId: "openai-compatible",
					modelId: "local-model",
					apiFormat: "openai-chat-completions",
					endpointKind: "chat-completions",
					baseURLOrigin: "https://api.example.com/v1",
					credentialSource: "stored",
					statusCode: 404,
					failureStage: "chat-request",
					count: 2,
					latestCreatedAt: "2026-06-02T00:00:03.000Z",
				},
			],
			aiConnectionDiagnostic: {
				ok: false,
				providerId: "openai-compatible",
				modelId: "local-model",
				baseURL: "https://api.example.com/v1",
				apiFormat: "openai-chat-completions",
				endpointKind: "chat-completions",
				credentialSource: "stored",
				statusCode: 404,
				errorKind: "model-unavailable",
			},
			savedConfigurationDiagnostics: {
				status: "ok",
				items: [
					{
						id: "connection-1",
						serviceName: "Local endpoint",
						providerId: "openai-compatible",
						modelId: "local-model",
						apiFormat: "openai-chat-completions",
						endpointKind: "chat-completions",
						baseURL: "https://api.example.com/v1",
						credentialStatus: "configured",
						status: "configured",
					},
				],
			},
		});
		const parsed = JSON.parse(copy);

		expect(parsed.kind).toBe("z-pet-diagnostic-report");
		expect(parsed.schemaVersion).toBe(1);
		expect(parsed.summary).toMatchObject({
			rendererEventCount: 1,
			nativeEventCount: 1,
			nativeStatus: "ok",
			aiChatTraceEventCount: 1,
			recentAiFailureCount: 1,
			diagnosticsDatabaseStatus: "ok",
		});
		expect(parsed.events.renderer[0].id).toBe("renderer-event-1");
		expect(parsed.events.native[0].id).toBe("native-event-1");
		expect(parsed.ai.chatTrace.eventCount).toBe(1);
		expect(parsed.ai.chatTrace.events[0].reason).toBe("redacted");
		expect(parsed.ai.chatTrace.events[0].payloadSummary.apiKey).toBe(
			"[redacted]",
		);
		expect(parsed.ai.chatTrace.events[0].payloadSummary.actionToken).toBe(
			"feedback-thinking",
		);
		expect(parsed.ai.recentFailures[0]).toMatchObject({
			errorCode: "model-unavailable",
			endpointKind: "chat-completions",
			count: 2,
		});
		expect(parsed.ai.connectionDiagnostics).toMatchObject({
			status: "failed",
			errorKind: "model-unavailable",
		});
		expect(parsed.ai.savedConfigurationDiagnostics.items[0]).toMatchObject({
			serviceName: "Local endpoint",
			credentialStatus: "configured",
		});
		expect(JSON.stringify(parsed)).not.toContain("sk-secret123456");
		expect(JSON.stringify(parsed)).not.toContain("/Users/");
	});

	it("keeps report generation available when native diagnostics are unavailable", async () => {
		const copy = await createConsoleLocalDiagnosticCopy("console", {
			generatedAt: "2026-06-02T00:00:04.000Z",
			chatTraceStore: createAiChatTraceStore(),
			localDiagnosticCopy: async () =>
				JSON.stringify({
					kind: "z-pet-local-diagnostic",
					surface: "console",
					renderer: {
						eventCount: 0,
						events: [],
					},
					native: {
						status: "unavailable",
						eventCount: 0,
						events: [],
					},
					diagnosticsDatabase: { status: "unavailable" },
					notes: ["native diagnostics unavailable"],
				}),
		});
		const parsed = JSON.parse(copy);

		expect(parsed.kind).toBe("z-pet-diagnostic-report");
		expect(parsed.summary).toMatchObject({
			nativeStatus: "unavailable",
			diagnosticsDatabaseStatus: "unavailable",
		});
		expect(parsed.ai.connectionDiagnostics).toBeNull();
		expect(parsed.ai.savedConfigurationDiagnostics).toEqual({
			status: "ok",
			items: [],
		});
		expect(parsed.notes).toEqual(
			expect.arrayContaining([
				"native diagnostics unavailable",
				"diagnostics SQLite unavailable；native 可能正在使用进程内 fallback。",
			]),
		);
	});

	it("clears renderer diagnostics and AI chat trace even when native clear is unavailable", async () => {
		const localDiagnosticStore = createLocalDiagnosticStore();
		const chatTraceStore = createAiChatTraceStore();
		localDiagnosticStore.append({
			source: "renderer",
			surface: "console",
			category: "renderer-error",
			severity: "error",
			message: "boom",
		});
		chatTraceStore.append({
			traceId: "round-1",
			step: "chat-lifecycle",
			result: "ok",
		});

		const status = await clearConsoleLocalDiagnostics({
			localDiagnosticStore,
			chatTraceStore,
			clearNative: async () => {
				throw new Error("native unavailable");
			},
		});

		expect(status).toBe("native-unavailable");
		expect(localDiagnosticStore.listRecent()).toEqual([]);
		expect(chatTraceStore.listRecent()).toEqual([]);
	});

	it("maps view query values to diagnostic surfaces", () => {
		expect(resolveDiagnosticSurfaceFromView(null)).toBe("main");
		expect(resolveDiagnosticSurfaceFromView("console")).toBe("console");
		expect(resolveDiagnosticSurfaceFromView("chat")).toBe("chat");
		expect(resolveDiagnosticSurfaceFromView("unexpected")).toBe("unknown");
	});
});
