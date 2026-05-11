// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultPetAppearanceConfig } from './pet-appearance';
import type { PetHitTester } from './runtime/pet-hit-test';
import { loadPetPreferences, savePetPreferences } from './state/pet-preferences';
import {
  DEFAULT_PET_REST_CONFIG,
  PET_FLIP_TRANSITION_MS,
  PET_IDLE_REST_DELAY_JITTER_MS,
  PET_IDLE_REST_DELAY_MS,
  type PetRuntimeCommand,
} from './runtime/pet-runtime-contract';
import type { LogicalPointValue, PetWindowController, PetWindowResizeAnchor, PhysicalPoint } from './shell/pet-window';

const { openPetConsoleWindowMock, openPetChatWindowMock } = vi.hoisted(() => ({
  openPetConsoleWindowMock: vi.fn(async () => undefined),
  openPetChatWindowMock: vi.fn(async () => undefined),
}));

const {
  createPetRuntimeMock,
  createPetRuntimeCallArgs,
  createPetRuntimeDispatches,
  createPetRuntimeImplementation,
} = vi.hoisted(() => ({
  createPetRuntimeMock: vi.fn(),
  createPetRuntimeCallArgs: [] as Array<Record<string, unknown>>,
  createPetRuntimeDispatches: [] as Array<unknown>,
  createPetRuntimeImplementation: { current: null as null | ((options: any) => any) },
}));

vi.mock('./shell/pet-console-window', () => ({
  openPetConsoleWindow: openPetConsoleWindowMock,
}));

vi.mock('./shell/pet-chat-window', () => ({
  openPetChatWindow: openPetChatWindowMock,
}));

vi.mock('./runtime/pet-runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./runtime/pet-runtime')>();

  createPetRuntimeImplementation.current = (options) => {
    createPetRuntimeCallArgs.push(options as Record<string, unknown>);

    const runtime = actual.createPetRuntime(options);
    return {
      ...runtime,
      async dispatch(command: PetRuntimeCommand) {
        createPetRuntimeDispatches.push(command);
        return runtime.dispatch(command);
      },
    };
  };

  createPetRuntimeMock.mockImplementation(createPetRuntimeImplementation.current);

  return {
    ...actual,
    createPetRuntime: createPetRuntimeMock,
  };
});

import {
  createPetRuntimeProjection,
  mountPetApp,
  resolvePetLayoutContract,
} from './pet-app';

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
  showWindowCalls: number;
  startDraggingCalls: number;
  startResizingCalls: string[];
  closeWindowCalls: number;
  centerWindowCalls: number;
  syncWindowSizeCalls: Array<{ width: number; height: number }>;
  syncWindowSizeCenterCalls: Array<{ width: number; height: number }>;
  syncWindowSizeBottomCenterCalls: Array<{ width: number; height: number }>;
  syncWindowSizeAnchorCalls: PetWindowResizeAnchor[];
  syncWindowSizePointCalls: Array<{ current: LogicalPointValue; next: LogicalPointValue }>;
  setWindowOuterPositionCalls: PhysicalPoint[];
  saveWindowOuterPositionCalls: PhysicalPoint[];
  loadSavedWindowOuterPositionCalls: number;
  savedWindowOuterPosition: PhysicalPoint | null;
  windowOperationCalls: string[];
  minWindowSizeCalls: Array<{ width: number; height: number } | null>;
  cursorPosition: PhysicalPoint | null;
  windowOuterPosition: PhysicalPoint | null;
  windowOuterSize: { width: number; height: number };
  scaleFactor: number;
  triggerFocusChange: (focused: boolean) => Promise<void>;
  triggerResize: (size: { width: number; height: number }) => Promise<void>;
  triggerScaleChange: () => Promise<void>;
  triggerMove: (position: PhysicalPoint) => Promise<void>;
} {
  const setInteractiveCalls: boolean[] = [];
  const focusChangeHandlers = new Set<(focused: boolean) => void | Promise<void>>();
  const resizeHandlers = new Set<(size: { width: number; height: number }) => void | Promise<void>>();
  const scaleChangeHandlers = new Set<(scaleFactor: number) => void | Promise<void>>();
  const moveHandlers = new Set<(position: PhysicalPoint) => void | Promise<void>>();
  const windowOperationCalls: string[] = [];

  return {
    setInteractiveCalls,
    focusWindowCalls: 0,
    showWindowCalls: 0,
    startDraggingCalls: 0,
    startResizingCalls: [],
    closeWindowCalls: 0,
    centerWindowCalls: 0,
    syncWindowSizeCalls: [],
    syncWindowSizeCenterCalls: [],
    syncWindowSizeBottomCenterCalls: [],
    syncWindowSizeAnchorCalls: [],
    syncWindowSizePointCalls: [],
    setWindowOuterPositionCalls: [],
    saveWindowOuterPositionCalls: [],
    loadSavedWindowOuterPositionCalls: 0,
    savedWindowOuterPosition: null,
    windowOperationCalls,
    minWindowSizeCalls: [],
    cursorPosition: null,
    windowOuterPosition: { x: 0, y: 0 },
    windowOuterSize: { width: 360, height: 480 },
    scaleFactor: 1,
    async setInteractive(interactive: boolean): Promise<void> {
      setInteractiveCalls.push(interactive);
    },
    async focusWindow(): Promise<void> {
      this.focusWindowCalls += 1;
    },
    async showWindow(): Promise<void> {
      windowOperationCalls.push('show-window');
      this.showWindowCalls += 1;
    },
    async centerWindow(): Promise<void> {
      windowOperationCalls.push('center-window');
      this.centerWindowCalls += 1;
    },
    async loadSavedWindowOuterPosition(): Promise<PhysicalPoint | null> {
      this.loadSavedWindowOuterPositionCalls += 1;
      return this.savedWindowOuterPosition;
    },
    async startDragging(): Promise<void> {
      this.startDraggingCalls += 1;
    },
    async startResizing(corner: Parameters<NonNullable<PetWindowController['startResizing']>>[0]): Promise<boolean> {
      this.startResizingCalls.push(corner);
      return true;
    },
    async setMinWindowSize(size): Promise<void> {
      this.minWindowSizeCalls.push(size);
    },
    async closeWindow(): Promise<void> {
      this.closeWindowCalls += 1;
    },
    async syncWindowSizeKeepingBottomCenter(size): Promise<void> {
      windowOperationCalls.push('sync-window-size');
      this.syncWindowSizeCalls.push(size);
      this.syncWindowSizeBottomCenterCalls.push(size);
      this.syncWindowSizeAnchorCalls.push('bottom-center');
      this.windowOuterSize = size;
    },
    async syncWindowSizeKeepingCenter(size): Promise<void> {
      windowOperationCalls.push('sync-window-size');
      this.syncWindowSizeCalls.push(size);
      this.syncWindowSizeCenterCalls.push(size);
      this.windowOuterSize = size;
    },
    async syncWindowSizeKeepingAnchor(size, anchor): Promise<void> {
      if (anchor === 'bottom-center') {
        await this.syncWindowSizeKeepingBottomCenter(size);
        return;
      }

      windowOperationCalls.push('sync-window-size');
      this.syncWindowSizeCalls.push(size);
      this.syncWindowSizeAnchorCalls.push(anchor);
      this.windowOuterSize = size;
    },
    async syncWindowSizeKeepingPoint(size, anchor): Promise<void> {
      windowOperationCalls.push('sync-window-size');
      this.syncWindowSizeCalls.push(size);
      this.syncWindowSizePointCalls.push({
        current: anchor.current,
        next: anchor.next ?? anchor.current,
      });
      this.windowOuterSize = size;
    },
    async setWindowOuterPosition(position): Promise<void> {
      windowOperationCalls.push('set-window-position');
      this.setWindowOuterPositionCalls.push(position);
      this.windowOuterPosition = position;
    },
    async saveWindowOuterPosition(position): Promise<void> {
      windowOperationCalls.push('save-window-position');
      this.saveWindowOuterPositionCalls.push({
        x: Math.round(position.x),
        y: Math.round(position.y),
      });
    },
    async getWindowOuterSize(): Promise<{ width: number; height: number }> {
      return this.windowOuterSize;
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
    async onResized(handler: (size: { width: number; height: number }) => void | Promise<void>): Promise<() => void> {
      resizeHandlers.add(handler);

      return () => {
        resizeHandlers.delete(handler);
      };
    },
    async triggerResize(size: { width: number; height: number }): Promise<void> {
      this.windowOuterSize = size;
      for (const handler of resizeHandlers) {
        await handler(size);
      }
    },
    async onScaleChanged(handler: (scaleFactor: number) => void | Promise<void>): Promise<() => void> {
      scaleChangeHandlers.add(handler);

      return () => {
        scaleChangeHandlers.delete(handler);
      };
    },
    async triggerScaleChange(): Promise<void> {
      for (const handler of scaleChangeHandlers) {
        await handler(this.scaleFactor);
      }
    },
    async onMoved(handler: (position: PhysicalPoint) => void | Promise<void>): Promise<() => void> {
      moveHandlers.add(handler);

      return () => {
        moveHandlers.delete(handler);
      };
    },
    async triggerMove(position: PhysicalPoint): Promise<void> {
      this.windowOuterPosition = position;
      for (const handler of moveHandlers) {
        await handler(position);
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
      'rest-popsicle': true,
      'rest-looking': true,
      'feedback-head-pat': true,
      'feedback-shy': true,
      'feedback-phone-call': true,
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
    'rest-popsicle': '/src/assets/pet-rest-popsicle.webp',
    'rest-looking': '/src/assets/pet-rest-looking.webp',
    'feedback-head-pat': '/src/assets/pet-feedback-head-pat.webp',
    'feedback-shy': '/src/assets/pet-feedback-shy.webp',
    'feedback-phone-call': '/src/assets/pet-feedback-phone-call.webp',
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

function openChatWindowFromMenu(root: HTMLElement): HTMLElement {
  const menu = openContextMenu(root);
  root.querySelector<HTMLElement>('[data-action="open-chat"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  return menu;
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

function resolveSubjectFrameAnchorPointForTest(
	petScale: number,
	isEditing: boolean,
	anchor: PetWindowResizeAnchor,
): LogicalPointValue {
	const contract = resolvePetLayoutContract(petScale, isEditing);
	const left = contract.subjectFrameOffset.x;
	const top = contract.subjectFrameOffset.y;
	const right = left + contract.subjectFrameSize.width;
	const bottom = top + contract.subjectFrameSize.height;

	switch (anchor) {
		case 'top-left':
			return { x: left, y: top };
		case 'top-right':
			return { x: right, y: top };
		case 'bottom-left':
			return { x: left, y: bottom };
		case 'bottom-center':
			return { x: left + contract.subjectFrameSize.width / 2, y: bottom };
		case 'bottom-right':
			return { x: right, y: bottom };
	}
}

function resolveCenteredSubjectFrameAnchorPointForTest(
	windowSize: { width: number; height: number } | undefined,
	petScale: number,
	anchor: PetWindowResizeAnchor,
): LogicalPointValue | undefined {
	if (!windowSize) {
		return undefined;
	}

	const { subjectFrameSize } = resolvePetLayoutContract(petScale, true);
	const left = (windowSize.width - subjectFrameSize.width) / 2;
	const top = (windowSize.height - subjectFrameSize.height) / 2;
	const right = left + subjectFrameSize.width;
	const bottom = top + subjectFrameSize.height;

	switch (anchor) {
		case 'top-left':
			return { x: left, y: top };
		case 'top-right':
			return { x: right, y: top };
		case 'bottom-left':
			return { x: left, y: bottom };
		case 'bottom-center':
			return { x: left + subjectFrameSize.width / 2, y: bottom };
		case 'bottom-right':
			return { x: right, y: bottom };
	}
}

describe('pet-app', () => {
  describe('resolvePetLayoutContract', () => {
    it('returns the centered default layout contract at scale 1', () => {
      expect(resolvePetLayoutContract(1, false)).toEqual({
        safeInsets: {
          top: 72,
          right: 72,
          bottom: 72,
          left: 72,
        },
        controlAllowance: {
          width: 0,
          height: 0,
        },
        subjectFrameSize: {
          width: 320,
          height: 440,
        },
        subjectFrameOffset: {
          x: 72,
          y: 72,
        },
        subjectFrameCenter: {
          x: 232,
          y: 292,
        },
        windowSize: {
          width: 464,
          height: 584,
        },
      });
    });

    it('adds edit-mode control allowance as reserved space below a stable subject frame', () => {
      const restingContract = resolvePetLayoutContract(1.5, false);
      const editingContract = resolvePetLayoutContract(1.5, true);

      expect(editingContract.safeInsets).toEqual({
        top: 72,
        right: 72,
        bottom: 72,
        left: 72,
      });
      expect(editingContract.controlAllowance).toEqual({
        width: 0,
        height: 114,
      });
      expect(editingContract.windowSize).toEqual({
        width: 624,
        height: 918,
      });
      expect(editingContract.windowSize.height).toBeGreaterThan(restingContract.windowSize.height);
      expect(editingContract.subjectFrameSize).toEqual({
        width: 480,
        height: 660,
      });
      expect(editingContract.subjectFrameOffset).toEqual({
        x: (editingContract.windowSize.width - editingContract.subjectFrameSize.width) / 2,
        y: editingContract.safeInsets.top,
      });
      expect(editingContract.subjectFrameCenter).toEqual({
        x: restingContract.subjectFrameCenter.x,
        y: restingContract.subjectFrameCenter.y,
      });
      expect(editingContract.subjectFrameOffset.x).toBe(restingContract.subjectFrameOffset.x);
      expect(editingContract.subjectFrameOffset.y).toBe(restingContract.subjectFrameOffset.y);
      expect(
        editingContract.windowSize.height
          - (editingContract.subjectFrameOffset.y + editingContract.subjectFrameSize.height + editingContract.safeInsets.bottom),
      ).toBe(editingContract.controlAllowance.height);
    });
  });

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
	if (createPetRuntimeImplementation.current) {
		createPetRuntimeMock.mockImplementation(createPetRuntimeImplementation.current);
	}
	createPetRuntimeMock.mockClear();
	createPetRuntimeCallArgs.length = 0;
	createPetRuntimeDispatches.length = 0;
  });

  it('enters the head-pat feedback pose when the mounted pet card is clicked within the configured head area', async () => {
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

    vi.spyOn(card!, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      width: 120,
      height: 300,
      top: 0,
      right: 120,
      bottom: 300,
      left: 0,
      toJSON: () => ({}),
    });

    await flushMicrotasks();

    expect(windowController.setInteractiveCalls).toEqual([false]);
    expect(stage?.className).toBe('pet-stage pet--idle');
    expect(root.querySelectorAll('.pet-image')).toHaveLength(2);
    expect(frontImage?.getAttribute('src')).toBe('/src/assets/pet-idle.webp');
    expect(backImage?.getAttribute('src')).toBe('/src/assets/pet-idle.webp');

    card?.dispatchEvent(new MouseEvent('click', { bubbles: true, clientY: 10 }));

    expect(root.querySelector('.pet-stage')).toBe(stage);
    expect(stage?.className).toBe('pet-stage pet--feedback-head-pat');
    expect(card?.classList.contains('pet-card--back-visible')).toBe(true);
    expect(frontImage?.getAttribute('src')).toBe('/src/assets/pet-idle.webp');
    expect(backImage?.getAttribute('src')).toBe('/src/assets/pet-feedback-head-pat.webp');

    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

    expect(frontImage?.getAttribute('src')).toBe('/src/assets/pet-feedback-head-pat.webp');
    expect(backImage?.getAttribute('src')).toBe('/src/assets/pet-feedback-head-pat.webp');

    expect(windowController.setInteractiveCalls).toEqual([false]);
  });

  it('enters the shy feedback pose when the mounted pet card is clicked below the configured head area from preferences', async () => {
    const root = document.createElement('div');
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      dividerPercent: 20,
    });

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage,
      windowController: createWindowControllerSpy(),
    });

    const stage = root.querySelector<HTMLElement>('.pet-stage');
    const card = root.querySelector<HTMLElement>('.pet-card');

    vi.spyOn(card!, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      width: 120,
      height: 300,
      top: 0,
      right: 120,
      bottom: 300,
      left: 0,
      toJSON: () => ({}),
    });

    await flushMicrotasks();
    card?.dispatchEvent(new MouseEvent('click', { bubbles: true, clientY: 80 }));

    expect(stage?.className).toBe('pet-stage pet--feedback-shy');
    expect(card?.classList.contains('pet-card--back-visible')).toBe(true);

    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

    expect(card?.classList.contains('pet-card--flipping')).toBe(false);
    expect(card?.classList.contains('pet-card--back-visible')).toBe(true);
    expect(getVisiblePetImage(root)?.getAttribute('src')).toBe('/src/assets/pet-feedback-shy.webp');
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

    vi.spyOn(card!, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      width: 120,
      height: 300,
      top: 0,
      right: 120,
      bottom: 300,
      left: 0,
      toJSON: () => ({}),
    });

    await Promise.resolve();

    card?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 24, clientY: 24 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 24, clientY: 24 }));
    card?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(windowController.startDraggingCalls).toBe(1);
    expect(stage?.className).toBe('pet-stage pet--idle');
  });

  it('restores the saved desktop pet window position after the initial layout sync', async () => {
    const storage = createStorageStub();
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      dividerPercent: 50,
      localAppState: {
        petScale: 1,
        galleryItems: [],
        gallerySystemItemNames: {},
        dividerPercent: 50,
        petWindowPosition: { x: 240, y: -120 },
      },
    });

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage,
      windowController,
    });
    await flushMicrotasks();

    expect(windowController.windowOperationCalls).toEqual([
      'sync-window-size',
      'save-window-position',
      'set-window-position',
      'show-window',
    ]);
    expect(windowController.setWindowOuterPositionCalls).toEqual([{ x: 240, y: -120 }]);
    expect(windowController.saveWindowOuterPositionCalls).toEqual([{ x: 240, y: -120 }]);
    expect(windowController.showWindowCalls).toBe(1);
  });

  it('uses shell desktop pet window state over legacy positions before revealing the window', async () => {
    const storage = createStorageStub();
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();
    windowController.savedWindowOuterPosition = { x: 480, y: 180 };

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      dividerPercent: 50,
      localAppState: {
        petScale: 1,
        galleryItems: [],
        gallerySystemItemNames: {},
        dividerPercent: 50,
        petWindowPosition: { x: 240, y: -120 },
      },
    });

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage,
      windowController,
    });
    await flushMicrotasks();

    expect(windowController.windowOperationCalls).toEqual([
      'sync-window-size',
      'set-window-position',
      'show-window',
    ]);
    expect(windowController.loadSavedWindowOuterPositionCalls).toBe(1);
    expect(windowController.saveWindowOuterPositionCalls).toEqual([]);
    expect(windowController.setWindowOuterPositionCalls).toEqual([{ x: 480, y: 180 }]);
  });

  it('ignores legacy desktop pet window positions outside the current screen before revealing', async () => {
    const storage = createStorageStub();
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    Object.defineProperty(window.screen, 'availWidth', {
      configurable: true,
      value: 1440,
    });
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 900,
    });

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      dividerPercent: 50,
      localAppState: {
        petScale: 1,
        galleryItems: [],
        gallerySystemItemNames: {},
        dividerPercent: 50,
        petWindowPosition: { x: 1184, y: 2566 },
      },
    });

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage,
      windowController,
    });
    await flushMicrotasks();

    expect(windowController.windowOperationCalls).toEqual([
      'sync-window-size',
      'set-window-position',
      'save-window-position',
      'show-window',
    ]);
    expect(windowController.setWindowOuterPositionCalls).toEqual([{ x: 488, y: 158 }]);
    expect(windowController.saveWindowOuterPositionCalls).toEqual([{ x: 488, y: 158 }]);
    expect(windowController.centerWindowCalls).toBe(0);
    expect(windowController.showWindowCalls).toBe(1);
  });

  it('shows the desktop pet window only after the initial layout sync when no saved position exists', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });
    await flushMicrotasks();

    expect(windowController.windowOperationCalls).toEqual([
      'sync-window-size',
      'set-window-position',
      'save-window-position',
      'show-window',
    ]);
    expect(windowController.setWindowOuterPositionCalls).toEqual([{ x: 488, y: 508 }]);
    expect(windowController.saveWindowOuterPositionCalls).toEqual([{ x: 488, y: 508 }]);
    expect(windowController.centerWindowCalls).toBe(0);
    expect(windowController.showWindowCalls).toBe(1);
  });

  it('saves moved desktop pet window positions into local app state', async () => {
    const storage = createStorageStub();
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage,
      windowController,
    });

    await windowController.triggerMove({ x: 320, y: 240 });

    expect(loadPetPreferences(storage).localAppState.petWindowPosition).toEqual({ x: 320, y: 240 });
    expect(windowController.saveWindowOuterPositionCalls).toContainEqual({ x: 320, y: 240 });
  });

  it('keeps the resize draft scale when moving the desktop pet during resize editing', async () => {
    vi.stubGlobal('__TAURI_INTERNALS__', {});
    vi.spyOn(window.navigator, 'platform', 'get').mockReturnValue('Win32');
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');

    const storage = createStorageStub();
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage,
      windowController,
    });

    enterResizeMode(root);
    await flushMicrotasks();

    const resizeHandle = getResizeHandle(root, 'bottom-right');
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      screenX: 600,
      screenY: 500,
    }));
    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      screenX: 660,
      screenY: 560,
    }));

    const draftScale = Number(root.style.getPropertyValue('--pet-scale'));
    expect(draftScale).toBeGreaterThan(1);

    await windowController.triggerMove({ x: 320, y: 240 });

    expect(Number(root.style.getPropertyValue('--pet-scale'))).toBeCloseTo(draftScale, 3);
    expect(loadPetPreferences(storage).petScale).toBe(1);
    expect(loadPetPreferences(storage).localAppState.petWindowPosition).toEqual({ x: 320, y: 240 });
  });

  it('does not start dragging from centered stage whitespace when movement crosses the drag threshold', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      windowController,
    });

    const stage = root.querySelector<HTMLElement>('.pet-stage');
    const centralStage = root.querySelector<HTMLElement>('.pet-central-stage');

    await Promise.resolve();

    centralStage?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 24, clientY: 24 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 24, clientY: 24 }));

    expect(windowController.startDraggingCalls).toBe(0);
    expect(stage?.className).toBe('pet-stage pet--idle');
  });

  it('does not start dragging from resize overlay whitespace when movement crosses the drag threshold', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    enterResizeMode(root);

    const resizeOverlay = root.querySelector<HTMLElement>('.pet-resize-overlay');
    const visualFrame = root.querySelector<HTMLElement>('.pet-visual-frame');

    await Promise.resolve();

    visualFrame?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 24, clientY: 24 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 24, clientY: 24 }));

    expect(resizeOverlay?.hidden).toBe(false);
    expect(windowController.startDraggingCalls).toBe(0);
  });

  it('keeps click-to-feedback when movement stays below the drag threshold', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      windowController,
    });

    const stage = root.querySelector<HTMLElement>('.pet-stage');
    const card = root.querySelector<HTMLElement>('.pet-card');

    vi.spyOn(card!, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      width: 120,
      height: 300,
      top: 0,
      right: 120,
      bottom: 300,
      left: 0,
      toJSON: () => ({}),
    });

    await Promise.resolve();

    card?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 13, clientY: 13 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 13, clientY: 13 }));
    card?.dispatchEvent(new MouseEvent('click', { bubbles: true, clientY: 10 }));

    expect(windowController.startDraggingCalls).toBe(0);
    expect(stage?.className).toBe('pet-stage pet--feedback-head-pat');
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

    windowController.cursorPosition = {
      x: (windowController.windowOuterPosition?.x ?? 0) + 60,
      y: (windowController.windowOuterPosition?.y ?? 0) + 80,
    };
    await vi.advanceTimersByTimeAsync(120);

    expect(windowController.setInteractiveCalls).toContain(true);

    windowController.cursorPosition = {
      x: (windowController.windowOuterPosition?.x ?? 0) + 400,
      y: (windowController.windowOuterPosition?.y ?? 0) + 400,
    };
    await vi.advanceTimersByTimeAsync(120);

    expect(windowController.setInteractiveCalls[windowController.setInteractiveCalls.length - 1]).toBe(false);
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

    card.dispatchEvent(new MouseEvent('click', { bubbles: true, clientY: 40 }));
    await vi.advanceTimersByTimeAsync(120);

    expect(hitTester.calls).toContain('feedback-head-pat');
    expect(windowController.setInteractiveCalls).toEqual([false, true]);
  });

  it('opens the custom menu on right click and enters resize mode', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 1320,
    });

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    enterResizeMode(root);

    const resizeHandles = Array.from(root.querySelectorAll<HTMLElement>('.pet-resize-handle'));
    const menu = root.querySelector<HTMLElement>('.pet-context-menu');
    const scaleLabel = root.querySelector<HTMLElement>('[data-resize-scale-label]');
    const saveButton = root.querySelector<HTMLElement>('[data-action="save-resize"]');
    const cancelButton = root.querySelector<HTMLElement>('[data-action="cancel-resize"]');

    expect(resizeHandles).toHaveLength(4);
    expect(resizeHandles.map((handle) => handle.dataset.resizeCorner)).toEqual([
      'top-left',
      'top-right',
      'bottom-left',
      'bottom-right',
    ]);
    expect(menu?.hidden).toBe(true);
    expect(resizeHandles.every((handle) => !handle.hidden)).toBe(true);
    expect(scaleLabel?.hidden).toBe(false);
    expect(scaleLabel?.textContent).toBe('53%');
    expect(saveButton?.hidden).toBe(false);
    expect(cancelButton?.hidden).toBe(false);
    expect(getLastItem(windowController.minWindowSizeCalls)).toEqual(
      resolvePetLayoutContract(0.5, true).windowSize,
    );
  });

  it('opens the control console overview from the custom menu settings action', async () => {
    const root = document.createElement('div');

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController: createWindowControllerSpy(),
    });

    openSettingsConsole(root);

    expect(openPetConsoleWindowMock).toHaveBeenCalledTimes(1);
    expect(openPetConsoleWindowMock).toHaveBeenCalledWith();
    expect(root.querySelector<HTMLElement>('.pet-settings-panel')?.hidden).toBe(true);
  });

  it('opens the chat window from the custom menu chat action', async () => {
    const root = document.createElement('div');

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController: createWindowControllerSpy(),
    });

    const menu = openChatWindowFromMenu(root);

    expect(openPetChatWindowMock).toHaveBeenCalledTimes(1);
    expect(openPetChatWindowMock).toHaveBeenCalledWith();
    expect(menu.hidden).toBe(true);
  });

  it('does not render embedded divider controls in the mounted stage settings panel', async () => {
    const root = document.createElement('div');

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController: createWindowControllerSpy(),
    });

    expect(root.querySelector('[data-setting="divider-percent"]')).toBeNull();
    expect(root.querySelector('[data-setting-output="divider-head"]')).toBeNull();
    expect(root.querySelector('[data-setting-output="divider-body"]')).toBeNull();
    expect(root.textContent).not.toContain('分割线调整');
  });

  it('expands the transparent window for resize controls without starting a resize feedback loop', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();
    const restingWindowSize = resolvePetLayoutContract(1, false).windowSize;
    const editingWindowSize = resolvePetLayoutContract(1, true).windowSize;

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    await flushMicrotasks();
    expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(restingWindowSize);

    enterResizeMode(root);
    await vi.waitFor(() => {
      expect(windowController.syncWindowSizeCalls).toContainEqual(editingWindowSize);
    });

    const editLayout = getLastItem(windowController.syncWindowSizeCalls);
    expect(editLayout).toEqual(editingWindowSize);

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

    expect(windowController.startResizingCalls).toEqual(['top-left']);
    expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(editLayout);
    expect(Number(root.style.getPropertyValue('--pet-scale'))).toBe(1);
  });

  it('uses center-stable window syncing for centered-layout resizes outside explicit corner drags', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();
    const restingWindowSize = resolvePetLayoutContract(1, false).windowSize;
    const editingWindowSize = resolvePetLayoutContract(1, true).windowSize;

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    await flushMicrotasks();
    expect(windowController.syncWindowSizeCenterCalls).toContainEqual(restingWindowSize);
    expect(windowController.syncWindowSizeBottomCenterCalls).toEqual([]);

    enterResizeMode(root);
    await vi.waitFor(() => {
      expect(windowController.syncWindowSizeCenterCalls).toContainEqual(editingWindowSize);
    });

    expect(windowController.syncWindowSizeBottomCenterCalls).toEqual([]);
    expect(windowController.syncWindowSizeAnchorCalls).toEqual([]);
  });

  it('uses center-stable correction after native resize events when no resize corner is active', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();
    const editingWindowSize = resolvePetLayoutContract(1, true).windowSize;
    const nativeResizeSize = {
      width: editingWindowSize.width + 24,
      height: editingWindowSize.height + 12,
    };

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    enterResizeMode(root);
    await vi.waitFor(() => {
      expect(windowController.syncWindowSizeCenterCalls).toContainEqual(editingWindowSize);
    });

    const centerCallCountBeforeCorrection = windowController.syncWindowSizeCenterCalls.length;

    await windowController.triggerResize(nativeResizeSize);

    await vi.waitFor(() => {
      expect(windowController.syncWindowSizeCenterCalls).toHaveLength(centerCallCountBeforeCorrection + 1);
    });

    expect(getLastItem(windowController.syncWindowSizeCenterCalls)).not.toEqual(nativeResizeSize);
    expect(getLastItem(windowController.syncWindowSizeCenterCalls)).toEqual(windowController.windowOuterSize);
    expect(windowController.syncWindowSizeBottomCenterCalls).toEqual([]);
    expect(windowController.syncWindowSizeAnchorCalls).toEqual([]);
  });

  it('keeps the existing pet scale when the edit-mode layout resize event is reported back', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();
    const editingWindowSize = resolvePetLayoutContract(1, true).windowSize;

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    enterResizeMode(root);
    const scaleLabelBeforeResizeEvent = root.querySelector<HTMLElement>('[data-resize-scale-label]')?.textContent;
    await windowController.triggerResize(editingWindowSize);

    expect(Number(root.style.getPropertyValue('--pet-scale'))).toBeCloseTo(1, 3);
    expect(root.querySelector<HTMLElement>('[data-resize-scale-label]')?.textContent).toBe(scaleLabelBeforeResizeEvent);
  });

  it('refreshes pet scale styles when the host display scale factor changes', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    const stage = root.querySelector<HTMLElement>('.pet-stage');
    if (!stage) {
      throw new Error('Expected mounted pet stage to exist');
    }

    root.style.setProperty('--pet-scale', 'stale');
    stage.style.setProperty('--pet-scale', 'stale');
    root.style.setProperty('--pet-subject-frame-width', '1px');
    stage.style.setProperty('--pet-subject-frame-width', '1px');

    await windowController.triggerScaleChange();

    expect(root.style.getPropertyValue('--pet-scale')).toBe('1');
    expect(stage.style.getPropertyValue('--pet-scale')).toBe('1');
    expect(root.style.getPropertyValue('--pet-subject-frame-width')).toBe('320px');
    expect(stage.style.getPropertyValue('--pet-subject-frame-width')).toBe('320px');
  });

  it('updates the preview scale from native resize events instead of pointer geometry', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();
    const targetScale = 1.1;
    const nativeResizeSize = resolvePetLayoutContract(targetScale, true).windowSize;

    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 1320,
    });

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    enterResizeMode(root);

    const scaleLabel = root.querySelector<HTMLElement>('[data-resize-scale-label]');

    const resizeHandle = getResizeHandle(root, 'bottom-right');
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      clientX: 100,
      clientY: 100,
    }));

    await windowController.triggerResize(nativeResizeSize);

    expect(Number(root.style.getPropertyValue('--pet-scale'))).toBeCloseTo(targetScale, 3);
    expect(scaleLabel?.textContent).toBeTruthy();
  });

  it('uses manual resize on Windows so dragging inward past 5% stays locked at the minimum layout', async () => {
    vi.stubGlobal('__TAURI_INTERNALS__', {});
    vi.spyOn(window.navigator, 'platform', 'get').mockReturnValue('Win32');
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');

    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();
    const minimumEditingLayout = resolvePetLayoutContract(0.5, true).windowSize;

    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 1320,
    });

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    enterResizeMode(root);
    await flushMicrotasks();

    const resizeHandle = getResizeHandle(root, 'bottom-right');
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      screenX: 600,
      screenY: 500,
    }));

    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      screenX: 0,
      screenY: 0,
    }));
    expect(getLastItem(windowController.syncWindowSizeCalls)).not.toEqual(minimumEditingLayout);

    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      screenX: -240,
      screenY: -240,
    }));

    expect(windowController.startResizingCalls).toEqual([]);
    expect(Number(root.style.getPropertyValue('--pet-scale'))).toBe(0.5);
    expect(getLastItem(windowController.syncWindowSizeCalls)).not.toEqual(minimumEditingLayout);

    window.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true,
      screenX: -240,
      screenY: -240,
    }));

    expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(minimumEditingLayout);
  });

  it.each([
    ['top-left', 'bottom-right'],
    ['top-right', 'bottom-left'],
    ['bottom-left', 'top-right'],
    ['bottom-right', 'top-left'],
  ] as const)('defers Windows manual resize window sync until mouseup from %s', async (corner, expectedAnchor) => {
    vi.stubGlobal('__TAURI_INTERNALS__', {});
    vi.spyOn(window.navigator, 'platform', 'get').mockReturnValue('Win32');
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');

    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 1320,
    });

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    enterResizeMode(root);
    await flushMicrotasks();
    const syncCallCountBeforeDrag = windowController.syncWindowSizeCalls.length;

    const resizeHandle = getResizeHandle(root, corner);
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      screenX: 600,
      screenY: 500,
    }));
    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      screenX: corner.includes('left') ? 540 : 660,
      screenY: corner.includes('top') ? 440 : 560,
    }));

    expect(windowController.syncWindowSizeCalls).toHaveLength(syncCallCountBeforeDrag);
    expect(getLastItem(windowController.syncWindowSizeAnchorCalls)).not.toBe(expectedAnchor);

    window.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true,
      screenX: corner.includes('left') ? 540 : 660,
      screenY: corner.includes('top') ? 440 : 560,
    }));

    expect(getLastItem(windowController.syncWindowSizeAnchorCalls)).not.toBe(expectedAnchor);
    expect(getLastItem(windowController.syncWindowSizePointCalls)).toEqual({
      current: resolveCenteredSubjectFrameAnchorPointForTest(
        getLastItem(windowController.syncWindowSizeCalls.slice(0, syncCallCountBeforeDrag)),
        Number(root.style.getPropertyValue('--pet-scale')),
        expectedAnchor,
      ),
      next: resolveSubjectFrameAnchorPointForTest(
        Number(root.style.getPropertyValue('--pet-scale')),
        true,
        expectedAnchor,
      ),
    });

    const syncCallCountAfterMouseUp = windowController.syncWindowSizeCalls.length;
    await windowController.triggerResize(resolvePetLayoutContract(Number(root.style.getPropertyValue('--pet-scale')), true).windowSize);
    expect(windowController.syncWindowSizeCalls).toHaveLength(syncCallCountAfterMouseUp);
  });

  it('keeps the preview scale inside the available window height during manual Windows resize drags', async () => {
    vi.stubGlobal('__TAURI_INTERNALS__', {});
    vi.spyOn(window.navigator, 'platform', 'get').mockReturnValue('Win32');
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');

    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();
    const nativeResizeSize = { width: 540, height: 620 };
    const widthOnlyScale = (nativeResizeSize.width - (72 * 2)) / 320;

    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 1320,
    });

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    enterResizeMode(root);
    await flushMicrotasks();

    const resizeHandle = getResizeHandle(root, 'bottom-right');
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      screenX: 600,
      screenY: 500,
    }));
    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      screenX: 540,
      screenY: 536,
    }));

    const appliedScale = Number(root.style.getPropertyValue('--pet-scale'));
    const expectedLayout = resolvePetLayoutContract(appliedScale, true).windowSize;

    expect(appliedScale).toBeLessThan(widthOnlyScale);
    expect(expectedLayout.height).toBeLessThanOrEqual(nativeResizeSize.height);
    expect(expectedLayout.width).toBeLessThanOrEqual(nativeResizeSize.width);
  });

  it('suppresses echoed native resize feedback after a Windows manual resize drag begins', async () => {
    vi.stubGlobal('__TAURI_INTERNALS__', {});
    vi.spyOn(window.navigator, 'platform', 'get').mockReturnValue('Win32');
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');

    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();
    const echoedNativeScale = 1.1;
    const echoedNativeResizeSize = resolvePetLayoutContract(echoedNativeScale, true).windowSize;

    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 1320,
    });

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    enterResizeMode(root);
    await flushMicrotasks();

    const resizeHandle = getResizeHandle(root, 'bottom-right');
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      screenX: 600,
      screenY: 500,
    }));
    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      screenX: 540,
      screenY: 536,
    }));

    const previewScaleBeforeEcho = Number(root.style.getPropertyValue('--pet-scale'));
    const scaleLabelBeforeEcho = root.querySelector<HTMLElement>('[data-resize-scale-label]')?.textContent;
    const syncCallCountBeforeEcho = windowController.syncWindowSizeCalls.length;

    await windowController.triggerResize(echoedNativeResizeSize);

    expect(Number(root.style.getPropertyValue('--pet-scale'))).toBeCloseTo(previewScaleBeforeEcho, 3);
    expect(root.querySelector<HTMLElement>('[data-resize-scale-label]')?.textContent).toBe(scaleLabelBeforeEcho);
    expect(windowController.syncWindowSizeCalls).toHaveLength(syncCallCountBeforeEcho);
    expect(getLastItem(windowController.syncWindowSizeCalls)).not.toEqual(echoedNativeResizeSize);
  });

  it('keeps the opposite corner fixed when correcting a native resize while a left-bottom drag is active', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();
    const editingWindowSize = resolvePetLayoutContract(1, true).windowSize;
    const nativeResizeSize = {
      width: editingWindowSize.width + 24,
      height: editingWindowSize.height + 12,
    };

    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 1320,
    });

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    enterResizeMode(root);

    const resizeHandle = getResizeHandle(root, 'bottom-left');
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      clientX: 100,
      clientY: 100,
    }));

    await windowController.triggerResize(nativeResizeSize);

    expect(getLastItem(windowController.syncWindowSizeAnchorCalls)).toBe('top-right');
  });

  it('starts native resize dragging from the handle instead of queuing manual window syncs', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();
    const restingWindowSize = resolvePetLayoutContract(1, false).windowSize;
    const editingWindowSize = resolvePetLayoutContract(1, true).windowSize;

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(restingWindowSize);

    enterResizeMode(root);
    await flushMicrotasks();
    const syncCallCountBeforeResize = windowController.syncWindowSizeCalls.length;
    expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(editingWindowSize);

    const resizeHandle = getResizeHandle(root, 'bottom-right');
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      clientX: 100,
      clientY: 100,
      screenX: 600,
      screenY: 500,
    }));

    expect(windowController.startResizingCalls).toEqual(['bottom-right']);
    expect(windowController.syncWindowSizeCalls).toHaveLength(syncCallCountBeforeResize);
  });

  it('caps native resize growth so the pet stage never exceeds half the screen height', async () => {
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 1200,
    });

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

    await windowController.triggerResize({ width: 1000, height: 1300 });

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

    expect(getLastItem(windowController.minWindowSizeCalls)).toBeNull();
    expect(stage?.className).toBe('pet-stage pet--idle');

    await vi.advanceTimersByTimeAsync(1);

    expect(stage?.className).toBe('pet-stage pet--rest-phone');
  });

  it('keeps the context menu inside the viewport bounds with shadow-safe insets', async () => {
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

    expect(Number.parseFloat(menu.style.left)).toBeLessThanOrEqual(window.innerWidth - 108 - 18);
    expect(Number.parseFloat(menu.style.top)).toBeLessThanOrEqual(window.innerHeight - 44 - 18);

    card?.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 0,
      clientY: 0,
    }));

    expect(Number.parseFloat(menu.style.left)).toBeGreaterThanOrEqual(18);
    expect(Number.parseFloat(menu.style.top)).toBeGreaterThanOrEqual(18);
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

    expect(windowController.setInteractiveCalls).toEqual([false, true]);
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
    await windowController.triggerResize({ width: 540, height: 720 });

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
      dividerPercent: 50,
    });

    window.dispatchEvent(new StorageEvent('storage', {
      key: 'z-pet:preferences',
      newValue: storage.getItem('z-pet:preferences'),
    }));
    await flushMicrotasks(4);

    expect(root.querySelector<HTMLImageElement>('.pet-card__face--front .pet-image')?.getAttribute('src')).toBe('data:image/png;base64,custom-idle');
  });

	it('uses the configured head-pat applied action after external preference reloads', async () => {
		const storage = createStorageStub();
		const root = document.createElement('div');

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		const card = root.querySelector<HTMLElement>('.pet-card');
		const stage = root.querySelector<HTMLElement>('.pet-stage');

		if (!card || !stage) {
			throw new Error('Expected mounted pet stage to exist');
		}

		vi.spyOn(card, 'getBoundingClientRect').mockReturnValue({
			x: 0,
			y: 0,
			width: 120,
			height: 300,
			top: 0,
			right: 120,
			bottom: 300,
			left: 0,
			toJSON: () => ({}),
		});

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {
				'feedback-head-pat': {
					durationMs: 5000,
					selectedAppliedActionId: 'notice-pop',
				},
			},
			dividerPercent: 50,
		});

		window.dispatchEvent(new StorageEvent('storage', {
			key: 'z-pet:preferences',
			newValue: storage.getItem('z-pet:preferences'),
		}));
		await flushMicrotasks(4);

		card.dispatchEvent(new MouseEvent('click', { bubbles: true, clientY: 10 }));

		expect(stage.className).toBe('pet-stage pet--feedback-head-pat');
		expect(stage.dataset.petAppliedActionId).toBe('notice-pop');
		expect(stage.dataset.petEffectPresets).toBe('alert-pop translate-y-bob');
		expect(stage.dataset.petPlaybackMode).toBe('loop');
	});

	it('keeps the current head-pat applied action until the next entry after external preference reloads', async () => {
		const storage = createStorageStub();
		const root = document.createElement('div');

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		const card = root.querySelector<HTMLElement>('.pet-card');
		const stage = root.querySelector<HTMLElement>('.pet-stage');

		if (!card || !stage) {
			throw new Error('Expected mounted pet stage to exist');
		}

		vi.spyOn(card, 'getBoundingClientRect').mockReturnValue({
			x: 0,
			y: 0,
			width: 120,
			height: 300,
			top: 0,
			right: 120,
			bottom: 300,
			left: 0,
			toJSON: () => ({}),
		});

		card.dispatchEvent(new MouseEvent('click', { bubbles: true, clientY: 10 }));
		expect(stage.dataset.petAppliedActionId).toBe('peek-out');

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {
				'feedback-head-pat': {
					durationMs: 5000,
					selectedAppliedActionId: 'notice-pop',
				},
			},
			dividerPercent: 50,
		});

		window.dispatchEvent(new StorageEvent('storage', {
			key: 'z-pet:preferences',
			newValue: storage.getItem('z-pet:preferences'),
		}));
		await flushMicrotasks(4);

		expect(stage.className).toBe('pet-stage pet--feedback-head-pat');
		expect(stage.dataset.petAppliedActionId).toBe('peek-out');

		await vi.advanceTimersByTimeAsync(4_999);
		expect(stage.className).toBe('pet-stage pet--feedback-head-pat');

		await vi.advanceTimersByTimeAsync(1);
		expect(stage.className).toBe('pet-stage pet--idle');

		card.dispatchEvent(new MouseEvent('click', { bubbles: true, clientY: 10 }));
		expect(stage.className).toBe('pet-stage pet--feedback-head-pat');
		expect(stage.dataset.petAppliedActionId).toBe('notice-pop');
	});

	it('uses externally reloaded head-pat feedback durations without remounting', async () => {
		const storage = createStorageStub();
		const root = document.createElement('div');

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		const card = root.querySelector<HTMLElement>('.pet-card');
		const stage = root.querySelector<HTMLElement>('.pet-stage');

		if (!card || !stage) {
			throw new Error('Expected mounted pet stage to exist');
		}

		vi.spyOn(card, 'getBoundingClientRect').mockReturnValue({
			x: 0,
			y: 0,
			width: 120,
			height: 300,
			top: 0,
			right: 120,
			bottom: 300,
			left: 0,
			toJSON: () => ({}),
		});

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {
				'feedback-head-pat': {
					durationMs: 8_000,
					selectedAppliedActionId: null,
				},
			},
			dividerPercent: 50,
		});

		window.dispatchEvent(new StorageEvent('storage', {
			key: 'z-pet:preferences',
			newValue: storage.getItem('z-pet:preferences'),
		}));
		await flushMicrotasks(4);

		card.dispatchEvent(new MouseEvent('click', { bubbles: true, clientY: 10 }));
		expect(stage.className).toBe('pet-stage pet--feedback-head-pat');

		await vi.advanceTimersByTimeAsync(7_999);
		expect(stage.className).toBe('pet-stage pet--feedback-head-pat');

		await vi.advanceTimersByTimeAsync(1);
		expect(stage.className).toBe('pet-stage pet--idle');
	});

	it('uses externally reloaded rest-group durations without remounting', async () => {
		const storage = createStorageStub();
		const root = document.createElement('div');
		vi.spyOn(Math, 'random')
			.mockReturnValueOnce(0)
			.mockReturnValueOnce(0)
			.mockReturnValueOnce(0.5);

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		const stage = root.querySelector<HTMLElement>('.pet-stage');

		if (!stage) {
			throw new Error('Expected mounted pet stage to exist');
		}

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {
				'rest-phone': {
					durationMs: 2_500,
					selectedAppliedActionId: null,
				},
			},
			dividerPercent: 50,
		});

		window.dispatchEvent(new StorageEvent('storage', {
			key: 'z-pet:preferences',
			newValue: storage.getItem('z-pet:preferences'),
		}));
		await flushMicrotasks(4);

		await vi.advanceTimersByTimeAsync(PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS);
		expect(stage.className).toBe('pet-stage pet--rest-phone');

		await vi.advanceTimersByTimeAsync(2_499);
		expect(stage.className).toBe('pet-stage pet--rest-phone');

		await vi.advanceTimersByTimeAsync(1);
		expect(stage.className).toBe('pet-stage pet--idle');
	});

	it('keeps the current idle-to-rest countdown when external reloads only change rest-group durations', async () => {
		const storage = createStorageStub();
		const root = document.createElement('div');
		vi.spyOn(Math, 'random')
			.mockReturnValueOnce(0)
			.mockReturnValueOnce(0)
			.mockReturnValueOnce(0.5);

		await mountPetApp(root, {
			appearance: createTestAppearance(),
			storage,
			windowController: createWindowControllerSpy(),
		});

		const stage = root.querySelector<HTMLElement>('.pet-stage');

		if (!stage) {
			throw new Error('Expected mounted pet stage to exist');
		}

		await vi.advanceTimersByTimeAsync(10_000);

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {
				'rest-phone': {
					durationMs: 2_500,
					selectedAppliedActionId: null,
				},
			},
			dividerPercent: 50,
		});

		window.dispatchEvent(new StorageEvent('storage', {
			key: 'z-pet:preferences',
			newValue: storage.getItem('z-pet:preferences'),
		}));
		await flushMicrotasks(4);

		await vi.advanceTimersByTimeAsync(PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS - 10_001);
		expect(stage.className).toBe('pet-stage pet--idle');

		await vi.advanceTimersByTimeAsync(1);
		expect(stage.className).toBe('pet-stage pet--rest-phone');

		await vi.advanceTimersByTimeAsync(2_499);
		expect(stage.className).toBe('pet-stage pet--rest-phone');

		await vi.advanceTimersByTimeAsync(1);
		expect(stage.className).toBe('pet-stage pet--idle');
	});

  it('keeps externally reloaded scale as the resize baseline after preferences service updates', async () => {
    const storage = createStorageStub();
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();
    const externallyUpdatedScale = 1.25;

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage,
      windowController,
    });

    savePetPreferences(storage, {
      petScale: externallyUpdatedScale,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      dividerPercent: 50,
    });

    window.dispatchEvent(new StorageEvent('storage', {
      key: 'z-pet:preferences',
      newValue: storage.getItem('z-pet:preferences'),
    }));
    await flushMicrotasks(4);

    expect(Number(root.style.getPropertyValue('--pet-scale'))).toBe(externallyUpdatedScale);
    expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(
      resolvePetLayoutContract(externallyUpdatedScale, false).windowSize,
    );

    enterResizeMode(root);

    expect(Number(root.style.getPropertyValue('--pet-scale'))).toBe(externallyUpdatedScale);
    expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(
      resolvePetLayoutContract(externallyUpdatedScale, true).windowSize,
    );

    root.querySelector<HTMLElement>('[data-action="cancel-resize"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(Number(root.style.getPropertyValue('--pet-scale'))).toBe(externallyUpdatedScale);
    expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(
      resolvePetLayoutContract(externallyUpdatedScale, false).windowSize,
    );
  });

  it('projects created free-activity groups into the runtime-facing candidate list', () => {
    const projection = createPetRuntimeProjection({
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [
        {
          id: 'user-rest-phone',
          stateGroupId: 'free-activity',
          visualSlot: 'rest-phone',
          durationMs: 6400,
          selectedAppliedActionId: 'soft-breath',
        },
      ],
    });

    expect(projection.freeActivityActionGroups.map((group) => group.id)).toEqual([
      'rest-phone',
      'rest-tiptoe',
      'rest-popsicle',
      'rest-looking',
      'user-rest-phone',
    ]);
    expect(projection.availableActionGroupModes).toContain('rest-phone');
    expect(getLastItem(projection.freeActivityActionGroups)).toMatchObject({
      id: 'user-rest-phone',
      source: 'user',
      editable: {
        durationMs: 6400,
        selectedAppliedActionId: 'soft-breath',
      },
      summary: {
        runtimeSelectedAppliedActionId: 'soft-breath',
      },
    });
  });

  it('keeps the runtime-facing candidate list unchanged when no created free-activity groups exist', () => {
    const projection = createPetRuntimeProjection({
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
    });

    expect(projection.freeActivityActionGroups.map((group) => group.id)).toEqual([
      'rest-phone',
      'rest-tiptoe',
      'rest-popsicle',
      'rest-looking',
    ]);
  });

  it('removes built-in free-activity groups from the runtime-facing candidate list', () => {
    const projection = createPetRuntimeProjection({
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      removedActionEditorActionGroupIds: ['rest-phone'],
    });

    expect(projection.freeActivityActionGroups.map((group) => group.id)).toEqual([
      'rest-tiptoe',
      'rest-popsicle',
      'rest-looking',
    ]);
    expect(projection.selectedAppliedActionIds.idle).toBeNull();
  });

  it('removes built-in non-idle groups from runtime-facing availability', () => {
    const projection = createPetRuntimeProjection({
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      removedActionEditorActionGroupIds: ['feedback-shy', 'expression', 'working', 'idle'],
    });

    expect(projection.availableActionGroupModes).toContain('idle');
    expect(projection.availableActionGroupModes).not.toContain('feedback-shy');
    expect(projection.availableActionGroupModes).not.toContain('expression');
    expect(projection.availableActionGroupModes).not.toContain('working');
    expect(projection.selectedAppliedActionIds['feedback-shy']).toBeUndefined();
    expect(projection.selectedAppliedActionIds.expression).toBeUndefined();
    expect(projection.selectedAppliedActionIds.working).toBeUndefined();
  });

  it('projects runtime availability from suite-owned action groups when present', () => {
    const projection = createPetRuntimeProjection({
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      actionGroups: [
        {
          id: 'idle',
          stateGroupId: 'idle',
          visualSlot: 'idle',
          durationMs: 5_000,
          selectedAppliedActionId: null,
        },
        {
          id: 'feedback-shy',
          stateGroupId: 'user-feedback',
          visualSlot: 'feedback-shy',
          durationMs: 7_000,
          selectedAppliedActionId: 'panic-shake',
        },
      ],
      createdActionGroups: [],
      removedActionEditorActionGroupIds: ['feedback-shy'],
    });

    expect(projection.availableActionGroupModes).toEqual(['idle', 'feedback-shy']);
    expect(projection.selectedAppliedActionIds['feedback-shy']).toBe('panic-shake');
  });

  it('projects an empty free-activity candidate list when all built-in groups are removed', () => {
    const projection = createPetRuntimeProjection({
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      removedActionEditorActionGroupIds: [
        'rest-phone',
        'rest-tiptoe',
        'rest-popsicle',
        'rest-looking',
      ],
    });

    expect(projection.freeActivityActionGroups).toEqual([]);
  });

  it('derives runtime selected action ids from the actionEditor summary instead of raw editable selections', () => {
    const projection = createPetRuntimeProjection({
      appearanceSources: {},
      actionEditorActionGroupSettings: {
        'feedback-shy': {
          durationMs: 7000,
          selectedAppliedActionId: 'panic-shake',
        },
      },
      createdActionGroups: [],
    });

    expect(projection.selectedAppliedActionIds.idle).toBeNull();
    expect(projection.selectedAppliedActionIds['feedback-shy']).toBe('panic-shake');
    expect(projection.selectedAppliedActionIds['rest-phone']).toBe('paw-tap');
  });

  it('passes the prepared free-activity projection into runtime creation and preference updates', async () => {
    const storage = createStorageStub();
    const root = document.createElement('div');

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [
        {
          id: 'user-rest-phone',
          stateGroupId: 'free-activity',
          visualSlot: 'rest-phone',
          durationMs: 6400,
          selectedAppliedActionId: null,
        },
      ],
      dividerPercent: 50,
    });

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage,
      windowController: createWindowControllerSpy(),
    });

    expect(getLastItem(createPetRuntimeCallArgs)).toMatchObject({
      freeActivityActionGroups: expect.arrayContaining([
        expect.objectContaining({ id: 'user-rest-phone' }),
      ]),
      availableActionGroupModes: expect.arrayContaining(['rest-phone', 'feedback-shy']),
    });

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [
        {
          id: 'user-rest-phone-2',
          stateGroupId: 'free-activity',
          visualSlot: 'rest-tiptoe',
          durationMs: 5200,
          selectedAppliedActionId: null,
        },
      ],
      dividerPercent: 50,
    });

    window.dispatchEvent(new StorageEvent('storage', {
      key: 'z-pet:preferences',
      newValue: storage.getItem('z-pet:preferences'),
    }));
    await flushMicrotasks(4);

    expect(createPetRuntimeDispatches).toContainEqual({
      type: 'update-free-activity-action-groups',
      freeActivityActionGroups: expect.arrayContaining([
        expect.objectContaining({ id: 'user-rest-phone-2' }),
      ]),
    });
    expect(createPetRuntimeDispatches).toContainEqual({
      type: 'update-available-action-group-modes',
      availableActionGroupModes: expect.arrayContaining(['rest-tiptoe', 'feedback-shy']),
    });
  });

  it('passes an empty free-activity array to runtime when every built-in group is removed', async () => {
    const storage = createStorageStub();
    const root = document.createElement('div');

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      removedActionEditorActionGroupIds: [
        'rest-phone',
        'rest-tiptoe',
        'rest-popsicle',
        'rest-looking',
      ],
      dividerPercent: 50,
    });

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage,
      windowController: createWindowControllerSpy(),
    });

    expect(getLastItem(createPetRuntimeCallArgs)).toMatchObject({
      freeActivityActionGroups: [],
      availableActionGroupModes: expect.not.arrayContaining([
        'rest-phone',
        'rest-tiptoe',
        'rest-popsicle',
        'rest-looking',
      ]),
    });
  });

  it('restores custom sprite replacements on remount from persisted preferences', async () => {
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {
        idle: 'data:image/png;base64,custom-idle',
      },
      dividerPercent: 50,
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
    ['top-left'],
    ['top-right'],
    ['bottom-left'],
    ['bottom-right'],
  ])('starts native resize dragging when the %s resize grip is pressed', async (corner) => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      appearance: createTestAppearance(),
      storage: createStorageStub(),
      windowController,
    });

    enterResizeMode(root);

    const resizeHandle = getResizeHandle(root, corner);
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      clientX: 100,
      clientY: 100,
    }));
    expect(windowController.startResizingCalls).toEqual([corner]);
  });

  it('applies the resized scale even when saving preferences throws', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();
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
    await windowController.triggerResize({ width: 540, height: 720 });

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
    await windowController.triggerResize({ width: 540, height: 720 });

    const draftScale = Number(root.style.getPropertyValue('--pet-scale'));
    expect(draftScale).toBeGreaterThan(1);

    card?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(stage?.className).toBe('pet-stage pet--idle');

    root.querySelector<HTMLElement>('[data-action="cancel-resize"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(Number(root.style.getPropertyValue('--pet-scale'))).toBe(1);
    expect(stage?.className).toBe('pet-stage pet--idle');
    expect(getLastItem(windowController.minWindowSizeCalls)).toBeNull();
    expect(getLastItem(windowController.syncWindowSizeCalls)).toEqual(resolvePetLayoutContract(1, false).windowSize);
  });
});
