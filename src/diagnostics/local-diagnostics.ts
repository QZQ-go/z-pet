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

export type AppendLocalDiagnosticEventInput = Omit<
	LocalDiagnosticEvent,
	"id" | "createdAt"
> &
	Partial<Pick<LocalDiagnosticEvent, "id" | "createdAt">>;

export interface LocalDiagnosticStore {
	append(input: AppendLocalDiagnosticEventInput): LocalDiagnosticEvent;
	listRecent(limit?: number): LocalDiagnosticEvent[];
	clear(): void;
}

type LocalDiagnosticStorage = Pick<
	Storage,
	"getItem" | "setItem" | "removeItem"
>;
type NativeDiagnosticInvoke = <T>(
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
const SECRET_KEY_PATTERN =
	/(api[-_ ]?key|authorization|token|secret|credential|password)/i;
const SENSITIVE_VALUE_PATTERN =
	/(Bearer\s+[A-Za-z0-9._~+/-]+=*|sk-[A-Za-z0-9_-]{8,})/i;
const LOCAL_PATH_PATTERN = /(?:\/Users\/|\/home\/|[A-Za-z]:\\)[^\s]+/;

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
	if (SENSITIVE_VALUE_PATTERN.test(value) || LOCAL_PATH_PATTERN.test(value)) {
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
		SENSITIVE_VALUE_PATTERN.test(value) ||
		LOCAL_PATH_PATTERN.test(value)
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

function stringifyUnknownError(error: unknown): {
	message: string;
	stack?: string;
	reason?: string;
} {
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

	return { message: "unknown-error" };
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
			try {
				storage?.removeItem(storageKey);
			} catch {
				// Local diagnostics must never interrupt product flows.
			}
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

export async function listNativeLocalDiagnosticEvents(
	limit = 100,
	invoke: NativeDiagnosticInvoke = tauriInvoke,
): Promise<LocalDiagnosticEvent[]> {
	const events = await invoke<unknown[]>("diagnostics_list_events", { limit });

	return events.filter(isLocalDiagnosticEvent).map(sanitizeEvent);
}

export async function clearNativeLocalDiagnosticEvents(
	invoke: NativeDiagnosticInvoke = tauriInvoke,
): Promise<void> {
	await invoke("diagnostics_clear_events");
}

export async function readNativeDiagnosticsRetentionStatus(
	invoke: NativeDiagnosticInvoke = tauriInvoke,
): Promise<DiagnosticsRetentionStatus> {
	return invoke<DiagnosticsRetentionStatus>("diagnostics_retention_status");
}

export function installRendererDiagnostics({
	surface,
	store = defaultLocalDiagnosticStore,
	appendNative = appendLocalDiagnosticEventToNative,
	windowObject = window,
}: InstallRendererDiagnosticsOptions): () => void {
	function append(input: AppendLocalDiagnosticEventInput): void {
		try {
			const event = store.append(input);
			void appendNative(event).catch(() => {});
		} catch {
			// Diagnostics capture must never recursively fail the app.
		}
	}

	function handleWindowError(event: ErrorEvent): void {
		const errorSummary = stringifyUnknownError(event.error);
		append({
			source: "renderer",
			surface,
			category: "renderer-error",
			severity: "error",
			message: errorSummary.message || event.message || "window-error",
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
		append({
			source: "renderer",
			surface,
			category: "renderer-unhandled-rejection",
			severity: "error",
			message: errorSummary.message,
			reason: errorSummary.reason,
			stack: errorSummary.stack,
		});
	}

	windowObject.addEventListener("error", handleWindowError as EventListener);
	windowObject.addEventListener(
		"unhandledrejection",
		handleUnhandledRejection as EventListener,
	);

	return () => {
		windowObject.removeEventListener(
			"error",
			handleWindowError as EventListener,
		);
		windowObject.removeEventListener(
			"unhandledrejection",
			handleUnhandledRejection as EventListener,
		);
	};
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
	let diagnosticsDatabase: DiagnosticsRetentionStatus | { status: "unavailable" };

	try {
		nativeEvents = await listNativeLocalDiagnosticEvents(100, invoke);
	} catch {
		nativeStatus = "unavailable";
	}
	try {
		diagnosticsDatabase = await readNativeDiagnosticsRetentionStatus(invoke);
	} catch {
		diagnosticsDatabase = { status: "unavailable" };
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
			},
			diagnosticsDatabase,
			notes:
				rendererEvents.length === 0 && nativeEvents.length === 0
					? ["当前没有读到最近本机诊断事件。"]
					: [],
		},
		null,
		2,
	);
}
