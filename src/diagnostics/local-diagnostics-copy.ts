import {
	clearNativeLocalDiagnosticsDetailed,
	createLocalDiagnosticCopy,
	defaultLocalDiagnosticStore,
	type DiagnosticsRetentionStatus,
	type LocalDiagnosticEvent,
	type LocalDiagnosticSurface,
	type LocalDiagnosticStore,
	type NativeDiagnosticsClearReport,
} from "./local-diagnostics";
import {
	defaultAiChatTraceStore,
	type AiChatTraceEvent,
	type AiChatTraceStore,
} from "../chat/pet-chat-observability";
import {
	redactAiConnectionBaseURL,
	type AiConnectionDiagnostic,
} from "../ai/ai-connection-diagnostic";
import type { AiFailureDiagnosticSummary } from "../chat/conversation-store";

export interface ConsoleLocalDiagnosticSummary {
	copyText: string;
	eventCount: number;
	nativeStatus: "unknown";
	databaseStatus: "unknown";
}

export interface ConsoleSavedAiConfigurationDiagnosticItem {
	id: string;
	serviceName: string;
	providerId: string;
	modelId: string;
	apiFormat: string | null;
	endpointKind: string | null;
	baseURL: string | null;
	credentialStatus: "configured" | "missing" | "unknown";
	status: "configured";
}

export interface ConsoleSavedAiConfigurationDiagnostics {
	status: "ok" | "unavailable";
	items: ConsoleSavedAiConfigurationDiagnosticItem[];
	notes?: string[];
}

export interface ConsoleDiagnosticReportCopyOptions {
	chatTraceStore?: AiChatTraceStore;
	localDiagnosticCopy?: () => Promise<string>;
	generatedAt?: string;
	aiFailureDiagnostics?: readonly AiFailureDiagnosticSummary[] | null;
	aiConnectionDiagnostic?: AiConnectionDiagnostic | null;
	savedConfigurationDiagnostics?: ConsoleSavedAiConfigurationDiagnostics;
}

interface ParsedBaseLocalDiagnostic {
	kind?: string;
	generatedAt?: string;
	surface?: LocalDiagnosticSurface;
	renderer?: {
		eventCount?: number;
		events?: LocalDiagnosticEvent[];
	};
	native?: {
		status?: "ok" | "unavailable";
		eventCount?: number;
		events?: LocalDiagnosticEvent[];
	};
	diagnosticsDatabase?: DiagnosticsRetentionStatus | { status: "unavailable" };
	notes?: string[];
}

const SECRET_KEY_PATTERN =
	/(api[-_ ]?key|authorization|token|secret|credential|password)/i;
const SENSITIVE_VALUE_PATTERN =
	/(Bearer\s+[A-Za-z0-9._~+/-]+=*|sk-[A-Za-z0-9_-]{8,})/i;
const LOCAL_PATH_PATTERN = /(?:\/Users\/|\/home\/|[A-Za-z]:\\)[^\s]+/;
const LOW_SENSITIVITY_STATUS_KEYS = new Set([
	"credentialSource",
	"credentialStatus",
]);

function sanitizeDiagnosticJsonValue(key: string, value: unknown): unknown {
	if (
		value === null ||
		typeof value === "number" ||
		typeof value === "boolean"
	) {
		return value;
	}

	if (typeof value === "string") {
		if (
			(SECRET_KEY_PATTERN.test(key) &&
				!LOW_SENSITIVITY_STATUS_KEYS.has(key)) ||
			SENSITIVE_VALUE_PATTERN.test(value) ||
			LOCAL_PATH_PATTERN.test(value)
		) {
			return "[redacted]";
		}

		return value.length > 180 ? `${value.slice(0, 177)}...` : value;
	}

	if (Array.isArray(value)) {
		return value.map((item) => sanitizeDiagnosticJsonValue(key, item));
	}

	if (typeof value === "object" && value !== null) {
		return Object.fromEntries(
			Object.entries(value).map(([entryKey, entryValue]) => [
				entryKey,
				sanitizeDiagnosticJsonValue(entryKey, entryValue),
			]),
		);
	}

	return null;
}

function parseBaseLocalDiagnostic(
	baseDiagnosticText: string,
	surface: LocalDiagnosticSurface,
): ParsedBaseLocalDiagnostic {
	try {
		const parsed = JSON.parse(baseDiagnosticText);
		if (typeof parsed === "object" && parsed !== null) {
			return parsed as ParsedBaseLocalDiagnostic;
		}
	} catch {
		// Fall through to the unavailable-shaped report below.
	}

	return {
		kind: "z-pet-local-diagnostic",
		surface,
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
		notes: ["本机诊断基础报告无法解析。"],
	};
}

function normalizeDiagnosticEvents(
	events: LocalDiagnosticEvent[] | undefined,
): LocalDiagnosticEvent[] {
	return Array.isArray(events) ? events.slice(-100) : [];
}

function normalizeChatTraceEvents(
	events: AiChatTraceEvent[],
): AiChatTraceEvent[] {
	return events.slice(-50);
}

function normalizeAiFailureDiagnostics(
	diagnostics: readonly AiFailureDiagnosticSummary[] | null | undefined,
): unknown[] {
	return [...(diagnostics ?? [])].slice(-50).map((diagnostic) =>
		sanitizeDiagnosticJsonValue("aiFailure", {
			errorCode: diagnostic.errorCode,
			providerId: diagnostic.providerId ?? null,
			modelId: diagnostic.modelId ?? null,
			apiFormat: diagnostic.apiFormat ?? null,
			endpointKind: diagnostic.endpointKind ?? null,
			baseURLOrigin: diagnostic.baseURLOrigin ?? null,
			credentialSource: diagnostic.credentialSource ?? null,
			statusCode: diagnostic.statusCode ?? null,
			failureStage: diagnostic.failureStage ?? null,
			count: diagnostic.count,
			latestCreatedAt: diagnostic.latestCreatedAt,
		}),
	);
}

function normalizeAiConnectionDiagnostic(
	diagnostic: AiConnectionDiagnostic | null | undefined,
): unknown {
	if (!diagnostic) {
		return null;
	}

	return sanitizeDiagnosticJsonValue("connectionDiagnostics", {
		status: diagnostic.ok ? "ok" : "failed",
		providerId: diagnostic.providerId,
		modelId: diagnostic.modelId,
		baseURL: redactAiConnectionBaseURL(diagnostic.baseURL) ?? null,
		apiFormat: diagnostic.apiFormat,
		endpointKind: diagnostic.endpointKind,
		credentialSource: diagnostic.credentialSource,
		statusCode: diagnostic.statusCode ?? null,
		errorKind: diagnostic.errorKind ?? null,
	});
}

function normalizeSavedConfigurationDiagnostics(
	diagnostics: ConsoleSavedAiConfigurationDiagnostics | undefined,
): ConsoleSavedAiConfigurationDiagnostics {
	if (!diagnostics) {
		return {
			status: "ok",
			items: [],
		};
	}

	return {
		...diagnostics,
		items: diagnostics.items.map((item) =>
			sanitizeDiagnosticJsonValue("savedConfiguration", item),
		) as ConsoleSavedAiConfigurationDiagnosticItem[],
	};
}

function collectNotes({
	baseNotes,
	rendererEvents,
	nativeStatus,
	nativeEvents,
	diagnosticsDatabase,
	chatTraceEvents,
	recentFailures,
}: {
	baseNotes: readonly string[];
	rendererEvents: readonly LocalDiagnosticEvent[];
	nativeStatus: "ok" | "unavailable";
	nativeEvents: readonly LocalDiagnosticEvent[];
	diagnosticsDatabase: DiagnosticsRetentionStatus | { status: "unavailable" };
	chatTraceEvents: readonly AiChatTraceEvent[];
	recentFailures: readonly unknown[];
}): string[] {
	const notes = [...baseNotes];

	if (rendererEvents.length === 0 && nativeEvents.length === 0) {
		notes.push("当前没有读到最近本机诊断事件。");
	}
	if (nativeStatus === "unavailable") {
		notes.push("native diagnostics unavailable；导出仅包含 renderer 侧可用信息。");
	}
	if (diagnosticsDatabase.status === "unavailable") {
		notes.push("diagnostics SQLite unavailable；native 可能正在使用进程内 fallback。");
	}
	if (chatTraceEvents.length === 0) {
		notes.push("当前没有读到最近 AI chat trace。");
	}
	if (recentFailures.length === 0) {
		notes.push("当前没有读到最近 AI 聊天失败摘要。");
	}

	return [...new Set(notes)];
}

export async function createConsoleDiagnosticReportCopy(
	surface: LocalDiagnosticSurface = "console",
	{
		chatTraceStore = defaultAiChatTraceStore,
		localDiagnosticCopy = () => createLocalDiagnosticCopy({ surface }),
		generatedAt = new Date().toISOString(),
		aiFailureDiagnostics = [],
		aiConnectionDiagnostic = null,
		savedConfigurationDiagnostics,
	}: ConsoleDiagnosticReportCopyOptions = {},
): Promise<string> {
	const baseDiagnostic = parseBaseLocalDiagnostic(
		await localDiagnosticCopy(),
		surface,
	);
	const rendererEvents = normalizeDiagnosticEvents(baseDiagnostic.renderer?.events);
	const nativeEvents = normalizeDiagnosticEvents(baseDiagnostic.native?.events);
	const nativeStatus = baseDiagnostic.native?.status ?? "unavailable";
	const diagnosticsDatabase =
		baseDiagnostic.diagnosticsDatabase ?? { status: "unavailable" as const };
	const chatTraceEvents = normalizeChatTraceEvents(chatTraceStore.listRecent(50));
	const recentFailures = normalizeAiFailureDiagnostics(aiFailureDiagnostics);
	const connectionDiagnostics =
		normalizeAiConnectionDiagnostic(aiConnectionDiagnostic);
	const savedAiConfigurationDiagnostics =
		normalizeSavedConfigurationDiagnostics(savedConfigurationDiagnostics);
	const notes = collectNotes({
		baseNotes: baseDiagnostic.notes ?? [],
		rendererEvents,
		nativeStatus,
		nativeEvents,
		diagnosticsDatabase,
		chatTraceEvents,
		recentFailures,
	});

	return JSON.stringify(
		{
			kind: "z-pet-diagnostic-report",
			schemaVersion: 1,
			generatedAt,
			surface,
			summary: {
				rendererEventCount: rendererEvents.length,
				nativeEventCount: nativeEvents.length,
				nativeStatus,
				aiChatTraceEventCount: chatTraceEvents.length,
				recentAiFailureCount: recentFailures.length,
				diagnosticsDatabaseStatus: diagnosticsDatabase.status,
			},
			app: {
				view: surface,
			},
			diagnosticsDatabase,
			events: {
				renderer: rendererEvents,
				native: nativeEvents,
			},
			ai: {
				chatTrace: {
					status: "ok",
					eventCount: chatTraceEvents.length,
					events: chatTraceEvents,
				},
				recentFailures,
				connectionDiagnostics,
				savedConfigurationDiagnostics: savedAiConfigurationDiagnostics,
			},
			notes,
		},
		null,
		2,
	);
}

export async function createConsoleLocalDiagnosticCopy(
	surface: LocalDiagnosticSurface = "console",
	options: ConsoleDiagnosticReportCopyOptions = {},
): Promise<string> {
	return createConsoleDiagnosticReportCopy(surface, options);
}

/** Per-sink clear summary (ZP-2026-0162 §5.3): a fulfilled call is never
 *  interpreted as "everything cleared" — each sink reports its own outcome. */
export interface ConsoleDiagnosticsClearSummary {
	overall: "complete" | "partial" | "failed";
	rendererMemory: "cleared" | "failed";
	/** null storage session → not-applicable (memory-only). */
	rendererStorage: "cleared" | "failed" | "not-applicable";
	aiTrace: "cleared" | "failed";
	nativeSqlite: NativeDiagnosticsClearReport["sqlite"];
	nativeFallbackBuffer: NativeDiagnosticsClearReport["fallbackBuffer"];
	maintenanceWarning: string | null;
	notes: string[];
}

export async function clearConsoleLocalDiagnostics({
	localDiagnosticStore = defaultLocalDiagnosticStore,
	chatTraceStore = defaultAiChatTraceStore,
	clearNativeDetailed = clearNativeLocalDiagnosticsDetailed,
}: {
	localDiagnosticStore?: LocalDiagnosticStore;
	chatTraceStore?: AiChatTraceStore;
	clearNativeDetailed?: () => Promise<NativeDiagnosticsClearReport>;
} = {}): Promise<ConsoleDiagnosticsClearSummary> {
	const rendererClear = localDiagnosticStore.clear();
	chatTraceStore.clear();

	const rendererMemory: "cleared" | "failed" = rendererClear.memoryCleared
		? "cleared"
		: "failed";
	const rendererStorage: ConsoleDiagnosticsClearSummary["rendererStorage"] =
		rendererClear.storageCleared === null
			? "not-applicable"
			: rendererClear.storageCleared
				? "cleared"
				: "failed";

	const native = await clearNativeDetailed();
	const notes: string[] = [];

	if (rendererStorage === "failed") {
		notes.push("localStorage 清理失败：跨重启保留的 renderer 记录可能仍在。");
	}
	if (native.sqlite === "failed") {
		notes.push("诊断 SQLite 清理失败：部分记录可能仍保留。");
	}
	if (native.sqlite === "unavailable") {
		notes.push("native 诊断存储不可用：无法确认本地事件库已清空。");
	}
	if (native.maintenanceWarning) {
		notes.push(`维护操作告警：${native.maintenanceWarning}`);
	}

	const allCleared =
		rendererMemory === "cleared" &&
		(rendererStorage === "cleared" || rendererStorage === "not-applicable") &&
		(native.sqlite === "cleared" || native.sqlite === "not-applicable") &&
		(native.fallbackBuffer === "cleared" ||
			native.fallbackBuffer === "not-applicable") &&
		// A pending maintenance warning (e.g. failed VACUUM) keeps the
		// overall status partial: deletion succeeded, maintenance did not.
		!native.maintenanceWarning;
	const anyFailed =
		rendererMemory === "failed" ||
		rendererStorage === "failed" ||
		native.sqlite === "failed" ||
		native.fallbackBuffer === "failed";
	const overall: ConsoleDiagnosticsClearSummary["overall"] = allCleared
		? "complete"
		: anyFailed
			? "failed"
			: "partial";

	return {
		overall,
		rendererMemory,
		rendererStorage,
		aiTrace: "cleared",
		nativeSqlite: native.sqlite,
		nativeFallbackBuffer: native.fallbackBuffer,
		maintenanceWarning: native.maintenanceWarning ?? null,
		notes,
	};
}

export function createConsoleLocalDiagnosticSummary({
	traceStore = defaultLocalDiagnosticStore,
}: {
	traceStore?: LocalDiagnosticStore;
} = {}): ConsoleLocalDiagnosticSummary {
	const eventCount = traceStore.listRecent(50).length;

	return {
		copyText: "",
		eventCount,
		nativeStatus: "unknown",
		databaseStatus: "unknown",
	};
}
