// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultPetAppearanceConfig } from './pet-appearance';
import { mountPetConsoleApp } from './pet-console-app';
import { loadPetPreferences, savePetPreferences } from './pet-preferences';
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

function createTestAppearance() {
  return createDefaultPetAppearanceConfig({
    idle: '/idle.webp',
    working: '/working.webp',
    'rest-phone': '/rest-phone.webp',
    'rest-tiptoe': '/rest-tiptoe.webp',
    'rest-popsicle': '/rest-popsicle.webp',
    'rest-looking': '/rest-looking.webp',
    'feedback-head-pat': '/feedback-head-pat.webp',
    'feedback-shy': '/feedback-shy.webp',
    'feedback-phone-call': '/feedback-phone-call.webp',
  });
}

describe('pet-console-app', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders a summary-first overview with lightweight navigation and keeps divider access in the advanced section', () => {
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
      dividerPercent: 50,
    });

    mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

		const navItems = Array.from(root.querySelectorAll<HTMLElement>('[data-console-nav]'));

		expect(navItems).toHaveLength(4);
		expect(
			navItems.map((item) => item.querySelector('[data-console-nav-label]')?.textContent?.trim()),
		).toEqual(['概览', '图片管理', '节奏控制', '高级设置']);
		expect(root.querySelector('[data-console-nav="overview"]')?.getAttribute('aria-current')).toBe('page');
		expect(root.querySelector('[data-console-panel="overview"]')).not.toBeNull();
		expect(root.querySelector('[data-console-panel="assets"]')).toBeNull();
		expect(root.querySelector('[data-console-panel="parameters"]')).toBeNull();
		expect(root.querySelector('[data-console-panel="divider"]')).toBeNull();
		expect(root.querySelector('[data-console-summary="hero"]')).not.toBeNull();
		expect(root.querySelectorAll('[data-console-summary-row]')).toHaveLength(4);
		expect(root.querySelector('[data-console-overview-grid]')).toBeNull();
		expect(root.textContent).toContain('Control Panel');
	});

	it('opens the intended panel when clicking an overview summary row', () => {
		const root = document.createElement('div');
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const assetsSummaryRow = root.querySelector<HTMLElement>(
			'[data-console-summary-row][data-console-target="assets"]',
		);

		if (!assetsSummaryRow) {
			throw new Error('Expected overview summary row for assets to mount');
		}

		assetsSummaryRow.click();

		expect(root.querySelector('[data-console-nav="assets"]')?.getAttribute('aria-current')).toBe('page');
		expect(root.querySelector('[data-console-panel="assets"]')).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
	});

	it('shows rhythm controls first and keeps advanced actions inside collapsed details', () => {
		const root = document.createElement('div');
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="parameters"]')?.click();

		const panel = root.querySelector<HTMLElement>('[data-console-panel="parameters"]');
		const primaryControls = root.querySelector<HTMLElement>('[data-console-primary-controls="parameters"]');
		const summary = root.querySelector<HTMLElement>('[data-console-summary="parameters"]');

		expect(panel).not.toBeNull();
		expect(primaryControls).not.toBeNull();
		expect(summary).not.toBeNull();

		if (!summary || !primaryControls) {
			throw new Error('Expected parameter summary and primary controls to mount');
		}

		expect(summary.compareDocumentPosition(primaryControls) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

		const advanced = root.querySelector<HTMLDetailsElement>('[data-console-advanced="parameters"]');
		const resetAllAction = root.querySelector<HTMLElement>('[data-action="reset-all"]');

		expect(advanced).not.toBeNull();
		expect(advanced?.open).toBe(false);
		expect(advanced?.querySelector('summary')).not.toBeNull();
		expect(resetAllAction).not.toBeNull();
		expect(advanced?.contains(resetAllAction as Node)).toBe(true);
	});

  it('switches to parameter management and renders the persisted runtime metrics and sliders', () => {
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
      dividerPercent: 50,
    });

    mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    root.querySelector<HTMLElement>('[data-console-nav="parameters"]')?.click();

    expect(root.querySelector('[data-console-nav="parameters"]')?.getAttribute('aria-current')).toBe('page');
    expect(root.querySelector('[data-console-panel="parameters"]')).not.toBeNull();
    expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
    expect(root.querySelector('[data-console-metric="scale"]')?.textContent).toBe('1.50x');
    expect(root.querySelector('[data-console-metric="idle-rest-delay"]')?.textContent).toBe('12s');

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

  it('keeps the active parameter section after a slider-driven rerender', () => {
    const root = document.createElement('div');
    const storage = createStorageStub();

    mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    root.querySelector<HTMLElement>('[data-console-nav="parameters"]')?.click();

    const idleRestDelayInput = root.querySelector<HTMLInputElement>('[data-setting="idle-rest-delay"]');

    if (!idleRestDelayInput) {
      throw new Error('Expected idle rest delay slider to mount');
    }

    idleRestDelayInput.value = '5000';
    idleRestDelayInput.dispatchEvent(new Event('input', { bubbles: true }));

    expect(root.querySelector('[data-console-nav="parameters"]')?.getAttribute('aria-current')).toBe('page');
    expect(root.querySelector('[data-console-panel="parameters"]')).not.toBeNull();
    expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
    expect(root.querySelector('[data-setting="idle-rest-delay"]')).not.toBeNull();
  });

	it('reset-all clears asset overrides and rest config while preserving scale and divider percent', () => {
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
				working: 'data:image/png;base64,working',
			},
			dividerPercent: 35,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="parameters"]')?.click();

		const advanced = root.querySelector<HTMLDetailsElement>('[data-console-advanced="parameters"]');
		const resetAllButton = root.querySelector<HTMLButtonElement>('[data-action="reset-all"]');

		if (!advanced || !resetAllButton) {
			throw new Error('Expected advanced reset controls to mount');
		}

		advanced.open = true;
		resetAllButton.click();

		expect(loadPetPreferences(storage)).toEqual({
			petScale: 1.5,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			dividerPercent: 35,
		});
	});

  it('switches to the divider page and renders the persisted divider preview around the idle asset', () => {
    const root = document.createElement('div');
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      dividerPercent: 35,
    });

    mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    root.querySelector<HTMLElement>('[data-console-nav="divider"]')?.click();

    expect(root.querySelector('[data-console-panel="divider"]')).not.toBeNull();
    expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
		expect(root.querySelector('[data-console-panel-tone="advanced"]')).not.toBeNull();
    expect(root.querySelector<HTMLInputElement>('[data-setting="divider-percent"]')?.value).toBe('35');
    expect(root.querySelector<HTMLElement>('[data-divider-preview]')?.style.getPropertyValue('--divider-percent')).toBe('35');
    expect(root.querySelector<HTMLImageElement>('[data-divider-preview-image]')?.getAttribute('src')).toBe('/idle.webp');
    expect(root.querySelector<HTMLElement>('[data-divider-preview-head]')?.textContent).toContain('Head pat');
    expect(root.querySelector<HTMLElement>('[data-divider-preview-head]')?.textContent).toContain('35%');
    expect(root.querySelector<HTMLOutputElement>('[data-setting-output="divider-head"]')?.textContent).toBe('Head area 35%');
    expect(root.querySelector<HTMLOutputElement>('[data-setting-output="divider-body"]')?.textContent).toBe('Shy area 65%');
  });

  it('persists divider changes, updates the preview, and keeps the divider page active after rerender', () => {
    const root = document.createElement('div');
    const storage = createStorageStub();

    mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    root.querySelector<HTMLElement>('[data-console-nav="divider"]')?.click();

    const input = root.querySelector<HTMLInputElement>('[data-setting="divider-percent"]');

    if (!input) {
      throw new Error('Expected divider slider to mount');
    }

    input.value = '35';
    input.dispatchEvent(new Event('input', { bubbles: true }));

    expect(loadPetPreferences(storage).dividerPercent).toBe(35);
    expect(root.querySelector('[data-console-nav="divider"]')?.getAttribute('aria-current')).toBe('page');
    expect(root.querySelector('[data-console-panel="divider"]')).not.toBeNull();
    expect(root.querySelector<HTMLElement>('[data-divider-preview]')?.style.getPropertyValue('--divider-percent')).toBe('35');
    expect(root.querySelector<HTMLOutputElement>('[data-setting-output="divider-head"]')?.textContent).toBe('Head area 35%');
    expect(root.querySelector<HTMLOutputElement>('[data-setting-output="divider-body"]')?.textContent).toBe('Shy area 65%');
  });

  it('does not replace the active divider slider node while dragging', () => {
    const root = document.createElement('div');
    const storage = createStorageStub();

    mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });

    root.querySelector<HTMLElement>('[data-console-nav="divider"]')?.click();

    const input = root.querySelector<HTMLInputElement>('[data-setting="divider-percent"]');

    if (!input) {
      throw new Error('Expected divider slider to mount');
    }

    input.value = '35';
    input.dispatchEvent(new Event('input', { bubbles: true }));

    expect(root.querySelector('[data-setting="divider-percent"]')).toBe(input);
    expect(root.contains(input)).toBe(true);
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

		root.querySelector<HTMLElement>('[data-console-nav="assets"]')?.click();

		const assetsSummary = root.querySelector<HTMLElement>('[data-console-summary="assets"]');
		const assetGrid = root.querySelector<HTMLElement>('.pet-console-asset-grid');

		expect(assetsSummary).not.toBeNull();
		expect(assetGrid).not.toBeNull();

		if (!assetsSummary || !assetGrid) {
			throw new Error('Expected asset summary and grid to mount');
		}

		expect(assetsSummary.compareDocumentPosition(assetGrid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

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
    expect(root.querySelector('[data-console-nav="assets"]')?.getAttribute('aria-current')).toBe('page');
    expect(root.querySelector('[data-console-panel="assets"]')).not.toBeNull();
    expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
  });
});
