// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import { createDesktopPetActionEditorModel } from "../suite/pet-action-editor-model";
import type { PetHitTestArgs } from "./pet-hit-test";
import { DEFAULT_PET_PERFORMANCE_PROFILE } from "./pet-performance-profile";
import { createPetRuntime, type PetRuntime } from "./pet-runtime";
import { PET_FLIP_TRANSITION_MS } from "./pet-runtime-contract";
import { createPetState } from "./pet-state";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => { resolve = complete; });
  return { promise, resolve };
}

async function flushRequests(): Promise<void> {
  // Drain the cursor, raster and native-write promise chains without firing
  // unrelated action/flip timers.
  for (let index = 0; index < 20; index += 1) await Promise.resolve();
}

function createAppearance(idle = "/idle.png") {
  return createDefaultPetAppearanceConfig({
    idle,
    working: "/working.png",
    "free-activity": "/free-activity.png",
    "feedback-head-pat": "/head-pat.png",
    "feedback-shy": "/shy.png",
    "feedback-phone-call": "/phone-call.png",
    "expression-happy": "/base-happy.png",
  });
}

const runtimes: PetRuntime[] = [];

function createHarness(overrides: Partial<Parameters<typeof createPetRuntime>[0]> = {}) {
  document.body.innerHTML = `
    <div class="pet-stage pet--idle">
      <button class="pet-card pet-card--front-visible" type="button">
        <div class="pet-card__flip-layer">
          <span class="pet-card__face pet-card__face--front">
            <img class="pet-image pet-card__image--front" src="/idle.png" />
          </span>
          <span class="pet-card__face pet-card__face--back">
            <img class="pet-image pet-card__image--back" src="/idle.png" />
          </span>
        </div>
      </button>
    </div>`;
  const stage = document.querySelector<HTMLElement>(".pet-stage")!;
  const card = document.querySelector<HTMLElement>(".pet-card")!;
  const frontFace = document.querySelector<HTMLElement>(".pet-card__face--front")!;
  const backFace = document.querySelector<HTMLElement>(".pet-card__face--back")!;
  const image = frontFace.querySelector<HTMLImageElement>(".pet-image")!;
  const backImage = backFace.querySelector<HTMLImageElement>(".pet-image")!;
  vi.spyOn(card, "getBoundingClientRect").mockReturnValue(new DOMRect(20, 30, 120, 160));

  const controlSurface = {
    hasActivePointerGesture: vi.fn(() => false),
    isContextMenuOpen: vi.fn(() => false),
    isResizeEditing: vi.fn(() => false),
    consumeSuppressedClick: vi.fn(() => false),
    syncPointerProtection: vi.fn(),
    isInteractiveOverlayAt: vi.fn((_point: { x: number; y: number }) => false),
    isResizeInteractiveAt: vi.fn(() => true),
  };
  const hitTester = {
    isInteractiveAt: vi.fn(async (_args: PetHitTestArgs) => false),
    isInteractiveAtSettled: vi.fn((_args: PetHitTestArgs) => false),
    invalidate: vi.fn(),
  };
  const windowController = {
    setInteractive: vi.fn(async (_interactive: boolean) => {}),
    getCursorPosition: vi.fn<Parameters<typeof createPetRuntime>[0]["windowController"]["getCursorPosition"]>(
      async () => ({ x: 100, y: 50 }),
    ),
    getWindowOuterPosition: vi.fn(async () => ({ x: 0, y: 0 })),
    getScaleFactor: vi.fn(async () => 1),
  };
  const runtime = createPetRuntime({
    stage,
    card,
    image,
    frontFace,
    backFace,
    controlSurface,
    hitTester,
    windowController,
    state: createPetState(),
    appearance: createAppearance(),
    performanceProfile: {
      ...DEFAULT_PET_PERFORMANCE_PROFILE,
      idleAnimation: { ...DEFAULT_PET_PERFORMANCE_PROFILE.idleAnimation, enabled: false },
    },
    random: () => 0,
    ...overrides,
  });
  runtimes.push(runtime);
  return { runtime, stage, card, image, backImage, hitTester, windowController, controlSurface };
}

function pointerMove(x: number, y = 50): void {
  window.dispatchEvent(new MouseEvent("pointermove", { clientX: x, clientY: y }));
}

describe("pet runtime hit-test coordination", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    for (const runtime of runtimes.splice(0)) runtime.detach();
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("only reads the cursor during stationary off-window probes after geometry initialization", async () => {
    const h = createHarness();
    h.runtime.enableCursorWindowGeometryCache();
    h.windowController.getCursorPosition.mockResolvedValue({ x: -200, y: -200 });

    for (let sample = 0; sample < 6; sample += 1) await h.runtime.syncInteractivityFromCursor();

    expect(h.windowController.getCursorPosition).toHaveBeenCalledTimes(6);
    expect(h.windowController.getWindowOuterPosition).toHaveBeenCalledTimes(1);
    expect(h.windowController.getScaleFactor).toHaveBeenCalledTimes(1);
    expect(h.hitTester.isInteractiveAt).not.toHaveBeenCalled();
    expect(h.controlSurface.isInteractiveOverlayAt).not.toHaveBeenCalled();
    expect(h.windowController.setInteractive.mock.calls).toEqual([[false]]);

    h.hitTester.isInteractiveAt.mockResolvedValue(true);
    h.hitTester.isInteractiveAtSettled.mockReturnValue(true);
    h.windowController.getCursorPosition.mockResolvedValue({ x: 100, y: 50 });
    await h.runtime.syncInteractivityFromCursor();
    expect(h.hitTester.isInteractiveAt).toHaveBeenCalledWith(expect.objectContaining({ point: { x: 100, y: 50 } }));
    expect(h.windowController.setInteractive.mock.calls).toEqual([[false], [true]]);
    expect(h.windowController.getWindowOuterPosition).toHaveBeenCalledTimes(1);
  });

  it("reprojects overlays after a mixed-scale move and drops results from the old frame", async () => {
    const h = createHarness();
    h.runtime.enableCursorWindowGeometryCache();
    const oldHit = deferred<boolean>();
    h.hitTester.isInteractiveAt.mockReturnValueOnce(oldHit.promise);
    const oldSample = h.runtime.syncInteractivityFromCursor();
    await flushRequests();

    h.windowController.getWindowOuterPosition.mockResolvedValue({ x: -300, y: 100 });
    h.windowController.getScaleFactor.mockResolvedValue(2);
    h.windowController.getCursorPosition.mockResolvedValue({ x: -100, y: 250 });
    h.controlSurface.isInteractiveOverlayAt.mockImplementation(
      ({ x, y }) => x === 100 && y === 75,
    );
    h.runtime.invalidateCursorWindowGeometry();
    oldHit.resolve(true);
    await oldSample;
    expect(h.windowController.setInteractive.mock.calls).toEqual([[false]]);

    await h.runtime.syncInteractivityFromCursor();
    expect(h.controlSurface.isInteractiveOverlayAt).toHaveBeenLastCalledWith({ x: 100, y: 75 });
    expect(h.windowController.setInteractive.mock.calls).toEqual([[false], [true]]);
    expect(h.windowController.getWindowOuterPosition).toHaveBeenCalledTimes(2);
    expect(h.windowController.getScaleFactor).toHaveBeenCalledTimes(2);
  });

  it("retries a transient native scale failure before caching geometry", async () => {
    const h = createHarness();
    h.runtime.enableCursorWindowGeometryCache();
    h.windowController.getScaleFactor.mockRejectedValueOnce(new Error("scale not ready"));
    h.windowController.getScaleFactor.mockResolvedValue(2);

    await h.runtime.syncInteractivityFromCursor();
    expect(h.hitTester.isInteractiveAt).not.toHaveBeenCalled();
    await h.runtime.syncInteractivityFromCursor();
    await h.runtime.syncInteractivityFromCursor();

    expect(h.windowController.getScaleFactor.mock.calls).toEqual([[{ requireNative: true }], [{ requireNative: true }]]);
    expect(h.hitTester.isInteractiveAt).toHaveBeenLastCalledWith(expect.objectContaining({ point: { x: 50, y: 25 } }));
  });

  it("converts the cached physical origin into the cursor's logical screen space", async () => {
    const h = createHarness();
    h.windowController.getWindowOuterPosition.mockResolvedValue({ x: -600, y: 200 });
    h.windowController.getScaleFactor.mockResolvedValue(2);
    h.windowController.getCursorPosition.mockResolvedValue({ x: -200, y: 175, space: "logical" });

    await h.runtime.syncInteractivityFromCursor();

    expect(h.hitTester.isInteractiveAt).toHaveBeenLastCalledWith(expect.objectContaining({ point: { x: 100, y: 75 } }));
  });

  it("clears menu hover once on window exit and continues dismissal without testing pixels", async () => {
    const h = createHarness();
    h.controlSurface.isContextMenuOpen.mockReturnValue(true);
    h.controlSurface.isInteractiveOverlayAt.mockImplementation(({ x }) => x === 100);
    await h.runtime.syncInteractivityFromCursor();
    h.hitTester.isInteractiveAt.mockClear();
    h.controlSurface.isInteractiveOverlayAt.mockClear();
    h.windowController.getCursorPosition.mockResolvedValue({ x: -200, y: -200 });
    await h.runtime.syncInteractivityFromCursor();
    await h.runtime.syncInteractivityFromCursor();
    expect(h.controlSurface.isInteractiveOverlayAt).toHaveBeenCalledExactlyOnceWith({ x: -200, y: -200 });
    expect(h.controlSurface.syncPointerProtection).toHaveBeenCalledWith({ x: -200, y: -200, cursorInsidePet: false });
    expect(h.hitTester.isInteractiveAt).not.toHaveBeenCalled();
    expect(h.windowController.setInteractive.mock.calls).toEqual([[true], [false]]);
  });

  it("respects pet alpha while the menu is open and releases the window on cursor failure", async () => {
    const h = createHarness();
    h.controlSurface.isContextMenuOpen.mockReturnValue(true);
    h.hitTester.isInteractiveAtSettled.mockReturnValue(true);
    h.hitTester.isInteractiveAt.mockResolvedValue(true);
    await h.runtime.syncInteractivityFromCursor();
    expect(h.controlSurface.syncPointerProtection).toHaveBeenLastCalledWith({ x: 100, y: 50, cursorInsidePet: true });
    h.windowController.getCursorPosition.mockRejectedValueOnce(new Error("cursor unavailable"));
    await h.runtime.syncInteractivityFromCursor();
    expect(h.windowController.setInteractive.mock.calls).toEqual([[true], [false]]);
  });

  it("does not let a slow native alpha result overwrite a newer pointer position", async () => {
    const h = createHarness();
    const oldHit = deferred<boolean>();
    h.hitTester.isInteractiveAt.mockReturnValueOnce(oldHit.promise);
    h.runtime.attach();
    const oldRequest = h.runtime.syncInteractivityFromCursor();
    await flushRequests();

    pointerMove(40);
    await flushRequests();
    expect(h.windowController.setInteractive.mock.calls).toEqual([[false]]);
    expect(h.hitTester.isInteractiveAt.mock.lastCall?.[0].point).toEqual({ x: 40, y: 50 });

    oldHit.resolve(true);
    await oldRequest;
    expect(h.windowController.setInteractive.mock.calls).toEqual([[false]]);
  });

  it("does not let a slow pointer alpha result overwrite the next native watchdog sample", async () => {
    const h = createHarness();
    const oldHit = deferred<boolean>();
    h.hitTester.isInteractiveAt.mockReturnValueOnce(oldHit.promise);
    h.runtime.attach();
    pointerMove(100);
    h.windowController.getCursorPosition.mockResolvedValue({ x: 40, y: 50 });

    await h.runtime.syncInteractivityFromCursor();
    oldHit.resolve(true);
    await flushRequests();

    expect(h.hitTester.isInteractiveAt.mock.calls.map(([args]) => args.point.x)).toEqual([100, 40]);
    expect(h.windowController.setInteractive.mock.calls).toEqual([[false]]);
  });

  it("discards obsolete native cursor retrieval before starting an alpha read", async () => {
    const h = createHarness();
    const oldCursor = deferred<{ x: number; y: number }>();
    h.windowController.getCursorPosition.mockReturnValueOnce(oldCursor.promise);
    h.runtime.attach();
    const oldRequest = h.runtime.syncInteractivityFromCursor();
    pointerMove(40);
    await flushRequests();

    oldCursor.resolve({ x: 100, y: 50 });
    await oldRequest;

    expect(h.hitTester.isInteractiveAt).toHaveBeenCalledTimes(1);
    expect(h.hitTester.isInteractiveAt.mock.calls[0][0].point.x).toBe(40);
    expect(h.windowController.setInteractive.mock.calls).toEqual([[false]]);
  });

  it("drops an obsolete update already waiting behind a native write", async () => {
    const h = createHarness();
    const nativeWrite = deferred<void>();
    h.windowController.setInteractive.mockReturnValueOnce(nativeWrite.promise);
    const firstWrite = h.runtime.dispatch({ type: "set-interactive", interactive: true });
    await flushRequests();
    expect(h.windowController.setInteractive).toHaveBeenCalledWith(true);

    const staleRefresh = h.runtime.syncInteractivityFromCursor();
    await flushRequests();
    const newestWrite = h.runtime.dispatch({ type: "set-interactive", interactive: true });
    nativeWrite.resolve();
    await Promise.all([firstWrite, staleRefresh, newestWrite]);

    // The transparent result must not briefly disable an interaction that
    // has since been explicitly claimed by a newer command.
    expect(h.windowController.setInteractive.mock.calls).toEqual([[true]]);
  });

  it.each(["gesture", "menu-button", "menu-gap"] as const)("rechecks %s when the menu or gesture starts during alpha decoding", async (kind) => {
    const h = createHarness();
    const pendingHit = deferred<boolean>();
    h.hitTester.isInteractiveAt.mockReturnValueOnce(pendingHit.promise);
    const pendingRequest = h.runtime.syncInteractivityFromCursor();
    await flushRequests();

    if (kind === "gesture") h.controlSurface.hasActivePointerGesture.mockReturnValue(true);
    else {
      h.controlSurface.isContextMenuOpen.mockReturnValue(true);
      h.controlSurface.isInteractiveOverlayAt.mockReturnValue(kind === "menu-button");
    }
    pendingHit.resolve(false);
    await pendingRequest;

    expect(h.windowController.setInteractive.mock.calls).toEqual(kind === "menu-gap" ? [[false]] : [[false], [true]]);
    if (kind !== "gesture") {
      expect(h.controlSurface.syncPointerProtection).toHaveBeenCalledWith({ x: 100, y: 50, cursorInsidePet: kind === "menu-button" });
    }
  });

  it.each(["explicit-command", "detach"] as const)("invalidates an outstanding alpha result on %s", async (kind) => {
    const h = createHarness();
    const pendingHit = deferred<boolean>();
    h.hitTester.isInteractiveAt.mockReturnValueOnce(pendingHit.promise);
    h.runtime.attach();
    const pendingRequest = h.runtime.syncInteractivityFromCursor();
    await flushRequests();

    if (kind === "detach") h.runtime.detach();
    else await h.runtime.dispatch({ type: "set-interactive", interactive: false });
    pendingHit.resolve(true);
    await pendingRequest;

    expect(h.windowController.setInteractive.mock.calls).toEqual([[false]]);
    if (kind === "detach") {
      pointerMove(100);
      expect(h.hitTester.isInteractiveAt).toHaveBeenCalledTimes(1);
    }
  });

  it("blocks a transparent click immediately while an opaque head click still triggers feedback", async () => {
    const h = createHarness();
    h.hitTester.isInteractiveAtSettled.mockImplementation(({ point }) => point.x >= 80);
    const dispatchClick = vi.spyOn(h.runtime, "dispatchClickAtPoint");
    h.runtime.attach();
    await h.runtime.dispatch({ type: "set-interactive", interactive: true });

    h.image.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: 40, clientY: 50 }));
    expect(dispatchClick).not.toHaveBeenCalled();
    expect(h.runtime.getDiagnosticSnapshot().mode).toBe("idle");
    await flushRequests();
    expect(h.windowController.setInteractive.mock.calls).toEqual([[true], [false]]);

    h.image.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: 100, clientY: 50 }));
    expect(dispatchClick).toHaveBeenCalledWith({ x: 100, y: 50 });
    expect(h.runtime.getDiagnosticSnapshot().mode).toBe("feedback-head-pat");
  });

  it("preserves the coordinate-free button activation produced by Enter or Space", () => {
    const h = createHarness();
    const dispatchClick = vi.spyOn(h.runtime, "dispatchClickAtPoint");
    h.runtime.attach();
    const keyboardClick = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      detail: 0,
      clientX: 0,
      clientY: 0,
    });

    h.card.dispatchEvent(keyboardClick);

    expect(h.hitTester.isInteractiveAtSettled).not.toHaveBeenCalled();
    // Centre keyboard feedback within the upper region of the card.
    expect(dispatchClick).toHaveBeenCalledWith({ x: 80, y: 70 });
    expect(h.runtime.getDiagnosticSnapshot().mode).toBe("feedback-head-pat");
  });

  it("still alpha-tests a pointer click at the viewport origin", () => {
    const h = createHarness();
    const dispatchClick = vi.spyOn(h.runtime, "dispatchClickAtPoint");
    h.runtime.attach();

    h.card.dispatchEvent(new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      detail: 1,
      clientX: 0,
      clientY: 0,
    }));

    expect(h.hitTester.isInteractiveAtSettled).toHaveBeenCalled();
    expect(dispatchClick).not.toHaveBeenCalled();
    expect(h.runtime.getDiagnosticSnapshot().mode).toBe("idle");
  });

  it("consumes drag click suppression on a transparent release so the next opaque click works", () => {
    const h = createHarness();
    h.hitTester.isInteractiveAtSettled.mockImplementation(({ point }) => point.x >= 80);
    h.controlSurface.consumeSuppressedClick.mockReturnValueOnce(true);
    const dispatchClick = vi.spyOn(h.runtime, "dispatchClickAtPoint");
    h.runtime.attach();

    h.image.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: 40, clientY: 50 }));
    expect(dispatchClick).not.toHaveBeenCalled();
    expect(h.controlSurface.consumeSuppressedClick).toHaveBeenCalledTimes(1);
    expect(h.runtime.getDiagnosticSnapshot().mode).toBe("idle");

    h.image.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: 100, clientY: 50 }));
    expect(h.controlSurface.consumeSuppressedClick).toHaveBeenCalledTimes(2);
    expect(h.runtime.getDiagnosticSnapshot().mode).toBe("feedback-head-pat");
  });

  it.each(["mousedown", "contextmenu"])("guards %s in capture before a transparent point can start a control gesture", (eventName) => {
    const h = createHarness();
    h.hitTester.isInteractiveAtSettled.mockImplementation(({ point }) => point.x >= 80);
    const controlHandler = vi.fn();
    // A pre-existing bubble listener reproduces the control surface ordering.
    h.card.addEventListener(eventName, controlHandler);
    h.runtime.attach();
    const transparentEvent = new MouseEvent(eventName, { bubbles: true, cancelable: true, clientX: 40, clientY: 50 });

    h.image.dispatchEvent(transparentEvent);
    expect(transparentEvent.defaultPrevented).toBe(true);
    expect(controlHandler).not.toHaveBeenCalled();
    expect(h.controlSurface.consumeSuppressedClick).not.toHaveBeenCalled();

    const opaqueEvent = new MouseEvent(eventName, { bubbles: true, cancelable: true, clientX: 100, clientY: 50 });
    h.image.dispatchEvent(opaqueEvent);
    expect(opaqueEvent.defaultPrevented).toBe(false);
    expect(controlHandler).toHaveBeenCalledTimes(1);
    expect(h.controlSurface.consumeSuppressedClick).not.toHaveBeenCalled();
  });

  it.each(["gesture", "resize"] as const)("preserves the active %s control route even over transparent pixels", (kind) => {
    const h = createHarness();
    if (kind === "gesture") h.controlSurface.hasActivePointerGesture.mockReturnValue(true);
    else h.controlSurface.isResizeEditing.mockReturnValue(true);
    const controlHandler = vi.fn();
    h.card.addEventListener("mousedown", controlHandler);
    h.runtime.attach();

    h.image.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientX: 40, clientY: 50 }));
    expect(controlHandler).toHaveBeenCalledTimes(1);
    expect(h.hitTester.isInteractiveAtSettled).not.toHaveBeenCalled();
  });

  it("passes the active action visual and its distinct alpha source instead of the slot fallback", async () => {
    const model = createDesktopPetActionEditorModel({ appearanceSources: {}, actionGroupSettings: {} });
    const group = model.actionGroups.find((candidate) => candidate.id === "expression-happy")!;
    const resolvedVisual = {
      assetKey: "custom-happy",
      src: "asset://local/happy-display.webp",
      hitTestSrc: "asset://local/happy-alpha.png",
    };
    const h = createHarness({ actionGroups: [{ ...group, resolvedVisual }] });
    await h.runtime.dispatch({ type: "play-action-group", actionToken: "expression-happy", actionGroupId: "expression-happy" });
    await h.runtime.syncInteractivityFromCursor();

    const args = h.hitTester.isInteractiveAt.mock.lastCall![0];
    expect(args.snapshot).toEqual({ slot: "expression-happy", ...resolvedVisual });
    expect(args.image?.getAttribute("src")).toBe(resolvedVisual.src);
    expect(args.snapshot?.src).not.toBe("/base-happy.png");
  });

  it("discards alpha from a previous material when the same action draws a new material", async () => {
    const model = createDesktopPetActionEditorModel({
      appearanceSources: {},
      actionGroupSettings: {},
      actionGroupMaterialPools: [{
        actionGroupId: "expression-happy",
        coverAssetRef: { type: "user", assetId: "user:a" },
        materialRefs: ["user:a", "user:b"].map((assetId) => ({ assetRef: { type: "user" as const, assetId }, enabled: true })),
        resolvedMaterialSources: { "user:a": "asset://local/a.webp", "user:b": "asset://local/b.webp" },
      }],
    });
    const h = createHarness({ actionGroups: model.actionGroups });
    await h.runtime.dispatch({ type: "play-action-group", actionToken: "expression-happy", actionGroupId: "expression-happy" });
    const oldHit = deferred<boolean>();
    h.hitTester.isInteractiveAt.mockReturnValueOnce(oldHit.promise);
    const oldRequest = h.runtime.syncInteractivityFromCursor();
    await flushRequests();
    const previous = h.hitTester.isInteractiveAt.mock.calls[0][0].snapshot;

    await h.runtime.dispatch({ type: "play-action-group", actionToken: "expression-happy", actionGroupId: "expression-happy" });
    oldHit.resolve(true);
    await oldRequest;
    await flushRequests();

    const latest = h.hitTester.isInteractiveAt.mock.lastCall![0].snapshot;
    expect(latest?.assetKey).not.toBe(previous?.assetKey);
    expect(latest?.src).not.toBe(previous?.src);
    expect(latest?.hitTestSrc).toBe(latest?.src);
    expect(h.windowController.setInteractive.mock.calls).toEqual([[false]]);
  });

  it("marks a flip as transitioning and uses the settled back-face image afterwards", async () => {
    const h = createHarness();
    await h.runtime.dispatch({ type: "toggle-working" });
    await h.runtime.syncInteractivityFromCursor();
    const duringFlip = h.hitTester.isInteractiveAt.mock.lastCall![0];
    expect(duringFlip.transitioning).toBe(true);
    expect(duringFlip.snapshot?.src).toBe("/working.png");

    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
    await h.runtime.syncInteractivityFromCursor();
    const settled = h.hitTester.isInteractiveAt.mock.lastCall![0];
    expect(settled.transitioning).toBe(false);
    expect(settled.image).toBe(h.backImage);
    expect(settled.image?.getAttribute("src")).toBe("/working.png");
    expect(settled.snapshot).toMatchObject({ assetKey: "working", src: "/working.png", hitTestSrc: "/working.png" });
  });

  it("invalidates cached failures and old results when appearance changes", async () => {
    const h = createHarness();
    const oldHit = deferred<boolean>();
    h.hitTester.isInteractiveAt.mockReturnValueOnce(oldHit.promise);
    const oldRequest = h.runtime.syncInteractivityFromCursor();
    await flushRequests();

    await h.runtime.dispatch({ type: "update-appearance", appearance: createAppearance("asset://local/replaced.png") });
    expect(h.hitTester.invalidate).toHaveBeenCalledWith("appearance");
    oldHit.resolve(true);
    await oldRequest;
    expect(h.windowController.setInteractive.mock.calls).toEqual([[false]]);

    await h.runtime.syncInteractivityFromCursor();
    expect(h.hitTester.isInteractiveAt.mock.lastCall![0].snapshot?.src).toBe("asset://local/replaced.png");
    expect(h.windowController.setInteractive.mock.calls).toEqual([[false]]);
  });

  it("releases stale interactivity while a new raster decodes, then enables its opaque point", async () => {
    const h = createHarness();
    await h.runtime.dispatch({ type: "set-interactive", interactive: true });
    const pendingHit = deferred<boolean>();
    h.hitTester.isInteractiveAt.mockReturnValueOnce(pendingHit.promise);
    const pendingRequest = h.runtime.syncInteractivityFromCursor();
    await flushRequests();

    expect(h.windowController.setInteractive.mock.calls).toEqual([[true], [false]]);
    pendingHit.resolve(true);
    await pendingRequest;
    expect(h.windowController.setInteractive.mock.calls).toEqual([[true], [false], [true]]);
  });

  it.each(["overlay", "resize"] as const)("keeps the %s independently interactive while the pet raster is pending", async (kind) => {
    const h = createHarness();
    if (kind === "overlay") h.controlSurface.isInteractiveOverlayAt.mockReturnValue(true);
    else h.controlSurface.isResizeEditing.mockReturnValue(true);
    const pendingHit = deferred<boolean>();
    h.hitTester.isInteractiveAt.mockReturnValueOnce(pendingHit.promise);
    const pendingRequest = h.runtime.syncInteractivityFromCursor();
    await flushRequests();

    expect(h.windowController.setInteractive.mock.calls).toEqual([[true]]);
    pendingHit.resolve(false);
    await pendingRequest;
    expect(h.windowController.setInteractive.mock.calls).toEqual([[true]]);
    if (kind === "resize") {
      expect(h.controlSurface.isResizeInteractiveAt).toHaveBeenCalledWith({ x: 100, y: 50, cursorInsidePet: false });
    }
  });
});
