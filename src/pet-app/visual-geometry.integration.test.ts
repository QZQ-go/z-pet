// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultPetAppearanceConfig } from '../asset-store/pet-appearance';
import type { PetAssetGeometryResolver } from '../asset-store/pet-asset-geometry';
import type { PetVisualGeometry } from '../asset-store/pet-geometry';
import { createHitTesterSpy, seedSandboxPreferences } from './test-helpers';
import { DEFAULT_PET_REST_CONFIG } from '../runtime/pet-runtime-contract';

const loadPetVisualGeometryMock = vi.hoisted(() => vi.fn<(imageUrl: string, alphaThreshold: number) => Promise<PetVisualGeometry | null>>(async () => null));

vi.mock('../asset-store/pet-geometry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../asset-store/pet-geometry')>();
  return {
    ...actual,
    loadPetVisualGeometry: loadPetVisualGeometryMock,
  };
});

import { mountPetApp, PET_VISUAL_FRAME_ALPHA_THRESHOLD } from '../pet-app';

function createWindowControllerStub() {
  const resizeHandlers = new Set<(size: { width: number; height: number }) => void | Promise<void>>();

  return {
    async setInteractive() {},
    async focusWindow() {},
    async startDragging() {},
    async startResizing() { return true; },
    async closeWindow() {},
    async syncWindowSizeKeepingBottomCenter() {},
    async syncWindowSizeKeepingCenter() {},
    async onFocusChanged() { return () => {}; },
    async onResized(handler: (size: { width: number; height: number }) => void | Promise<void>) {
      resizeHandlers.add(handler);
      return () => {
        resizeHandlers.delete(handler);
      };
    },
    async getCursorPosition() { return null; },
    async getWindowOuterPosition() { return { x: 0, y: 0 }; },
    async getScaleFactor() { return 1; },
    async triggerResize(size: { width: number; height: number }) {
      for (const handler of resizeHandlers) {
        await handler(size);
      }
    },
  };
}

function createTestAppearance() {
  return createDefaultPetAppearanceConfig({
    idle: '/src/assets/pet-idle.webp',
    working: '/src/assets/pet-working.webp',
    'free-activity': '/src/assets/pet-rest-phone.webp',
    'feedback-head-pat': '/src/assets/pet-feedback-head-pat.webp',
    'feedback-shy': '/src/assets/pet-feedback-shy.webp',
    'feedback-phone-call': '/src/assets/pet-feedback-phone-call.webp',
  });
}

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

function createRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON: () => ({}),
  } as DOMRect;
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((nextResolve) => {
    resolve = nextResolve;
  });

  return { promise, resolve };
}

async function flushMicrotasks(times = 4): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await Promise.resolve();
  }
}

function openContextMenu(root: HTMLElement): void {
  root.querySelector<HTMLElement>('.pet-card')?.dispatchEvent(new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    clientX: 80,
    clientY: 120,
  }));
}

function enterResizeMode(root: HTMLElement): void {
  openContextMenu(root);
  root.querySelector<HTMLElement>('[data-action="resize"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}

describe('pet-app visual geometry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('localStorage', createStorageStub());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('measures overlay visual bounds with the stricter frame threshold', async () => {
    const root = document.createElement('div');

    await mountPetApp(root, {
      hitTester: createHitTesterSpy(),
      appearance: createTestAppearance(),
      windowController: createWindowControllerStub(),
    });

    expect(loadPetVisualGeometryMock).toHaveBeenCalledWith('/src/assets/pet-idle.webp', PET_VISUAL_FRAME_ALPHA_THRESHOLD);
  });

  it('anchors overlay pixel vars to the rendered rect inside the visible image box', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerStub();
    const geometryGate = createDeferred<PetVisualGeometry | null>();
    loadPetVisualGeometryMock.mockImplementation(() => geometryGate.promise);

    await mountPetApp(root, {
      hitTester: createHitTesterSpy(),
      appearance: createTestAppearance(),
      windowController,
    });

    const subjectFrame = root.querySelector<HTMLElement>('[data-pet-subject-frame]');
    const frontImage = root.querySelector<HTMLImageElement>('.pet-card__face--front .pet-image');

    if (!subjectFrame || !frontImage) {
      throw new Error('Expected subject frame and front image to mount');
    }

    vi.spyOn(subjectFrame, 'getBoundingClientRect').mockReturnValue(createRect(100, 200, 320, 440));
    vi.spyOn(frontImage, 'getBoundingClientRect').mockReturnValue(createRect(130, 210, 60, 220));

    geometryGate.resolve({
      bounds: {
        left: 0.1,
        top: 0.2,
        right: 0.9,
        bottom: 0.8,
      },
      imageSize: {
        width: 100,
        height: 100,
      },
    });
    await vi.waitFor(() => expect(root.style.getPropertyValue('--pet-visual-left-px')).toBe('32.000000px'));
    expect(root.style.getPropertyValue('--pet-visual-top-px')).toBe('124.000000px');
    expect(root.style.getPropertyValue('--pet-visual-right-px')).toBe('288.000000px');
    expect(root.style.getPropertyValue('--pet-visual-bottom-px')).toBe('316.000000px');
  });

  it('recomputes overlay pixel vars for the currently visible face after a flip', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerStub();
    const geometryGate = createDeferred<PetVisualGeometry | null>();
    loadPetVisualGeometryMock.mockImplementation(() => geometryGate.promise);

    await mountPetApp(root, {
      hitTester: createHitTesterSpy(),
      appearance: createTestAppearance(),
      windowController,
    });

    const subjectFrame = root.querySelector<HTMLElement>('[data-pet-subject-frame]');
    const frontImage = root.querySelector<HTMLImageElement>('.pet-card__face--front .pet-image');
    const backImage = root.querySelector<HTMLImageElement>('.pet-card__face--back .pet-image');
    const card = root.querySelector<HTMLElement>('.pet-card');

    if (!subjectFrame || !frontImage || !backImage || !card) {
      throw new Error('Expected pet card images to mount');
    }

    vi.spyOn(subjectFrame, 'getBoundingClientRect').mockReturnValue(createRect(100, 200, 320, 440));
    vi.spyOn(frontImage, 'getBoundingClientRect').mockReturnValue(createRect(130, 210, 60, 220));
    vi.spyOn(backImage, 'getBoundingClientRect').mockReturnValue(createRect(220, 240, 80, 160));

    geometryGate.resolve({
      bounds: {
        left: 0.1,
        top: 0.2,
        right: 0.9,
        bottom: 0.8,
      },
      imageSize: {
        width: 100,
        height: 100,
      },
    });
    await vi.waitFor(() => expect(root.style.getPropertyValue('--pet-visual-left-px')).toBe('32.000000px'));

    card.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await vi.waitFor(() => expect(root.style.getPropertyValue('--pet-visual-left-px')).toBe('32.000000px'));

    expect(card.classList.contains('pet-card--back-visible')).toBe(true);
    expect(root.style.getPropertyValue('--pet-visual-left-px')).toBe('32.000000px');
    expect(root.style.getPropertyValue('--pet-visual-top-px')).toBe('124.000000px');
    expect(root.style.getPropertyValue('--pet-visual-right-px')).toBe('288.000000px');
    expect(root.style.getPropertyValue('--pet-visual-bottom-px')).toBe('316.000000px');
  });

  it('recomputes overlay pixel vars after scale changes update the visible image box', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerStub();
    const geometryGate = createDeferred<PetVisualGeometry | null>();
    loadPetVisualGeometryMock.mockImplementation(() => geometryGate.promise);

    await mountPetApp(root, {
      hitTester: createHitTesterSpy(),
      appearance: createTestAppearance(),
      windowController,
    });

    const subjectFrame = root.querySelector<HTMLElement>('[data-pet-subject-frame]');
    const frontImage = root.querySelector<HTMLImageElement>('.pet-card__face--front .pet-image');

    if (!subjectFrame || !frontImage) {
      throw new Error('Expected subject frame and front image to mount');
    }

    let subjectFrameRect = createRect(100, 200, 320, 440);
    let frontImageRect = createRect(130, 210, 60, 220);

    vi.spyOn(subjectFrame, 'getBoundingClientRect').mockImplementation(() => subjectFrameRect);
    vi.spyOn(frontImage, 'getBoundingClientRect').mockImplementation(() => frontImageRect);

    geometryGate.resolve({
      bounds: {
        left: 0.1,
        top: 0.2,
        right: 0.9,
        bottom: 0.8,
      },
      imageSize: {
        width: 100,
        height: 100,
      },
    });
    await vi.waitFor(() => expect(root.style.getPropertyValue('--pet-visual-left-px')).toBe('32.000000px'));

    enterResizeMode(root);
    await flushMicrotasks();

    subjectFrameRect = createRect(100, 200, 480, 660);
    frontImageRect = createRect(145, 215, 90, 330);

    await windowController.triggerResize({ width: 624, height: 918 });
    await flushMicrotasks();

    expect(root.style.getPropertyValue('--pet-visual-left-px')).toBe('48.000000px');
    expect(root.style.getPropertyValue('--pet-visual-top-px')).toBe('186.000000px');
    expect(root.style.getPropertyValue('--pet-visual-right-px')).toBe('432.000000px');
    expect(root.style.getPropertyValue('--pet-visual-bottom-px')).toBe('474.000000px');
  });

  it('does not keep the previous mode frame on screen while the next mode geometry is still loading', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerStub();
    const idleGeometry = {
      bounds: {
        left: 0.1,
        top: 0.2,
        right: 0.9,
        bottom: 0.8,
      },
      imageSize: {
        width: 100,
        height: 100,
      },
    } satisfies PetVisualGeometry;
    const feedbackGeometryDeferred = createDeferred<PetVisualGeometry | null>();
    const idleGeometryDeferred = createDeferred<PetVisualGeometry | null>();

    loadPetVisualGeometryMock.mockImplementation(async (src: string) => {
      if (src.includes('pet-feedback-head-pat')) {
        return await feedbackGeometryDeferred.promise;
      }

      return await idleGeometryDeferred.promise;
    });

    await mountPetApp(root, {
      hitTester: createHitTesterSpy(),
      appearance: createTestAppearance(),
      windowController,
    });

    const subjectFrame = root.querySelector<HTMLElement>('[data-pet-subject-frame]');
    const frontImage = root.querySelector<HTMLImageElement>('.pet-card__face--front .pet-image');
    const backImage = root.querySelector<HTMLImageElement>('.pet-card__face--back .pet-image');
    const card = root.querySelector<HTMLElement>('.pet-card');

    if (!subjectFrame || !frontImage || !backImage || !card) {
      throw new Error('Expected subject frame and pet images to mount');
    }

    vi.spyOn(subjectFrame, 'getBoundingClientRect').mockReturnValue(createRect(100, 200, 320, 440));
    vi.spyOn(frontImage, 'getBoundingClientRect').mockReturnValue(createRect(130, 210, 60, 220));
    vi.spyOn(backImage, 'getBoundingClientRect').mockReturnValue(createRect(200, 250, 180, 140));
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(createRect(100, 200, 320, 440));

    idleGeometryDeferred.resolve(idleGeometry);
    await vi.waitFor(() => expect(root.style.getPropertyValue('--pet-visual-left-px')).toBe('32.000000px'));

    card.dispatchEvent(new MouseEvent('click', { bubbles: true, clientY: 10 }));
    await flushMicrotasks();

    expect(card.classList.contains('pet-card--back-visible')).toBe(true);
    expect(root.style.getPropertyValue('--pet-visual-left-px')).toBe('');
    expect(root.style.getPropertyValue('--pet-visual-top-px')).toBe('');
    expect(root.style.getPropertyValue('--pet-visual-right-px')).toBe('');
    expect(root.style.getPropertyValue('--pet-visual-bottom-px')).toBe('');
  });

  it('keeps resize controls usable when a custom idle asset cannot produce visual geometry', async () => {
    const root = document.createElement('div');
    const storage = createStorageStub();
    vi.stubGlobal('localStorage', storage);
    await seedSandboxPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        idle: 'data:image/png;base64,custom-idle',
      },
      dividerPercent: 50,
    });
    loadPetVisualGeometryMock.mockResolvedValue(null);

    await mountPetApp(root, {
      hitTester: createHitTesterSpy(),
      appearance: createTestAppearance(),
      storage,
      windowController: createWindowControllerStub(),
    });

    const overlay = root.querySelector<HTMLElement>('.pet-resize-overlay');

    if (!overlay) {
      throw new Error('Expected resize overlay to mount');
    }

    await flushMicrotasks();

    expect(root.querySelector<HTMLImageElement>('.pet-card__face--front .pet-image')?.getAttribute('src')).toBe('data:image/png;base64,custom-idle');

    enterResizeMode(root);

    expect(overlay.getAttribute('data-visual-geometry-unavailable')).toBeNull();
    expect(root.style.getPropertyValue('--pet-visual-left-ratio')).toBe('0.000000');
    expect(root.style.getPropertyValue('--pet-visual-top-ratio')).toBe('0.000000');
    expect(root.style.getPropertyValue('--pet-visual-right-ratio')).toBe('1.000000');
    expect(root.style.getPropertyValue('--pet-visual-bottom-ratio')).toBe('1.000000');
    expect(root.querySelector<HTMLElement>('[data-action="save-resize"]')?.hidden).toBe(false);
    expect(root.querySelector<HTMLElement>('[data-action="cancel-resize"]')?.hidden).toBe(false);
  });

  it('uses installed asset image size metadata for fallback visual ratios when decoding fails', async () => {
    const root = document.createElement('div');
    const storage = createStorageStub();
    const installedAssetRegistry = {
      'user:upload/wide-idle': {
        type: 'user' as const,
        assetId: 'user:upload/wide-idle',
        src: 'asset://local/wide-idle.webp',
        hitTestSrc: 'asset://local/wide-idle.webp',
        geometryMetadata: {
          imageSize: {
            width: 640,
            height: 320,
          },
        },
      },
    };

    vi.stubGlobal('localStorage', storage);
    await seedSandboxPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      appearanceRefs: {
        idle: { type: 'user', assetId: 'user:upload/wide-idle' },
      },
      dividerPercent: 50,
      installedAssetRegistry,
    });
    loadPetVisualGeometryMock.mockResolvedValue(null);

    await mountPetApp(root, {
      hitTester: createHitTesterSpy(),
      appearance: createTestAppearance(),
      installedAssetRegistry,
      storage,
      windowController: createWindowControllerStub(),
    });

    await flushMicrotasks();

    expect(loadPetVisualGeometryMock).toHaveBeenCalledWith('asset://local/wide-idle.webp', PET_VISUAL_FRAME_ALPHA_THRESHOLD);
    expect(root.style.getPropertyValue('--pet-visual-left-ratio')).toBe('0.000000');
    expect(root.style.getPropertyValue('--pet-visual-top-ratio')).toBe('0.318182');
    expect(root.style.getPropertyValue('--pet-visual-right-ratio')).toBe('1.000000');
    expect(root.style.getPropertyValue('--pet-visual-bottom-ratio')).toBe('0.681818');
  });

  it('resolves installed asset geometry using the identity from the primary source', async () => {
    const root = document.createElement('div');
    const storage = createStorageStub();
    const assetIdentity = {
      assetId: 'user:upload/idle',
      indexedSrc: 'asset://local/idle.webp',
      installedPath: 'uploads/idle.webp',
      sha256: '1'.repeat(64),
    };
    const installedAssetRegistry = {
      'user:upload/idle': {
        type: 'user' as const,
        assetId: 'user:upload/idle',
        src: 'asset://local/idle.webp',
        hitTestSrc: 'asset://local/idle.webp',
        geometryMetadata: {
          assetIdentity,
          imageSize: {
            width: 640,
            height: 320,
          },
        },
      },
    };
    const geometry: PetVisualGeometry = {
      bounds: {
        left: 0.1,
        top: 0.2,
        right: 0.9,
        bottom: 0.8,
      },
      imageSize: {
        width: 640,
        height: 320,
      },
    };

    vi.stubGlobal('localStorage', storage);
    await seedSandboxPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      appearanceRefs: {
        idle: { type: 'user', assetId: 'user:upload/idle' },
      },
      dividerPercent: 50,
      installedAssetRegistry,
    });
    const resolve = vi.fn<PetAssetGeometryResolver['resolve']>(async (options) => ({
      status: 'ready',
      source: 'computed',
      imageUrl: options.imageUrl,
      alphaThreshold: options.alphaThreshold,
      geometry,
    }));

    await mountPetApp(root, {
      hitTester: createHitTesterSpy(),
      appearance: createTestAppearance(),
      installedAssetRegistry,
      assetGeometryResolver: { resolve },
      storage,
      windowController: createWindowControllerStub(),
    });

    await flushMicrotasks();

    expect(resolve).toHaveBeenCalledWith(expect.objectContaining({
      imageUrl: 'asset://local/idle.webp',
      alphaThreshold: PET_VISUAL_FRAME_ALPHA_THRESHOLD,
      metadata: expect.objectContaining({ assetIdentity }),
    }));
  });
});
