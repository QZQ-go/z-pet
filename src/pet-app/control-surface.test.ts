// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPetControlSurface } from './control-surface';
import { createPetPreferencesService } from '../state/pet-preferences-service';
import { loadPetPreferences, MIN_PET_SCALE, savePetPreferences } from '../state/pet-preferences';
import { DEFAULT_PET_REST_CONFIG, type PetRuntimeCommand } from '../runtime/pet-runtime-contract';
import type { PetWindowController } from '../shell/pet-window';
import { resolvePetLayoutContract } from './layout';
import { createPetWindowLayoutSyncController } from './window-layout-sync';
import { applyPetScaleStyle } from './scale-style';

function createStorageStub(): Pick<Storage, 'getItem' | 'setItem'> {
  const map = new Map<string, string>();

  return {
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

function createPreferencesServiceStub(storage: Pick<Storage, 'getItem' | 'setItem'> = createStorageStub()) {
  return createPetPreferencesService({ storage });
}

function createWindowControllerSpy(nativeResizeResult = true): Pick<PetWindowController, 'focusWindow' | 'startDragging' | 'startResizing' | 'getWindowOuterSize' | 'hideWindow' | 'closeWindow'> & {
  focusWindowCalls: number;
  startDraggingCalls: number;
  startResizingCalls: string[];
  hideWindowCalls: number;
  closeWindowCalls: number;
} {
  return {
    focusWindowCalls: 0,
    startDraggingCalls: 0,
    startResizingCalls: [],
    hideWindowCalls: 0,
    closeWindowCalls: 0,
    async focusWindow(): Promise<void> {
      this.focusWindowCalls += 1;
    },
    async startDragging(): Promise<void> {
      this.startDraggingCalls += 1;
    },
    async startResizing(corner): Promise<boolean> {
      this.startResizingCalls.push(corner);
      return nativeResizeResult;
    },
    async getWindowOuterSize(): Promise<{ width: number; height: number }> {
      return { width: 360, height: 556 };
    },
    async hideWindow(): Promise<void> {
      this.hideWindowCalls += 1;
    },
    async closeWindow(): Promise<void> {
      this.closeWindowCalls += 1;
    },
  };
}

function createElements() {
  document.body.innerHTML = `
    <div class="pet-shell">
      <div class="pet-context-menu" hidden>
        <div class="pet-context-menu__group" role="group" aria-label="Chat">
          <button type="button" data-action="open-chat">聊天</button>
          <button type="button" data-action="open-story">异闻簿</button>
        </div>
        <div class="pet-context-menu__separator" role="separator" aria-hidden="true"></div>
        <div class="pet-context-menu__group" role="group" aria-label="Pet settings">
          <button type="button" data-action="open-settings">打开控制台</button>
          <button type="button" data-action="toggle-working" role="menuitemcheckbox" aria-checked="false" data-checked="false">工作模式</button>
          <button type="button" data-action="toggle-low-power" role="menuitemcheckbox" aria-checked="false" data-checked="false">省电模式</button>
          <button type="button" data-action="resize">调整大小</button>
        </div>
        <div class="pet-context-menu__separator" role="separator" aria-hidden="true"></div>
        <div class="pet-context-menu__group pet-context-menu__group--danger" role="group" aria-label="Session exit">
          <button type="button" data-action="hide-pet">隐藏桌宠</button>
          <button type="button" data-action="close-window">关闭桌宠</button>
        </div>
      </div>
      <div class="pet-stage" style="--pet-scale: 1">
        <div class="pet-central-stage">
          <div class="pet-subject-frame" data-pet-subject-frame>
            <button class="pet-card" type="button"></button>
          </div>
        </div>
        <section class="pet-settings-panel" hidden>
          <button type="button" data-action="close-settings">完成</button>
          <input data-setting="idle-rest-delay" type="range" min="5000" max="60000" step="1000" value="20000" />
          <output data-setting-output="idle-rest-delay">20 秒</output>
          <input data-setting="rest-duration" type="range" min="2000" max="20000" step="500" value="5000" />
          <output data-setting-output="rest-duration">5 秒</output>
          <label>
            <input data-setting="performance-power-mode" type="radio" name="performance-power-mode" value="default" checked />
            <span>默认</span>
          </label>
          <label>
            <input data-setting="performance-power-mode" type="radio" name="performance-power-mode" value="low-power" />
            <span>省电</span>
          </label>
          <button type="button" data-action="reset-settings">恢复全部默认</button>
        </section>
        <div class="pet-resize-overlay" hidden>
          <div class="pet-visual-frame">
          </div>
          <div class="pet-resize-actions">
            <div class="pet-resize-scale-label" data-resize-scale-label hidden>100%</div>
            <button type="button" data-action="save-resize" hidden>保存</button>
            <button type="button" data-action="cancel-resize" hidden>取消</button>
          </div>
          <button class="pet-resize-handle" type="button" data-resize-corner="top-left" hidden></button>
          <button class="pet-resize-handle" type="button" data-resize-corner="top-right" hidden></button>
          <button class="pet-resize-handle" type="button" data-resize-corner="bottom-left" hidden></button>
          <button class="pet-resize-handle" type="button" data-resize-corner="bottom-right" hidden></button>
        </div>
      </div>
    </div>
  `;

  const root = document.createElement('div');
  root.style.setProperty('--pet-scale', '1');

  const centralStage = document.body.querySelector<HTMLElement>('.pet-central-stage');
  const subjectFrame = document.body.querySelector<HTMLElement>('.pet-subject-frame');
  const card = document.body.querySelector<HTMLElement>('.pet-card');
  const contextMenu = document.body.querySelector<HTMLElement>('.pet-context-menu');
  const chatAction = document.body.querySelector<HTMLElement>('[data-action="open-chat"]');
  const resizeAction = document.body.querySelector<HTMLElement>('[data-action="resize"]');
  const settingsAction = document.body.querySelector<HTMLElement>('[data-action="open-settings"]');
  const performancePowerModeAction = document.body.querySelector<HTMLElement>('[data-action="toggle-low-power"]');
  const toggleWorkingAction = document.body.querySelector<HTMLElement>('[data-action="toggle-working"]');
  const hidePetAction = document.body.querySelector<HTMLElement>('[data-action="hide-pet"]');
  const closeWindowAction = document.body.querySelector<HTMLElement>('[data-action="close-window"]');
  const resizeOverlay = document.body.querySelector<HTMLElement>('.pet-resize-overlay');
  const resizeScaleLabel = document.body.querySelector<HTMLElement>('[data-resize-scale-label]');
  const saveResizeAction = document.body.querySelector<HTMLElement>('[data-action="save-resize"]');
  const cancelResizeAction = document.body.querySelector<HTMLElement>('[data-action="cancel-resize"]');
  const resizeHandles = Array.from(document.body.querySelectorAll<HTMLElement>('.pet-resize-handle'));
  const settingsPanel = document.body.querySelector<HTMLElement>('.pet-settings-panel');
  const closeSettingsAction = document.body.querySelector<HTMLElement>('[data-action="close-settings"]');
  const resetSettingsAction = document.body.querySelector<HTMLElement>('[data-action="reset-settings"]');
  const idleRestDelayInput = document.body.querySelector<HTMLInputElement>('[data-setting="idle-rest-delay"]');
  const idleRestDelayOutput = document.body.querySelector<HTMLOutputElement>('[data-setting-output="idle-rest-delay"]');
  const restDurationInput = document.body.querySelector<HTMLInputElement>('[data-setting="rest-duration"]');
  const restDurationOutput = document.body.querySelector<HTMLOutputElement>('[data-setting-output="rest-duration"]');
  const performancePowerModeInputs = Array.from(
    document.body.querySelectorAll<HTMLInputElement>('[data-setting="performance-power-mode"]'),
  );

  if (
    !centralStage
    || !subjectFrame
    || !card
    || !contextMenu
    || !chatAction
    || !resizeAction
    || !settingsAction
    || !performancePowerModeAction
    || !toggleWorkingAction
    || !hidePetAction
    || !closeWindowAction
    || !resizeOverlay
    || !resizeScaleLabel
    || !saveResizeAction
    || !cancelResizeAction
    || !settingsPanel
    || !closeSettingsAction
    || !resetSettingsAction
    || !idleRestDelayInput
    || !idleRestDelayOutput
    || !restDurationInput
    || !restDurationOutput
    || performancePowerModeInputs.length !== 2
    || resizeHandles.length !== 4
  ) {
    throw new Error('Failed to create test elements');
  }

  return {
    root,
    centralStage,
    subjectFrame,
    card,
    contextMenu,
    chatAction,
    resizeAction,
    settingsAction,
    performancePowerModeAction,
    toggleWorkingAction,
    hidePetAction,
    closeWindowAction,
    resizeOverlay,
    resizeScaleLabel,
    saveResizeAction,
    cancelResizeAction,
    resizeHandles,
    settingsPanel,
    closeSettingsAction,
    resetSettingsAction,
    idleRestDelayInput,
    idleRestDelayOutput,
    restDurationInput,
    restDurationOutput,
    performancePowerModeInputs,
  };
}

function getResizeHandle(elements: ReturnType<typeof createElements>, corner: string = 'bottom-right'): HTMLElement {
  const resizeHandle = elements.resizeHandles.find((handle) => handle.dataset.resizeCorner === corner);

  if (!resizeHandle) {
    throw new Error(`Expected ${corner} handle`);
  }

  return resizeHandle;
}

describe('pet-control-surface', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('opens stories independently without hiding the pet or changing work mode', async () => {
    const elements = createElements();
    const windowController = createWindowControllerSpy();
    const openStoryWindow = vi.fn();
    const dispatchRuntimeCommand = vi.fn();
    const controlSurface = createPetControlSurface({
      ...elements, configuredPetScale: 1, preferencesService: createPreferencesServiceStub(),
      windowController, applyPetScale() {}, openStoryWindow, dispatchRuntimeCommand,
    });
    controlSurface.attach();
    elements.contextMenu.querySelector<HTMLButtonElement>('[data-action="open-story"]')!.click();
    await Promise.resolve();
    expect(openStoryWindow).toHaveBeenCalledOnce();
    expect(windowController.hideWindowCalls).toBe(0);
    expect(windowController.closeWindowCalls).toBe(0);
    expect(dispatchRuntimeCommand.mock.calls.flat()).not.toContainEqual(expect.objectContaining({ type: 'toggle-working' }));
  });

  it('opens the menu, enters resize mode, and saves the new scale', async () => {
    const elements = createElements();
    const windowController = createWindowControllerSpy();
    const runtimeCommands: PetRuntimeCommand[] = [];

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: MIN_PET_SCALE,
      maxPetScale: 1.5,
      preferencesService: createPreferencesServiceStub(),
      windowController,
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      openSettingsWindow() {},
      dispatchRuntimeCommand(command) {
        runtimeCommands.push(command);
      },
    });

    controlSurface.attach();

    vi.spyOn(elements.contextMenu, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, width: 80, height: 40, top: 0, right: 80, bottom: 40, left: 0, toJSON: () => ({}),
    });

    elements.card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 120 }));
    expect(elements.contextMenu.hidden).toBe(false);
    expect(runtimeCommands).toContainEqual({ type: 'open-context-menu-pose' });
    expect(runtimeCommands).not.toContainEqual({ type: 'interrupt-rest-cycle' });

    elements.resizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(elements.contextMenu.hidden).toBe(true);
    expect(elements.resizeOverlay.hidden).toBe(false);
    expect(elements.resizeScaleLabel.hidden).toBe(false);
    expect(elements.resizeScaleLabel.textContent).toBe('50%');

    const resizeHandle = getResizeHandle(elements);
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    controlSurface.syncResizePreviewScale(1);
    expect(elements.resizeScaleLabel.textContent).toBe('100%');
    controlSurface.syncResizePreviewScale(1.5);
    expect(elements.resizeScaleLabel.textContent).toBe('100%');
    elements.saveResizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(windowController.focusWindowCalls).toBe(0);
    expect(windowController.startResizingCalls).toEqual(['bottom-right']);
    expect(elements.contextMenu.hidden).toBe(true);
    expect(elements.resizeOverlay.hidden).toBe(false);
    expect(elements.resizeScaleLabel.hidden).toBe(false);
    expect(Number(elements.root.style.getPropertyValue('--pet-scale'))).toBe(1);

    for (let index = 0; index < 4; index += 1) {
      await Promise.resolve();
    }

    expect(elements.resizeOverlay.hidden).toBe(false);
    expect(elements.resizeOverlay.dataset.resizeExitClosing).toBe('true');
    expect(elements.resizeScaleLabel.hidden).toBe(true);
    await vi.advanceTimersByTimeAsync(220);
    await Promise.resolve();
    await Promise.resolve();

    expect(elements.resizeOverlay.hidden).toBe(true);
    expect(runtimeCommands).toContainEqual({ type: 'refresh-rest-cycle' });
  });

  it('opens the context menu programmatically and reports visibility changes', () => {
    const elements = createElements();
    const windowController = createWindowControllerSpy();
    const runtimeCommands: PetRuntimeCommand[] = [];
    const visibility: boolean[] = [];
    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(),
      windowController,
      applyPetScale() {},
      dispatchRuntimeCommand(command) {
        runtimeCommands.push(command);
      },
    });

    controlSurface.attach();
    const unsubscribe = controlSurface.onContextMenuVisibilityChange((isOpen) => {
      visibility.push(isOpen);
    });
    vi.spyOn(elements.contextMenu, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, width: 80, height: 40, top: 0, right: 80, bottom: 40, left: 0, toJSON: () => ({}),
    });

    controlSurface.openContextMenuAt({ x: 80, y: 120 });

    expect(elements.contextMenu.hidden).toBe(false);
    expect(windowController.focusWindowCalls).toBe(0);
    expect(runtimeCommands).toContainEqual({ type: 'open-context-menu-pose' });
    expect(visibility).toEqual([true]);

    document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));

    expect(elements.contextMenu.hidden).toBe(true);
    expect(visibility).toEqual([true, false]);
    unsubscribe();
  });

  it('keeps the browser fallback menu at the requested point', () => {
    const elements = createElements();
    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(),
      applyPetScale() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    vi.spyOn(elements.contextMenu, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      width: 80,
      height: 40,
      top: 0,
      right: 80,
      bottom: 40,
      left: 0,
      toJSON: () => ({}),
    });

    controlSurface.openContextMenuAt({ x: 80, y: 120 });

    expect(elements.contextMenu.style.left).toBe('80px');
    expect(elements.contextMenu.style.top).toBe('120px');
  });

  it.each([1, 2])('expands below the feet, waits for native geometry, and restores the pet at DPR %s', async (dpr) => {
    const elements = createElements();
    const initial = resolvePetLayoutContract(1, false, 'idle');
    const origin = { x: -1800 * dpr, y: 80 * dpr };
    const savedOrigin = { ...origin };
    let physicalSize = initial.windowSize;
    let finishFrame: (() => void) | undefined;
    let gate = false;
    const setViewport = (width: number, height: number) => {
      vi.stubGlobal('innerWidth', width);
      vi.stubGlobal('innerHeight', height);
    };
    setViewport(initial.windowSize.width, initial.windowSize.height);
    const controller = {
      ...createWindowControllerSpy(),
      getWindowOuterPosition: async () => ({ ...origin }),
      getScaleFactor: async () => dpr,
      getWorkAreaAt: vi.fn(async () => ({ position: { x: -1920 * dpr, y: 0 }, size: { width: 1920 * dpr, height: 1080 * dpr } })),
      syncWindowSizeKeepingCenter: async () => {},
      async syncWindowSizeKeepingPoint(size, anchor) {
        if (gate) await new Promise<void>((resolve) => { finishFrame = resolve; });
        origin.x += (anchor.current.x - anchor.next!.x) * dpr;
        origin.y += (anchor.current.y - anchor.next!.y) * dpr;
        physicalSize = size;
        setViewport(size.width, size.height);
      },
    } satisfies Partial<PetWindowController>;
    const layoutSync = createPetWindowLayoutSyncController({ windowController: controller as unknown as PetWindowController, suppressInitialWindowReveal: true });
    const commands: PetRuntimeCommand[] = [];
    const applyScale = (scale: number, options = {}) => applyPetScaleStyle({ root: document.body, stage: elements.card.parentElement!, scale, ...options });
    const surface = createPetControlSurface({ ...elements, configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(), windowController: controller,
      applyPetScale: applyScale, syncWindowLayout: layoutSync.syncWindowLayout,
      dispatchRuntimeCommand(command) { commands.push(command); },
    });
    surface.attach();
    await vi.advanceTimersByTimeAsync(0);
    vi.spyOn(elements.contextMenu, 'getBoundingClientRect').mockReturnValue({ width: 166, height: 220 } as DOMRect);
    gate = true;
    surface.openContextMenuAt({ x: 220, y: 470 });
    await vi.advanceTimersByTimeAsync(0);
    expect(finishFrame).toBeDefined();
    expect(elements.contextMenu.style.visibility).toBe('hidden');
    expect(commands).not.toContainEqual({ type: 'open-context-menu-pose' });
    finishFrame!();
    gate = false;
    await vi.advanceTimersByTimeAsync(32);
    expect(elements.contextMenu.style.visibility).toBe('');
    expect(physicalSize.height).toBeGreaterThan(initial.windowSize.height);
    expect(Number.parseFloat(elements.contextMenu.style.top)).toBe(476);
    expect(origin.y + Number.parseFloat(elements.contextMenu.style.top) * dpr).toBe(savedOrigin.y + 476 * dpr);
    expect(origin).toEqual(savedOrigin);
    expect(controller.getWorkAreaAt).toHaveBeenCalledWith({ x: savedOrigin.x + 220 * dpr, y: savedOrigin.y + 470 * dpr });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await vi.advanceTimersByTimeAsync(32);
    expect(elements.contextMenu.hidden).toBe(true);
    expect(physicalSize).toEqual(initial.windowSize);
    expect(origin).toEqual(savedOrigin);
    expect(document.body.hasAttribute('data-pet-menu-layout')).toBe(false);
    // A close during the native write must restore after that write finishes.
    commands.length = 0;
    gate = true;
    surface.openContextMenuAt({ x: 220, y: 470 });
    await vi.advanceTimersByTimeAsync(0);
    surface.closeContextMenu();
    gate = false;
    finishFrame!();
    await vi.advanceTimersByTimeAsync(32);
    expect(elements.contextMenu.hidden).toBe(true);
    expect(physicalSize).toEqual(initial.windowSize);
    expect(origin).toEqual(savedOrigin);
    expect(commands).not.toContainEqual({ type: 'open-context-menu-pose' });
  });

  it('cancels a pending menu open before it can resize or reveal a stale menu', async () => {
    vi.stubGlobal('innerWidth', 392);
    vi.stubGlobal('innerHeight', 512);
    const elements = createElements();
    let resolveWorkArea!: (area: { position: { x: number; y: number }; size: { width: number; height: number } }) => void;
    const syncWindowLayout = vi.fn(async (_options: { layoutContract?: unknown }) => {});
    const surface = createPetControlSurface({ ...elements, configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(),
      windowController: { ...createWindowControllerSpy(), getWindowOuterPosition: async () => ({ x: 0, y: 0 }), getScaleFactor: async () => 1,
        getWorkAreaAt: () => new Promise((resolve) => { resolveWorkArea = resolve; }), },
      applyPetScale() {}, syncWindowLayout, dispatchRuntimeCommand() {},
    });
    surface.attach();
    surface.openContextMenuAt({ x: 200, y: 470 });
    await vi.advanceTimersByTimeAsync(0);
    surface.closeContextMenu();
    resolveWorkArea({ position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 } });
    await vi.advanceTimersByTimeAsync(32);
    expect(elements.contextMenu.hidden).toBe(true);
    expect(surface.isContextMenuLayoutActive()).toBe(false);
    expect(syncWindowLayout.mock.calls.every(([options]) => !options.layoutContract)).toBe(true);
  });

  it('toggles working mode from the reachable context menu action', () => {
    const elements = createElements();
    const runtimeCommands: PetRuntimeCommand[] = [];
    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(),
      applyPetScale() {},
      dispatchRuntimeCommand(command) {
        runtimeCommands.push(command);
      },
    });

    controlSurface.attach();
    controlSurface.syncWorkingState(false);
    elements.card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 120 }));
    elements.toggleWorkingAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(elements.contextMenu.hidden).toBe(true);
    expect(runtimeCommands).toContainEqual({ type: 'toggle-working' });

    controlSurface.syncWorkingState(true);
    expect(elements.toggleWorkingAction.textContent).toBe('闲置模式');
    expect(elements.toggleWorkingAction.getAttribute('aria-checked')).toBe('true');
    expect(elements.toggleWorkingAction.dataset.checked).toBe('true');
  });

  it('keeps resize controls visible until the exit window layout settles', async () => {
    const elements = createElements();
    const runtimeCommands: PetRuntimeCommand[] = [];
    const resizeLayoutStates: Array<boolean | undefined> = [];
    let resolveLayout!: () => void;
    let deferNextLayout = true;
    const syncWindowLayout = vi.fn(
      () => {
        if (!deferNextLayout) {
          return Promise.resolve();
        }

        deferNextLayout = false;
        return new Promise<void>((resolve) => {
          resolveLayout = resolve;
        });
      },
    );

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(),
      applyPetScale(scale, options) {
        elements.root.style.setProperty('--pet-scale', String(scale));
        resizeLayoutStates.push(options?.resizeLayoutActive);
      },
      syncWindowLayout,
      openSettingsWindow() {},
      dispatchRuntimeCommand(command) {
        runtimeCommands.push(command);
      },
    });

    controlSurface.attach();

    vi.spyOn(elements.contextMenu, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, width: 80, height: 40, top: 0, right: 80, bottom: 40, left: 0, toJSON: () => ({}),
    });

    elements.card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 120 }));
    elements.resizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    await Promise.resolve();
    syncWindowLayout.mockClear();
    runtimeCommands.length = 0;
    resizeLayoutStates.length = 0;
    controlSurface.syncResizePreviewScale(1.25);

    elements.cancelResizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(syncWindowLayout).toHaveBeenCalledOnce();
    expect(elements.resizeOverlay.hidden).toBe(false);
    expect(elements.cancelResizeAction.hidden).toBe(false);
    expect(resizeLayoutStates[resizeLayoutStates.length - 1]).toBe(true);
    expect(runtimeCommands).not.toContainEqual({ type: 'refresh-rest-cycle' });

    resolveLayout();
    await Promise.resolve();
    await Promise.resolve();

    expect(elements.resizeOverlay.hidden).toBe(false);
    expect(elements.resizeOverlay.dataset.resizeExitClosing).toBe('true');
    expect(elements.cancelResizeAction.hidden).toBe(true);
    expect(resizeLayoutStates[resizeLayoutStates.length - 1]).toBe(false);
    expect(runtimeCommands).not.toContainEqual({ type: 'refresh-rest-cycle' });

    await vi.advanceTimersByTimeAsync(220);
    await Promise.resolve();

    expect(elements.resizeOverlay.hidden).toBe(true);
    expect(elements.resizeOverlay.dataset.resizeExitClosing).toBeUndefined();
    expect(runtimeCommands).toContainEqual({ type: 'refresh-rest-cycle' });
  });

  it('passes the last dragged resize corner into the exit layout sync when saving', async () => {
    const elements = createElements();
    const syncWindowLayout = vi.fn(async () => {});

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(false),
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      syncWindowLayout,
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    elements.resizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    syncWindowLayout.mockClear();

    const resizeHandle = getResizeHandle(elements, 'top-right');
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      screenX: 600,
      screenY: 500,
    }));
    await Promise.resolve();

    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      screenX: 660,
      screenY: 440,
    }));
    window.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true,
      screenX: 660,
      screenY: 440,
    }));

    syncWindowLayout.mockClear();
    elements.saveResizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await Promise.resolve();

    expect(syncWindowLayout).toHaveBeenCalledWith(
      expect.objectContaining({
        isEditing: false,
        wasEditing: true,
        activeResizeCorner: 'top-right',
      }),
    );
  });

  it('clears stale document selection when resize editing starts and finishes', async () => {
    const elements = createElements();
    const removeAllRanges = vi.fn();

    vi.spyOn(document, 'getSelection').mockReturnValue({
      removeAllRanges,
    } as unknown as Selection);

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(false),
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    elements.resizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(removeAllRanges).toHaveBeenCalledTimes(1);

    const resizeHandle = getResizeHandle(elements, 'bottom-right');
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      screenX: 600,
      screenY: 500,
    }));
    await Promise.resolve();

    expect(removeAllRanges).toHaveBeenCalledTimes(2);

    window.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true,
      screenX: 640,
      screenY: 540,
    }));

    expect(removeAllRanges).toHaveBeenCalledTimes(3);
  });

  it('dispatches a delayed phone-call close command when the context menu closes', () => {
    const elements = createElements();
    const runtimeCommands: PetRuntimeCommand[] = [];

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(),
      applyPetScale() {},
      openSettingsWindow() {},
      dispatchRuntimeCommand(command) {
        runtimeCommands.push(command);
      },
    });

    controlSurface.attach();

    vi.spyOn(elements.contextMenu, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, width: 80, height: 40, top: 0, right: 80, bottom: 40, left: 0, toJSON: () => ({}),
    });

    elements.card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 120 }));
    document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 10, clientY: 10 }));

    expect(runtimeCommands).toContainEqual({ type: 'close-context-menu-pose', delayMs: 1000 });
  });

  it('applies the current scale before revealing centered resize edit mode', () => {
    const elements = createElements();
    const overlayHiddenWhenScaleApplied: boolean[] = [];

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(),
      applyPetScale(scale) {
        overlayHiddenWhenScaleApplied.push(elements.resizeOverlay.hidden);
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    const initialApplyCount = overlayHiddenWhenScaleApplied.length;

    controlSurface.attach();
    elements.resizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(overlayHiddenWhenScaleApplied).toHaveLength(initialApplyCount + 1);
    expect(overlayHiddenWhenScaleApplied[overlayHiddenWhenScaleApplied.length - 1]).toBe(true);
    expect(elements.resizeOverlay.hidden).toBe(false);
    expect(elements.resizeScaleLabel.hidden).toBe(false);
    expect(elements.saveResizeAction.hidden).toBe(false);
    expect(elements.cancelResizeAction.hidden).toBe(false);
    expect(elements.resizeHandles.every((handle) => handle.hidden)).toBe(false);
  });

  it('keeps the initial pet scale when the first preference snapshot is still the default scale', () => {
    const elements = createElements();
    const preferencesService = createPreferencesServiceStub();
    const subscribe = preferencesService.subscribe.bind(preferencesService);

    vi.spyOn(preferencesService, 'subscribe').mockImplementation((listener) => {
      const unsubscribe = subscribe(listener);
      listener(preferencesService.getSnapshot());
      return unsubscribe;
    });

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: MIN_PET_SCALE,
      maxPetScale: 1.5,
      preferencesService,
      windowController: createWindowControllerSpy(),
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    elements.resizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(elements.resizeScaleLabel.textContent).toBe('50%');
    expect(Number(elements.root.style.getPropertyValue('--pet-scale'))).toBe(MIN_PET_SCALE);
  });

  it('accepts preference scale updates after the control surface is attached', () => {
    const elements = createElements();
    const preferencesService = createPreferencesServiceStub();
    const subscribe = preferencesService.subscribe.bind(preferencesService);

    vi.spyOn(preferencesService, 'subscribe').mockImplementation((listener) => {
      const unsubscribe = subscribe(listener);
      listener(preferencesService.getSnapshot());
      return unsubscribe;
    });

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: MIN_PET_SCALE,
      maxPetScale: 1.5,
      preferencesService,
      windowController: createWindowControllerSpy(),
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    preferencesService.setConfiguredPetScale(1);
    elements.resizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(elements.resizeScaleLabel.textContent).toBe('100%');
  });

  it('lets the resize scale label text accept a target percentage on double click', () => {
    const elements = createElements();
    const syncWindowLayout = vi.fn(async () => undefined);

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: MIN_PET_SCALE,
      maxPetScale: 1.5,
      preferencesService: createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(),
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      syncWindowLayout,
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    elements.resizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    syncWindowLayout.mockClear();

    const labelValue = elements.resizeScaleLabel.querySelector<HTMLElement>('[data-resize-scale-label-value]');

    expect(labelValue?.textContent).toBe('50%');

    elements.resizeScaleLabel.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));

    if (!labelValue) {
      throw new Error('Expected resize scale label value to mount');
    }

    expect(labelValue.contentEditable).toBe('plaintext-only');
    expect(labelValue.textContent).toBe('50%');

    labelValue.textContent = '150';
    labelValue.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));

    expect(labelValue.contentEditable).toBe('false');
    expect(labelValue?.textContent).toBe('100%');
    expect(Number(elements.root.style.getPropertyValue('--pet-scale'))).toBe(1);
    expect(syncWindowLayout).not.toHaveBeenCalled();
  });

  it('enters resize editing without switching to a max editing canvas preview', () => {
    const elements = createElements();
    const appliedScales: Array<{
      scale: number;
      resizeLayoutActive?: boolean;
    }> = [];

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      maxPetScale: 1.5,
      preferencesService: createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(),
      applyPetScale(scale, options) {
        elements.root.style.setProperty('--pet-scale', String(scale));
        appliedScales.push({
          scale,
          resizeLayoutActive: options?.resizeLayoutActive,
        });
      },
      syncWindowLayout: vi.fn(async () => undefined),
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    elements.resizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(appliedScales[appliedScales.length - 1]).toMatchObject({
      scale: 1,
      resizeLayoutActive: true,
    });
  });

  it('cancels the inline resize scale edit with Escape', () => {
    const elements = createElements();

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      maxPetScale: 1.5,
      preferencesService: createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(),
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    elements.resizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    const labelValue = elements.resizeScaleLabel.querySelector<HTMLElement>('[data-resize-scale-label-value]');

    elements.resizeScaleLabel.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));

    if (!labelValue) {
      throw new Error('Expected resize scale label value to mount');
    }

    labelValue.textContent = '100';
    labelValue.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));

    expect(labelValue.contentEditable).toBe('false');
    expect(labelValue?.textContent).toBe('100%');
    expect(Number(elements.root.style.getPropertyValue('--pet-scale'))).toBe(1);
  });

  it('suppresses the next card click after drag threshold triggers window dragging', () => {
    const elements = createElements();
    const windowController = createWindowControllerSpy();

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(),
      windowController,
      applyPetScale() {},
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();

    elements.card.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 24, clientY: 24 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 24, clientY: 24 }));

    expect(windowController.startDraggingCalls).toBe(1);
    expect(controlSurface.consumeSuppressedClick()).toBe(true);
    expect(controlSurface.consumeSuppressedClick()).toBe(false);
  });

  it('limits drag arming to the nested pet card instead of centered whitespace on a broader subject frame', () => {
    const elements = createElements();
    const windowController = createWindowControllerSpy();

    const controlSurface = createPetControlSurface({
      ...elements,
      card: elements.subjectFrame,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(),
      windowController,
      applyPetScale() {},
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();

    elements.subjectFrame.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 24, clientY: 24 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 24, clientY: 24 }));

    expect(windowController.startDraggingCalls).toBe(0);
    expect(controlSurface.consumeSuppressedClick()).toBe(false);

    elements.card.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 30, clientY: 30 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 44, clientY: 44 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 44, clientY: 44 }));

    expect(windowController.startDraggingCalls).toBe(1);
    expect(controlSurface.consumeSuppressedClick()).toBe(true);
  });

  it('falls back to manual screen-space resize when native resize is unavailable', async () => {
    const elements = createElements();
    const windowController = createWindowControllerSpy(false);

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(),
      windowController,
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    elements.resizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    const resizeHandle = getResizeHandle(elements, 'bottom-right');
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      screenX: 600,
      screenY: 500,
    }));
    await Promise.resolve();

    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      screenX: 720,
      screenY: 620,
    }));

    expect(windowController.startResizingCalls).toEqual(['bottom-right']);
    expect(Number(elements.root.style.getPropertyValue('--pet-scale'))).toBe(1);
  });

  it('uses manual screen-space resize immediately on macOS without invoking native resize', () => {
    const elements = createElements();
    const windowController = createWindowControllerSpy(true);
    const originalUserAgent = navigator.userAgent;
    const tauriInternalsDescriptor = Object.getOwnPropertyDescriptor(window, '__TAURI_INTERNALS__');

    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36',
    });
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      configurable: true,
      value: {},
    });

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(),
      windowController,
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    elements.resizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    const resizeHandle = getResizeHandle(elements, 'bottom-right');
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      screenX: 600,
      screenY: 500,
    }));
    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      screenX: 720,
      screenY: 620,
    }));

    expect(windowController.startResizingCalls).toEqual([]);
    expect(Number(elements.root.style.getPropertyValue('--pet-scale'))).toBe(1);

    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: originalUserAgent,
    });
    if (tauriInternalsDescriptor) {
      Object.defineProperty(window, '__TAURI_INTERNALS__', tauriInternalsDescriptor);
    } else {
      delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    }
  });

  it('uses native resize handles on Windows when the dev-only handles are invoked', () => {
    const elements = createElements();
    const windowController = createWindowControllerSpy(true);
    const originalUserAgent = navigator.userAgent;
    const originalPlatform = navigator.platform;
    const tauriInternalsDescriptor = Object.getOwnPropertyDescriptor(window, '__TAURI_INTERNALS__');

    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    });
    Object.defineProperty(window.navigator, 'platform', {
      configurable: true,
      value: 'Win32',
    });
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      configurable: true,
      value: {},
    });

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(),
      windowController,
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    elements.resizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    const resizeHandle = getResizeHandle(elements, 'bottom-right');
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
    const scaleAtMinimum = Number(elements.root.style.getPropertyValue('--pet-scale'));
    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      screenX: -240,
      screenY: -240,
    }));

    expect(windowController.startResizingCalls).toEqual(['bottom-right']);
    expect(scaleAtMinimum).toBe(1);
    expect(Number(elements.root.style.getPropertyValue('--pet-scale'))).toBe(1);

    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: originalUserAgent,
    });
    Object.defineProperty(window.navigator, 'platform', {
      configurable: true,
      value: originalPlatform,
    });
    if (tauriInternalsDescriptor) {
      Object.defineProperty(window, '__TAURI_INTERNALS__', tauriInternalsDescriptor);
    } else {
      delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    }
  });

  it('opens the Windows resize editor instead of entering main-window handle editing', () => {
    const elements = createElements();
    const windowController = createWindowControllerSpy(true);
    const runtimeCommands: PetRuntimeCommand[] = [];
    const openResizeEditor = vi.fn();
    const originalUserAgent = navigator.userAgent;
    const originalPlatform = navigator.platform;
    const tauriInternalsDescriptor = Object.getOwnPropertyDescriptor(window, '__TAURI_INTERNALS__');

    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    });
    Object.defineProperty(window.navigator, 'platform', {
      configurable: true,
      value: 'Win32',
    });
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      configurable: true,
      value: {},
    });

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(),
      windowController,
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      openResizeEditor,
      dispatchRuntimeCommand(command) {
        runtimeCommands.push(command);
      },
    });

    controlSurface.attach();
    elements.resizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(openResizeEditor).toHaveBeenCalledTimes(1);
    expect(elements.resizeOverlay.hidden).toBe(true);
    expect(controlSurface.isResizeEditing()).toBe(false);
    expect(windowController.startResizingCalls).toEqual([]);
    expect(runtimeCommands).toContainEqual({ type: 'interrupt-rest-cycle' });
    expect(elements.resizeOverlay.querySelector('[data-resize-slider]')).toBeNull();
    expect(elements.resizeHandles.every((handle) => handle.hidden)).toBe(true);

    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: originalUserAgent,
    });
    Object.defineProperty(window.navigator, 'platform', {
      configurable: true,
      value: originalPlatform,
    });
    if (tauriInternalsDescriptor) {
      Object.defineProperty(window, '__TAURI_INTERNALS__', tauriInternalsDescriptor);
    } else {
      delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    }
  });

  it('opens the management console from the context menu', async () => {
    const elements = createElements();
    const openSettingsWindow = vi.fn();

    const controlSurface = createPetControlSurface({
      ...elements,
      settingsPanel: undefined,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(),
      applyPetScale() {},
      openSettingsWindow,
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();

    vi.spyOn(elements.contextMenu, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, width: 80, height: 40, top: 0, right: 80, bottom: 40, left: 0, toJSON: () => ({}),
    });

    elements.card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 120 }));
    elements.settingsAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await Promise.resolve();

    expect(openSettingsWindow).toHaveBeenCalledOnce();
    expect(elements.contextMenu.hidden).toBe(true);
  });

  it('focuses the management console from the context menu when it is already open', async () => {
    const elements = createElements();
    const openSettingsWindow = vi.fn(async () => undefined);

    const controlSurface = createPetControlSurface({
      ...elements,
      settingsPanel: undefined,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(),
      applyPetScale() {},
      openSettingsWindow,
      isSettingsWindowOpen: vi.fn(async () => true),
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();

    vi.spyOn(elements.contextMenu, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, width: 80, height: 40, top: 0, right: 80, bottom: 40, left: 0, toJSON: () => ({}),
    });

    elements.card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 120 }));
    elements.settingsAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();

    expect(openSettingsWindow).toHaveBeenCalledOnce();
    expect(elements.contextMenu.hidden).toBe(true);
    expect(elements.settingsAction.textContent).toBe('打开控制台');
  });

  it('opens the chat window from the context menu and closes the menu first', () => {
    const elements = createElements();
    const openChatWindow = vi.fn();

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(),
      applyPetScale() {},
      openChatWindow,
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();

    vi.spyOn(elements.contextMenu, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, width: 112, height: 68, top: 0, right: 112, bottom: 68, left: 0, toJSON: () => ({}),
    });

    elements.card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 120 }));
    elements.chatAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(openChatWindow).toHaveBeenCalledOnce();
    expect(elements.contextMenu.hidden).toBe(true);
  });

  it('opens the console window from the context menu settings action even when a local settings panel exists', async () => {
    const elements = createElements();
    const openSettingsWindow = vi.fn();

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(),
      applyPetScale() {},
      openSettingsWindow,
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    elements.settingsAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await Promise.resolve();

    expect(openSettingsWindow).toHaveBeenCalledTimes(1);
    expect(elements.settingsPanel.hidden).toBe(true);
  });

  it('preserves the persisted divider percentage when reset settings is clicked without embedded divider controls', () => {
    const elements = createElements();
    const storage = createStorageStub();
    const customRestConfig = {
      ...DEFAULT_PET_REST_CONFIG,
      idleRestDelayMs: 12_000,
      restDurationMs: 4_500,
    };

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: customRestConfig,
      appearanceSources: {},
      dividerPercent: 35,
    });

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(storage),
      windowController: createWindowControllerSpy(),
      applyPetScale() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    elements.settingsAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    elements.resetSettingsAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(loadPetPreferences(storage as Storage).restConfig).toEqual(DEFAULT_PET_REST_CONFIG);
    expect(loadPetPreferences(storage as Storage).dividerPercent).toBe(35);
  });

  it('persists the embedded performance mode toggle and resets it with local settings', () => {
    const elements = createElements();
    const storage = createStorageStub();
    const preferencesService = createPreferencesServiceStub(storage);
    const lowPowerInput = elements.performancePowerModeInputs.find(
      (input) => input.value === 'low-power',
    );

    if (!lowPowerInput) {
      throw new Error('Expected low power input');
    }

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService,
      windowController: createWindowControllerSpy(),
      applyPetScale() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    lowPowerInput.checked = true;
    lowPowerInput.dispatchEvent(new Event('change', { bubbles: true }));

    expect(loadPetPreferences(storage as Storage).performancePowerMode).toBe('low-power');

    elements.resetSettingsAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(loadPetPreferences(storage as Storage).performancePowerMode).toBe('default');
  });

  it('toggles low power mode from the reachable context menu action', () => {
    const elements = createElements();
    const storage = createStorageStub();
    const preferencesService = createPreferencesServiceStub(storage);

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService,
      windowController: createWindowControllerSpy(),
      applyPetScale() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();

    expect(elements.performancePowerModeAction.getAttribute('aria-checked')).toBe('false');

    elements.performancePowerModeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(loadPetPreferences(storage as Storage).performancePowerMode).toBe('low-power');
    expect(elements.performancePowerModeAction.getAttribute('aria-checked')).toBe('true');
    expect(elements.performancePowerModeAction.dataset.checked).toBe('true');

    elements.performancePowerModeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(loadPetPreferences(storage as Storage).performancePowerMode).toBe('default');
    expect(elements.performancePowerModeAction.getAttribute('aria-checked')).toBe('false');
  });

  it('keeps the latest stored divider percentage when the pet window later saves unrelated preferences', () => {
    const elements = createElements();
    const storage = createStorageStub();
    const customRestConfig = {
      ...DEFAULT_PET_REST_CONFIG,
      idleRestDelayMs: 12_000,
      restDurationMs: 4_500,
    };

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: customRestConfig,
      appearanceSources: {},
      dividerPercent: 50,
    });

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(storage),
      windowController: createWindowControllerSpy(),
      applyPetScale() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: customRestConfig,
      appearanceSources: {},
      dividerPercent: 35,
    });

    elements.settingsAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    elements.resetSettingsAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(loadPetPreferences(storage as Storage).restConfig).toEqual(DEFAULT_PET_REST_CONFIG);
    expect(loadPetPreferences(storage as Storage).dividerPercent).toBe(35);
  });

  it('preserves actionEditor action-group settings when embedded settings save unrelated preferences', () => {
    const elements = createElements();
    const storage = createStorageStub();
    const customRestConfig = {
      ...DEFAULT_PET_REST_CONFIG,
      idleRestDelayMs: 12_000,
      restDurationMs: 4_500,
    };

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: customRestConfig,
      appearanceSources: {},
      actionEditorActionGroupSettings: {
        'rest-phone': {
          durationMs: 6_500,
          selectedAppliedActionId: null,
        },
      },
      dividerPercent: 35,
    });

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(storage),
      windowController: createWindowControllerSpy(),
      applyPetScale() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    elements.settingsAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    elements.restDurationInput.value = '5000';
    elements.restDurationInput.dispatchEvent(new Event('input', { bubbles: true }));

    expect(loadPetPreferences(storage as Storage).actionEditorActionGroupSettings).toEqual({
      'rest-phone': {
        durationMs: 6_500,
        selectedAppliedActionId: null,
      },
    });
  });

  it('keeps the context menu inset from viewport edges so its shadow is not clipped', () => {
    const elements = createElements();

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(),
      applyPetScale() {},
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();

    vi.spyOn(elements.contextMenu, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, width: 108, height: 44, top: 0, right: 108, bottom: 44, left: 0, toJSON: () => ({}),
    });

    elements.card.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: window.innerWidth + 100,
      clientY: window.innerHeight + 100,
    }));

    expect(Number.parseFloat(elements.contextMenu.style.left)).toBeLessThanOrEqual(window.innerWidth - 108 - 18);
    expect(Number.parseFloat(elements.contextMenu.style.top)).toBeLessThanOrEqual(window.innerHeight - 44 - 18);

    elements.card.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 0,
      clientY: 0,
    }));

    expect(Number.parseFloat(elements.contextMenu.style.left)).toBeGreaterThanOrEqual(18);
    expect(Number.parseFloat(elements.contextMenu.style.top)).toBeGreaterThanOrEqual(18);
  });

  it('closes the pet window from the custom menu action', () => {
    const elements = createElements();
    const windowController = createWindowControllerSpy();

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(),
      windowController,
      applyPetScale() {},
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    elements.closeWindowAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(windowController.closeWindowCalls).toBe(1);
  });

  it('hides the pet window from the custom menu action', () => {
    const elements = createElements();
    const windowController = createWindowControllerSpy();

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService: createPreferencesServiceStub(),
      windowController,
      applyPetScale() {},
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    elements.hidePetAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(windowController.hideWindowCalls).toBe(1);
    expect(windowController.closeWindowCalls).toBe(0);
  });
});
