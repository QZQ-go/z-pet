// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultPetAppearanceConfig } from './pet-appearance';
import type { PetHitTester } from './pet-hit-test';
import { createPetImageManager } from './pet-image-manager';
import { createPetRuntime } from './pet-runtime';
import {
  DEFAULT_PET_REST_CONFIG,
  PET_FLIP_TO_IDLE_CLASS,
  PET_FLIP_TO_WORKING_CLASS,
  PET_FLIP_TRANSITION_CLASS,
  PET_FLIP_TRANSITION_MS,
  PET_IDLE_REST_DELAY_JITTER_MS,
  PET_IDLE_REST_DELAY_MS,
  PET_REST_DURATION_JITTER_MS,
  PET_REST_DURATION_MS,
  type PetRuntimeCommand,
} from './pet-runtime-contract';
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

function createTestAppearance() {
  return createDefaultPetAppearanceConfig({
    idle: '/idle.png',
    working: '/working.png',
    'rest-phone': '/rest-phone.webp',
    'rest-tiptoe': '/rest-tiptoe.webp',
  });
}

function createRuntimeHarness() {
  document.body.innerHTML = `
    <div class="pet-stage pet--idle">
      <button class="pet-card pet-card--front-visible" type="button">
        <div class="pet-card__flip-layer">
          <span class="pet-card__face pet-card__face--front">
            <img class="pet-image pet-card__image pet-card__image--front" alt="pet" src="/idle.png" />
          </span>
          <span class="pet-card__face pet-card__face--back">
            <img class="pet-image pet-card__image pet-card__image--back" alt="pet" src="/idle.png" />
          </span>
        </div>
      </button>
    </div>
  `;

  const stage = document.body.querySelector<HTMLElement>('.pet-stage');
  const card = document.body.querySelector<HTMLElement>('.pet-card');
  const image = document.body.querySelector<HTMLImageElement>('.pet-card__image--front');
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

  it('toggles mode classes and lands on the back side after an idle to working click', () => {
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
    expect(harness.card.classList.contains('pet-card--back-visible')).toBe(true);
  });

  it('adds a transient working flip class and clears it after the transition window', async () => {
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
    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(true);
    expect(harness.card.classList.contains(PET_FLIP_TO_WORKING_CLASS)).toBe(true);
    expect(harness.card.classList.contains(PET_FLIP_TO_IDLE_CLASS)).toBe(false);
    expect(harness.card.classList.contains('pet-card--back-visible')).toBe(true);

    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS - 1);
    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(true);

    await vi.advanceTimersByTimeAsync(1);
    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(false);
    expect(harness.card.classList.contains(PET_FLIP_TO_WORKING_CLASS)).toBe(false);
    expect(harness.card.classList.contains(PET_FLIP_TO_IDLE_CLASS)).toBe(false);
    expect(harness.card.classList.contains('pet-card--back-visible')).toBe(true);
  });

  it('keeps the outgoing face asset until the flip lands on the next side', async () => {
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
      appearance: createTestAppearance(),
    });

    const frontImage = harness.frontFace.querySelector<HTMLImageElement>('.pet-image');
    const backImage = harness.backFace.querySelector<HTMLImageElement>('.pet-image');

    if (!frontImage || !backImage) {
      throw new Error('Expected both card face images to exist');
    }

    runtime.attach();
    harness.card.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(harness.stage.className).toBe('pet-stage pet--working');
    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(true);
    expect(harness.card.classList.contains('pet-card--back-visible')).toBe(true);
    expect(frontImage.getAttribute('src')).toBe('/idle.png');
    expect(backImage.getAttribute('src')).toBe('/working.png');

    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

    expect(frontImage.getAttribute('src')).toBe('/working.png');
    expect(backImage.getAttribute('src')).toBe('/working.png');
  });

  it('adds a transient idle flip class when returning from working', async () => {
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
    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
    harness.card.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(harness.stage.className).toBe('pet-stage pet--idle');
    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(true);
    expect(harness.card.classList.contains(PET_FLIP_TO_IDLE_CLASS)).toBe(true);
    expect(harness.card.classList.contains(PET_FLIP_TO_WORKING_CLASS)).toBe(false);
    expect(harness.card.classList.contains('pet-card--front-visible')).toBe(true);

    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(false);
    expect(harness.card.classList.contains(PET_FLIP_TO_IDLE_CLASS)).toBe(false);
    expect(harness.card.classList.contains('pet-card--front-visible')).toBe(true);
  });

  it('uses the same flip transition when entering rest from idle and stays on the landed side', async () => {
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
      appearance: createTestAppearance(),
      random,
    });

    runtime.attach();
    await vi.advanceTimersByTimeAsync(PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS);

    expect(harness.stage.className).toBe('pet-stage pet--rest-phone');
    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(true);
    expect(harness.card.classList.contains('pet-card--back-visible')).toBe(true);

    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(false);
    expect(harness.card.classList.contains('pet-card--back-visible')).toBe(true);
  });

  it('uses the same flip transition when returning from rest to idle and stays on the landed side', async () => {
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
      appearance: createTestAppearance(),
      random,
    });

    runtime.attach();
    await vi.advanceTimersByTimeAsync(PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS);
    await vi.advanceTimersByTimeAsync(PET_REST_DURATION_MS - PET_REST_DURATION_JITTER_MS);

    expect(harness.stage.className).toBe('pet-stage pet--idle');
    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(true);
    expect(harness.card.classList.contains('pet-card--front-visible')).toBe(true);

    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(false);
    expect(harness.card.classList.contains('pet-card--front-visible')).toBe(true);
  });

  it('can render from a shared image manager without owning a second image manager', async () => {
    const harness = createRuntimeHarness();
    const imageManager = createPetImageManager({ appearance: createTestAppearance() });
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
      imageManager,
    });

    runtime.attach();

    const nextAppearance = createDefaultPetAppearanceConfig({
      idle: '/idle-custom.png',
      working: '/working-custom.png',
      'rest-phone': '/rest-phone-custom.png',
      'rest-tiptoe': '/rest-tiptoe-custom.png',
    });
    imageManager.updateAppearance(nextAppearance);

    await runtime.dispatch({ type: 'update-appearance', appearance: nextAppearance });

    expect(harness.frontFace.querySelector<HTMLImageElement>('.pet-image')?.getAttribute('src')).toBe('/idle-custom.png');
    expect(harness.backFace.querySelector<HTMLImageElement>('.pet-image')?.getAttribute('src')).toBe('/idle-custom.png');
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
      appearance: createTestAppearance(),
      random,
    });

    runtime.attach();
    await vi.advanceTimersByTimeAsync(PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS - 1);

    expect(harness.stage.className).toBe('pet-stage pet--idle');

    await vi.advanceTimersByTimeAsync(1);

    expect(harness.stage.className).toBe('pet-stage pet--rest-phone');
    expect(harness.frontFace.querySelector<HTMLImageElement>('.pet-image')?.getAttribute('src')).toBe('/idle.png');
    expect(harness.backFace.querySelector<HTMLImageElement>('.pet-image')?.getAttribute('src')).toBe('/rest-phone.webp');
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
      appearance: createTestAppearance(),
      random,
    });

    runtime.attach();
    await vi.advanceTimersByTimeAsync(PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS);

    expect(harness.stage.className).toBe('pet-stage pet--rest-phone');

    await vi.advanceTimersByTimeAsync(PET_REST_DURATION_MS - PET_REST_DURATION_JITTER_MS - 1);
    expect(harness.stage.className).toBe('pet-stage pet--rest-phone');

    await vi.advanceTimersByTimeAsync(1);

    expect(harness.stage.className).toBe('pet-stage pet--idle');
    expect(harness.image.getAttribute('src')).toBe('/idle.png');
    expect(random).toHaveBeenCalledTimes(4);
  });

  it('does not enter rest if a pointer gesture starts after scheduling but before the idle timer fires', async () => {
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
      appearance: createTestAppearance(),
      random,
    });

    runtime.attach();
    harness.controlSurface.hasActivePointerGesture.mockReturnValue(true);

    await vi.advanceTimersByTimeAsync(PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS);

    expect(harness.stage.className).toBe('pet-stage pet--idle');
    expect(harness.image.getAttribute('src')).toBe('/idle.png');
    expect(random).toHaveBeenCalledTimes(1);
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
      appearance: createTestAppearance(),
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
      appearance: createTestAppearance(),
      random,
    });

    runtime.attach();
    await vi.advanceTimersByTimeAsync(PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS);

    expect(harness.stage.className).toBe('pet-stage pet--rest-phone');

    await runtime.dispatch({ type: 'refresh-rest-cycle' });

    expect(harness.stage.className).toBe('pet-stage pet--idle');
    expect(harness.image.getAttribute('src')).toBe('/idle.png');

    await vi.advanceTimersByTimeAsync(PET_IDLE_REST_DELAY_MS + PET_IDLE_REST_DELAY_JITTER_MS - 1);
    expect(harness.stage.className).toBe('pet-stage pet--idle');

    await vi.advanceTimersByTimeAsync(1);
    expect(harness.stage.className).toBe('pet-stage pet--rest-tiptoe');
    expect(random).toHaveBeenCalledTimes(6);
  });

  it('reschedules the idle rest timer when the rest config changes', async () => {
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
      appearance: createTestAppearance(),
      random,
    });

    runtime.attach();
    await runtime.dispatch({
      type: 'update-rest-config',
      restConfig: {
        ...DEFAULT_PET_REST_CONFIG,
        idleRestDelayMs: 5_000,
        idleRestDelayJitterMs: 0,
        restDurationMs: 3_000,
        restDurationJitterMs: 0,
      },
    });

    await vi.advanceTimersByTimeAsync(4_999);
    expect(harness.stage.className).toBe('pet-stage pet--idle');

    await vi.advanceTimersByTimeAsync(1);
    expect(harness.stage.className).toBe('pet-stage pet--rest-phone');
  });

  it('updates the rendered sprite immediately when the appearance changes', async () => {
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
      appearance: createTestAppearance(),
    });

    runtime.attach();
    await runtime.dispatch({
      type: 'update-appearance',
      appearance: createDefaultPetAppearanceConfig({
        idle: '/custom-idle.png',
        working: '/working.png',
        'rest-phone': '/rest-phone.webp',
        'rest-tiptoe': '/rest-tiptoe.webp',
      }),
    });

    expect(harness.frontFace.querySelector<HTMLImageElement>('.pet-image')?.getAttribute('src')).toBe('/custom-idle.png');
    expect(harness.backFace.querySelector<HTMLImageElement>('.pet-image')?.getAttribute('src')).toBe('/custom-idle.png');
  });
});
