export type AiChatTraceSourceWindow = "chat" | "main" | "tauri" | "unknown";

export type AiChatTraceStep =
  | "chat-lifecycle"
  | "presence-routed"
  | "event-emit"
  | "event-listen"
  | "adapter-dispatch"
  | "runtime-command"
  | "runtime-mode"
  | "render-snapshot"
  | "diagnostic-export";

export type AiChatTraceResult = "ok" | "ignored" | "rejected" | "failed";

export type AiChatTracePayloadValue = string | number | boolean | null;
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
  clear(): void;
}

export interface CreateAiChatTraceStoreOptions {
  capacity?: number;
  sourceWindow?: AiChatTraceSourceWindow;
  createId?: () => string;
  now?: () => Date;
}

const DEFAULT_TRACE_CAPACITY = 200;
const SECRET_KEY_PATTERN = /(api[-_ ]?key|authorization|token|secret|credential|password)/i;
const SENSITIVE_VALUE_PATTERN = /(Bearer\s+[A-Za-z0-9._~+/-]+=*|sk-[A-Za-z0-9_-]{8,})/i;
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
  if (value === null || typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  if (SENSITIVE_VALUE_PATTERN.test(value) || LOCAL_PATH_PATTERN.test(value)) {
    return "[redacted]";
  }

  if (SECRET_KEY_PATTERN.test(key) && !LOW_SENSITIVITY_TOKEN_KEYS.has(key)) {
    return "[redacted]";
  }

  return value.length > 120 ? `${value.slice(0, 117)}...` : value;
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
  const events: AiChatTraceEvent[] = [];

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

      return event;
    },
    listRecent(limit) {
      if (limit === undefined) {
        return [...events];
      }

      const normalizedLimit = Math.max(0, Math.floor(limit));
      return events.slice(Math.max(0, events.length - normalizedLimit));
    },
    clear() {
      events.splice(0, events.length);
    },
  };
}

export const defaultAiChatTraceStore = createAiChatTraceStore({
  sourceWindow: "chat",
});

export function createAiChatRoundTraceId(conversationId: string | undefined, messageId: string | undefined): string {
  const conversationPart = conversationId?.trim() || "unknown-conversation";
  const messagePart = messageId?.trim() || "unknown-message";

  return `chat:${conversationPart}:${messagePart}`;
}
