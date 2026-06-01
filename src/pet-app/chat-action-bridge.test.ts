import { afterEach, describe, expect, it, vi } from "vitest";

import { createAiChatTraceStore } from "../chat/pet-chat-observability";
import type { AiChatPresenceFeedbackSignal } from "../chat/pet-chat-presence-feedback-router";
import type { PetRuntimeTriggerBindings } from "../runtime/pet-runtime-contract";
import { attachPetChatActionRuntimeBridge } from "./chat-action-bridge";

const eventListeners = vi.hoisted(() => ({
  actionHandler: undefined as ((event: unknown) => void) | undefined,
  presenceHandler: undefined as ((event: unknown) => void) | undefined,
  listenToPetChatActionSuggestions: vi.fn(),
  listenToPetChatPresenceFeedback: vi.fn(),
}));

vi.mock("../chat/pet-chat-action-events", () => ({
  listenToPetChatActionSuggestions: eventListeners.listenToPetChatActionSuggestions,
  listenToPetChatPresenceFeedback: eventListeners.listenToPetChatPresenceFeedback,
}));

function createTriggerBindings(
  overrides: Partial<PetRuntimeTriggerBindings> = {},
): PetRuntimeTriggerBindings {
  return {
    "pet-click.head": null,
    "pet-click.body": null,
    "context-menu.feedback": null,
    "scheduler.free-activity": null,
    "ai.action.expression": null,
    "ai.action.expression-singing": null,
    "ai.action.expression-crying": null,
    "ai.action.expression-angry": null,
    "ai.action.expression-happy": null,
    "ai.action.expression-sleepy": null,
    "ai.action.expression-smug": null,
    "ai.action.expression-confused": null,
    "ai.expression.happy": null,
    "ai.expression.shy": null,
    "ai.presence.thinking": {
      actionGroupId: "feedback-thinking",
      actionToken: "feedback-thinking",
    },
    ...overrides,
  };
}

function createTraceStore() {
  let traceEventId = 0;

  return createAiChatTraceStore({
    createId: () => `trace-event-${++traceEventId}`,
    now: () => new Date("2026-06-01T00:00:00.000Z"),
  });
}

describe("pet chat action bridge", () => {
  afterEach(() => {
    eventListeners.actionHandler = undefined;
    eventListeners.presenceHandler = undefined;
    eventListeners.listenToPetChatActionSuggestions.mockReset();
    eventListeners.listenToPetChatPresenceFeedback.mockReset();
  });

  it("traces presence listener receipt and adapter dispatch results", async () => {
    eventListeners.listenToPetChatActionSuggestions.mockImplementation(async (handler: (event: unknown) => void) => {
      eventListeners.actionHandler = handler;
      return () => {};
    });
    eventListeners.listenToPetChatPresenceFeedback.mockImplementation(async (handler: (event: unknown) => void) => {
      eventListeners.presenceHandler = handler;
      return () => {};
    });
    const traceStore = createTraceStore();
    const dispatchRuntimeCommand = vi.fn(async () => {});

    attachPetChatActionRuntimeBridge({
      getAvailableActionTokens: () => ["feedback-thinking"],
      getTriggerBindings: () => createTriggerBindings(),
      dispatchRuntimeCommand,
      traceStore,
    });

    await vi.waitFor(() => {
      expect(eventListeners.presenceHandler).toBeTypeOf("function");
    });

    const signal: AiChatPresenceFeedbackSignal = {
      type: "presence-started",
      slot: "thinking",
      conversationId: "conversation-1",
      messageId: "reply-1",
    };
    eventListeners.presenceHandler?.(signal);

    await vi.waitFor(() => {
      expect(traceStore.listRecent()).toEqual([
        expect.objectContaining({
          traceId: "chat:conversation-1:reply-1",
          sourceWindow: "main",
          step: "event-listen",
          conversationId: "conversation-1",
          messageId: "reply-1",
          result: "ok",
          payloadSummary: expect.objectContaining({
            eventType: "presence-started",
            slot: "thinking",
          }),
        }),
        expect.objectContaining({
          traceId: "chat:conversation-1:reply-1",
          sourceWindow: "main",
          step: "adapter-dispatch",
          conversationId: "conversation-1",
          messageId: "reply-1",
          result: "ok",
          payloadSummary: expect.objectContaining({
            status: "accepted",
          }),
        }),
      ]);
    });
    expect(dispatchRuntimeCommand).toHaveBeenCalledWith({
      type: "play-action-group",
      actionGroupId: "feedback-thinking",
      actionToken: "feedback-thinking",
    });
  });

  it("traces rejected presence dispatch reasons without throwing", async () => {
    eventListeners.listenToPetChatActionSuggestions.mockImplementation(async (handler: (event: unknown) => void) => {
      eventListeners.actionHandler = handler;
      return () => {};
    });
    eventListeners.listenToPetChatPresenceFeedback.mockImplementation(async (handler: (event: unknown) => void) => {
      eventListeners.presenceHandler = handler;
      return () => {};
    });
    const traceStore = createTraceStore();

    attachPetChatActionRuntimeBridge({
      getAvailableActionTokens: () => [],
      getTriggerBindings: () => createTriggerBindings({
        "ai.presence.thinking": null,
      }),
      dispatchRuntimeCommand: async () => {},
      traceStore,
    });

    await vi.waitFor(() => {
      expect(eventListeners.presenceHandler).toBeTypeOf("function");
    });

    eventListeners.presenceHandler?.({
      type: "presence-started",
      slot: "thinking",
      conversationId: "conversation-1",
      messageId: "reply-1",
    });

    await vi.waitFor(() => {
      expect(traceStore.listRecent()).toEqual([
        expect.objectContaining({
          step: "event-listen",
          result: "ok",
        }),
        expect.objectContaining({
          step: "adapter-dispatch",
          result: "rejected",
          reason: "trigger-disabled",
          payloadSummary: expect.objectContaining({
            status: "rejected",
          }),
        }),
      ]);
    });
  });
});
