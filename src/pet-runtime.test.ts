// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PetHitTester } from './pet-hit-test';
import { createPetRuntime } from './pet-runtime';
import type { PetRuntimeCommand } from './pet-runtime-contract';
import { createPetState } from './pet-state';
import type { PetWindowController, PhysicalPoint } from './pet-window';

function createWindowControllerSpy(): Pick<PetWindowController, 'setInteractive' | 'getCursorPosition' | 'getWindowOuterPosition' | 'getScaleFactor'> & {
  setInteractiveCalls: boolean[];
  cursorPosition: PhysicalPoint | null;
  windowOuterPosition: PhysicalPoint | null;
  scaleFactor: number;
} {
  const setInteractiveCalls: boolean[] = [];

  return {
    setInteractiveCalls,
    cursorPosition: null,
    windowOuterPosition: { x: 0, y: 0 },
    scaleFactor: 1,
    async setInteractive(interactive: boolean): Promise<void> {
      setInteractiveCalls.push(interactive);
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
      'rest-phone': true,
      'rest-tiptoe': true,
    },
    async isInteractiveAt({ mode }): Promise<boolean> {
      this.calls.push(mode);
      return this.responses[mode];
    },
  };
}

function createRuntimeHarness() {
  document.body.innerHTML = `
    <div class="pet-stage pet--idle">
      <button class="pet-card" type="button"></button>
      <img class="pet-image" alt="pet" src="/idle.png" />
      <span class="pet-card__face pet-card__face--front"></span>
      <span class="pet-card__face pet-card__face--back pet-card__face--hidden"></span>
    </div>
  `;

  const stage = document.body.querySelector<HTMLElement>('.pet-stage');
  const card = document.body.querySelector<HTMLElement>('.pet-card');
  const image = document.body.querySelector<HTMLImageElement>('.pet-image');
  const frontFace = document.body.querySelector<HTMLElement>('.pet-card__face--front');
  const backFace = document.body.querySelector<HTMLElement>('.pet-card__face--back');

  if (!stage || !card || !image || !frontFace || !backFace) {
    throw new Error('Failed to create runtime harness');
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

  const controlSurface = {
    hasActivePointerGesture: vi.fn(() => false),
    isContextMenuOpen: vi.fn(() => false),
    isResizeEditing: vi.fn(() => false),
    consumeSuppressedClick: vi.fn(() => false),
    syncPointerProtection: vi.fn(),
  };

  return {
    stage,
    card,
    image,
    frontFace,
    backFace,
    controlSurface,
    state: createPetState(),
    hitTester: createHitTesterSpy(),
    windowController: createWindowControllerSpy(),
  };
}

describe('pet-runtime', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('toggles mode classes and face visibility on card click', () => {
    const harness = createRuntimeHarness();
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      state: harness.state,
    });

    runtime.attach();
    harness.card.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(harness.stage.className).toBe('pet-stage pet--working');
    expect(harness.frontFace.classList.contains('pet-card__face--hidden')).toBe(true);
    expect(harness.backFace.classList.contains('pet-card__face--hidden')).toBe(false);
  });

  it('forces interaction on when a pointer gesture is active', async () => {
    const harness = createRuntimeHarness();
    harness.controlSurface.hasActivePointerGesture.mockReturnValue(true);

    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      state: harness.state,
    });

    await runtime.dispatch({ type: 'refresh-interactivity' });

    expect(harness.windowController.setInteractiveCalls).toEqual([true]);
    expect(harness.hitTester.calls).toEqual([]);
  });

  it('keeps interaction enabled and syncs pointer protection while the menu is open', async () => {
    const harness = createRuntimeHarness();
    harness.windowController.cursorPosition = { x: 60, y: 80 };
    harness.controlSurface.isContextMenuOpen.mockReturnValue(true);

    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      state: harness.state,
    });

    await runtime.dispatch({ type: 'refresh-interactivity' });

    expect(harness.controlSurface.syncPointerProtection).toHaveBeenCalledWith({
      x: 60,
      y: 80,
      cursorInsidePet: false,
    });
    expect(harness.windowController.setInteractiveCalls).toEqual([true]);
  });

  it('uses the updated mode for hit testing after a flip', async () => {
    const harness = createRuntimeHarness();
    harness.windowController.cursorPosition = { x: 60, y: 80 };

    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      state: harness.state,
    });

    runtime.attach();
    await runtime.syncInteractivityFromCursor();
    harness.card.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await runtime.syncInteractivityFromCursor();

    expect(harness.hitTester.calls).toEqual(['idle', 'working']);
  });

  it('dispatches explicit interactive commands without reapplying duplicate state', async () => {
    const harness = createRuntimeHarness();
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      state: harness.state,
    });

    const commands: PetRuntimeCommand[] = [
      { type: 'set-interactive', interactive: false },
      { type: 'set-interactive', interactive: false },
      { type: 'set-interactive', interactive: true },
    ];

    for (const command of commands) {
      await runtime.dispatch(command);
    }

    expect(harness.windowController.setInteractiveCalls).toEqual([false, true]);
  });

  it('enters a random rest pose after the idle timeout elapses', async () => {
    const harness = createRuntimeHarness();
    const random = vi.fn(() => 0);
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      state: harness.state,
      assetUrls: {
        idleAssetUrl: '/idle.png',
        workingAssetUrl: '/working.png',
        restPhoneAssetUrl: '/rest-phone.webp',
        restTiptoeAssetUrl: '/rest-tiptoe.webp',
      },
      random,
    });

    runtime.attach();
    await vi.advanceTimersByTimeAsync(8_499);

    expect(harness.stage.className).toBe('pet-stage pet--idle');

    await vi.advanceTimersByTimeAsync(1);

    expect(harness.stage.className).toBe('pet-stage pet--rest-phone');
    expect(harness.image.getAttribute('src')).toBe('/rest-phone.webp');
    expect(random).toHaveBeenCalledTimes(3);
  });

  it('returns to idle after the rest timeout elapses', async () => {
    const harness = createRuntimeHarness();
    const random = vi.fn()
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0.5);
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      state: harness.state,
      assetUrls: {
        idleAssetUrl: '/idle.png',
        workingAssetUrl: '/working.png',
        restPhoneAssetUrl: '/rest-phone.webp',
        restTiptoeAssetUrl: '/rest-tiptoe.webp',
      },
      random,
    });

    runtime.attach();
    await vi.advanceTimersByTimeAsync(8_500);

    expect(harness.stage.className).toBe('pet-stage pet--rest-phone');

    await vi.advanceTimersByTimeAsync(1_599);
    expect(harness.stage.className).toBe('pet-stage pet--rest-phone');

    await vi.advanceTimersByTimeAsync(1);

    expect(harness.stage.className).toBe('pet-stage pet--idle');
    expect(harness.image.getAttribute('src')).toBe('/idle.png');
    expect(random).toHaveBeenCalledTimes(4);
  });

  it('does not schedule idle rest while working', async () => {
    const harness = createRuntimeHarness();
    const random = vi.fn(() => 0.75);
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      state: { mode: 'working' },
      assetUrls: {
        idleAssetUrl: '/idle.png',
        workingAssetUrl: '/working.png',
        restPhoneAssetUrl: '/rest-phone.webp',
        restTiptoeAssetUrl: '/rest-tiptoe.webp',
      },
      random,
    });

    runtime.attach();
    await vi.advanceTimersByTimeAsync(30_000);

    expect(harness.stage.className).toBe('pet-stage pet--working');
    expect(harness.image.getAttribute('src')).toBe('/working.png');
    expect(random).not.toHaveBeenCalled();
  });

  it('interrupts rest immediately and refreshes idle scheduling', async () => {
    const harness = createRuntimeHarness();
    const random = vi.fn()
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(1)
      .mockReturnValueOnce(1)
      .mockReturnValueOnce(1)
      .mockReturnValueOnce(0);
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      state: harness.state,
      assetUrls: {
        idleAssetUrl: '/idle.png',
        workingAssetUrl: '/working.png',
        restPhoneAssetUrl: '/rest-phone.webp',
        restTiptoeAssetUrl: '/rest-tiptoe.webp',
      },
      random,
    });

    runtime.attach();
    await vi.advanceTimersByTimeAsync(8_500);

    expect(harness.stage.className).toBe('pet-stage pet--rest-phone');

    await runtime.dispatch({ type: 'refresh-rest-cycle' });

    expect(harness.stage.className).toBe('pet-stage pet--idle');
    expect(harness.image.getAttribute('src')).toBe('/idle.png');

    await vi.advanceTimersByTimeAsync(11_499);
    expect(harness.stage.className).toBe('pet-stage pet--idle');

    await vi.advanceTimersByTimeAsync(1);
    expect(harness.stage.className).toBe('pet-stage pet--rest-tiptoe');
    expect(random).toHaveBeenCalledTimes(6);
  });
});
