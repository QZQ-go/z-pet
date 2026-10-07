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
import { PET_ACTION_DEFAULT_TRIGGER_BINDINGS } from './pet-action-capability-registry';

export type PetTriggerBindings = Record<
  Exclude<PetTriggerToken, "ai.presence.working">,
  string | null
> & Partial<Record<"ai.presence.working", string | null>>;

export const SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID =
  "scheduler.free-activity.pool";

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
