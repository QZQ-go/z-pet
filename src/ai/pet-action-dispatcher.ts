import type {
  AiPetEmotion,
  AiPetEmotionIntensity,
  PetActionIntent,
  PetActionInterruptPolicy,
  PetActionIntentReason,
  PetActionIntentSource,
} from './ai-chat-events';
import type { PetMode } from '../runtime/pet-state';

export const PET_ACTION_DISPATCHER_ACTION_TOKENS = [
  'feedback-head-pat',
  'feedback-shy',
  'rest-phone',
  'rest-tiptoe',
  'rest-popsicle',
  'rest-looking',
  'expression',
  'expression-singing',
  'expression-crying',
  'expression-angry',
  'expression-happy',
  'expression-sleepy',
  'expression-smug',
  'expression-confused',
] as const satisfies readonly PetMode[];

export type PetActionDispatcherActionToken = (typeof PET_ACTION_DISPATCHER_ACTION_TOKENS)[number];

export type PetActionDispatchResult =
  | { status: 'accepted'; actionToken: PetActionDispatcherActionToken; reason: 'allowlisted-action' }
  | { status: 'fallback-emotion'; emotion: AiPetEmotion; reason: 'action-unavailable' | 'emotion-only-intent' }
  | {
      status: 'rejected';
      reason:
        | 'invalid-intent'
        | 'unsupported-schema-version'
        | 'unknown-action-token'
        | 'missing-action-and-emotion'
        | 'cooldown-active';
    };

export interface PetActionDispatcherOptions {
  availableActionTokens?: readonly string[];
  onActionAccepted?: (actionToken: PetActionDispatcherActionToken, intent: PetActionIntent) => void;
  onFallbackEmotion?: (emotion: AiPetEmotion, intent: PetActionIntent) => void;
}

const PET_ACTION_DISPATCHER_ACTION_TOKEN_SET: ReadonlySet<string> = new Set(PET_ACTION_DISPATCHER_ACTION_TOKENS);
const PET_ACTION_DISPATCHER_SOURCE_SET: ReadonlySet<string> = new Set([
  'llm-tool-call',
  'assistant-emoji',
  'structured-output',
  'classifier',
  'mcp',
  'local-rule',
]);
const PET_ACTION_DISPATCHER_REASON_SET: ReadonlySet<string> = new Set([
  'user-message',
  'assistant-reply',
  'provider-error',
  'external-agent',
  'local-context',
]);
const PET_ACTION_DISPATCHER_EMOTION_SET: ReadonlySet<string> = new Set([
  'happy',
  'sad',
  'shy',
  'confused',
  'sleepy',
  'neutral',
]);
const PET_ACTION_DISPATCHER_INTENSITY_SET: ReadonlySet<string> = new Set(['low', 'medium', 'high']);
const PET_ACTION_DISPATCHER_INTERRUPT_POLICY_SET: ReadonlySet<string> = new Set([
  'never',
  'if-idle',
  'if-lower-priority',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isPetActionDispatcherActionToken(value: unknown): value is PetActionDispatcherActionToken {
  return typeof value === 'string' && PET_ACTION_DISPATCHER_ACTION_TOKEN_SET.has(value);
}

function isAiPetEmotion(value: unknown): value is AiPetEmotion {
  return typeof value === 'string' && PET_ACTION_DISPATCHER_EMOTION_SET.has(value);
}

function isPetActionIntentSource(value: unknown): value is PetActionIntentSource {
  return typeof value === 'string' && PET_ACTION_DISPATCHER_SOURCE_SET.has(value);
}

function isPetActionIntentReason(value: unknown): value is PetActionIntentReason {
  return typeof value === 'string' && PET_ACTION_DISPATCHER_REASON_SET.has(value);
}

function isAiPetEmotionIntensity(value: unknown): value is AiPetEmotionIntensity {
  return typeof value === 'string' && PET_ACTION_DISPATCHER_INTENSITY_SET.has(value);
}

function isPetActionInterruptPolicy(value: unknown): value is PetActionInterruptPolicy {
  return typeof value === 'string' && PET_ACTION_DISPATCHER_INTERRUPT_POLICY_SET.has(value);
}

function isOptionalFiniteNonNegativeNumber(value: unknown): value is number | undefined {
  return value === undefined || (typeof value === 'number' && Number.isFinite(value) && value >= 0);
}

function isOptionalConfidence(value: unknown): value is number | undefined {
  return value === undefined || (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1);
}

function normalizeOptionalActionToken(value: unknown): PetActionDispatcherActionToken | undefined | null {
  if (value === undefined) {
    return undefined;
  }

  return isPetActionDispatcherActionToken(value) ? value : null;
}

function normalizeOptionalEmotion(value: unknown): AiPetEmotion | undefined | null {
  if (value === undefined) {
    return undefined;
  }

  return isAiPetEmotion(value) ? value : null;
}

function normalizeOptionalIntensity(value: unknown): AiPetEmotionIntensity | undefined | null {
  if (value === undefined) {
    return undefined;
  }

  return isAiPetEmotionIntensity(value) ? value : null;
}

function normalizeOptionalInterruptPolicy(value: unknown): PetActionInterruptPolicy | undefined | null {
  if (value === undefined) {
    return undefined;
  }

  return isPetActionInterruptPolicy(value) ? value : null;
}

function createCanonicalPetActionIntent(value: Record<string, unknown>): PetActionIntent | null {
  if (
    value.schemaVersion !== 1
    || typeof value.conversationId !== 'string'
    || typeof value.suiteId !== 'string'
    || !isPetActionIntentSource(value.source)
    || !isPetActionIntentReason(value.reason)
  ) {
    return null;
  }

  const actionToken = normalizeOptionalActionToken(value.actionToken);
  const emotion = normalizeOptionalEmotion(value.emotion);
  const intensity = normalizeOptionalIntensity(value.intensity);
  const interruptPolicy = normalizeOptionalInterruptPolicy(value.interruptPolicy);
  const fallbackEmotion = normalizeOptionalEmotion(value.fallbackEmotion);

  if (
    actionToken === null
    || emotion === null
    || intensity === null
    || interruptPolicy === null
    || fallbackEmotion === null
    || !isOptionalFiniteNonNegativeNumber(value.durationHintMs)
    || !isOptionalConfidence(value.confidence)
  ) {
    return null;
  }

  const canonicalIntent: PetActionIntent = {
    schemaVersion: 1,
    conversationId: value.conversationId,
    suiteId: value.suiteId,
    source: value.source,
    reason: value.reason,
  };

  if (actionToken !== undefined) {
    canonicalIntent.actionToken = actionToken;
  }
  if (emotion !== undefined) {
    canonicalIntent.emotion = emotion;
  }
  if (intensity !== undefined) {
    canonicalIntent.intensity = intensity;
  }
  if (typeof value.durationHintMs === 'number') {
    canonicalIntent.durationHintMs = value.durationHintMs;
  }
  if (interruptPolicy !== undefined) {
    canonicalIntent.interruptPolicy = interruptPolicy;
  }
  if (fallbackEmotion !== undefined) {
    canonicalIntent.fallbackEmotion = fallbackEmotion;
  }
  if (typeof value.confidence === 'number') {
    canonicalIntent.confidence = value.confidence;
  }

  return canonicalIntent;
}

function getFallbackEmotion(intent: PetActionIntent): AiPetEmotion | undefined {
  if (isAiPetEmotion(intent.fallbackEmotion)) {
    return intent.fallbackEmotion;
  }

  if (isAiPetEmotion(intent.emotion)) {
    return intent.emotion;
  }

  return undefined;
}

export function dispatchPetActionIntent(
  intent: unknown,
  options: PetActionDispatcherOptions = {},
): PetActionDispatchResult {
  if (!isRecord(intent)) {
    return { status: 'rejected', reason: 'invalid-intent' };
  }

  if (intent.schemaVersion !== 1) {
    return { status: 'rejected', reason: 'unsupported-schema-version' };
  }

  if (typeof intent.actionToken === 'string' && !isPetActionDispatcherActionToken(intent.actionToken)) {
    return { status: 'rejected', reason: 'unknown-action-token' };
  }

  const canonicalIntent = createCanonicalPetActionIntent(intent);
  if (!canonicalIntent) {
    return { status: 'rejected', reason: 'invalid-intent' };
  }

  if (canonicalIntent.actionToken) {
    const actionToken = canonicalIntent.actionToken;
    if (!isPetActionDispatcherActionToken(actionToken)) {
      return { status: 'rejected', reason: 'unknown-action-token' };
    }

    const availableActionTokens = new Set(options.availableActionTokens ?? PET_ACTION_DISPATCHER_ACTION_TOKENS);
    if (availableActionTokens.has(actionToken)) {
      options.onActionAccepted?.(actionToken, canonicalIntent);
      return { status: 'accepted', actionToken, reason: 'allowlisted-action' };
    }

    const fallbackEmotion = getFallbackEmotion(canonicalIntent);
    if (fallbackEmotion) {
      options.onFallbackEmotion?.(fallbackEmotion, canonicalIntent);
      return { status: 'fallback-emotion', emotion: fallbackEmotion, reason: 'action-unavailable' };
    }

    return { status: 'rejected', reason: 'missing-action-and-emotion' };
  }

  const fallbackEmotion = getFallbackEmotion(canonicalIntent);
  if (fallbackEmotion) {
    options.onFallbackEmotion?.(fallbackEmotion, canonicalIntent);
    return { status: 'fallback-emotion', emotion: fallbackEmotion, reason: 'emotion-only-intent' };
  }

  return { status: 'rejected', reason: 'missing-action-and-emotion' };
}
