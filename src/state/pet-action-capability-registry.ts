import type { AiPetEmotion } from "../ai/ai-chat-events";
import {
  PET_TRIGGER_TOKENS,
  type PetTriggerToken,
} from "./pet-trigger-semantics";

/** Canonical trigger input shared by route projection and runtime adapters. */
export const PET_ACTION_TRIGGER_TOKENS = PET_TRIGGER_TOKENS;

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

/**
 * The application side vocabulary for actions that an AI suggestion may ask
 * for.  This is the single domain input used by the dispatcher, tool schema,
 * emoji adapter and runtime chat bridge.  Suite routes still decide whether a
 * token is currently enabled and which action group it reaches.
 */
export const PET_ACTION_CAPABILITY_DEFINITIONS = [
  { token: "feedback-head-pat", label: "摸头反应", triggerToken: null },
  { token: "feedback-shy", label: "害羞反应", triggerToken: "ai.expression.shy" },
  { token: "rest-phone", label: "玩手机休息动作", triggerToken: null },
  { token: "rest-tiptoe", label: "踮脚休息动作", triggerToken: null },
  { token: "rest-popsicle", label: "吃冰棍休息动作", triggerToken: null },
  { token: "rest-looking", label: "张望休息动作", triggerToken: null },
  { token: "expression", label: "星星眼表情", triggerToken: "ai.action.expression" },
  { token: "expression-singing", label: "唱歌表情", triggerToken: "ai.action.expression-singing" },
  { token: "expression-crying", label: "大哭表情", triggerToken: "ai.action.expression-crying" },
  { token: "expression-angry", label: "生气表情", triggerToken: "ai.action.expression-angry" },
  { token: "expression-happy", label: "开心表情", triggerToken: "ai.action.expression-happy" },
  { token: "expression-sleepy", label: "困倦表情", triggerToken: "ai.action.expression-sleepy" },
  { token: "expression-smug", label: "得意表情", triggerToken: "ai.action.expression-smug" },
  { token: "expression-confused", label: "疑惑表情", triggerToken: "ai.action.expression-confused" },
] as const satisfies readonly {
  token: string;
  label: string;
  triggerToken: Extract<PetTriggerToken, `ai.action.${string}` | "ai.expression.shy"> | null;
}[];

export type PetActionCapability = (typeof PET_ACTION_CAPABILITY_DEFINITIONS)[number];
export type PetActionCapabilityToken = PetActionCapability["token"];

export const PET_ACTION_CAPABILITY_TOKENS: readonly PetActionCapabilityToken[] =
  PET_ACTION_CAPABILITY_DEFINITIONS.map(({ token }) => token);

const PET_ACTION_CAPABILITY_BY_TOKEN = new Map<PetActionCapabilityToken, PetActionCapability>(
  PET_ACTION_CAPABILITY_DEFINITIONS.map((definition) => [definition.token, definition]),
);

export function isPetActionCapabilityToken(value: unknown): value is PetActionCapabilityToken {
  return typeof value === "string" && PET_ACTION_CAPABILITY_BY_TOKEN.has(value as PetActionCapabilityToken);
}

export function getPetActionCapability(
  token: string,
): PetActionCapability | undefined {
  return PET_ACTION_CAPABILITY_BY_TOKEN.get(token as PetActionCapabilityToken);
}

export function getPetActionCapabilityLabel(token: string | undefined): string | undefined {
  return token ? getPetActionCapability(token)?.label : undefined;
}

export function resolvePetActionCapabilityTriggerToken(
  token: PetActionCapabilityToken,
): Extract<PetTriggerToken, `ai.action.${string}` | "ai.expression.shy"> | null {
  return getPetActionCapability(token)?.triggerToken ?? null;
}

/** Stable fallback order used by both structured action dispatch and emoji feedback. */
export const PET_ACTION_FALLBACK_TOKENS_BY_EMOTION: Readonly<
  Record<AiPetEmotion, readonly PetActionCapabilityToken[]>
> = {
  happy: ["expression-happy", "expression", "expression-singing"],
  sad: ["expression-crying", "expression"],
  shy: ["feedback-shy", "expression"],
  confused: ["expression-confused", "expression", "expression-angry"],
  sleepy: ["expression-sleepy", "rest-looking", "rest-phone"],
  neutral: ["expression"],
};

export type PetActionCapabilityDiagnosticCode =
  | "malformed-route"
  | "idle-target"
  | "missing-action-group"
  | "inactive-action-group"
  | "empty-pool"
  | "unknown-action-token";

export interface PetActionCapabilityRouteDiagnostic {
  token: PetActionCapabilityToken;
  routeId?: string;
  status: "available" | "degraded" | "unavailable";
  reason?: Exclude<PetActionCapabilityDiagnosticCode, "unknown-action-token">;
  skippedActionGroupIds?: readonly string[];
}

/**
 * Compile route diagnostics into a capability lookup.  Keeping this tiny
 * compiler beside the vocabulary gives AI consumers a safe, read-only view
 * without letting route state or arbitrary strings cross the runtime boundary.
 */
export function compilePetActionCapabilityRegistry(
  diagnostics: readonly PetActionCapabilityRouteDiagnostic[] = [],
): ReadonlyMap<PetActionCapabilityToken, PetActionCapabilityRouteDiagnostic> {
  const compiled = new Map<PetActionCapabilityToken, PetActionCapabilityRouteDiagnostic>();
  for (const diagnostic of diagnostics) {
    if (isPetActionCapabilityToken(diagnostic.token)) {
      compiled.set(diagnostic.token, { ...diagnostic });
    }
  }
  return compiled;
}
