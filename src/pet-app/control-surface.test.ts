// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPetControlSurface } from './control-surface';
import { createDefaultPetPreferences } from '../state/pet-preferences-defaults';
import type { PetPreferencesRepositoryService } from '../state/pet-preferences-repository-service';
import type { PetPreferencesOperations } from '../state/pet-preferences-service-operations';
import type { PetPreferencesSubmitOutcome } from '../state/pet-preferences-repository-service';
import { MIN_PET_SCALE } from '../state/pet-preferences';
import type { PetRuntimeCommand } from '../runtime/pet-runtime-contract';
import type { PetWindowController } from '../shell/pet-window';
import { resolvePetLayoutContract } from './layout';
import { createPetWindowLayoutSyncController } from './window-layout-sync';
import { applyPetScaleStyle } from './scale-style';
import type { ReplyBubbleLayoutHost } from './reply-bubble-placement';
import { fitPetOverlayInWindow } from './control-surface-menu';
import { createInteractiveOverlayHitTest } from './runtime';

/**
 * 控制台面测试用的同步偏好桩：提供 repository service 的读取/订阅切片与
 * setConfiguredPetScale 提交桩。真实 CAS / 幂等语义由 repository-service
 * 与 operations 的专项测试覆盖。
 */
function createPreferencesServiceStub(): {
  preferencesService: PetPreferencesRepositoryService;
  preferencesOperations: PetPreferencesOperations;
} {
  const preferences = createDefaultPetPreferences();
  const listeners = new Set<(snapshot: typeof preferences) => void>();

  const notify = (): void => {
    const snapshot = JSON.parse(JSON.stringify(preferences)) as typeof preferences;
    for (const listener of listeners) {
      listener(snapshot);
    }
  };

  const preferencesService = {
    repositoryKind: 'test-fake',
    getSnapshot: () => JSON.parse(JSON.stringify(preferences)) as typeof preferences,
    subscribe(listener: (snapshot: typeof preferences) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    mount: async () => ({ status: 'ready' }) as const,
    unmount: () => {},
    reload: async () => {},
    submit: async () => ({ status: 'not-ready', snapshot: null }) as PetPreferencesSubmitOutcome,
  } as unknown as PetPreferencesRepositoryService;

  const preferencesOperations = {
    setConfiguredPetScale: async (petScale: number): Promise<PetPreferencesSubmitOutcome> => {
      preferences.petScale = petScale;
      preferences.localAppState.petScale = petScale;
      notify();
      return { status: 'committed', snapshot: JSON.parse(JSON.stringify(preferences)) as typeof preferences, committedRevision: 0 };
    },
  } as unknown as PetPreferencesOperations;

  return { preferencesService, preferencesOperations };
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
          <button type="button" data-action="resize">调整大小</button>
        </div>
        <div class="pet-context-menu__separator" role="separator" aria-hidden="true"></div>
        <div class="pet-context-menu__group pet-context-menu__group--danger" role="group" aria-label="Session exit">
          <button type="button" data-action="hide-pet">隐藏桌宠</button>
          <button type="button" data-action="close-window">关闭桌宠</button>
        </div>
      </div>
      <div class="pet-hover-actions" role="group" hidden inert aria-hidden="true" data-pet-overlay-hit="controls">
        <button type="button" class="pet-hover-actions__button" data-action="open-quick-input" tabindex="-1">快捷输入</button>
        <span class="pet-hover-actions__hint" hidden>和我说句话</span>
      </div>
      <div class="pet-stage" style="--pet-scale: 1">
        <div class="pet-central-stage">
          <div class="pet-subject-frame" data-pet-subject-frame>
            <button class="pet-card" type="button"></button>
          </div>
        </div>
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
  const hoverActions = document.body.querySelector<HTMLElement>('.pet-hover-actions');
  const quickInputAction = document.body.querySelector<HTMLElement>('[data-action="open-quick-input"]');
  const quickInputHint = document.body.querySelector<HTMLElement>('.pet-hover-actions__hint');
  const chatAction = document.body.querySelector<HTMLElement>('[data-action="open-chat"]');
  const resizeAction = document.body.querySelector<HTMLElement>('[data-action="resize"]');
  const settingsAction = document.body.querySelector<HTMLElement>('[data-action="open-settings"]');
  const hidePetAction = document.body.querySelector<HTMLElement>('[data-action="hide-pet"]');
  const closeWindowAction = document.body.querySelector<HTMLElement>('[data-action="close-window"]');
  const resizeOverlay = document.body.querySelector<HTMLElement>('.pet-resize-overlay');
  const resizeScaleLabel = document.body.querySelector<HTMLElement>('[data-resize-scale-label]');
  const saveResizeAction = document.body.querySelector<HTMLElement>('[data-action="save-resize"]');
  const cancelResizeAction = document.body.querySelector<HTMLElement>('[data-action="cancel-resize"]');
  const resizeHandles = Array.from(document.body.querySelectorAll<HTMLElement>('.pet-resize-handle'));
  if (
    !centralStage
    || !subjectFrame
    || !card
    || !contextMenu
    || !hoverActions
    || !quickInputAction
    || !quickInputHint
    || !chatAction
    || !resizeAction
    || !settingsAction
    || !hidePetAction
    || !closeWindowAction
    || !resizeOverlay
    || !resizeScaleLabel
    || !saveResizeAction
    || !cancelResizeAction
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
    hoverActions,
    quickInputAction,
    quickInputHint,
    chatAction,
    resizeAction,
    settingsAction,
    hidePetAction,
    closeWindowAction,
    resizeOverlay,
    resizeScaleLabel,
    saveResizeAction,
    cancelResizeAction,
    resizeHandles,
  };
}

function mockMenuMotion(menu: HTMLElement) {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const animate = vi.fn(() => {
    let finish!: () => void;
    const finished = new Promise<void>(resolve => { finish = resolve; });
    return { finished, finish, cancel: finish };
  });
  for (const button of menu.querySelectorAll('button')) Object.assign(button, { animate });
  return { animate, finish: () => animate.mock.results.forEach(result => result.value.finish()) };
}

function createMeetingControls() {
  return {
    openQuickInput: vi.fn(),
    onDismiss: vi.fn(),
    onMenuOpening: vi.fn(),
    onMenuReady: vi.fn(),
    onMenuFailed: vi.fn(),
    onDragChange: vi.fn(),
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

  it('resamples a stationary pointer for the invitation and emphasizes the real keyboard only once', () => {
    const elements = createElements();
    const firstMeeting = createMeetingControls();
    const openQuickInputWindow = vi.fn();
    const point = { x: 480, y: 300, insidePet: true, eligible: true };
    const surface = createPetControlSurface({
      ...elements, configuredPetScale: 1, ...createPreferencesServiceStub(), firstMeeting,
      windowController: createWindowControllerSpy(), applyPetScale() {}, openQuickInputWindow,
      dispatchRuntimeCommand(command) {
        if (command.type === 'refresh-interactivity') surface.sampleHoverQuickActions(point);
      },
    });
    surface.attach();
    elements.card.getBoundingClientRect = () => new DOMRect(380, 40, 320, 440);
    surface.sampleHoverQuickActions(point);
    surface.setFirstMeetingMode('head');
    surface.sampleHoverQuickActions(point);
    vi.advanceTimersByTime(800);
    expect(elements.hoverActions.hidden).toBe(true);
    surface.cancelHoverQuickActions(true);
    surface.setFirstMeetingMode('keyboard');
    vi.advanceTimersByTime(399);
    expect(elements.hoverActions.hidden).toBe(true);
    vi.advanceTimersByTime(1);
    expect(elements.quickInputHint.hidden).toBe(true);
    expect(elements.quickInputAction.hasAttribute('data-first-meeting-keyboard')).toBe(true);
    expect(elements.chatAction.parentElement).toBe(elements.hoverActions);
    expect(document.activeElement).toBe(document.body);

    surface.sampleHoverQuickActions({ ...point, eligible: false });
    surface.sampleHoverQuickActions(point);
    vi.advanceTimersByTime(400);
    expect(elements.hoverActions.hidden).toBe(false);
    expect(elements.quickInputAction.hasAttribute('data-first-meeting-keyboard')).toBe(false);
    elements.quickInputAction.click();
    elements.quickInputAction.click();
    expect(firstMeeting.openQuickInput).toHaveBeenCalledOnce();
    expect(openQuickInputWindow).not.toHaveBeenCalled();

    surface.setFirstMeetingMode('input');
    surface.setFirstMeetingMode('keyboard');
    vi.advanceTimersByTime(400);
    expect(elements.hoverActions.hidden).toBe(false);
    expect(elements.quickInputAction.hasAttribute('data-first-meeting-keyboard')).toBe(false);
    surface.setFirstMeetingMode('off');
    surface.sampleHoverQuickActions(point);
    vi.advanceTimersByTime(400);
    expect(elements.quickInputHint.hidden).toBe(true);
    elements.quickInputAction.click();
    expect(openQuickInputWindow).toHaveBeenCalledOnce();
  });

  it('notifies once per real drag and hands hover chat back to the ordinary route', () => {
    const elements = createElements();
    const firstMeeting = createMeetingControls();
    const openChatWindow = vi.fn();
    const surface = createPetControlSurface({
      ...elements, configuredPetScale: 1, ...createPreferencesServiceStub(), firstMeeting, openChatWindow,
      windowController: createWindowControllerSpy(), applyPetScale() {}, dispatchRuntimeCommand() {},
    });
    surface.attach();
    surface.setFirstMeetingMode('head');
    elements.card.dispatchEvent(new MouseEvent('mousedown'));
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 4, buttons: 1 }));
    expect(firstMeeting.onDragChange).not.toHaveBeenCalled();
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 20, buttons: 1 }));
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 30, buttons: 1 }));
    window.dispatchEvent(new MouseEvent('mouseup'));
    expect(firstMeeting.onDragChange.mock.calls).toEqual([[true], [false]]);
    surface.setFirstMeetingMode('keyboard');
    surface.sampleHoverQuickActions({ x: 200, y: 200, insidePet: true, eligible: true });
    vi.advanceTimersByTime(400);
    elements.chatAction.click();
    expect(firstMeeting.onDismiss).toHaveBeenCalledOnce();
    expect(openChatWindow).toHaveBeenCalledOnce();
    expect(firstMeeting.openQuickInput).not.toHaveBeenCalled();
  });

  it('keeps the step visible between lines and exposes only its controls to desktop hit testing', () => {
    const elements = createElements();
    const firstMeeting = createMeetingControls();
    const interactiveOverlays = new Set<HTMLElement>();
    const hit = createInteractiveOverlayHitTest(() => Array.from(interactiveOverlays));
    const surface = createPetControlSurface({
      ...elements, configuredPetScale: 1, ...createPreferencesServiceStub(), firstMeeting, interactiveOverlays,
      windowController: createWindowControllerSpy(), applyPetScale() {}, dispatchRuntimeCommand() {},
    });
    surface.attach();
    firstMeeting.onDismiss.mockImplementation(() => surface.setFirstMeetingMode('off'));
    firstMeeting.onMenuReady.mockImplementation(() => surface.setFirstMeetingMode('off'));
    surface.setFirstMeetingMode('head');
    const progress = document.querySelector<HTMLElement>('.pet-meeting-progress')!;
    expect(progress.textContent).toContain('1/3');
    expect(document.activeElement).toBe(document.body);
    for (const mode of ['keyboard', 'input'] as const) {
      surface.setFirstMeetingMode(mode);
      expect(progress.textContent).toContain('2/3');
    }
    surface.setFirstMeetingMode('menu');
    expect(progress.textContent).toContain('3/3');
    const [open, exit] = progress.querySelectorAll('button');
    progress.getBoundingClientRect = () => new DOMRect(0, 0, 170, 26);
    open.getBoundingClientRect = () => new DOMRect(40, 1, 56, 24);
    exit.getBoundingClientRect = () => new DOMRect(100, 1, 64, 24);
    expect(hit({ x: 15, y: 12 })).toBe(false);
    expect(hit({ x: 70, y: 12 })).toBe(true);
    expect(hit({ x: 120, y: 12 })).toBe(true);
    open.click();
    expect(surface.isContextMenuOpen()).toBe(true);
    expect(progress.textContent).toContain('引导完成');
    expect(document.activeElement).toBe(elements.chatAction);
    expect(exit.textContent).toBe('收起菜单');
    // The pointer is still where the user pressed “打开菜单”. The completion
    // text lets clicks through but should remain readable past auto-close.
    const point = { x: 70, y: 12 };
    expect(hit(point)).toBe(false);
    surface.syncPointerProtection({ ...point, cursorInsidePet: false });
    vi.advanceTimersByTime(2500);
    expect(surface.isContextMenuOpen()).toBe(true);
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: point.x, clientY: point.y }));
    vi.advanceTimersByTime(2500);
    expect(surface.isContextMenuOpen()).toBe(true);
    exit.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    exit.click();
    expect(surface.isContextMenuOpen()).toBe(false);
    expect(firstMeeting.onDismiss).not.toHaveBeenCalled();
    expect(progress.isConnected).toBe(false);
    expect(hit({ x: 120, y: 12 })).toBe(false);

    surface.setFirstMeetingMode('head');
    expect(exit.textContent).toBe('退出引导');
    exit.click();
    expect(progress.isConnected).toBe(false);
    surface.setFirstMeetingMode('keyboard');
    elements.card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(firstMeeting.onDismiss).toHaveBeenCalledTimes(2);
    expect(interactiveOverlays.size).toBe(0);
  });

  it('takes over early, labels only the settled menu, preserves focus and removes the labels on close', async () => {
    const elements = createElements();
    const motion = mockMenuMotion(elements.contextMenu);
    const firstMeeting = createMeetingControls();
    const openSettingsWindow = vi.fn();
    elements.settingsAction.title = '打开控制台';
    let petLeft = 350;
    elements.card.getBoundingClientRect = () => new DOMRect(petLeft, 120, 320, 440);
    const surface = createPetControlSurface({
      ...elements, configuredPetScale: 1, ...createPreferencesServiceStub(), firstMeeting, openSettingsWindow,
      windowController: createWindowControllerSpy(), applyPetScale() {}, dispatchRuntimeCommand() {},
    });
    surface.attach();
    firstMeeting.onMenuReady.mockImplementation(() => surface.setFirstMeetingMode('off'));
    surface.setFirstMeetingMode('head');
    elements.card.dispatchEvent(new MouseEvent('contextmenu', { clientX: 510, clientY: 360, button: 2 }));
    const labels = () => Array.from(elements.contextMenu.querySelectorAll('.pet-context-menu__meeting-label'));
    expect(firstMeeting.onMenuOpening).toHaveBeenCalledOnce();
    expect(firstMeeting.onMenuReady).not.toHaveBeenCalled();
    expect(document.querySelector('.pet-meeting-progress')?.textContent).not.toContain('引导完成');
    expect(labels()).toHaveLength(0);
    expect(document.activeElement).toBe(elements.chatAction);
    motion.finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(firstMeeting.onMenuReady).toHaveBeenCalledOnce();
    expect(document.querySelector('.pet-meeting-progress')?.textContent).toContain('引导完成');
    expect(labels().map(label => [label.parentElement?.dataset.action, label.textContent])).toEqual([
      ['open-chat', '聊天'], ['open-settings', '控制台'],
    ]);
    expect(elements.contextMenu.dataset.labelSide).toBe('left');
    petLeft = 10;
    window.dispatchEvent(new Event('resize'));
    expect(elements.contextMenu.dataset.labelSide).toBe('right');
    elements.chatAction.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement?.getAttribute('data-action')).toBe('open-story');
    elements.settingsAction.click();
    expect(labels()).toHaveLength(0);
    expect(document.querySelector('.pet-meeting-progress')).toBeNull();
    expect(elements.settingsAction.title).toBe('打开控制台');
    motion.finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(openSettingsWindow).toHaveBeenCalledOnce();
    surface.openContextMenuAt({ x: 210, y: 310 });
    motion.finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(labels()).toHaveLength(0);
    expect(firstMeeting.onMenuOpening).toHaveBeenCalledOnce();
    expect(firstMeeting.onMenuFailed).not.toHaveBeenCalled();
    surface.closeContextMenu({ immediate: true });
  });

  it('retries failed native menu placement without completing or exposing premature actions', async () => {
    const elements = createElements();
    const firstMeeting = createMeetingControls();
    const openChatWindow = vi.fn();
    const idle = resolvePetLayoutContract(1, false);
    let layout = idle;
    let workAreaAvailable = false;
    const surface = createPetControlSurface({
      ...elements, configuredPetScale: 1, ...createPreferencesServiceStub(), firstMeeting, openChatWindow,
      windowController: { ...createWindowControllerSpy(),
        getWindowOuterPosition: async () => ({
          x: 560 - layout.subjectFrameOffset.x, y: 190 - layout.subjectFrameOffset.y,
        }), getScaleFactor: async () => 1,
        getWorkAreaAt: async () => workAreaAvailable
          ? { position: { x: 0, y: 0 }, size: { width: 1600, height: 1000 } } : null,
      },
      syncWindowLayout({ layoutContract = idle }) {
        layout = layoutContract;
        vi.stubGlobal('innerWidth', layoutContract.windowSize.width);
        vi.stubGlobal('innerHeight', layoutContract.windowSize.height);
      },
      applyPetScale() {}, dispatchRuntimeCommand() {},
    });
    surface.attach();
    surface.setFirstMeetingMode('menu');
    surface.openContextMenuAt({ x: 200, y: 200 });
    elements.chatAction.click();
    expect(openChatWindow).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(32);
    expect(firstMeeting.onMenuReady).not.toHaveBeenCalled();
    expect(firstMeeting.onMenuFailed).toHaveBeenCalledOnce();
    expect(elements.contextMenu.hidden).toBe(true);
    workAreaAvailable = true;
    surface.openContextMenuAt({ x: 200, y: 200 });
    expect(firstMeeting.onMenuOpening).toHaveBeenCalledTimes(2);
    expect(firstMeeting.onMenuReady).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(32);
    expect(elements.contextMenu.style.visibility).toBe('');
    expect(firstMeeting.onMenuReady).toHaveBeenCalledOnce();
    surface.closeContextMenu({ immediate: true });
    await vi.advanceTimersByTimeAsync(32);
  });

  it('keeps the invitation on its expanded side and invalidates a pending keyboard click on takeover', async () => {
    const elements = createElements();
    const firstMeeting = createMeetingControls();
    const openQuickInputWindow = vi.fn();
    const idle = resolvePetLayoutContract(1, false);
    const reply = fitPetOverlayInWindow({ x: 380, y: 90 }, { width: 210, height: 70 }, idle, 1).layout;
    let layout = idle;
    let host!: ReplyBubbleLayoutHost;
    const surface = createPetControlSurface({
      ...elements, configuredPetScale: 1, ...createPreferencesServiceStub(), firstMeeting, openQuickInputWindow,
      configureReplyBubbleLayout(value) { host = value; },
      windowController: { ...createWindowControllerSpy(),
        getWindowOuterPosition: async () => ({ x: 350, y: 50 }), getScaleFactor: async () => 1,
        getWorkAreaAt: async () => ({ position: { x: 0, y: 0 }, size: { width: 1600, height: 900 } }),
      },
      syncWindowLayout({ layoutContract = idle }) {
        layout = layoutContract;
        vi.stubGlobal('innerWidth', layout.windowSize.width);
        vi.stubGlobal('innerHeight', layout.windowSize.height);
      },
      applyPetScale() {}, dispatchRuntimeCommand() {},
    });
    surface.attach();
    await host.applyLayout(reply);
    surface.setFirstMeetingMode('keyboard');
    surface.sampleHoverQuickActions({ x: 200, y: 200, insidePet: true, eligible: true });
    await vi.advanceTimersByTimeAsync(420);
    expect(elements.hoverActions.hidden).toBe(false);
    expect(layout.safeInsets.left).toBeGreaterThan(idle.safeInsets.left);
    expect(layout.safeInsets.right).toBe(reply.safeInsets.right);
    expect(await host.applyLayout(reply)).toEqual(layout);
    elements.quickInputAction.click();
    surface.setFirstMeetingMode('off');
    await vi.advanceTimersByTimeAsync(32);
    expect(firstMeeting.openQuickInput).not.toHaveBeenCalled();
    expect(openQuickInputWindow).not.toHaveBeenCalled();
    expect(layout).toEqual(reply);
    await host.applyLayout();
  });

  it('shows two discoverable actions after 400 ms and opens quick input once', () => {
    const elements = createElements();
    const openQuickInputWindow = vi.fn();
    const surface = createPetControlSurface({
      ...elements, configuredPetScale: 1, ...createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(), applyPetScale() {}, openQuickInputWindow,
      dispatchRuntimeCommand() {},
    });
    surface.attach();

    surface.sampleHoverQuickActions({ x: 200, y: 200, insidePet: true, eligible: true });
    vi.advanceTimersByTime(399);
    expect(elements.hoverActions.hidden).toBe(true);
    vi.advanceTimersByTime(1);

    expect(elements.hoverActions.hidden).toBe(false);
    expect(elements.hoverActions.getAttribute('aria-hidden')).toBeNull();
    expect(elements.quickInputAction.getAttribute('aria-label')).toBe('快捷输入');
    expect(elements.chatAction.getAttribute('aria-label')).toBe('打开聊天');
    expect(elements.chatAction.parentElement).toBe(elements.hoverActions);

    elements.quickInputAction.click();
    elements.quickInputAction.click();
    expect(openQuickInputWindow).toHaveBeenCalledOnce();
    expect(elements.hoverActions.hidden).toBe(true);
    expect(elements.chatAction.parentElement).toBe(elements.contextMenu.querySelector('.pet-context-menu__group'));
  });

  it('holds focused actions, closes on Escape, and rearms after a right-click only once the pointer leaves', () => {
    const elements = createElements();
    const openChatWindow = vi.fn();
    const surface = createPetControlSurface({
      ...elements, configuredPetScale: 1, ...createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(), applyPetScale() {}, openChatWindow,
      dispatchRuntimeCommand() {},
    });
    surface.attach();
    surface.sampleHoverQuickActions({ x: 200, y: 200, insidePet: true, eligible: true });
    vi.advanceTimersByTime(400);

    elements.chatAction.focus();
    surface.sampleHoverQuickActions({ x: 800, y: 600, insidePet: false, eligible: true });
    vi.advanceTimersByTime(1_000);
    expect(elements.hoverActions.hidden).toBe(false);
    elements.chatAction.click();
    expect(openChatWindow).toHaveBeenCalledOnce();
    expect(elements.hoverActions.hidden).toBe(true);

    surface.sampleHoverQuickActions({ x: -1, y: -1, insidePet: false, eligible: true });
    surface.sampleHoverQuickActions({ x: 200, y: 200, insidePet: true, eligible: true });
    vi.advanceTimersByTime(400);
    elements.quickInputAction.focus();
    elements.quickInputAction.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(elements.hoverActions.hidden).toBe(true);

    surface.sampleHoverQuickActions({ x: -1, y: -1, insidePet: false, eligible: true });
    surface.sampleHoverQuickActions({ x: 200, y: 200, insidePet: true, eligible: true });
    vi.advanceTimersByTime(400);
    expect(elements.hoverActions.hidden).toBe(false);
  });

  it('hands the shared chat button to the full menu and rearms only after pointer exit', () => {
    const elements = createElements();
    const surface = createPetControlSurface({
      ...elements, configuredPetScale: 1, ...createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(), applyPetScale() {}, dispatchRuntimeCommand() {},
    });
    surface.attach();
    surface.sampleHoverQuickActions({ x: 200, y: 200, insidePet: true, eligible: true });
    vi.advanceTimersByTime(400);
    expect(elements.hoverActions.hidden).toBe(false);

    surface.openContextMenuAt({ x: 300, y: 220 });
    expect(elements.hoverActions.hidden).toBe(true);
    expect(elements.chatAction.parentElement).toBe(elements.contextMenu.querySelector('.pet-context-menu__group'));
    surface.closeContextMenu({ immediate: true });
    expect(surface.canShowHoverQuickActions()).toBe(true);
    surface.sampleHoverQuickActions({ x: 200, y: 200, insidePet: true, eligible: true });
    vi.advanceTimersByTime(500);
    expect(elements.hoverActions.hidden).toBe(true);
    surface.sampleHoverQuickActions({ x: -1, y: -1, insidePet: false, eligible: true });
    surface.sampleHoverQuickActions({ x: 200, y: 200, insidePet: true, eligible: true });
    vi.advanceTimersByTime(400);
    expect(elements.hoverActions.hidden).toBe(false);
  });

  it('expands and restores a native small window around the pet without writing a saved position', async () => {
    const elements = createElements();
    const layouts: Array<{ layoutMode?: string; layoutContract?: { subjectFrameCenter: { x: number; y: number } } }> = [];
    const outerPosition = { x: 400, y: 240 };
    const baseLayout = resolvePetLayoutContract(1, false, 'idle');
    const windowController = {
      ...createWindowControllerSpy(),
      async getWindowOuterPosition() { return outerPosition; },
      async getScaleFactor() { return 1; },
      async getWorkAreaAt() {
        return { position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 } };
      },
    };
    const syncWindowLayout = vi.fn(async (layout: {
      layoutMode?: string;
      layoutContract?: { windowSize: { width: number; height: number }; subjectFrameCenter: { x: number; y: number } };
    }) => {
      layouts.push(layout);
      if (layout.layoutContract) {
        vi.stubGlobal('innerWidth', layout.layoutContract.windowSize.width);
        vi.stubGlobal('innerHeight', layout.layoutContract.windowSize.height);
      } else if (layout.layoutMode === 'idle') {
        vi.stubGlobal('innerWidth', baseLayout.windowSize.width);
        vi.stubGlobal('innerHeight', baseLayout.windowSize.height);
      }
    });
    const surface = createPetControlSurface({
      ...elements, configuredPetScale: 1, ...createPreferencesServiceStub(),
      windowController, applyPetScale() {}, syncWindowLayout, dispatchRuntimeCommand() {},
    });
    surface.attach();
    layouts.length = 0;
    surface.sampleHoverQuickActions({ x: 200, y: 200, insidePet: true, eligible: true });
    await vi.advanceTimersByTimeAsync(400);
    await vi.advanceTimersByTimeAsync(0);
    await Promise.resolve();

    expect(elements.hoverActions.hidden).toBe(false);
    expect(layouts.some(({ layoutMode, layoutContract }) =>
      layoutMode === 'interactive-overlay' && layoutContract !== undefined)).toBe(true);
    expect(outerPosition).toEqual({ x: 400, y: 240 });

    surface.cancelHoverQuickActions();
    await vi.advanceTimersByTimeAsync(0);
    await Promise.resolve();
    expect(elements.hoverActions.hidden).toBe(true);
    expect(layouts[layouts.length - 1]?.layoutMode).toBe('idle');
    expect(layouts[layouts.length - 1]?.layoutContract).toBeUndefined();
    expect(outerPosition).toEqual({ x: 400, y: 240 });
  });

  it('opens stories independently without hiding the pet or changing work mode', async () => {
    const elements = createElements();
    const windowController = createWindowControllerSpy();
    const openStoryWindow = vi.fn();
    const dispatchRuntimeCommand = vi.fn();
    const controlSurface = createPetControlSurface({
      ...elements, configuredPetScale: 1, ...createPreferencesServiceStub(),
      windowController, applyPetScale() {}, openStoryWindow, dispatchRuntimeCommand,
    });
    controlSurface.attach();
    controlSurface.openContextMenuAt({ x: 160, y: 200 });
    elements.contextMenu.querySelector<HTMLButtonElement>('[data-action="open-story"]')!.click();
    await Promise.resolve();
    expect(openStoryWindow).toHaveBeenCalledOnce();
    expect(windowController.hideWindowCalls).toBe(0);
    expect(windowController.closeWindowCalls).toBe(0);
  });

  it('opens the menu, enters resize mode, and saves the new scale', async () => {
    const elements = createElements();
    const windowController = createWindowControllerSpy();
    const runtimeCommands: PetRuntimeCommand[] = [];

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: MIN_PET_SCALE,
      maxPetScale: 1.5,
      ...createPreferencesServiceStub(),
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

  it('opens on the first action, supports arrow navigation, and restores focus on Escape', () => {
    const elements = createElements();
    const controlSurface = createPetControlSurface({
      ...elements, configuredPetScale: 1, ...createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(), applyPetScale() {}, dispatchRuntimeCommand() {},
    });
    controlSurface.attach();
    elements.card.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, clientX: 160, clientY: 200,
    }));

    const actions = Array.from(elements.contextMenu.querySelectorAll<HTMLButtonElement>('button[data-action]'));
    expect(document.activeElement).toBe(actions[0]);
    actions[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(actions[1]);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

    expect(elements.contextMenu.hidden).toBe(true);
    expect(document.activeElement).toBe(elements.card);
  });

  it('accepts one action per menu opening and exposes its activated state', () => {
    const elements = createElements();
    const windowController = createWindowControllerSpy();
    const controlSurface = createPetControlSurface({
      ...elements, configuredPetScale: 1, ...createPreferencesServiceStub(),
      windowController, applyPetScale() {}, dispatchRuntimeCommand() {},
    });
    controlSurface.attach();
    elements.card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    elements.closeWindowAction.click();
    elements.closeWindowAction.click();
    elements.hidePetAction.click();

    expect(elements.closeWindowAction.dataset.activated).toBe('true');
    expect(windowController.closeWindowCalls).toBe(1);
    expect(windowController.hideWindowCalls).toBe(0);
    expect(elements.contextMenu.hidden).toBe(true);
  });

  it('releases hits and focus at the start of the fold and lets a new opening supersede it', async () => {
    const elements = createElements();
    const menu = elements.contextMenu;
    menu.dataset.petOverlayHit = 'controls';
    const motion = mockMenuMotion(menu);
    const hitTest = createInteractiveOverlayHitTest(() => [menu]);
    const point = { x: 20, y: 20 };
    elements.chatAction.getBoundingClientRect = () => new DOMRect(0, 0, 40, 40);
    const commands = vi.fn();
    const surface = createPetControlSurface({
      ...elements, configuredPetScale: 1, ...createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(), applyPetScale() {}, dispatchRuntimeCommand: commands,
    });
    surface.attach();
    surface.openContextMenuAt(point);
    expect(hitTest(point)).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(surface.isContextMenuOpen()).toBe(false);
    expect(menu.hidden).toBe(false);
    expect(menu.inert).toBe(true);
    expect(hitTest(point)).toBe(false);
    expect(document.activeElement).toBe(elements.card);

    surface.openContextMenuAt(point);
    motion.finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(menu.hidden).toBe(false);
    expect(menu.inert).toBe(false);
    expect(hitTest(point)).toBe(true);
    expect(document.activeElement).toBe(elements.chatAction);
    expect(commands).not.toHaveBeenCalledWith({ type: 'refresh-rest-cycle' });

    elements.resizeAction.click();
    expect(elements.resizeOverlay.hidden).toBe(true);
    motion.finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(menu.hidden).toBe(true);
    expect(elements.resizeOverlay.hidden).toBe(false);
  });

  it('keeps the menu open during keyboard navigation until the pointer moves again', async () => {
    const elements = createElements();
    const controlSurface = createPetControlSurface({
      ...elements, configuredPetScale: 1, ...createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(), applyPetScale() {}, dispatchRuntimeCommand() {},
    });
    controlSurface.attach();
    controlSurface.openContextMenuAt({ x: 160, y: 200 });
    controlSurface.syncPointerProtection({ x: 900, y: 700, cursorInsidePet: false });

    elements.closeWindowAction.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'ArrowLeft', bubbles: true, cancelable: true,
    }));
    await vi.advanceTimersByTimeAsync(2000);
    expect(elements.contextMenu.hidden).toBe(false);

    controlSurface.syncPointerProtection({ x: 910, y: 700, cursorInsidePet: false });
    await vi.advanceTimersByTimeAsync(2000);
    expect(elements.contextMenu.hidden).toBe(true);
  });

  it('opens the context menu programmatically and reports visibility changes', () => {
    const elements = createElements();
    const windowController = createWindowControllerSpy();
    const runtimeCommands: PetRuntimeCommand[] = [];
    const visibility: boolean[] = [];
    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      ...createPreferencesServiceStub(),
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

  it('places browser fallback controls around the pet instead of the click point', () => {
    const elements = createElements();
    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      ...createPreferencesServiceStub(),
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

    expect(elements.contextMenu.style.left).not.toBe('80px');
    expect(elements.contextMenu.style.top).not.toBe('120px');
    expect(elements.contextMenu.style.width).not.toBe('');
    expect(elements.contextMenu.style.height).not.toBe('');
    expect(Array.from(elements.contextMenu.querySelectorAll<HTMLElement>('button[data-action]'))
      .every((button) => button.style.left !== '' && button.style.top !== '')).toBe(true);
  });

  it.each([
    [1100, 760, 1],
    [820, 620, 1],
    [560, 420, (420 - 72) / 440],
  ])('fits browser fallback pet within %sx%s without changing the saved scale', (width, height, expectedScale) => {
    vi.stubGlobal('innerWidth', width);
    vi.stubGlobal('innerHeight', height);
    const elements = createElements();
    const { preferencesService, preferencesOperations } = createPreferencesServiceStub();
    const appliedScales: number[] = [];

    createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      preferencesService,
      preferencesOperations,
      windowController: createWindowControllerSpy(),
      applyPetScale(scale) { appliedScales.push(scale); },
      dispatchRuntimeCommand() {},
    });

    expect(appliedScales[0]).toBeCloseTo(expectedScale, 4);
    expect(preferencesService.getSnapshot()?.petScale).toBe(1);
  });

  it('keeps the browser fallback scale stable while the menu is open', () => {
    vi.stubGlobal('innerWidth', 560);
    vi.stubGlobal('innerHeight', 420);
    const elements = createElements();
    const stage = elements.card.closest<HTMLElement>('.pet-stage')!;
    const surface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      ...createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(),
      applyPetScale(scale, options) { applyPetScaleStyle({ root: elements.root, stage, scale, ...options }); },
      dispatchRuntimeCommand() {},
    });
    surface.attach();

    const frame = () => ['--pet-subject-frame-height', '--pet-safe-inset'].map(key =>
      parseFloat(stage.style.getPropertyValue(key)));
    const idle = frame();
    expect(idle[0] + 2 * idle[1]).toBeLessThanOrEqual(window.innerHeight);
    surface.openContextMenuAt({ x: 160, y: 200 });
    expect(frame()).toEqual(idle);
    surface.closeContextMenu();
    expect(frame()).toEqual(idle);
  });

  it('repositions browser fallback controls when the viewport moves the pet without changing scale', () => {
    vi.stubGlobal('innerWidth', 820);
    vi.stubGlobal('innerHeight', 620);
    const elements = createElements();
    let cardLeft = 250;
    elements.card.getBoundingClientRect = () => ({
      x: cardLeft, y: 90, left: cardLeft, top: 90, right: cardLeft + 320, bottom: 530,
      width: 320, height: 440, toJSON: () => ({}),
    } as DOMRect);
    const controlSurface = createPetControlSurface({
      ...elements, configuredPetScale: 1, ...createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(), applyPetScale() {}, dispatchRuntimeCommand() {},
    });
    controlSurface.attach();
    controlSurface.openContextMenuAt({ x: 160, y: 200 });
    const previousLeft = Number.parseFloat(elements.contextMenu.style.left);

    cardLeft = 290;
    vi.stubGlobal('innerWidth', 900);
    window.dispatchEvent(new Event('resize'));

    expect(Number.parseFloat(elements.contextMenu.style.left)).toBe(previousLeft + 40);
  });

  it('moves controls clear of a wider menu pose without restarting it or losing focus', async () => {
    const elements = createElements();
    const motion = mockMenuMotion(elements.contextMenu);
    const stage = elements.card.closest<HTMLElement>('.pet-stage')!;
    const idle = resolvePetLayoutContract(1, false);
    let layout = idle;
    const origin = { x: 500, y: 100 };
    const commands: PetRuntimeCommand[] = [];
    const setBounds = (left: number, right: number) => {
      stage.style.cssText = `--pet-visual-left-px:${left}px; --pet-visual-top-px:40px; --pet-visual-right-px:${right}px; --pet-visual-bottom-px:440px;`;
    };
    setBounds(80, 240);
    elements.card.getBoundingClientRect = () => {
      const { x, y } = layout.subjectFrameOffset;
      return new DOMRect(x, y, 320, 440);
    };
    const buttons = Array.from(elements.contextMenu.querySelectorAll<HTMLButtonElement>('button[data-action]'));
    for (const button of buttons) {
      button.getBoundingClientRect = () => new DOMRect(
        parseFloat(elements.contextMenu.style.left) + parseFloat(button.style.left),
        parseFloat(elements.contextMenu.style.top) + parseFloat(button.style.top), 40, 40,
      );
    }
    const surface = createPetControlSurface({
      ...elements, configuredPetScale: 1, ...createPreferencesServiceStub(),
      windowController: {
        ...createWindowControllerSpy(),
        getWindowOuterPosition: async () => ({ ...origin }),
        getScaleFactor: async () => 1,
        getWorkAreaAt: async () => ({ position: { x: 0, y: 0 }, size: { width: 1600, height: 900 } }),
      },
      applyPetScale() {},
      syncWindowLayout({ layoutContract }) {
        const next = layoutContract ?? idle;
        origin.x += layout.subjectFrameOffset.x - next.subjectFrameOffset.x;
        origin.y += layout.subjectFrameOffset.y - next.subjectFrameOffset.y;
        layout = next;
        vi.stubGlobal('innerWidth', layout.windowSize.width);
        vi.stubGlobal('innerHeight', layout.windowSize.height);
      },
      dispatchRuntimeCommand(command) { commands.push(command); },
    });
    surface.attach();
    surface.openContextMenuAt({ x: 196, y: 256 });
    expect(motion.animate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(32);
    expect(elements.contextMenu.style.visibility).toBe('');
    buttons[1].focus();
    const frameX = origin.x + elements.card.getBoundingClientRect().left;
    expect(origin.x + buttons[0].getBoundingClientRect().right).toBeGreaterThan(frameX);
    setBounds(0, 320);
    await vi.advanceTimersByTimeAsync(64);
    expect(origin.x + elements.card.getBoundingClientRect().left).toBe(frameX);
    expect(origin.x + buttons[0].getBoundingClientRect().right).toBeLessThan(frameX);
    expect(origin.x + buttons[buttons.length - 1].getBoundingClientRect().left).toBeGreaterThan(frameX + 320);
    expect(commands.filter(command => command.type === 'open-context-menu-pose')).toHaveLength(1);
    expect(document.activeElement).toBe(buttons[1]);
    expect(elements.contextMenu.hidden).toBe(false);
    expect(motion.animate).toHaveBeenCalledTimes(buttons.length);
    surface.closeContextMenu();
    expect(surface.hasActivePointerGesture()).toBe(false);
    expect(surface.isContextMenuLayoutActive()).toBe(true);
    expect(elements.contextMenu.hidden).toBe(false);
    motion.finish();
    await vi.advanceTimersByTimeAsync(32);
    expect(elements.contextMenu.hidden).toBe(true);
    expect(origin).toEqual({ x: 500, y: 100 });
  });

  it.each([1, 2])('restores the native menu frame before resuming free activity at DPR %s', async (dpr) => {
    const elements = createElements();
    const initial = resolvePetLayoutContract(1, false, 'idle');
    const origin = { x: -1800 * dpr, y: 80 * dpr };
    const savedOrigin = { ...origin };
    let physicalSize = initial.windowSize;
    let lastFrameAnchor: { current: { x: number; y: number }; next?: { x: number; y: number } } | undefined;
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
        lastFrameAnchor = anchor;
        origin.x += (anchor.current.x - anchor.next!.x) * dpr;
        origin.y += (anchor.current.y - anchor.next!.y) * dpr;
        physicalSize = size;
        setViewport(size.width, size.height);
      },
    } satisfies Partial<PetWindowController>;
    const layoutSync = createPetWindowLayoutSyncController({ windowController: controller as unknown as PetWindowController, suppressInitialWindowReveal: true });
    const commands: PetRuntimeCommand[] = [];
    const restRefreshGestures: boolean[] = [];
    const openSettingsWindow = vi.fn();
    const applyScale = (scale: number, options = {}) => applyPetScaleStyle({ root: document.body, stage: elements.card.parentElement!, scale, ...options });
    const surface = createPetControlSurface({ ...elements, configuredPetScale: 1,
      ...createPreferencesServiceStub(), windowController: controller,
      applyPetScale: applyScale, syncWindowLayout: layoutSync.syncWindowLayout,
      openSettingsWindow,
      dispatchRuntimeCommand(command) {
        commands.push(command);
        if (command.type === 'refresh-rest-cycle') {
          restRefreshGestures.push(surface.hasActivePointerGesture());
        }
      },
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
    expect(physicalSize.width > initial.windowSize.width || physicalSize.height > initial.windowSize.height).toBe(true);
    const menuScreenX = origin.x + Number.parseFloat(elements.contextMenu.style.left) * dpr;
    const menuScreenY = origin.y + Number.parseFloat(elements.contextMenu.style.top) * dpr;
    expect(menuScreenX).toBe(savedOrigin.x + (initial.subjectFrameOffset.x - 56) * dpr);
    expect(menuScreenY).toBe(savedOrigin.y + (initial.subjectFrameCenter.y - 70) * dpr);
    expect(origin.x + lastFrameAnchor!.next!.x * dpr).toBe(savedOrigin.x + lastFrameAnchor!.current.x * dpr);
    expect(origin.y + lastFrameAnchor!.next!.y * dpr).toBe(savedOrigin.y + lastFrameAnchor!.current.y * dpr);
    expect(controller.getWorkAreaAt).toHaveBeenCalledWith({ x: savedOrigin.x + 220 * dpr, y: savedOrigin.y + 470 * dpr });
    gate = true;
    const openingFrame = finishFrame;
    elements.settingsAction.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(finishFrame).not.toBe(openingFrame);
    expect(surface.hasActivePointerGesture()).toBe(true);
    expect(restRefreshGestures).toEqual([]);
    expect(openSettingsWindow).not.toHaveBeenCalled();
    gate = false;
    finishFrame!();
    await vi.advanceTimersByTimeAsync(32);
    expect(restRefreshGestures).toEqual([false]);
    expect(openSettingsWindow).toHaveBeenCalledOnce();
    expect(elements.contextMenu.hidden).toBe(true);
    expect(physicalSize).toEqual(initial.windowSize);
    expect(origin).toEqual(savedOrigin);
    expect(document.body.hasAttribute('data-pet-menu-layout')).toBe(false);
    // A close during the native write must restore after that write finishes.
    commands.length = 0;
    restRefreshGestures.length = 0;
    gate = true;
    surface.openContextMenuAt({ x: 220, y: 470 });
    await vi.advanceTimersByTimeAsync(0);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(restRefreshGestures).toEqual([]);
    gate = false;
    finishFrame!();
    await vi.advanceTimersByTimeAsync(32);
    expect(restRefreshGestures).toEqual([false]);
    expect(elements.contextMenu.hidden).toBe(true);
    expect(physicalSize).toEqual(initial.windowSize);
    expect(origin).toEqual(savedOrigin);
    expect(commands).not.toContainEqual({ type: 'open-context-menu-pose' });
  });

  it('uses the calibrated subject offset on the first bubble expansion and release', async () => {
    let calibration: { visibleWidth: number; visibleHeight: number } | undefined;
    const getVisualCalibration = () => calibration;
    const shift = vi.fn(async (size: { width: number; height: number }) => {
      vi.stubGlobal('innerWidth', size.width);
      vi.stubGlobal('innerHeight', size.height);
    });
    const controller = {
      ...createWindowControllerSpy(),
      getWindowOuterPosition: async () => ({ x: 0, y: 0 }),
      getScaleFactor: async () => 1,
      getWorkAreaAt: async () => null,
      syncWindowSizeKeepingPoint: shift,
      syncWindowSizeKeepingCenter: async () => {},
    };
    const sync = createPetWindowLayoutSyncController({
      windowController: controller as unknown as PetWindowController,
      getVisualCalibration, suppressInitialWindowReveal: true,
    });
    let host!: ReplyBubbleLayoutHost;
    createPetControlSurface({
      ...createElements(), configuredPetScale: 1, ...createPreferencesServiceStub(),
      windowController: controller, getVisualCalibration, syncWindowLayout: sync.syncWindowLayout,
      configureReplyBubbleLayout(value) { host = value; },
      applyPetScale() {}, dispatchRuntimeCommand() {},
    });
    await sync.waitForPendingLayout();
    calibration = { visibleWidth: 640, visibleHeight: 400 };
    const idle = resolvePetLayoutContract(1, false, 'idle', calibration);
    sync.setLastAppliedWindowLayout(idle.windowSize);
    expect(host.currentLayout()).toEqual(idle);
    const expanded = fitPetOverlayInWindow({ x: -120, y: 0 }, { width: 300, height: 200 }, idle, 1).layout;
    await host.applyLayout(expanded);
    expect(shift).toHaveBeenLastCalledWith(expanded.windowSize, {
      current: idle.subjectFrameOffset, next: expanded.subjectFrameOffset,
    });
    await host.applyLayout();
    expect(shift).toHaveBeenLastCalledWith(idle.windowSize, {
      current: expanded.subjectFrameOffset, next: idle.subjectFrameOffset,
    });
  });

  it('lets the menu take over an expanded reply and restores the idle subject before reopening the reply', async () => {
    const elements = createElements();
    const idle = resolvePetLayoutContract(1, false);
    const reply = fitPetOverlayInWindow({ x: -210, y: 60 }, { width: 250, height: 80 }, idle, 1).layout;
    const origin = { x: 450, y: 110 };
    let layout = idle;
    let replyHost!: ReplyBubbleLayoutHost;
    const surface = createPetControlSurface({
      ...elements, configuredPetScale: 1, ...createPreferencesServiceStub(),
      configureReplyBubbleLayout(host) { replyHost = host; },
      windowController: { ...createWindowControllerSpy(),
        getScaleFactor: async () => 1, getWindowOuterPosition: async () => origin,
        getWorkAreaAt: async () => ({ position: { x: 0, y: 0 }, size: { width: 1600, height: 1000 } }),
      },
      applyPetScale() {}, dispatchRuntimeCommand() {},
      syncWindowLayout(options) {
        const next = options.layoutContract ?? resolvePetLayoutContract(1, options.isEditing, options.layoutMode);
        origin.x += layout.subjectFrameOffset.x - next.subjectFrameOffset.x;
        origin.y += layout.subjectFrameOffset.y - next.subjectFrameOffset.y;
        layout = next;
        vi.stubGlobal('innerWidth', layout.windowSize.width);
        vi.stubGlobal('innerHeight', layout.windowSize.height);
      },
    });
    surface.attach();
    await replyHost.applyLayout(reply);
    expect(origin.x + layout.subjectFrameOffset.x).toBe(450 + idle.subjectFrameOffset.x);
    surface.openContextMenuAt({ x: 260, y: 280 });
    expect(replyHost.blocked()).toBe(true);
    await vi.advanceTimersByTimeAsync(32);
    expect(surface.hasReplyBubbleLayout?.()).toBe(false);
    expect(origin.x + layout.subjectFrameOffset.x).toBe(450 + idle.subjectFrameOffset.x);
    surface.closeContextMenu();
    await vi.advanceTimersByTimeAsync(32);
    expect(replyHost.blocked()).toBe(false);
    expect(layout).toEqual(idle);
    await replyHost.applyLayout(reply);
    await replyHost.applyLayout();
    expect(origin).toEqual({ x: 450, y: 110 });
    expect(layout).toEqual(idle);
  });

  it('cancels a pending menu open before it can resize or reveal a stale menu', async () => {
    vi.stubGlobal('innerWidth', 392);
    vi.stubGlobal('innerHeight', 512);
    const elements = createElements();
    let resolveWorkArea!: (area: { position: { x: number; y: number }; size: { width: number; height: number } }) => void;
    const syncWindowLayout = vi.fn(async (_options: { layoutContract?: unknown }) => {});
    const surface = createPetControlSurface({ ...elements, configuredPetScale: 1,
      ...createPreferencesServiceStub(),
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
      ...createPreferencesServiceStub(),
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
      ...createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(false),
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      syncWindowLayout,
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    controlSurface.openContextMenuAt({ x: 160, y: 200 });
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
      ...createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(false),
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    controlSurface.openContextMenuAt({ x: 160, y: 200 });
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
      ...createPreferencesServiceStub(),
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
    expect(runtimeCommands).toContainEqual({ type: 'refresh-rest-cycle' });
  });

  it('applies the current scale before revealing centered resize edit mode', () => {
    const elements = createElements();
    const overlayHiddenWhenScaleApplied: boolean[] = [];

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      ...createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(),
      applyPetScale(scale, options) {
        if (options?.resizeLayoutActive) overlayHiddenWhenScaleApplied.push(elements.resizeOverlay.hidden);
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    controlSurface.openContextMenuAt({ x: 160, y: 200 });
    elements.resizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(overlayHiddenWhenScaleApplied).toEqual([true]);
    expect(elements.resizeOverlay.hidden).toBe(false);
    expect(elements.resizeScaleLabel.hidden).toBe(false);
    expect(elements.saveResizeAction.hidden).toBe(false);
    expect(elements.cancelResizeAction.hidden).toBe(false);
    expect(elements.resizeHandles.every((handle) => handle.hidden)).toBe(false);
  });

  it('keeps the initial pet scale when the first preference snapshot is still the default scale', () => {
    const elements = createElements();
    const { preferencesService } = createPreferencesServiceStub();
    const subscribe = preferencesService.subscribe.bind(preferencesService);

    vi.spyOn(preferencesService, 'subscribe').mockImplementation((listener) => {
      const unsubscribe = subscribe(listener);
      listener(preferencesService.getSnapshot()!);
      return unsubscribe;
    });

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: MIN_PET_SCALE,
      maxPetScale: 1.5,
      preferencesService,
      preferencesOperations: createPreferencesServiceStub().preferencesOperations,
      windowController: createWindowControllerSpy(),
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    controlSurface.openContextMenuAt({ x: 160, y: 200 });
    elements.resizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(elements.resizeScaleLabel.textContent).toBe('50%');
    expect(Number(elements.root.style.getPropertyValue('--pet-scale'))).toBe(MIN_PET_SCALE);
  });

  it('accepts preference scale updates after the control surface is attached', async () => {
    const elements = createElements();
    const stub = createPreferencesServiceStub();
    const subscribe = stub.preferencesService.subscribe.bind(stub.preferencesService);

    vi.spyOn(stub.preferencesService, 'subscribe').mockImplementation((listener) => {
      const unsubscribe = subscribe(listener);
      listener(stub.preferencesService.getSnapshot()!);
      return unsubscribe;
    });

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: MIN_PET_SCALE,
      maxPetScale: 1.5,
      ...stub,
      windowController: createWindowControllerSpy(),
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    await stub.preferencesOperations.setConfiguredPetScale(1);
    controlSurface.openContextMenuAt({ x: 160, y: 200 });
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
      ...createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(),
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      syncWindowLayout,
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    controlSurface.openContextMenuAt({ x: 160, y: 200 });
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
      ...createPreferencesServiceStub(),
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
    controlSurface.openContextMenuAt({ x: 160, y: 200 });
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
      ...createPreferencesServiceStub(),
      windowController: createWindowControllerSpy(),
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    controlSurface.openContextMenuAt({ x: 160, y: 200 });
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
      ...createPreferencesServiceStub(),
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

  it('ends native dragging when WebView2 resumes with no primary button and no mouseup', () => {
    const elements = createElements();
    const windowController = createWindowControllerSpy();
    const commands: PetRuntimeCommand[] = [];
    const surface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      ...createPreferencesServiceStub(),
      windowController,
      applyPetScale() {},
      dispatchRuntimeCommand(command) { commands.push(command); },
    });
    surface.attach();

    elements.card.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, buttons: 1 }));
    window.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: 24 }));
    window.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: 30 }));
    expect(windowController.startDraggingCalls).toBe(1);
    expect(surface.hasActivePointerGesture()).toBe(true);
    expect(commands).toContainEqual({ type: 'interrupt-rest-cycle' });
    expect(commands).not.toContainEqual({ type: 'refresh-rest-cycle' });

    window.dispatchEvent(new MouseEvent('mousemove', { buttons: 0, clientX: 30 }));
    expect(surface.hasActivePointerGesture()).toBe(false);
    expect(surface.consumeSuppressedClick()).toBe(false);
    window.dispatchEvent(new MouseEvent('mouseup'));
    expect(commands.filter(command => command.type === 'refresh-rest-cycle')).toHaveLength(1);
  });

  it('rebases an overlay drag after the work-area frame changes', () => {
    const previousMode = window.__zpetPetWindowMode;
    window.__zpetPetWindowMode = 'single-display-overlay';
    const elements = createElements();
    const windowController = createWindowControllerSpy();
    let anchor = { x: 50, y: 60 };
    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      ...createPreferencesServiceStub(),
      windowController,
      applyPetScale() {},
      overlayPetPosition: {
        getAnchor: () => ({ ...anchor }),
        setAnchor(nextAnchor) { anchor = { ...nextAnchor }; },
        saveAnchor() {},
      },
      dispatchRuntimeCommand() {},
    });

    try {
      controlSurface.attach();
      elements.card.dispatchEvent(new MouseEvent('mousedown', {
        bubbles: true,
        button: 0,
        clientX: 60,
        clientY: 70,
      }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 75, clientY: 85 }));
      expect(anchor).toEqual({ x: 65, y: 75 });

      expect(controlSurface.rebaseOverlayDrag({ x: 110, y: 210 })).toBe(true);
      expect(anchor).toEqual({ x: 100, y: 200 });
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 112, clientY: 212 }));
      expect(anchor).toEqual({ x: 100, y: 200 });
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 125, clientY: 225 }));
      expect(anchor).toEqual({ x: 115, y: 215 });
    } finally {
      if (previousMode === undefined) delete window.__zpetPetWindowMode;
      else window.__zpetPetWindowMode = previousMode;
    }
  });

  it('limits drag arming to the nested pet card instead of centered whitespace on a broader subject frame', () => {
    const elements = createElements();
    const windowController = createWindowControllerSpy();

    const controlSurface = createPetControlSurface({
      ...elements,
      card: elements.subjectFrame,
      configuredPetScale: 1,
      ...createPreferencesServiceStub(),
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
      ...createPreferencesServiceStub(),
      windowController,
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    controlSurface.openContextMenuAt({ x: 160, y: 200 });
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
      ...createPreferencesServiceStub(),
      windowController,
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    controlSurface.openContextMenuAt({ x: 160, y: 200 });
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
      ...createPreferencesServiceStub(),
      windowController,
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    controlSurface.openContextMenuAt({ x: 160, y: 200 });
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
      ...createPreferencesServiceStub(),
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
    controlSurface.openContextMenuAt({ x: 160, y: 200 });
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
      configuredPetScale: 1,
      ...createPreferencesServiceStub(),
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

  it('opens the chat window from the context menu and closes the menu first', () => {
    const elements = createElements();
    const openChatWindow = vi.fn();

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      ...createPreferencesServiceStub(),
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

  it('keeps the context menu inset from viewport edges so its shadow is not clipped', () => {
    const elements = createElements();

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      ...createPreferencesServiceStub(),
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
      ...createPreferencesServiceStub(),
      windowController,
      applyPetScale() {},
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    controlSurface.openContextMenuAt({ x: 160, y: 200 });
    elements.closeWindowAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(windowController.closeWindowCalls).toBe(1);
  });

  it('hides the pet window from the custom menu action', () => {
    const elements = createElements();
    const windowController = createWindowControllerSpy();

    const controlSurface = createPetControlSurface({
      ...elements,
      configuredPetScale: 1,
      ...createPreferencesServiceStub(),
      windowController,
      applyPetScale() {},
      openSettingsWindow() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();
    controlSurface.openContextMenuAt({ x: 160, y: 200 });
    elements.hidePetAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(windowController.hideWindowCalls).toBe(1);
    expect(windowController.closeWindowCalls).toBe(0);
  });
});
