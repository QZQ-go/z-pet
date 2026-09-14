export const PET_TRIGGER_TOKENS = [
  "pet-click.head",
  "pet-click.body",
  "context-menu.feedback",
  "scheduler.free-activity",
  "ai.action.expression",
  "ai.action.expression-singing",
  "ai.action.expression-crying",
  "ai.action.expression-angry",
  "ai.action.expression-happy",
  "ai.action.expression-sleepy",
  "ai.action.expression-smug",
  "ai.action.expression-confused",
  "ai.expression.happy",
  "ai.expression.shy",
  "ai.presence.thinking",
  "ai.presence.working",
] as const;

export type PetTriggerToken = (typeof PET_TRIGGER_TOKENS)[number];

export type PetTriggerBindings = Record<
  Exclude<PetTriggerToken, "ai.presence.working">,
  string | null
> & Partial<Record<"ai.presence.working", string | null>>;

export const SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID =
  "scheduler.free-activity.pool";

export const DEFAULT_PET_TRIGGER_BINDINGS: PetTriggerBindings = {
  "pet-click.head": "feedback-head-pat",
  "pet-click.body": "feedback-shy",
  "context-menu.feedback": "feedback-phone-call",
  "scheduler.free-activity": SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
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
