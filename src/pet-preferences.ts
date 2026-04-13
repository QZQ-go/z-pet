export interface PetPreferences {
  petScale: number;
}

export const DEFAULT_PET_SCALE = 1;
export const MIN_PET_SCALE = 0.5;
export const MAX_PET_SCALE = 2;

const PREFERENCES_KEY = 'z-pet:preferences';

interface ClampPetScaleOptions {
  max?: number;
}

export function clampPetScale(value: unknown, options: ClampPetScaleOptions = {}): number {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return DEFAULT_PET_SCALE;
  }

  const effectiveMax = typeof options.max === 'number' && Number.isFinite(options.max)
    ? Math.min(MAX_PET_SCALE, Math.max(MIN_PET_SCALE, options.max))
    : MAX_PET_SCALE;

  return Math.min(effectiveMax, Math.max(MIN_PET_SCALE, value));
}

export function loadPetPreferences(storage: Pick<Storage, 'getItem'>): PetPreferences {
  const rawValue = storage.getItem(PREFERENCES_KEY);

  if (!rawValue) {
    return { petScale: DEFAULT_PET_SCALE };
  }

  try {
    const parsed = JSON.parse(rawValue) as { petScale?: unknown };
    return { petScale: clampPetScale(parsed.petScale) };
  } catch {
    return { petScale: DEFAULT_PET_SCALE };
  }
}

export function savePetPreferences(
  storage: Pick<Storage, 'setItem'>,
  preferences: PetPreferences,
): void {
  try {
    storage.setItem(PREFERENCES_KEY, JSON.stringify({ petScale: clampPetScale(preferences.petScale) }));
  } catch {
    // Persisting preferences is best-effort; runtime state should still update.
  }
}
