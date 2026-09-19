import type { AiPetEmotion } from "../ai/ai-chat-events";
import {
  dispatchPetActionIntent,
  PET_ACTION_DISPATCHER_ACTION_TOKENS,
  type PetActionDispatcherActionToken,
  type PetActionDispatchResult,
} from "../ai/pet-action-dispatcher";
import type {
  PetRuntimeCommand,
  PetRuntimeCommandResult,
  PetRuntimeTriggerBindingTarget,
  PetRuntimeTriggerBindings,
  PetRuntimeTriggerToken,
} from "../runtime/pet-runtime-contract";
import type {
  AiChatPresenceFeedbackSignal,
  AiChatPresenceSlot,
} from "./pet-chat-presence-feedback-router";

type PlayActionGroupCommand = Extract<
  PetRuntimeCommand,
  { type: "play-action-group" }
>;
type StopActionGroupCommand = Extract<
  PetRuntimeCommand,
  { type: "stop-action-group" }
>;
type PresenceActionGroupCommand = PlayActionGroupCommand | StopActionGroupCommand
  | Extract<PetRuntimeCommand, { type: "renew-action-group-presence" }>;

const FALLBACK_ACTION_TOKENS_BY_EMOTION: Record<
  AiPetEmotion,
  readonly PetActionDispatcherActionToken[]
> = {
  happy: ["expression-happy", "expression", "expression-singing"],
  sad: ["expression-crying", "expression"],
  shy: ["feedback-shy", "expression"],
  confused: ["expression-confused", "expression", "expression-angry"],
  sleepy: ["expression-sleepy", "rest-looking", "rest-phone"],
  neutral: ["expression"],
};

export interface DispatchPetChatActionSuggestedToRuntimeOptions {
  availableActionTokens?: readonly string[];
  triggerBindings?: PetRuntimeTriggerBindings;
  assistantEmojiCooldownMs?: number;
  getNowMs?: () => number;
  getLastAssistantEmojiActionAtMs?: () => number | undefined;
  setLastAssistantEmojiActionAtMs?: (value: number) => void;
  dispatchRuntimeCommand(
    command: PlayActionGroupCommand,
  ): Promise<void | PetRuntimeCommandResult>;
}

export type PetChatPresenceFeedbackDispatchResult =
  | { status: "accepted"; slot: AiChatPresenceSlot; reason: "trigger-bound" }
  | { status: "accepted"; slot: AiChatPresenceSlot; reason: "presence-ended" }
  | { status: "accepted"; slot: AiChatPresenceSlot; reason: "presence-renewed" }
  | { status: "ignored"; reason: "unsupported-signal" }
  | {
      status: "rejected";
      reason: "trigger-disabled" | "action-unavailable";
    };

export type PetChatUserTouchDispatchResult =
  | {
      status: "accepted";
      triggerToken: "pet-click.head" | "pet-click.body";
      actionToken: PetRuntimeTriggerBindingTarget["actionToken"];
      actionGroupId: string;
      reason: "trigger-bound";
    }
  | { status: "ignored"; reason: "unsupported-signal" }
  | {
      status: "rejected";
      triggerToken: "pet-click.head" | "pet-click.body";
      reason: "trigger-disabled" | "action-unavailable";
    };

export interface DispatchPetChatPresenceFeedbackToRuntimeOptions {
  availableActionTokens?: readonly string[];
  triggerBindings?: PetRuntimeTriggerBindings;
  presenceEndTarget?: PetRuntimeTriggerBindingTarget;
  onPresenceStarted?: (target: PetRuntimeTriggerBindingTarget) => void;
  dispatchRuntimeCommand(
    command: PresenceActionGroupCommand,
  ): Promise<void | PetRuntimeCommandResult>;
}

export interface PetChatUserTouchSignal {
  type: "user-touch";
  triggerToken: "pet-click.head" | "pet-click.body";
  sourceWindow: "pet-chat";
  targetPresence: "chatDocked";
  conversationId?: string;
  messageId?: string;
}

export interface DispatchPetChatUserTouchToRuntimeOptions {
  availableActionTokens?: readonly string[];
  triggerBindings?: PetRuntimeTriggerBindings;
  dispatchRuntimeCommand(
    command: PlayActionGroupCommand,
  ): Promise<void | PetRuntimeCommandResult>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isAiChatPresenceFeedbackSignal(
  value: unknown,
): value is AiChatPresenceFeedbackSignal {
  if (!isRecord(value) || (value.slot !== "thinking" && value.slot !== "working")) {
    return false;
  }

  if (value.type === "presence-started" || value.type === "presence-renewed") {
    return (
      typeof value.conversationId === "string" &&
      typeof value.messageId === "string"
    );
  }

  if (value.type === "presence-ended") {
    return (
      typeof value.conversationId === "string" &&
      (value.messageId === undefined || typeof value.messageId === "string")
    );
  }

  return false;
}

function isPetChatUserTouchSignal(
  value: unknown,
): value is PetChatUserTouchSignal {
  return (
    isRecord(value)
    && value.type === "user-touch"
    && value.sourceWindow === "pet-chat"
    && value.targetPresence === "chatDocked"
    && (value.triggerToken === "pet-click.head" || value.triggerToken === "pet-click.body")
    && (value.conversationId === undefined || typeof value.conversationId === "string")
    && (value.messageId === undefined || typeof value.messageId === "string")
  );
}

function getIntentFromSuggestedEvent(event: unknown): unknown {
  if (!isRecord(event) || event.type !== "pet-action-suggested") {
    return undefined;
  }

  return event.intent;
}

function getIntentEmotion(intent: unknown): AiPetEmotion | undefined {
  if (!isRecord(intent)) {
    return undefined;
  }

  const emotion = intent.fallbackEmotion ?? intent.emotion;

  return typeof emotion === "string" &&
    emotion in FALLBACK_ACTION_TOKENS_BY_EMOTION
    ? (emotion as AiPetEmotion)
    : undefined;
}

function isAssistantEmojiIntent(intent: unknown): boolean {
  return isRecord(intent) && intent.source === "assistant-emoji";
}

function isAssistantEmojiCooldownActive(
  intent: unknown,
  options: Pick<
    DispatchPetChatActionSuggestedToRuntimeOptions,
    "assistantEmojiCooldownMs" | "getLastAssistantEmojiActionAtMs"
  >,
  nowMs: number,
): boolean {
  if (!isAssistantEmojiIntent(intent)) {
    return false;
  }

  const cooldownMs = options.assistantEmojiCooldownMs ?? 0;
  const lastActionAtMs = options.getLastAssistantEmojiActionAtMs?.();

  return (
    cooldownMs > 0
    && typeof lastActionAtMs === "number"
    && Number.isFinite(lastActionAtMs)
    && nowMs - lastActionAtMs < cooldownMs
  );
}

function resolveAcceptedActionTriggerToken(
  actionToken: PetActionDispatcherActionToken,
  intent: unknown,
): PetRuntimeTriggerToken | null {
  if (actionToken === "expression") {
    return "ai.action.expression";
  }

  if (actionToken === "expression-singing") {
    return "ai.action.expression-singing";
  }

  if (actionToken === "expression-crying") {
    return "ai.action.expression-crying";
  }

  if (actionToken === "expression-angry") {
    return "ai.action.expression-angry";
  }

  if (actionToken === "expression-happy") {
    return "ai.action.expression-happy";
  }

  if (actionToken === "expression-sleepy") {
    return "ai.action.expression-sleepy";
  }

  if (actionToken === "expression-smug") {
    return "ai.action.expression-smug";
  }

  if (actionToken === "expression-confused") {
    return "ai.action.expression-confused";
  }

  if (actionToken === "feedback-shy") {
    return "ai.expression.shy";
  }

  const emotion = getIntentEmotion(intent);
  if (emotion === "happy") {
    return "ai.expression.happy";
  }

  if (emotion === "shy") {
    return "ai.expression.shy";
  }

  return null;
}

function resolveAiTriggerTarget(
  triggerToken: PetRuntimeTriggerToken | null,
  options: Pick<
    DispatchPetChatActionSuggestedToRuntimeOptions,
    "availableActionTokens" | "triggerBindings"
  >,
): PetRuntimeTriggerBindingTarget | null | undefined {
  if (!triggerToken || !options.triggerBindings) {
    return undefined;
  }

  const target = options.triggerBindings[triggerToken];

  if (!target) {
    return null;
  }

  const availableActionTokenSet = new Set(
    options.availableActionTokens ?? PET_ACTION_DISPATCHER_ACTION_TOKENS,
  );
  return availableActionTokenSet.has(target.actionToken) ? target : null;
}

function resolveEmotionTriggerToken(
  emotion: AiPetEmotion,
): PetRuntimeTriggerToken | null {
  if (emotion === "happy") {
    return "ai.expression.happy";
  }

  if (emotion === "shy") {
    return "ai.expression.shy";
  }

  return null;
}

function resolveFallbackActionToken(
  emotion: AiPetEmotion,
  availableActionTokens: readonly string[] | undefined,
): PetActionDispatcherActionToken | undefined {
  const availableActionTokenSet = new Set(
    availableActionTokens ?? PET_ACTION_DISPATCHER_ACTION_TOKENS,
  );

  return FALLBACK_ACTION_TOKENS_BY_EMOTION[emotion].find((actionToken) =>
    availableActionTokenSet.has(actionToken),
  );
}

export async function dispatchPetChatUserTouchToRuntime(
  signal: unknown,
  options: DispatchPetChatUserTouchToRuntimeOptions,
): Promise<PetChatUserTouchDispatchResult> {
  if (!isPetChatUserTouchSignal(signal)) {
    return { status: "ignored", reason: "unsupported-signal" };
  }

  const target = options.triggerBindings?.[signal.triggerToken];

  if (!target) {
    return {
      status: "rejected",
      triggerToken: signal.triggerToken,
      reason: "trigger-disabled",
    };
  }

  const availableActionTokenSet = new Set(
    options.availableActionTokens ?? PET_ACTION_DISPATCHER_ACTION_TOKENS,
  );

  if (!availableActionTokenSet.has(target.actionToken)) {
    return {
      status: "rejected",
      triggerToken: signal.triggerToken,
      reason: "action-unavailable",
    };
  }

  await options.dispatchRuntimeCommand({
    type: "play-action-group",
    actionToken: target.actionToken,
    actionGroupId: target.actionGroupId,
  });

  return {
    status: "accepted",
    triggerToken: signal.triggerToken,
    actionToken: target.actionToken,
    actionGroupId: target.actionGroupId,
    reason: "trigger-bound",
  };
}

export async function dispatchPetChatPresenceFeedbackToRuntime(
  signal: unknown,
  options: DispatchPetChatPresenceFeedbackToRuntimeOptions,
): Promise<PetChatPresenceFeedbackDispatchResult> {
  if (!isAiChatPresenceFeedbackSignal(signal)) {
    return { status: "ignored", reason: "unsupported-signal" };
  }

  const triggerToken = signal.slot === "thinking"
    ? "ai.presence.thinking"
    : "ai.presence.working";
  const target = signal.type === "presence-renewed"
    ? options.presenceEndTarget
    : signal.type === "presence-ended" && options.presenceEndTarget
    ? options.presenceEndTarget
    : options.triggerBindings?.[triggerToken];

  if (!target) {
    return { status: "rejected", reason: "trigger-disabled" };
  }

  if (!(signal.type !== "presence-started" && options.presenceEndTarget)) {
    const availableActionTokenSet = new Set(
      options.availableActionTokens ?? PET_ACTION_DISPATCHER_ACTION_TOKENS,
    );

    if (!availableActionTokenSet.has(target.actionToken)) {
      return { status: "rejected", reason: "action-unavailable" };
    }
  }

  const presenceLeaseId = JSON.stringify([signal.conversationId, signal.messageId, signal.slot]);
  if (signal.type === "presence-started") {
    const result = await options.dispatchRuntimeCommand({
      type: "play-action-group",
      actionToken: target.actionToken,
      actionGroupId: target.actionGroupId,
      presenceLeaseId,
    });

    if (result && result.status !== "accepted") {
      return { status: "rejected", reason: "action-unavailable" };
    }

    options.onPresenceStarted?.(target);

    return { status: "accepted", slot: signal.slot, reason: "trigger-bound" };
  }

  await options.dispatchRuntimeCommand({
    type: signal.type === "presence-renewed" ? "renew-action-group-presence" : "stop-action-group",
    actionToken: target.actionToken,
    actionGroupId: target.actionGroupId,
    presenceLeaseId,
  });

  return { status: "accepted", slot: signal.slot, reason: signal.type };
}

export async function dispatchPetChatActionSuggestedToRuntime(
  event: unknown,
  options: DispatchPetChatActionSuggestedToRuntimeOptions,
): Promise<PetActionDispatchResult> {
  let acceptedActionToken: PetActionDispatcherActionToken | undefined;
  const intent = getIntentFromSuggestedEvent(event);
  const nowMs = options.getNowMs?.() ?? Date.now();
  const result = dispatchPetActionIntent(intent, {
    availableActionTokens: options.availableActionTokens,
    onActionAccepted(actionToken) {
      acceptedActionToken = actionToken;
    },
  });

  if (
    (result.status === "accepted" || result.status === "fallback-emotion")
    && isAssistantEmojiCooldownActive(intent, options, nowMs)
  ) {
    return { status: "rejected", reason: "cooldown-active" };
  }

  let didDispatchRuntimeCommand = false;

  if (result.status === "accepted" && acceptedActionToken) {
    const triggerBoundTarget = resolveAiTriggerTarget(
      resolveAcceptedActionTriggerToken(acceptedActionToken, intent),
      options,
    );

    if (triggerBoundTarget === null) {
      return result;
    }

    await options.dispatchRuntimeCommand({
      type: "play-action-group",
      actionToken: triggerBoundTarget?.actionToken ?? acceptedActionToken,
      ...(triggerBoundTarget
        ? { actionGroupId: triggerBoundTarget.actionGroupId }
        : {}),
    });
    didDispatchRuntimeCommand = true;
  }

  if (result.status === "fallback-emotion") {
    const triggerBoundTarget = resolveAiTriggerTarget(
      resolveEmotionTriggerToken(result.emotion),
      options,
    );
    const fallbackActionToken =
      triggerBoundTarget === undefined ||
      (triggerBoundTarget === null && result.reason === "action-unavailable")
        ? resolveFallbackActionToken(
            result.emotion,
            options.availableActionTokens,
          )
        : triggerBoundTarget?.actionToken;

    if (fallbackActionToken) {
      await options.dispatchRuntimeCommand({
        type: "play-action-group",
        actionToken: fallbackActionToken,
        ...(triggerBoundTarget
          ? { actionGroupId: triggerBoundTarget.actionGroupId }
          : {}),
      });
      didDispatchRuntimeCommand = true;
    }
  }

  if (didDispatchRuntimeCommand && isAssistantEmojiIntent(intent)) {
    options.setLastAssistantEmojiActionAtMs?.(nowMs);
  }

  return result;
}
