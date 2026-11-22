// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PET_RESIZE_EDITOR_APPLY_EVENT,
  PET_RESIZE_EDITOR_CANCEL_EVENT,
  PET_RESIZE_EDITOR_INIT_EVENT,
  PET_RESIZE_EDITOR_READY_EVENT,
  type PetResizeEditorInitPayload,
} from "./events";
import { resolvePetLayoutContract } from "../pet-app/layout";

const {
  emitMock,
  listenMock,
  closeMock,
  outerPositionMock,
  startDraggingMock,
  setIgnoreCursorEventsMock,
  invokeMock,
  listenersByEvent,
  recordRendererDiagnosticMock,
} = vi.hoisted(() => {
  const eventListeners = new Map<
    string,
    Array<(event: { payload: unknown }) => void>
  >();

  return {
    emitMock: vi.fn(async (_eventName: string, _payload: unknown) => undefined),
    listenMock: vi.fn(
      (eventName: string, handler: (event: { payload: unknown }) => void) => {
        const listeners = eventListeners.get(eventName) ?? [];
        listeners.push(handler);
        eventListeners.set(eventName, listeners);
        return Promise.resolve(() => {
          eventListeners.set(
            eventName,
            (eventListeners.get(eventName) ?? []).filter(
              (item) => item !== handler,
            ),
          );
        });
      },
    ),
    closeMock: vi.fn(async () => undefined),
    outerPositionMock: vi.fn(async () => ({ x: 0, y: 0 })),
    startDraggingMock: vi.fn(async () => undefined),
    setIgnoreCursorEventsMock: vi.fn(async () => undefined),
    invokeMock: vi.fn(async (_command: string): Promise<unknown> => null),
    listenersByEvent: eventListeners,
    recordRendererDiagnosticMock: vi.fn(),
  };
});

vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
}));

vi.mock("@tauri-apps/api/event", () => ({
  emit: emitMock,
  listen: listenMock,
}));

vi.mock("../shell/pet-chat-event-relay", () => ({
  emitAuthenticatedChatEvent: async (eventName: string, envelope: Record<string, unknown>) => {
    const { sourceWindow, targetWindow, transportId, ...payload } = envelope;
    expect(sourceWindow).toBe("pet-resize-editor");
    expect(targetWindow).toBe("main");
    expect(transportId).toEqual(expect.any(String));
    return emitMock(eventName, payload);
  },
  listenAuthenticatedChatEvent: listenMock,
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    close: closeMock,
    outerPosition: outerPositionMock,
    startDragging: startDraggingMock,
    setIgnoreCursorEvents: setIgnoreCursorEventsMock,
  }),
}));

vi.mock("../diagnostics/local-diagnostic-producer", () => ({
  recordRendererDiagnostic: recordRendererDiagnosticMock,
}));

import { mountPetResizeEditorApp } from "./app";

function dispatchTauriEvent(eventName: string, payload: unknown): void {
  for (const listener of listenersByEvent.get(eventName) ?? []) {
    listener({ payload });
  }
}

function useCornerHandleMode(): void {
  window.history.replaceState(
    null,
    "",
    "?view=pet-resize-editor&resizeMode=corner-handles",
  );
}

function useLayoutDebugMode(): void {
  window.history.replaceState(
    null,
    "",
    "?view=pet-resize-editor&resizeDebug=layout",
  );
}

function enableTauriRuntime(): void {
  Object.defineProperty(globalThis, "__TAURI_INTERNALS__", {
    configurable: true,
    value: {},
  });
}

function createInitPayload(): PetResizeEditorInitPayload {
  return {
    handoffId: "handoff-1",
    petScale: 1,
    maxPetScale: 1.5,
    visualSnapshot: {
      mode: "idle",
      frontAssetSrc: "/idle.webp",
      backAssetSrc: "/working.webp",
    },
    visualGeometry: { status: "pending" },
    mainWindow: {
      outerPositionPhysicalPx: { x: 200, y: 300 },
      outerSizePhysicalPx: { width: 464, height: 584 },
      outerSizeLogicalPx: { width: 464, height: 584 },
      scaleFactor: 1,
    },
    overlay: {
      originPhysicalPx: { x: 0, y: 0 },
      sizePhysicalPx: { width: 1920, height: 1080 },
      sizeLogicalPx: { width: 1920, height: 1080 },
      scaleFactor: 1,
      boundsKind: "work-area",
    },
  };
}

function createVisualGeometryInitPayload(): PetResizeEditorInitPayload {
  return {
    ...createInitPayload(),
    visualGeometry: {
      status: "ready",
      geometry: {
        imageSize: { width: 320, height: 440 },
        bounds: { left: 32 / 320, top: 124 / 440, right: 288 / 320, bottom: 316 / 440 },
      },
    },
  };
}

function createTallInitPayload(): PetResizeEditorInitPayload {
  const payload = createInitPayload();

  return {
    ...payload,
    overlay: {
      ...payload.overlay,
      sizePhysicalPx: { width: 1920, height: 1300 },
      sizeLogicalPx: { width: 1920, height: 1300 },
    },
  };
}

function createNarrowSliderInitPayload(): PetResizeEditorInitPayload {
  const payload = createTallInitPayload();

  return {
    ...payload,
    maxPetScale: 2,
    overlay: {
      ...payload.overlay,
      sizePhysicalPx: { width: 700, height: 1300 },
      sizeLogicalPx: { width: 700, height: 1300 },
    },
  };
}

function createBottomClampedSliderInitPayload(): PetResizeEditorInitPayload {
  const payload = createInitPayload();

  return {
    ...payload,
    mainWindow: {
      ...payload.mainWindow,
      outerPositionPhysicalPx: { x: 200, y: 520 },
    },
  };
}

describe("pet resize editor app", () => {
  let cleanupWindowListeners: () => void;

  beforeEach(() => {
    vi.clearAllMocks();
    listenersByEvent.clear();
    Reflect.deleteProperty(globalThis, "__TAURI_INTERNALS__");
    window.history.replaceState(null, "", "?view=pet-resize-editor");
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 1920,
    });
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 1300,
    });
    invokeMock.mockResolvedValue(null);
    outerPositionMock.mockResolvedValue({ x: 0, y: 0 });
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    const windowListeners = vi.spyOn(window, "addEventListener");
    const cursorPolls = vi.spyOn(window, "setInterval");
    const pointerReleaseTimers = vi.spyOn(window, "setTimeout");
    cleanupWindowListeners = () => {
      for (const [type, listener, options] of windowListeners.mock.calls) {
        window.removeEventListener(type, listener, options);
      }
      for (const result of cursorPolls.mock.results) {
        if (result.type === "return") window.clearInterval(result.value);
      }
      for (const result of pointerReleaseTimers.mock.results) {
        if (result.type === "return") window.clearTimeout(result.value);
      }
      windowListeners.mockRestore();
      cursorPolls.mockRestore();
      pointerReleaseTimers.mockRestore();
    };
  });

  afterEach(() => cleanupWindowListeners());

  it.each([1, 2])("uses the same projected square outline for the frame and native cursor at DPR %i", async (scaleFactor) => {
    enableTauriRuntime();
    const initial = createInitPayload();
    const payload: PetResizeEditorInitPayload = {
      ...initial,
      petScale: 0.71,
      mainWindow: {
        ...initial.mainWindow,
        outerPositionPhysicalPx: { x: 200 * scaleFactor, y: 300 * scaleFactor },
        scaleFactor,
      },
      overlay: { ...initial.overlay, scaleFactor },
      visualGeometry: {
        status: "ready",
        geometry: {
          imageSize: { width: 1500, height: 2000 },
          bounds: {
            left: 212 / 1500,
            top: 920 / 2000,
            right: 1291 / 1500,
            bottom: 1872 / 2000,
          },
        },
      },
    };
    let cursor = { x: 370 * scaleFactor, y: 520 * scaleFactor };
    invokeMock.mockImplementation(async (command: string) => command === "cursor_position" ? cursor : null);
    const root = document.createElement("div");
    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, payload);

    const subject = root.querySelector<HTMLElement>("[data-resize-editor-subject]")!;
    const controls = root.querySelector<HTMLElement>("[data-resize-editor-controls]")!;
    const slider = root.querySelector<HTMLInputElement>("[data-resize-editor-slider]")!;
    const edge = (name: string) => Number.parseFloat(subject.style.getPropertyValue(`--pet-visual-${name}-px`));
    expect(edge("right") - edge("left") + 20).toBeCloseTo(183.2887, 3);
    expect(edge("bottom") - edge("top") + 20).toBeCloseTo(164.0693, 3);
    expect(Number.parseFloat(controls.style.top)).toBe(Math.round(Number.parseFloat(subject.style.top) + edge("bottom") + 12));
    await vi.waitFor(() => expect(setIgnoreCursorEventsMock).toHaveBeenLastCalledWith(false));

    cursor = { x: 370 * scaleFactor, y: 400 * scaleFactor };
    window.dispatchEvent(new MouseEvent("mousemove"));
    await vi.waitFor(() => expect(setIgnoreCursorEventsMock).toHaveBeenLastCalledWith(true));

    slider.value = "86";
    slider.dispatchEvent(new Event("input"));
    expect(edge("right") - edge("left") + 20).toBeCloseTo(217.8167, 3);
    expect(edge("bottom") - edge("top") + 20).toBeCloseTo(194.5333, 3);
  });

  it("announces boot readiness, renders the idle preview, then announces preview readiness", async () => {
    const root = document.createElement("div");
    const payload = createInitPayload();

    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, payload);

    expect(emitMock).toHaveBeenCalledWith(PET_RESIZE_EDITOR_READY_EVENT, {
      phase: "boot",
      handoffId: undefined,
    });
    expect(
      root.querySelector<HTMLImageElement>(".pet-card__image--front")?.src,
    ).toContain("/idle.webp");
    expect(
      root.querySelector("[data-resize-scale-label-value]")?.textContent,
    ).toBe("100%");
    expect(root.querySelector("[data-resize-editor-slider]")).not.toBeNull();
    const handles = Array.from(
      root.querySelectorAll<HTMLElement>("[data-resize-corner]"),
    );
    expect(handles).toHaveLength(4);
    expect(handles.every((handle) => handle.hidden)).toBe(true);
    expect(emitMock).toHaveBeenCalledWith(PET_RESIZE_EDITOR_READY_EVENT, {
      phase: "preview",
      handoffId: "handoff-1",
    });
  });

  it("lets transparent resize editor empty space click through to the window below", async () => {
    enableTauriRuntime();
    invokeMock.mockImplementation(async (command: string) =>
      command === "cursor_position" ? { x: 10, y: 10 } : null,
    );
    const root = document.createElement("div");

    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, createInitPayload());

    await vi.waitFor(() => {
      expect(setIgnoreCursorEventsMock).toHaveBeenCalledWith(true);
    });
  });

  it("keeps the resize editor interactive over the slider controls", async () => {
    enableTauriRuntime();
    invokeMock.mockImplementation(async (command: string) =>
      command === "cursor_position" ? { x: 440, y: 724 } : null,
    );
    const root = document.createElement("div");
    const originalGetBoundingClientRect =
      HTMLElement.prototype.getBoundingClientRect;

    HTMLElement.prototype.getBoundingClientRect =
      function getBoundingClientRectMock(this: HTMLElement) {
        if (this.hasAttribute("data-resize-editor-controls")) {
          return {
            x: 360,
            y: 690,
            left: 360,
            top: 690,
            right: 520,
            bottom: 760,
            width: 160,
            height: 70,
            toJSON: () => ({}),
          } as DOMRect;
        }

        return originalGetBoundingClientRect.call(this);
      };

    try {
      await mountPetResizeEditorApp(root);
      dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, createInitPayload());

      await vi.waitFor(() => {
        expect(setIgnoreCursorEventsMock).toHaveBeenLastCalledWith(false);
      });
    } finally {
      HTMLElement.prototype.getBoundingClientRect =
        originalGetBoundingClientRect;
    }
  });

  it("keeps the resize editor interactive over the action row when the outer controls rect is clipped", async () => {
    enableTauriRuntime();
    invokeMock.mockImplementation(async (command: string) =>
      command === "cursor_position" ? { x: 430, y: 772 } : null,
    );
    const root = document.createElement("div");
    const originalGetBoundingClientRect =
      HTMLElement.prototype.getBoundingClientRect;

    HTMLElement.prototype.getBoundingClientRect =
      function getBoundingClientRectMock(this: HTMLElement) {
        if (this.hasAttribute("data-resize-editor-controls")) {
          return {
            x: 360,
            y: 690,
            left: 360,
            top: 690,
            right: 520,
            bottom: 718,
            width: 160,
            height: 28,
            toJSON: () => ({}),
          } as DOMRect;
        }

        if (
          this.hasAttribute("data-resize-editor-toolbar") ||
          this.matches("[data-resize-scale-label]") ||
          this.matches("[data-resize-editor-action='apply']") ||
          this.matches("[data-resize-editor-action='cancel']")
        ) {
          return {
            x: 366,
            y: 748,
            left: 366,
            top: 748,
            right: 514,
            bottom: 776,
            width: 148,
            height: 28,
            toJSON: () => ({}),
          } as DOMRect;
        }

        return originalGetBoundingClientRect.call(this);
      };

    try {
      await mountPetResizeEditorApp(root);
      dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, createInitPayload());

      await vi.waitFor(() => {
        expect(setIgnoreCursorEventsMock).toHaveBeenLastCalledWith(false);
      });
    } finally {
      HTMLElement.prototype.getBoundingClientRect =
        originalGetBoundingClientRect;
    }
  });

  it("keeps the resize editor interactive over the visible pet preview", async () => {
    enableTauriRuntime();
    invokeMock.mockImplementation(async (command: string) =>
      command === "cursor_position" ? { x: 300, y: 430 } : null,
    );
    const root = document.createElement("div");

    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, createInitPayload());

    await vi.waitFor(() => {
      expect(setIgnoreCursorEventsMock).toHaveBeenLastCalledWith(false);
    });
  });

  it("keeps controls interactive long enough for save and cancel clicks to dispatch", async () => {
    vi.useFakeTimers();
    enableTauriRuntime();
    invokeMock.mockImplementation(async (command: string) =>
      command === "cursor_position" ? { x: 430, y: 772 } : null,
    );
    const root = document.createElement("div");
    document.body.append(root);

    try {
      await mountPetResizeEditorApp(root);
      dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, createInitPayload());

      const saveAction = root.querySelector<HTMLElement>(
        "[data-resize-editor-action='apply']",
      );
      if (!saveAction) {
        throw new Error("Expected resize editor save action");
      }

      window.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      invokeMock.mockImplementation(async (command: string) =>
        command === "cursor_position" ? { x: 10, y: 10 } : null,
      );
      window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      await vi.advanceTimersByTimeAsync(119);
      await Promise.resolve();

      expect(setIgnoreCursorEventsMock).toHaveBeenLastCalledWith(false);
    } finally {
      root.remove();
      vi.useRealTimers();
    }
  });

  it("cancels the resize editor from right click as a recovery gesture", async () => {
    const root = document.createElement("div");

    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, createInitPayload());

    window.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
    );

    await vi.waitFor(() => {
      expect(emitMock).toHaveBeenCalledWith(PET_RESIZE_EDITOR_CANCEL_EVENT, {
        handoffId: "handoff-1",
      });
    });
  });

  it("makes the transparent resize editor click-through before closing", async () => {
    enableTauriRuntime();
    const root = document.createElement("div");

    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, createInitPayload());
    root
      .querySelector<HTMLElement>("[data-resize-editor-action='cancel']")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    await vi.waitFor(() => {
      expect(setIgnoreCursorEventsMock).toHaveBeenLastCalledWith(true);
      expect(closeMock).toHaveBeenCalledOnce();
    });
  });

  it("releases click-through on blur so native recovery menus stay reachable", async () => {
    enableTauriRuntime();
    const root = document.createElement("div");

    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, createInitPayload());
    window.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));

    await vi.waitFor(() => {
      expect(setIgnoreCursorEventsMock).toHaveBeenLastCalledWith(false);
    });

    window.dispatchEvent(new FocusEvent("blur"));

    await vi.waitFor(() => {
      expect(setIgnoreCursorEventsMock).toHaveBeenLastCalledWith(true);
    });
  });

  it("updates the draft scale from the slider and applies the final scale", async () => {
    const root = document.createElement("div");

    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, createInitPayload());

    const slider = root.querySelector<HTMLInputElement>(
      "[data-resize-editor-slider]",
    );
    if (!slider) {
      throw new Error("Expected resize editor slider");
    }

    slider.value = "100";
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    root
      .querySelector<HTMLElement>("[data-resize-editor-action='apply']")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(
      root.querySelector("[data-resize-scale-label-value]")?.textContent,
    ).toBe("100%");
    await vi.waitFor(() => {
      expect(emitMock).toHaveBeenCalledWith(PET_RESIZE_EDITOR_APPLY_EVENT, {
        handoffId: "handoff-1",
        petScale: 1,
        previewBottomCenterPhysicalPx: {
          x: 396,
          y: 776,
        },
      });
    });
  });

  it("positions unified slider controls under the visible pet feet without stretching the toolbar row", async () => {
    const root = document.createElement("div");

    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(
      PET_RESIZE_EDITOR_INIT_EVENT,
      createVisualGeometryInitPayload(),
    );

    const controls = root.querySelector<HTMLElement>(
      "[data-resize-editor-controls]",
    );
    const toolbar = root.querySelector<HTMLElement>(
      "[data-resize-editor-toolbar]",
    );
    const slider = root.querySelector<HTMLInputElement>(
      "[data-resize-editor-slider]",
    );
    if (!controls || !toolbar || !slider) {
      throw new Error("Expected resize editor controls");
    }

    expect(controls.style.left).toBe("396px");
    expect(controls.style.top).toBe("664px");
    expect(slider.parentElement).toBe(controls);
    expect(toolbar.parentElement).toBe(controls);
    expect(toolbar.classList.contains("pet-resize-actions")).toBe(false);
    expect(slider.nextElementSibling).toBe(toolbar);
  });

  it.each(["pending", "failed"] as const)("uses a full-frame %s fallback and can close the editor", async (status) => {
    const root = document.createElement("div");
    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, { ...createInitPayload(), visualGeometry: { status } });
    const subject = root.querySelector<HTMLElement>("[data-resize-editor-subject]")!;
    expect(subject.style.getPropertyValue("--pet-visual-left-px")).toBe("0px");
    expect(subject.style.getPropertyValue("--pet-visual-top-px")).toBe("0px");
    expect(subject.style.getPropertyValue("--pet-visual-right-px")).toBe("320px");
    expect(subject.style.getPropertyValue("--pet-visual-bottom-px")).toBe("440px");

    const action = status === "failed" ? "cancel" : "apply";
    root.querySelector<HTMLButtonElement>(`[data-resize-editor-action='${action}']`)!.click();
    await vi.waitFor(() => expect(emitMock).toHaveBeenCalledWith(
      action === "cancel" ? PET_RESIZE_EDITOR_CANCEL_EVENT : PET_RESIZE_EDITOR_APPLY_EVENT,
      expect.objectContaining({ handoffId: "handoff-1" }),
    ));
  });

  it("keeps the initial slider scale when the bottom anchor is clamped above controls", async () => {
    const root = document.createElement("div");

    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(
      PET_RESIZE_EDITOR_INIT_EVENT,
      createBottomClampedSliderInitPayload(),
    );

    const slider = root.querySelector<HTMLInputElement>(
      "[data-resize-editor-slider]",
    );
    const subject = root.querySelector<HTMLElement>(
      "[data-resize-editor-subject]",
    );
    if (!slider || !subject) {
      throw new Error("Expected resize editor slider and subject");
    }

    expect(slider.value).toBe("100");
    expect(
      root.querySelector("[data-resize-scale-label-value]")?.textContent,
    ).toBe("100%");
    expect(
      Number.parseFloat(
        subject.style.getPropertyValue("--pet-subject-frame-height"),
      ),
    ).toBe(440);
    expect(Number.parseFloat(subject.style.top)).toBe(548);
  });

  it("uses the measured slider controls height when clamping the bottom layout", async () => {
    const root = document.createElement("div");
    const originalGetBoundingClientRect =
      HTMLElement.prototype.getBoundingClientRect;

    HTMLElement.prototype.getBoundingClientRect =
      function getBoundingClientRectMock(this: HTMLElement) {
        if (this.hasAttribute("data-resize-editor-controls")) {
          return {
            x: 360,
            y: 972,
            left: 360,
            top: 972,
            right: 620,
            bottom: 1068,
            width: 260,
            height: 96,
            toJSON: () => ({}),
          } as DOMRect;
        }

        return originalGetBoundingClientRect.call(this);
      };

    try {
      await mountPetResizeEditorApp(root);
      dispatchTauriEvent(
        PET_RESIZE_EDITOR_INIT_EVENT,
        createBottomClampedSliderInitPayload(),
      );

      const controls = root.querySelector<HTMLElement>(
        "[data-resize-editor-controls]",
      );
      const subject = root.querySelector<HTMLElement>(
        "[data-resize-editor-subject]",
      );
      if (!controls || !subject) {
        throw new Error("Expected resize editor controls and subject");
      }

      expect(Number.parseFloat(subject.style.top)).toBe(520);
      expect(Number.parseFloat(controls.style.top)).toBe(972);
    } finally {
      HTMLElement.prototype.getBoundingClientRect =
        originalGetBoundingClientRect;
    }
  });

  it("keeps slider controls inside the actual WebView when it is shorter than the requested overlay", async () => {
    const root = document.createElement("div");
    const payload = {
      ...createTallInitPayload(),
      mainWindow: {
        ...createTallInitPayload().mainWindow,
        outerPositionPhysicalPx: { x: 200, y: 520 },
      },
    } satisfies PetResizeEditorInitPayload;

    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 1080,
    });

    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, payload);

    const controls = root.querySelector<HTMLElement>(
      "[data-resize-editor-controls]",
    );
    const subject = root.querySelector<HTMLElement>(
      "[data-resize-editor-subject]",
    );
    if (!controls || !subject) {
      throw new Error("Expected resize editor controls and subject");
    }

    expect(Number.parseFloat(subject.style.top)).toBe(548);
    expect(Number.parseFloat(controls.style.top)).toBe(1000);
  });

  it("renders layout debug geometry when the resize debug query is enabled", async () => {
    const root = document.createElement("div");

    useLayoutDebugMode();
    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, createInitPayload());

    const panel = root.querySelector<HTMLElement>(
      "[data-resize-debug-panel]",
    );
    expect(panel).not.toBeNull();
    expect(panel?.textContent).toContain("resize debug: layout");
    expect(panel?.textContent).toContain("controls overflow");
    expect(
      root.querySelector('[data-resize-debug-box="controls"]'),
    ).not.toBeNull();
  });

  it("records effective max geometry diagnostics when the slider editor renders", async () => {
    const root = document.createElement("div");

    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(
      PET_RESIZE_EDITOR_INIT_EVENT,
      createNarrowSliderInitPayload(),
    );

    expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
      surface: "main",
      category: "resize-editor-effective-max-geometry",
      severity: "info",
      message: "resolved resize editor effective max scale",
      payload: expect.objectContaining({
        petScale: 1,
        requestedMaxScale: 2,
        effectiveMaxScale: expect.any(Number),
        anchorX: expect.any(Number),
        anchorY: expect.any(Number),
        controlsHeight: expect.any(Number),
      }),
    });
  });

  it("maps slider 100% to the configured resize max scale", async () => {
    const root = document.createElement("div");

    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(
      PET_RESIZE_EDITOR_INIT_EVENT,
      createNarrowSliderInitPayload(),
    );

    const slider = root.querySelector<HTMLInputElement>(
      "[data-resize-editor-slider]",
    );
    const subject = root.querySelector<HTMLElement>(
      "[data-resize-editor-subject]",
    );
    if (!slider || !subject) {
      throw new Error("Expected resize editor slider and subject");
    }

    expect(slider.value).toBe("100");
    slider.value = "100";
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    root
      .querySelector<HTMLElement>("[data-resize-editor-action='apply']")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(
      root.querySelector("[data-resize-scale-label-value]")?.textContent,
    ).toBe("100%");
    expect(
      Number.parseFloat(
        subject.style.getPropertyValue("--pet-subject-frame-width"),
      ),
    ).toBeLessThanOrEqual(512);
    await vi.waitFor(() => {
      const applyCalls = emitMock.mock.calls as unknown as Array<
        [string, unknown]
      >;
      const applyCall = applyCalls.find(
        ([eventName]) => eventName === PET_RESIZE_EDITOR_APPLY_EVENT,
      );
      expect(applyCall).toBeTruthy();
      const applyPayload = applyCall?.[1] as { petScale: number } | undefined;
      expect(applyPayload?.petScale).toBe(1);
    });
  });

  it("limits direct percentage input to the configured resize max scale", async () => {
    const root = document.createElement("div");

    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(
      PET_RESIZE_EDITOR_INIT_EVENT,
      createNarrowSliderInitPayload(),
    );

    const label = root.querySelector<HTMLElement>("[data-resize-scale-label]");
    const labelValue = root.querySelector<HTMLElement>(
      "[data-resize-scale-label-value]",
    );
    const subject = root.querySelector<HTMLElement>(
      "[data-resize-editor-subject]",
    );
    if (!label || !labelValue || !subject) {
      throw new Error("Expected resize scale label and subject");
    }

    label.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    labelValue.textContent = "133";
    labelValue.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));

    expect(labelValue.textContent).toBe("100%");
    expect(
      Number.parseFloat(
        subject.style.getPropertyValue("--pet-subject-frame-width"),
      ),
    ).toBe(320);
  });

  it("exits percentage editing on Escape without cancelling the editor", async () => {
    const root = document.createElement("div");

    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, createInitPayload());

    const label = root.querySelector<HTMLElement>("[data-resize-scale-label]");
    const labelValue = root.querySelector<HTMLElement>(
      "[data-resize-scale-label-value]",
    );
    if (!label || !labelValue) {
      throw new Error("Expected resize scale label");
    }

    label.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    labelValue.textContent = "100";
    labelValue.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );

    expect(label.getAttribute("data-editing")).toBeNull();
    expect(labelValue.getAttribute("contenteditable")).toBe("false");
    expect(labelValue.textContent).toBe("100%");
    expect(emitMock).not.toHaveBeenCalledWith(PET_RESIZE_EDITOR_CANCEL_EVENT, {
      handoffId: "handoff-1",
    });
  });

  it("emits apply with the draft scale and final bottom-center from a resize handle drag", async () => {
    const root = document.createElement("div");

    useCornerHandleMode();
    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, createTallInitPayload());

    const handle = root.querySelector<HTMLElement>(
      '[data-resize-corner="bottom-right"]',
    );
    if (!handle) {
      throw new Error("Expected resize handle");
    }

    handle.dispatchEvent(
      new MouseEvent("mousedown", {
        bubbles: true,
        button: 0,
        screenX: 100,
        screenY: 100,
      }),
    );
    window.dispatchEvent(
      new MouseEvent("mousemove", {
        screenX: 280,
        screenY: 100,
      }),
    );
    window.dispatchEvent(new MouseEvent("mouseup"));
    root
      .querySelector<HTMLElement>("[data-resize-editor-action='apply']")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    await vi.waitFor(() => {
      expect(emitMock).toHaveBeenCalledWith(PET_RESIZE_EDITOR_APPLY_EVENT, {
        handoffId: "handoff-1",
        petScale: 1,
        previewBottomCenterPhysicalPx: {
          x: 396,
          y: 776,
        },
      });
    });
  });

  it("grows when dragging a bottom-left handle down and left", async () => {
    const root = document.createElement("div");

    useCornerHandleMode();
    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, createTallInitPayload());

    const handle = root.querySelector<HTMLElement>(
      '[data-resize-corner="bottom-left"]',
    );
    if (!handle) {
      throw new Error("Expected resize handle");
    }

    handle.dispatchEvent(
      new MouseEvent("mousedown", {
        bubbles: true,
        button: 0,
        screenX: 100,
        screenY: 100,
      }),
    );
    window.dispatchEvent(
      new MouseEvent("mousemove", {
        screenX: -80,
        screenY: 280,
      }),
    );
    window.dispatchEvent(new MouseEvent("mouseup"));
    root
      .querySelector<HTMLElement>("[data-resize-editor-action='apply']")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    await vi.waitFor(() => {
      expect(emitMock).toHaveBeenCalledWith(PET_RESIZE_EDITOR_APPLY_EVENT, {
        handoffId: "handoff-1",
        petScale: 1,
        previewBottomCenterPhysicalPx: {
          x: 396,
          y: 776,
        },
      });
    });
  });

  it("limits bottom-right growth before the toolbar would overflow the overlay bottom edge", async () => {
    const root = document.createElement("div");

    useCornerHandleMode();
    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, createInitPayload());

    root
      .querySelector<HTMLElement>('[data-resize-corner="bottom-right"]')
      ?.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          button: 0,
          screenX: 100,
          screenY: 100,
        }),
      );
    window.dispatchEvent(
      new MouseEvent("mousemove", {
        screenX: 600,
        screenY: 600,
      }),
    );

    const subject = root.querySelector<HTMLElement>(
      "[data-resize-editor-subject]",
    );
    if (!subject) {
      throw new Error("Expected resize editor subject");
    }

    const subjectTop = Number.parseFloat(subject.style.top);
    const subjectHeight = Number.parseFloat(
      subject.style.getPropertyValue("--pet-subject-frame-height"),
    );
    const draftScale = subjectHeight / 440;
    const editingLayout = resolvePetLayoutContract(draftScale, true);

    expect(
      subjectTop + subjectHeight + editingLayout.controlAllowance.height,
    ).toBeLessThanOrEqual(1080);
  });

  it("keeps the resized preview inside the overlay side edges", async () => {
    const root = document.createElement("div");

    useCornerHandleMode();
    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, createInitPayload());

    root
      .querySelector<HTMLElement>('[data-resize-corner="bottom-left"]')
      ?.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          button: 0,
          screenX: 100,
          screenY: 100,
        }),
      );
    window.dispatchEvent(
      new MouseEvent("mousemove", {
        screenX: -600,
        screenY: 600,
      }),
    );

    const subject = root.querySelector<HTMLElement>(
      "[data-resize-editor-subject]",
    );
    if (!subject) {
      throw new Error("Expected resize editor subject");
    }

    expect(Number.parseFloat(subject.style.left)).toBeGreaterThanOrEqual(0);
  });

  it("limits bottom-left growth before side clamping would change the corner anchor", async () => {
    const root = document.createElement("div");
    const payload = {
      ...createInitPayload(),
      maxPetScale: 2,
      overlay: {
        ...createInitPayload().overlay,
        sizePhysicalPx: { width: 700, height: 1080 },
        sizeLogicalPx: { width: 700, height: 1080 },
      },
    } satisfies PetResizeEditorInitPayload;

    useCornerHandleMode();
    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, payload);

    const handle = root.querySelector<HTMLElement>(
      '[data-resize-corner="bottom-left"]',
    );
    if (!handle) {
      throw new Error("Expected resize handle");
    }

    handle.dispatchEvent(
      new MouseEvent("mousedown", {
        bubbles: true,
        button: 0,
        screenX: 100,
        screenY: 100,
      }),
    );
    window.dispatchEvent(
      new MouseEvent("mousemove", {
        screenX: -600,
        screenY: 100,
      }),
    );

    const subject = root.querySelector<HTMLElement>(
      "[data-resize-editor-subject]",
    );
    if (!subject) {
      throw new Error("Expected resize editor subject");
    }

    expect(Number.parseFloat(subject.style.left)).toBeGreaterThan(0);
    expect(
      Number.parseFloat(
        subject.style.getPropertyValue("--pet-subject-frame-width"),
      ),
    ).toBeLessThan(640);
  });

  it("shifts the preview upward when the toolbar would overflow the overlay", async () => {
    const root = document.createElement("div");
    const originalGetBoundingClientRect =
      HTMLElement.prototype.getBoundingClientRect;

    HTMLElement.prototype.getBoundingClientRect =
      function getBoundingClientRectMock(this: HTMLElement) {
        if (this === root) {
          return {
            x: 0,
            y: 0,
            left: 0,
            top: 0,
            right: 1920,
            bottom: 1080,
            width: 1920,
            height: 1080,
            toJSON: () => ({}),
          } as DOMRect;
        }

        if (this.classList.contains("pet-resize-actions")) {
          return {
            x: 50,
            y: 1060,
            left: 50,
            top: 1060,
            right: 350,
            bottom: 1110,
            width: 300,
            height: 50,
            toJSON: () => ({}),
          } as DOMRect;
        }

        return originalGetBoundingClientRect.call(this);
      };

    try {
      useCornerHandleMode();
      await mountPetResizeEditorApp(root);
      dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, createInitPayload());

      const subject = root.querySelector<HTMLElement>(
        "[data-resize-editor-subject]",
      );
      if (!subject) {
        throw new Error("Expected resize editor subject");
      }

      expect(Number.parseFloat(subject.style.top)).toBe(306);
    } finally {
      HTMLElement.prototype.getBoundingClientRect =
        originalGetBoundingClientRect;
    }
  });

  it("keeps the slider preview anchored instead of clamping subject decorations", async () => {
    const root = document.createElement("div");
    const originalGetBoundingClientRect =
      HTMLElement.prototype.getBoundingClientRect;

    HTMLElement.prototype.getBoundingClientRect =
      function getBoundingClientRectMock(this: HTMLElement) {
        if (this === root) {
          return {
            x: 0,
            y: 0,
            left: 0,
            top: 0,
            right: 1920,
            bottom: 1080,
            width: 1920,
            height: 1080,
            toJSON: () => ({}),
          } as DOMRect;
        }

        if (this.classList.contains("pet-resize-actions")) {
          return {
            x: 50,
            y: 1060,
            left: 50,
            top: 1060,
            right: 350,
            bottom: 1110,
            width: 300,
            height: 50,
            toJSON: () => ({}),
          } as DOMRect;
        }

        return originalGetBoundingClientRect.call(this);
      };

    try {
      await mountPetResizeEditorApp(root);
      dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, createInitPayload());

      const subject = root.querySelector<HTMLElement>(
        "[data-resize-editor-subject]",
      );
      if (!subject) {
        throw new Error("Expected resize editor subject");
      }

      expect(Number.parseFloat(subject.style.top)).toBe(336);
    } finally {
      HTMLElement.prototype.getBoundingClientRect =
        originalGetBoundingClientRect;
    }
  });

  it("starts native window dragging from the preview pet body", async () => {
    const root = document.createElement("div");

    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, createInitPayload());

    root
      .querySelector<HTMLElement>(".pet-card")
      ?.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, button: 0 }),
      );

    await Promise.resolve();

    expect(startDraggingMock).toHaveBeenCalledTimes(1);
  });

  it("treats Escape as cancel", async () => {
    const root = document.createElement("div");

    await mountPetResizeEditorApp(root);
    dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, createInitPayload());
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

    expect(emitMock).toHaveBeenCalledWith(PET_RESIZE_EDITOR_CANCEL_EVENT, {
      handoffId: "handoff-1",
    });
  });
});
