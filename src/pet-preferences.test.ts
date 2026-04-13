import { describe, expect, it } from 'vitest';
import { DEFAULT_PET_SCALE, MAX_PET_SCALE, loadPetPreferences, savePetPreferences } from './pet-preferences';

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
    expect(loadPetPreferences(createStorageStub())).toEqual({ petScale: DEFAULT_PET_SCALE });
  });

  it('clamps invalid stored values back into the safe range', () => {
    const storage = createStorageStub();
    storage.setItem('z-pet:preferences', JSON.stringify({ petScale: 99 }));

    expect(loadPetPreferences(storage)).toEqual({ petScale: MAX_PET_SCALE });
  });

  it('saves and reloads a valid scale value', () => {
    const storage = createStorageStub();
    savePetPreferences(storage, { petScale: 1.25 });

    expect(loadPetPreferences(storage)).toEqual({ petScale: 1.25 });
  });
});
