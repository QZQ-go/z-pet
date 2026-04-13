import {
  DEFAULT_PET_REST_CONFIG,
  type PetRuntimeRestConfig,
} from './pet-runtime-contract';
import type { PetVisualSlot } from './pet-appearance';

export interface PetPreferences {
  petScale: number;
  restConfig: PetRuntimeRestConfig;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
}

export const DEFAULT_PET_SCALE = 1;
export const MIN_PET_SCALE = 0.5;
export const MAX_PET_SCALE = 2;
export const MIN_IDLE_REST_DELAY_MS = 5_000;
export const MAX_IDLE_REST_DELAY_MS = 60_000;
export const MIN_REST_DURATION_MS = 2_000;
export const MAX_REST_DURATION_MS = 20_000;

export const PREFERENCES_KEY = 'z-pet:preferences';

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

export function clampIdleRestDelayMs(value: unknown): number {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return DEFAULT_PET_REST_CONFIG.idleRestDelayMs;
  }

  return Math.min(MAX_IDLE_REST_DELAY_MS, Math.max(MIN_IDLE_REST_DELAY_MS, Math.round(value)));
}

export function clampRestDurationMs(value: unknown): number {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return DEFAULT_PET_REST_CONFIG.restDurationMs;
  }

  return Math.min(MAX_REST_DURATION_MS, Math.max(MIN_REST_DURATION_MS, Math.round(value)));
}

export function sanitizeRestConfig(value: unknown): PetRuntimeRestConfig {
  const parsed = typeof value === 'object' && value !== null
    ? value as Partial<PetRuntimeRestConfig>
    : {};

  return {
    idleRestDelayMs: clampIdleRestDelayMs(parsed.idleRestDelayMs),
    idleRestDelayJitterMs: DEFAULT_PET_REST_CONFIG.idleRestDelayJitterMs,
    restDurationMs: clampRestDurationMs(parsed.restDurationMs),
    restDurationJitterMs: DEFAULT_PET_REST_CONFIG.restDurationJitterMs,
  };
}

export function sanitizeAppearanceSources(value: unknown): Partial<Record<PetVisualSlot, string>> {
  if (typeof value !== 'object' || value === null) {
    return {};
  }

  const candidate = value as Partial<Record<PetVisualSlot, unknown>>;
  const supportedSlots: PetVisualSlot[] = ['idle', 'working', 'rest-phone', 'rest-tiptoe'];

  return supportedSlots.reduce<Partial<Record<PetVisualSlot, string>>>((sources, slot) => {
    const source = candidate[slot];

    if (typeof source === 'string' && source.length > 0) {
      sources[slot] = source;
    }

    return sources;
  }, {});
}

export function loadPetPreferences(storage: Pick<Storage, 'getItem'>): PetPreferences {
  const rawValue = storage.getItem(PREFERENCES_KEY);

  if (!rawValue) {
    return {
      petScale: DEFAULT_PET_SCALE,
      restConfig: { ...DEFAULT_PET_REST_CONFIG },
      appearanceSources: {},
    };
  }

  try {
    const parsed = JSON.parse(rawValue) as {
      petScale?: unknown;
      restConfig?: unknown;
      idleRestDelayMs?: unknown;
      restDurationMs?: unknown;
      appearanceSources?: unknown;
    };

    return {
      petScale: clampPetScale(parsed.petScale),
      restConfig: sanitizeRestConfig(
        parsed.restConfig ?? {
          idleRestDelayMs: parsed.idleRestDelayMs,
          restDurationMs: parsed.restDurationMs,
        },
      ),
      appearanceSources: sanitizeAppearanceSources(parsed.appearanceSources),
    };
  } catch {
    return {
      petScale: DEFAULT_PET_SCALE,
      restConfig: { ...DEFAULT_PET_REST_CONFIG },
      appearanceSources: {},
    };
  }
}

export function savePetPreferences(
  storage: Pick<Storage, 'setItem'>,
  preferences: PetPreferences,
): void {
  try {
    storage.setItem(PREFERENCES_KEY, JSON.stringify({
      petScale: clampPetScale(preferences.petScale),
      restConfig: sanitizeRestConfig(preferences.restConfig),
      appearanceSources: sanitizeAppearanceSources(preferences.appearanceSources),
    }));
  } catch {
    // Persisting preferences is best-effort; runtime state should still update.
  }
}
