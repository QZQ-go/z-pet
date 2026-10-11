/**
 * Suite-owned presentation overrides for the chat companion stage.
 *
 * The profile is a multiplier on top of the automatic chat-stage fit plus
 * normalized offsets, so it stays meaningful when the rail width, window
 * size or device DPR changes. It never stores CSS pixels, window sizes,
 * DPR values, blob URLs or local paths, which keeps it safe to share
 * inside a `.zpet` package.
 */
export interface PetChatStageProfile {
  schemaVersion: 1;
  /** Multiplier applied to the automatic chat-stage fit scale. 1 keeps the auto fit. */
  scaleMultiplier: number;
  /** Extra horizontal shift as a ratio of the chat stage available rect width. */
  offsetX: number;
  /** Extra vertical shift as a ratio of the chat stage available rect height. */
  offsetY: number;
}

export const PET_CHAT_STAGE_PROFILE_SCHEMA_VERSION = 1;

/** Identity profile: keep the automatic fit untouched. */
export const DEFAULT_PET_CHAT_STAGE_PROFILE: PetChatStageProfile = {
  schemaVersion: PET_CHAT_STAGE_PROFILE_SCHEMA_VERSION,
  scaleMultiplier: 1,
  offsetX: 0,
  offsetY: 0,
};

export const PET_CHAT_STAGE_SCALE_MULTIPLIER_MIN = 0.5;
export const PET_CHAT_STAGE_SCALE_MULTIPLIER_MAX = 2;
/** Offsets are clamped to ±100% of the stage available rect. */
export const PET_CHAT_STAGE_OFFSET_RATIO_MAX = 1;

function clampFiniteNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }

  return Math.min(max, Math.max(min, value));
}

/**
 * Sanitize a persisted or imported chat stage profile.
 *
 * Structural mismatches (wrong shape or schema version) reject the whole
 * profile so callers fall back to the identity default. Numeric fields are
 * clamped into the safe range instead of being dropped, because a shareable
 * presentation preference should survive minor authoring mistakes.
 */
export function sanitizePetChatStageProfile(value: unknown): PetChatStageProfile | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }

  const candidate = value as Partial<PetChatStageProfile>;
  if (candidate.schemaVersion !== PET_CHAT_STAGE_PROFILE_SCHEMA_VERSION) {
    return undefined;
  }

  return {
    schemaVersion: PET_CHAT_STAGE_PROFILE_SCHEMA_VERSION,
    scaleMultiplier: clampFiniteNumber(
      candidate.scaleMultiplier,
      PET_CHAT_STAGE_SCALE_MULTIPLIER_MIN,
      PET_CHAT_STAGE_SCALE_MULTIPLIER_MAX,
      DEFAULT_PET_CHAT_STAGE_PROFILE.scaleMultiplier,
    ),
    offsetX: clampFiniteNumber(
      candidate.offsetX,
      -PET_CHAT_STAGE_OFFSET_RATIO_MAX,
      PET_CHAT_STAGE_OFFSET_RATIO_MAX,
      DEFAULT_PET_CHAT_STAGE_PROFILE.offsetX,
    ),
    offsetY: clampFiniteNumber(
      candidate.offsetY,
      -PET_CHAT_STAGE_OFFSET_RATIO_MAX,
      PET_CHAT_STAGE_OFFSET_RATIO_MAX,
      DEFAULT_PET_CHAT_STAGE_PROFILE.offsetY,
    ),
  };
}

export function clonePetChatStageProfile(profile: PetChatStageProfile): PetChatStageProfile {
  return {
    schemaVersion: profile.schemaVersion,
    scaleMultiplier: profile.scaleMultiplier,
    offsetX: profile.offsetX,
    offsetY: profile.offsetY,
  };
}

export function isDefaultPetChatStageProfile(
  profile: PetChatStageProfile | undefined,
): boolean {
  if (!profile) {
    return true;
  }

  return profile.scaleMultiplier === DEFAULT_PET_CHAT_STAGE_PROFILE.scaleMultiplier
    && profile.offsetX === DEFAULT_PET_CHAT_STAGE_PROFILE.offsetX
    && profile.offsetY === DEFAULT_PET_CHAT_STAGE_PROFILE.offsetY;
}

export function arePetChatStageProfilesEqual(
  left: PetChatStageProfile | undefined,
  right: PetChatStageProfile | undefined,
): boolean {
  if (isDefaultPetChatStageProfile(left) && isDefaultPetChatStageProfile(right)) {
    return true;
  }

  if (!left || !right) {
    return false;
  }

  return left.scaleMultiplier === right.scaleMultiplier
    && left.offsetX === right.offsetX
    && left.offsetY === right.offsetY;
}
