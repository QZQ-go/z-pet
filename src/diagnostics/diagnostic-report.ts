import type {
	DiagnosticsListCoverage,
	DiagnosticsRetentionStatus,
	DiagnosticsSinkHealth,
	LocalDiagnosticEvent,
	LocalDiagnosticSurface,
	NativeDiagnosticInvoke,
	NativeRuntimeContext,
} from "./local-diagnostics";
import type { AiChatTraceEvent } from "../chat/pet-chat-observability";
import type { ConsoleSavedAiConfigurationDiagnostics } from "./local-diagnostics-report";

function isNativeRuntimeSummary(value: unknown): value is NativeRuntimeSummary {
	const candidate = value as Partial<NativeRuntimeSummary>;

	return (
		typeof candidate === "object" &&
		candidate !== null &&
		typeof candidate.runId === "string" &&
		(candidate.startupStage === null || typeof candidate.startupStage === "string")
	);
}

/** Runtime lifecycle summary via the guarded command; null when native is
 *  unavailable (browser-only) instead of a fabricated lifecycle. */
export async function readNativeRuntimeSummary(
	invoke: NativeDiagnosticInvoke,
): Promise<NativeRuntimeSummary | null> {
	try {
		const value = await invoke<unknown>("diagnostics_get_runtime_summary");
		if (isNativeRuntimeSummary(value)) {
			return value;
		}
	} catch {
		// Native unavailable.
	}

	return null;
}

/**
 * Native runtime lifecycle summary (ZP-2026-0162 §6.3), exposed through the
 * guarded `diagnostics_get_runtime_summary` command.
 */
export interface NativeRuntimeSummary {
	runId: string;
	startupStage: string | null;
	previousRun: {
		classification: string;
		runId: string | null;
		detail: string | null;
		startupStage: string | null;
		panicDigest: string | null;
	} | null;
	archiveCleanup: string | null;
}

/** Hard cap for the UTF-8 serialized report (ZP-2026-0162 §7.1). */
export const DIAGNOSTIC_REPORT_MAX_BYTES = 2 * 1024 * 1024;

export interface DiagnosticReportApp {
	version: string | null;
	buildType: string | null;
	platform: string | null;
	arch: string | null;
	runId: string | null;
	pid: number | null;
	processRole: string | null;
	surface: LocalDiagnosticSurface;
}

export interface DiagnosticReportRuntime {
	startupStage: string | null;
	previousRun: NativeRuntimeSummary["previousRun"];
}

export interface DiagnosticReportStorage {
	renderer: {
		available: boolean;
		storageMode: "memory+localstorage" | "memory" | "unknown";
	};
	nativeSink: DiagnosticsSinkHealth | null;
	diagnosticsDatabase: DiagnosticsRetentionStatus | { status: "unavailable" } | null;
}

export interface DiagnosticReportCoverageSource {
	source: string;
	available: boolean;
	reason?: string;
	returnedCount?: number;
}

export interface DiagnosticReportCoverage {
	sources: DiagnosticReportCoverageSource[];
	nativeList?: DiagnosticsListCoverage;
	omissions: Array<{ group: string; droppedCount: number; reason: string }>;
}

export interface DiagnosticReportSnapshot {
	kind: "z-pet-diagnostic-report";
	schemaVersion: 2;
	generatedAt: string;
	app: DiagnosticReportApp;
	runtime: DiagnosticReportRuntime;
	storage: DiagnosticReportStorage;
	coverage: DiagnosticReportCoverage;
	summary: Record<string, string | number | boolean | null>;
	events: {
		renderer: LocalDiagnosticEvent[];
		native: LocalDiagnosticEvent[];
	};
	ai: {
		chatTrace: {
			status: "ok" | "unavailable";
			eventCount: number;
			events: AiChatTraceEvent[];
		};
		recentFailures: unknown[];
		connectionDiagnostics: unknown;
		savedConfigurationDiagnostics: ConsoleSavedAiConfigurationDiagnostics | null;
	};
	diagnosticsDatabase: DiagnosticsRetentionStatus | { status: "unavailable" } | null;
	notes: string[];
}

export interface AssembleDiagnosticReportInput {
	generatedAt: string;
	surface: LocalDiagnosticSurface;
	rendererEvents: readonly LocalDiagnosticEvent[];
	nativeEvents: readonly LocalDiagnosticEvent[];
	nativeCoverage?: DiagnosticsListCoverage;
	nativeListFailed?: boolean;
	runtimeContext: NativeRuntimeContext | null;
	runtimeSummary: NativeRuntimeSummary | null;
	runtimeSummaryFailed?: boolean;
	sinkHealth: DiagnosticsSinkHealth | null;
	retentionStatus: DiagnosticsRetentionStatus | { status: "unavailable" } | null;
	rendererStorageAvailable: boolean | null;
	chatTraceEvents: readonly AiChatTraceEvent[];
	chatTraceStatus?: "ok" | "unavailable";
	aiFailureDiagnostics: readonly unknown[];
	aiFailureDiagnosticsStatus?: "ok" | "unavailable";
	aiConnectionDiagnostic: unknown;
	savedConfigurationDiagnostics: ConsoleSavedAiConfigurationDiagnostics | null;
	baseNotes?: readonly string[];
}

function byteLength(value: string): number {
	return new TextEncoder().encode(value).length;
}

export function assembleDiagnosticReport(
	input: AssembleDiagnosticReportInput,
): DiagnosticReportSnapshot {
	const coverage: DiagnosticReportCoverage = {
		sources: [
			{
				source: "renderer-recent-buffer",
				available: true,
				returnedCount: input.rendererEvents.length,
			},
			{
				source: "native-merged-list",
				available:
					!input.nativeListFailed &&
					(input.nativeCoverage === undefined ||
						input.nativeCoverage.sqliteAvailable ||
						input.nativeEvents.length > 0),
				reason:
					input.nativeListFailed ||
					(input.nativeCoverage !== undefined &&
						!input.nativeCoverage.sqliteAvailable &&
						input.nativeEvents.length === 0)
						? "native-list-unavailable"
						: undefined,
				returnedCount: input.nativeEvents.length,
			},
			{
				source: "runtime-summary",
				available: !input.runtimeSummaryFailed && input.runtimeSummary !== null,
				reason:
					input.runtimeSummaryFailed || input.runtimeSummary === null
						? "runtime-summary-unavailable"
						: undefined,
			},
			{
				source: "sink-health",
				available: input.sinkHealth !== null,
				reason: input.sinkHealth === null ? "sink-health-unavailable" : undefined,
			},
			{
				source: "retention-status",
				available:
					input.retentionStatus !== null &&
					!("status" in input.retentionStatus && input.retentionStatus.status === "unavailable"),
				reason:
					input.retentionStatus === null ||
					("status" in input.retentionStatus && input.retentionStatus.status === "unavailable")
						? "retention-unavailable"
						: undefined,
			},
			{
				source: "ai-chat-trace",
				available: (input.chatTraceStatus ?? "ok") === "ok",
				reason:
					input.chatTraceStatus === "unavailable"
						? "ai-chat-trace-unavailable"
						: undefined,
				returnedCount: input.chatTraceEvents.length,
			},
			{
				source: "ai-failure-summaries",
				available: (input.aiFailureDiagnosticsStatus ?? "ok") === "ok",
				reason:
					input.aiFailureDiagnosticsStatus === "unavailable"
						? "ai-failure-summary-unavailable"
						: undefined,
				returnedCount: input.aiFailureDiagnostics.length,
			},
			{
				source: "ai-connection-diagnostic",
				available: true,
				returnedCount: input.aiConnectionDiagnostic === null ? 0 : 1,
			},
			{
				source: "saved-ai-configurations",
				available: input.savedConfigurationDiagnostics?.status !== "unavailable",
				reason:
					input.savedConfigurationDiagnostics?.status === "unavailable"
						? "saved-ai-configuration-unavailable"
						: undefined,
				returnedCount: input.savedConfigurationDiagnostics?.items.length ?? 0,
			},
		],
		nativeList: input.nativeCoverage,
		omissions: [],
	};

	const notes = [...(input.baseNotes ?? [])];
	if (input.nativeListFailed) {
		notes.push("native 事件读取失败；报告仅保留其他可用来源。");
	}
	if (input.aiFailureDiagnosticsStatus === "unavailable") {
		notes.push("AI 失败摘要不可用；聊天正文未纳入诊断报告。");
	}
	if (input.chatTraceStatus === "unavailable") {
		notes.push("AI 动作摘要不可用；聊天正文未纳入诊断报告。");
	}
	if (input.savedConfigurationDiagnostics?.status === "unavailable") {
		notes.push("已保存连接摘要不可用。");
	}
	if (
		input.retentionStatus !== null &&
		"status" in input.retentionStatus &&
		input.retentionStatus.status === "unavailable"
	) {
		notes.push("diagnostics SQLite unavailable；native 可能正在使用进程内 fallback。");
	}
	if (input.runtimeSummary?.previousRun?.classification === "panic-evidence") {
		notes.push("上次运行记录到 panic 并未正常退出。");
	} else if (input.runtimeSummary?.previousRun?.classification === "unclean") {
		notes.push("上次未正常关闭，原因未确定。");
	}

	return {
		kind: "z-pet-diagnostic-report",
		schemaVersion: 2,
		generatedAt: input.generatedAt,
		// Host-owned identity: unknown values stay null, never fabricated.
		app: {
			version: input.runtimeContext?.appVersion ?? null,
			buildType: input.runtimeContext?.buildType ?? null,
			platform: input.runtimeContext?.platform ?? null,
			arch: input.runtimeContext?.arch ?? null,
			runId: input.runtimeContext?.runId ?? null,
			pid: input.runtimeContext?.pid ?? null,
			processRole: input.runtimeContext?.processRole ?? null,
			surface: input.surface,
		},
		runtime: {
			startupStage: input.runtimeSummary?.startupStage ?? null,
			previousRun: input.runtimeSummary?.previousRun ?? null,
		},
		storage: {
			renderer: {
				available: true,
				storageMode:
					input.rendererStorageAvailable === null
						? "unknown"
						: input.rendererStorageAvailable
							? "memory+localstorage"
							: "memory",
			},
			nativeSink: input.sinkHealth,
			diagnosticsDatabase: input.retentionStatus,
		},
		coverage,
		summary: {
			rendererEventCount: input.rendererEvents.length,
			nativeEventCount: input.nativeEvents.length,
			nativeStatus: input.nativeListFailed ? "unavailable" : "ok",
			aiChatTraceEventCount: input.chatTraceEvents.length,
			recentAiFailureCount: input.aiFailureDiagnostics.length,
			diagnosticsDatabaseStatus:
				input.retentionStatus === null
					? "unknown"
					: input.retentionStatus.status ?? "ok",
		},
		events: {
			renderer: [...input.rendererEvents],
			native: [...input.nativeEvents],
		},
		ai: {
			chatTrace: {
				status: input.chatTraceStatus ?? "ok",
				eventCount: input.chatTraceEvents.length,
				events: [...input.chatTraceEvents],
			},
			recentFailures: [...input.aiFailureDiagnostics],
			connectionDiagnostics: input.aiConnectionDiagnostic,
			savedConfigurationDiagnostics: input.savedConfigurationDiagnostics,
		},
		diagnosticsDatabase: input.retentionStatus,
		notes,
	};
}

function trimOldest<T>(items: T[], keepCount: number): { kept: T[]; dropped: number } {
	if (items.length <= keepCount) {
		return { kept: items, dropped: 0 };
	}

	return {
		kept: items.slice(items.length - keepCount),
		dropped: items.length - keepCount,
	};
}

/**
 * Serialize with the 2 MiB hard cap: overflow trims by explicit priority
 * (oldest native events → oldest renderer events → chat trace → failure
 * summaries), recording each omission group. JSON is never cut mid-byte; the
 * final fallback keeps app, coverage, summary and notes only.
 */
export function serializeDiagnosticReport(
	snapshot: DiagnosticReportSnapshot,
): string {
	const working: DiagnosticReportSnapshot = structuredClone(snapshot);
	const omissions = working.coverage.omissions;

	const attempts: Array<{
		group: string;
		reason: string;
		trim: () => number;
	}> = [
		{
			group: "events.native",
			reason: "report-size-budget",
			trim: () => {
				const result = trimOldest(working.events.native, Math.max(0, Math.floor(working.events.native.length / 2)));
				working.events.native = result.kept;
				return result.dropped;
			},
		},
		{
			group: "events.renderer",
			reason: "report-size-budget",
			trim: () => {
				const result = trimOldest(working.events.renderer, Math.max(0, Math.floor(working.events.renderer.length / 2)));
				working.events.renderer = result.kept;
				return result.dropped;
			},
		},
		{
			group: "ai.chatTrace",
			reason: "report-size-budget",
			trim: () => {
				const result = trimOldest(working.ai.chatTrace.events, Math.max(0, Math.floor(working.ai.chatTrace.events.length / 2)));
				working.ai.chatTrace.events = result.kept;
				working.ai.chatTrace.eventCount = result.kept.length;
				return result.dropped;
			},
		},
		{
			group: "ai.recentFailures",
			reason: "report-size-budget",
			trim: () => {
				const result = trimOldest(working.ai.recentFailures, 10);
				working.ai.recentFailures = result.kept;
				return result.dropped;
			},
		},
	];

	for (const attempt of attempts) {
		if (byteLength(JSON.stringify(working, null, 2)) <= DIAGNOSTIC_REPORT_MAX_BYTES) {
			break;
		}
		const dropped = attempt.trim();
		if (dropped > 0) {
			omissions.push({
				group: attempt.group,
				droppedCount: dropped,
				reason: attempt.reason,
			});
		}
	}

	let serialized = JSON.stringify(working, null, 2);
	if (byteLength(serialized) <= DIAGNOSTIC_REPORT_MAX_BYTES) {
		return serialized;
	}

	// Final fallback: compact minimal report keeps identity, coverage and
	// failure summaries; bulk evidence is replaced by omission markers.
	const minimal: DiagnosticReportSnapshot = {
		...working,
		events: { renderer: [], native: [] },
		ai: {
			...working.ai,
			chatTrace: { status: "ok", eventCount: 0, events: [] },
		},
	};
	if (minimal.events.renderer.length === 0 && minimal.events.native.length === 0) {
		const priorRenderer = snapshot.events.renderer.length;
		const priorNative = snapshot.events.native.length;
		if (priorRenderer > 0) {
			minimal.coverage.omissions.push({
				group: "events.renderer",
				droppedCount: priorRenderer,
				reason: "report-size-budget-exhausted",
			});
		}
		if (priorNative > 0) {
			minimal.coverage.omissions.push({
				group: "events.native",
				droppedCount: priorNative,
				reason: "report-size-budget-exhausted",
			});
		}
	}
	serialized = JSON.stringify(minimal);
	if (byteLength(serialized) <= DIAGNOSTIC_REPORT_MAX_BYTES) {
		return serialized;
	}

	// Absolutely last resort: identity shell only, no bulk sections.
	return JSON.stringify({
		kind: working.kind,
		schemaVersion: working.schemaVersion,
		generatedAt: working.generatedAt,
		app: working.app,
		coverage: {
			...working.coverage,
			omissions: [
				...working.coverage.omissions,
				{ group: "all-events", droppedCount: -1, reason: "report-size-budget-exhausted" },
			],
		},
		summary: working.summary,
		notes: working.notes,
	});
}
