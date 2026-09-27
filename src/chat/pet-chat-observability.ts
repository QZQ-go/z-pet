export type AiChatTraceSourceWindow = "chat" | "main" | "tauri" | "quick-input" | "unknown";

export type AiChatTraceStep =
  | "request-assembly"
  | "knowledge-recall"
  | "skill-auto-metadata"
  | "skill-load"
  | "route-resolution"
  | "gateway-preflight"
  | "runner-dispatch"
  | "turn-submitted"
  | "chat-lifecycle"
  | "presence-routed"
  | "event-emit"
  | "event-listen"
  | "adapter-dispatch"
  | "runtime-command"
  | "runtime-mode"
  | "render-snapshot"
  | "diagnostic-export";

export type AiChatTraceResult = "ok" | "ignored" | "rejected" | "failed" | "skipped";

export type AiChatTracePayloadPrimitive = string | number | boolean | null;
export type AiChatTracePayloadValue =
  | AiChatTracePayloadPrimitive
  | AiChatTracePayloadPrimitive[];
export type AiChatTracePayloadSummary = Record<string, AiChatTracePayloadValue>;

export interface AiChatTraceEvent {
  id: string;
  traceId: string;
  createdAt: string;
  sourceWindow: AiChatTraceSourceWindow;
  step: AiChatTraceStep;
  conversationId?: string;
  messageId?: string;
  payloadSummary?: AiChatTracePayloadSummary;
  result: AiChatTraceResult;
  reason?: string;
}

export type AppendAiChatTraceInput = Omit<AiChatTraceEvent, "id" | "createdAt" | "sourceWindow"> & {
  id?: string;
  createdAt?: string;
  sourceWindow?: AiChatTraceSourceWindow;
};

export interface AiChatTraceStore {
  append(input: AppendAiChatTraceInput): AiChatTraceEvent;
  listRecent(limit?: number): AiChatTraceEvent[];
  flush(): void;
  clear(): void;
}

type AiChatTraceStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface CreateAiChatTraceStoreOptions {
  capacity?: number;
  sourceWindow?: AiChatTraceSourceWindow;
  createId?: () => string;
  now?: () => Date;
  storage?: AiChatTraceStorage | null;
  storageKey?: string;
  persistDelayMs?: number;
  setTimeout?: (handler: () => void, timeout: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
}

const DEFAULT_TRACE_CAPACITY = 200;
const DEFAULT_TRACE_STORAGE_KEY = "z-pet:ai-chat-trace-events";
const SECRET_KEY_PATTERN = /(api[-_ ]?key|authorization|token|secret|credential|password)/i;
const SENSITIVE_VALUE_PATTERN = /(Bearer\s+[A-Za-z0-9._~+/-]+=*|sk-[A-Za-z0-9_-]{8,})/i;
const DATA_URL_PATTERN = /^data:image\/(?:png|jpeg|webp);base64,/i;
const LOCAL_PATH_PATTERN = /(?:\/Users\/|\/home\/|[A-Za-z]:\\)[^\s]+/;
const LOW_SENSITIVITY_TOKEN_KEYS = new Set([
  "actionToken",
  "fallbackActionToken",
  "triggerToken",
]);

function createDefaultTraceId(): string {
  const random = globalThis.crypto?.randomUUID?.();

  if (random) {
    return random;
  }

  return `trace-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeCapacity(value: number | undefined): number {
  if (!Number.isFinite(value) || value === undefined) {
    return DEFAULT_TRACE_CAPACITY;
  }

  return Math.max(1, Math.floor(value));
}

function sanitizeReason(reason: string | undefined): string | undefined {
  if (!reason) {
    return undefined;
  }

  if (SENSITIVE_VALUE_PATTERN.test(reason) || LOCAL_PATH_PATTERN.test(reason)) {
    return "redacted";
  }

  return reason.slice(0, 120);
}

function sanitizePayloadValue(key: string, value: AiChatTracePayloadValue): AiChatTracePayloadValue {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizePayloadValue(key, item) as AiChatTracePayloadPrimitive);
  }

  if (value === null || typeof value !== "string") {
    return value;
  }

  if (SENSITIVE_VALUE_PATTERN.test(value) || DATA_URL_PATTERN.test(value) || LOCAL_PATH_PATTERN.test(value)) {
    return "[redacted]";
  }

  if (SECRET_KEY_PATTERN.test(key) && !LOW_SENSITIVITY_TOKEN_KEYS.has(key)) {
    return "[redacted]";
  }

  return value.length > 120 ? `${value.slice(0, 117)}...` : value;
}

function resolveBrowserTraceStorage(): AiChatTraceStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function isAiChatTraceEvent(value: unknown): value is AiChatTraceEvent {
  const candidate = value as Partial<AiChatTraceEvent>;

  return (
    typeof candidate === "object"
    && candidate !== null
    && typeof candidate.id === "string"
    && typeof candidate.traceId === "string"
    && typeof candidate.createdAt === "string"
    && typeof candidate.sourceWindow === "string"
    && typeof candidate.step === "string"
    && typeof candidate.result === "string"
  );
}

function readPersistedTraceEvents(
  storage: AiChatTraceStorage | null,
  storageKey: string,
): AiChatTraceEvent[] {
  if (!storage) {
    return [];
  }

  try {
    const raw = storage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : [];

    return Array.isArray(parsed) ? parsed.filter(isAiChatTraceEvent) : [];
  } catch {
    return [];
  }
}

function writePersistedTraceEvents(
  storage: AiChatTraceStorage | null,
  storageKey: string,
  events: readonly AiChatTraceEvent[],
): void {
  if (!storage) {
    return;
  }

  try {
    storage.setItem(storageKey, JSON.stringify(events));
  } catch {
    // Observability persistence is best-effort only.
  }
}

export function sanitizeAiChatTracePayloadSummary(
  payloadSummary: AiChatTracePayloadSummary | undefined,
): AiChatTracePayloadSummary | undefined {
  if (!payloadSummary) {
    return undefined;
  }

  return Object.fromEntries(
    Object.entries(payloadSummary).map(([key, value]) => [
      key,
      sanitizePayloadValue(key, value),
    ]),
  );
}

export function createAiChatTraceStore(options: CreateAiChatTraceStoreOptions = {}): AiChatTraceStore {
  const capacity = normalizeCapacity(options.capacity);
  const sourceWindow = options.sourceWindow ?? "chat";
  const createId = options.createId ?? createDefaultTraceId;
  const now = options.now ?? (() => new Date());
  const storage = options.storage ?? null;
  const storageKey = options.storageKey ?? DEFAULT_TRACE_STORAGE_KEY;
  const persistDelayMs = Math.max(0, options.persistDelayMs ?? 250);
  const scheduleTimeout = options.setTimeout ?? globalThis.setTimeout;
  const cancelTimeout = options.clearTimeout
    ?? ((handle: unknown) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>));
  const events: AiChatTraceEvent[] = readPersistedTraceEvents(storage, storageKey)
    .slice(-capacity);
  let persistTimer: unknown;
  let persistenceDirty = false;

  function readMergedEvents(): AiChatTraceEvent[] {
    const persistedEvents = readPersistedTraceEvents(storage, storageKey);
    if (persistedEvents.length === 0) {
      return [...events];
    }

    const mergedById = new Map<string, AiChatTraceEvent>();
    [...persistedEvents, ...events].forEach((event) => {
      mergedById.set(event.id, event);
    });

    return [...mergedById.values()].sort((left, right) =>
      left.createdAt.localeCompare(right.createdAt),
    );
  }

  function flush(): void {
    if (persistTimer !== undefined) {
      cancelTimeout(persistTimer);
      persistTimer = undefined;
    }
    if (!persistenceDirty) {
      return;
    }
    const mergedEvents = readMergedEvents().slice(-capacity);
    events.splice(0, events.length, ...mergedEvents);
    writePersistedTraceEvents(storage, storageKey, events);
    persistenceDirty = false;
  }

  function schedulePersistence(): void {
    persistenceDirty = true;
    if (!storage || persistTimer !== undefined) {
      return;
    }
    persistTimer = scheduleTimeout(() => {
      persistTimer = undefined;
      flush();
    }, persistDelayMs);
  }

  return {
    append(input) {
      const event: AiChatTraceEvent = {
        ...input,
        id: input.id ?? createId(),
        createdAt: input.createdAt ?? now().toISOString(),
        sourceWindow: input.sourceWindow ?? sourceWindow,
        reason: sanitizeReason(input.reason),
        payloadSummary: sanitizeAiChatTracePayloadSummary(input.payloadSummary),
      };

      events.push(event);
      if (events.length > capacity) {
        events.splice(0, events.length - capacity);
      }
      schedulePersistence();

      return event;
    },
    listRecent(limit) {
      const latestEvents = readMergedEvents().slice(-capacity);
      events.splice(0, events.length, ...latestEvents);

      if (limit === undefined) {
        return [...latestEvents];
      }

      const normalizedLimit = Math.max(0, Math.floor(limit));
      return latestEvents.slice(Math.max(0, latestEvents.length - normalizedLimit));
    },
    flush,
    clear() {
      if (persistTimer !== undefined) {
        cancelTimeout(persistTimer);
        persistTimer = undefined;
      }
      persistenceDirty = false;
      events.splice(0, events.length);
      try {
        storage?.removeItem(storageKey);
      } catch {
        // Observability persistence is best-effort only.
      }
    },
  };
}

export const defaultAiChatTraceStore = createAiChatTraceStore({
  sourceWindow: "chat",
  storage: resolveBrowserTraceStorage(),
});

export function createAiChatRoundTraceId(conversationId: string | undefined, messageId: string | undefined): string {
  const conversationPart = conversationId?.trim() || "unknown-conversation";
  const messagePart = messageId?.trim() || "unknown-message";

  return `chat:${conversationPart}:${messagePart}`;
}

export type AiChatDiagnosticJsonValue =
  | string
  | number
  | boolean
  | null
  | AiChatDiagnosticJsonValue[]
  | { [key: string]: AiChatDiagnosticJsonValue | undefined };

export interface CreateRedactedAiChatDiagnosticCopyInput {
  appSurface: string;
  traceEvents: readonly AiChatTraceEvent[];
  aiFailureDiagnostics?: readonly AiChatDiagnosticJsonValue[];
  runtimeProjection?: AiChatDiagnosticJsonValue;
  runtimeSnapshot?: AiChatDiagnosticJsonValue;
  appMode?: string;
  generatedAt?: string;
}

function sanitizeAiChatDiagnosticJsonValue(
  key: string,
  value: AiChatDiagnosticJsonValue | undefined,
): AiChatDiagnosticJsonValue | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (value === null || typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  if (typeof value === "string") {
    if (key === "reason") {
      return sanitizeReason(value);
    }

    return sanitizePayloadValue(key, value);
  }

  if (Array.isArray(value)) {
    return value
      .map((item) => sanitizeAiChatDiagnosticJsonValue(key, item))
      .filter((item): item is AiChatDiagnosticJsonValue => item !== undefined);
  }

  return Object.fromEntries(
    Object.entries(value)
      .map(([entryKey, entryValue]) => [
        entryKey,
        sanitizeAiChatDiagnosticJsonValue(entryKey, entryValue),
      ])
      .filter(([, entryValue]) => entryValue !== undefined),
  ) as AiChatDiagnosticJsonValue;
}

function getMissingTraceValues<T extends string>(
  events: readonly AiChatTraceEvent[],
  values: readonly T[],
  getValue: (event: AiChatTraceEvent) => string,
): T[] {
  const seenValues = new Set(events.map(getValue));

  return values.filter((value) => !seenValues.has(value));
}

export function createRedactedAiChatDiagnosticCopy({
  appSurface,
  traceEvents,
  aiFailureDiagnostics = [],
  runtimeProjection,
  runtimeSnapshot,
  appMode,
  generatedAt = new Date().toISOString(),
}: CreateRedactedAiChatDiagnosticCopyInput): string {
  const recentTraceEvents = traceEvents.slice(-50);
  const missingSourceWindows = getMissingTraceValues(
    recentTraceEvents,
    ["chat", "main"] as const,
    (event) => event.sourceWindow,
  );
  const missingSteps = getMissingTraceValues(
    recentTraceEvents,
    [
      "request-assembly",
      "route-resolution",
      "gateway-preflight",
      "runner-dispatch",
      "chat-lifecycle",
      "event-emit",
      "event-listen",
      "adapter-dispatch",
      "runtime-command",
      "render-snapshot",
    ] as const,
    (event) => event.step,
  );
  const latestRenderSnapshotTrace = [...recentTraceEvents]
    .reverse()
    .find((event) => event.step === "render-snapshot");
  const exportedTraceEvents: AiChatDiagnosticJsonValue[] = recentTraceEvents.map((event) => ({
    id: event.id,
    traceId: event.traceId,
    createdAt: event.createdAt,
    sourceWindow: event.sourceWindow,
    step: event.step,
    conversationId: event.conversationId,
    messageId: event.messageId,
    payloadSummary: event.payloadSummary,
    result: event.result,
    reason: event.reason,
  }));
  const exportedLatestRenderSnapshotTrace = latestRenderSnapshotTrace
    ? {
        id: latestRenderSnapshotTrace.id,
        traceId: latestRenderSnapshotTrace.traceId,
        createdAt: latestRenderSnapshotTrace.createdAt,
        sourceWindow: latestRenderSnapshotTrace.sourceWindow,
        step: latestRenderSnapshotTrace.step,
        conversationId: latestRenderSnapshotTrace.conversationId,
        messageId: latestRenderSnapshotTrace.messageId,
        payloadSummary: latestRenderSnapshotTrace.payloadSummary,
        result: latestRenderSnapshotTrace.result,
        reason: latestRenderSnapshotTrace.reason,
      }
    : null;

  return JSON.stringify(
    sanitizeAiChatDiagnosticJsonValue("diagnostic", {
      kind: "ai-chat-action-diagnostic",
      generatedAt,
      appSurface,
      appMode: appMode ?? null,
      trace: {
        eventCount: recentTraceEvents.length,
        missingSourceWindows,
        missingSteps,
        latestRenderSnapshotTrace: exportedLatestRenderSnapshotTrace,
        events: exportedTraceEvents,
      },
      chatFailures: {
        summaries: [...aiFailureDiagnostics],
      },
      runtimeProjection: runtimeProjection ?? null,
      runtimeSnapshot: runtimeSnapshot ?? null,
      notes: recentTraceEvents.length === 0
        ? ["当前窗口没有读到最近聊天动作 trace。请先复现一次聊天动作链路后再导出诊断。"]
        : [],
    }) ?? {},
    null,
    2,
  );
}
