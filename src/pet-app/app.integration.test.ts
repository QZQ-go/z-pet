// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPetPreferences } from '../state/pet-preferences';
import { BUNDLED_SYSTEM_GALLERY_ITEMS } from '../asset-store/pet-bundled-assets';
import type { PetHitTester } from '../runtime/pet-hit-test';
import {
  DEFAULT_PET_REST_CONFIG,
  PET_FLIP_TRANSITION_MS,
} from '../runtime/pet-runtime-contract';

import {
  mountPetApp,
  resolvePetLayoutContract,
} from '../pet-app';
import {
  commitSandboxPreferencesFromAnotherWindow,
  createHitTesterSpy,
  createStorageStub,
  createTestAppearance,
  createWindowControllerSpy,
  enterResizeMode,
  flushMicrotasks,
  getVisiblePetImage,
  seedSandboxPreferences,
  stubGlobalLocalStorage,
} from './test-helpers';

describe('pet-app', () => {
  function enableWindowsTauriRuntime(): void {
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      configurable: true,
      value: {},
    });
    vi.spyOn(window.navigator, 'platform', 'get').mockReturnValue('Win32');
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
  }

  describe('resolvePetLayoutContract', () => {
    it('returns the centered default layout contract at scale 1', () => {
      expect(resolvePetLayoutContract(1, false)).toEqual({
        safeInsets: {
          top: 36,
          right: 36,
          bottom: 36,
          left: 36,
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
          x: 36,
          y: 36,
        },
        subjectFrameCenter: {
          x: 196,
          y: 256,
        },
        windowSize: {
          width: 392,
          height: 512,
        },
      });
    });

    it('adds edit-mode control allowance as reserved space below a stable subject frame', () => {
      const restingContract = resolvePetLayoutContract(1.5, false);
      const overlayContract = resolvePetLayoutContract(1.5, false, 'interactive-overlay');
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
        x: overlayContract.subjectFrameCenter.x,
        y: overlayContract.subjectFrameCenter.y,
      });
      expect(editingContract.subjectFrameOffset.x).toBe(overlayContract.subjectFrameOffset.x);
      expect(editingContract.subjectFrameOffset.y).toBe(overlayContract.subjectFrameOffset.y);
      expect(
        editingContract.windowSize.height
          - (editingContract.subjectFrameOffset.y + editingContract.subjectFrameSize.height + editingContract.safeInsets.bottom),
      ).toBe(editingContract.controlAllowance.height);
    });
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    vi.stubGlobal('localStorage', createStorageStub());
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 1600,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  it('enters the head-pat feedback pose when the mounted pet card is clicked within the configured head area', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      hitTester: createHitTesterSpy(),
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
    expect(frontImage?.getAttribute('src')).toBe('/src/assets/pet-xiaoz-idle.webp');
    expect(backImage?.getAttribute('src')).toBe('/src/assets/pet-xiaoz-idle.webp');

    card?.dispatchEvent(new MouseEvent('click', { bubbles: true, clientY: 10 }));

    expect(root.querySelector('.pet-stage')).toBe(stage);
    expect(stage?.className).toBe('pet-stage pet--feedback-head-pat');
    expect(card?.classList.contains('pet-card--back-visible')).toBe(true);
    expect(frontImage?.getAttribute('src')).toBe('/src/assets/pet-xiaoz-idle.webp');
    expect(backImage?.getAttribute('src')).toBe('/src/assets/pet-xiaoz-feedback-head-pat.webp');

    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

    expect(frontImage?.getAttribute('src')).toBe('/src/assets/pet-xiaoz-feedback-head-pat.webp');
    expect(backImage?.getAttribute('src')).toBe('/src/assets/pet-xiaoz-feedback-head-pat.webp');

    expect(windowController.setInteractiveCalls).toEqual([false]);
  });

  it('marks the mounted stage with the default performance profile metadata', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      hitTester: createHitTesterSpy(),
      appearance: createTestAppearance(),
      windowController,
    });

    const stage = root.querySelector<HTMLElement>('.pet-stage');

    expect(stage?.dataset.os).toBe('browser');
    expect(stage?.dataset.petPerformancePowerMode).toBe('default');
    expect(stage?.dataset.petVisualEffects).toBe('default');
  });

  it('switches the macOS main pet between one WAAPI animation and one low-power frame loop', async () => {
    vi.stubGlobal('__TAURI_INTERNALS__', {});
    vi.spyOn(window.navigator, 'platform', 'get').mockReturnValue('MacIntel');
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)');
    vi.spyOn(performance, 'now').mockReturnValue(0);

    const pendingFrames = new Map<number, FrameRequestCallback>();
    let nextFrame = 0;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      pendingFrames.set(++nextFrame, callback);
      return nextFrame;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((handle) => {
      pendingFrames.delete(handle);
    });
    const advanceFrame = (timestamp: number) => {
      const [[handle, callback]] = pendingFrames;
      pendingFrames.delete(handle);
      callback(timestamp);
    };

    const activeAnimations = new Set<{ cancel: () => void }>();
    const animate = vi.fn((_frames: Keyframe[]) => {
      const animation = {
        cancel() {
          activeAnimations.delete(animation);
        },
      };
      activeAnimations.add(animation);
      return animation;
    });
    Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value: animate });

    try {
      const root = document.createElement('div');
      const storage = createStorageStub();
      stubGlobalLocalStorage(storage);
      // The bundled pet defaults to vertical breathing (zero rotation); pin the
      // profile-level sway choice so the rotation values below stay meaningful.
      await seedSandboxPreferences(storage, {
        petScale: 1,
        restConfig: DEFAULT_PET_REST_CONFIG,
        appearanceSources: {},
        dividerPercent: 50,
        builtinIdleMotionOverride: 'sway',
      });
      await mountPetApp(root, {
        hitTester: createHitTesterSpy(),
        appearance: createTestAppearance(),
        storage,
        windowController: createWindowControllerSpy(),
      });

      const stage = root.querySelector<HTMLElement>('.pet-stage')!;
      const idleTransform = () => stage.style.getPropertyValue('--pet-idle-transform');
      expect(stage.dataset.os).toBe('mac');
      expect(stage.dataset.petPerformancePowerMode).toBe('default');
      expect(animate).toHaveBeenCalledTimes(1);
      const visibleMotionFrame = stage.querySelector('[data-pet-face-visibility="visible"] .pet-motion-frame');
      expect(animate.mock.contexts[0]).toBe(visibleMotionFrame);
      expect(activeAnimations.size).toBe(1);
      expect(pendingFrames.size).toBe(0);

      commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
        ...preferences,
        performancePowerMode: 'low-power',
      }));
      await flushMicrotasks(4);
      expect(stage.dataset.petPerformancePowerMode).toBe('low-power');
      expect(activeAnimations.size).toBe(0);
      expect(pendingFrames.size).toBe(1);
      advanceFrame(16);
      const firstTransform = idleTransform();
      advanceFrame(32);
      expect(idleTransform()).toBe(firstTransform);
      advanceFrame(50);
      expect(idleTransform()).not.toBe(firstTransform);
      advanceFrame(2400);
      expect(idleTransform()).toBe('translateY(-3px) rotate(0.5207deg) scale(1.014)');
      expect(pendingFrames.size).toBe(1);

      commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
        ...preferences,
        performancePowerMode: 'default',
      }));
      await flushMicrotasks(4);
      expect(stage.dataset.petPerformancePowerMode).toBe('default');
      expect(animate).toHaveBeenCalledTimes(2);
      expect(animate.mock.contexts[1]).toBe(visibleMotionFrame);
      expect(animate.mock.calls[1][0][24]).toEqual({ transform: 'translateY(-4px) rotate(0.6942deg) scale(1.018)' });
      expect(activeAnimations.size).toBe(1);
      expect(pendingFrames.size).toBe(0);
      expect(idleTransform()).toBe('');
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, 'animate');
    }
  });

  it('applies the saved Windows low power profile at mount', async () => {
    enableWindowsTauriRuntime();
    const root = document.createElement('div');
    const storage = createStorageStub();
    stubGlobalLocalStorage(storage);

    await seedSandboxPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      dividerPercent: 50,
      performancePowerMode: 'low-power',
    });

    await mountPetApp(root, {
      hitTester: createHitTesterSpy(),
      appearance: createTestAppearance(),
      storage,
      windowController: createWindowControllerSpy(),
    });

    const stage = root.querySelector<HTMLElement>('.pet-stage');

    expect(stage?.dataset.os).toBe('windows');
    expect(stage?.dataset.petPerformancePowerMode).toBe('low-power');
    expect(stage?.dataset.petVisualEffects).toBe('reduced');
  });

  it('applies a transient Windows low power override without saving preferences', async () => {
    enableWindowsTauriRuntime();
    const root = document.createElement('div');
    const storage = createStorageStub();

    await mountPetApp(root, {
      hitTester: createHitTesterSpy(),
      appearance: createTestAppearance(),
      performancePowerModeOverride: 'low-power',
      storage,
      windowController: createWindowControllerSpy(),
    });

    const stage = root.querySelector<HTMLElement>('.pet-stage');
    expect(stage?.dataset.os).toBe('windows');
    expect(stage?.dataset.petPerformancePowerMode).toBe('low-power');
    expect(stage?.dataset.petVisualEffects).toBe('reduced');
    expect(root.querySelector('[data-setting="performance-power-mode"]')).toBeNull();
    expect(loadPetPreferences(storage).performancePowerMode).toBe('default');
  });

  it('applies the committed theme preference to the document and stops following after unload', async () => {
    const storage = createStorageStub();
    stubGlobalLocalStorage(storage);

    await seedSandboxPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      dividerPercent: 50,
      themePreference: 'dark',
    });

    const root = document.createElement('div');
    await mountPetApp(root, {
      hitTester: createHitTesterSpy(),
      appearance: createTestAppearance(),
      storage,
      windowController: createWindowControllerSpy(),
    });

    // ZP-2026-0097.4：首帧渲染前已应用已提交主题；主窗口菜单与舞台同 document。
    expect(document.documentElement.dataset.petTheme).toBe('dark');

    // 其他窗口提交（revision 链路）→ 主窗口订阅追平。
    commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
      ...preferences,
      themePreference: 'light',
    }));
    await flushMicrotasks(4);
    expect(document.documentElement.dataset.petTheme).toBe('light');

    // beforeunload 停止订阅：后续提交不再更新本 document。
    window.dispatchEvent(new Event('beforeunload'));
    commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
      ...preferences,
      themePreference: 'dark',
    }));
    await flushMicrotasks(4);
    expect(document.documentElement.dataset.petTheme).toBe('light');

    delete document.documentElement.dataset.petTheme;
  });

  it('enters the shy feedback pose when the mounted pet card is clicked below the configured head area from preferences', async () => {
    const root = document.createElement('div');
    const storage = createStorageStub();
    stubGlobalLocalStorage(storage);

    await seedSandboxPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      dividerPercent: 20,
    });

    await mountPetApp(root, {
      hitTester: createHitTesterSpy(),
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
    expect(
      BUNDLED_SYSTEM_GALLERY_ITEMS
        .filter((item) => item.id.startsWith('bundled-xiaoz-feedback-shy'))
        .map((item) => item.src),
    ).toContain(getVisiblePetImage(root)?.getAttribute('src'));
  });

  it('starts dragging from the pet card without flipping when movement crosses the drag threshold', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      hitTester: createHitTesterSpy(),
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

  it('does not start dragging from centered stage whitespace when movement crosses the drag threshold', async () => {
    const root = document.createElement('div');
    const windowController = createWindowControllerSpy();

    await mountPetApp(root, {
      hitTester: createHitTesterSpy(),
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
      hitTester: createHitTesterSpy(),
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
      hitTester: createHitTesterSpy(),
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

});
