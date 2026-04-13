// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountPetApp } from './pet-app';
import type { PetWindowController, PhysicalPoint } from './pet-window';
import type { PetHitTester } from './pet-hit-test';

function createWindowControllerSpy(): PetWindowController & {
  setInteractiveCalls: boolean[];
  startDraggingCalls: number;
  cursorPosition: PhysicalPoint | null;
  windowOuterPosition: PhysicalPoint | null;
  scaleFactor: number;
} {
  const setInteractiveCalls: boolean[] = [];

  return {
    setInteractiveCalls,
    startDraggingCalls: 0,
    cursorPosition: null,
    windowOuterPosition: { x: 0, y: 0 },
    scaleFactor: 1,
    async setInteractive(interactive: boolean): Promise<void> {
      setInteractiveCalls.push(interactive);
    },
    async startDragging(): Promise<void> {
      this.startDraggingCalls += 1;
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
    },
    async isInteractiveAt({ mode }): Promise<boolean> {
      this.calls.push(mode);
      return this.responses[mode];
    },
  };
}

describe('pet-app', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('toggles the mounted stage class in place when the pet card is clicked', () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    mountPetApp(root, {
      idleAssetUrl: '/src/assets/pet-idle.png',
      workingAssetUrl: '/src/assets/pet-working.png',
      windowController,
    });

    const stage = root.querySelector<HTMLElement>('.pet-stage');
    const card = root.querySelector<HTMLElement>('.pet-card');
    const frontFace = root.querySelector<HTMLElement>('.pet-card__face--front');
    const backFace = root.querySelector<HTMLElement>('.pet-card__face--back');

    vi.runOnlyPendingTimers();

    expect(windowController.setInteractiveCalls).toEqual([false]);
    expect(stage?.className).toBe('pet-stage pet--idle');
    expect(frontFace?.classList.contains('pet-card__face--hidden')).toBe(false);
    expect(backFace?.classList.contains('pet-card__face--hidden')).toBe(true);

    card?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(root.querySelector('.pet-stage')).toBe(stage);
    expect(stage?.className).toBe('pet-stage pet--working');
    expect(frontFace?.classList.contains('pet-card__face--hidden')).toBe(true);
    expect(backFace?.classList.contains('pet-card__face--hidden')).toBe(false);

    card?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(stage?.className).toBe('pet-stage pet--idle');
    expect(frontFace?.classList.contains('pet-card__face--hidden')).toBe(false);
    expect(backFace?.classList.contains('pet-card__face--hidden')).toBe(true);

    expect(windowController.setInteractiveCalls).toEqual([false]);
  });

  it('starts dragging from the pet card without flipping when movement crosses the drag threshold', () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    mountPetApp(root, {
      idleAssetUrl: '/src/assets/pet-idle.png',
      workingAssetUrl: '/src/assets/pet-working.png',
      windowController,
    });

    const stage = root.querySelector<HTMLElement>('.pet-stage');
    const card = root.querySelector<HTMLElement>('.pet-card');

    vi.runOnlyPendingTimers();

    card?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 24, clientY: 24 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 24, clientY: 24 }));
    card?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(windowController.startDraggingCalls).toBe(1);
    expect(stage?.className).toBe('pet-stage pet--idle');
  });

  it('keeps click-to-flip when movement stays below the drag threshold', () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    mountPetApp(root, {
      idleAssetUrl: '/src/assets/pet-idle.png',
      workingAssetUrl: '/src/assets/pet-working.png',
      windowController,
    });

    const stage = root.querySelector<HTMLElement>('.pet-stage');
    const card = root.querySelector<HTMLElement>('.pet-card');

    vi.runOnlyPendingTimers();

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

    mountPetApp(root, {
      idleAssetUrl: '/src/assets/pet-idle.png',
      workingAssetUrl: '/src/assets/pet-working.png',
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

    await vi.runOnlyPendingTimersAsync();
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

    mountPetApp(root, {
      idleAssetUrl: '/src/assets/pet-idle.png',
      workingAssetUrl: '/src/assets/pet-working.png',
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

    await vi.runOnlyPendingTimersAsync();

    windowController.cursorPosition = { x: 60, y: 80 };
    await vi.advanceTimersByTimeAsync(120);

    expect(hitTester.calls).toContain('idle');
    expect(windowController.setInteractiveCalls).toEqual([false]);

    card.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(120);

    expect(hitTester.calls).toContain('working');
    expect(windowController.setInteractiveCalls).toEqual([false, true]);
  });
});
