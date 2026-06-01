import { describe, expect, it } from "vitest";

import {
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
        localPath: "/Users/qzq/private/key.txt",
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

  it("derives a stable round trace id from conversation and message ids", () => {
    expect(createAiChatRoundTraceId("conversation-1", "message-1")).toBe(
      "chat:conversation-1:message-1",
    );
    expect(createAiChatRoundTraceId(undefined, undefined)).toBe(
      "chat:unknown-conversation:unknown-message",
    );
  });
});
