import { DEFAULT_PET_TOUCH_BOUNCE_PREFERENCES, type PetTouchBouncePreferences } from '../runtime/pet-runtime-contract';

export const PET_TOUCH_BOUNCE_STRENGTH = {
  min: 25,
  max: 200,
  step: 5,
  defaultValue: DEFAULT_PET_TOUCH_BOUNCE_PREFERENCES.strengthPercent,
} as const;

export const PET_TOUCH_BOUNCE_DURATION = {
  min: 140,
  max: 460,
  step: 10,
  defaultValue: DEFAULT_PET_TOUCH_BOUNCE_PREFERENCES.durationMs,
} as const;

type StoredTouchBouncePreferences = {
  touchBounceStrengthPercent?: unknown;
  touchBounceDurationMs?: unknown;
};

export type PetTouchBounceSettingsPatch = Partial<{
  touchBounceStrengthPercent: number;
  touchBounceDurationMs: number;
}>;

function resolveValue(value: unknown, setting: { min: number; max: number; step: number; defaultValue: number }): number {
  return typeof value === 'number' && value >= setting.min && value <= setting.max
    && (value - setting.min) % setting.step === 0
    ? value
    : setting.defaultValue;
}

export function resolvePetTouchBouncePreferences(preferences: StoredTouchBouncePreferences): PetTouchBouncePreferences {
  return {
    strengthPercent: resolveValue(preferences.touchBounceStrengthPercent, PET_TOUCH_BOUNCE_STRENGTH),
    durationMs: resolveValue(preferences.touchBounceDurationMs, PET_TOUCH_BOUNCE_DURATION),
  };
}

export function sanitizeStoredPetTouchBouncePreferences(preferences: StoredTouchBouncePreferences) {
  const { strengthPercent, durationMs } = resolvePetTouchBouncePreferences(preferences);
  return { touchBounceStrengthPercent: strengthPercent, touchBounceDurationMs: durationMs };
}
