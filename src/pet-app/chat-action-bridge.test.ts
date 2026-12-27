import { afterEach, describe, expect, it, vi } from "vitest";

import { createAiChatTraceStore } from "../chat/pet-chat-observability";
import { extractSpeechParagraphs } from "../chat/quick-reply-speech";
import type { AiChatPresenceFeedbackSignal } from "../chat/pet-chat-presence-feedback-router";
import { PET_CHAT_THINKING_MIN_VISIBLE_MS } from "../chat/pet-chat-thinking-presence-visibility";
import { PET_PRESENCE_LEASE_TIMEOUT_MS, type PetRuntimeCommand, type PetRuntimeTriggerBindings } from "../runtime/pet-runtime-contract";
import { attachPetChatActionRuntimeBridge } from "./chat-action-bridge";
import { createPetQuickReplyExpressionLifecycle } from "./quick-reply-expression-lifecycle";

const eventListeners = vi.hoisted(() => ({
  actionHandler: undefined as ((event: unknown, receipt?: { status: string; sourceWindow?: string }) => void) | undefined,
  presenceHandler: undefined as ((event: unknown, receipt?: { status: string; sourceWindow?: string }) => void) | undefined,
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

  it.each([false, true])("keeps a single speech lifecycle across the speaking pose and the model reaction, concurrent work: %s", async (working) => {
    vi.useFakeTimers();
    eventListeners.listenToPetChatActionSuggestions.mockResolvedValue(() => {});
    eventListeners.listenToPetChatPresenceFeedback.mockResolvedValue(() => {});
    const lifecycle = createPetQuickReplyExpressionLifecycle({ random: () => 0.5 });
    const dispatchRuntimeCommand = vi.fn(async (_command: PetRuntimeCommand) => ({
      status: "accepted" as const,
      mode: "expression" as const,
      snapshot: { mode: "expression" as const, visualSlot: "expression" as const, updatedAt: "" },
    }));
    const bridge = attachPetChatActionRuntimeBridge({
      getAvailableActionTokens: () => ["expression", "expression-happy", "working"],
      getSpeechPoseSource: () => ({
        candidates: [{ actionToken: "expression", actionGroupId: "narration", materialIds: [] }],
        frequency: "reply",
      }),
      getActiveSuiteId: () => "suite",
      getTriggerBindings: () => createTriggerBindings({
        "ai.action.expression-happy": { actionToken: "expression-happy", actionGroupId: "smile" },
        "ai.presence.working": { actionToken: "working", actionGroupId: "work" },
      }),
      dispatchRuntimeCommand,
      quickReplyExpressionLifecycle: lifecycle,
      traceStore: createTraceStore(),
    });
    const reply = {
      suiteId: "suite", sessionId: "main", userMessageId: "user", assistantMessageId: "answer",
      origin: "quick-input", outcome: "completed", settledAt: 0, statusLabel: "回复", summary: "",
      speech: { text: "一。\n\n二。\n\n三。", durationMs: 5000 },
    } as const;
    const plan = extractSpeechParagraphs(reply.speech.text);
    const bubbles = plan.paragraphs.map((paragraph, index) => ({ index, paragraph: index, text: paragraph.text, last: index === 2 }));
    try {
      bridge.projectHostedAction({
        type: "pet-action-suggested", conversationId: "main", messageId: "user",
        intent: {
          schemaVersion: 1, suiteId: "suite", conversationId: "main", source: "llm-tool-call",
          reason: "assistant-reply", actionToken: "expression-happy",
        },
      }, true);
      lifecycle.onBubbleShown(reply, plan);
      expect(dispatchRuntimeCommand).not.toHaveBeenCalled();
      // The first paragraph's pose is applied before the bubble is positioned; the pet is occupied for the whole reply.
      await lifecycle.prepareSpeechSegment(reply, bubbles[0]);
      await vi.advanceTimersByTimeAsync(0);
      expect(dispatchRuntimeCommand.mock.calls.map(([command]) => command.type)).toEqual(["begin-speech-playback", "play-action-group"]);
      await lifecycle.prepareSpeechSegment(reply, bubbles[1]);
      expect(dispatchRuntimeCommand.mock.calls.filter(([command]) => command.type === "play-action-group")).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(PET_PRESENCE_LEASE_TIMEOUT_MS);
      expect(dispatchRuntimeCommand).toHaveBeenLastCalledWith(expect.objectContaining({
        type: "renew-action-group-presence", actionGroupId: "narration",
      }));
      if (working) {
        bridge.projectHostedPresence({
          type: "presence-started", slot: "working", suiteId: "suite", conversationId: "other", messageId: "user-b",
        });
        await vi.advanceTimersByTimeAsync(0);
      }
      await lifecycle.prepareSpeechSegment(reply, bubbles[2]);
      await vi.advanceTimersByTimeAsync(0);
      lifecycle.onBubbleDismissed(reply);
      const commands = dispatchRuntimeCommand.mock.calls.map(([command]) => command);
      expect(commands.filter(c => c.type === "play-action-group").map(c => c.actionGroupId))
        .toEqual(["narration", working ? "work" : "smile"]);
      expect(commands.filter(c => c.type === "stop-action-group").map(c => c.actionGroupId))
        .toEqual(working ? ["narration"] : ["narration", "smile"]);
      expect(commands.filter(c => c.type === "end-speech-playback")).toHaveLength(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      lifecycle.dispose();
      vi.useRealTimers();
    }
  });

  it("ZP-2026-0229: picks an emotion per paragraph through the suite bindings and returns to the speaking pose", async () => {
    vi.useFakeTimers();
    eventListeners.listenToPetChatActionSuggestions.mockResolvedValue(() => {});
    eventListeners.listenToPetChatPresenceFeedback.mockResolvedValue(() => {});
    const lifecycle = createPetQuickReplyExpressionLifecycle({ random: () => 0.5 });
    const dispatchRuntimeCommand = vi.fn(async (_command: PetRuntimeCommand) => ({
      status: "accepted" as const,
      mode: "expression" as const,
      snapshot: { mode: "expression" as const, visualSlot: "expression" as const, updatedAt: "" },
    }));
    attachPetChatActionRuntimeBridge({
      getAvailableActionTokens: () => ["expression", "expression-happy", "expression-crying"],
      getSpeechPoseSource: () => ({
        candidates: [{ actionToken: "expression", actionGroupId: "talk", materialIds: ["talk-a", "talk-b"] }],
        frequency: "reply",
      }),
      getActiveSuiteId: () => "suite",
      // The crying expression is unbound: that paragraph falls back to the speaking pose.
      getTriggerBindings: () => createTriggerBindings({
        "ai.action.expression-happy": { actionToken: "expression-happy", actionGroupId: "smile" },
        "ai.action.expression-crying": null,
      }),
      dispatchRuntimeCommand,
      quickReplyExpressionLifecycle: lifecycle,
      traceStore: createTraceStore(),
    });
    const reply = {
      suiteId: "suite", sessionId: "main", userMessageId: "user", assistantMessageId: "answer",
      origin: "quick-input", outcome: "completed", settledAt: 0, statusLabel: "回复", summary: "",
      speech: { text: "看着窗外 😢。\n\n它笑了 😊。\n\n又说了两句。", durationMs: 5000 },
    } as const;
    const plan = extractSpeechParagraphs(reply.speech.text);
    const bubbles = plan.paragraphs.map((paragraph, index) => ({ index, paragraph: index, text: paragraph.text, last: index === 2 }));
    try {
      lifecycle.onBubbleShown(reply, plan);
      await lifecycle.prepareSpeechSegment(reply, bubbles[0]);
      await lifecycle.prepareSpeechSegment(reply, bubbles[1]);
      await lifecycle.prepareSpeechSegment(reply, bubbles[2]);
      await vi.advanceTimersByTimeAsync(0);
      const plays = dispatchRuntimeCommand.mock.calls.map(([command]) => command).filter(c => c.type === "play-action-group");
      expect(plays.map(c => [c.actionToken, c.actionGroupId, c.materialId])).toEqual([
        ["expression", "talk", "talk-a"],
        ["expression-happy", "smile", undefined],
        ["expression", "talk", "talk-a"],
      ]);
      // One occupancy for the whole reply; every pose change carries its own lease id.
      const leases = new Set(plays.map(c => c.presenceLeaseId));
      expect(leases.size).toBe(3);
      expect(dispatchRuntimeCommand.mock.calls.filter(([command]) => command.type === "begin-speech-playback")).toHaveLength(1);
    } finally {
      lifecycle.dispose();
      vi.useRealTimers();
    }
  });

  function speechHarness() {
    eventListeners.listenToPetChatActionSuggestions.mockResolvedValue(() => {});
    eventListeners.listenToPetChatPresenceFeedback.mockResolvedValue(() => {});
    const lifecycle = createPetQuickReplyExpressionLifecycle({ random: () => 0.8 });
    const bindings = createTriggerBindings({
      "ai.action.expression-happy": { actionToken: "expression", actionGroupId: "redirect" },
      "ai.action.expression-crying": { actionToken: "expression-crying", actionGroupId: "sad" },
      "ai.expression.happy": { actionToken: "expression-happy", actionGroupId: "legacy" },
      "ai.presence.working": { actionToken: "working", actionGroupId: "work" },
    });
    const commands: PetRuntimeCommand[] = [];
    const bridge = attachPetChatActionRuntimeBridge({
      getAvailableActionTokens: () => ["expression", "expression-happy", "working", "expression-crying"],
      getSpeechPoseSource: () => ({
        candidates: [{ actionToken: "expression", actionGroupId: "talk", materialIds: ["A", "B"] }],
        frequency: "reply",
      }),
      getActiveSuiteId: () => "suite",
      getTriggerBindings: () => bindings,
      async dispatchRuntimeCommand(command) {
        commands.push(command);
        return { status: "accepted", mode: "expression", snapshot: { mode: "expression", visualSlot: "expression", updatedAt: "" } };
      },
      quickReplyExpressionLifecycle: lifecycle,
      traceStore: createTraceStore(),
    });
    return {
      bridge, bindings, commands, lifecycle,
      played: () => commands.filter(c => c.type === "play-action-group").map(c => c.actionGroupId),
      start(text: string, userMessageId = "user") {
        const reply = {
          suiteId: "suite", sessionId: "main", userMessageId, assistantMessageId: "answer",
          origin: "quick-input", outcome: "completed", settledAt: 0, statusLabel: "回复", summary: "",
          speech: { text, durationMs: 5000 },
        } as const;
        const plan = extractSpeechParagraphs(text);
        lifecycle.onBubbleShown(reply, plan);
        return {
          prepare: (paragraph: number, index = paragraph) => lifecycle.prepareSpeechSegment(reply, {
            index, paragraph, text: plan.paragraphs[paragraph].text, last: paragraph === plan.paragraphs.length - 1,
          }),
          close: () => lifecycle.onBubbleDismissed(reply),
        };
      },
    };
  }

  it("redirects, deduplicates and rechecks expression routes without bypassing an unbind or the three-second cross-turn cooldown", async () => {
    vi.useFakeTimers();
    const h = speechHarness();
    try {
      const first = h.start("😢\n\n😊\n\n😊\n\n😢\n\n😊");
      await first.prepare(0);
      await first.prepare(1);
      await first.prepare(2);
      expect(h.played()).toEqual(["sad", "redirect"]);
      h.bindings["ai.action.expression-crying"] = h.bindings["ai.action.expression-happy"];
      await first.prepare(3);
      expect(h.played()).toEqual(["sad", "redirect"]);
      const redirect = h.bindings["ai.action.expression-happy"];
      h.bindings["ai.action.expression-happy"] = null;
      await first.prepare(4);
      expect(h.played()).toEqual(["sad", "redirect", "talk"]);
      first.close();
      h.bindings["ai.action.expression-happy"] = redirect;
      await vi.advanceTimersByTimeAsync(2_999);
      const second = h.start("😊", "second");
      await second.prepare(0);
      expect(h.played()).toEqual(["sad", "redirect", "talk", "talk"]);
      second.close();
      await vi.advanceTimersByTimeAsync(1);
      const third = h.start("😊", "third");
      await third.prepare(0);
      expect(h.played()).toEqual(["sad", "redirect", "talk", "talk", "redirect"]);
      third.close();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      h.lifecycle.dispose();
      vi.useRealTimers();
    }
  });

  it("keeps a redirected expression when the last paragraph's structured suggestion selects the same group", async () => {
    const h = speechHarness();
    try {
      const reply = h.start("好 😊\n\n第二句 😢");
      h.bridge.projectHostedAction({
        type: "pet-action-suggested", conversationId: "main", messageId: "user",
        intent: {
          schemaVersion: 1, suiteId: "suite", conversationId: "main", source: "llm-tool-call",
          reason: "assistant-reply", actionToken: "expression-happy",
        },
      }, true);
      await reply.prepare(0);
      await reply.prepare(1);
      expect(h.played()).toEqual(["redirect"]);
      reply.close();
      expect(h.commands.filter(c => c.type === "stop-action-group")).toHaveLength(1);
    } finally {
      h.lifecycle.dispose();
    }
  });

  it("defers parallel work and its end to paragraph boundaries, preserving both leases through long reads", async () => {
    vi.useFakeTimers();
    const h = speechHarness();
    const work = {
      slot: "working", suiteId: "suite", conversationId: "other", messageId: "other-user", turnId: "other-turn",
    } as const;
    try {
      const reply = h.start("第一段。\n\n第二段。\n\n第三段。");
      await reply.prepare(0);
      h.bridge.projectHostedPresence({ ...work, type: "presence-started" });
      await vi.advanceTimersByTimeAsync(PET_PRESENCE_LEASE_TIMEOUT_MS + 10_000);
      await reply.prepare(0, 1);
      expect(h.played()).toEqual(["talk"]);
      await reply.prepare(1, 2);
      expect(h.played()).toEqual(["talk", "work"]);
      h.bridge.projectHostedPresence({ ...work, type: "presence-ended", reason: "completed" });
      await vi.advanceTimersByTimeAsync(PET_PRESENCE_LEASE_TIMEOUT_MS + 10_000);
      expect(h.commands.filter(c => c.type === "stop-action-group").map(c => c.actionGroupId)).toEqual(["talk"]);
      expect(h.commands[h.commands.length - 1]).toMatchObject({ type: "renew-action-group-presence", actionGroupId: "work" });
      await reply.prepare(2, 3);
      expect(h.played()).toEqual(["talk", "work", "talk"]);
      expect(h.commands.filter(c => c.type === "play-action-group").map(c => c.materialId)).toEqual(["A", undefined, "A"]);
      reply.close();
      await vi.advanceTimersByTimeAsync(0);
      expect(h.commands.filter(c => c.type === "stop-action-group").map(c => c.actionGroupId)).toEqual(["talk", "work", "talk"]);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      h.lifecycle.dispose();
      vi.useRealTimers();
    }
  });

  it.each([true, false])("on dismissal restores only still-active work (finished: %s)", async finished => {
    vi.useFakeTimers();
    const h = speechHarness();
    try {
      const reply = h.start("单句。");
      await reply.prepare(0);
      const work = { slot: "working", suiteId: "suite", conversationId: "other", messageId: "user-b" } as const;
      h.bridge.projectHostedPresence({ ...work, type: "presence-started" });
      if (finished) h.bridge.projectHostedPresence({ ...work, type: "presence-ended", reason: "completed" });
      await vi.advanceTimersByTimeAsync(0);
      expect(h.played()).toEqual(["talk"]);
      reply.close();
      await vi.advanceTimersByTimeAsync(0);
      expect(h.played()).toEqual(finished ? ["talk"] : ["talk", "work"]);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      h.lifecycle.dispose();
      vi.useRealTimers();
    }
  });

  it("routes only transport-confirmed quick input actions through the bubble lifecycle", async () => {
    eventListeners.listenToPetChatActionSuggestions.mockImplementation(async (handler: (event: unknown, receipt?: { status: string; sourceWindow?: string }) => void) => {
      eventListeners.actionHandler = handler;
      return () => {};
    });
    eventListeners.listenToPetChatPresenceFeedback.mockImplementation(async (handler: (event: unknown, receipt?: { status: string; sourceWindow?: string }) => void) => {
      eventListeners.presenceHandler = handler;
      return () => {};
    });
    const lifecycle = createPetQuickReplyExpressionLifecycle();
    const onActionSuggested = vi.spyOn(lifecycle, "onActionSuggested");
    const onQuickTurnStarted = vi.spyOn(lifecycle, "onQuickTurnStarted");
    const dispatchRuntimeCommand = vi.fn(async () => undefined);
    const bindings = createTriggerBindings({
      "ai.action.expression-singing": { actionGroupId: "expression-singing", actionToken: "expression-singing" },
    });
    attachPetChatActionRuntimeBridge({
      getAvailableActionTokens: () => ["expression-singing", "feedback-thinking"],
      getActiveSuiteId: () => "suite-1",
      getTriggerBindings: () => bindings,
      dispatchRuntimeCommand,
      quickReplyExpressionLifecycle: lifecycle,
      traceStore: createTraceStore(),
    });
    await vi.waitFor(() => expect(eventListeners.presenceHandler).toBeTypeOf("function"));

    const event = {
      type: "pet-action-suggested",
      conversationId: "conversation-1",
      messageId: "message-1",
      intent: { schemaVersion: 1, conversationId: "conversation-1", suiteId: "suite-1", source: "assistant-emoji", reason: "assistant-reply", actionToken: "expression-singing" },
    };
    eventListeners.actionHandler?.(event, { status: "received", sourceWindow: "pet-quick-input" });
    expect(onActionSuggested).toHaveBeenCalledOnce();
    expect(dispatchRuntimeCommand).not.toHaveBeenCalled();

    eventListeners.actionHandler?.(event, { status: "received", sourceWindow: "pet-chat" });
    await vi.waitFor(() => expect(dispatchRuntimeCommand).toHaveBeenCalledWith({
      type: "play-action-group", actionGroupId: "expression-singing", actionToken: "expression-singing",
    }));
    expect(onActionSuggested).toHaveBeenCalledOnce();

    eventListeners.presenceHandler?.({
      type: "presence-started", slot: "thinking", conversationId: "conversation-1", messageId: "message-2",
    }, { status: "received", sourceWindow: "pet-quick-input" });
    expect(onQuickTurnStarted).toHaveBeenCalledWith({
      suiteId: "suite-1", sessionId: "conversation-1", userMessageId: "message-2",
    });
    lifecycle.dispose();
  });

  it("renews the original main-window lease after bindings change and drops renewal after end", async () => {
    eventListeners.listenToPetChatActionSuggestions.mockResolvedValue(() => {});
    eventListeners.listenToPetChatPresenceFeedback.mockImplementation(async (handler: (event: unknown) => void) => {
      eventListeners.presenceHandler = handler;
      return () => {};
    });
    const bindings = createTriggerBindings();
    const dispatchRuntimeCommand = vi.fn(async () => {});
    const traceStore = createTraceStore();
    let chatStageActive = false;
    attachPetChatActionRuntimeBridge({
      getAvailableActionTokens: () => ["feedback-thinking"],
      getTriggerBindings: () => bindings,
      dispatchRuntimeCommand,
      isChatStageActive: () => chatStageActive,
      traceStore,
    });
    const start = { type: "presence-started", slot: "thinking", conversationId: "conversation-1", messageId: "reply-1" } as const;
    eventListeners.presenceHandler?.(start);
    await vi.waitFor(() => expect(traceStore.listRecent().slice(-1)[0]?.reason).toBe("trigger-bound"));
    bindings["ai.presence.thinking"] = null;
    chatStageActive = true;
    eventListeners.presenceHandler?.({ ...start, type: "presence-renewed" });
    await vi.waitFor(() => expect(dispatchRuntimeCommand).toHaveBeenCalledTimes(2));
    expect(dispatchRuntimeCommand).toHaveBeenLastCalledWith({
      type: "renew-action-group-presence", actionToken: "feedback-thinking", actionGroupId: "feedback-thinking",
      presenceLeaseId: JSON.stringify(["conversation-1", "reply-1", "thinking"]),
    });
    eventListeners.presenceHandler?.({ ...start, type: "presence-ended", reason: "cancelled" });
    await vi.waitFor(() => expect(traceStore.listRecent().slice(-1)[0]?.reason).toBe("presence-ended"));
    eventListeners.presenceHandler?.({ ...start, type: "presence-renewed" });
    await Promise.resolve();
    expect(dispatchRuntimeCommand).toHaveBeenCalledTimes(3);
  });

  it("traces presence listener receipt, adapter dispatch, runtime result, and render snapshot", async () => {
    eventListeners.listenToPetChatActionSuggestions.mockImplementation(async (handler: (event: unknown) => void) => {
      eventListeners.actionHandler = handler;
      return () => {};
    });
    eventListeners.listenToPetChatPresenceFeedback.mockImplementation(async (handler: (event: unknown) => void) => {
      eventListeners.presenceHandler = handler;
      return () => {};
    });
    const traceStore = createTraceStore();
    const dispatchRuntimeCommand = vi.fn(async () => ({
      status: "accepted" as const,
      mode: "feedback-thinking" as const,
      actionToken: "feedback-thinking" as const,
      actionGroupId: "feedback-thinking",
      snapshot: {
        mode: "feedback-thinking" as const,
        visualSlot: "feedback-thinking" as const,
        actionToken: "feedback-thinking" as const,
        actionGroupId: "feedback-thinking",
        appliedActionId: "thinking-bounce",
        assetKey: "feedback-thinking",
        assetSrcKind: "system" as const,
        updatedAt: "2026-06-01T00:00:00.000Z",
      },
    }));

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
        expect.objectContaining({
          traceId: "chat:conversation-1:reply-1",
          sourceWindow: "main",
          step: "runtime-command",
          conversationId: "conversation-1",
          messageId: "reply-1",
          result: "ok",
          payloadSummary: expect.objectContaining({
            status: "accepted",
            mode: "feedback-thinking",
            actionToken: "feedback-thinking",
            actionGroupId: "feedback-thinking",
            snapshotVisualSlot: "feedback-thinking",
          }),
        }),
        expect.objectContaining({
          traceId: "chat:conversation-1:reply-1",
          sourceWindow: "main",
          step: "render-snapshot",
          conversationId: "conversation-1",
          messageId: "reply-1",
          result: "ok",
          payloadSummary: expect.objectContaining({
            mode: "feedback-thinking",
            visualSlot: "feedback-thinking",
            appliedActionId: "thinking-bounce",
            assetKey: "feedback-thinking",
            assetSrcKind: "system",
          }),
        }),
      ]);
    });
    expect(dispatchRuntimeCommand).toHaveBeenCalledWith({
      presenceLeaseId: JSON.stringify(["conversation-1", "reply-1", "thinking"]),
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

  it("does not schedule a delayed thinking stop when the thinking action is unavailable", async () => {
    vi.useFakeTimers();
    eventListeners.listenToPetChatActionSuggestions.mockImplementation(async (handler: (event: unknown) => void) => {
      eventListeners.actionHandler = handler;
      return () => {};
    });
    eventListeners.listenToPetChatPresenceFeedback.mockImplementation(async (handler: (event: unknown) => void) => {
      eventListeners.presenceHandler = handler;
      return () => {};
    });
    const dispatchRuntimeCommand = vi.fn(async () => undefined);
    const traceStore = createTraceStore();

    attachPetChatActionRuntimeBridge({
      getAvailableActionTokens: () => [],
      getTriggerBindings: () => createTriggerBindings(),
      dispatchRuntimeCommand,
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
      expect(traceStore.listRecent().some((event) => event.reason === "action-unavailable")).toBe(true);
    });

    eventListeners.presenceHandler?.({
      type: "presence-ended",
      slot: "thinking",
      conversationId: "conversation-1",
      messageId: "reply-1",
      reason: "first-text-delta",
    });
    await vi.advanceTimersByTimeAsync(PET_CHAT_THINKING_MIN_VISIBLE_MS);

    expect(dispatchRuntimeCommand).not.toHaveBeenCalled();
    expect(traceStore.listRecent().some((event) => event.reason === "min-visible-duration")).toBe(false);
  });

  it("stops thinking presence on presence-ended signals", async () => {
    eventListeners.listenToPetChatActionSuggestions.mockImplementation(async (handler: (event: unknown) => void) => {
      eventListeners.actionHandler = handler;
      return () => {};
    });
    eventListeners.listenToPetChatPresenceFeedback.mockImplementation(async (handler: (event: unknown) => void) => {
      eventListeners.presenceHandler = handler;
      return () => {};
    });
    const traceStore = createTraceStore();
    const dispatchRuntimeCommand = vi.fn(async () => ({
      status: "accepted" as const,
      mode: "idle" as const,
      actionToken: "feedback-thinking" as const,
      actionGroupId: "feedback-thinking",
      snapshot: {
        mode: "idle" as const,
        visualSlot: "idle" as const,
        assetKey: "idle",
        assetSrcKind: "system" as const,
        updatedAt: "2026-06-01T00:00:00.000Z",
      },
    }));

    attachPetChatActionRuntimeBridge({
      getAvailableActionTokens: () => ["feedback-thinking"],
      getTriggerBindings: () => createTriggerBindings(),
      dispatchRuntimeCommand,
      traceStore,
    });

    await vi.waitFor(() => {
      expect(eventListeners.presenceHandler).toBeTypeOf("function");
    });

    eventListeners.presenceHandler?.({
      type: "presence-ended",
      slot: "thinking",
      conversationId: "conversation-1",
      messageId: "reply-1",
      reason: "first-text-delta",
    });

    await vi.waitFor(() => {
      expect(traceStore.listRecent()).toEqual([
        expect.objectContaining({
          step: "event-listen",
          result: "ok",
          payloadSummary: expect.objectContaining({
            eventType: "presence-ended",
            slot: "thinking",
            reason: "first-text-delta",
          }),
        }),
        expect.objectContaining({
          step: "adapter-dispatch",
          result: "ok",
          payloadSummary: expect.objectContaining({
            status: "accepted",
          }),
        }),
        expect.objectContaining({
          step: "runtime-command",
          result: "ok",
          payloadSummary: expect.objectContaining({
            status: "accepted",
            mode: "idle",
            actionToken: "feedback-thinking",
            actionGroupId: "feedback-thinking",
            snapshotVisualSlot: "idle",
          }),
        }),
        expect.objectContaining({
          step: "render-snapshot",
          result: "ok",
          payloadSummary: expect.objectContaining({
            mode: "idle",
            visualSlot: "idle",
            assetKey: "idle",
            assetSrcKind: "system",
          }),
        }),
      ]);
    });
    expect(dispatchRuntimeCommand).toHaveBeenCalledWith({
      presenceLeaseId: JSON.stringify(["conversation-1", "reply-1", "thinking"]),
      type: "stop-action-group",
      actionGroupId: "feedback-thinking",
      actionToken: "feedback-thinking",
    });
  });

  it("keeps main-window thinking presence visible for a minimum duration before stopping", async () => {
    vi.useFakeTimers();
    eventListeners.listenToPetChatActionSuggestions.mockImplementation(async (handler: (event: unknown) => void) => {
      eventListeners.actionHandler = handler;
      return () => {};
    });
    eventListeners.listenToPetChatPresenceFeedback.mockImplementation(async (handler: (event: unknown) => void) => {
      eventListeners.presenceHandler = handler;
      return () => {};
    });
    const traceStore = createTraceStore();
    const dispatchRuntimeCommand = vi.fn(async (command) => {
      if (command.type === "play-action-group") {
        return {
          status: "accepted" as const,
          mode: "feedback-thinking" as const,
          actionToken: "feedback-thinking" as const,
          actionGroupId: "feedback-thinking",
          snapshot: {
            mode: "feedback-thinking" as const,
            visualSlot: "feedback-thinking" as const,
            actionToken: "feedback-thinking" as const,
            actionGroupId: "feedback-thinking",
            assetKey: "feedback-thinking",
            assetSrcKind: "system" as const,
            updatedAt: "2026-06-01T00:00:00.000Z",
          },
        };
      }

      return {
        status: "accepted" as const,
        mode: "idle" as const,
        actionToken: "feedback-thinking" as const,
        actionGroupId: "feedback-thinking",
        snapshot: {
          mode: "idle" as const,
          visualSlot: "idle" as const,
          assetKey: "idle",
          assetSrcKind: "system" as const,
          updatedAt: "2026-06-01T00:00:00.000Z",
        },
      };
    });

    attachPetChatActionRuntimeBridge({
      getAvailableActionTokens: () => ["feedback-thinking"],
      getTriggerBindings: () => createTriggerBindings(),
      dispatchRuntimeCommand,
      traceStore,
    });

    expect(eventListeners.presenceHandler).toBeTypeOf("function");

    eventListeners.presenceHandler?.({
      type: "presence-started",
      slot: "thinking",
      conversationId: "conversation-1",
      messageId: "reply-1",
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(dispatchRuntimeCommand).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(100);
    eventListeners.presenceHandler?.({
      type: "presence-ended",
      slot: "thinking",
      conversationId: "conversation-1",
      messageId: "reply-1",
      reason: "first-text-delta",
    });

    await Promise.resolve();
    expect(traceStore.listRecent().some((event) => event.reason === "min-visible-duration")).toBe(true);
    await vi.advanceTimersByTimeAsync(PET_CHAT_THINKING_MIN_VISIBLE_MS - 101);
    expect(dispatchRuntimeCommand).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(dispatchRuntimeCommand).toHaveBeenCalledTimes(2);
    expect(dispatchRuntimeCommand).toHaveBeenLastCalledWith({
      presenceLeaseId: JSON.stringify(["conversation-1", "reply-1", "thinking"]),
      type: "stop-action-group",
      actionGroupId: "feedback-thinking",
      actionToken: "feedback-thinking",
    });
  });

  it("ignores main-window runtime dispatch while the chat companion stage is active", async () => {
    eventListeners.listenToPetChatActionSuggestions.mockImplementation(async (handler: (event: unknown) => void) => {
      eventListeners.actionHandler = handler;
      return () => {};
    });
    eventListeners.listenToPetChatPresenceFeedback.mockImplementation(async (handler: (event: unknown) => void) => {
      eventListeners.presenceHandler = handler;
      return () => {};
    });
    const traceStore = createTraceStore();
    const dispatchRuntimeCommand = vi.fn(async () => undefined);

    attachPetChatActionRuntimeBridge({
      getAvailableActionTokens: () => ["feedback-thinking"],
      getTriggerBindings: () => createTriggerBindings(),
      dispatchRuntimeCommand,
      isChatStageActive: () => true,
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
          sourceWindow: "main",
          step: "adapter-dispatch",
          result: "ignored",
          reason: "chat-stage-active",
          payloadSummary: expect.objectContaining({
            targetWindow: "pet-chat",
          }),
        }),
      ]);
    });
    expect(dispatchRuntimeCommand).not.toHaveBeenCalled();
  });

  it.each(["pet-chat", "pet-quick-input"])("keeps %s background work scoped to its suite and turn while chat is open", async (sourceWindow) => {
    eventListeners.listenToPetChatActionSuggestions.mockResolvedValue(() => {});
    eventListeners.listenToPetChatPresenceFeedback.mockImplementation(async (handler) => {
      eventListeners.presenceHandler = handler;
      return () => {};
    });
    let activeSuiteId = "suite-a";
    const dispatchRuntimeCommand = vi.fn(async () => undefined);
    attachPetChatActionRuntimeBridge({
      getAvailableActionTokens: () => ["working"],
      getActiveSuiteId: () => activeSuiteId,
      getTriggerBindings: () => createTriggerBindings({
        "ai.presence.working": { actionGroupId: "working", actionToken: "working" },
      }),
      dispatchRuntimeCommand,
      isChatStageActive: () => true,
      traceStore: createTraceStore(),
    });
    const first = { type: "presence-started", slot: "working", suiteId: "suite-a",
      conversationId: "chat", messageId: "message", turnId: "turn-a" };
    const receipt = { status: "received", sourceWindow };
    eventListeners.presenceHandler?.(first, receipt);
    await vi.waitFor(() => expect(dispatchRuntimeCommand).toHaveBeenCalledTimes(1));

    activeSuiteId = "suite-b";
    eventListeners.presenceHandler?.(first, receipt);
    eventListeners.presenceHandler?.({ ...first, suiteId: "suite-b", turnId: "turn-b" }, receipt);
    eventListeners.presenceHandler?.({ ...first, type: "presence-ended", reason: "cancelled" }, receipt);
    await vi.waitFor(() => expect(dispatchRuntimeCommand.mock.calls).toEqual([
      [expect.objectContaining({ type: "play-action-group", presenceLeaseId: '["suite-a","chat","message","turn-a","working"]' })],
      [expect.objectContaining({ type: "play-action-group", presenceLeaseId: '["suite-b","chat","message","turn-b","working"]' })],
      [expect.objectContaining({ type: "stop-action-group", presenceLeaseId: '["suite-a","chat","message","turn-a","working"]' })],
    ]));
  });

  it("traces transport receipts with ack metadata and ignores duplicate envelopes", async () => {
    eventListeners.listenToPetChatActionSuggestions.mockImplementation(async (handler: (event: unknown) => void, _options?: {
      onReceipt?: (receipt: {
        transportId: string;
        sourceWindow: string;
        targetWindow: string;
        eventName: string;
        status: "received" | "duplicate";
        reason?: string;
        payload: unknown;
      }) => void;
    }) => {
      eventListeners.actionHandler = handler;
      return () => {};
    });
    const signal: AiChatPresenceFeedbackSignal = {
      type: "presence-started",
      slot: "thinking",
      conversationId: "conversation-1",
      messageId: "reply-1",
    };
    eventListeners.listenToPetChatPresenceFeedback.mockImplementation(async (handler: (event: unknown) => void, options?: {
      onReceipt?: (receipt: {
        transportId: string;
        sourceWindow: string;
        targetWindow: string;
        eventName: string;
        status: "received" | "duplicate";
        reason?: string;
        payload: unknown;
      }) => void;
    }) => {
      eventListeners.presenceHandler = handler;
      options?.onReceipt?.({
        transportId: "transport-1",
        sourceWindow: "pet-chat",
        targetWindow: "main",
        eventName: "z-pet://chat/presence-feedback",
        status: "received",
        payload: signal,
      });
      handler(signal);
      options?.onReceipt?.({
        transportId: "transport-1",
        sourceWindow: "pet-chat",
        targetWindow: "main",
        eventName: "z-pet://chat/presence-feedback",
        status: "duplicate",
        reason: "duplicate-transport-event",
        payload: signal,
      });
      return () => {};
    });
    const traceStore = createTraceStore();
    const dispatchRuntimeCommand = vi.fn(async () => ({
      status: "accepted" as const,
      mode: "feedback-thinking" as const,
      actionToken: "feedback-thinking" as const,
      actionGroupId: "feedback-thinking",
      snapshot: {
        mode: "feedback-thinking" as const,
        visualSlot: "feedback-thinking" as const,
        actionToken: "feedback-thinking" as const,
        actionGroupId: "feedback-thinking",
        appliedActionId: "thinking-bounce",
        assetKey: "feedback-thinking",
        assetSrcKind: "system" as const,
        updatedAt: "2026-06-01T00:00:00.000Z",
      },
    }));

    attachPetChatActionRuntimeBridge({
      getAvailableActionTokens: () => ["feedback-thinking"],
      getTriggerBindings: () => createTriggerBindings(),
      dispatchRuntimeCommand,
      traceStore,
    });

    await vi.waitFor(() => {
      expect(traceStore.listRecent()).toEqual([
        expect.objectContaining({
          step: "event-listen",
          result: "ok",
          payloadSummary: expect.objectContaining({
            transportId: "transport-1",
            sourceWindow: "pet-chat",
            targetWindow: "main",
            transportStatus: "received",
          }),
        }),
        expect.objectContaining({
          step: "event-listen",
          result: "ignored",
          reason: "duplicate-transport-event",
          payloadSummary: expect.objectContaining({
            transportId: "transport-1",
            transportStatus: "duplicate",
          }),
        }),
        expect.objectContaining({
          step: "adapter-dispatch",
          result: "ok",
        }),
        expect.objectContaining({
          step: "runtime-command",
          result: "ok",
        }),
        expect.objectContaining({
          step: "render-snapshot",
          result: "ok",
        }),
      ]);
    });
    expect(dispatchRuntimeCommand).toHaveBeenCalledTimes(1);
  });

  it("traces ignored runtime command results without exposing asset paths", async () => {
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
      getAvailableActionTokens: () => ["feedback-thinking"],
      getTriggerBindings: () => createTriggerBindings(),
      dispatchRuntimeCommand: async () => ({
        status: "ignored",
        reason: "unavailable-action",
        mode: "idle",
        actionToken: "feedback-thinking",
        actionGroupId: "feedback-thinking",
        snapshot: {
          mode: "idle",
          visualSlot: "idle",
          assetKey: "idle",
          assetSrcKind: "system",
          updatedAt: "2026-06-01T00:00:00.000Z",
        },
      }),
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
          reason: "action-unavailable",
        }),
        expect.objectContaining({
          step: "runtime-command",
          result: "ignored",
          reason: "unavailable-action",
          payloadSummary: expect.objectContaining({
            status: "ignored",
            mode: "idle",
            actionToken: "feedback-thinking",
          }),
        }),
        expect.objectContaining({
          step: "render-snapshot",
          result: "ignored",
          reason: "unavailable-action",
          payloadSummary: expect.objectContaining({
            mode: "idle",
            visualSlot: "idle",
            assetKey: "idle",
            assetSrcKind: "system",
          }),
        }),
      ]);
    });
    expect(JSON.stringify(traceStore.listRecent())).not.toContain("/idle.png");
  });

  it("aggregates concurrent full-chat presence leases, prioritizes working over thinking, and only returns to idle when the last lease ends", async () => {
    eventListeners.listenToPetChatActionSuggestions.mockImplementation(async () => () => {});
    eventListeners.listenToPetChatPresenceFeedback.mockImplementation(async (handler: (event: unknown, receipt?: { status: string; sourceWindow?: string }) => void) => {
      eventListeners.presenceHandler = handler;
      return () => {};
    });
    const dispatchRuntimeCommand = vi.fn(async () => undefined);
    attachPetChatActionRuntimeBridge({
      getAvailableActionTokens: () => ["feedback-thinking", "working"],
      getActiveSuiteId: () => "suite-1",
      getTriggerBindings: () => createTriggerBindings({
        "ai.presence.working": { actionGroupId: "working", actionToken: "working" },
      }),
      dispatchRuntimeCommand,
      isChatStageActive: () => false,
      traceStore: createTraceStore(),
    });
    await vi.waitFor(() => expect(eventListeners.presenceHandler).toBeTypeOf("function"));

    const receipt = { status: "received", sourceWindow: "pet-chat" };
    const sessionAWorking: AiChatPresenceFeedbackSignal = {
      type: "presence-started", slot: "working", suiteId: "suite-1",
      conversationId: "session-a", messageId: "m-a", turnId: "turn-a",
    };
    const sessionBThinking: AiChatPresenceFeedbackSignal = {
      type: "presence-started", slot: "thinking", suiteId: "suite-1",
      conversationId: "session-b", messageId: "m-b", turnId: "turn-b",
    };
    const sessionCWorking: AiChatPresenceFeedbackSignal = {
      type: "presence-started", slot: "working", suiteId: "suite-1",
      conversationId: "session-c", messageId: "m-c", turnId: "turn-c",
    };

    // A starts working -> plays working.
    eventListeners.presenceHandler?.(sessionAWorking, receipt);
    // B starts thinking -> lower priority than working; does NOT overwrite working.
    eventListeners.presenceHandler?.(sessionBThinking, receipt);
    // B ends -> does NOT stop A's working.
    eventListeners.presenceHandler?.({ ...sessionBThinking, type: "presence-ended", reason: "completed" }, receipt);
    // C starts working -> same priority as A; stays on A without flicker.
    eventListeners.presenceHandler?.(sessionCWorking, receipt);
    // A ends -> promotes C's working instead of stopping to idle.
    eventListeners.presenceHandler?.({ ...sessionAWorking, type: "presence-ended", reason: "completed" }, receipt);
    // C ends -> last active lease ends; stops to idle.
    eventListeners.presenceHandler?.({ ...sessionCWorking, type: "presence-ended", reason: "completed" }, receipt);

    await vi.waitFor(() => expect(dispatchRuntimeCommand).toHaveBeenCalledTimes(3));
    expect(dispatchRuntimeCommand.mock.calls).toEqual([
      [expect.objectContaining({ type: "play-action-group", actionToken: "working", presenceLeaseId: '["suite-1","session-a","m-a","turn-a","working"]' })],
      [expect.objectContaining({ type: "play-action-group", actionToken: "working", presenceLeaseId: '["suite-1","session-c","m-c","turn-c","working"]' })],
      [expect.objectContaining({ type: "stop-action-group", actionToken: "working", presenceLeaseId: '["suite-1","session-c","m-c","turn-c","working"]' })],
    ]);
  });

  it("upgrades thinking to working and restores thinking when working ends while another session is still thinking", async () => {
    eventListeners.listenToPetChatActionSuggestions.mockImplementation(async () => () => {});
    eventListeners.listenToPetChatPresenceFeedback.mockImplementation(async (handler: (event: unknown, receipt?: { status: string; sourceWindow?: string }) => void) => {
      eventListeners.presenceHandler = handler;
      return () => {};
    });
    const dispatchRuntimeCommand = vi.fn(async () => undefined);
    attachPetChatActionRuntimeBridge({
      getAvailableActionTokens: () => ["feedback-thinking", "working"],
      getActiveSuiteId: () => "suite-1",
      getTriggerBindings: () => createTriggerBindings({
        "ai.presence.working": { actionGroupId: "working", actionToken: "working" },
      }),
      dispatchRuntimeCommand,
      isChatStageActive: () => false,
      traceStore: createTraceStore(),
    });
    await vi.waitFor(() => expect(eventListeners.presenceHandler).toBeTypeOf("function"));

    const receipt = { status: "received", sourceWindow: "pet-chat" };
    const sessionAThinking: AiChatPresenceFeedbackSignal = {
      type: "presence-started", slot: "thinking", suiteId: "suite-1",
      conversationId: "session-a", messageId: "m-a", turnId: "turn-a",
    };
    const sessionBWorking: AiChatPresenceFeedbackSignal = {
      type: "presence-started", slot: "working", suiteId: "suite-1",
      conversationId: "session-b", messageId: "m-b", turnId: "turn-b",
    };

    eventListeners.presenceHandler?.(sessionAThinking, receipt);
    eventListeners.presenceHandler?.(sessionBWorking, receipt);
    eventListeners.presenceHandler?.({ ...sessionBWorking, type: "presence-ended", reason: "execution-ended" }, receipt);
    eventListeners.presenceHandler?.({ ...sessionAThinking, type: "presence-ended", reason: "completed" }, receipt);

    await vi.waitFor(() => expect(dispatchRuntimeCommand).toHaveBeenCalledTimes(4));
    expect(dispatchRuntimeCommand.mock.calls).toEqual([
      [expect.objectContaining({ type: "play-action-group", actionToken: "feedback-thinking", presenceLeaseId: '["suite-1","session-a","m-a","turn-a","thinking"]' })],
      [expect.objectContaining({ type: "play-action-group", actionToken: "working", presenceLeaseId: '["suite-1","session-b","m-b","turn-b","working"]' })],
      [expect.objectContaining({ type: "play-action-group", actionToken: "feedback-thinking", presenceLeaseId: '["suite-1","session-a","m-a","turn-a","thinking"]' })],
      [expect.objectContaining({ type: "stop-action-group", actionToken: "feedback-thinking", presenceLeaseId: '["suite-1","session-a","m-a","turn-a","thinking"]' })],
    ]);
  });
});
