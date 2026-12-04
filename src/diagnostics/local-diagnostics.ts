import { invoke as tauriInvoke } from "@tauri-apps/api/core";

export type LocalDiagnosticSeverity = "info" | "warn" | "error";
export type LocalDiagnosticSource = "renderer" | "tauri" | "unknown";
export type LocalDiagnosticSurface =
	| "main"
	| "console"
	| "chat"
	| "gallery-preview"
	| "lab"
	| "playground"
	| "quick-input"
	| "unknown";

/**
 * Schema v2 operation outcome. Kept open-ended as a string at the type level
 * for forward compatibility; producers should stick to the documented set.
 */
export type LocalDiagnosticResult =
	| "started"
	| "succeeded"
	| "failed"
	| "cancelled"
	| "degraded";

export type LocalDiagnosticPayloadValue = string | number | boolean | null;
export type LocalDiagnosticPayload = Record<
	string,
	LocalDiagnosticPayloadValue
>;

export interface LocalDiagnosticEvent {
	id: string;
	createdAt: string;
	source: LocalDiagnosticSource;
	surface: LocalDiagnosticSurface;
	category: string;
	severity: LocalDiagnosticSeverity;
	message: string;
	reason?: string;
	stack?: string;
	payload?: LocalDiagnosticPayload;
	// Schema v2 fields. Optional so v1 events stay valid; readers must treat
	// missing context as unknown instead of fabricating current values.
	schemaVersion?: number;
	scope?: string;
	eventCode?: string;
	operation?: string;
	result?: string;
	durationMs?: number;
	errorKind?: string;
	causeCode?: string;
	runId?: string;
	requestId?: string;
}

export interface DiagnosticsRetentionStatus {
	status: "ok";
	eventCount: number;
	maxTotalEvents: number;
	maxProblemEvents: number;
	maxInfoEvents: number;
	writePruneInterval: number;
	writeCountSincePrune: number;
	lastPrunedAt?: string | null;
	lastVacuumedAt?: string | null;
	retentionPolicyVersion?: string | null;
}

/**
 * Host-owned runtime context. The renderer only reads a snapshot through the
 * guarded `diagnostics_get_runtime_context` command; it never fabricates
 * these values, and native re-verifies them when accepting renderer events.
 */
export interface NativeRuntimeContext {
	runId: string;
	appVersion: string;
	buildType: string;
	platform: string;
	arch: string;
	pid: number;
	startedAt: string;
	processRole: string;
}

export type AppendLocalDiagnosticEventInput = Omit<
	LocalDiagnosticEvent,
	"id" | "createdAt"
> &
	Partial<Pick<LocalDiagnosticEvent, "id" | "createdAt">>;

export interface LocalDiagnosticStore {
	append(input: AppendLocalDiagnosticEventInput): LocalDiagnosticEvent;
	listRecent(limit?: number): LocalDiagnosticEvent[];
	/** Per-sink clear result: in-memory and persisted copies are reported
	 *  separately so a failed localStorage remove can never be described as
	 *  "cross-restart records cleared". */
	clear(): LocalDiagnosticClearResult;
}

export interface LocalDiagnosticClearResult {
	memoryCleared: boolean;
	/** true = persisted copy removed; false = remove failed; null = no
	 *  persistent storage in this session. */
	storageCleared: boolean | null;
}

type LocalDiagnosticStorage = Pick<
	Storage,
	"getItem" | "setItem" | "removeItem"
>;
export type NativeDiagnosticInvoke = <T>(
	command: string,
	args?: Record<string, unknown>,
) => Promise<T>;

export interface CreateLocalDiagnosticStoreOptions {
	capacity?: number;
	createId?: () => string;
	now?: () => Date;
	storage?: LocalDiagnosticStorage | null;
	storageKey?: string;
}

export interface InstallRendererDiagnosticsOptions {
	surface: LocalDiagnosticSurface;
	store?: LocalDiagnosticStore;
	appendNative?: (event: LocalDiagnosticEvent) => Promise<void>;
	windowObject?: Pick<Window, "addEventListener" | "removeEventListener">;
}

export interface CreateLocalDiagnosticCopyOptions {
	surface: LocalDiagnosticSurface;
	store?: LocalDiagnosticStore;
	invoke?: NativeDiagnosticInvoke;
	generatedAt?: string;
}

const DEFAULT_DIAGNOSTIC_CAPACITY = 200;
const DEFAULT_DIAGNOSTIC_STORAGE_KEY = "z-pet:local-diagnostic-events";
const REPEATED_RENDERER_ERROR_INTERVAL_MS = 5_000;
const MAX_TRACKED_RENDERER_ERROR_SIGNATURES = 100;
const SECRET_KEY_PATTERN =
	/(api[-_ ]?key|authorization|token|secret|credential|password)/i;
const SENSITIVE_VALUE_PATTERN =
	/(Bearer\s+[A-Za-z0-9._~+/-]+=*|sk-[A-Za-z0-9_-]{8,})/i;
// Windows drive letter must not be preceded by another letter, so "https://"
// never matches while "C:/Users" does.
const LOCAL_PATH_PATTERN =
	/(?<![A-Za-z])(?:\\\\[^\\\s]+\\[^\\\s]*|\/Users\/|\/home\/|[A-Za-z]:[\\/])[^\s]*/;
const URL_USERINFO_PATTERN = /:\/\/[^\s/?]*@[^\s/?]+/;
// key:value / key=value with a secret-like key at a boundary: covers header
// style ("api_key: v"), URL query ("?api_key=v"), and delimited forms.
const SECRET_ASSIGNMENT_PATTERN =
	/(?:^|[\s?&;,])(?:api[-_ ]?key|authorization|token|secret|credential|password|passcode)\s*[:=]\s*[^\s,;&]+/i;
const DATA_URL_PATTERN = /data:[a-z0-9.+/-]+;base64,[a-z0-9+/=]+/i;

function matchesSensitiveTextPattern(value: string): boolean {
	return (
		SENSITIVE_VALUE_PATTERN.test(value) ||
		LOCAL_PATH_PATTERN.test(value) ||
		URL_USERINFO_PATTERN.test(value) ||
		SECRET_ASSIGNMENT_PATTERN.test(value) ||
		DATA_URL_PATTERN.test(value)
	);
}

function createDefaultDiagnosticId(): string {
	const random = globalThis.crypto?.randomUUID?.();

	if (random) {
		return random;
	}

	return `diagnostic-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeCapacity(value: number | undefined): number {
	if (!Number.isFinite(value) || value === undefined) {
		return DEFAULT_DIAGNOSTIC_CAPACITY;
	}

	return Math.max(1, Math.floor(value));
}

function resolveBrowserDiagnosticStorage(): LocalDiagnosticStorage | null {
	try {
		return globalThis.localStorage ?? null;
	} catch {
		return null;
	}
}

function truncateUtf16(value: string, maxLength: number): string {
	if (value.length <= maxLength) {
		return value;
	}

	let end = maxLength;
	if (end > 0) {
		const previous = value.charCodeAt(end - 1);
		if (previous >= 0xd800 && previous <= 0xdbff) {
			end -= 1;
		}
	}

	return value.slice(0, end);
}

function sanitizeText(value: string, maxLength = 200): string {
	if (matchesSensitiveTextPattern(value)) {
		return "redacted";
	}

	return value.length > maxLength
		? `${truncateUtf16(value, maxLength - 3)}...`
		: value;
}

function sanitizePayloadValue(
	key: string,
	value: LocalDiagnosticPayloadValue,
): LocalDiagnosticPayloadValue {
	if (
		value === null ||
		typeof value === "number" ||
		typeof value === "boolean"
	) {
		return value;
	}

	if (
		SECRET_KEY_PATTERN.test(key) ||
		matchesSensitiveTextPattern(value)
	) {
		return "[redacted]";
	}

	return sanitizeText(value, 160);
}

function sanitizeStack(stack: string | undefined): string | undefined {
	if (!stack) {
		return undefined;
	}

	return stack
		.split("\n")
		.slice(0, 8)
		.map((line) => sanitizeText(line.trim(), 180))
		.join("\n");
}

const SCOPE_TEXT_MAX_LENGTH = 80;
const CODE_TEXT_MAX_LENGTH = 80;
const RESULT_TEXT_MAX_LENGTH = 32;
const RUN_ID_TEXT_MAX_LENGTH = 120;
const DURATION_MS_MAX = 2 ** 31 - 1;

function sanitizeOptionalText(
	value: string | undefined,
	maxLength: number,
): string | undefined {
	if (value === undefined) {
		return undefined;
	}

	return sanitizeText(value, maxLength);
}

function sanitizeDurationMs(value: number | undefined): number | undefined {
	if (value === undefined || !Number.isFinite(value) || value < 0) {
		return undefined;
	}

	return Math.min(value, DURATION_MS_MAX);
}

function sanitizePayload(
	payload: LocalDiagnosticPayload | undefined,
): LocalDiagnosticPayload | undefined {
	if (!payload) {
		return undefined;
	}

	return Object.fromEntries(
		Object.entries(payload).map(([key, value]) => [
			key,
			sanitizePayloadValue(key, value),
		]),
	);
}

function sanitizeEvent(event: LocalDiagnosticEvent): LocalDiagnosticEvent {
	return {
		...event,
		category: sanitizeText(event.category, 80),
		message: sanitizeText(event.message, 200),
		reason: event.reason ? sanitizeText(event.reason, 200) : undefined,
		stack: sanitizeStack(event.stack),
		payload: sanitizePayload(event.payload),
		scope: sanitizeOptionalText(event.scope, SCOPE_TEXT_MAX_LENGTH),
		eventCode: sanitizeOptionalText(event.eventCode, CODE_TEXT_MAX_LENGTH),
		operation: sanitizeOptionalText(event.operation, CODE_TEXT_MAX_LENGTH),
		result: sanitizeOptionalText(event.result, RESULT_TEXT_MAX_LENGTH),
		errorKind: sanitizeOptionalText(event.errorKind, RESULT_TEXT_MAX_LENGTH),
		causeCode: sanitizeOptionalText(event.causeCode, CODE_TEXT_MAX_LENGTH),
		runId: sanitizeOptionalText(event.runId, RUN_ID_TEXT_MAX_LENGTH),
		requestId: sanitizeOptionalText(event.requestId, RUN_ID_TEXT_MAX_LENGTH),
		durationMs: sanitizeDurationMs(event.durationMs),
	};
}

function isLocalDiagnosticEvent(value: unknown): value is LocalDiagnosticEvent {
	const candidate = value as Partial<LocalDiagnosticEvent>;

	return (
		typeof candidate === "object" &&
		candidate !== null &&
		typeof candidate.id === "string" &&
		typeof candidate.createdAt === "string" &&
		typeof candidate.source === "string" &&
		typeof candidate.surface === "string" &&
		typeof candidate.category === "string" &&
		typeof candidate.severity === "string" &&
		typeof candidate.message === "string"
	);
}

function readPersistedDiagnosticEvents(
	storage: LocalDiagnosticStorage | null,
	storageKey: string,
): LocalDiagnosticEvent[] {
	if (!storage) {
		return [];
	}

	try {
		const raw = storage.getItem(storageKey);
		const parsed = raw ? JSON.parse(raw) : [];

		return Array.isArray(parsed) ? parsed.filter(isLocalDiagnosticEvent) : [];
	} catch {
		return [];
	}
}

function writePersistedDiagnosticEvents(
	storage: LocalDiagnosticStorage | null,
	storageKey: string,
	events: readonly LocalDiagnosticEvent[],
): void {
	if (!storage) {
		return;
	}

	try {
		storage.setItem(storageKey, JSON.stringify(events));
	} catch {
		// Local diagnostics must never interrupt product flows.
	}
}

interface UnknownErrorSummary {
	/**
	 * Empty when the payload carried no usable message; callers fall back to
	 * their own context (event.message, fixed placeholder) instead of
	 * fabricating a fake message here that would mask it.
	 */
	message: string;
	stack?: string;
	reason?: string;
	/** Type placeholder for non-Error rejection payloads; never serialized bodies. */
	kind?: string;
}

function stringifyUnknownError(error: unknown): UnknownErrorSummary {
	if (error instanceof Error) {
		return {
			message: error.message || error.name || "Error",
			stack: error.stack,
			reason: error.name,
		};
	}

	if (typeof error === "string") {
		return { message: error };
	}

	if (error === null || error === undefined) {
		return { message: "", kind: String(error) };
	}

	return { message: "", kind: typeof error };
}

function mergeDiagnosticEvents(
	left: readonly LocalDiagnosticEvent[],
	right: readonly LocalDiagnosticEvent[],
): LocalDiagnosticEvent[] {
	const mergedById = new Map<string, LocalDiagnosticEvent>();

	[...left, ...right].forEach((event) => {
		mergedById.set(event.id, event);
	});

	return [...mergedById.values()].sort((leftEvent, rightEvent) =>
		leftEvent.createdAt.localeCompare(rightEvent.createdAt),
	);
}

export function createLocalDiagnosticStore(
	options: CreateLocalDiagnosticStoreOptions = {},
): LocalDiagnosticStore {
	const capacity = normalizeCapacity(options.capacity);
	const createId = options.createId ?? createDefaultDiagnosticId;
	const now = options.now ?? (() => new Date());
	const storage = options.storage ?? null;
	const storageKey = options.storageKey ?? DEFAULT_DIAGNOSTIC_STORAGE_KEY;
	const events: LocalDiagnosticEvent[] = readPersistedDiagnosticEvents(
		storage,
		storageKey,
	).slice(-capacity);

	function readMergedEvents(): LocalDiagnosticEvent[] {
		return mergeDiagnosticEvents(
			readPersistedDiagnosticEvents(storage, storageKey),
			events,
		).slice(-capacity);
	}

	return {
		append(input) {
			const event = sanitizeEvent({
				...input,
				id: input.id ?? createId(),
				createdAt: input.createdAt ?? now().toISOString(),
			});
			const latestEvents = [...readMergedEvents(), event].slice(-capacity);

			events.splice(0, events.length, ...latestEvents);
			writePersistedDiagnosticEvents(storage, storageKey, events);

			return event;
		},
		listRecent(limit) {
			const latestEvents = readMergedEvents();
			events.splice(0, events.length, ...latestEvents);

			if (limit === undefined) {
				return [...latestEvents];
			}

			const normalizedLimit = Math.max(0, Math.floor(limit));
			return latestEvents.slice(
				Math.max(0, latestEvents.length - normalizedLimit),
			);
		},
		clear() {
			events.splice(0, events.length);
			let storageCleared: boolean | null = null;
			if (storage) {
				try {
					storage.removeItem(storageKey);
					storageCleared = true;
				} catch {
					storageCleared = false;
				}
			}

			return { memoryCleared: true, storageCleared };
		},
	};
}

export const defaultLocalDiagnosticStore = createLocalDiagnosticStore({
	storage: resolveBrowserDiagnosticStorage(),
});

export async function appendLocalDiagnosticEventToNative(
	event: LocalDiagnosticEvent,
	invoke: NativeDiagnosticInvoke = tauriInvoke,
): Promise<void> {
	await invoke("diagnostics_append_event", { input: sanitizeEvent(event) });
}

let nativeRuntimeContextCache: NativeRuntimeContext | null = null;

function isNativeRuntimeContext(value: unknown): value is NativeRuntimeContext {
	const candidate = value as Partial<NativeRuntimeContext>;

	return (
		typeof candidate === "object" &&
		candidate !== null &&
		typeof candidate.runId === "string" &&
		candidate.runId.length > 0 &&
		typeof candidate.appVersion === "string" &&
		typeof candidate.buildType === "string" &&
		typeof candidate.platform === "string" &&
		typeof candidate.arch === "string" &&
		typeof candidate.pid === "number" &&
		typeof candidate.startedAt === "string" &&
		typeof candidate.processRole === "string"
	);
}

export function setCachedNativeRuntimeContext(
	context: NativeRuntimeContext | null,
): void {
	nativeRuntimeContextCache = context;
}

export function cachedNativeRuntimeContext(): NativeRuntimeContext | null {
	return nativeRuntimeContextCache;
}

/**
 * Fetch the host runtime context once it is available. Events recorded
 * before this resolves legitimately miss the run id; browser-only sessions
 * keep missing it instead of inventing one.
 */
export async function warmNativeRuntimeContext(
	invoke: NativeDiagnosticInvoke = tauriInvoke,
): Promise<NativeRuntimeContext | null> {
	try {
		const context = await invoke<unknown>(
			"diagnostics_get_runtime_context",
		);

		if (isNativeRuntimeContext(context)) {
			nativeRuntimeContextCache = context;
		}
	} catch {
		// Native unavailable (browser-only): keep host context missing.
	}

	return nativeRuntimeContextCache;
}

/**
 * Stamp the verified host run id onto renderer events once the context
 * snapshot is cached. Native re-verifies and overwrites on accept; the
 * renderer-side copy exists so local buffers correlate with native rows.
 */
export function withHostRuntimeContext<T extends AppendLocalDiagnosticEventInput>(
	input: T,
): T & Partial<Pick<LocalDiagnosticEvent, "runId" | "schemaVersion">> {
	if (nativeRuntimeContextCache && input.runId === undefined) {
		return {
			...input,
			runId: nativeRuntimeContextCache.runId,
			schemaVersion: 2,
		};
	}

	return input;
}

/** Coverage of a merged native list read (ZP-2026-0162 §5.2). */
export interface DiagnosticsListCoverage {
	requestedLimit: number;
	returnedCount: number;
	availableCount: number;
	sqliteAvailable: boolean;
	fallbackBuffered: number;
	truncated: boolean;
}

export interface NativeDiagnosticsListOutcome {
	events: LocalDiagnosticEvent[];
	coverage: DiagnosticsListCoverage;
}

/** Per-sink clear result; a fulfilled invoke is no longer "all cleared". */
export interface NativeDiagnosticsClearReport {
	overall: "complete" | "partial" | "failed" | "unavailable" | string;
	sqlite: "cleared" | "failed" | "unavailable" | "not-applicable" | string;
	fallbackBuffer: "cleared" | "failed" | "unavailable" | "not-applicable" | string;
	maintenanceWarning?: string | null;
}

/** Low-sensitivity sink health snapshot (machine codes only). */
export interface DiagnosticsSinkHealth {
	state: "healthy" | "degraded" | "unavailable" | string;
	storageMode: string;
	lastWriteFailureAt?: string | null;
	lastRecoveryAt?: string | null;
	bufferedCount: number;
	droppedCount: number;
	firstDroppedAt?: string | null;
	lastDroppedAt?: string | null;
	replayPendingCount: number;
	maintenanceState?: string | null;
	generation: number;
	counterScope: string;
}

function isDiagnosticsListOutcome(
	value: unknown,
): value is NativeDiagnosticsListOutcome {
	const candidate = value as {
		events?: unknown;
		coverage?: Partial<DiagnosticsListCoverage> | null;
	};
	const coverage = candidate?.coverage;

	return (
		typeof candidate === "object" &&
		candidate !== null &&
		Array.isArray(candidate.events) &&
		typeof coverage === "object" &&
		coverage !== null &&
		typeof coverage.requestedLimit === "number" &&
		typeof coverage.returnedCount === "number" &&
		typeof coverage.availableCount === "number" &&
		typeof coverage.sqliteAvailable === "boolean" &&
		typeof coverage.fallbackBuffered === "number" &&
		typeof coverage.truncated === "boolean"
	);
}

export async function listNativeLocalDiagnosticEvents(
	limit = 100,
	invoke: NativeDiagnosticInvoke = tauriInvoke,
): Promise<LocalDiagnosticEvent[]> {
	const outcome = await listNativeDiagnosticsOutcome(limit, invoke);

	return outcome.events;
}

/** Merged read with explicit coverage: empty events + unavailable source can
 *  no longer be read as "no errors occurred". */
export async function listNativeDiagnosticsOutcome(
	limit = 100,
	invoke: NativeDiagnosticInvoke = tauriInvoke,
): Promise<NativeDiagnosticsListOutcome> {
	const outcome = await invoke<unknown>("diagnostics_list_events", { limit });

	if (isDiagnosticsListOutcome(outcome)) {
		return {
			events: outcome.events.filter(isLocalDiagnosticEvent).map(sanitizeEvent),
			coverage: outcome.coverage,
		};
	}

	return {
		events: [],
		coverage: {
			requestedLimit: limit,
			returnedCount: 0,
			availableCount: 0,
			sqliteAvailable: false,
			fallbackBuffered: 0,
			truncated: false,
		},
	};
}

export async function readNativeDiagnosticsSinkHealth(
	invoke: NativeDiagnosticInvoke = tauriInvoke,
): Promise<DiagnosticsSinkHealth | null> {
	try {
		return await invoke<DiagnosticsSinkHealth>("diagnostics_sink_health");
	} catch {
		return null;
	}
}

export async function clearNativeLocalDiagnosticEvents(
	invoke: NativeDiagnosticInvoke = tauriInvoke,
): Promise<void> {
	await invoke("diagnostics_clear_events");
}

/** Clear with per-sink detail; callers decide how to surface partial state. */
export async function clearNativeLocalDiagnosticsDetailed(
	invoke: NativeDiagnosticInvoke = tauriInvoke,
): Promise<NativeDiagnosticsClearReport> {
	try {
		return await invoke<NativeDiagnosticsClearReport>(
			"diagnostics_clear_events",
		);
	} catch {
		return {
			overall: "unavailable",
			sqlite: "unavailable",
			fallbackBuffer: "unavailable",
			maintenanceWarning: "native-unavailable",
		};
	}
}

export async function readNativeDiagnosticsRetentionStatus(
	invoke: NativeDiagnosticInvoke = tauriInvoke,
): Promise<DiagnosticsRetentionStatus> {
	return invoke<DiagnosticsRetentionStatus>("diagnostics_retention_status");
}

const rendererDiagnosticsUninstallers = new WeakMap<
	Pick<Window, "addEventListener" | "removeEventListener">,
	() => void
>();

function resourceErrorTargetType(event: ErrorEvent): string | null {
	const target = (
		event as ErrorEvent & { target?: EventTarget | null }
	).target;

	if (!target || typeof target !== "object") {
		return null;
	}

	const element = target as Element;
	if (element.nodeType !== 1) {
		return null;
	}
	const name =
		typeof element.localName === "string" && element.localName
			? element.localName
			: typeof element.nodeName === "string"
				? element.nodeName
				: "";

	return name ? name.toLowerCase() : null;
}

interface RepeatedRendererErrorState {
	lastRecordedAt: number;
	suppressedCount: number;
}

function rendererErrorSignature(input: AppendLocalDiagnosticEventInput): string {
	const payload = input.payload
		? Object.fromEntries(Object.entries(input.payload)
			.sort(([left], [right]) => left.localeCompare(right))
			.map(([key, value]) => [key, sanitizePayloadValue(key, value)]))
		: undefined;
	return JSON.stringify([
		input.surface,
		input.category,
		sanitizeText(input.message),
		sanitizeText(input.reason ?? ""),
		sanitizeStack(input.stack),
		payload,
	]);
}

export function installRendererDiagnostics({
	surface,
	store = defaultLocalDiagnosticStore,
	appendNative = appendLocalDiagnosticEventToNative,
	windowObject = window,
}: InstallRendererDiagnosticsOptions): () => void {
	const installed = rendererDiagnosticsUninstallers.get(windowObject);
	if (installed) {
		// Idempotent install: a second call must not register duplicate
		// listeners and duplicate capture for the same window.
		return installed;
	}

	function append(input: AppendLocalDiagnosticEventInput): void {
		try {
			const event = store.append(withHostRuntimeContext(input));
			void appendNative(event).catch(() => {});
		} catch {
			// Diagnostics capture must never recursively fail the app.
		}
	}

	const repeatedRendererErrors = new Map<string, RepeatedRendererErrorState>();
	function appendRepeatedRendererError(input: AppendLocalDiagnosticEventInput): void {
		const signature = rendererErrorSignature(input);
		const recordedAt = Date.now();
		const previous = repeatedRendererErrors.get(signature);
		if (previous && recordedAt - previous.lastRecordedAt < REPEATED_RENDERER_ERROR_INTERVAL_MS) {
			previous.suppressedCount += 1;
			repeatedRendererErrors.delete(signature);
			repeatedRendererErrors.set(signature, previous);
			return;
		}

		repeatedRendererErrors.delete(signature);
		repeatedRendererErrors.set(signature, {
			lastRecordedAt: recordedAt,
			suppressedCount: 0,
		});
		while (repeatedRendererErrors.size > MAX_TRACKED_RENDERER_ERROR_SIGNATURES) {
			const oldestSignature = repeatedRendererErrors.keys().next().value;
			if (oldestSignature === undefined) break;
			repeatedRendererErrors.delete(oldestSignature);
		}

		const suppressedCount = previous?.suppressedCount ?? 0;
		append(suppressedCount > 0
			? {
				...input,
				payload: { ...input.payload, suppressedCount },
			}
			: input);
	}

	function handleWindowError(event: ErrorEvent): void {
		const resourceType = resourceErrorTargetType(event);
		if (resourceType) {
			// Resource load failures: keep only the element kind and phase;
			// the full resource URL must not enter the low-sensitivity event.
			appendRepeatedRendererError({
				source: "renderer",
				surface,
				category: "renderer-resource-error",
				severity: "warn",
				message: "resource load failed",
				payload: {
					resourceType,
					phase: "load",
				},
			});
			return;
		}

		const errorSummary = stringifyUnknownError(event.error);
		appendRepeatedRendererError({
			source: "renderer",
			surface,
			category: "renderer-error",
			severity: "error",
			message:
				errorSummary.message || event.message || "window-error",
			reason: errorSummary.reason,
			stack: errorSummary.stack,
			payload: {
				filename: event.filename || null,
				lineno: event.lineno || null,
				colno: event.colno || null,
			},
		});
	}

	function handleUnhandledRejection(event: PromiseRejectionEvent): void {
		const errorSummary = stringifyUnknownError(event.reason);
		appendRepeatedRendererError({
			source: "renderer",
			surface,
			category: "renderer-unhandled-rejection",
			severity: "error",
			message: errorSummary.message || "unhandled-rejection",
			reason: errorSummary.reason,
			stack: errorSummary.stack,
			payload: errorSummary.kind
				? { rejectionKind: errorSummary.kind }
				: undefined,
		});
	}

	windowObject.addEventListener("error", handleWindowError as EventListener, true);
	windowObject.addEventListener(
		"unhandledrejection",
		handleUnhandledRejection as EventListener,
	);

	function uninstall(): void {
		windowObject.removeEventListener(
			"error",
			handleWindowError as EventListener,
			true,
		);
		windowObject.removeEventListener(
			"unhandledrejection",
			handleUnhandledRejection as EventListener,
		);
		rendererDiagnosticsUninstallers.delete(windowObject);
	}

	rendererDiagnosticsUninstallers.set(windowObject, uninstall);

	return uninstall;
}

export function resolveDiagnosticSurfaceFromView(
	view: string | null,
): LocalDiagnosticSurface {
	if (
		view === "console" ||
		view === "chat" ||
		view === "gallery-preview" ||
		view === "lab" ||
		view === "playground" ||
		view === "pet-resize-editor" ||
		view === "quick-input"
	) {
		return view === "pet-resize-editor" ? "main" : view;
	}

	return view === null ? "main" : "unknown";
}

export async function createLocalDiagnosticCopy({
	surface,
	store = defaultLocalDiagnosticStore,
	invoke = tauriInvoke,
	generatedAt = new Date().toISOString(),
}: CreateLocalDiagnosticCopyOptions): Promise<string> {
	const rendererEvents = store.listRecent(100);
	let nativeEvents: LocalDiagnosticEvent[] = [];
	let nativeStatus: "ok" | "unavailable" = "ok";
	let nativeCoverage: DiagnosticsListCoverage | undefined;
	let sinkHealth: DiagnosticsSinkHealth | null = null;
	let diagnosticsDatabase: DiagnosticsRetentionStatus | { status: "unavailable" };

	try {
		const outcome = await listNativeDiagnosticsOutcome(100, invoke);
		nativeEvents = outcome.events;
		nativeCoverage = outcome.coverage;
	} catch {
		nativeStatus = "unavailable";
	}
	try {
		diagnosticsDatabase = await readNativeDiagnosticsRetentionStatus(invoke);
	} catch {
		diagnosticsDatabase = { status: "unavailable" };
	}
	sinkHealth = await readNativeDiagnosticsSinkHealth(invoke);

	const notes: string[] = [];
	if (
		nativeCoverage &&
		!nativeCoverage.sqliteAvailable &&
		nativeStatus === "ok"
	) {
		notes.push(
			"native SQLite 查询失败：事件仅来自进程内 fallback，可能不完整。",
		);
	}
	if (nativeCoverage?.truncated) {
		notes.push(
			`native 事件超出查询限额：本次返回 ${nativeCoverage.returnedCount} / 可见 ${nativeCoverage.availableCount} 条。`,
		);
	}
	if (sinkHealth) {
		if (sinkHealth.state === "degraded") {
			notes.push(
				`诊断存储降级（${sinkHealth.storageMode}）：缓冲 ${sinkHealth.bufferedCount} 条，待重放 ${sinkHealth.replayPendingCount} 条。`,
			);
		}
		if (sinkHealth.droppedCount > 0) {
			notes.push(
				`fallback 溢出丢弃 ${sinkHealth.droppedCount} 条（${sinkHealth.firstDroppedAt ?? "?"} ~ ${sinkHealth.lastDroppedAt ?? "?"}）；droppedCount=0 仅代表当前可观测窗口无确认丢失。`,
			);
		}
		if (sinkHealth.maintenanceState) {
			notes.push(`诊断存储维护告警：${sinkHealth.maintenanceState}。`);
		}
	}
	if (rendererEvents.length === 0 && nativeEvents.length === 0) {
		notes.push("当前没有读到最近本机诊断事件。");
	}

	return JSON.stringify(
		{
			kind: "z-pet-local-diagnostic",
			generatedAt,
			surface,
			renderer: {
				eventCount: rendererEvents.length,
				events: rendererEvents,
			},
			native: {
				status: nativeStatus,
				eventCount: nativeEvents.length,
				events: nativeEvents,
				coverage: nativeCoverage,
			},
			sinkHealth,
			diagnosticsDatabase,
			notes,
		},
		null,
		2,
	);
}
