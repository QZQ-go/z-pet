// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultPetAppearanceConfig } from './pet-appearance';
import { DEFAULT_PET_REST_CONFIG } from './pet-runtime-contract';
import { savePetPreferences } from './pet-preferences';
import type { PetHitTester } from './pet-hit-test';
import {
  PET_FLIP_TRANSITION_MS,
  PET_IDLE_REST_DELAY_JITTER_MS,
  PET_IDLE_REST_DELAY_MS,
} from './pet-runtime-contract';
import type { LogicalPointValue, PetWindowController, PetWindowResizeAnchor, PhysicalPoint } from './pet-window';

const { openPetConsoleWindowMock } = vi.hoisted(() => ({
  openPetConsoleWindowMock: vi.fn(async () => undefined),
}));

vi.mock('./pet-console-window', () => ({
  openPetConsoleWindow: openPetConsoleWindowMock,
}));

import { mountPetApp } from './pet-app';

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

function createWindowControllerSpy(): PetWindowController & {
  setInteractiveCalls: boolean[];
  focusWindowCalls: number;
  startDraggingCalls: number;
  closeWindowCalls: number;
  syncWindowSizeCalls: Array<{ width: number; height: number }>;
  syncWindowSizeAnchorCalls: PetWindowResizeAnchor[];
  syncWindowSizePointCalls: Array<{ current: LogicalPointValue; next: LogicalPointValue }>;
  cursorPosition: PhysicalPoint | null;
  windowOuterPosition: PhysicalPoint | null;
  scaleFactor: number;
  triggerFocusChange: (focused: boolean) => Promise<void>;
} {
  const setInteractiveCalls: boolean[] = [];
  const focusChangeHandlers = new Set<(focused: boolean) => void | Promise<void>>();

  return {
    setInteractiveCalls,
    focusWindowCalls: 0,
    startDraggingCalls: 0,
    closeWindowCalls: 0,
    syncWindowSizeCalls: [],
    syncWindowSizeAnchorCalls: [],
    syncWindowSizePointCalls: [],
    cursorPosition: null,
    windowOuterPosition: { x: 0, y: 0 },
    scaleFactor: 1,
    async setInteractive(interactive: boolean): Promise<void> {
      setInteractiveCalls.push(interactive);
    },
    async focusWindow(): Promise<void> {
      this.focusWindowCalls += 1;
    },
    async startDragging(): Promise<void> {
      this.startDraggingCalls += 1;
    },
    async closeWindow(): Promise<void> {
      this.closeWindowCalls += 1;
    },
    async syncWindowSizeKeepingBottomCenter(size): Promise<void> {
      this.syncWindowSizeCalls.push(size);
      this.syncWindowSizeAnchorCalls.push('bottom-center');
    },
    async syncWindowSizeKeepingAnchor(size, anchor): Promise<void> {
      if (anchor === 'bottom-center') {
        await this.syncWindowSizeKeepingBottomCenter(size);
        return;
      }

      this.syncWindowSizeCalls.push(size);
      this.syncWindowSizeAnchorCalls.push(anchor);
    },
    async syncWindowSizeKeepingPoint(size, anchor): Promise<void> {
      this.syncWindowSizeCalls.push(size);
      this.syncWindowSizePointCalls.push({
        current: anchor.current,
        next: anchor.next ?? anchor.current,
      });
    },
    async getCursorPosition(): Promise<PhysicalPoint | null> {
      return this.cursorPosition;
    },
    async getWindowOuterPosition(): Promise<PhysicalPoint | null> {
      return this.windowOuterPosition;
    },
    async getScaleFactor(): Promise<number> {
      return this.scaleFactor;
    },
    async onFocusChanged(handler: (focused: boolean) => void | Promise<void>): Promise<() => void> {
      focusChangeHandlers.add(handler);

      return () => {
        focusChangeHandlers.delete(handler);
      };
    },
    async triggerFocusChange(focused: boolean): Promise<void> {
      for (const handler of focusChangeHandlers) {
        await handler(focused);
      }
    },
  };
}

function createHitTesterSpy(): PetHitTester & {
  calls: string[];
  responses: Record<string, boolean>;
} {
  return {
    calls: [],
    responses: {
      idle: false,
      working: true,
      'rest-phone': true,
      'rest-tiptoe': true,
    },
    async isInteractiveAt({ mode }): Promise<boolean> {
      this.calls.push(mode);
      return this.responses[mode];
    },
  };
}

function createTestAppearance() {
  return createDefaultPetAppearanceConfig({
    idle: '/src/assets/pet-idle.webp',
    working: '/src/assets/pet-working.webp',
    'rest-phone': '/src/assets/pet-rest-phone.webp',
    'rest-tiptoe': '/src/assets/pet-rest-tiptoe.webp',
  });
}

function openContextMenu(root: HTMLElement): HTMLElement {
  const card = root.querySelector<HTMLElement>('.pet-card');

  card?.dispatchEvent(new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    clientX: 80,
    clientY: 120,
  }));

  const menu = root.querySelector<HTMLElement>('.pet-context-menu');

  if (!menu) {
    throw new Error('Expected context menu to mount');
  }

  return menu;
}

function enterResizeMode(root: HTMLElement): void {
  openContextMenu(root);
  root.querySelector<HTMLElement>('[data-action="resize"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}

function openSettingsConsole(root: HTMLElement): void {
  openContextMenu(root);
  root.querySelector<HTMLElement>('[data-action="open-settings"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}

function getResizeHandle(root: HTMLElement, corner: string): HTMLElement {
  const handle = root.querySelector<HTMLElement>(`.pet-resize-handle[data-resize-corner="${corner}"]`);

  if (!handle) {
    throw new Error(`Expected ${corner} resize handle to mount`);
  }

  return handle;
}

function getVisiblePetImage(root: HTMLElement): HTMLImageElement | null {
  const card = root.querySelector<HTMLElement>('.pet-card');

  if (!card) {
    return null;
  }

  const selector = card.classList.contains('pet-card--back-visible')
    ? '.pet-card__face--back .pet-image'
    : '.pet-card__face--front .pet-image';

  return root.querySelector<HTMLImageElement>(selector);
}

async function flushMicrotasks(times = 2): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await Promise.resolve();
  }
}

function getLastItem<T>(items: T[]): T | undefined {
  return items[items.length - 1];
}

function createDeferredPromise<T = void>(): {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
} {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });

  return { promise, resolve, reject };
}

describe('pet-app', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 1600,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('toggles the mounted stage class in place when the pet card is clicked', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      windowController,
    });

    const stage = root.querySelector<HTMLElement>('.pet-stage');
    const card = root.querySelector<HTMLElement>('.pet-card');
    const frontImage = root.querySelector<HTMLImageElement>('.pet-card__face--front .pet-image');
    const backImage = root.querySelector<HTMLImageElement>('.pet-card__face--back .pet-image');

    await flushMicrotasks();

    expect(windowController.setInteractiveCalls).toEqual([false]);
    expect(stage?.className).toBe('pet-stage pet--idle');
    expect(root.querySelectorAll('.pet-image')).toHaveLength(2);
    expect(frontImage?.getAttribute('src')).toBe('/src/assets/pet-idle.webp');
    expect(backImage?.getAttribute('src')).toBe('/src/assets/pet-idle.webp');

    card?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(root.querySelector('.pet-stage')).toBe(stage);
    expect(stage?.className).toBe('pet-stage pet--working');
    expect(card?.classList.contains('pet-card--back-visible')).toBe(true);
    expect(frontImage?.getAttribute('src')).toBe('/src/assets/pet-idle.webp');
    expect(backImage?.getAttribute('src')).toBe('/src/assets/pet-working.webp');

    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

    expect(frontImage?.getAttribute('src')).toBe('/src/assets/pet-working.webp');
    expect(backImage?.getAttribute('src')).toBe('/src/assets/pet-working.webp');

    card?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(stage?.className).toBe('pet-stage pet--idle');
    expect(card?.classList.contains('pet-card--front-visible')).toBe(true);
    expect(frontImage?.getAttribute('src')).toBe('/src/assets/pet-idle.webp');
    expect(backImage?.getAttribute('src')).toBe('/src/assets/pet-working.webp');

    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

    expect(frontImage?.getAttribute('src')).toBe('/src/assets/pet-idle.webp');
    expect(backImage?.getAttribute('src')).toBe('/src/assets/pet-idle.webp');

    expect(windowController.setInteractiveCalls).toEqual([false]);
  });

  it('keeps the mounted card on a stable final side after the flip completes instead of disappearing', async () => {
    const root = document.createElement('div');

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      windowController: createWindowControllerSpy(),
    });

    const stage = root.querySelector<HTMLElement>('.pet-stage');
    const card = root.querySelector<HTMLElement>('.pet-card');

    await flushMicrotasks();
    card?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(stage?.className).toBe('pet-stage pet--working');
    expect(card?.classList.contains('pet-card--back-visible')).toBe(true);

    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

    expect(card?.classList.contains('pet-card--flipping')).toBe(false);
    expect(card?.classList.contains('pet-card--back-visible')).toBe(true);
    expect(getVisiblePetImage(root)?.getAttribute('src')).toBe('/src/assets/pet-working.webp');
  });

  it('starts dragging from the pet card without flipping when movement crosses the drag threshold', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      windowController,
    });

    const stage = root.querySelector<HTMLElement>('.pet-stage');
    const card = root.querySelector<HTMLElement>('.pet-card');

    await Promise.resolve();

    card?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 24, clientY: 24 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 24, clientY: 24 }));
    card?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(windowController.startDraggingCalls).toBe(1);
    expect(stage?.className).toBe('pet-stage pet--idle');
  });

  it('keeps click-to-flip when movement stays below the drag threshold', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      windowController,
    });

    const stage = root.querySelector<HTMLElement>('.pet-stage');
    const card = root.querySelector<HTMLElement>('.pet-card');

    await Promise.resolve();

    card?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 13, clientY: 13 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 13, clientY: 13 }));
    card?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(windowController.startDraggingCalls).toBe(0);
    expect(stage?.className).toBe('pet-stage pet--working');
  });

  it('enables interaction while the global cursor is inside the pet bounds and disables it outside', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();
    const hitTester: PetHitTester = {
      async isInteractiveAt({ cardRect, point }): Promise<boolean> {
        return point.x >= cardRect.left
          && point.x <= cardRect.right
          && point.y >= cardRect.top
          && point.y <= cardRect.bottom;
      },
    };

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      hitTester,
      windowController,
    });

    const card = root.querySelector<HTMLElement>('.pet-card');

    if (!card) {
      throw new Error('Expected pet card to mount');
    }

    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue({
      x: 20,
      y: 30,
      width: 120,
      height: 160,
      top: 30,
      right: 140,
      bottom: 190,
      left: 20,
      toJSON: () => ({}),
    });

    await Promise.resolve();
    expect(windowController.setInteractiveCalls).toEqual([false]);

    windowController.cursorPosition = { x: 60, y: 80 };
    await vi.advanceTimersByTimeAsync(120);

    expect(windowController.setInteractiveCalls).toEqual([false, true]);

    windowController.cursorPosition = { x: 400, y: 400 };
    await vi.advanceTimersByTimeAsync(120);

    expect(windowController.setInteractiveCalls).toEqual([false, true, false]);
  });

  it('uses the current visible pet mode for hit testing instead of the whole card rectangle', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();
    const hitTester = createHitTesterSpy();

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      windowController,
      hitTester,
    });

    const card = root.querySelector<HTMLElement>('.pet-card');

    if (!card) {
      throw new Error('Expected pet card to mount');
    }

    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue({
      x: 20,
      y: 30,
      width: 120,
      height: 160,
      top: 30,
      right: 140,
      bottom: 190,
      left: 20,
      toJSON: () => ({}),
    });

    await Promise.resolve();

    windowController.cursorPosition = { x: 60, y: 80 };
    await vi.advanceTimersByTimeAsync(120);

    expect(hitTester.calls).toContain('idle');
    expect(windowController.setInteractiveCalls).toEqual([false]);

    card.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(120);

    expect(hitTester.calls).toContain('working');
    expect(windowController.setInteractiveCalls).toEqual([false, true]);
  });

  it('opens the custom menu on right click and enters resize mode', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    enterResizeMode(root);

    const resizeHandles = Array.from(root.querySelectorAll<HTMLElement>('.pet-resize-handle'));
    const saveButton = root.querySelector<HTMLElement>('[data-action="save-resize"]');
    const cancelButton = root.querySelector<HTMLElement>('[data-action="cancel-resize"]');

    expect(resizeHandles).toHaveLength(4);
    expect(resizeHandles.map((handle) => handle.dataset.resizeCorner)).toEqual([
      'top-left',
      'top-right',
      'bottom-left',
      'bottom-right',
    ]);
    expect(resizeHandles.every((handle) => !handle.hidden)).toBe(true);
    expect(saveButton?.hidden).toBe(false);
    expect(cancelButton?.hidden).toBe(false);
  });

  it('opens the management console from the custom menu', async () => {
    const root = document.createElement('div');

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController: createWindowControllerSpy(),
    });

    openSettingsConsole(root);

    expect(openPetConsoleWindowMock).toHaveBeenCalledOnce();
  });

  it('expands the transparent window for resize controls and larger draft scales', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    await flushMicrotasks();
    expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual({ width: 360, height: 480 });

    enterResizeMode(root);
    await vi.waitFor(() => {
      expect(windowController.syncWindowSizeCalls).toContainEqual({ width: 360, height: 556 });
    });

    const editLayout = getLastItem(windowController.syncWindowSizeCalls);
    expect(editLayout).toEqual({ width: 360, height: 556 });

    const resizeHandle = getResizeHandle(root, 'top-left');
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      clientX: 100,
      clientY: 100,
    }));
    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      clientX: 40,
      clientY: 40,
    }));
    window.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true,
      clientX: 40,
      clientY: 40,
    }));

    await vi.waitFor(() => {
      const grownLayout = getLastItem(windowController.syncWindowSizeCalls);

      if (!editLayout || !grownLayout) {
        throw new Error('Expected window layout sync calls during resize editing');
      }

      expect(grownLayout.width).toBeGreaterThan(editLayout.width);
      expect(grownLayout.height).toBeGreaterThan(editLayout.height);
    });
  });

  it('keeps the opposite visual corner fixed while the dragged handle resizes', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    enterResizeMode(root);

    const resizeHandle = getResizeHandle(root, 'bottom-right');
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      clientX: 100,
      clientY: 100,
    }));
    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      clientX: 60,
      clientY: 60,
    }));
    window.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true,
      clientX: 60,
      clientY: 60,
    }));

    await vi.waitFor(() => {
      expect(windowController.syncWindowSizePointCalls.some((call) => call.next.x < call.current.x && call.next.y < call.current.y)).toBe(true);
    });
  });

  it('coalesces queued window resize syncs to the latest drag layout', async () => {
    const root = document.createElement('div');
    const syncWindowSizeCalls: Array<{ width: number; height: number }> = [];
    const pendingSyncs: Array<ReturnType<typeof createDeferredPromise<void>>> = [];
    const windowController = createWindowControllerSpy();

    const syncWindowSize = async (size: { width: number; height: number }): Promise<void> => {
      syncWindowSizeCalls.push(size);
      const deferred = createDeferredPromise<void>();
      pendingSyncs.push(deferred);
      return deferred.promise;
    };
    windowController.syncWindowSizeKeepingBottomCenter = syncWindowSize;
    windowController.syncWindowSizeKeepingPoint = async (size): Promise<void> => syncWindowSize(size);
    windowController.syncWindowSizeKeepingAnchor = async (size): Promise<void> => syncWindowSize(size);

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    expect(syncWindowSizeCalls).toEqual([{ width: 360, height: 480 }]);

    enterResizeMode(root);
    await flushMicrotasks();
    expect(syncWindowSizeCalls).toEqual([{ width: 360, height: 480 }]);

    const resizeHandle = getResizeHandle(root, 'bottom-right');
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      clientX: 100,
      clientY: 100,
      screenX: 600,
      screenY: 500,
    }));

    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      clientX: 140,
      clientY: 140,
      screenX: 640,
      screenY: 540,
    }));
    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      clientX: 170,
      clientY: 170,
      screenX: 670,
      screenY: 570,
    }));
    window.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true,
      clientX: 170,
      clientY: 170,
      screenX: 670,
      screenY: 570,
    }));

    await flushMicrotasks();
    expect(syncWindowSizeCalls).toEqual([{ width: 360, height: 480 }]);

    pendingSyncs.shift()?.resolve(undefined);
    await flushMicrotasks(4);

    expect(syncWindowSizeCalls).toHaveLength(2);
    expect(syncWindowSizeCalls[1].width).toBeGreaterThan(360);
    expect(syncWindowSizeCalls[1].height).toBeGreaterThan(556);

    pendingSyncs.shift()?.resolve(undefined);
    await flushMicrotasks(4);
  });

  it('caps resize growth so the pet stage never exceeds half the screen height', async () => {
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 1200,
    });

    const root = document.createElement('div');

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController: createWindowControllerSpy(),
    });

    enterResizeMode(root);

    const resizeHandle = getResizeHandle(root, 'bottom-right');
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      clientX: 100,
      clientY: 100,
    }));
    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      clientX: 500,
      clientY: 500,
    }));
    window.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true,
      clientX: 500,
      clientY: 500,
    }));

    const scale = Number(root.style.getPropertyValue('--pet-scale'));
    expect(scale).toBeCloseTo(1200 / 2 / 440, 3);
    expect((440 * scale)).toBeLessThanOrEqual(600);
  });

  it('refreshes the idle rest cycle after resize mode closes without flipping the pet', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();
    vi.spyOn(Math, 'random').mockReturnValue(0);

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    const stage = root.querySelector<HTMLElement>('.pet-stage');

    enterResizeMode(root);
    root.querySelector<HTMLElement>('[data-action="save-resize"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS - 1);

    expect(stage?.className).toBe('pet-stage pet--idle');

    await vi.advanceTimersByTimeAsync(1);

    expect(stage?.className).toBe('pet-stage pet--rest-phone');
  });

  it('keeps the context menu inside the viewport bounds', async () => {
    const root = document.createElement('div');

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController: createWindowControllerSpy(),
    });

    const card = root.querySelector<HTMLElement>('.pet-card');
    const menu = root.querySelector<HTMLElement>('.pet-context-menu');

    if (!menu) {
      throw new Error('Expected context menu to mount');
    }

    vi.spyOn(menu, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      width: 108,
      height: 44,
      top: 0,
      right: 108,
      bottom: 44,
      left: 0,
      toJSON: () => ({}),
    });

    card?.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: window.innerWidth + 200,
      clientY: window.innerHeight + 200,
    }));

    expect(Number.parseFloat(menu.style.left)).toBeLessThanOrEqual(window.innerWidth - 108);
    expect(Number.parseFloat(menu.style.top)).toBeLessThanOrEqual(window.innerHeight - 44);
  });

  it('dismisses the custom menu when clicking elsewhere in the document', async () => {
    const root = document.createElement('div');

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController: createWindowControllerSpy(),
    });

    const menu = openContextMenu(root);
    expect(menu.hidden).toBe(false);

    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

    expect(menu.hidden).toBe(true);
  });

  it('waits briefly before dismissing when the pointer moves away without ever entering the menu box', async () => {
    const root = document.createElement('div');

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController: createWindowControllerSpy(),
    });

    const card = root.querySelector<HTMLElement>('.pet-card');
    const menu = root.querySelector<HTMLElement>('.pet-context-menu');

    if (!menu) {
      throw new Error('Expected context menu to mount');
    }

    vi.spyOn(menu, 'getBoundingClientRect').mockReturnValue({
      x: 140,
      y: 120,
      width: 108,
      height: 44,
      top: 120,
      right: 248,
      bottom: 164,
      left: 140,
      toJSON: () => ({}),
    });

    card?.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 80,
      clientY: 120,
    }));

    expect(menu.hidden).toBe(false);

    document.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      clientX: 32,
      clientY: 120,
    }));

    expect(menu.hidden).toBe(false);

    await vi.advanceTimersByTimeAsync(1999);
    expect(menu.hidden).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(menu.hidden).toBe(true);
  });

  it('keeps the custom menu open when the pointer returns during the close grace period', async () => {
    const root = document.createElement('div');

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController: createWindowControllerSpy(),
    });

    const card = root.querySelector<HTMLElement>('.pet-card');
    const menu = root.querySelector<HTMLElement>('.pet-context-menu');

    if (!menu) {
      throw new Error('Expected context menu to mount');
    }

    vi.spyOn(menu, 'getBoundingClientRect').mockReturnValue({
      x: 140,
      y: 120,
      width: 108,
      height: 44,
      top: 120,
      right: 248,
      bottom: 164,
      left: 140,
      toJSON: () => ({}),
    });

    card?.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 80,
      clientY: 120,
    }));

    document.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      clientX: 32,
      clientY: 120,
    }));

    await vi.advanceTimersByTimeAsync(1000);

    document.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      clientX: 144,
      clientY: 124,
    }));

    await vi.advanceTimersByTimeAsync(2000);
    expect(menu.hidden).toBe(false);
  });

  it('keeps the custom menu open when the pet window loses focus', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    const menu = openContextMenu(root);
    expect(menu.hidden).toBe(false);

    await windowController.triggerFocusChange(false);

    expect(menu.hidden).toBe(false);
  });

  it('activates the pet window before opening the custom menu', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    const menu = openContextMenu(root);

    expect(windowController.focusWindowCalls).toBe(1);
    expect(menu.hidden).toBe(false);
  });

  it('closes the pet window from the custom menu action', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    const menu = openContextMenu(root);
    const closeAction = root.querySelector<HTMLElement>('[data-action="close-window"]');

    expect(closeAction?.textContent).toBe('关闭桌宠');

    closeAction?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(windowController.closeWindowCalls).toBe(1);
    expect(menu.hidden).toBe(true);
  });

  it('keeps the window interactive while the custom menu is open', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();
    const hitTester = createHitTesterSpy();

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      hitTester,
      storage: createStorageStub(),
      windowController,
    });

    await Promise.resolve();
    expect(windowController.setInteractiveCalls).toEqual([false]);

    openContextMenu(root);
    expect(windowController.setInteractiveCalls).toEqual([false, true]);

    windowController.cursorPosition = { x: window.innerWidth + 200, y: window.innerHeight + 200 };
    await vi.advanceTimersByTimeAsync(120);

    expect(windowController.setInteractiveCalls).toEqual([false, true]);

    root.querySelector<HTMLElement>('.pet-context-menu')?.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(2000);

    expect(windowController.setInteractiveCalls).toEqual([false, true, false]);
  });

  it('saves a resized scale and restores it on remount', async () => {
    const storage = createStorageStub();
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage,
      windowController,
    });

    enterResizeMode(root);

    const resizeHandle = getResizeHandle(root, 'bottom-right');
    resizeHandle?.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      clientX: 100,
      clientY: 100,
    }));
    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      clientX: 160,
      clientY: 160,
    }));
    window.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true,
      clientX: 160,
      clientY: 160,
    }));

    root.querySelector<HTMLElement>('[data-action="save-resize"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    const savedScale = Number(root.style.getPropertyValue('--pet-scale'));
    const stage = root.querySelector<HTMLElement>('.pet-stage');
    expect(savedScale).toBeGreaterThan(1);
    expect(stage?.style.getPropertyValue('--pet-scale')).toBe(String(savedScale));

    const remountRoot = document.createElement('div');
    await mountPetApp(remountRoot, {
      appearance: createTestAppearance(),
      storage,
      windowController: createWindowControllerSpy(),
    });

    expect(Number(remountRoot.style.getPropertyValue('--pet-scale'))).toBe(savedScale);
  });

  it('syncs appearance updates pushed from the external console storage', async () => {
    const storage = createStorageStub();
    const root = document.createElement('div');

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage,
      windowController: createWindowControllerSpy(),
    });

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: {
        ...DEFAULT_PET_REST_CONFIG,
        idleRestDelayMs: 5000,
        restDurationMs: 2500,
      },
      appearanceSources: {
        idle: 'data:image/png;base64,custom-idle',
      },
    });

    window.dispatchEvent(new StorageEvent('storage', {
      key: 'z-pet:preferences',
      newValue: storage.getItem('z-pet:preferences'),
    }));
    await flushMicrotasks(4);

    expect(root.querySelector<HTMLImageElement>('.pet-card__face--front .pet-image')?.getAttribute('src')).toBe('data:image/png;base64,custom-idle');
  });

  it('restores custom sprite replacements on remount from persisted preferences', async () => {
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        idle: 'data:image/png;base64,custom-idle',
      },
    });

    const remountRoot = document.createElement('div');
    await mountPetApp(remountRoot, {
      appearance: createTestAppearance(),
      storage,
      windowController: createWindowControllerSpy(),
    });

    expect(remountRoot.querySelector<HTMLImageElement>('.pet-card__face--front .pet-image')?.getAttribute('src')).toBe('data:image/png;base64,custom-idle');
  });

  it.each([
    ['top-left', { x: 40, y: 40 }],
    ['top-right', { x: 160, y: 40 }],
    ['bottom-left', { x: 40, y: 160 }],
    ['bottom-right', { x: 160, y: 160 }],
  ])('grows the pet when the %s resize grip is dragged outward', async (corner, endPoint) => {
    const root = document.createElement('div');

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController: createWindowControllerSpy(),
    });

    enterResizeMode(root);

    const resizeHandle = getResizeHandle(root, corner);
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      clientX: 100,
      clientY: 100,
    }));
    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      clientX: endPoint.x,
      clientY: endPoint.y,
    }));
    window.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true,
      clientX: endPoint.x,
      clientY: endPoint.y,
    }));

    expect(Number(root.style.getPropertyValue('--pet-scale'))).toBeGreaterThan(1);
  });

  it('keeps growing from the dominant outward axis on an imperfect top-left corner drag', async () => {
    const root = document.createElement('div');

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController: createWindowControllerSpy(),
    });

    enterResizeMode(root);

    const resizeHandle = getResizeHandle(root, 'top-left');
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      clientX: 100,
      clientY: 100,
    }));
    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      clientX: 40,
      clientY: 140,
    }));
    window.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true,
      clientX: 40,
      clientY: 140,
    }));

    expect(Number(root.style.getPropertyValue('--pet-scale'))).toBeGreaterThan(1.2);
  });

  it.each([
    ['top-left', { x: 160, y: 160 }],
    ['top-right', { x: 40, y: 160 }],
    ['bottom-left', { x: 160, y: 40 }],
    ['bottom-right', { x: 40, y: 40 }],
  ])('shrinks the pet when the %s resize grip is dragged inward', async (corner, endPoint) => {
    const root = document.createElement('div');

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController: createWindowControllerSpy(),
    });

    enterResizeMode(root);

    const resizeHandle = getResizeHandle(root, corner);
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      clientX: 100,
      clientY: 100,
    }));
    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      clientX: endPoint.x,
      clientY: endPoint.y,
    }));
    window.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true,
      clientX: endPoint.x,
      clientY: endPoint.y,
    }));

    expect(Number(root.style.getPropertyValue('--pet-scale'))).toBeLessThan(1);
  });

  it('applies the resized scale even when saving preferences throws', async () => {
    const root = document.createElement('div');
    const storage = {
      getItem(): string | null {
        return null;
      },
      setItem(): void {
        throw new Error('quota exceeded');
      },
    } as unknown as Storage;

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage,
      windowController: createWindowControllerSpy(),
    });

    enterResizeMode(root);

    const resizeHandle = getResizeHandle(root, 'bottom-right');
    resizeHandle?.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      clientX: 100,
      clientY: 100,
    }));
    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      clientX: 160,
      clientY: 160,
    }));
    window.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true,
      clientX: 160,
      clientY: 160,
    }));

    expect(() => {
      root.querySelector<HTMLElement>('[data-action="save-resize"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }).not.toThrow();

    expect(Number(root.style.getPropertyValue('--pet-scale'))).toBeGreaterThan(1);
  });

  it('cancels resize edits and restores the saved scale without flipping the pet', async () => {
    const storage = createStorageStub();
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage,
      windowController,
    });

    const card = root.querySelector<HTMLElement>('.pet-card');
    const stage = root.querySelector<HTMLElement>('.pet-stage');

    enterResizeMode(root);

    const resizeHandle = getResizeHandle(root, 'bottom-right');
    resizeHandle?.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      clientX: 100,
      clientY: 100,
    }));
    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      clientX: 160,
      clientY: 160,
    }));
    window.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true,
      clientX: 160,
      clientY: 160,
    }));

    const draftScale = Number(root.style.getPropertyValue('--pet-scale'));
    expect(draftScale).toBeGreaterThan(1);

    card?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(stage?.className).toBe('pet-stage pet--idle');

    root.querySelector<HTMLElement>('[data-action="cancel-resize"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(Number(root.style.getPropertyValue('--pet-scale'))).toBe(1);
    expect(stage?.className).toBe('pet-stage pet--idle');
  });
});
