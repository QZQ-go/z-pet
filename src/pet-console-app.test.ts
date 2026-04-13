// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultPetAppearanceConfig } from './pet-appearance';
import { mountPetConsoleApp } from './pet-console-app';
import { DEFAULT_PET_REST_CONFIG, } from './pet-runtime-contract';
import { loadPetPreferences, savePetPreferences } from './pet-preferences';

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

function createTestAppearance() {
  return createDefaultPetAppearanceConfig({
    idle: '/idle.webp',
    working: '/working.webp',
    'rest-phone': '/rest-phone.webp',
    'rest-tiptoe': '/rest-tiptoe.webp',
  });
}

describe('pet-console-app', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders the console with persisted metrics and previews', () => {
    const root = document.createElement('div');
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1.5,
      restConfig: {
        ...DEFAULT_PET_REST_CONFIG,
        idleRestDelayMs: 12_000,
        restDurationMs: 4_500,
      },
      appearanceSources: {
        idle: 'data:image/png;base64,idle',
      },
    });

    mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    expect(root.textContent).toContain('Control Console');
    expect(root.querySelector('[data-console-metric="scale"]')?.textContent).toBe('1.50x');
    expect(root.querySelector('[data-console-metric="idle-rest-delay"]')?.textContent).toBe('12s');
    expect(root.querySelector<HTMLImageElement>('[data-settings-preview="idle"]')?.getAttribute('src')).toBe('data:image/png;base64,idle');
  });

  it('persists runtime timing changes through the console sliders', () => {
    const root = document.createElement('div');
    const storage = createStorageStub();

    mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    const idleRestDelayInput = root.querySelector<HTMLInputElement>('[data-setting="idle-rest-delay"]');
    const restDurationInput = root.querySelector<HTMLInputElement>('[data-setting="rest-duration"]');

    if (!idleRestDelayInput || !restDurationInput) {
      throw new Error('Expected console sliders to mount');
    }

    idleRestDelayInput.value = '5000';
    idleRestDelayInput.dispatchEvent(new Event('input', { bubbles: true }));
    restDurationInput.value = '2500';
    restDurationInput.dispatchEvent(new Event('input', { bubbles: true }));

    expect(loadPetPreferences(storage).restConfig).toMatchObject({
      idleRestDelayMs: 5000,
      restDurationMs: 2500,
    });
  });

  it('imports a custom asset and updates the preview', async () => {
    const root = document.createElement('div');
    const storage = createStorageStub();

    class MockFileReader {
      result: string | ArrayBuffer | null = null;
      private listeners = new Map<string, Array<() => void>>();

      addEventListener(type: string, listener: () => void): void {
        const existing = this.listeners.get(type) ?? [];
        existing.push(listener);
        this.listeners.set(type, existing);
      }

      readAsDataURL(): void {
        this.result = 'data:image/png;base64,console-idle';
        for (const listener of this.listeners.get('load') ?? []) {
          listener();
        }
      }
    }

    vi.stubGlobal('FileReader', MockFileReader);

    mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    const input = root.querySelector<HTMLInputElement>('[data-settings-input="idle"]');

    if (!input) {
      throw new Error('Expected asset input to mount');
    }

    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [new File(['pet'], 'idle.png', { type: 'image/png' })],
    });

    input.dispatchEvent(new Event('change', { bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();

    expect(loadPetPreferences(storage).appearanceSources.idle).toBe('data:image/png;base64,console-idle');
    expect(root.querySelector<HTMLImageElement>('[data-settings-preview="idle"]')?.getAttribute('src')).toBe('data:image/png;base64,console-idle');
    expect(root.querySelector('[data-console-metric="override-count"]')?.textContent).toBe('1');
  });
});
