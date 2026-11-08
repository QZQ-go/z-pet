import { describe, expect, it } from "vitest";

import {
	assembleDiagnosticReport,
	serializeDiagnosticReport,
	DIAGNOSTIC_REPORT_MAX_BYTES,
	type AssembleDiagnosticReportInput,
} from "./diagnostic-report";
import type { LocalDiagnosticEvent } from "./local-diagnostics";
import { createAiChatTraceStore } from "../chat/pet-chat-observability";

function baseInput(
	overrides: Partial<AssembleDiagnosticReportInput> = {},
): AssembleDiagnosticReportInput {
	return {
		generatedAt: "2026-11-03T00:00:00.000Z",
		surface: "console",
		rendererEvents: [],
		nativeEvents: [],
		runtimeContext: {
			runId: "run-1770000000000-4321",
			appVersion: "0.2.1",
			buildType: "debug",
			platform: "macos",
			arch: "aarch64",
			pid: 4321,
			startedAt: "2026-11-03T00:00:00Z",
			processRole: "main",
		},
		runtimeSummary: {
			runId: "run-1770000000000-4321",
			startupStage: "window-ready",
			previousRun: {
				classification: "normal",
				runId: "run-1769999000000-1000",
				detail: null,
				startupStage: "exit-complete",
				panicDigest: null,
			},
			archiveCleanup: null,
		},
		sinkHealth: null,
		retentionStatus: null,
		rendererStorageAvailable: true,
		chatTraceEvents: [],
		aiFailureDiagnostics: [],
		aiConnectionDiagnostic: null,
		savedConfigurationDiagnostics: null,
		...overrides,
	};
}

describe("diagnostic report schema v2 assembler", () => {
	it("keeps host identity and lifecycle in dedicated sections", () => {
		const snapshot = assembleDiagnosticReport(baseInput());

		expect(snapshot.kind).toBe("z-pet-diagnostic-report");
		expect(snapshot.schemaVersion).toBe(2);
		expect(snapshot.app).toMatchObject({
			version: "0.2.1",
			runId: "run-1770000000000-4321",
			platform: "macos",
			pid: 4321,
			surface: "console",
		});
		expect(snapshot.runtime).toMatchObject({
			startupStage: "window-ready",
			previousRun: { classification: "normal" },
		});
		expect(snapshot.storage.renderer.storageMode).toBe("memory+localstorage");
	});

	it("reports null instead of fabricating missing host context", () => {
		const snapshot = assembleDiagnosticReport(
			baseInput({ runtimeContext: null, runtimeSummary: null }),
		);

		expect(snapshot.app.version).toBeNull();
		expect(snapshot.app.runId).toBeNull();
		expect(snapshot.app.pid).toBeNull();
		expect(snapshot.runtime.startupStage).toBeNull();
		expect(snapshot.runtime.previousRun).toBeNull();
		expect(
			snapshot.coverage.sources.find((source) => source.source === "runtime-summary"),
		).toMatchObject({ available: false, reason: "runtime-summary-unavailable" });
	});

	it("distinguishes an empty AI failure query from an unavailable source", () => {
		const empty = assembleDiagnosticReport(baseInput({
			aiFailureDiagnostics: [],
			aiFailureDiagnosticsStatus: "ok",
		}));
		expect(empty.coverage.sources.find((source) => source.source === "ai-failure-summaries"))
			.toMatchObject({ available: true, returnedCount: 0 });

		const unavailable = assembleDiagnosticReport(baseInput({
			aiFailureDiagnostics: [],
			aiFailureDiagnosticsStatus: "unavailable",
		}));
		expect(unavailable.coverage.sources.find((source) => source.source === "ai-failure-summaries"))
			.toMatchObject({ available: false, reason: "ai-failure-summary-unavailable", returnedCount: 0 });
		expect(unavailable.ai.recentFailures).toEqual([]);
		expect(unavailable.notes).toContain("AI 失败摘要不可用；聊天正文未纳入诊断报告。");
	});

	it("preserves other report sources when an optional chat trace source fails", () => {
		const snapshot = assembleDiagnosticReport(baseInput({
			rendererEvents: [{
				id: "renderer-event",
				createdAt: "2026-11-03T00:00:00Z",
				source: "renderer",
				surface: "console",
				category: "test",
				severity: "warn",
				message: "kept",
			}],
			chatTraceStatus: "unavailable",
		}));
		expect(snapshot.events.renderer).toHaveLength(1);
		expect(snapshot.ai.chatTrace).toMatchObject({ status: "unavailable", eventCount: 0, events: [] });
		expect(snapshot.coverage.sources.find((source) => source.source === "ai-chat-trace"))
			.toMatchObject({ available: false, reason: "ai-chat-trace-unavailable" });
	});

	it("marks a failed saved-configuration source without discarding other content", () => {
		const snapshot = assembleDiagnosticReport(baseInput({
			rendererEvents: [{
				id: "kept",
				createdAt: "2026-11-03T00:00:00Z",
				source: "renderer",
				surface: "console",
				category: "test",
				severity: "warn",
				message: "kept",
			}],
			savedConfigurationDiagnostics: { status: "unavailable", items: [] },
		}));
		expect(snapshot.events.renderer).toHaveLength(1);
		expect(snapshot.coverage.sources.find((source) => source.source === "saved-ai-configurations"))
			.toMatchObject({ available: false, reason: "saved-ai-configuration-unavailable" });
		expect(snapshot.notes).toContain("已保存连接摘要不可用。");
	});

	it("marks unavailable sources and keeps legacy v1 events unbackfilled", () => {
		const legacyEvent: LocalDiagnosticEvent = {
			id: "legacy-1",
			createdAt: "2026-06-01T00:00:00Z",
			source: "tauri",
			surface: "unknown",
			category: "legacy",
			severity: "warn",
			message: "old row",
		};
		const snapshot = assembleDiagnosticReport(
			baseInput({
				nativeEvents: [legacyEvent],
				nativeListFailed: true,
			}),
		);

		expect(snapshot.coverage.sources.find((s) => s.source === "native-merged-list"))
			.toMatchObject({ available: false, reason: "native-list-unavailable" });
		expect(snapshot.events.native[0].runId).toBeUndefined();
		expect(snapshot.events.native[0].schemaVersion).toBeUndefined();
		expect(snapshot.notes).toContain("native 事件读取失败；报告仅保留其他可用来源。");
	});

	it("enforces the 2 MiB budget by trimming oldest groups with omissions", () => {
		const bigMessage = "x".repeat(64 * 1024);
		const nativeEvents: LocalDiagnosticEvent[] = Array.from({ length: 80 }, (_, index) => ({
			id: `native-${index}`,
			createdAt: `2026-11-03T00:${String(index % 60).padStart(2, "0")}:00Z`,
			source: "tauri",
			surface: "unknown",
			category: "bulk",
			severity: "warn",
			message: bigMessage,
		}));
		const chatTraceStore = createAiChatTraceStore();
		for (let index = 0; index < 50; index += 1) {
			chatTraceStore.append({
				traceId: `trace-${index}`,
				step: "chat-lifecycle",
				result: "ok",
				payloadSummary: { detail: bigMessage },
			});
		}

		const snapshot = assembleDiagnosticReport(
			baseInput({
				nativeEvents,
				rendererEvents: [
					{
						id: "renderer-1",
						createdAt: "2026-11-03T00:00:00Z",
						source: "renderer",
						surface: "console",
						category: "renderer-error",
						severity: "error",
						message: bigMessage,
					},
				],
				chatTraceEvents: chatTraceStore.listRecent(50),
			}),
		);

		const serialized = serializeDiagnosticReport(snapshot);
		const byteLength = new TextEncoder().encode(serialized).length;

		expect(byteLength).toBeLessThanOrEqual(DIAGNOSTIC_REPORT_MAX_BYTES);
		// Never cut mid-byte: the result must stay valid JSON.
		const parsed = JSON.parse(serialized);
		expect(parsed.kind).toBe("z-pet-diagnostic-report");
		expect(parsed.app.runId).toBe("run-1770000000000-4321");
		expect(parsed.coverage.omissions.length).toBeGreaterThan(0);
		for (const omission of parsed.coverage.omissions) {
			expect(omission.reason).toContain("report-size-budget");
			expect(omission.droppedCount).toBeGreaterThan(0);
		}
	});
});
