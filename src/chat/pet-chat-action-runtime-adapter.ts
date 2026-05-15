import type { AiPetEmotion } from "../ai/ai-chat-events";
import {
  dispatchPetActionIntent,
  PET_ACTION_DISPATCHER_ACTION_TOKENS,
  type PetActionDispatcherActionToken,
  type PetActionDispatchResult,
} from "../ai/pet-action-dispatcher";
import type {
  PetRuntimeCommand,
  PetRuntimeTriggerBindingTarget,
  PetRuntimeTriggerBindings,
  PetRuntimeTriggerToken,
} from "../runtime/pet-runtime-contract";

type PlayActionGroupCommand = Extract<
  PetRuntimeCommand,
  { type: "play-action-group" }
>;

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
  dispatchRuntimeCommand(command: PlayActionGroupCommand): Promise<void>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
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

export async function dispatchPetChatActionSuggestedToRuntime(
  event: unknown,
  options: DispatchPetChatActionSuggestedToRuntimeOptions,
): Promise<PetActionDispatchResult> {
  let acceptedActionToken: PetActionDispatcherActionToken | undefined;
  const intent = getIntentFromSuggestedEvent(event);
  const result = dispatchPetActionIntent(intent, {
    availableActionTokens: options.availableActionTokens,
    onActionAccepted(actionToken) {
      acceptedActionToken = actionToken;
    },
  });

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
  }

  if (result.status === "fallback-emotion") {
    const triggerBoundTarget = resolveAiTriggerTarget(
      resolveEmotionTriggerToken(result.emotion),
      options,
    );
    const fallbackActionToken =
      triggerBoundTarget === undefined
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
    }
  }

  return result;
}
