import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DIVIDER_PERCENT,
  DEFAULT_PET_SCALE,
  MAX_DIVIDER_PERCENT,
  MAX_PET_SCALE,
  loadPetPreferences,
  savePetPreferences,
} from './pet-preferences';
import { DEFAULT_PET_REST_CONFIG } from './pet-runtime-contract';

function createStorageStub(): Storage {
  const map = new Map<string, string>();

  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe('pet-preferences', () => {
  it('returns the default scale when storage is empty', () => {
    expect(loadPetPreferences(createStorageStub())).toEqual({
      petScale: DEFAULT_PET_SCALE,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      dividerPercent: DEFAULT_DIVIDER_PERCENT,
    });
  });

  it('clamps invalid stored values back into the safe range', () => {
    const storage = createStorageStub();
    storage.setItem('z-pet:preferences', JSON.stringify({
      petScale: 99,
      dividerPercent: 999,
      restConfig: {
        idleRestDelayMs: 999_999,
        restDurationMs: 100,
      },
      appearanceSources: {
        idle: '/custom-idle.png',
        unknown: '/ignored.png',
      },
    }));

    expect(loadPetPreferences(storage)).toEqual({
      petScale: MAX_PET_SCALE,
      restConfig: {
        idleRestDelayMs: 60_000,
        idleRestDelayJitterMs: DEFAULT_PET_REST_CONFIG.idleRestDelayJitterMs,
        restDurationMs: 2_000,
        restDurationJitterMs: DEFAULT_PET_REST_CONFIG.restDurationJitterMs,
      },
      appearanceSources: {
        idle: '/custom-idle.png',
      },
      dividerPercent: MAX_DIVIDER_PERCENT,
    });
  });

  it('saves and reloads a valid divider percentage', () => {
    const storage = createStorageStub();
    savePetPreferences(storage, {
      petScale: 1.25,
      restConfig: {
        ...DEFAULT_PET_REST_CONFIG,
        idleRestDelayMs: 12_000,
        restDurationMs: 4_500,
      },
      appearanceSources: {
        working: 'data:image/png;base64,abc',
      },
      dividerPercent: 35,
    });

    expect(loadPetPreferences(storage)).toEqual({
      petScale: 1.25,
      restConfig: {
        idleRestDelayMs: 12_000,
        idleRestDelayJitterMs: DEFAULT_PET_REST_CONFIG.idleRestDelayJitterMs,
        restDurationMs: 4_500,
        restDurationJitterMs: DEFAULT_PET_REST_CONFIG.restDurationJitterMs,
      },
      appearanceSources: {
        working: 'data:image/png;base64,abc',
      },
      dividerPercent: 35,
    });
  });
});
