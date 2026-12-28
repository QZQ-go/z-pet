export {
  PET_TRIGGER_SEMANTICS,
  PET_TRIGGER_SEMANTICS_BY_TOKEN,
  PET_TRIGGER_TOKENS,
  type PetTriggerSemantic,
  type PetTriggerSourceKey,
  type PetTriggerToken,
} from './pet-trigger-semantics';
import {
  PET_TRIGGER_TOKENS,
  type PetTriggerToken,
} from './pet-trigger-semantics';

type OptionalPetTriggerToken = "ai.presence.working" | "pet-hover";

export type PetTriggerBindings = Record<
  Exclude<PetTriggerToken, OptionalPetTriggerToken>,
  string | null
> & Partial<Record<OptionalPetTriggerToken, string | null>>;

export const SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID =
  "scheduler.free-activity.pool";

/**
 * Default route targets live beside the capability vocabulary so runtime
 * fallback resolution does not grow a second hand-written trigger table.
 */
export const PET_ACTION_DEFAULT_TRIGGER_BINDINGS: Readonly<
  Record<PetTriggerToken, string | null>
> = {
  "pet-click.head": "feedback-head-pat",
  "pet-click.body": "feedback-shy",
  "context-menu.feedback": "feedback-phone-call",
  "pet-hover": null,
  "scheduler.free-activity": "scheduler.free-activity.pool",
  "ai.action.expression": "expression",
  "ai.action.expression-singing": "expression-singing",
  "ai.action.expression-crying": "expression-crying",
  "ai.action.expression-angry": "expression-angry",
  "ai.action.expression-happy": "expression-happy",
  "ai.action.expression-sleepy": "expression-sleepy",
  "ai.action.expression-smug": "expression-smug",
  "ai.action.expression-confused": "expression-confused",
  "ai.expression.happy": "expression-happy",
  "ai.expression.shy": "feedback-shy",
  "ai.presence.thinking": "feedback-thinking",
  "ai.presence.working": "working",
};

export const DEFAULT_PET_TRIGGER_BINDINGS: PetTriggerBindings = {
  ...PET_ACTION_DEFAULT_TRIGGER_BINDINGS,
};

export function clonePetTriggerBindings(
  bindings: PetTriggerBindings,
): PetTriggerBindings {
  return { ...bindings };
}

function isSafeActionGroupId(value: string): boolean {
  const normalizedValue = value.trim();

  return (
    normalizedValue.length > 0 &&
    normalizedValue.length <= 128 &&
    !normalizedValue.includes("://") &&
    !normalizedValue.includes("..") &&
    /^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(normalizedValue)
  );
}

export function sanitizePetTriggerBindings(
  value: unknown,
  fallback: PetTriggerBindings = DEFAULT_PET_TRIGGER_BINDINGS,
): PetTriggerBindings {
  const candidate =
    typeof value === "object" && value !== null
      ? (value as Partial<Record<PetTriggerToken, unknown>>)
      : {};

  return PET_TRIGGER_TOKENS.reduce<PetTriggerBindings>((bindings, token) => {
    const actionGroupId = candidate[token];

    if (actionGroupId === null) {
      bindings[token] = null;
      return bindings;
    }

    if (
      typeof actionGroupId === "string" &&
      isSafeActionGroupId(actionGroupId)
    ) {
      bindings[token] = actionGroupId.trim();
      return bindings;
    }

    bindings[token] = fallback[token] ?? DEFAULT_PET_TRIGGER_BINDINGS[token] ?? null;
    return bindings;
  }, {} as PetTriggerBindings);
}
