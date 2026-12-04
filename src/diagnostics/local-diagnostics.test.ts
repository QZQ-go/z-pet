import { describe, expect, it, vi } from "vitest";

import {
	cachedNativeRuntimeContext,
	createLocalDiagnosticCopy,
	createLocalDiagnosticStore,
	installRendererDiagnostics,
	resolveDiagnosticSurfaceFromView,
	setCachedNativeRuntimeContext,
	warmNativeRuntimeContext,
	withHostRuntimeContext,
	type LocalDiagnosticEvent,
	type NativeDiagnosticInvoke,
} from "./local-diagnostics";
import {
	clearConsoleLocalDiagnostics,
	createConsoleDiagnosticReport,
	createConsoleLocalDiagnosticReport,
} from "./local-diagnostics-report";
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

	it("keeps event.message when window error carries no Error object", () => {
		const listeners = new Map<string, EventListener>();
		const store = createLocalDiagnosticStore({
			createId: () => "event-no-error-object",
			now: () => new Date("2026-06-02T00:00:00.000Z"),
		});
		installRendererDiagnostics({
			surface: "main",
			store,
			appendNative: () => Promise.resolve(),
			windowObject: {
				addEventListener(type: string, listener: EventListener) {
					listeners.set(type, listener);
				},
				removeEventListener(type: string) {
					listeners.delete(type);
				},
			},
		});

		listeners.get("error")?.({
			message: "Uncaught SyntaxError: unexpected token",
			error: null,
			filename: "https://cdn.example.com/app.js",
			lineno: 1,
			colno: 1,
		} as unknown as ErrorEvent);

		const [event] = store.listRecent();
		expect(event.message).toBe(
			"Uncaught SyntaxError: unexpected token",
		);
		expect(event.payload).toEqual({
			filename: "https://cdn.example.com/app.js",
			lineno: 1,
			colno: 1,
		});
	});

	it("classifies Window errors correctly and bounds repeated renderer writes", () => {
		const listeners = new Map<string, EventListener>();
		const storage = new MemoryStorage();
		const persistEvent = vi.spyOn(storage, "setItem");
		const store = createLocalDiagnosticStore({
			createId: (() => { let id = 0; return () => `event-window-${++id}`; })(),
		now: () => new Date("2026-06-02T00:00:00.000Z"),
			storage,
	});
		const appendNative = vi.fn<() => Promise<void>>(() => Promise.resolve());
		installRendererDiagnostics({
			surface: "chat",
			store,
			appendNative,
			windowObject: {
				addEventListener(type: string, listener: EventListener) {
					listeners.set(type, listener);
				},
				removeEventListener(type: string) {
					listeners.delete(type);
				},
			},
		});

		let currentTime = 1_000;
		vi.spyOn(Date, "now").mockImplementation(() => currentTime);
		const reportWindowError = () => listeners.get("error")?.({
			message: "ResizeObserver loop completed with undelivered notifications",
			error: new Error("ResizeObserver loop completed with undelivered notifications"),
			filename: "C:\\Users\\example\\app.js",
			lineno: 42,
			colno: 7,
			target: { nodeName: "Window" },
		} as unknown as ErrorEvent);

		reportWindowError();
		for (let index = 0; index < 120; index += 1) reportWindowError();

		expect(store.listRecent()).toHaveLength(1);
		expect(store.listRecent()[0]).toMatchObject({
			category: "renderer-error",
			severity: "error",
			message: "ResizeObserver loop completed with undelivered notifications",
			payload: { filename: "[redacted]", lineno: 42, colno: 7 },
		});
		expect(store.listRecent()[0]?.stack).toContain("Error: ResizeObserver loop completed");
		expect(JSON.stringify(store.listRecent())).not.toContain("example");
		expect(appendNative).toHaveBeenCalledTimes(1);
		expect(persistEvent).toHaveBeenCalledTimes(1);

		currentTime += 5_000;
		reportWindowError();
		expect(store.listRecent()).toHaveLength(2);
		expect(store.listRecent()[1]?.payload?.suppressedCount).toBe(120);
		expect(appendNative).toHaveBeenCalledTimes(2);
		expect(persistEvent).toHaveBeenCalledTimes(2);

		vi.restoreAllMocks();
	});

	it("records resource load failures without the full URL", () => {
		const listeners = new Map<string, EventListener>();
		const store = createLocalDiagnosticStore({
			createId: () => "event-resource",
			now: () => new Date("2026-06-02T00:00:00.000Z"),
		});
		installRendererDiagnostics({
			surface: "main",
			store,
			appendNative: () => Promise.resolve(),
			windowObject: {
				addEventListener(type: string, listener: EventListener) {
					listeners.set(type, listener);
				},
				removeEventListener(type: string) {
					listeners.delete(type);
				},
			},
		});

		const image = { nodeType: 1, localName: "img", nodeName: "IMG" };
		listeners.get("error")?.({
			message: "",
			error: null,
			target: image,
		} as unknown as ErrorEvent);

		const [event] = store.listRecent();
		expect(event.category).toBe("renderer-resource-error");
		expect(event.severity).toBe("warn");
		expect(event.payload).toEqual({
			resourceType: "img",
			phase: "load",
		});
		expect(JSON.stringify(event)).not.toContain("http");
	});

	it("summarizes non-Error rejection payloads by type placeholder only", () => {
		const listeners = new Map<string, EventListener>();
		const store = createLocalDiagnosticStore({
			createId: () => `event-rejection-${Math.random()}`,
			now: () => new Date("2026-06-02T00:00:00.000Z"),
		});
		installRendererDiagnostics({
			surface: "main",
			store,
			appendNative: () => Promise.resolve(),
			windowObject: {
				addEventListener(type: string, listener: EventListener) {
					listeners.set(type, listener);
				},
				removeEventListener(type: string) {
					listeners.delete(type);
				},
			},
		});

		listeners.get("unhandledrejection")?.({
			reason: { secret: "must-not-appear", nested: { apiKey: "sk-x" } },
		} as unknown as PromiseRejectionEvent);
		listeners.get("unhandledrejection")?.({
			reason: null,
		} as unknown as PromiseRejectionEvent);
		listeners.get("unhandledrejection")?.({
			reason: "plain rejection message",
		} as unknown as PromiseRejectionEvent);

		const events = store.listRecent();
		expect(events[0].message).toBe("unhandled-rejection");
		expect(events[0].payload).toEqual({ rejectionKind: "object" });
		expect(JSON.stringify(events[0])).not.toContain("must-not-appear");
		expect(events[0].payload).not.toHaveProperty("apiKey");
		expect(events[1].message).toBe("unhandled-rejection");
		expect(events[1].payload).toEqual({ rejectionKind: "null" });
		expect(events[2].message).toBe("plain rejection message");
		expect(events[2].payload).toBeUndefined();
	});

	it("installs renderer diagnostics idempotently per window", async () => {
		const listeners = new Map<string, Set<EventListener>>();
		const store = createLocalDiagnosticStore({
			createId: () => "event-idempotent",
			now: () => new Date("2026-06-02T00:00:00.000Z"),
		});
		const windowObject = {
			addEventListener(type: string, listener: EventListener) {
				listeners.set(type, (listeners.get(type) ?? new Set()).add(listener));
			},
			removeEventListener(type: string, listener: EventListener) {
				listeners.get(type)?.delete(listener);
			},
		};

		const firstUninstall = installRendererDiagnostics({
			surface: "main",
			store,
			appendNative: () => Promise.resolve(),
			windowObject,
		});
		const secondUninstall = installRendererDiagnostics({
			surface: "main",
			store,
			appendNative: () => Promise.resolve(),
			windowObject,
		});

		expect(secondUninstall).toBe(firstUninstall);
		expect(listeners.get("error")?.size).toBe(1);
		expect(listeners.get("unhandledrejection")?.size).toBe(1);

		listeners.get("error")?.forEach((listener) =>
			listener({
				message: "boom",
				error: new Error("boom"),
			} as unknown as ErrorEvent),
		);
		await Promise.resolve();

		expect(store.listRecent()).toHaveLength(1);

		firstUninstall();
		expect(listeners.get("error")?.size ?? 0).toBe(0);
	});

	it("sanitizes schema v2 event fields with bounded budgets", () => {
		const store = createLocalDiagnosticStore({
			createId: () => "event-v2-sanitize",
			now: () => new Date("2026-06-02T00:00:00.000Z"),
		});

		const event = store.append({
			source: "renderer",
			surface: "console",
			category: "v2",
			severity: "warn",
			message: "v2 field budget check",
			schemaVersion: 2,
			scope: `scope-${"x".repeat(200)}`,
			eventCode: `diagnostics.storage.${"y".repeat(200)}`,
			operation: "z".repeat(200),
			result: "failed",
			durationMs: Number.POSITIVE_INFINITY,
			errorKind: "e".repeat(200),
			causeCode: "c".repeat(200),
			runId: `run-1-2 /Users/secret ${"r".repeat(200)}`,
			requestId: "q".repeat(200),
		});

		expect(event.schemaVersion).toBe(2);
		expect(event.scope?.length).toBeLessThanOrEqual(80);
		expect(event.eventCode?.length).toBeLessThanOrEqual(80);
		expect(event.operation?.length).toBeLessThanOrEqual(80);
		expect(event.result).toBe("failed");
		expect(event.durationMs).toBeUndefined();
		expect(event.errorKind?.length).toBeLessThanOrEqual(32);
		expect(event.causeCode?.length).toBeLessThanOrEqual(80);
		expect(event.runId).toBe("redacted");
		expect(event.requestId?.length).toBeLessThanOrEqual(120);

		const bounded = store.append({
			source: "renderer",
			surface: "console",
			category: "v2",
			severity: "warn",
			message: "bounded duration",
			durationMs: 12.5,
		});
		expect(bounded.durationMs).toBe(12.5);

		const negative = store.append({
			source: "renderer",
			surface: "console",
			category: "v2",
			severity: "warn",
			message: "negative duration",
			durationMs: -3,
		});
		expect(negative.durationMs).toBeUndefined();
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

				return {
					events: [nativeEvent],
					coverage: {
						requestedLimit: 100,
						returnedCount: 1,
						availableCount: 1,
						sqliteAvailable: true,
						fallbackBuffered: 0,
						truncated: false,
					},
				} as T;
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

		const report = await createConsoleDiagnosticReport("console", {
			chatTraceStore,
			generatedAt: "2026-06-02T00:00:04.000Z",
			baseDiagnosticReport: async () =>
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
		const parsed = JSON.parse(report);

		expect(parsed.kind).toBe("z-pet-diagnostic-report");
		expect(parsed.schemaVersion).toBe(2);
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
		const report = await createConsoleLocalDiagnosticReport("console", {
			generatedAt: "2026-06-02T00:00:04.000Z",
			chatTraceStore: createAiChatTraceStore(),
			baseDiagnosticReport: async () =>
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
		const parsed = JSON.parse(report);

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

	it("keeps successful AI summaries when every optional native source fails", async () => {
		const invoke = vi.fn(async () => {
			throw new Error("private native failure detail");
		}) as unknown as NativeDiagnosticInvoke;
		const report = await createConsoleDiagnosticReport("console", {
			generatedAt: "2026-11-03T00:00:04.000Z",
			chatTraceStore: createAiChatTraceStore(),
			invoke,
			aiFailureDiagnostics: [{
				errorCode: "model-unavailable",
				count: 1,
				latestCreatedAt: "2026-11-03T00:00:03.000Z",
			}],
		});
		const parsed = JSON.parse(report);

		expect(parsed.kind).toBe("z-pet-diagnostic-report");
		expect(parsed.ai.recentFailures).toMatchObject([
			{ errorCode: "model-unavailable", count: 1 },
		]);
		expect(parsed.coverage.sources.find((source: { source: string }) => source.source === "native-merged-list"))
			.toMatchObject({ available: false, reason: "native-list-unavailable" });
		expect(parsed.coverage.sources.find((source: { source: string }) => source.source === "retention-status"))
			.toMatchObject({ available: false, reason: "retention-unavailable" });
		expect(JSON.stringify(parsed)).not.toContain("private native failure detail");
		expect(invoke).toHaveBeenCalled();
	});

	it("marks malformed native list responses unavailable", async () => {
		const invoke = (async <T>(command: string) => {
			if (command === "diagnostics_list_events") {
				return {
					events: [{
						id: "native-1",
						createdAt: "2026-11-03T00:00:00.000Z",
						source: "tauri",
						surface: "console",
						category: "native-error",
						severity: "error",
						message: "native error",
					}],
					coverage: {},
				} as T;
			}
			throw new Error("private native failure detail");
		}) as NativeDiagnosticInvoke;
		const report = await createConsoleDiagnosticReport("console", {
			generatedAt: "2026-11-03T00:00:05.000Z",
			invoke,
			chatTraceStore: createAiChatTraceStore(),
		});
		const parsed = JSON.parse(report);

		expect(parsed.coverage.sources.find((source: { source: string }) => source.source === "native-merged-list"))
			.toMatchObject({ available: false, reason: "native-list-unavailable" });
		expect(parsed.summary.nativeStatus).toBe("unavailable");
		expect(parsed.notes).toContain("native 事件读取失败；报告仅保留其他可用来源。");
		expect(JSON.stringify(parsed)).not.toContain("private native failure detail");
	});

	it("reports per-sink clear results instead of a single fulfilled flag", async () => {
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

		const summary = await clearConsoleLocalDiagnostics({
			localDiagnosticStore,
			chatTraceStore,
			clearNativeDetailed: async () => ({
				overall: "unavailable",
				sqlite: "unavailable",
				fallbackBuffer: "unavailable",
				maintenanceWarning: "storage-unavailable",
			}),
		});

		expect(summary.overall).toBe("partial");
		expect(summary.rendererMemory).toBe("cleared");
		expect(summary.rendererStorage).toBe("not-applicable");
		expect(summary.nativeSqlite).toBe("unavailable");
		expect(summary.notes).toEqual(
			expect.arrayContaining([
				"native 诊断存储不可用：无法确认本地事件库已清空。",
				"维护操作告警：storage-unavailable",
			]),
		);
		expect(localDiagnosticStore.listRecent()).toEqual([]);
		expect(chatTraceStore.listRecent()).toEqual([]);
	});

	it("marks overall failed when the sqlite deletion itself fails", async () => {
		const localDiagnosticStore = createLocalDiagnosticStore();

		const summary = await clearConsoleLocalDiagnostics({
			localDiagnosticStore,
			chatTraceStore: createAiChatTraceStore(),
			clearNativeDetailed: async () => ({
				overall: "partial",
				sqlite: "cleared",
				fallbackBuffer: "cleared",
				maintenanceWarning: "vacuum-failed",
			}),
		});

		expect(summary.overall).toBe("partial");
		expect(summary.nativeSqlite).toBe("cleared");
		expect(summary.maintenanceWarning).toBe("vacuum-failed");
		expect(summary.notes).toContain("维护操作告警：vacuum-failed");
	});

	it("surfaces storage degradation and coverage limits in the copy report", async () => {
		const store = createLocalDiagnosticStore({
			createId: () => "renderer-event-degraded",
			now: () => new Date("2026-11-03T00:00:00.000Z"),
		});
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
			generatedAt: "2026-11-03T00:00:01.000Z",
			invoke: async <T>(command: string) => {
				if (command === "diagnostics_retention_status") {
					throw new Error("database unavailable");
				}
				if (command === "diagnostics_sink_health") {
					return {
						state: "degraded",
						storageMode: "memory-fallback",
						lastWriteFailureAt: "2026-11-03T00:00:00Z",
						lastRecoveryAt: null,
						bufferedCount: 3,
						droppedCount: 2,
						firstDroppedAt: "2026-11-02T00:00:00Z",
						lastDroppedAt: "2026-11-02T01:00:00Z",
						replayPendingCount: 3,
						maintenanceState: null,
						generation: 4,
						counterScope: "process-generation",
					} as T;
				}

				return {
					events: [],
					coverage: {
						requestedLimit: 100,
						returnedCount: 0,
						availableCount: 150,
						sqliteAvailable: false,
						fallbackBuffered: 3,
						truncated: true,
					},
				} as T;
			},
		});
		const parsed = JSON.parse(copy);

		expect(parsed.native.coverage).toMatchObject({
			sqliteAvailable: false,
			truncated: true,
			availableCount: 150,
		});
		expect(parsed.sinkHealth).toMatchObject({
			state: "degraded",
			storageMode: "memory-fallback",
			bufferedCount: 3,
		});
		expect(parsed.notes).toEqual(
			expect.arrayContaining([
				"native SQLite 查询失败：事件仅来自进程内 fallback，可能不完整。",
				"native 事件超出查询限额：本次返回 0 / 可见 150 条。",
				expect.stringContaining("诊断存储降级（memory-fallback）"),
				expect.stringContaining("fallback 溢出丢弃 2 条"),
			]),
		);
	});

	it("maps view query values to diagnostic surfaces", () => {
		expect(resolveDiagnosticSurfaceFromView(null)).toBe("main");
		expect(resolveDiagnosticSurfaceFromView("console")).toBe("console");
		expect(resolveDiagnosticSurfaceFromView("chat")).toBe("chat");
		expect(resolveDiagnosticSurfaceFromView("unexpected")).toBe("unknown");
	});

	it("stamps host runtime context onto renderer events once warmed", async () => {
		setCachedNativeRuntimeContext(null);

		const before = withHostRuntimeContext({
			source: "renderer",
			surface: "console",
			category: "runtime-context",
			severity: "warn",
			message: "before warm",
		});
		expect(before.runId).toBeUndefined();
		expect(before.schemaVersion).toBeUndefined();

		const invoke = vi.fn(async <T>(command: string) => {
			expect(command).toBe("diagnostics_get_runtime_context");
			return {
				runId: "run-1770000000000-4321",
				appVersion: "0.2.1",
				buildType: "debug",
				platform: "macos",
				arch: "aarch64",
				pid: 4321,
				startedAt: "2026-11-03T00:00:00Z",
				processRole: "main",
			} as T;
		});

		const warmed = await warmNativeRuntimeContext(invoke as never);
		expect(warmed?.runId).toBe("run-1770000000000-4321");
		expect(cachedNativeRuntimeContext()?.appVersion).toBe("0.2.1");

		const after = withHostRuntimeContext({
			source: "renderer",
			surface: "console",
			category: "runtime-context",
			severity: "warn",
			message: "after warm",
		});
		expect(after.runId).toBe("run-1770000000000-4321");
		expect(after.schemaVersion).toBe(2);

		// Existing explicit run ids are not overwritten.
		const explicit = withHostRuntimeContext({
			source: "renderer",
			surface: "console",
			category: "runtime-context",
			severity: "warn",
			message: "explicit",
			runId: "run-explicit",
		});
		expect(explicit.runId).toBe("run-explicit");

		setCachedNativeRuntimeContext(null);
	});

	it("keeps runtime context missing when native is unavailable", async () => {
		setCachedNativeRuntimeContext(null);

		const context = await warmNativeRuntimeContext(async () => {
			throw new Error("native unavailable");
		});

		expect(context).toBeNull();
		expect(cachedNativeRuntimeContext()).toBeNull();

		const event = withHostRuntimeContext({
			source: "renderer",
			surface: "console",
			category: "runtime-context",
			severity: "warn",
			message: "browser-only",
		});
		expect(event.runId).toBeUndefined();
	});
});
