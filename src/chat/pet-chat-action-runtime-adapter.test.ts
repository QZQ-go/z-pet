import { describe, expect, it, vi } from "vitest";

import type { PetRuntimeCommand, PetRuntimeTriggerBindings } from "../runtime/pet-runtime-contract";
import type { AiPetActionSuggestedEvent } from "../ai/ai-chat-events";
import {
  dispatchPetChatActionSuggestedToRuntime,
  dispatchPetChatPresenceFeedbackToRuntime,
  dispatchPetChatUserTouchToRuntime,
} from "./pet-chat-action-runtime-adapter";

const expressionEvent: AiPetActionSuggestedEvent = {
  type: "pet-action-suggested",
  conversationId: "conversation-1",
  intent: {
    schemaVersion: 1,
    conversationId: "conversation-1",
    suiteId: "suite-1",
    source: "classifier",
    reason: "assistant-reply",
    actionToken: "expression-singing",
    emotion: "happy",
    intensity: "medium",
    fallbackEmotion: "happy",
    confidence: 0.7,
  },
};

const expressionActionTokens = [
  "expression",
  "expression-singing",
  "expression-crying",
  "expression-angry",
  "expression-happy",
  "expression-sleepy",
  "expression-smug",
  "expression-confused",
] as const;

const availableActionTokens = [
  ...expressionActionTokens,
  "feedback-head-pat",
  "feedback-shy",
  "feedback-thinking",
  "working",
  "free-activity",
] as const;

type TestPlayActionGroupCommand = {
  type: "play-action-group";
  actionToken: string;
  actionGroupId?: string;
} | { type: "request-free-activity" };
type TestStopActionGroupCommand = {
  type: "stop-action-group";
  actionToken: string;
  actionGroupId?: string;
};
type TestPresenceActionGroupCommand =
  | TestPlayActionGroupCommand
  | TestStopActionGroupCommand
  | Extract<PetRuntimeCommand, { type: "renew-action-group-presence" }>;

const defaultRuntimeTriggerBindings: PetRuntimeTriggerBindings = {
  "pet-click.head": {
    actionGroupId: "feedback-head-pat",
    actionToken: "feedback-head-pat",
  },
  "pet-click.body": {
    actionGroupId: "feedback-shy",
    actionToken: "feedback-shy",
  },
  "context-menu.feedback": {
    actionGroupId: "feedback-phone-call",
    actionToken: "feedback-phone-call",
  },
  "scheduler.free-activity": {
    actionGroupId: "rest-phone",
    actionToken: "free-activity",
    poolActionGroupIds: ["rest-phone", "rest-popsicle"],
  },
  "ai.action.expression": {
    actionGroupId: "expression",
    actionToken: "expression",
  },
  "ai.action.expression-singing": {
    actionGroupId: "expression-singing",
    actionToken: "expression-singing",
  },
  "ai.action.expression-crying": {
    actionGroupId: "expression-crying",
    actionToken: "expression-crying",
  },
  "ai.action.expression-angry": {
    actionGroupId: "expression-angry",
    actionToken: "expression-angry",
  },
  "ai.action.expression-happy": {
    actionGroupId: "expression-happy",
    actionToken: "expression-happy",
  },
  "ai.action.expression-sleepy": {
    actionGroupId: "expression-sleepy",
    actionToken: "expression-sleepy",
  },
  "ai.action.expression-smug": {
    actionGroupId: "expression-smug",
    actionToken: "expression-smug",
  },
  "ai.action.expression-confused": {
    actionGroupId: "expression-confused",
    actionToken: "expression-confused",
  },
  "ai.expression.happy": {
    actionGroupId: "expression-happy",
    actionToken: "expression-happy",
  },
  "ai.expression.shy": {
    actionGroupId: "feedback-shy",
    actionToken: "feedback-shy",
  },
  "ai.presence.thinking": {
    actionGroupId: "feedback-thinking",
    actionToken: "feedback-thinking",
  },
  "ai.presence.working": {
    actionGroupId: "working",
    actionToken: "working",
  },
};

describe("pet chat action runtime adapter", () => {
  it("routes chat companion touch through the pet click trigger binding", async () => {
    const dispatch = vi.fn(
      async (_command: TestPlayActionGroupCommand): Promise<void> => {},
    );

    const result = await dispatchPetChatUserTouchToRuntime(
      {
        type: "user-touch",
        triggerToken: "pet-click.head",
        sourceWindow: "pet-chat",
        targetPresence: "chatDocked",
        conversationId: "conversation-1",
        messageId: "message-1",
      },
      {
        availableActionTokens,
        triggerBindings: defaultRuntimeTriggerBindings,
        dispatchRuntimeCommand: dispatch,
      },
    );

    expect(result).toEqual({
      status: "accepted",
      triggerToken: "pet-click.head",
      actionToken: "feedback-head-pat",
      actionGroupId: "feedback-head-pat",
      reason: "trigger-bound",
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: "play-action-group",
      actionToken: "feedback-head-pat",
      actionGroupId: "feedback-head-pat",
    });
  });

  it("rejects disabled chat companion touch bindings without dispatching runtime commands", async () => {
    const dispatch = vi.fn(
      async (_command: TestPlayActionGroupCommand): Promise<void> => {},
    );

    const result = await dispatchPetChatUserTouchToRuntime(
      {
        type: "user-touch",
        triggerToken: "pet-click.body",
        sourceWindow: "pet-chat",
        targetPresence: "chatDocked",
      },
      {
        availableActionTokens,
        triggerBindings: {
          ...defaultRuntimeTriggerBindings,
          "pet-click.body": null,
        },
        dispatchRuntimeCommand: dispatch,
      },
    );

    expect(result).toEqual({
      status: "rejected",
      triggerToken: "pet-click.body",
      reason: "trigger-disabled",
    });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it.each([
    [null, "invalid-intent"],
    ["pet-action-suggested", "invalid-intent"],
    [
      { type: "chat-completed", conversationId: "conversation-1" },
      "invalid-intent",
    ],
    [
      { type: "pet-action-suggested", conversationId: "conversation-1" },
      "invalid-intent",
    ],
    [
      {
        type: "pet-action-suggested",
        conversationId: "conversation-1",
        intent: null,
      },
      "invalid-intent",
    ],
    [
      {
        type: "pet-action-suggested",
        conversationId: "conversation-1",
        intent: {
          ...expressionEvent.intent,
          schemaVersion: 2,
        },
      },
      "unsupported-schema-version",
    ],
  ] as const)(
    "rejects malformed outer event payloads without dispatching runtime commands %#",
    async (event, reason) => {
      const dispatch = vi.fn(
        async (_command: TestPlayActionGroupCommand): Promise<void> => {},
      );

      const result = await dispatchPetChatActionSuggestedToRuntime(event, {
        availableActionTokens,
        dispatchRuntimeCommand: dispatch,
      });

      expect(result).toEqual({
        status: "rejected",
        reason,
      });
      expect(dispatch).not.toHaveBeenCalled();
    },
  );

  it("rejects a stale suite suggestion before dispatching to the active runtime", async () => {
    const dispatch = vi.fn(
      async (_command: TestPlayActionGroupCommand): Promise<void> => {},
    );

    const result = await dispatchPetChatActionSuggestedToRuntime(expressionEvent, {
      activeSuiteId: "suite-2",
      availableActionTokens,
      dispatchRuntimeCommand: dispatch,
    });

    expect(result).toEqual({ status: "rejected", reason: "stale-suite" });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("routes free-activity suggestions to the scheduler without choosing a group id", async () => {
    const dispatch = vi.fn(
      async (_command: TestPlayActionGroupCommand): Promise<void> => {},
    );
    const event: AiPetActionSuggestedEvent = {
      ...expressionEvent,
      intent: { ...expressionEvent.intent, actionToken: "free-activity" },
    };

    const result = await dispatchPetChatActionSuggestedToRuntime(event, {
      availableActionTokens,
      triggerBindings: defaultRuntimeTriggerBindings,
      dispatchRuntimeCommand: dispatch,
    });

    expect(result).toEqual({
      status: "accepted",
      actionToken: "free-activity",
      reason: "allowlisted-action",
    });
    expect(dispatch).toHaveBeenCalledWith({ type: "request-free-activity" });
  });

  it("reports a scheduler rejection as unavailable without consuming the AI action", async () => {
    const dispatch = vi.fn(async () => ({
      status: "ignored" as const,
      reason: "unavailable-action" as const,
      mode: "idle" as const,
      snapshot: {
        mode: "idle" as const,
        visualSlot: "idle" as const,
        updatedAt: "2026-11-04T00:00:00.000Z",
      },
    }));
    const event: AiPetActionSuggestedEvent = {
      ...expressionEvent,
      intent: { ...expressionEvent.intent, actionToken: "free-activity" },
    };

    const result = await dispatchPetChatActionSuggestedToRuntime(event, {
      availableActionTokens,
      triggerBindings: defaultRuntimeTriggerBindings,
      dispatchRuntimeCommand: dispatch,
    });

    expect(result).toEqual({ status: "rejected", reason: "action-unavailable" });
    expect(dispatch).toHaveBeenCalledWith({ type: "request-free-activity" });
  });

  it.each(expressionActionTokens)(
    "dispatches accepted chat %s action suggestions to the runtime command boundary",
    async (actionToken) => {
      const dispatch = vi.fn(
        async (_command: TestPlayActionGroupCommand): Promise<void> => {},
      );
      const event: AiPetActionSuggestedEvent = {
        ...expressionEvent,
        intent: {
          ...expressionEvent.intent,
          actionToken,
        },
      };

      const result = await dispatchPetChatActionSuggestedToRuntime(event, {
        availableActionTokens,
        dispatchRuntimeCommand: dispatch,
      });

      expect(result).toEqual({
        status: "accepted",
        actionToken,
        reason: "allowlisted-action",
      });
      expect(dispatch).toHaveBeenCalledWith({
        type: "play-action-group",
        actionToken,
      });
    },
  );

  it("routes thinking presence through the suite trigger binding without emoji cooldown", async () => {
    const dispatch = vi.fn(
      async (_command: TestPresenceActionGroupCommand): Promise<void> => {},
    );
    let lastAssistantEmojiActionAtMs: number | undefined = 1_000;

    const result = await dispatchPetChatPresenceFeedbackToRuntime(
      {
        type: "presence-started",
        slot: "thinking",
        conversationId: "conversation-1",
        messageId: "reply-1",
      },
      {
        availableActionTokens,
        triggerBindings: defaultRuntimeTriggerBindings,
        dispatchRuntimeCommand: dispatch,
      },
    );

    expect(result).toEqual({
      status: "accepted",
      slot: "thinking",
      reason: "trigger-bound",
    });
    expect(dispatch).toHaveBeenCalledWith({
      presenceLeaseId: JSON.stringify(["conversation-1", "reply-1", "thinking"]),
      type: "play-action-group",
      actionGroupId: "feedback-thinking",
      actionToken: "feedback-thinking",
    });
    expect(lastAssistantEmojiActionAtMs).toBe(1_000);
  });

  it("stops the bound thinking action group when thinking presence ends", async () => {
    const dispatch = vi.fn(
      async (_command: TestPresenceActionGroupCommand): Promise<void> => {},
    );

    const result = await dispatchPetChatPresenceFeedbackToRuntime(
      {
        type: "presence-ended",
        slot: "thinking",
        conversationId: "conversation-1",
        messageId: "reply-1",
        reason: "first-text-delta",
      },
      {
        availableActionTokens,
        triggerBindings: defaultRuntimeTriggerBindings,
        dispatchRuntimeCommand: dispatch,
      },
    );

    expect(result).toEqual({
      status: "accepted",
      slot: "thinking",
      reason: "presence-ended",
    });
    expect(dispatch).toHaveBeenCalledWith({
      presenceLeaseId: JSON.stringify(["conversation-1", "reply-1", "thinking"]),
      type: "stop-action-group",
      actionGroupId: "feedback-thinking",
      actionToken: "feedback-thinking",
    });
  });

  it("plays and stops working through its dedicated trigger binding", async () => {
    const dispatch = vi.fn(
      async (_command: TestPresenceActionGroupCommand): Promise<void> => {},
    );

    await dispatchPetChatPresenceFeedbackToRuntime(
      {
        type: "presence-started",
        slot: "working",
        conversationId: "conversation-1",
        messageId: "reply-1",
      },
      {
        availableActionTokens,
        triggerBindings: defaultRuntimeTriggerBindings,
        dispatchRuntimeCommand: dispatch,
      },
    );
    await dispatchPetChatPresenceFeedbackToRuntime(
      {
        type: "presence-ended",
        slot: "working",
        conversationId: "conversation-1",
        messageId: "reply-1",
        reason: "execution-ended",
      },
      {
        availableActionTokens,
        triggerBindings: defaultRuntimeTriggerBindings,
        dispatchRuntimeCommand: dispatch,
      },
    );

    expect(dispatch).toHaveBeenNthCalledWith(1, {
      presenceLeaseId: JSON.stringify(["conversation-1", "reply-1", "working"]),
      type: "play-action-group",
      actionToken: "working",
      actionGroupId: "working",
    });
    expect(dispatch).toHaveBeenNthCalledWith(2, {
      presenceLeaseId: JSON.stringify(["conversation-1", "reply-1", "working"]),
      type: "stop-action-group",
      actionToken: "working",
      actionGroupId: "working",
    });
  });

  it("stops the captured start binding after the suite binding changes", async () => {
    const dispatch = vi.fn(
      async (_command: TestPresenceActionGroupCommand): Promise<void> => {},
    );
    let capturedTarget: { actionToken: "working"; actionGroupId: string } | undefined;

    await dispatchPetChatPresenceFeedbackToRuntime(
      {
        type: "presence-started",
        slot: "working",
        conversationId: "conversation-1",
        messageId: "reply-1",
      },
      {
        availableActionTokens,
        triggerBindings: defaultRuntimeTriggerBindings,
        onPresenceStarted(target) {
          capturedTarget = target as typeof capturedTarget;
        },
        dispatchRuntimeCommand: dispatch,
      },
    );
    await dispatchPetChatPresenceFeedbackToRuntime(
      {
        type: "presence-ended",
        slot: "working",
        conversationId: "conversation-1",
        messageId: "reply-1",
        reason: "cancelled",
      },
      {
        availableActionTokens: [],
        triggerBindings: { ...defaultRuntimeTriggerBindings, "ai.presence.working": null },
        presenceEndTarget: capturedTarget,
        dispatchRuntimeCommand: dispatch,
      },
    );

    expect(dispatch).toHaveBeenLastCalledWith({
      presenceLeaseId: JSON.stringify(["conversation-1", "reply-1", "working"]),
      type: "stop-action-group",
      actionToken: "working",
      actionGroupId: "working",
    });
  });

  it("respects disabled thinking presence trigger bindings", async () => {
    const dispatch = vi.fn(
      async (_command: TestPresenceActionGroupCommand): Promise<void> => {},
    );

    const result = await dispatchPetChatPresenceFeedbackToRuntime(
      {
        type: "presence-started",
        slot: "thinking",
        conversationId: "conversation-1",
        messageId: "reply-1",
      },
      {
        availableActionTokens,
        triggerBindings: {
          ...defaultRuntimeTriggerBindings,
          "ai.presence.thinking": null,
        },
        dispatchRuntimeCommand: dispatch,
      },
    );

    expect(result).toEqual({
      status: "rejected",
      reason: "trigger-disabled",
    });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("respects disabled working presence trigger bindings", async () => {
    const dispatch = vi.fn(
      async (_command: TestPresenceActionGroupCommand): Promise<void> => {},
    );

    const result = await dispatchPetChatPresenceFeedbackToRuntime(
      {
        type: "presence-started",
        slot: "working",
        conversationId: "conversation-1",
        messageId: "reply-1",
      },
      {
        availableActionTokens,
        triggerBindings: {
          ...defaultRuntimeTriggerBindings,
          "ai.presence.working": null,
        },
        dispatchRuntimeCommand: dispatch,
      },
    );

    expect(result).toEqual({ status: "rejected", reason: "trigger-disabled" });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("ignores thinking presence when the bound action group is unavailable", async () => {
    const dispatch = vi.fn(
      async (_command: TestPresenceActionGroupCommand): Promise<void> => {},
    );

    const result = await dispatchPetChatPresenceFeedbackToRuntime(
      {
        type: "presence-started",
        slot: "thinking",
        conversationId: "conversation-1",
        messageId: "reply-1",
      },
      {
        availableActionTokens: availableActionTokens.filter(
          (actionToken) => actionToken !== "feedback-thinking",
        ),
        triggerBindings: defaultRuntimeTriggerBindings,
        dispatchRuntimeCommand: dispatch,
      },
    );

    expect(result).toEqual({
      status: "rejected",
      reason: "action-unavailable",
    });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it.each([
    ["happy", "expression-happy"],
    ["sleepy", "expression-sleepy"],
  ] as const)("plays the preferred visible runtime action for an emotion-only %s suggestion", async (emotion, actionToken) => {
    const dispatch = vi.fn(
      async (_command: TestPlayActionGroupCommand): Promise<void> => {},
    );
    const event: AiPetActionSuggestedEvent = {
      ...expressionEvent,
      intent: {
        ...expressionEvent.intent,
        actionToken: undefined,
        emotion,
        fallbackEmotion: emotion,
      },
    };

    const result = await dispatchPetChatActionSuggestedToRuntime(event, {
      availableActionTokens: expressionActionTokens,
      dispatchRuntimeCommand: dispatch,
    });

    expect(result).toEqual({
      status: "fallback-emotion",
      emotion,
      reason: "emotion-only-intent",
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: "play-action-group",
      actionToken,
    });
  });

  it("routes AI happy expression suggestions through suite trigger bindings", async () => {
    const dispatch = vi.fn(
      async (_command: TestPlayActionGroupCommand): Promise<void> => {},
    );
    const event: AiPetActionSuggestedEvent = {
      ...expressionEvent,
      intent: {
        ...expressionEvent.intent,
        actionToken: "expression-happy",
        emotion: "happy",
        fallbackEmotion: "happy",
      },
    };

    const result = await dispatchPetChatActionSuggestedToRuntime(event, {
      availableActionTokens: [...expressionActionTokens, "feedback-head-pat"],
      triggerBindings: {
        ...defaultRuntimeTriggerBindings,
        "ai.action.expression-happy": {
          actionGroupId: "feedback-head-pat",
          actionToken: "feedback-head-pat",
        },
      },
      dispatchRuntimeCommand: dispatch,
    });

    expect(result.status).toBe("accepted");
    expect(dispatch).toHaveBeenCalledWith({
      type: "play-action-group",
      actionGroupId: "feedback-head-pat",
      actionToken: "feedback-head-pat",
    });
  });

  it("throttles assistant emoji action suggestions without blocking other sources", async () => {
    const dispatch = vi.fn(
      async (_command: TestPlayActionGroupCommand): Promise<void> => {},
    );
    let nowMs = 1_000;
    let lastAssistantEmojiActionAtMs: number | undefined;
    const assistantEmojiEvent: AiPetActionSuggestedEvent = {
      ...expressionEvent,
      intent: {
        ...expressionEvent.intent,
        source: "assistant-emoji",
        actionToken: "expression-happy",
        emotion: "happy",
        fallbackEmotion: "happy",
      },
    };
    const cooldownOptions = {
      availableActionTokens: expressionActionTokens,
      assistantEmojiCooldownMs: 3_000,
      getNowMs: () => nowMs,
      getLastAssistantEmojiActionAtMs: () => lastAssistantEmojiActionAtMs,
      setLastAssistantEmojiActionAtMs: (value: number) => {
        lastAssistantEmojiActionAtMs = value;
      },
      dispatchRuntimeCommand: dispatch,
    };

    await expect(
      dispatchPetChatActionSuggestedToRuntime(assistantEmojiEvent, cooldownOptions),
    ).resolves.toEqual({
      status: "accepted",
      actionToken: "expression-happy",
      reason: "allowlisted-action",
    });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(lastAssistantEmojiActionAtMs).toBe(1_000);

    nowMs = 2_000;
    await expect(
      dispatchPetChatActionSuggestedToRuntime(assistantEmojiEvent, cooldownOptions),
    ).resolves.toEqual({
      status: "rejected",
      reason: "cooldown-active",
    });
    expect(dispatch).toHaveBeenCalledTimes(1);

    await expect(
      dispatchPetChatActionSuggestedToRuntime(
        {
          ...expressionEvent,
          intent: {
            ...expressionEvent.intent,
            source: "llm-tool-call",
            actionToken: "expression-happy",
            emotion: "happy",
            fallbackEmotion: "happy",
          },
        },
        cooldownOptions,
      ),
    ).resolves.toMatchObject({
      status: "accepted",
      actionToken: "expression-happy",
    });
    expect(dispatch).toHaveBeenCalledTimes(2);

    nowMs = 4_100;
    await expect(
      dispatchPetChatActionSuggestedToRuntime(assistantEmojiEvent, cooldownOptions),
    ).resolves.toMatchObject({
      status: "accepted",
      actionToken: "expression-happy",
    });
    expect(dispatch).toHaveBeenCalledTimes(3);
    expect(lastAssistantEmojiActionAtMs).toBe(4_100);
  });

  it("routes explicit AI expression action suggestions through suite trigger bindings", async () => {
    const dispatch = vi.fn(
      async (_command: TestPlayActionGroupCommand): Promise<void> => {},
    );

    const result = await dispatchPetChatActionSuggestedToRuntime(
      expressionEvent,
      {
        availableActionTokens: [...expressionActionTokens, "feedback-head-pat"],
        triggerBindings: {
          ...defaultRuntimeTriggerBindings,
          "ai.action.expression-singing": {
            actionGroupId: "feedback-head-pat",
            actionToken: "feedback-head-pat",
          },
        },
        presenceLeaseId: "quick-reply-expression:message-1",
        dispatchRuntimeCommand: dispatch,
      },
    );

    expect(result.status).toBe("accepted");
    expect(dispatch).toHaveBeenCalledWith({
      type: "play-action-group",
      actionGroupId: "feedback-head-pat",
      actionToken: "feedback-head-pat",
      presenceLeaseId: "quick-reply-expression:message-1",
    });
  });

  it("treats a null AI emotion trigger binding as no runtime response", async () => {
    const dispatch = vi.fn(
      async (_command: TestPlayActionGroupCommand): Promise<void> => {},
    );
    const event: AiPetActionSuggestedEvent = {
      ...expressionEvent,
      intent: {
        ...expressionEvent.intent,
        actionToken: undefined,
        emotion: "happy",
        fallbackEmotion: "happy",
      },
    };

    const result = await dispatchPetChatActionSuggestedToRuntime(event, {
      availableActionTokens: expressionActionTokens,
      triggerBindings: {
        ...defaultRuntimeTriggerBindings,
        "ai.expression.happy": null,
      },
      dispatchRuntimeCommand: dispatch,
    });

    expect(result).toEqual({
      status: "fallback-emotion",
      emotion: "happy",
      reason: "emotion-only-intent",
    });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("treats a null explicit AI action trigger binding as no runtime response", async () => {
    const dispatch = vi.fn(
      async (_command: TestPlayActionGroupCommand): Promise<void> => {},
    );
    const event: AiPetActionSuggestedEvent = {
      ...expressionEvent,
      intent: {
        ...expressionEvent.intent,
        actionToken: "expression-sleepy",
        emotion: "sleepy",
        fallbackEmotion: "sleepy",
      },
    };

    const result = await dispatchPetChatActionSuggestedToRuntime(event, {
      availableActionTokens: expressionActionTokens,
      triggerBindings: {
        ...defaultRuntimeTriggerBindings,
        "ai.action.expression-sleepy": null,
      },
      dispatchRuntimeCommand: dispatch,
    });

    expect(result).toEqual({
      status: "accepted",
      actionToken: "expression-sleepy",
      reason: "allowlisted-action",
    });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("falls back unavailable chat action suggestions to a visible runtime action group", async () => {
    const dispatch = vi.fn(
      async (_command: TestPlayActionGroupCommand): Promise<void> => {},
    );
    const event: AiPetActionSuggestedEvent = {
      ...expressionEvent,
      intent: {
        ...expressionEvent.intent,
        actionToken: "expression-angry",
        emotion: "happy",
        fallbackEmotion: "happy",
      },
    };

    const result = await dispatchPetChatActionSuggestedToRuntime(event, {
      availableActionTokens: ["expression"],
      dispatchRuntimeCommand: dispatch,
    });

    expect(result).toEqual({
      status: "fallback-emotion",
      emotion: "happy",
      reason: "action-unavailable",
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: "play-action-group",
      actionToken: "expression",
    });
  });

  it("falls back unavailable bound AI expression actions when projected trigger bindings are null", async () => {
    const dispatch = vi.fn(
      async (_command: TestPlayActionGroupCommand): Promise<void> => {},
    );
    const event: AiPetActionSuggestedEvent = {
      ...expressionEvent,
      intent: {
        ...expressionEvent.intent,
        source: "assistant-emoji",
        actionToken: "expression-happy",
        emotion: "happy",
        fallbackEmotion: "happy",
      },
    };

    const result = await dispatchPetChatActionSuggestedToRuntime(event, {
      availableActionTokens: ["expression"],
      triggerBindings: {
        ...defaultRuntimeTriggerBindings,
        "ai.expression.happy": null,
      },
      dispatchRuntimeCommand: dispatch,
    });

    expect(result).toEqual({
      status: "fallback-emotion",
      emotion: "happy",
      reason: "action-unavailable",
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: "play-action-group",
      actionToken: "expression",
    });
  });

  it("does not dispatch fallback emotion commands when no visible fallback action token is available", async () => {
    const dispatch = vi.fn(
      async (_command: TestPlayActionGroupCommand): Promise<void> => {},
    );
    const event: AiPetActionSuggestedEvent = {
      ...expressionEvent,
      intent: {
        ...expressionEvent.intent,
        actionToken: undefined,
        emotion: "sleepy",
        fallbackEmotion: "sleepy",
      },
    };

    const result = await dispatchPetChatActionSuggestedToRuntime(event, {
      availableActionTokens: ["expression"],
      dispatchRuntimeCommand: dispatch,
    });

    expect(result).toEqual({
      status: "fallback-emotion",
      emotion: "sleepy",
      reason: "emotion-only-intent",
    });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("does not dispatch runtime commands for rejected chat action suggestions", async () => {
    const dispatch = vi.fn(
      async (_command: TestPlayActionGroupCommand): Promise<void> => {},
    );

    const result = await dispatchPetChatActionSuggestedToRuntime(
      {
        ...expressionEvent,
        intent: {
          ...expressionEvent.intent,
          actionToken: "tauri:move-window",
        },
      },
      {
        availableActionTokens: ["expression-singing"],
        dispatchRuntimeCommand: dispatch,
      },
    );

    expect(result).toEqual({
      status: "rejected",
      reason: "unknown-action-token",
    });
    expect(dispatch).not.toHaveBeenCalled();
  });
});
