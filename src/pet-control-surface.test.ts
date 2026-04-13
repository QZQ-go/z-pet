// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPetControlSurface } from './pet-control-surface';
import type { PetRuntimeCommand } from './pet-runtime-contract';
import type { PetWindowController } from './pet-window';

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

function createWindowControllerSpy(): Pick<PetWindowController, 'focusWindow' | 'startDragging' | 'closeWindow' | 'getCursorPosition' | 'getWindowOuterPosition' | 'getScaleFactor'> & {
  focusWindowCalls: number;
  startDraggingCalls: number;
  closeWindowCalls: number;
  cursorPosition: { x: number; y: number } | null;
  windowOuterPosition: { x: number; y: number } | null;
  scaleFactor: number;
} {
  return {
    focusWindowCalls: 0,
    startDraggingCalls: 0,
    closeWindowCalls: 0,
    cursorPosition: null,
    windowOuterPosition: { x: 0, y: 0 },
    scaleFactor: 1,
    async focusWindow(): Promise<void> {
      this.focusWindowCalls += 1;
    },
    async startDragging(): Promise<void> {
      this.startDraggingCalls += 1;
    },
    async closeWindow(): Promise<void> {
      this.closeWindowCalls += 1;
    },
    async getCursorPosition(): Promise<{ x: number; y: number } | null> {
      return this.cursorPosition;
    },
    async getWindowOuterPosition(): Promise<{ x: number; y: number } | null> {
      return this.windowOuterPosition;
    },
    async getScaleFactor(): Promise<number> {
      return this.scaleFactor;
    },
  };
}

function createElements() {
  document.body.innerHTML = `
    <div class="pet-shell">
      <div class="pet-context-menu" hidden>
        <button type="button" data-action="resize">调整大小</button>
        <button type="button" data-action="close-window">关闭桌宠</button>
      </div>
      <div class="pet-stage" style="--pet-scale: 1">
        <button class="pet-card" type="button"></button>
        <div class="pet-resize-overlay" hidden>
          <button type="button" data-action="save-resize" hidden>保存</button>
          <button type="button" data-action="cancel-resize" hidden>取消</button>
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

  const stage = document.body.querySelector<HTMLElement>('.pet-stage');
  const card = document.body.querySelector<HTMLElement>('.pet-card');
  const contextMenu = document.body.querySelector<HTMLElement>('.pet-context-menu');
  const resizeAction = document.body.querySelector<HTMLElement>('[data-action="resize"]');
  const closeWindowAction = document.body.querySelector<HTMLElement>('[data-action="close-window"]');
  const resizeOverlay = document.body.querySelector<HTMLElement>('.pet-resize-overlay');
  const saveResizeAction = document.body.querySelector<HTMLElement>('[data-action="save-resize"]');
  const cancelResizeAction = document.body.querySelector<HTMLElement>('[data-action="cancel-resize"]');
  const resizeHandles = Array.from(document.body.querySelectorAll<HTMLElement>('.pet-resize-handle'));

  if (!stage || !card || !contextMenu || !resizeAction || !closeWindowAction || !resizeOverlay || !saveResizeAction || !cancelResizeAction || resizeHandles.length !== 4) {
    throw new Error('Failed to create test elements');
  }

  return {
    root,
    stage,
    card,
    contextMenu,
    resizeAction,
    closeWindowAction,
    resizeOverlay,
    saveResizeAction,
    cancelResizeAction,
    resizeHandles,
  };
}

function getResizeHandle(elements: ReturnType<typeof createElements>, corner: string = 'bottom-right'): HTMLElement {
  const resizeHandle = elements.resizeHandles.find((handle) => handle.dataset.resizeCorner === corner);

  if (!resizeHandle) {
    throw new Error(`Expected ${corner} handle`);
  }

  return resizeHandle;
}

function setWindowScreenPosition(position: { x: number; y: number }): void {
  Object.defineProperty(window, 'screenX', {
    configurable: true,
    value: position.x,
  });
  Object.defineProperty(window, 'screenY', {
    configurable: true,
    value: position.y,
  });
}

describe('pet-control-surface', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setWindowScreenPosition({ x: 0, y: 0 });
  });

  it('opens the menu, enters resize mode, and saves the new scale', () => {
    const elements = createElements();
    const windowController = createWindowControllerSpy();
    const runtimeCommands: PetRuntimeCommand[] = [];

    const controlSurface = createPetControlSurface({
      ...elements,
      initialPetScale: 1,
      preferencesStorage: createStorageStub(),
      windowController,
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
        elements.stage.style.setProperty('--pet-scale', String(scale));
      },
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

    const resizeHandle = getResizeHandle(elements);
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 160, clientY: 160 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 160, clientY: 160 }));
    elements.saveResizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(windowController.focusWindowCalls).toBe(1);
    expect(elements.contextMenu.hidden).toBe(true);
    expect(elements.resizeOverlay.hidden).toBe(true);
    expect(Number(elements.root.style.getPropertyValue('--pet-scale'))).toBeGreaterThan(1);
    expect(runtimeCommands).toContainEqual({ type: 'set-interactive', interactive: true });
    expect(runtimeCommands).toContainEqual({ type: 'refresh-interactivity' });
    expect(runtimeCommands).toContainEqual({ type: 'interrupt-rest-cycle' });
    expect(runtimeCommands).toContainEqual({ type: 'refresh-rest-cycle' });
  });

  it('suppresses the next card click after drag threshold triggers window dragging', () => {
    const elements = createElements();
    const windowController = createWindowControllerSpy();

    const controlSurface = createPetControlSurface({
      ...elements,
      initialPetScale: 1,
      preferencesStorage: createStorageStub(),
      windowController,
      applyPetScale() {},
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

  it('cancels resize edits and restores the saved scale', () => {
    const elements = createElements();

    const controlSurface = createPetControlSurface({
      ...elements,
      initialPetScale: 1,
      preferencesStorage: createStorageStub(),
      windowController: createWindowControllerSpy(),
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();

    vi.spyOn(elements.contextMenu, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, width: 80, height: 40, top: 0, right: 80, bottom: 40, left: 0, toJSON: () => ({}),
    });

    elements.card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 120 }));
    elements.resizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    const resizeHandle = getResizeHandle(elements);
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 160, clientY: 160 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 160, clientY: 160 }));

    expect(Number(elements.root.style.getPropertyValue('--pet-scale'))).toBeGreaterThan(1);

    elements.cancelResizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(Number(elements.root.style.getPropertyValue('--pet-scale'))).toBe(1);
    expect(controlSurface.isResizeEditing()).toBe(false);
  });

  it('keeps corner resize growth stable while the window repositions during drag', () => {
    const elements = createElements();

    const controlSurface = createPetControlSurface({
      ...elements,
      initialPetScale: 1,
      preferencesStorage: createStorageStub(),
      windowController: createWindowControllerSpy(),
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();

    vi.spyOn(elements.contextMenu, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, width: 80, height: 40, top: 0, right: 80, bottom: 40, left: 0, toJSON: () => ({}),
    });

    elements.card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 120 }));
    elements.resizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    vi.spyOn(elements.resizeOverlay, 'getBoundingClientRect').mockReturnValue({
      x: 100,
      y: 100,
      width: 320,
      height: 440,
      top: 100,
      right: 420,
      bottom: 540,
      left: 100,
      toJSON: () => ({}),
    });

    const resizeHandle = getResizeHandle(elements);

    setWindowScreenPosition({ x: 500, y: 400 });
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      clientX: 412,
      clientY: 532,
      screenX: 912,
      screenY: 932,
    }));

    setWindowScreenPosition({ x: 440, y: 300 });
    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      clientX: 460,
      clientY: 580,
      screenX: 960,
      screenY: 980,
    }));
    const firstScale = Number(elements.root.style.getPropertyValue('--pet-scale'));

    setWindowScreenPosition({ x: 380, y: 220 });
    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      clientX: 520,
      clientY: 640,
      screenX: 1020,
      screenY: 1040,
    }));
    const secondScale = Number(elements.root.style.getPropertyValue('--pet-scale'));

    window.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true,
      clientX: 520,
      clientY: 640,
      screenX: 1020,
      screenY: 1040,
    }));

    expect(firstScale).toBeGreaterThan(1);
    expect(secondScale).toBeGreaterThan(firstScale);
  });

  it('shrinks from the dragged corner using the overlay geometry instead of a fixed drag constant', () => {
    const elements = createElements();

    const controlSurface = createPetControlSurface({
      ...elements,
      initialPetScale: 2,
      preferencesStorage: createStorageStub(),
      windowController: createWindowControllerSpy(),
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();

    vi.spyOn(elements.contextMenu, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, width: 80, height: 40, top: 0, right: 80, bottom: 40, left: 0, toJSON: () => ({}),
    });
    vi.spyOn(elements.resizeOverlay, 'getBoundingClientRect').mockReturnValue({
      x: 100,
      y: 100,
      width: 640,
      height: 880,
      top: 100,
      right: 740,
      bottom: 980,
      left: 100,
      toJSON: () => ({}),
    });

    elements.card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 120 }));
    elements.resizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    const resizeHandle = getResizeHandle(elements);

    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      clientX: 732,
      clientY: 972,
    }));
    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      clientX: 652,
      clientY: 862,
    }));
    window.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true,
      clientX: 652,
      clientY: 862,
    }));

    expect(Number(elements.root.style.getPropertyValue('--pet-scale'))).toBeCloseTo(1.75, 3);
  });

  it('keeps updating the resize draft from the global cursor when mousemove events pause during shrink', async () => {
    const elements = createElements();
    const windowController = createWindowControllerSpy();

    const controlSurface = createPetControlSurface({
      ...elements,
      initialPetScale: 2,
      preferencesStorage: createStorageStub(),
      windowController,
      applyPetScale(scale) {
        elements.root.style.setProperty('--pet-scale', String(scale));
      },
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();

    vi.spyOn(elements.contextMenu, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, width: 80, height: 40, top: 0, right: 80, bottom: 40, left: 0, toJSON: () => ({}),
    });
    vi.spyOn(elements.resizeOverlay, 'getBoundingClientRect').mockReturnValue({
      x: 100,
      y: 100,
      width: 640,
      height: 880,
      top: 100,
      right: 740,
      bottom: 980,
      left: 100,
      toJSON: () => ({}),
    });

    elements.card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 120 }));
    elements.resizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    const resizeHandle = getResizeHandle(elements);
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      clientX: 732,
      clientY: 972,
    }));

    windowController.cursorPosition = { x: 652, y: 862 };
    windowController.windowOuterPosition = { x: 0, y: 0 };
    await vi.advanceTimersByTimeAsync(80);
    await Promise.resolve();
    await Promise.resolve();

    window.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true,
      clientX: 652,
      clientY: 862,
    }));

    expect(Number(elements.root.style.getPropertyValue('--pet-scale'))).toBeCloseTo(1.75, 3);
  });

  it('allows dragging the pet while resize editing is active', () => {
    const elements = createElements();
    const windowController = createWindowControllerSpy();

    const controlSurface = createPetControlSurface({
      ...elements,
      initialPetScale: 1,
      preferencesStorage: createStorageStub(),
      windowController,
      applyPetScale() {},
      dispatchRuntimeCommand() {},
    });

    controlSurface.attach();

    vi.spyOn(elements.contextMenu, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, width: 80, height: 40, top: 0, right: 80, bottom: 40, left: 0, toJSON: () => ({}),
    });

    elements.card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 120 }));
    elements.resizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    elements.card.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 24, clientY: 24 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 24, clientY: 24 }));

    expect(windowController.startDraggingCalls).toBe(1);
    expect(controlSurface.consumeSuppressedClick()).toBe(false);
  });

  it('interrupts the rest cycle when the context menu opens', () => {
    const elements = createElements();
    const runtimeCommands: PetRuntimeCommand[] = [];

    const controlSurface = createPetControlSurface({
      ...elements,
      initialPetScale: 1,
      preferencesStorage: createStorageStub(),
      windowController: createWindowControllerSpy(),
      applyPetScale() {},
      dispatchRuntimeCommand(command) {
        runtimeCommands.push(command);
      },
    });

    controlSurface.attach();

    vi.spyOn(elements.contextMenu, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, width: 80, height: 40, top: 0, right: 80, bottom: 40, left: 0, toJSON: () => ({}),
    });

    elements.card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 120 }));

    expect(runtimeCommands).toContainEqual({ type: 'interrupt-rest-cycle' });
  });

  it('restarts idle waiting after resize editing closes', () => {
    const elements = createElements();
    const runtimeCommands: PetRuntimeCommand[] = [];

    const controlSurface = createPetControlSurface({
      ...elements,
      initialPetScale: 1,
      preferencesStorage: createStorageStub(),
      windowController: createWindowControllerSpy(),
      applyPetScale() {},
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
    runtimeCommands.length = 0;

    elements.saveResizeAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(runtimeCommands).toContainEqual({ type: 'refresh-rest-cycle' });
  });
});
