import { describe, expect, it, vi } from "vitest";

import {
  createRedactedAiChatDiagnosticCopy,
  createAiChatRoundTraceId,
  createAiChatTraceStore,
} from "./pet-chat-observability";

describe("pet chat observability", () => {
  it("keeps a bounded recent trace buffer", () => {
    let id = 0;
    const store = createAiChatTraceStore({
      capacity: 2,
      createId: () => `trace-event-${++id}`,
      now: () => new Date("2026-06-01T00:00:00.000Z"),
    });

    store.append({
      traceId: "round-1",
      step: "chat-lifecycle",
      result: "ok",
      payloadSummary: { eventType: "chat-started" },
    });
    store.append({
      traceId: "round-2",
      step: "presence-routed",
      result: "ok",
      payloadSummary: { signalType: "presence-started" },
    });
    store.append({
      traceId: "round-3",
      step: "chat-lifecycle",
      result: "failed",
      reason: "provider-unavailable",
    });

    expect(store.listRecent()).toEqual([
      expect.objectContaining({
        id: "trace-event-2",
        traceId: "round-2",
        createdAt: "2026-06-01T00:00:00.000Z",
        sourceWindow: "chat",
      }),
      expect.objectContaining({
        id: "trace-event-3",
        traceId: "round-3",
        result: "failed",
      }),
    ]);
    expect(store.listRecent(1)).toEqual([
      expect.objectContaining({ id: "trace-event-3" }),
    ]);
  });

  it("redacts secrets and local paths from low-sensitivity summaries", () => {
    const store = createAiChatTraceStore({
      createId: () => "trace-event-1",
      now: () => new Date("2026-06-01T00:00:00.000Z"),
    });

    store.append({
      traceId: "round-1",
      step: "chat-lifecycle",
      result: "failed",
      reason: "failed with Bearer abcdefghijklmnopqrstuvwxyz",
      payloadSummary: {
        eventType: "chat-failed",
        apiKey: "sk-secret-value",
        localPath: "/Users/example/private/key.txt",
        errorKind: "provider-unavailable",
      },
    });

    expect(store.listRecent()).toEqual([
      expect.objectContaining({
        reason: "redacted",
        payloadSummary: {
          eventType: "chat-failed",
          apiKey: "[redacted]",
          localPath: "[redacted]",
          errorKind: "provider-unavailable",
        },
      }),
    ]);
  });

  it("redacts image data URLs from scalar and array payload summaries", () => {
    const store = createAiChatTraceStore({
      createId: () => "trace-event-1",
      now: () => new Date("2026-06-01T00:00:00.000Z"),
    });

    store.append({
      traceId: "round-1",
      step: "request-assembly",
      result: "ok",
      payloadSummary: {
        imageDataUrl: "data:image/png;base64,c2VjcmV0LWltYWdl",
        imageDataUrls: [
          "data:image/webp;base64,c2VjcmV0LXdlYnA=",
          "image/png",
        ],
      },
    });

    expect(store.listRecent()).toEqual([
      expect.objectContaining({
        payloadSummary: {
          imageDataUrl: "[redacted]",
          imageDataUrls: ["[redacted]", "image/png"],
        },
      }),
    ]);
  });

  it("derives a stable round trace id from conversation and message ids", () => {
    expect(createAiChatRoundTraceId("conversation-1", "message-1")).toBe(
      "chat:conversation-1:message-1",
    );
    expect(createAiChatRoundTraceId(undefined, undefined)).toBe(
      "chat:unknown-conversation:unknown-message",
    );
  });

  it("shares recent trace events through best-effort storage", () => {
    const persisted = new Map<string, string>();
    const storage = {
      getItem: (key: string) => persisted.get(key) ?? null,
      setItem: (key: string, value: string) => {
        persisted.set(key, value);
      },
      removeItem: (key: string) => {
        persisted.delete(key);
      },
    };
    const chatStore = createAiChatTraceStore({
      storage,
      sourceWindow: "chat",
      createId: () => "trace-event-1",
      now: () => new Date("2026-06-01T00:00:00.000Z"),
    });

    chatStore.append({
      traceId: "round-1",
      step: "event-emit",
      result: "ok",
    });
    chatStore.flush();

    const consoleStore = createAiChatTraceStore({
      storage,
      sourceWindow: "unknown",
    });

    expect(consoleStore.listRecent()).toEqual([
      expect.objectContaining({
        id: "trace-event-1",
        sourceWindow: "chat",
        step: "event-emit",
      }),
    ]);
  });

  it("batches a burst of trace events into one storage snapshot write", () => {
    const storage = {
      getItem: vi.fn(() => null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    };
    const scheduled: Array<() => void> = [];
    let nextId = 0;
    const store = createAiChatTraceStore({
      storage,
      createId: () => `trace-event-${++nextId}`,
      setTimeout: (handler) => {
        scheduled.push(handler);
        return scheduled.length;
      },
      clearTimeout: () => undefined,
    });

    for (let index = 0; index < 1_000; index += 1) {
      store.append({
        traceId: "round-burst",
        step: "chat-lifecycle",
        result: "ok",
        payloadSummary: { index },
      });
    }

    expect(scheduled).toHaveLength(1);
    expect(storage.setItem).not.toHaveBeenCalled();
    scheduled[0]?.();
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(storage.getItem).toHaveBeenCalledTimes(2);
    expect(JSON.parse(storage.setItem.mock.calls[0]![1])).toHaveLength(200);
  });

  it("creates a redacted diagnostic export with missing trace hints", () => {
    const diagnostic = createRedactedAiChatDiagnosticCopy({
      appSurface: "console-ai-settings",
      appMode: "console",
      generatedAt: "2026-06-01T00:00:00.000Z",
      traceEvents: [
        {
          id: "trace-event-1",
          traceId: "round-1",
          createdAt: "2026-06-01T00:00:00.000Z",
          sourceWindow: "chat",
          step: "chat-lifecycle",
          result: "failed",
          reason: "failed with Bearer abcdefghijklmnopqrstuvwxyz",
          payloadSummary: {
            apiKey: "sk-secret-value",
            localPath: "/Users/example/private/key.txt",
            actionToken: "feedback-thinking",
          },
        },
      ],
      runtimeProjection: {
        triggerBindings: {
          "ai.presence.thinking": {
            actionGroupId: "feedback-thinking",
            actionToken: "feedback-thinking",
          },
        },
      },
      aiFailureDiagnostics: [
        {
          errorKind: "missing-credential",
          providerId: "openai-compatible",
          modelId: "gpt-5.5",
          apiFormat: "openai-chat-completions",
          count: 2,
          latestCreatedAt: "2026-06-01T00:00:00.000Z",
        },
      ],
    });
    const parsed = JSON.parse(diagnostic);

    expect(parsed.trace.events[0].reason).toBe("redacted");
    expect(parsed.trace.events[0].payloadSummary.apiKey).toBe("[redacted]");
    expect(parsed.trace.events[0].payloadSummary.localPath).toBe("[redacted]");
    expect(parsed.trace.events[0].payloadSummary.actionToken).toBe(
      "feedback-thinking",
    );
    expect(parsed.trace.missingSourceWindows).toContain("main");
    expect(parsed.trace.missingSteps).toContain("runtime-command");
    expect(parsed.chatFailures.summaries[0]).toMatchObject({
      errorKind: "missing-credential",
      providerId: "openai-compatible",
      modelId: "gpt-5.5",
      apiFormat: "openai-chat-completions",
    });
  });
});
