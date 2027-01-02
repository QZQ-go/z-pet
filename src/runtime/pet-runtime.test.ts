// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDesktopPetActionEditorModel } from "../suite/pet-action-editor-model";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import type { PetHitTester } from "./pet-hit-test";
import { createPetImageManager } from "../asset-store/pet-image-manager";
import { createPetRuntime } from "./pet-runtime";
import * as clipResolver from "./pet-clip-resolver";
import * as clipPlayer from "./pet-clip-player";
import { createPetChatFeedbackPresentation } from "../chat/pet-chat-feedback-presentation";
import { createPetChatCompanionRuntimeBridge } from "../chat/pet-chat-companion-stage-runtime-bridge";
import type { AiChatEvent } from "../ai/ai-chat-events";
import {
  createAiChatPresenceFeedbackRouterState,
  routeAiChatPresenceFeedbackEvent,
  type AiChatPresenceFeedbackSignal,
} from "../chat/pet-chat-presence-feedback-router";
import {
  createPetPerformanceProfile,
  DEFAULT_PET_PERFORMANCE_PROFILE,
  type PetPerformanceProfile,
} from "./pet-performance-profile";
import {
  PET_FEEDBACK_DURATION_MS,
  PET_PRESENCE_LEASE_TIMEOUT_MS,
  PET_PRESENCE_HEARTBEAT_INTERVAL_MS,
  PET_FLIP_TO_IDLE_CLASS,
  PET_FLIP_TO_WORKING_CLASS,
  PET_FLIP_TRANSITION_CLASS,
  PET_FLIP_TRANSITION_MS,
  PET_IDLE_REST_DELAY_JITTER_MS,
  PET_IDLE_REST_DELAY_MS,
  PET_REST_DURATION_JITTER_MS,
  PET_REST_DURATION_MS,
  type PetRuntimeActionGroup,
  type PetRuntimeAnimationProjection,
  type PetRuntimeCommand,
  type PetRuntimeSnapshot,
  type PetRuntimePlaybackEvent,
  type PetRuntimeTriggerBindings,
} from "./pet-runtime-contract";
import { createPetState } from "./pet-state";
import type { PetWindowController, PhysicalPoint } from "../shell/pet-window";

function createTestTriggerBindings(
  overrides: Partial<PetRuntimeTriggerBindings> = {},
): PetRuntimeTriggerBindings {
  return {
    "pet-click.head": {
      actionGroupId: "feedback-head-pat",
      actionToken: "feedback-head-pat",
    },
    "pet-click.body": {
      actionGroupId: "feedback-shy",
      actionToken: "feedback-shy",
    },
    "context-menu.feedback": {
      actionGroupId: "feedback-phone-call",
      actionToken: "feedback-phone-call",
    },
    "scheduler.free-activity": {
      actionGroupId: "",
      actionToken: "free-activity",
    },
    "ai.action.expression": {
      actionGroupId: "expression",
      actionToken: "expression",
    },
    "ai.action.expression-singing": {
      actionGroupId: "expression-singing",
      actionToken: "expression-singing",
    },
    "ai.action.expression-crying": {
      actionGroupId: "expression-crying",
      actionToken: "expression-crying",
    },
    "ai.action.expression-angry": {
      actionGroupId: "expression-angry",
      actionToken: "expression-angry",
    },
    "ai.action.expression-happy": {
      actionGroupId: "expression-happy",
      actionToken: "expression-happy",
    },
    "ai.action.expression-sleepy": {
      actionGroupId: "expression-sleepy",
      actionToken: "expression-sleepy",
    },
    "ai.action.expression-smug": {
      actionGroupId: "expression-smug",
      actionToken: "expression-smug",
    },
    "ai.action.expression-confused": {
      actionGroupId: "expression-confused",
      actionToken: "expression-confused",
    },
    "ai.expression.happy": {
      actionGroupId: "expression-happy",
      actionToken: "expression-happy",
    },
    "ai.expression.shy": {
      actionGroupId: "feedback-shy",
      actionToken: "feedback-shy",
    },
    "ai.presence.thinking": {
      actionGroupId: "feedback-thinking",
      actionToken: "feedback-thinking",
    },
    ...overrides,
  };
}

function createWindowControllerSpy(): Pick<
  PetWindowController,
  | "setInteractive"
  | "getCursorPosition"
  | "getWindowOuterPosition"
  | "getScaleFactor"
> & {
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
      "free-activity": true,
      "feedback-head-pat": true,
      "feedback-shy": true,
      "feedback-phone-call": true,
      "feedback-thinking": true,
    },
    async isInteractiveAt({ mode }): Promise<boolean> {
      this.calls.push(mode);
      return this.responses[mode];
    },
  };
}

function createTestAppearance() {
  return createDefaultPetAppearanceConfig({
    idle: "/idle.png",
    working: "/working.png",
    "free-activity": "/free-activity.webp",
    "feedback-head-pat": "/feedback-head-pat.webp",
    "feedback-shy": "/feedback-shy.webp",
    "feedback-phone-call": "/feedback-phone-call.webp",
    expression: "/expression.webp",
    "expression-singing": "/expression-singing.webp",
    "expression-crying": "/expression-crying.webp",
    "expression-angry": "/expression-angry.webp",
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

  const stage = document.body.querySelector<HTMLElement>(".pet-stage");
  const card = document.body.querySelector<HTMLElement>(".pet-card");
  const image = document.body.querySelector<HTMLImageElement>(
    ".pet-card__image--front",
  );
  const frontFace = document.body.querySelector<HTMLElement>(
    ".pet-card__face--front",
  );
  const backFace = document.body.querySelector<HTMLElement>(
    ".pet-card__face--back",
  );

  if (!stage || !card || !image || !frontFace || !backFace) {
    throw new Error("Failed to create runtime harness");
  }

  vi.spyOn(card, "getBoundingClientRect").mockReturnValue({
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
    isInteractiveOverlayAt: vi.fn((_point: { x: number; y: number }) => false),
    sampleHoverQuickActions: vi.fn(),
    cancelHoverQuickActions: vi.fn(),
    disposeHoverQuickActions: vi.fn(),
    canShowHoverQuickActions: vi.fn(() => true),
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

function createRuntimeFreeActivityGroups({
  id = "user-free-activity",
  selectedAppliedActionId = "soft-breath",
  durationMs = 7_000,
  imageSrc = "data:image/png;base64,user-free-activity",
}: {
  id?: string;
  selectedAppliedActionId?: string;
  durationMs?: number;
  imageSrc?: string;
} = {}) {
  return createDesktopPetActionEditorModel({
    appearanceSources: {},
    actionGroupSettings: {},
    createdActionGroups: [
      {
        id,
        name: "自定义摸鱼",
        stateGroupId: "free-activity",
        visualSlot: "free-activity",
        imageSrc,
        durationMs,
        selectedAppliedActionId,
      },
    ],
  }).actionGroups.filter(
    (group) => group.summary.stateGroupId === "free-activity",
  );
}

function createDistinctRuntimeFreeActivityGroups() {
  return createDesktopPetActionEditorModel({
    appearanceSources: {},
    actionGroupSettings: {},
    createdActionGroups: [
      {
        id: "user-free-activity-first",
        name: "自由动作甲",
        stateGroupId: "free-activity",
        visualSlot: "free-activity",
        imageSrc: "data:image/png;base64,free-activity-first",
        durationMs: 7_000,
        selectedAppliedActionId: "expression-angry-pop",
      },
      {
        id: "user-free-activity-second",
        name: "自由动作乙",
        stateGroupId: "free-activity",
        visualSlot: "free-activity",
        imageSrc: "data:image/png;base64,free-activity-second",
        durationMs: 11_000,
        selectedAppliedActionId: "sleepy-float",
      },
    ],
  }).actionGroups.filter((group) => group.summary.stateGroupId === "free-activity");
}

// 运行时契约测试不覆盖待机呼吸动画；关闭 idleAnimation 可以避免
// vitest 3 默认 fake requestAnimationFrame 后，推进假时间时逐帧执行
// 60fps 动画循环，把每个测试拖到秒级（慢速 CI runner 上会超过 5s 超时）。
const RUNTIME_TEST_PERFORMANCE_PROFILE: PetPerformanceProfile = {
  ...DEFAULT_PET_PERFORMANCE_PROFILE,
  idleAnimation: {
    ...DEFAULT_PET_PERFORMANCE_PROFILE.idleAnimation,
    enabled: false,
  },
};

describe("pet-runtime", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  function activityGroup(id: string, ids: string[], clipEnabled?: boolean): PetRuntimeActionGroup {
    const materials = ids.map((materialId) => ({
      id: materialId, src: `/${materialId}.webp`, enabled: true, isLegacySingleMaterial: false,
      ...(clipEnabled !== undefined && materialId === "A"
        ? { clipRef: { id: "stretch", enabled: clipEnabled } } : {}),
    }));
    return {
      suiteId: "suite", id, slot: "free-activity",
      editable: { durationMs: 1_000, selectedAppliedActionId: null },
      summary: { stateGroupId: "free-activity", selectedTemplateFailureReason: null, runtimeSelectedAppliedActionId: null },
      materialPool: {
        actionGroupId: id, coverMaterial: materials[0], materials, enabledMaterials: materials,
        usesLegacySingleMaterial: false,
      },
    };
  }

  function mountActivityGroups(groups: PetRuntimeActionGroup[]) {
    const runtime = createPetRuntime({
      ...createRuntimeHarness(),
      appearance: createTestAppearance(),
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      actionGroups: groups,
      freeActivityActionGroups: groups,
      schedulerConfig: { freeActivityDelayMs: 1_000, freeActivityDelayJitterMs: 0 },
      random: () => 0.5,
    });
    runtime.attach();
    return runtime;
  }

  it("uses one group and one material draw across 30 automatic activities without a clip", () => {
    function draw() {
      const runtime = mountActivityGroups([
        activityGroup("G", ["A", "B", "C", "D", "E"]),
        ...["H", "I", "J", "K", "L"].map(id => activityGroup(id, ["A"])),
      ]);
      const sequence = Array.from({ length: 30 }, () => {
        vi.advanceTimersByTime(1_000);
        const { selection, backSrc } = runtime.getAnimationProjection();
        expect(selection?.source).toBe("automatic");
        const { actionGroupId, materialId, kind } = selection!;
        expect(backSrc).toBe(`/${materialId}.webp`);
        expect(kind).toBe("static");
        vi.advanceTimersByTime(1_000);
        expect(runtime.getAnimationProjection().selection).toBeUndefined();
        return { actionGroupId, materialId };
      });
      runtime.detach();
      return sequence;
    }
    const baseline = draw();
    expect(baseline.filter(row => row.actionGroupId === "G").map(row => row.materialId).sort())
      .toEqual(["A", "B", "C", "D", "E"]);
    expect(draw()).toEqual(baseline);
  });

  it("keeps immediate activities static and rejects a stale preview pin without interrupting them", async () => {
    const runtime = mountActivityGroups([activityGroup("G", ["A"])]);
    await runtime.dispatch({ type: "request-free-activity" });
    const current = runtime.getAnimationProjection();
    expect(current.selection).toMatchObject({
      suiteId: "suite", actionGroupId: "G", materialId: "A", source: "immediate",
      kind: "static", reason: "unbound",
    });
    expect(await runtime.dispatch({
      type: "play-action-group", actionToken: "free-activity", actionGroupId: "G", materialId: "missing",
      previewPlaybackMode: "once", presenceLeaseId: "preview",
    })).toMatchObject({ status: "ignored", reason: "unavailable-material" });
    expect(runtime.getAnimationProjection()).toEqual(current);
    vi.advanceTimersByTime(2_000);
    expect(runtime.getAnimationProjection().selection).toMatchObject({ source: "automatic", kind: "static" });
    runtime.detach();
  });

  function mountHoverRuntime(prepare = vi.fn(async () => true)) {
    const harness = createRuntimeHarness();
    const pose: PetRuntimeActionGroup = {
      id: "wave",
      slot: "feedback-shy",
      editable: { durationMs: 500, selectedAppliedActionId: "smug-tilt" },
      summary: { runtimeSelectedAppliedActionId: "smug-tilt" },
      materialPool: {
        actionGroupId: "wave",
        usesLegacySingleMaterial: false,
        coverMaterial: null,
        materials: [],
        enabledMaterials: ["a", "b"].map(id => ({
          id, src: "/" + id + ".png", enabled: true, isLegacySingleMaterial: false,
        })),
      },
    };
    const groups = createRuntimeFreeActivityGroups();
    const runtime = createPetRuntime({
      ...harness,
      enableHover: true,
      hitTester: { ...harness.hitTester, prepare },
      appearance: createTestAppearance(),
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      actionGroups: [pose, ...groups],
      freeActivityActionGroups: groups,
      triggerBindings: createTestTriggerBindings({
        "pet-hover": { actionToken: "feedback-shy", actionGroupId: pose.id },
      }),
      schedulerConfig: { freeActivityDelayMs: 1_000, freeActivityDelayJitterMs: 0 },
      random: () => 0,
    });
    runtime.attach();
    const sample = async (inside = true, x = 70) => {
      harness.hitTester.responses.idle = inside;
      await runtime.syncInteractivityFromCursor({ x, y: 88 });
    };
    const current = () => harness.card.querySelector<HTMLImageElement>(".pet-hover-image");
    return { ...harness, runtime, sample, current, prepare, pose };
  }

  it("holds one hover material without flipping or stealing the idle timer, then draws the next", async () => {
    const { runtime, sample, current, prepare, stage, card, windowController } = mountHoverRuntime();
    await sample();
    await vi.advanceTimersByTimeAsync(119);
    expect(prepare).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(current()?.getAttribute("src")).toBe("/b.png");
    expect(stage.dataset.petPlaybackMode).toBe("loop");
    expect(card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(false);
    await sample();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(runtime.getDiagnosticSnapshot().mode).toBe("idle");
    expect(prepare).toHaveBeenCalledOnce();
    await sample(false, 210);
    expect(windowController.setInteractiveCalls.slice(-1)).toEqual([false]);
    vi.advanceTimersByTime(149);
    expect(stage.dataset.petHover).toBe("pose");
    vi.advanceTimersByTime(1);
    expect(stage.dataset.petHover).toBe("leaving");
    vi.advanceTimersByTime(150);
    expect(current()).toBeNull();
    expect(stage.dataset.petPlaybackMode).toBeUndefined();
    await sample();
    await vi.advanceTimersByTimeAsync(120);
    expect(current()?.getAttribute("src")).toBe("/a.png");
    await sample(false, 220);
    await vi.advanceTimersByTimeAsync(1_150);
    expect(runtime.getDiagnosticSnapshot().mode).toBe("free-activity");
    runtime.detach();
  });

  it("feeds quick actions from the same pixel-hit sample used by the pet hover", async () => {
    const harness = mountHoverRuntime();
    harness.hitTester.responses.idle = true;
    harness.controlSurface.sampleHoverQuickActions.mockClear();
    await harness.runtime.syncInteractivityFromCursor({ x: 74, y: 92 });

    expect(harness.controlSurface.sampleHoverQuickActions).toHaveBeenLastCalledWith({
      x: 74, y: 92, insidePet: true, eligible: true,
    });
    await vi.advanceTimersByTimeAsync(120);
    expect(harness.current()?.getAttribute('src')).toBe('/b.png');
    expect(harness.controlSurface.sampleHoverQuickActions).toHaveBeenCalledTimes(1);
    harness.runtime.detach();
    expect(harness.controlSurface.disposeHoverQuickActions).toHaveBeenCalledOnce();
  });

  it("resamples the stationary pointer for the meeting keyboard while keeping poses and activities paused", async () => {
    const { runtime, controlSurface, hitTester, windowController, current, prepare, sample } = mountHoverRuntime();
    const speech = { type: "begin-speech-playback", playbackId: "meeting" } as const;
    const point = { x: 74, y: 92 };
    windowController.cursorPosition = point;
    hitTester.responses.idle = true;
    try {
      await runtime.dispatch(speech);
      await runtime.dispatch({ type: "refresh-interactivity" });
      expect(controlSurface.sampleHoverQuickActions).toHaveBeenLastCalledWith({ ...point, insidePet: true, eligible: false });

      await runtime.dispatch({ ...speech, allowQuickActions: true });
      await runtime.dispatch({ type: "refresh-interactivity" });
      expect(controlSurface.sampleHoverQuickActions).toHaveBeenLastCalledWith({ ...point, insidePet: true, eligible: true });
      // Even movement large enough to rearm a normal hover must leave the pose alone.
      await sample(true, 90);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(prepare).not.toHaveBeenCalled();
      expect(current()).toBeNull();
      expect(runtime.getDiagnosticSnapshot().mode).toBe("idle");
      expect(await runtime.dispatch({ type: "request-free-activity" })).toMatchObject({ status: "ignored" });

      await runtime.dispatch({ ...speech, allowQuickActions: false });
      await runtime.dispatch({ type: "refresh-interactivity" });
      expect(controlSurface.sampleHoverQuickActions).toHaveBeenLastCalledWith({ ...point, insidePet: true, eligible: false });
      await runtime.dispatch({ type: "end-speech-playback", playbackId: speech.playbackId });
      await sample(true, 90);
      await vi.advanceTimersByTimeAsync(120);
      expect(current()).not.toBeNull();
    } finally {
      runtime.detach();
    }
  });

  it("falls back to the preview pointer until it leaves the browser viewport", async () => {
    const { runtime, controlSurface, hitTester, windowController } = mountHoverRuntime();
    windowController.cursorPosition = null;
    hitTester.responses.idle = true;
    try {
      window.dispatchEvent(new MouseEvent("pointermove", { clientX: 72, clientY: 96 }));
      await runtime.dispatch({ type: "begin-speech-playback", playbackId: "meeting", allowQuickActions: true });
      await runtime.dispatch({ type: "refresh-interactivity" });
      expect(controlSurface.sampleHoverQuickActions).toHaveBeenLastCalledWith({ x: 72, y: 96, insidePet: true, eligible: true });
      document.dispatchEvent(new MouseEvent("pointerleave"));
      controlSurface.sampleHoverQuickActions.mockClear();
      await runtime.dispatch({ type: "refresh-interactivity" });
      expect(controlSurface.sampleHoverQuickActions).not.toHaveBeenCalled();
    } finally {
      runtime.detach();
    }
  });

  it("keeps menu, resize and ordinary speech guards when the meeting allows quick actions", async () => {
    const { runtime, sample, controlSurface } = mountHoverRuntime();
    const { sampleHoverQuickActions, isContextMenuOpen, isResizeEditing } = controlSurface;
    try {
      await runtime.dispatch({ type: "begin-speech-playback", playbackId: "meeting", allowQuickActions: true });
      for (const guard of [isContextMenuOpen, isResizeEditing]) {
        guard.mockReturnValue(true);
        await sample();
        expect(sampleHoverQuickActions).toHaveBeenLastCalledWith(expect.objectContaining({ eligible: false }));
        guard.mockReturnValue(false);
      }
      await sample();
      expect(sampleHoverQuickActions).toHaveBeenLastCalledWith(expect.objectContaining({ eligible: true }));
      await runtime.dispatch({ type: "begin-speech-playback", playbackId: "real-reply" });
      await runtime.dispatch({ type: "end-speech-playback", playbackId: "meeting" });
      await sample();
      expect(sampleHoverQuickActions).toHaveBeenLastCalledWith(expect.objectContaining({ eligible: false }));
    } finally {
      runtime.detach();
    }
  });

  it("leaves unconfigured pets on their own image and yields immediately to clicks", async () => {
    const { runtime, sample, stage, prepare, image } = mountHoverRuntime();
    await runtime.dispatch({ type: "update-trigger-bindings", triggerBindings: createTestTriggerBindings() });
    await sample();
    await vi.advanceTimersByTimeAsync(120);
    expect(stage.dataset.petHover).toBe("left");
    expect(image.getAttribute("src")).toBe("/idle.png");
    expect(prepare).not.toHaveBeenCalled();
    await runtime.dispatchClickAtPoint({ x: 70, y: 46 });
    expect(stage.dataset.petHover).toBeUndefined();
    expect(runtime.getDiagnosticSnapshot().mode).toBe("feedback-head-pat");
    await sample(true, 110);
    await vi.advanceTimersByTimeAsync(900);
    expect(stage.dataset.petHover).toBeUndefined();
    runtime.detach();
  });

  it("uses the slot snapshot for a single legacy image and falls back on mask failure", async () => {
    const { runtime, sample, stage, prepare, pose } = mountHoverRuntime(vi.fn(async () => false));
    pose.materialPool.usesLegacySingleMaterial = true;
    await sample(true, 98);
    await vi.advanceTimersByTimeAsync(120);
    expect(prepare).toHaveBeenCalledWith(expect.objectContaining({ src: "/feedback-shy.webp" }));
    expect(stage.dataset.petHover).toBe("right");
    runtime.setRenderingActive(false);
    expect(stage.dataset.petHover).toBeUndefined();
    runtime.detach();
  });

  it("keeps a once template on the idle breathing layer and releases the pose on drag", async () => {
    const { runtime, sample, stage, image, current, pose } = mountHoverRuntime();
    pose.summary.runtimeSelectedAppliedActionId = "expression-pop";
    await sample();
    await vi.advanceTimersByTimeAsync(120);
    expect(current()).toBe(image.nextElementSibling);
    expect(current()?.getAttribute("src")).toBe("/b.png");
    expect(stage.dataset.petPlaybackMode).toBeUndefined();
    await runtime.dispatch({ type: "interrupt-rest-cycle" });
    expect(current()).toBeNull();
    runtime.detach();
  });

  it("cannot swap in a late hover image between mouse-down and click", async () => {
    let resolve!: (value: boolean) => void;
    const pending = new Promise<boolean>(done => { resolve = done; });
    const { runtime, sample, card, current, prepare } = mountHoverRuntime(vi.fn(() => pending));
    await sample();
    await vi.advanceTimersByTimeAsync(120);
    expect(prepare).toHaveBeenCalledOnce();
    const point = { clientX: 70, clientY: 48, detail: 1 };
    card.dispatchEvent(new MouseEvent("mousedown", point));
    resolve(true);
    await vi.advanceTimersByTimeAsync(50);
    expect(current()).toBeNull();
    card.dispatchEvent(new MouseEvent("click", point));
    expect(runtime.getDiagnosticSnapshot().mode).toBe("feedback-head-pat");
    runtime.detach();
  });

  it("ignores overlays, gestures and speaking idle, and cancels a late preload on takeover", async () => {
    let resolve!: (value: boolean) => void;
    const pending = new Promise<boolean>(done => { resolve = done; });
    const { runtime, sample, controlSurface, current, prepare } = mountHoverRuntime(vi.fn(() => pending));
    controlSurface.isInteractiveOverlayAt.mockReturnValue(true);
    await sample();
    await vi.advanceTimersByTimeAsync(150);
    controlSurface.isInteractiveOverlayAt.mockReturnValue(false);
    await sample(true, 94);
    controlSurface.hasActivePointerGesture.mockReturnValue(true);
    await vi.advanceTimersByTimeAsync(150);
    controlSurface.hasActivePointerGesture.mockReturnValue(false);
    await runtime.dispatch({ type: "begin-speech-playback", playbackId: "r" });
    await sample(true, 75);
    await vi.advanceTimersByTimeAsync(150);
    expect(prepare).not.toHaveBeenCalled();
    await runtime.dispatch({ type: "end-speech-playback", playbackId: "r" });
    await sample();
    await vi.advanceTimersByTimeAsync(120);
    expect(prepare).toHaveBeenCalledOnce();
    await runtime.dispatch({ type: "open-context-menu-pose" });
    resolve(true);
    await vi.advanceTimersByTimeAsync(700);
    expect(current()).toBeNull();
    expect(runtime.getDiagnosticSnapshot().mode).toBe("feedback-phone-call");
    runtime.detach();
  });

  function mountClipRuntime(kind: "idle" | "flip" = "idle", durationMs = 1000, random = () => 0.5) {
    const harness = createRuntimeHarness();
    const groups = [activityGroup("break", ["A"], true)];
    groups[0].editable.durationMs = durationMs;
    const events: PetRuntimePlaybackEvent[] = [];
    const cancel = vi.fn();
    const end: ((reason: "ended" | "failed") => void)[] = [];
    const play = vi.fn(() => new Promise<"ended" | "failed">(resolve => { end.push(resolve); }));
    const prepare = vi.spyOn(clipPlayer, "prepareClip").mockImplementation(async (_clip, _canvas, signal, frame) => {
      signal.addEventListener("abort", cancel, {once: true});
      frame(new Uint8Array([255]), 0);
      return { startAtMs: 0, start: play, seek: vi.fn(), pause: vi.fn(), resume: vi.fn() };
    });
    const resolution = {
      ok: true as const, entryIdleMatch: false, description: {
        kind, width: 13, height: 15, fps: 24, frameCount: 7, pageCount: 2, columns: 3, rows: 2,
        alignment: {centerX: 6.5, baselineY: 14, scale: 1},
        readPage: async () => new Blob(), decodePage: vi.fn(),
      },
    };
    const resolveClip = vi.spyOn(clipResolver, "resolveClip").mockResolvedValue(resolution);
    const clipSource = { idleSrc: "/idle.png", revision: "1", suiteId: "suite", bindings: [], clips: [] };
    const schedulerConfig = { freeActivityDelayMs: 1_000, freeActivityDelayJitterMs: 0 };
    const snapshot: PetRuntimeSnapshot = {
      generation: 1, schedulerConfig, clipSource,
      restDurationOverrides: {}, feedbackDurationOverrides: {}, selectedAppliedActionIds: {}, templateDefinitions: [],
      triggerBindings: createTestTriggerBindings(), capabilityDiagnostics: [], actionGroups: groups,
      freeActivityActionGroups: groups, availableActionGroupModes: ["free-activity", "idle"],
      availableActionCapabilities: [], dividerPercent: 50, appearance: createTestAppearance(),
    };
    const runtime = createPetRuntime({
      ...harness, ...snapshot,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      random, onPlaybackEvent: event => { events.push(event); },
    });
    const listen = vi.spyOn(harness.card, "addEventListener");
    runtime.attach();
    const click = listen.mock.calls.find(([type]) => type === "click")?.[1] as (event: MouseEvent) => void;
    listen.mockRestore();
    return { ...harness, runtime, prepare, play, end, cancel, snapshot, events, clipSource, resolveClip, resolution, click,
      dispose() { runtime.detach(); prepare.mockRestore(); resolveClip.mockRestore(); },
    };
  }

  it("lets the drawn material play on its own clock without a second pool or immediate-request playback", async () => {
    const h = mountClipRuntime();
    try {
      const immediate = await h.runtime.dispatch({type: "request-free-activity"});
      expect(immediate.actionGroupId).toBe("break");
      expect(h.prepare).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(2000);
      expect(h.play).toHaveBeenCalledOnce();
      expect(h.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(false);
      expect(h.stage.querySelector(".pet-clip")).not.toBeNull();
      expect(h.stage.dataset.petPlaybackMode).toBeUndefined();
      await vi.advanceTimersByTimeAsync(5_200);
      expect(h.stage.querySelector(".pet-clip")).not.toBeNull();
      h.end[0]("ended");
      await vi.advanceTimersByTimeAsync(0);
      expect(h.stage.querySelector(".pet-clip")).toBeNull();
      expect(h.stage.classList.contains("pet--idle")).toBe(true);
      expect(h.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(false);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(h.play).toHaveBeenCalledTimes(2);
      h.end[1]("failed");
      await vi.advanceTimersByTimeAsync(0);
      expect(h.stage.classList.contains("pet--idle")).toBe(true);
      expect(h.stage.querySelector(".pet-clip")).not.toBeNull();
      expect(h.events[h.events.length - 1]).toMatchObject({type: "finished", outcome: "failed"});
      await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
      expect(h.stage.querySelector(".pet-clip")).toBeNull();
    } finally { h.dispose(); }
  });

  it.each(["automatic", "preview"])("settles a matching idle pose for %s and flips only the last frame away", async source => {
    const h = mountClipRuntime("flip");
    try {
      h.resolution.entryIdleMatch = true;
      Object.defineProperties(h.image, {complete: {value: true}, naturalWidth: {value: 13}});
      h.runtime.setPerformanceProfile(DEFAULT_PET_PERFORMANCE_PROFILE);
      const frame = document.createElement("div");
      frame.className = "pet-motion-frame";
      frame.style.transform = "translateY(-1px)";
      h.image.before(frame);
      frame.append(h.image);
      const animate = vi.fn(() => ({finished: Promise.resolve(), cancel: vi.fn()} as unknown as Animation));
      frame.animate = animate;
      if (source === "preview") await h.runtime.dispatch({
        type: "play-action-group", actionToken: "free-activity", actionGroupId: "break", materialId: "A",
        previewPlaybackMode: "once", previewPresentation: "clip",
      });
      await vi.advanceTimersByTimeAsync(source === "automatic" ? 1000 : 0);
      expect(animate).toHaveBeenCalledOnce();
      expect(h.stage.dataset.petIdleMotion).toBeUndefined();
      expect(h.events[1]).toMatchObject({
        type: "visible", presentation: "clip", selection: {source}, durationMs: 7 * 1000 / 24,
      });
      expect(h.frontFace.querySelector(".pet-clip")?.getAttribute("data-frame")).toBe("0");
      expect(h.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(false);
      h.prepare.mock.calls[0][3](new Uint8Array([1]), 6);
      h.end[0]("ended");
      await vi.advanceTimersByTimeAsync(0);
      expect(h.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(true);
      expect(h.frontFace.querySelector(".pet-clip")?.getAttribute("data-frame")).toBe("6");
      await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
      expect(h.stage.querySelector(".pet-clip")).toBeNull();
      expect(h.stage.dataset.petIdleMotion).toBe("active");
    } finally { h.dispose(); }
  });

  it.each(["changed", "unloaded"])("keeps the entry flip when the visible idle image is %s", async problem => {
    const h = mountClipRuntime("flip");
    try {
      h.resolution.entryIdleMatch = true;
      if (problem === "changed") {
        h.image.src = "/other.png";
        Object.defineProperties(h.image, {complete: {value: true}, naturalWidth: {value: 13}});
      }
      await vi.advanceTimersByTimeAsync(1000);
      expect(h.backFace.querySelector(".pet-clip")).not.toBeNull();
      expect(h.play).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
      expect(h.play).toHaveBeenCalledOnce();
    } finally { h.dispose(); }
  });

  it.each([100, 30_000])("directly flips in and out of the prepared canvas with a %i ms group", async duration => {
    const h = mountClipRuntime("flip", duration);
    try {
      await vi.advanceTimersByTimeAsync(1000);
      expect(h.events).toMatchObject([{type: "started", playbackId: 1}]);
      expect(h.backFace.querySelector(".pet-clip")?.getAttribute("data-frame")).toBe("0");
      expect(h.play).not.toHaveBeenCalled();
      expect(h.stage.querySelector('img[src="/A.webp"]')).toBeNull();
      await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
      expect(h.play).toHaveBeenCalledOnce();
      h.prepare.mock.calls[0][3](new Uint8Array([1]), 6);
      h.end[0]("ended");
      await vi.advanceTimersByTimeAsync(0);
      expect(h.events).toMatchObject([
        {type: "started", playbackId: 1}, {type: "visible", playbackId: 1, presentation: "clip"},
        {type: "finished", playbackId: 1, outcome: "completed"},
      ]);
      expect(h.backFace.querySelector(".pet-clip")?.getAttribute("data-frame")).toBe("6");
      expect(h.stage.querySelector('img[src="/A.webp"]')).toBeNull();
      await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
      expect(h.stage.querySelector(".pet-clip")).toBeNull();
      expect(h.stage.classList.contains("pet--idle")).toBe(true);
    } finally { h.dispose(); }
  });

  it("keeps the outgoing canvas through menu takeover and ignores a stale completion", async () => {
    const h = mountClipRuntime("flip");
    try {
      h.snapshot.availableActionGroupModes = ["idle", "free-activity", "feedback-phone-call"];
      await h.runtime.dispatch({type: "commit-snapshot", snapshot: h.snapshot});
      await vi.advanceTimersByTimeAsync(1000 + PET_FLIP_TRANSITION_MS);
      await h.runtime.dispatch({ type: "open-context-menu-pose" });
      expect(h.cancel).toHaveBeenCalledOnce();
      expect(h.backFace.querySelector(".pet-clip")).not.toBeNull();
      h.end[0]("ended");
      await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
      expect(h.stage.classList.contains("pet--feedback-phone-call")).toBe(true);
      expect(h.stage.querySelector(".pet-clip")).toBeNull();
      expect(h.events.filter(e => e.type === "finished")).toMatchObject([{outcome: "cancelled"}]);
    } finally { h.dispose(); }
  });

  const sharedActivity = { actionToken: "free-activity", actionGroupId: "break" } as const;
  it.each([40, 140])("keeps the same automatic clip and canvas after a tap at y=%i", async y => {
    const h = mountClipRuntime("flip", 2000, () => 0);
    try {
      await h.runtime.dispatch({ type: "update-trigger-bindings", triggerBindings: createTestTriggerBindings({
        "pet-click.head": sharedActivity, "pet-click.body": sharedActivity,
      }) });
      await vi.advanceTimersByTimeAsync(1000 + PET_FLIP_TRANSITION_MS);
      const canvas = h.backFace.querySelector(".pet-clip");
      expect(canvas).not.toBeNull();
      expect(await h.runtime.dispatchClickAtPoint({ x: 70, y })).toMatchObject({ status: "accepted" });
      expect(await h.runtime.dispatchClickAtPoint({ x: 85, y })).toMatchObject({ status: "accepted" });
      expect(h.cancel).not.toHaveBeenCalled();
      expect(h.play).toHaveBeenCalledOnce();
      expect(h.backFace.querySelector(".pet-clip")).toBe(canvas);
      expect(h.events).toMatchObject([
        { type: "started", playbackId: 1, selection: { source: "automatic" } },
        { type: "visible", playbackId: 1, selection: { source: "automatic" } },
      ]);
      expect(await h.runtime.dispatch({ type: "request-free-activity" })).toMatchObject({ status: "ignored" });
      h.end[0]("ended");
      await vi.advanceTimersByTimeAsync(0);
      expect(h.events[2]).toMatchObject({ type: "finished", playbackId: 1, outcome: "completed" });
      expect(h.runtime.getDiagnosticSnapshot().mode).toBe("idle");
    } finally { h.dispose(); }
  });

  it.each(["preview", "command", "presence", "menu", "click"])(
    "keeps a shared %s pose on its own clock across binding and speech refreshes", async source => {
      const h = mountClipRuntime("flip", 2000, () => 0);
      try {
        const bindings = createTestTriggerBindings({ "context-menu.feedback": sharedActivity, "pet-click.head": sharedActivity });
        await h.runtime.dispatch({ type: "update-trigger-bindings", triggerBindings: bindings });
        if (source === "menu") await h.runtime.dispatch({ type: "open-context-menu-pose" });
        else if (source === "click") await h.runtime.dispatchClickAtPoint({ x: 70, y: 40 });
        else await h.runtime.dispatch({
          type: "play-action-group", ...sharedActivity, materialId: "A",
          ...(source === "preview" ? { previewPlaybackMode: "once", previewPresentation: "static" } as const : {}),
          ...(source === "presence" ? { presenceLeaseId: "lease" } : {}),
        });
        await h.runtime.dispatch({ type: "begin-speech-playback", playbackId: "r" });
        await h.runtime.dispatch({ type: "end-speech-playback", playbackId: "r" });
        await h.runtime.dispatch({ type: "update-trigger-bindings", triggerBindings: {
          ...bindings, "scheduler.free-activity": null,
        } });
        await vi.advanceTimersByTimeAsync(1999);
        expect(h.runtime.getDiagnosticSnapshot().actionGroupId).toBe("break");
        expect(h.events.some(event => event.type === "finished")).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        if (source === "menu" || source === "presence") {
          expect(h.runtime.getDiagnosticSnapshot().actionGroupId).toBe("break");
          if (source === "menu") {
            await h.runtime.dispatch({ type: "close-context-menu-pose", delayMs: 100 });
            await vi.advanceTimersByTimeAsync(100);
          } else await h.runtime.dispatch({ type: "stop-action-group", ...sharedActivity, presenceLeaseId: "lease" });
        }
        expect(h.runtime.getDiagnosticSnapshot().mode).toBe("idle");
      } finally { h.dispose(); }
    },
  );

  it("discards interrupted click timers and late menu closes when a new activity owns the same group", async () => {
    const h = mountClipRuntime("flip", 2000, () => 0);
    try {
      await h.runtime.dispatch({ type: "update-trigger-bindings", triggerBindings: createTestTriggerBindings({
        "context-menu.feedback": sharedActivity, "pet-click.head": sharedActivity,
      }) });
      await h.runtime.dispatch({ type: "open-context-menu-pose" });
      await h.runtime.dispatch({ type: "interrupt-rest-cycle" });
      await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
      expect(await h.runtime.dispatchClickAtPoint({ x: 70, y: 40 })).toMatchObject({ status: "accepted" });
      await vi.advanceTimersByTimeAsync(1100);
      await h.runtime.dispatch({ type: "interrupt-rest-cycle" });
      expect(await h.runtime.dispatch({ type: "request-free-activity" })).toMatchObject({ status: "accepted" });
      await h.runtime.dispatch({ type: "close-context-menu-pose", delayMs: 100 });
      await vi.advanceTimersByTimeAsync(900);
      expect(h.events.filter(event => event.type === "finished")).toMatchObject([
        { playbackId: 1, outcome: "cancelled" }, { playbackId: 2, outcome: "cancelled" },
      ]);
      expect(h.runtime.getDiagnosticSnapshot().actionGroupId).toBe("break");
      await vi.advanceTimersByTimeAsync(300);
      expect(h.events[h.events.length - 1]).toMatchObject({ type: "finished", playbackId: 3, outcome: "completed" });
    } finally { h.dispose(); }
  });

  it.each(["snapshot", "groups"])("releases the menu clock when its group disappears through %s", async edit => {
    const h = mountClipRuntime("flip", 2000, () => 0);
    try {
      await h.runtime.dispatch({ type: "update-trigger-bindings", triggerBindings: createTestTriggerBindings({
        "context-menu.feedback": sharedActivity,
      }) });
      await h.runtime.dispatch({ type: "open-context-menu-pose" });
      await h.runtime.dispatch({ type: "close-context-menu-pose", delayMs: 500 });
      if (edit === "snapshot") await h.runtime.dispatch({
        type: "commit-snapshot", snapshot: { ...h.snapshot, actionGroups: [], freeActivityActionGroups: [] },
      });
      else await h.runtime.dispatch({ type: "update-action-groups", actionGroups: [] });
      expect(h.runtime.getDiagnosticSnapshot().mode).toBe("idle");
      await h.runtime.dispatch({ type: "commit-snapshot", snapshot: { ...h.snapshot, generation: 2 } });
      expect(await h.runtime.dispatch({ type: "request-free-activity" })).toMatchObject({ status: "accepted" });
      await vi.advanceTimersByTimeAsync(500);
      expect(h.runtime.getDiagnosticSnapshot().actionGroupId).toBe("break");
      expect(h.events.filter(event => event.type === "finished")).toMatchObject([{ playbackId: 1, outcome: "cancelled" }]);
    } finally { h.dispose(); }
  });

  it.each(["detach", "menu", "unbind", "route", "disable"])(
    "cancels a prepared flip before it becomes visible on %s", async interruption => {
      const h = mountClipRuntime("flip");
      try {
        if (interruption === "menu") {
          const bindings = createTestTriggerBindings({"context-menu.feedback": null, "pet-click.head": null});
          await h.runtime.dispatch({type: "update-trigger-bindings", triggerBindings: bindings});
        }
        await vi.advanceTimersByTimeAsync(1000 + PET_FLIP_TRANSITION_MS - 1);
        expect(h.stage.querySelector(".pet-clip")).not.toBeNull();
        if (interruption === "menu") await h.runtime.dispatch({type: "open-context-menu-pose"});
        if (interruption === "detach") h.runtime.detach();
        if (interruption === "unbind") await h.runtime.dispatch({
          type: "update-action-groups", actionGroups: [activityGroup("break", ["A"])],
        });
        if (interruption === "route") await h.runtime.dispatch({
          type: "update-trigger-bindings", triggerBindings: createTestTriggerBindings({"scheduler.free-activity": null}),
        });
        if (interruption === "disable") await h.runtime.dispatch({
          type: "update-free-activity-action-groups", freeActivityActionGroups: [activityGroup("break", ["A"], false)],
        });
        await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
        expect(h.cancel).toHaveBeenCalledOnce();
        expect(h.play).not.toHaveBeenCalled();
        expect(h.stage.querySelector(".pet-clip")).toBeNull();
        expect(h.events).toMatchObject([
          {type: "started", playbackId: 1}, {type: "finished", playbackId: 1, outcome: "cancelled"},
        ]);
      } finally { h.dispose(); }
    },
  );

  it("lets a prepared flip become visible after a tap on a missing click route", async () => {
    const h = mountClipRuntime("flip");
    try {
      await h.runtime.dispatch({ type: "update-trigger-bindings", triggerBindings: createTestTriggerBindings({
        "pet-click.head": null,
      }) });
      await vi.advanceTimersByTimeAsync(1000 + PET_FLIP_TRANSITION_MS - 1);
      const canvas = h.backFace.querySelector(".pet-clip");
      expect(canvas).not.toBeNull();
      expect(h.play).not.toHaveBeenCalled();
      await h.runtime.dispatchClickAtPoint({ x: 70, y: 40 });
      await vi.advanceTimersByTimeAsync(1);
      expect(h.cancel).not.toHaveBeenCalled();
      expect(h.play).toHaveBeenCalledOnce();
      expect(h.backFace.querySelector(".pet-clip")).toBe(canvas);
      expect(h.events).toMatchObject([{ type: "started", playbackId: 1 }, { type: "visible", playbackId: 1 }]);
    } finally { h.dispose(); }
  });

  async function mountHeadPatClipRuntime() {
    const h = mountClipRuntime();
    const group = activityGroup("feedback-head-pat", ["A"], true);
    group.slot = "feedback-head-pat";
    group.summary.stateGroupId = "user-feedback";
    const snapshot: PetRuntimeSnapshot = {
      ...h.snapshot,
      actionGroups: [...h.snapshot.actionGroups, group],
      availableActionGroupModes: [...h.snapshot.availableActionGroupModes, "feedback-head-pat", "working"],
    };
    await h.runtime.dispatch({ type: "commit-snapshot", snapshot });
    return { ...h, snapshot };
  }

  it("keeps one head-pat clip through trusted repeats during preparation and playback", async () => {
    const h = await mountHeadPatClipRuntime();
    try {
      let completeResolution!: () => void;
      h.resolveClip.mockImplementation(() => new Promise(resolve => {
        completeResolution = () => resolve(h.resolution);
      }));
      h.hitTester.isInteractiveAtSettled = vi.fn(() => true);
      const durationMs = h.resolution.description.frameCount * 1000 / h.resolution.description.fps;
      const deadlineMs = Math.ceil(durationMs);
      h.play.mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve("ended"), deadlineMs)));
      // jsdom cannot dispatch a trusted browser event. Invoke the registered
      // handler with a primary pointer event and a settled hit-test result.
      const tap = (y: number) => h.click({ button: 0, detail: 1, clientX: 70, clientY: y,
        isTrusted: true, preventDefault: vi.fn() } as unknown as MouseEvent);

      tap(40);
      expect(h.events).toMatchObject([{ type: "started", playbackId: 1, selection: { userTouch: true } }]);
      expect(h.image.getAttribute("src")).toBe("/idle.png");
      expect(h.play).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(80);
      tap(40);
      tap(140);
      expect(h.events).toMatchObject([{ type: "started", playbackId: 1 }, { type: "touch-repeat", playbackId: 1 }]);
      completeResolution();
      await vi.advanceTimersByTimeAsync(0);
      expect(h.play).toHaveBeenCalledOnce();
      expect(h.resolveClip).toHaveBeenCalledOnce();
      expect(h.events[2]).toMatchObject({ type: "visible", playbackId: 1, durationMs });
      await vi.advanceTimersByTimeAsync(200);
      tap(40);
      await h.runtime.dispatchClickAtPoint({ x: 70, y: 40 });
      expect(h.events[3]).toMatchObject({ type: "touch-repeat", playbackId: 1 });
      expect(h.events).toHaveLength(4);
      await vi.advanceTimersByTimeAsync(deadlineMs - 201);
      expect(h.events).toHaveLength(4);
      expect(h.runtime.getDiagnosticSnapshot().mode).toBe("feedback-head-pat");
      await vi.advanceTimersByTimeAsync(1);
      expect(h.events[4]).toMatchObject({ type: "finished", playbackId: 1, outcome: "completed" });
      expect(h.runtime.getDiagnosticSnapshot().mode).toBe("idle");
    } finally { h.dispose(); }
  });

  it.each(["power", "motion"])("falls back to the head-pat still when clipped motion is limited by %s", async restriction => {
    vi.stubGlobal("matchMedia", () => ({ matches: restriction === "motion" }));
    const h = await mountHeadPatClipRuntime();
    try {
      if (restriction === "power") h.runtime.setPerformanceProfile(createPetPerformanceProfile("mac", { powerMode: "low-power" }));
      expect(await h.runtime.dispatchClickAtPoint({ x: 70, y: 40 })).toMatchObject({ status: "accepted" });
      await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
      expect(h.runtime.getDiagnosticSnapshot().mode).toBe("feedback-head-pat");
      expect(h.resolveClip).not.toHaveBeenCalled();
      expect(h.stage.querySelector('img[src="/A.webp"]')).not.toBeNull();
      expect(h.events[1]).toMatchObject({ type: "visible", playbackId: 1, presentation: "static", reason: "restricted" });
    } finally { h.dispose(); vi.unstubAllGlobals(); }
  });

  it.each(["idle-mismatch", "read-failed"] as const)("keeps the original material and one timer after %s", async reason => {
    const h = await mountHeadPatClipRuntime();
    try {
      h.resolveClip.mockResolvedValue({ ok: false, reason });
      await h.runtime.dispatchClickAtPoint({ x: 70, y: 40 });
      await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
      expect(h.events).toMatchObject([
        { type: "started", playbackId: 1, selection: { materialId: "A" } },
        { type: "visible", playbackId: 1, presentation: "static", reason },
      ]);
      expect(h.stage.querySelector('img[src="/A.webp"]')).not.toBeNull();
      await h.runtime.dispatchClickAtPoint({ x: 70, y: 40 });
      await vi.advanceTimersByTimeAsync(1000 - PET_FLIP_TRANSITION_MS);
      expect(h.events[2]).toMatchObject({ type: "finished", playbackId: 1, outcome: "completed" });
      expect(h.runtime.getDiagnosticSnapshot().mode).toBe("idle");
    } finally { h.dispose(); }
  });

  it("returns a click bound to a working pose on the group's own timer", async () => {
    const h = mountClipRuntime();
    try {
      const work = activityGroup("work", ["A"]);
      work.slot = "working";
      work.summary.stateGroupId = "working";
      await h.runtime.dispatch({ type: "commit-snapshot", snapshot: {
        ...h.snapshot, actionGroups: [work], availableActionGroupModes: ["idle", "working"],
        triggerBindings: createTestTriggerBindings({ "pet-click.head": { actionGroupId: work.id, actionToken: "working" } }),
      } });
      await h.runtime.dispatchClickAtPoint({ x: 70, y: 40 });
      await vi.advanceTimersByTimeAsync(work.editable.durationMs - 1);
      expect(h.runtime.getDiagnosticSnapshot().mode).toBe("working");
      await h.runtime.dispatchClickAtPoint({ x: 70, y: 40 });
      await vi.advanceTimersByTimeAsync(1);
      expect(h.runtime.getDiagnosticSnapshot().mode).toBe("idle");
    } finally { h.dispose(); }
  });

  it.each(["working", "speech"])("bounces without replacing the %s state or starting head-pat playback", async owner => {
    const h = await mountHeadPatClipRuntime();
    try {
      if (owner === "working") {
        await h.runtime.dispatch({ type: "toggle-working" });
        await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
      } else {
        await h.runtime.dispatch({ type: "begin-speech-playback", playbackId: "reply" });
      }

      const mode = owner === "working" ? "working" : "idle";
      expect(h.runtime.getDiagnosticSnapshot().mode).toBe(mode);
      expect(await h.runtime.dispatchClickAtPoint({ x: 70, y: 40 })).toMatchObject({ status: "accepted" });
      const layer = h.card.querySelector<HTMLElement>(".pet-card__flip-layer")!;
      await vi.advanceTimersByTimeAsync(40);
      expect(layer.style.scale).not.toBe("");
      expect(h.runtime.getDiagnosticSnapshot().mode).toBe(mode);
      expect(h.resolveClip).not.toHaveBeenCalled();
      expect(h.events).toEqual([]);
    } finally { h.dispose(); }
  });

  it("clears the painted bounce and pending animation on a snapshot for another pet", async () => {
    const h = await mountHeadPatClipRuntime();
    try {
      await h.runtime.dispatch({ type: "begin-speech-playback", playbackId: "reply" });
      await h.runtime.dispatchClickAtPoint({ x: 45, y: 40 });
      const layer = h.card.querySelector<HTMLElement>(".pet-card__flip-layer")!;
      await vi.advanceTimersByTimeAsync(40);
      expect(layer.style.scale).not.toBe("");
      expect(layer.style.rotate).not.toBe("");

      await h.runtime.dispatch({ type: "commit-snapshot", snapshot: {
        ...h.snapshot,
        generation: 2,
        actionGroups: h.snapshot.actionGroups.map(group => ({ ...group, suiteId: "another-pet" })),
      } });
      expect(layer.style.scale).toBe("");
      expect(layer.style.rotate).toBe("");
      await vi.advanceTimersByTimeAsync(100);
      expect(layer.style.scale).toBe("");
      expect(layer.style.rotate).toBe("");
    } finally { h.dispose(); }
  });

  it("distinguishes an explicit still preview from a device restriction", async () => {
    const h = mountClipRuntime();
    try {
      await h.runtime.dispatch({ type: "play-action-group", actionToken: "free-activity",
        actionGroupId: "break", materialId: "A", previewPlaybackMode: "once", previewPresentation: "static" });
      await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
      expect(h.resolveClip).not.toHaveBeenCalled();
      expect(h.events[1]).toMatchObject({
        type: "visible", presentation: "static", selection: {kind: "static"}, durationMs: 1_000 - PET_FLIP_TRANSITION_MS,
      });
      expect(h.events[1]).not.toHaveProperty("reason");
    } finally { h.dispose(); }
  });

  it("distinguishes a same-revision refresh from a new clip with the same ID", async () => {
    const h = mountClipRuntime();
    try {
      await vi.advanceTimersByTimeAsync(1000);
      await h.runtime.dispatch({type: "commit-snapshot", snapshot: h.snapshot});
      expect(h.play).toHaveBeenCalledOnce();
      expect(h.cancel).not.toHaveBeenCalled();
      await h.runtime.dispatch({type: "commit-snapshot", snapshot: {
        ...h.snapshot, generation: 2, clipSource: {...h.clipSource, revision: "2"},
      }});
      expect(h.cancel).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(1000);
      h.end[0]("ended");
      await vi.advanceTimersByTimeAsync(0);
      expect(h.play).toHaveBeenCalledTimes(2);
      expect(h.events[h.events.length - 1]).toMatchObject({type: "visible", revision: "2", playbackId: 2});
    } finally { h.dispose(); }
  });

  it.each(["power", "motion", "mismatch", "timeout", "decode"])("skips the clip-only activity for %s", async problem => {
    vi.stubGlobal("matchMedia", () => ({matches: problem === "motion"}));
    const h = mountClipRuntime();
    try {
      if (problem === "power") h.runtime.setPerformanceProfile(createPetPerformanceProfile("mac", {powerMode: "low-power"}));
      if (problem === "mismatch") h.resolveClip.mockResolvedValue({ok: false, reason: "idle-mismatch"});
      if (problem === "timeout") h.resolveClip.mockImplementation(() => new Promise(() => {}));
      if (problem === "decode") h.prepare.mockRejectedValueOnce(new Error("bad page"));
      await vi.advanceTimersByTimeAsync(1000 + PET_FLIP_TRANSITION_MS + (problem === "timeout" ? 2000 : 0));
      expect(h.play).not.toHaveBeenCalled();
      expect(h.stage.querySelector('img[src="/A.webp"]')).toBeNull();
      expect(h.stage.classList.contains("pet--idle")).toBe(true);
      expect(h.events.slice(0, 2)).toMatchObject([
        {type: "started", playbackId: 1}, {type: "finished", playbackId: 1, outcome: "cancelled"},
      ]);
      expect(h.events.some(event => event.type === "visible" && event.presentation === "static")).toBe(false);
    } finally { h.dispose(); vi.unstubAllGlobals(); }
  });

  it.each(["host", "page", "drag", "speech"])("cancels a clip on %s and waits a full visible interval", async source => {
    const h = mountClipRuntime();
    const hidden = vi.spyOn(document, "hidden", "get");
    try {
      await vi.advanceTimersByTimeAsync(1_000);
      if (source === "page") {
        hidden.mockReturnValue(true);
        document.dispatchEvent(new Event("visibilitychange"));
      }
      if (source === "speech") await h.runtime.dispatch({type: "begin-speech-playback", playbackId: "r"});
      else if (source === "drag") await h.runtime.dispatch({type: "interrupt-rest-cycle"});
      else h.runtime.setRenderingActive(false);
      expect(h.cancel).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(1_500);
      expect(h.stage.classList.contains("pet--idle")).toBe(true);
      expect(h.stage.querySelector(".pet-clip")).toBeNull();
      if (source === "speech") await h.runtime.dispatch({type: "end-speech-playback", playbackId: "r"});
      else if (source === "drag") await h.runtime.dispatch({type: "refresh-rest-cycle"});
      else h.runtime.setRenderingActive(true);
      if (source === "page") {
        await vi.advanceTimersByTimeAsync(1_500);
        expect(h.stage.classList.contains("pet--idle")).toBe(true);
        hidden.mockReturnValue(false);
        document.dispatchEvent(new Event("visibilitychange"));
      }
      await vi.advanceTimersByTimeAsync(500);
      h.runtime.setRenderingActive(true);
      await vi.advanceTimersByTimeAsync(499);
      expect(h.stage.classList.contains("pet--idle")).toBe(true);
      await vi.advanceTimersByTimeAsync(1);
      h.end[0]("ended");
      await vi.advanceTimersByTimeAsync(0);
      expect(h.stage.classList.contains("pet--free-activity")).toBe(true);
      expect(h.play).toHaveBeenCalledTimes(2);
    } finally { h.dispose(); hidden.mockRestore(); }
  });

  it("forwards settled visual transitions and disposes a pending flip when detached", async () => {
    const harness = createRuntimeHarness();
    const onVisualTransitionComplete = vi.fn();
    const runtime = createPetRuntime({
      ...harness,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      appearance: createTestAppearance(),
      onVisualTransitionComplete,
    });

    expect(onVisualTransitionComplete).toHaveBeenCalledTimes(1);
    onVisualTransitionComplete.mockClear();
    runtime.attach();
    await runtime.dispatch({ type: "toggle-working" });
    expect(onVisualTransitionComplete).not.toHaveBeenCalled();
    vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
    expect(onVisualTransitionComplete).toHaveBeenCalledTimes(1);

    onVisualTransitionComplete.mockClear();
    await runtime.dispatch({ type: "toggle-working" });
    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(true);
    runtime.detach();
    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(false);
    vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
    expect(onVisualTransitionComplete).not.toHaveBeenCalled();
  });

  it("triggers the head-pat feedback pose when the click lands within the configured head area", () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      dividerPercent: 40,
    });

    runtime.attach();
    harness.card.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientY: 40 }),
    );

    expect(harness.stage.className).toBe("pet-stage pet--feedback-head-pat");
    expect(harness.card.classList.contains("pet-card--back-visible")).toBe(
      true,
    );
  });

  it("triggers the shy feedback pose when the click lands below the configured head area", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      dividerPercent: 20,
    });

    runtime.attach();
    harness.card.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientY: 70 }),
    );

    expect(harness.stage.className).toBe("pet-stage pet--feedback-shy");
    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(
      true,
    );
    expect(harness.card.classList.contains(PET_FLIP_TO_WORKING_CLASS)).toBe(
      true,
    );
    expect(harness.card.classList.contains(PET_FLIP_TO_IDLE_CLASS)).toBe(false);
    expect(harness.card.classList.contains("pet-card--back-visible")).toBe(
      true,
    );

    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS - 1);
    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(
      true,
    );

    await vi.advanceTimersByTimeAsync(1);
    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(
      false,
    );
    expect(harness.card.classList.contains(PET_FLIP_TO_WORKING_CLASS)).toBe(
      false,
    );
    expect(harness.card.classList.contains(PET_FLIP_TO_IDLE_CLASS)).toBe(false);
    expect(harness.card.classList.contains("pet-card--back-visible")).toBe(
      true,
    );
  });

  it("toggles working mode through the same flip transition contract used by the renderer", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
    });
    const frontImage =
      harness.frontFace.querySelector<HTMLImageElement>(".pet-image");
    const backImage =
      harness.backFace.querySelector<HTMLImageElement>(".pet-image");

    runtime.attach();
    const workingResult = await runtime.dispatch({ type: "toggle-working" });

    expect(workingResult).toMatchObject({
      status: "accepted",
      mode: "working",
      snapshot: {
        mode: "working",
        visualSlot: "working",
        assetKey: "working",
      },
    });
    expect(harness.stage.className).toBe("pet-stage pet--working");
    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(
      true,
    );
    expect(harness.card.classList.contains(PET_FLIP_TO_WORKING_CLASS)).toBe(
      true,
    );
    expect(frontImage?.getAttribute("src")).toBe("/idle.png");
    expect(backImage?.getAttribute("src")).toBe("/working.png");

    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(
      false,
    );

    const idleResult = await runtime.dispatch({ type: "toggle-working" });

    expect(idleResult).toMatchObject({
      status: "accepted",
      mode: "idle",
      snapshot: {
        mode: "idle",
        visualSlot: "idle",
        assetKey: "idle",
      },
    });
    expect(harness.stage.className).toBe("pet-stage pet--idle");
    expect(harness.card.classList.contains(PET_FLIP_TO_IDLE_CLASS)).toBe(true);
    expect(frontImage?.getAttribute("src")).toBe("/idle.png");
  });

  it("publishes source and target faces for each working-mode flip", async () => {
    const harness = createRuntimeHarness();
    const projections: PetRuntimeAnimationProjection[] = [];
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
      onAnimationProjectionChanged(projection) {
        projections.push(projection);
      },
    });

    expect(runtime.getAnimationProjection()).toMatchObject({
      visualSlot: "idle",
      fromVisualSlot: "idle",
      frontSrc: "/idle.png",
      backSrc: "/idle.png",
      transition: "static",
      playbackMode: null,
    });

    await runtime.dispatch({ type: "toggle-working" });
    const workingProjection = projections[projections.length - 1];
    expect(workingProjection).toMatchObject({
      visualSlot: "working",
      fromVisualSlot: "idle",
      frontSrc: "/idle.png",
      backSrc: "/working.png",
      transition: "flip",
      playbackMode: "once",
    });

    await runtime.dispatch({ type: "toggle-working" });
    const idleProjection = projections[projections.length - 1];
    expect(idleProjection).toMatchObject({
      visualSlot: "idle",
      fromVisualSlot: "working",
      frontSrc: "/working.png",
      backSrc: "/idle.png",
      transition: "flip",
      playbackMode: null,
    });
    expect(idleProjection?.generation).toBeGreaterThan(
      workingProjection?.generation ?? -1,
    );
  });

  it("returns from click feedback at its deadline when the activity interval changes", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
    });

    const frontImage =
      harness.frontFace.querySelector<HTMLImageElement>(".pet-image");
    const backImage =
      harness.backFace.querySelector<HTMLImageElement>(".pet-image");

    if (!frontImage || !backImage) {
      throw new Error("Expected both card face images to exist");
    }

    runtime.attach();
    harness.card.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientY: 40 }),
    );

    expect(harness.stage.className).toBe("pet-stage pet--feedback-head-pat");
    expect(frontImage.getAttribute("src")).toBe("/idle.png");
    expect(backImage.getAttribute("src")).toBe("/feedback-head-pat.webp");

    await vi.advanceTimersByTimeAsync(PET_FEEDBACK_DURATION_MS - 1);
    await runtime.dispatch({
      type: "update-scheduler-config",
      schedulerConfig: { freeActivityDelayMs: 60_000, freeActivityDelayJitterMs: 2_000 },
    });
    expect(harness.stage.className).toBe("pet-stage pet--feedback-head-pat");
    await vi.advanceTimersByTimeAsync(1);

    expect(harness.stage.className).toBe("pet-stage pet--idle");
    expect(harness.stage.dataset.petEffectPresets).toBeUndefined();
    expect(harness.stage.dataset.petPlaybackMode).toBeUndefined();
    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

    expect(frontImage.getAttribute("src")).toBe("/idle.png");
    expect(backImage.getAttribute("src")).toBe("/idle.png");
  });

  it("threads applied action metadata onto the live stage for automatic and manual behaviors", async () => {
    const harness = createRuntimeHarness();
    const random = vi
      .fn()
      .mockReturnValueOnce(1)
      .mockReturnValueOnce(0.35)
      .mockReturnValueOnce(1);
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      actionGroups: createRuntimeFreeActivityGroups({ selectedAppliedActionId: "expression-pop", durationMs: PET_REST_DURATION_MS }),
      freeActivityActionGroups: createRuntimeFreeActivityGroups({ selectedAppliedActionId: "expression-pop", durationMs: PET_REST_DURATION_MS }),
      random,
    });

    runtime.attach();
    await vi.advanceTimersByTimeAsync(
      PET_IDLE_REST_DELAY_MS + PET_IDLE_REST_DELAY_JITTER_MS,
    );

    expect(harness.stage.dataset.petAppliedActionId).toBe("expression-pop");
    expect(harness.stage.dataset.petAppliedActionLabel).toBe("弹起回落");
    expect(harness.stage.dataset.petEffectPresets).toBe(
      "alert-pop scale-pulse",
    );

    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

    expect(harness.stage.dataset.petAppliedActionId).toBe("expression-pop");
    expect(harness.stage.dataset.petAppliedActionLabel).toBe("弹起回落");
    expect(harness.stage.dataset.petEffectPresets).toBe(
      "alert-pop scale-pulse",
    );

    await runtime.dispatch({ type: "interrupt-rest-cycle" });
    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
    harness.card.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientY: 40 }),
    );

    expect(harness.stage.dataset.petAppliedActionId).toBe("happy-sway");
    expect(harness.stage.dataset.petAppliedActionLabel).toBe("快乐摇摆");
    expect(harness.stage.dataset.petEffectPresets).toBe(
      "peek-hide-reveal micro-tilt",
    );
    expect(harness.stage.dataset.petPlaybackMode).toBe("loop");
    expect(harness.card.classList.contains("pet-card--back-visible")).toBe(true);
    expect(harness.frontFace.dataset.petFaceVisibility).toBe("hidden");
    expect(harness.backFace.dataset.petFaceVisibility).toBe("visible");

    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

    expect(harness.stage.dataset.petAppliedActionId).toBe("happy-sway");
    expect(harness.stage.dataset.petAppliedActionLabel).toBe("快乐摇摆");
    expect(harness.stage.dataset.petEffectPresets).toBe(
      "peek-hide-reveal micro-tilt",
    );
    expect(harness.stage.dataset.petPlaybackMode).toBe("loop");
    expect(harness.card.classList.contains("pet-card--back-visible")).toBe(true);
    expect(harness.frontFace.dataset.petFaceVisibility).toBe("hidden");
    expect(harness.backFace.dataset.petFaceVisibility).toBe("visible");
  });

  it("hydrates applied action metadata immediately when booting into an already-applied mode", () => {
    const harness = createRuntimeHarness();
    createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: { mode: "feedback-head-pat" },
      appearance: createTestAppearance(),
    });

    expect(harness.stage.dataset.petAppliedActionId).toBe("happy-sway");
    expect(harness.stage.dataset.petAppliedActionLabel).toBe("快乐摇摆");
    expect(harness.stage.dataset.petEffectPresets).toBe(
      "peek-hide-reveal micro-tilt",
    );
  });

  it("updates active loop effect presets when the performance profile changes", () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: { mode: "feedback-head-pat" },
      appearance: createTestAppearance(),
    });

    expect(harness.stage.dataset.petAppliedActionId).toBe("happy-sway");
    expect(harness.stage.dataset.petEffectPresets).toBe(
      "peek-hide-reveal micro-tilt",
    );

    runtime.setPerformanceProfile(
      createPetPerformanceProfile("windows", { powerMode: "low-power" }),
    );

    expect(harness.stage.dataset.petAppliedActionId).toBe("happy-sway");
    expect(harness.stage.dataset.petEffectPresets).toBe("micro-tilt");
    expect(harness.stage.dataset.petPlaybackMode).toBe("loop");
  });

  it("waits for the visible face to settle when switching to WAAPI during a flip", async () => {
    const harness = createRuntimeHarness();
    harness.frontFace.innerHTML = '<div class="pet-motion-frame"><img class="pet-image" src="/idle.png" /></div>';
    harness.backFace.innerHTML = '<div class="pet-motion-frame"><img class="pet-image" src="/idle.png" /></div>';
    const cancel = vi.fn();
    const animate = vi.fn(() => ({ cancel } as unknown as Animation));
    for (const frame of harness.stage.querySelectorAll(".pet-motion-frame")) {
      Object.defineProperty(frame, "animate", { value: animate });
    }
    const runtime = createPetRuntime({
      ...harness,
      performanceProfile: createPetPerformanceProfile("mac", { powerMode: "low-power" }),
      resolveIdleAnimationRenderer: (profile) => profile.powerMode === "default" ? "waapi" : "raf",
      appearance: createTestAppearance(),
    });

    runtime.attach();
    expect(harness.stage.dataset.petIdleDriver).toBe("raf");
    await runtime.dispatch({ type: "toggle-working" });
    await runtime.dispatch({ type: "toggle-working" });
    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(true);

    runtime.setPerformanceProfile(createPetPerformanceProfile("mac"));
    expect(animate).not.toHaveBeenCalled();
    expect(harness.stage.dataset.petIdleDriver).toBeUndefined();
    expect(harness.stage.style.getPropertyValue("--pet-idle-transform")).toBe("");
    vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
    expect(animate).toHaveBeenCalledTimes(1);
    expect(harness.stage.dataset.petIdleDriver).toBe("waapi");
    runtime.detach();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("switches the idle renderer live and keeps the experimental choice across profile updates", () => {
    const harness = createRuntimeHarness();
    harness.frontFace.innerHTML = '<div class="pet-motion-frame"><img class="pet-image" src="/idle.png" /></div>';
    harness.backFace.innerHTML = '<div class="pet-motion-frame"><img class="pet-image" src="/idle.png" /></div>';
    const animations: Animation[] = [];
    const animate = vi.fn(() => {
      const animation = { cancel: vi.fn(), playState: "running" } as unknown as Animation;
      animations.push(animation);
      return animation;
    });
    for (const frame of harness.stage.querySelectorAll(".pet-motion-frame")) {
      Object.defineProperty(frame, "animate", { value: animate });
    }
    const runtime = createPetRuntime({
      ...harness,
      performanceProfile: createPetPerformanceProfile("mac"),
      resolveIdleAnimationRenderer: () => "waapi",
      appearance: createTestAppearance(),
    });

    runtime.attach();
    expect(harness.stage.dataset.petIdleDriver).toBe("waapi");
    runtime.setIdleAnimationRendererForExperiment("raf");
    expect(harness.stage.dataset.petIdleDriver).toBe("raf");
    expect(animations[0].cancel).toHaveBeenCalledOnce();

    runtime.setPerformanceProfile(createPetPerformanceProfile("mac"));
    expect(harness.stage.dataset.petIdleDriver).toBe("raf");
    runtime.setIdleAnimationRendererForExperiment("waapi");
    expect(harness.stage.dataset.petIdleDriver).toBe("waapi");
    expect(animate).toHaveBeenCalledTimes(2);
    runtime.detach();
  });

  it("applies the suite idle style on snapshot changes and keeps it through power profile changes", async () => {
    const harness = createRuntimeHarness();
    const appearance = createTestAppearance();
    const runtime = createPetRuntime({ ...harness, appearance, idleMotionStyle: "vertical" });
    const transform = () => harness.stage.style.getPropertyValue("--pet-idle-transform");
    const snapshot: PetRuntimeSnapshot = {
      generation: 1,
      idleMotionStyle: "vertical",
      schedulerConfig: { freeActivityDelayMs: 20_000, freeActivityDelayJitterMs: 0 },
      restDurationOverrides: {},
      feedbackDurationOverrides: {},
      selectedAppliedActionIds: {},
      templateDefinitions: [],
      triggerBindings: createTestTriggerBindings(),
      capabilityDiagnostics: [],
      actionGroups: [],
      freeActivityActionGroups: [],
      availableActionGroupModes: ["idle"],
      availableActionCapabilities: [],
      dividerPercent: 50,
      appearance,
    };

    runtime.attach();
    await vi.advanceTimersByTimeAsync(128);
    expect(transform()).toMatch(/^translateY\(-[\d.]+px\) rotate\(0deg\) scale\(1\.\d+\)$/);

    runtime.setPerformanceProfile(createPetPerformanceProfile("mac", { powerMode: "low-power" }));
    await vi.advanceTimersByTimeAsync(128);
    expect(transform()).toMatch(/^translateY\(-[\d.]+px\) rotate\(0deg\) scale\(1\.\d+\)$/);

    await runtime.dispatch({ type: "commit-snapshot", snapshot: { ...snapshot, idleMotionStyle: undefined } });
    await vi.advanceTimersByTimeAsync(128);
    expect(transform()).not.toContain("rotate(0deg)");

    await runtime.dispatch({ type: "commit-snapshot", snapshot: { ...snapshot, generation: 2 } });
    await vi.advanceTimersByTimeAsync(128);
    expect(transform()).toMatch(/^translateY\(-[\d.]+px\) rotate\(0deg\) scale\(1\.\d+\)$/);

    await runtime.dispatch({ type: "toggle-working" });
    expect(harness.stage.classList.contains("pet--working")).toBe(true);
    await runtime.dispatch({ type: "toggle-working" });
    await vi.advanceTimersByTimeAsync(128);
    expect(transform()).toMatch(/^translateY\(-[\d.]+px\) rotate\(0deg\) scale\(1\.\d+\)$/);
    runtime.detach();
  });

  it("does not rerender the current stage when selected applied actions update mid-mode", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: { mode: "feedback-head-pat" },
      appearance: createTestAppearance(),
      selectedAppliedActionIds: {
        "feedback-head-pat": "expression-singing-pop",
      },
    });

    expect(harness.stage.dataset.petAppliedActionId).toBe("expression-singing-pop");

    await runtime.dispatch({
      type: "update-selected-applied-actions",
      selectedAppliedActionIds: {
        "feedback-head-pat": "notice-pop",
      },
    });

    expect(harness.stage.dataset.petAppliedActionId).toBe("expression-singing-pop");
  });

  it("hydrates a suite-owned template through action-group updates", async () => {
    const harness = createRuntimeHarness();
    const template = {
      schemaVersion: 1 as const,
      id: "user/runtime-cheer",
      display: { label: "运行时欢呼" },
      baseSlot: "idle" as const,
      motion: {
        effectPresets: ["scale-pulse"] as const,
        playbackType: "once" as const,
        motionCycleMs: 3_400,
      },
    };
    const model = createDesktopPetActionEditorModel({
      appearanceSources: { working: "/working.webp" },
      actionGroupSettings: {
        working: { durationMs: 5_000, selectedAppliedActionId: template.id },
      },
      actionTemplates: [template],
    });
    const runtime = createPetRuntime({
      ...harness,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      appearance: createTestAppearance(),
      actionGroups: model.actionGroups,
    });

    runtime.attach();
    await runtime.dispatch({
      type: "update-action-groups",
      actionGroups: model.actionGroups,
      templateDefinitions: [template],
    });
    await runtime.dispatch({
      type: "update-selected-applied-actions",
      selectedAppliedActionIds: { working: template.id },
    });
    await runtime.dispatch({
      type: "play-action-group",
      actionToken: "working",
      actionGroupId: "working",
    });

    expect(runtime.getAnimationProjection()).toMatchObject({
      actionId: template.id,
      playbackMode: "once",
      effectPresets: ["scale-pulse"],
    });
    expect(harness.stage.dataset.petAppliedActionId).toBe(template.id);
    expect(harness.stage.style.getPropertyValue('--pet-action-motion-cycle')).toBe('3400ms');
    vi.advanceTimersByTime(3_399);
    expect(runtime.getAnimationProjection().actionId).toBe(template.id);
    vi.advanceTimersByTime(1);
    expect(runtime.getAnimationProjection().actionId).toBeNull();
    expect(harness.stage.classList.contains('pet--working')).toBe(true);
    expect(harness.stage.style.getPropertyValue('--pet-action-motion-cycle')).toBe('');
    runtime.detach();
  });

  it("rejects missing or invalid group references even when the target mode is otherwise available", async () => {
    const harness = createRuntimeHarness();
    const model = createDesktopPetActionEditorModel({
      appearanceSources: {},
      actionGroupSettings: {},
      createdActionGroups: [{
        id: "broken-working",
        name: "Missing template",
        stateGroupId: "working",
        visualSlot: "working",
        imageSrc: "/working.webp",
        durationMs: 5_000,
        selectedAppliedActionId: "missing-template",
      }],
    });
    const runtime = createPetRuntime({
      ...harness,
      appearance: createTestAppearance(),
      actionGroups: model.actionGroups,
      availableActionGroupModes: ["idle", "working"],
    });
    runtime.attach();
    for (const actionGroupId of ["broken-working", "removed-working"]) {
      expect(await runtime.dispatch({ type: "play-action-group", actionToken: "working", actionGroupId })).toMatchObject({
        status: "ignored", reason: "unavailable-action", mode: "idle",
      });
    }
    expect(runtime.getAnimationProjection().actionId).toBeNull();
    runtime.detach();
  });

  it("keeps manual head-pat feedback active until the configured feedback timeout elapses", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
    });

    runtime.attach();
    harness.card.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientY: 40 }),
    );

    expect(harness.stage.className).toBe("pet-stage pet--feedback-head-pat");

    await vi.advanceTimersByTimeAsync(1_499);
    expect(harness.stage.className).toBe("pet-stage pet--feedback-head-pat");

    await vi.advanceTimersByTimeAsync(1);
    expect(harness.stage.className).toBe("pet-stage pet--feedback-head-pat");

    await vi.advanceTimersByTimeAsync(PET_FEEDBACK_DURATION_MS - 1_500);
    expect(harness.stage.className).toBe("pet-stage pet--idle");
  });

  it("returns a head-click route targeting a thinking group after its group duration", async () => {
    const harness = createRuntimeHarness();
    const actionGroups = createDesktopPetActionEditorModel({
      appearanceSources: {},
      actionGroupSettings: {},
      createdActionGroups: [{
        id: "feedback-acknowledgement",
        name: "短暂停顿回应",
        stateGroupId: "user-feedback",
        visualSlot: "feedback-thinking",
        imageSrc: "/thinking.webp",
        durationMs: 2_800,
        selectedAppliedActionId: null,
      }],
    }).actionGroups;
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      actionGroups,
      triggerBindings: createTestTriggerBindings({
        "pet-click.head": {
          actionGroupId: "feedback-acknowledgement",
          actionToken: "feedback-thinking",
          completion: { type: "return", target: "previous" },
        },
      }),
    });

    runtime.attach();
    harness.card.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientY: 40 }),
    );

    expect(harness.stage.className).toBe("pet-stage pet--feedback-thinking");
    expect(harness.stage.dataset.petAppliedActionId).toBe("thinking-tilt");
    expect(harness.stage.dataset.petPlaybackMode).toBe("loop");

    await vi.advanceTimersByTimeAsync(2_799);
    expect(harness.stage.className).toBe("pet-stage pet--feedback-thinking");

    await vi.advanceTimersByTimeAsync(1);
    expect(harness.stage.className).toBe("pet-stage pet--idle");
    runtime.detach();
  });

  it.each([
    ["expression-singing-pop", "feedback-head-pat", "once"],
    ["expression-singing-pop", "expression-crying", "once"],
    ["happy-sway", "feedback-head-pat", "loop"],
    ["happy-sway", "expression-crying", "loop"],
  ] as const)("plays %s in %s with its authored %s completion behavior", async (templateId, mode, playbackMode) => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      selectedAppliedActionIds: { [mode]: templateId },
    });

    runtime.attach();
    expect(await runtime.dispatch({ type: "play-action-group", actionToken: mode })).toMatchObject({ status: "accepted", mode });
    expect(harness.stage.dataset.petAppliedActionId).toBe(templateId);
    expect(harness.stage.dataset.petPlaybackMode).toBe(playbackMode);
    expect(harness.stage.dataset.petEffectPresets).toBe(templateId === "expression-singing-pop" ? "scale-pulse micro-tilt" : "peek-hide-reveal micro-tilt");

    const completionLeadMs = templateId === "expression-singing-pop" ? 1_199 : 1_499;
    await vi.advanceTimersByTimeAsync(completionLeadMs);
    expect(harness.stage.dataset.petAppliedActionId).toBe(templateId);

    await vi.advanceTimersByTimeAsync(1);
    expect(harness.stage.className).toBe(`pet-stage pet--${mode}`);
    expect(harness.stage.dataset.petAppliedActionId).toBe(playbackMode === "once" ? undefined : templateId);
    expect(harness.stage.dataset.petPlaybackMode).toBe(playbackMode === "once" ? undefined : "loop");
    runtime.detach();
  });

  it("uses configured click-feedback duration overrides for head-pat feedback", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      feedbackDurationOverrides: {
        "feedback-head-pat": 8_000,
      },
    });

    runtime.attach();
    harness.card.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientY: 40 }),
    );

    expect(harness.stage.className).toBe("pet-stage pet--feedback-head-pat");

    await vi.advanceTimersByTimeAsync(7_999);
    expect(harness.stage.className).toBe("pet-stage pet--feedback-head-pat");

    await vi.advanceTimersByTimeAsync(1);
    expect(harness.stage.className).toBe("pet-stage pet--idle");
  });

  it("reschedules active click-feedback duration when feedback overrides change", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      feedbackDurationOverrides: {
        "feedback-head-pat": 8_000,
      },
    });

    runtime.attach();
    harness.card.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientY: 40 }),
    );

    await vi.advanceTimersByTimeAsync(4_000);
    expect(harness.stage.className).toBe("pet-stage pet--feedback-head-pat");

    await runtime.dispatch({
      type: "update-feedback-duration-overrides",
      feedbackDurationOverrides: {
        "feedback-head-pat": 2_500,
      },
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(harness.stage.className).toBe("pet-stage pet--idle");
  });

  it("keeps a free-activity once-action active until its group duration elapses", async () => {
    const harness = createRuntimeHarness();
    const random = vi
      .fn()
      .mockReturnValueOnce(1)
      .mockReturnValueOnce(0.35)
      .mockReturnValueOnce(1);
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      actionGroups: createRuntimeFreeActivityGroups({ selectedAppliedActionId: "expression-pop", durationMs: PET_REST_DURATION_MS }),
      freeActivityActionGroups: createRuntimeFreeActivityGroups({ selectedAppliedActionId: "expression-pop", durationMs: PET_REST_DURATION_MS }),
      random,
    });

    runtime.attach();
    await vi.advanceTimersByTimeAsync(
      PET_IDLE_REST_DELAY_MS + PET_IDLE_REST_DELAY_JITTER_MS,
    );

    expect(harness.stage.className).toBe("pet-stage pet--free-activity");
    expect(harness.stage.dataset.petAppliedActionId).toBe("expression-pop");
    expect(harness.stage.dataset.petPlaybackMode).toBe("once");

    await vi.advanceTimersByTimeAsync(1_199);
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");
    expect(harness.stage.dataset.petAppliedActionId).toBe("expression-pop");

    await vi.advanceTimersByTimeAsync(1);
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");
    expect(harness.stage.dataset.petAppliedActionId).toBeUndefined();
    expect(harness.stage.dataset.petPlaybackMode).toBeUndefined();

    await vi.advanceTimersByTimeAsync(
      PET_REST_DURATION_MS + PET_REST_DURATION_JITTER_MS,
    );
    expect(harness.stage.className).toBe("pet-stage pet--idle");
  });

  it("includes user-created free-activity groups in the automatic scheduler cycle", async () => {
    const harness = createRuntimeHarness();
    const random = vi
      .fn()
      .mockReturnValueOnce(1)
      .mockReturnValueOnce(0.99)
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      actionGroups: createRuntimeFreeActivityGroups({ durationMs: PET_REST_DURATION_MS }),
      freeActivityActionGroups: createRuntimeFreeActivityGroups({ durationMs: PET_REST_DURATION_MS }),
      random,
    });
    const backImage =
      harness.backFace.querySelector<HTMLImageElement>(".pet-image");

    if (!backImage) {
      throw new Error("Expected card back image to exist");
    }

    runtime.attach();
    await vi.advanceTimersByTimeAsync(
      PET_IDLE_REST_DELAY_MS + PET_IDLE_REST_DELAY_JITTER_MS,
    );

    expect(harness.stage.className).toBe("pet-stage pet--free-activity");
    expect(backImage.getAttribute("src")).toBe(
      "data:image/png;base64,user-free-activity",
    );
    expect(harness.stage.dataset.petAppliedActionId).toBe("soft-breath");

    await vi.advanceTimersByTimeAsync(PET_REST_DURATION_MS - 1);
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");

    await vi.advanceTimersByTimeAsync(1);
    expect(harness.stage.className).toBe("pet-stage pet--idle");
  });

  it("accepts request-free-activity once, resolves the selected group by id, and uses its visual and duration", async () => {
    const harness = createRuntimeHarness();
    const groups = createDistinctRuntimeFreeActivityGroups();
    const firstGroup = groups.find((group) => group.id === "user-free-activity-first");
    if (!firstGroup?.resolvedVisual) throw new Error("Expected first action group visual");
    const random = vi.fn().mockReturnValueOnce(0).mockReturnValue(0.5);
    const projections: PetRuntimeAnimationProjection[] = [];
    const runtime = createPetRuntime({
      ...harness,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      appearance: createTestAppearance(),
      actionGroups: groups,
      freeActivityActionGroups: groups,
      availableActionGroupModes: ["idle", "free-activity"],
      random,
      onAnimationProjectionChanged: (projection) => projections.push(projection),
    });

    const accepted = await runtime.dispatch({ type: "request-free-activity" });
    expect(accepted).toMatchObject({
      status: "accepted",
      mode: "free-activity",
      actionToken: "free-activity",
      actionGroupId: firstGroup.id,
      snapshot: { mode: "free-activity", visualSlot: "free-activity", actionGroupId: firstGroup.id },
    });
    expect(harness.backFace.querySelector<HTMLImageElement>(".pet-image")?.getAttribute("src"))
      .toBe(firstGroup.resolvedVisual.src);
    expect(projections[projections.length - 1]).toMatchObject({
      visualSlot: "free-activity",
      fromVisualSlot: "idle",
      actionGroupId: firstGroup.id,
      backSrc: firstGroup.resolvedVisual.src,
    });

    const rejectedWhileBusy = await runtime.dispatch({ type: "request-free-activity" });
    expect(rejectedWhileBusy).toMatchObject({ status: "ignored", reason: "unavailable-action" });
    expect(rejectedWhileBusy.snapshot?.actionGroupId).toBe(firstGroup.id);

    await vi.advanceTimersByTimeAsync(firstGroup.editable.durationMs);
    expect(projections[projections.length - 1]).toMatchObject({
      visualSlot: "idle",
      fromVisualSlot: "free-activity",
      frontSrc: firstGroup.resolvedVisual.src,
    });

    // Both groups share the same runtime state and canonical visual slot. The
    // second request must resolve the next stable actionGroupId and retain its
    // own material/template/duration rather than guessing the first group.
    const secondGroup = groups.find((group) => group.id === "user-free-activity-second");
    if (!secondGroup?.resolvedVisual) throw new Error("Expected second action group visual");
    const secondAccepted = await runtime.dispatch({ type: "request-free-activity" });
    expect(secondAccepted).toMatchObject({
      status: "accepted",
      mode: "free-activity",
      actionGroupId: secondGroup.id,
      snapshot: { actionGroupId: secondGroup.id, visualSlot: "free-activity" },
    });
    expect(harness.backFace.querySelector<HTMLImageElement>(".pet-image")?.getAttribute("src"))
      .toBe(secondGroup.resolvedVisual.src);
    expect(projections[projections.length - 1]).toMatchObject({
      visualSlot: "free-activity",
      actionGroupId: secondGroup.id,
      backSrc: secondGroup.resolvedVisual.src,
      durationMs: expect.any(Number),
    });
  });

  it("rejects request-free-activity with an empty pool without changing idle", async () => {
    const harness = createRuntimeHarness();
    const runtime = createPetRuntime({
      ...harness,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      appearance: createTestAppearance(),
      freeActivityActionGroups: [],
      availableActionGroupModes: ["idle"],
    });

    expect(await runtime.dispatch({ type: "request-free-activity" })).toMatchObject({
      status: "ignored",
      reason: "unavailable-action",
      mode: "idle",
    });
    expect(harness.stage.className).toBe("pet-stage pet--idle");
  });

  it("exposes free-activity as an AI capability only while its route has runnable groups", async () => {
    const harness = createRuntimeHarness();
    const groups = createDistinctRuntimeFreeActivityGroups();
    const runtime = createPetRuntime({
      ...harness,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      appearance: createTestAppearance(),
      triggerBindings: createTestTriggerBindings(),
      freeActivityActionGroups: groups,
      availableActionGroupModes: ["idle", "free-activity"],
      availableActionCapabilities: ["free-activity", "expression"],
    });

    await runtime.dispatch({ type: "commit-snapshot", snapshot: {
      generation: 1,
      schedulerConfig: { freeActivityDelayMs: 20_000, freeActivityDelayJitterMs: 2_000 },
      restDurationOverrides: {},
      feedbackDurationOverrides: {},
      selectedAppliedActionIds: {},
      templateDefinitions: [],
      triggerBindings: createTestTriggerBindings(),
      capabilityDiagnostics: [{ token: "free-activity", status: "available" }],
      actionGroups: groups,
      freeActivityActionGroups: groups,
      availableActionGroupModes: ["free-activity"],
      availableActionCapabilities: ["free-activity", "expression"],
      dividerPercent: 50,
      appearance: createTestAppearance(),
    } });
    expect(runtime.getAvailableActionCapabilities()).toEqual(["free-activity", "expression"]);
    expect(runtime.isActionCapabilityAvailable("free-activity")).toBe(true);
    await runtime.dispatch({ type: "update-free-activity-action-groups", freeActivityActionGroups: [] });
    expect(runtime.getAvailableActionCapabilities()).toEqual(["expression"]);
    expect(runtime.isActionCapabilityAvailable("free-activity")).toBe(false);
  });

  it("uses the action group resolved visual instead of editable image storage", async () => {
    const harness = createRuntimeHarness();
    const random = vi
      .fn()
      .mockReturnValueOnce(1)
      .mockReturnValueOnce(0.99)
      .mockReturnValueOnce(0.5);
    const customActionGroup = createRuntimeFreeActivityGroups().find(
      (group) => group.id === "user-free-activity",
    );

    if (!customActionGroup?.resolvedVisual) {
      throw new Error("Expected custom action group resolved visual");
    }

    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      freeActivityActionGroups: [
        {
          ...customActionGroup,
          editable: {
            ...customActionGroup.editable,
            imageSrc: undefined,
          },
          resolvedVisual: {
            ...customActionGroup.resolvedVisual,
            src: "data:image/png;base64,resolved-user-free-activity",
            hitTestSrc: "data:image/png;base64,resolved-user-free-activity",
          },
        },
      ],
      random,
    });
    const backImage =
      harness.backFace.querySelector<HTMLImageElement>(".pet-image");

    if (!backImage) {
      throw new Error("Expected card back image to exist");
    }

    runtime.attach();
    await vi.advanceTimersByTimeAsync(
      PET_IDLE_REST_DELAY_MS + PET_IDLE_REST_DELAY_JITTER_MS,
    );

    expect(harness.stage.className).toBe("pet-stage pet--free-activity");
    expect(backImage.getAttribute("src")).toBe(
      "data:image/png;base64,resolved-user-free-activity",
    );
  });

  it("stays idle after the idle timeout when free-activity action groups are explicitly empty", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      freeActivityActionGroups: [],
      random: vi.fn(() => 0),
    });

    runtime.attach();
    await vi.advanceTimersByTimeAsync(
      PET_IDLE_REST_DELAY_MS + PET_IDLE_REST_DELAY_JITTER_MS,
    );

    expect(harness.stage.className).toBe("pet-stage pet--idle");
  });

  it("stays idle when the scheduler free-activity trigger binding is set to no response", async () => {
    const harness = createRuntimeHarness();
    const actionEditorModel = createDesktopPetActionEditorModel({
      appearanceSources: {},
      actionGroupSettings: {},
    });
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      actionGroups: actionEditorModel.actionGroups,
      freeActivityActionGroups: actionEditorModel.actionGroups.filter(
        (group) => group.summary.stateGroupId === "free-activity",
      ),
      triggerBindings: createTestTriggerBindings({
        "scheduler.free-activity": null,
      }),
      random: vi.fn(() => 0),
    });

    runtime.attach();
    await vi.advanceTimersByTimeAsync(
      PET_IDLE_REST_DELAY_MS + PET_IDLE_REST_DELAY_JITTER_MS,
    );

    expect(harness.stage.className).toBe("pet-stage pet--idle");
  });

  it("uses updated free-activity candidates without restarting the active idle countdown", async () => {
    const harness = createRuntimeHarness();
    const random = vi
      .fn()
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0.99)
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      random,
    });
    const backImage =
      harness.backFace.querySelector<HTMLImageElement>(".pet-image");

    if (!backImage) {
      throw new Error("Expected card back image to exist");
    }

    const idleFireDelayMs = PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS;
    const halfIdleDelayMs = Math.floor(idleFireDelayMs / 2);

    runtime.attach();
    await vi.advanceTimersByTimeAsync(halfIdleDelayMs);
    await runtime.dispatch({
      type: "update-free-activity-action-groups",
      freeActivityActionGroups: createRuntimeFreeActivityGroups(),
    });

    await vi.advanceTimersByTimeAsync(idleFireDelayMs - halfIdleDelayMs - 1);
    expect(harness.stage.className).toBe("pet-stage pet--idle");

    await vi.advanceTimersByTimeAsync(1);
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");
    expect(backImage.getAttribute("src")).toBe(
      "data:image/png;base64,user-free-activity",
    );
    expect(harness.stage.dataset.petAppliedActionId).toBe("soft-breath");
  });

  it("clears the active custom free-activity group when candidates remove it", async () => {
    const harness = createRuntimeHarness();
    const random = vi
      .fn()
      .mockReturnValueOnce(1)
      .mockReturnValueOnce(0.99)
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      freeActivityActionGroups: createRuntimeFreeActivityGroups(),
      random,
    });
    const backImage =
      harness.backFace.querySelector<HTMLImageElement>(".pet-image");

    if (!backImage) {
      throw new Error("Expected card back image to exist");
    }

    runtime.attach();
    await vi.advanceTimersByTimeAsync(
      PET_IDLE_REST_DELAY_MS + PET_IDLE_REST_DELAY_JITTER_MS,
    );

    expect(harness.stage.className).toBe("pet-stage pet--free-activity");
    expect(backImage.getAttribute("src")).toBe(
      "data:image/png;base64,user-free-activity",
    );

    await runtime.dispatch({
      type: "update-free-activity-action-groups",
      freeActivityActionGroups: createRuntimeFreeActivityGroups().filter(
        (group) => group.id !== "user-free-activity",
      ),
    });
    await runtime.dispatch({
      type: "update-appearance",
      appearance: createTestAppearance(),
    });

    expect(backImage.getAttribute("src")).toBe("/idle.png");
    expect(harness.stage.className).toBe("pet-stage pet--idle");
  });

  it("returns to idle when all free-activity candidates are removed during an active rest group", async () => {
    const harness = createRuntimeHarness();
    const random = vi
      .fn()
      .mockReturnValueOnce(1)
      .mockReturnValueOnce(0.99)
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      freeActivityActionGroups: createRuntimeFreeActivityGroups(),
      random,
    });

    runtime.attach();
    await vi.advanceTimersByTimeAsync(
      PET_IDLE_REST_DELAY_MS + PET_IDLE_REST_DELAY_JITTER_MS,
    );
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");

    await runtime.dispatch({
      type: "update-free-activity-action-groups",
      freeActivityActionGroups: [],
    });

    expect(harness.stage.className).toBe("pet-stage pet--idle");
  });

  it("keeps the delayed return after closing the context menu when the activity interval changes", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
    });

    runtime.attach();
    await runtime.dispatch({ type: "open-context-menu-pose" });

    expect(harness.stage.className).toBe("pet-stage pet--feedback-phone-call");
    expect(
      harness.backFace
        .querySelector<HTMLImageElement>(".pet-image")
        ?.getAttribute("src"),
    ).toBe("/feedback-phone-call.webp");

    await runtime.dispatch({ type: "close-context-menu-pose", delayMs: 1000 });
    await vi.advanceTimersByTimeAsync(999);
    await runtime.dispatch({
      type: "update-scheduler-config",
      schedulerConfig: { freeActivityDelayMs: 60_000, freeActivityDelayJitterMs: 2_000 },
    });
    expect(harness.stage.className).toBe("pet-stage pet--feedback-phone-call");

    await vi.advanceTimersByTimeAsync(1);
    expect(harness.stage.className).toBe("pet-stage pet--idle");
  });

  it("renders the next image before reporting the mode change", async () => {
    const harness = createRuntimeHarness();
    const observedSources: string[] = [];
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      onModeChanged() {
        const visibleImage = harness.card.classList.contains(
          "pet-card--back-visible",
        )
          ? harness.backFace.querySelector<HTMLImageElement>(".pet-image")
          : harness.frontFace.querySelector<HTMLImageElement>(".pet-image");
        observedSources.push(visibleImage?.getAttribute("src") ?? "");
      },
    });

    runtime.attach();
    observedSources.length = 0;
    await runtime.dispatch({ type: "open-context-menu-pose" });

    expect(observedSources).toEqual(["/feedback-phone-call.webp"]);
  });

  it("does not enter unavailable feedback action groups", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      availableActionGroupModes: ["idle", "feedback-shy"],
    });

    runtime.attach();
    harness.card.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientY: 40 }),
    );
    await runtime.dispatch({ type: "open-context-menu-pose" });

    expect(harness.stage.className).toBe("pet-stage pet--idle");

    harness.card.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientY: 140 }),
    );

    expect(harness.stage.className).toBe("pet-stage pet--feedback-shy");
  });

  it("resolves click feedback through runtime trigger bindings", () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      triggerBindings: createTestTriggerBindings({
        "pet-click.head": {
          actionGroupId: "expression-happy",
          actionToken: "expression-happy",
        },
        "pet-click.body": null,
      }),
    });

    runtime.attach();
    harness.card.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientY: 40 }),
    );
    expect(harness.stage.className).toBe("pet-stage pet--expression-happy");

    harness.card.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientY: 140 }),
    );
    expect(harness.stage.className).toBe("pet-stage pet--expression-happy");
  });

  it("updates runtime trigger bindings without remounting", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
    });

    runtime.attach();
    await runtime.dispatch({
      type: "update-trigger-bindings",
      triggerBindings: createTestTriggerBindings({
        "pet-click.head": null,
        "pet-click.body": {
          actionGroupId: "expression-happy",
          actionToken: "expression-happy",
        },
        "context-menu.feedback": null,
      }),
    });

    harness.card.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientY: 40 }),
    );
    expect(harness.stage.className).toBe("pet-stage pet--idle");

    harness.card.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientY: 140 }),
    );
    expect(harness.stage.className).toBe("pet-stage pet--expression-happy");

    await runtime.dispatch({ type: "open-context-menu-pose" });
    expect(harness.stage.className).toBe("pet-stage pet--expression-happy");
  });

  it("plays an expression action group from a runtime command and returns to idle", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
    });

    runtime.attach();
    await runtime.dispatch({
      type: "play-action-group",
      actionToken: "expression-singing",
      actionGroupId: "expression-singing",
    });

    expect(harness.stage.className).toBe("pet-stage pet--expression-singing");
    expect(
      harness.backFace
        .querySelector<HTMLImageElement>(".pet-image")
        ?.getAttribute("src"),
    ).toBe("/expression-singing.webp");
    expect(harness.stage.dataset.petAppliedActionId).toBe(
      "expression-singing-pop",
    );

    await vi.advanceTimersByTimeAsync(PET_FEEDBACK_DURATION_MS);

    expect(harness.stage.className).toBe("pet-stage pet--idle");
  });

  it("selects one enabled material when an action group starts", async () => {
    const harness = createRuntimeHarness();
    const actionEditorModel = createDesktopPetActionEditorModel({
      appearanceSources: {},
      actionGroupSettings: {},
      actionGroupMaterialPools: [
        {
          actionGroupId: "expression-happy",
          coverAssetRef: { type: "user", assetId: "user:happy-a" },
          materialRefs: [
            {
              assetRef: { type: "user", assetId: "user:happy-a" },
              enabled: true,
            },
            {
              assetRef: { type: "user", assetId: "user:happy-b" },
              enabled: true,
            },
            {
              assetRef: { type: "user", assetId: "user:happy-disabled" },
              enabled: false,
            },
          ],
          resolvedMaterialSources: {
            "user:happy-a": "asset://local/happy-a.webp",
            "user:happy-b": "asset://local/happy-b.webp",
            "user:happy-disabled": "asset://local/happy-disabled.webp",
          },
        },
      ],
    });
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      actionGroups: actionEditorModel.actionGroups,
      availableActionGroupModes: ["idle", "expression-happy"],
      random: () => 0,
    });

    runtime.attach();
    await runtime.dispatch({
      type: "play-action-group",
      actionToken: "expression-happy",
      actionGroupId: "expression-happy",
    });

    expect(harness.stage.className).toBe("pet-stage pet--expression-happy");
    expect(
      harness.backFace
        .querySelector<HTMLImageElement>(".pet-image")
        ?.getAttribute("src"),
    ).toBe("asset://local/happy-b.webp");
    expect(runtime.getDiagnosticSnapshot()).toMatchObject({
      mode: "expression-happy",
      visualSlot: "expression-happy",
      actionGroupId: "expression-happy",
      assetKey: "expression-happy:material-2",
      assetSrcKind: "app-data",
    });
  });

  it("selects an added system material for head-pat even when the group has a base appearance", async () => {
    const harness = createRuntimeHarness();
    const actionEditorModel = createDesktopPetActionEditorModel({
      appearanceSources: {
        "feedback-head-pat": "/feedback-head-pat.webp",
      },
      actionGroupSettings: {},
      actionGroupMaterialPools: [
        {
          actionGroupId: "feedback-head-pat",
          coverAssetRef: {
            type: "system",
            assetId: "default-pet/feedback-head-pat",
          },
          materialRefs: [
            {
              assetRef: {
                type: "system",
                assetId: "default-pet/feedback-head-pat",
              },
              enabled: true,
            },
            {
              assetRef: {
                type: "system",
                assetId: "default-pet/free-activity",
              },
              enabled: true,
              label: "张望",
            },
          ],
        },
      ],
    });
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      actionGroups: actionEditorModel.actionGroups,
      availableActionGroupModes: ["idle", "feedback-head-pat"],
      triggerBindings: createTestTriggerBindings(),
      random: () => 0,
    });

    runtime.attach();
    await runtime.dispatch({
      type: "play-action-group",
      actionToken: "feedback-head-pat",
      actionGroupId: "feedback-head-pat",
    });

    expect(harness.stage.className).toBe("pet-stage pet--feedback-head-pat");
    expect(
      harness.backFace
        .querySelector<HTMLImageElement>(".pet-image")
        ?.getAttribute("src"),
    ).toContain("pet-xiaoz-idle.webp");
    expect(runtime.getDiagnosticSnapshot().assetKey).toBe(
      "feedback-head-pat:material-2",
    );
  });

  it("rotates action group materials through a shuffled bag before repeating", async () => {
    const harness = createRuntimeHarness();
    const actionEditorModel = createDesktopPetActionEditorModel({
      appearanceSources: {},
      actionGroupSettings: {},
      actionGroupMaterialPools: [
        {
          actionGroupId: "expression-happy",
          coverAssetRef: { type: "user", assetId: "user:happy-a" },
          materialRefs: [
            {
              assetRef: { type: "user", assetId: "user:happy-a" },
              enabled: true,
            },
            {
              assetRef: { type: "user", assetId: "user:happy-b" },
              enabled: true,
            },
            {
              assetRef: { type: "user", assetId: "user:happy-c" },
              enabled: true,
            },
          ],
          resolvedMaterialSources: {
            "user:happy-a": "asset://local/happy-a.webp",
            "user:happy-b": "asset://local/happy-b.webp",
            "user:happy-c": "asset://local/happy-c.webp",
          },
        },
      ],
    });
    const random = vi
      .fn()
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0.99)
      .mockReturnValueOnce(0.99);
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      actionGroups: actionEditorModel.actionGroups,
      availableActionGroupModes: ["idle", "expression-happy"],
      random,
    });

    runtime.attach();

    const drawnAssetKeys: Array<string | undefined> = [];
    for (let drawIndex = 0; drawIndex < 4; drawIndex += 1) {
      await runtime.dispatch({
        type: "play-action-group",
        actionToken: "expression-happy",
        actionGroupId: "expression-happy",
      });
      drawnAssetKeys.push(runtime.getDiagnosticSnapshot().assetKey);
      await runtime.dispatch({
        type: "stop-action-group",
        actionToken: "expression-happy",
      });
    }

    expect(drawnAssetKeys).toEqual([
      "expression-happy:material-3",
      "expression-happy:material-2",
      "expression-happy:material-1",
      "expression-happy:material-3",
    ]);
    expect(new Set(drawnAssetKeys.slice(0, 3)).size).toBe(3);
    expect(drawnAssetKeys[3]).not.toBe(drawnAssetKeys[2]);
  });

  it("returns ignored result for unavailable play-action-group commands", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      availableActionGroupModes: ["idle", "expression"],
    });

    runtime.attach();
    const ignoredResult = await runtime.dispatch({
      type: "play-action-group",
      actionToken: "expression-singing",
      actionGroupId: "expression-singing",
    });

    expect(harness.stage.className).toBe("pet-stage pet--idle");
    expect(ignoredResult).toMatchObject({
      status: "ignored",
      reason: "unavailable-action",
      mode: "idle",
      actionToken: "expression-singing",
      snapshot: {
        mode: "idle",
        visualSlot: "idle",
        assetKey: "idle",
        assetSrcKind: "system",
      },
    });

    const acceptedResult = await runtime.dispatch({
      type: "play-action-group",
      actionToken: "expression",
    });

    expect(harness.stage.className).toBe("pet-stage pet--expression");
    expect(acceptedResult).toMatchObject({
      status: "accepted",
      mode: "expression",
      actionToken: "expression",
      snapshot: {
        mode: "expression",
        visualSlot: "expression",
        assetKey: "expression",
        assetSrcKind: "system",
      },
    });
  });

  it("exposes a low-sensitivity runtime diagnostic snapshot for thinking feedback", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
    });

    runtime.attach();
    const result = await runtime.dispatch({
      type: "play-action-group",
      actionToken: "feedback-thinking",
      actionGroupId: "feedback-thinking",
    });

    expect(result).toMatchObject({
      status: "accepted",
      mode: "feedback-thinking",
      actionToken: "feedback-thinking",
      actionGroupId: "feedback-thinking",
      snapshot: {
        mode: "feedback-thinking",
        visualSlot: "feedback-thinking",
        actionToken: "feedback-thinking",
        actionGroupId: "feedback-thinking",
        assetKey: "feedback-thinking",
        assetSrcKind: "system",
      },
    });
    expect(runtime.getDiagnosticSnapshot()).toMatchObject({
      mode: "feedback-thinking",
      visualSlot: "feedback-thinking",
      actionToken: "feedback-thinking",
      actionGroupId: "feedback-thinking",
      assetKey: "feedback-thinking",
      assetSrcKind: "system",
    });
    expect(JSON.stringify(result)).not.toContain("/feedback-thinking.webp");
  });

  describe("chat presence lifecycle", () => {
    beforeEach(() => vi.clearAllTimers());
    function setup(slot: "thinking" | "working" = "thinking", actionToken: "feedback-thinking" | "working" | "expression-happy" = "feedback-thinking") {
      const harness = createRuntimeHarness();
      const model = createDesktopPetActionEditorModel({
        appearanceSources: { "feedback-thinking": "/thinking.webp", working: "/working.webp", "expression-happy": "/happy.webp" },
        actionGroupSettings: { "expression-happy": { durationMs: 1_000, selectedAppliedActionId: null } },
      });
      const bindings = createTestTriggerBindings({
        "scheduler.free-activity": null,
        [`ai.presence.${slot}`]: { actionToken, actionGroupId: actionToken },
      });
      const runtime = createPetRuntime({
        ...harness,
        performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
        appearance: createTestAppearance(),
        actionGroups: model.actionGroups,
        triggerBindings: bindings,
      });
      runtime.attach();
      const bridge = createPetChatCompanionRuntimeBridge({
        getAvailableActionTokens: () => ["feedback-thinking", "working", "expression-happy"],
        getTriggerBindings: () => bindings,
        dispatchRuntimeCommand: (command) => runtime.dispatch(command),
      });
      let connected = true;
      const presentation = createPetChatFeedbackPresentation({
        async dispatchPresence(signal) {
          if (connected) await bridge.dispatchPresenceFeedback(signal);
        },
        async dispatchAction() {},
        onPresenceError: (_signal, error) => { throw error; },
        onActionError: (error) => { throw error; },
      });
      const start: AiChatPresenceFeedbackSignal = {
        type: "presence-started", slot, conversationId: "chat", messageId: "reply-1",
      };
      return { runtime, presentation, start, model, harness, disconnect: () => { connected = false; } };
    }

    it("hands the working entry back to continuous motion while keeping its visual and presence lease", async () => {
      const { runtime, harness } = setup("working", "working");
      const materialModel = createDesktopPetActionEditorModel({
        appearanceSources: {},
        actionGroupSettings: {},
        actionGroupMaterialPools: [{
          actionGroupId: "working",
          coverAssetRef: { type: "user", assetId: "user:working-a" },
          materialRefs: [
            { assetRef: { type: "user", assetId: "user:working-a" }, enabled: true },
            { assetRef: { type: "user", assetId: "user:working-b" }, enabled: true },
          ],
          resolvedMaterialSources: {
            "user:working-a": "asset://local/working-a.webp",
            "user:working-b": "asset://local/working-b.webp",
          },
        }],
      });
      await runtime.dispatch({ type: "update-action-groups", actionGroups: materialModel.actionGroups });
      runtime.setPerformanceProfile(DEFAULT_PET_PERFORMANCE_PROFILE);
      const target = { actionToken: "working", actionGroupId: "working", presenceLeaseId: "chat" } as const;
      await runtime.dispatch({ type: "play-action-group", ...target });
      const entry = runtime.getAnimationProjection();
      const assetKey = runtime.getDiagnosticSnapshot().assetKey;
      expect(entry).toMatchObject({ actionId: "expression-angry-pop", playbackMode: "once", durationMs: 900 });

      await vi.advanceTimersByTimeAsync(entry.durationMs! - 1);
      expect(harness.stage.dataset.petAppliedActionId).toBe("expression-angry-pop");
      expect(harness.stage.dataset.petIdleMotion).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);

      expect(runtime.getDiagnosticSnapshot()).toMatchObject({
        mode: "working", visualSlot: "working", actionToken: "working", actionGroupId: "working", assetKey,
      });
      expect(harness.stage.dataset.petAppliedActionId).toBeUndefined();
      expect(harness.stage.dataset.petEffectPresets).toBeUndefined();
      expect(harness.stage.dataset.petPlaybackMode).toBeUndefined();
      expect(harness.stage.dataset.petIdleMotion).toBe("active");
      expect(harness.stage.dataset.petIdleMotionMode).toBe("working");
      const sustained = runtime.getAnimationProjection();
      expect(sustained).toEqual({
        ...entry, generation: entry.generation + 1, actionId: null, playbackMode: null, durationMs: null, effectPresets: [],
      });
      const initialTransform = harness.stage.style.getPropertyValue("--pet-idle-transform");
      expect(initialTransform).toBe("translateY(0px) rotate(0deg) scale(1)");
      await vi.advanceTimersByTimeAsync(128);
      const movingTransform = harness.stage.style.getPropertyValue("--pet-idle-transform");
      expect(movingTransform).not.toBe(initialTransform);

      expect(await runtime.dispatch({ type: "renew-action-group-presence", ...target })).toMatchObject({ status: "accepted" });
      expect(runtime.getAnimationProjection()).toEqual(sustained);
      expect(harness.stage.style.getPropertyValue("--pet-idle-transform")).toBe(movingTransform);
      expect(await runtime.dispatch({ type: "stop-action-group", ...target })).toMatchObject({ status: "accepted", mode: "idle" });
      await runtime.dispatch({ type: "play-action-group", ...target, presenceLeaseId: "next-chat" });
      expect(runtime.getDiagnosticSnapshot().assetKey).not.toBe(assetKey);
      runtime.detach();
      expect(vi.getTimerCount()).toBe(0);
    });

    it("preserves a customized working loop until its presence ends", async () => {
      const { runtime, harness } = setup("working", "working");
      await runtime.dispatch({ type: "update-selected-applied-actions", selectedAppliedActionIds: { working: "soft-breath" } });
      const target = { actionToken: "working", actionGroupId: "working", presenceLeaseId: "chat" } as const;
      await runtime.dispatch({ type: "play-action-group", ...target });
      const loop = runtime.getAnimationProjection();
      expect(loop).toMatchObject({ actionId: "soft-breath", playbackMode: "loop" });
      await vi.advanceTimersByTimeAsync(PET_PRESENCE_HEARTBEAT_INTERVAL_MS);
      expect(await runtime.dispatch({ type: "renew-action-group-presence", ...target })).toMatchObject({ status: "accepted" });
      expect(runtime.getAnimationProjection()).toEqual(loop);
      expect(harness.stage.dataset.petAppliedActionId).toBe("soft-breath");
      expect(harness.stage.dataset.petIdleMotion).toBeUndefined();
      await runtime.dispatch({ type: "stop-action-group", ...target });
      expect(runtime.getDiagnosticSnapshot().mode).toBe("idle");
      runtime.detach();
      expect(vi.getTimerCount()).toBe(0);
    });

    it("does not let an interrupted working entry complete a later round's entry", async () => {
      const { runtime, harness } = setup("working", "working");
      const target = { actionToken: "working", actionGroupId: "working" } as const;
      await runtime.dispatch({ type: "play-action-group", ...target, presenceLeaseId: "old" });
      const duration = runtime.getAnimationProjection().durationMs!;
      await vi.advanceTimersByTimeAsync(800);
      await runtime.dispatch({ type: "stop-action-group", ...target, presenceLeaseId: "old" });
      await runtime.dispatch({ type: "play-action-group", ...target, presenceLeaseId: "new" });
      const nextEntry = runtime.getAnimationProjection();
      await vi.advanceTimersByTimeAsync(duration - 800);
      expect(runtime.getAnimationProjection()).toEqual(nextEntry);
      expect(harness.stage.dataset.petAppliedActionId).toBe("expression-angry-pop");
      await vi.advanceTimersByTimeAsync(800);
      expect(harness.stage.dataset.petAppliedActionId).toBeUndefined();
      expect(runtime.getDiagnosticSnapshot().mode).toBe("working");
      expect(await runtime.dispatch({ type: "stop-action-group", ...target, presenceLeaseId: "new" })).toMatchObject({ status: "accepted", mode: "idle" });
      runtime.detach();
      expect(vi.getTimerCount()).toBe(0);
    });

    it.each([false, true])("plays one working entry then sustains it between tools and streamed text (preface: %s)", async (preface) => {
      const { runtime, presentation } = setup("working", "working");
      let state = createAiChatPresenceFeedbackRouterState();
      const identity = { conversationId: "chat", messageId: "reply-1" };
      function route(event: AiChatEvent): void {
        const result = routeAiChatPresenceFeedbackEvent(event, state);
        state = result.state;
        result.signals.forEach((signal) => presentation.enqueuePresence(signal));
      }
      const text: AiChatEvent = { type: "chat-text-delta", ...identity, delta: "正在处理" };
      route({ type: "chat-started", ...identity, suiteId: "suite", providerId: "test", modelId: "test" });
      if (preface) route(text);
      route({ type: "chat-execution-started", ...identity, executionId: "first", category: "work" });
      await vi.advanceTimersByTimeAsync(15);
      const workingProjection = runtime.getAnimationProjection();
      expect(runtime.getDiagnosticSnapshot().mode).toBe("working");
      route({ type: "chat-execution-ended", ...identity, executionId: "first", category: "work", outcome: "succeeded" });
      route(text);
      await vi.advanceTimersByTimeAsync(8);
      route({ type: "chat-execution-started", ...identity, executionId: "second", category: "work" });
      await vi.advanceTimersByTimeAsync(20);
      route({ type: "chat-execution-ended", ...identity, executionId: "second", category: "work", outcome: "succeeded" });
      // Entry completion may release its motion layer once; tools, text and heartbeats may not replay it.
      await vi.advanceTimersByTimeAsync(PET_PRESENCE_HEARTBEAT_INTERVAL_MS + 6_000);
      expect(state.activeRound?.activeExecutionIds.size).toBe(0);
      expect(runtime.getDiagnosticSnapshot().mode).toBe("working");
      expect(runtime.getAnimationProjection()).toEqual({
        ...workingProjection, generation: workingProjection.generation + 1, actionId: null,
        playbackMode: null, durationMs: null, effectPresets: [],
      });
      route({ type: "chat-completed", ...identity });
      await vi.advanceTimersByTimeAsync(0);
      expect(runtime.getDiagnosticSnapshot().mode).toBe("idle");
      presentation.dispose();
      runtime.detach();
      expect(vi.getTimerCount()).toBe(0);
    });

    it.each([
      ["thinking", "feedback-thinking"],
      ["working", "working"],
      ["working", "expression-happy"],
    ] as const)("keeps %s in its bound %s group through a ten-minute reply without replaying it", async (slot, actionToken) => {
      const { runtime, presentation, start } = setup(slot, actionToken);
      presentation.enqueuePresence(start);
      await vi.advanceTimersByTimeAsync(6_000);
      expect(runtime.getDiagnosticSnapshot().mode).toBe(actionToken);
      const projection = runtime.getAnimationProjection();
      await vi.advanceTimersByTimeAsync(600_000);
      expect(runtime.getDiagnosticSnapshot().mode).toBe(actionToken);
      expect(runtime.getAnimationProjection()).toEqual(projection);
      presentation.enqueuePresence({ ...start, type: "presence-ended", reason: "completed" });
      await vi.advanceTimersByTimeAsync(0);
      expect(runtime.getDiagnosticSnapshot().mode).toBe("idle");
      presentation.dispose();
      runtime.detach();
      expect(vi.getTimerCount()).toBe(0);
    });

    it.each(["first-text-delta", "failed", "cancelled", "superseded"] as const)("releases long thinking on %s", async (reason) => {
      const { runtime, presentation, start } = setup();
      presentation.enqueuePresence(start);
      await vi.advanceTimersByTimeAsync(6_000);
      presentation.enqueuePresence({ ...start, type: "presence-ended", reason });
      await vi.advanceTimersByTimeAsync(0);
      expect(runtime.getDiagnosticSnapshot().mode).toBe("idle");
      presentation.dispose();
      runtime.detach();
      expect(vi.getTimerCount()).toBe(0);
    });

    it.each(["thinking", "working"] as const)("reclaims %s after losing the owner's heartbeat and end event", async (slot) => {
      const { runtime, presentation, start, disconnect } = setup(slot, slot === "thinking" ? "feedback-thinking" : "working");
      presentation.enqueuePresence(start);
      await vi.advanceTimersByTimeAsync(PET_PRESENCE_HEARTBEAT_INTERVAL_MS);
      disconnect();
      presentation.dispose();
      await vi.advanceTimersByTimeAsync(PET_PRESENCE_LEASE_TIMEOUT_MS - 1);
      expect(runtime.getDiagnosticSnapshot().mode).toBe(slot === "thinking" ? "feedback-thinking" : "working");
      await vi.advanceTimersByTimeAsync(1);
      expect(runtime.getDiagnosticSnapshot().mode).toBe("idle");
      runtime.detach();
      expect(vi.getTimerCount()).toBe(0);
    });

    it("does not let a previous round stop or renew a newer presence or replay it after expiry", async () => {
      const { runtime } = setup();
      const target = { actionToken: "feedback-thinking", actionGroupId: "feedback-thinking" } as const;
      await runtime.dispatch({ type: "play-action-group", ...target, presenceLeaseId: "old" });
      await runtime.dispatch({ type: "play-action-group", ...target, presenceLeaseId: "new" });
      await vi.advanceTimersByTimeAsync(PET_PRESENCE_LEASE_TIMEOUT_MS - 1);
      for (const type of ["stop-action-group", "renew-action-group-presence"] as const) {
        expect(await runtime.dispatch({ type, ...target, presenceLeaseId: "old" })).toMatchObject({ status: "ignored", reason: "action-not-active" });
      }
      expect(runtime.getDiagnosticSnapshot().mode).toBe("feedback-thinking");
      await vi.advanceTimersByTimeAsync(1);
      expect(runtime.getDiagnosticSnapshot().mode).toBe("idle");
      expect(await runtime.dispatch({ type: "renew-action-group-presence", ...target, presenceLeaseId: "new" })).toMatchObject({ status: "ignored" });
      expect(runtime.getDiagnosticSnapshot().mode).toBe("idle");
      runtime.detach();
    });

    it("retains the watchdog when scheduler settings change", async () => {
      const { runtime } = setup();
      await runtime.dispatch({ type: "play-action-group", actionToken: "feedback-thinking", actionGroupId: "feedback-thinking", presenceLeaseId: "chat" });
      await vi.advanceTimersByTimeAsync(6_000);
      await runtime.dispatch({ type: "update-scheduler-config", schedulerConfig: { freeActivityDelayMs: 20_000, freeActivityDelayJitterMs: 0 } });
      await vi.advanceTimersByTimeAsync(PET_PRESENCE_LEASE_TIMEOUT_MS - 6_000);
      expect(runtime.getDiagnosticSnapshot().mode).toBe("idle");
      runtime.detach();
    });

    it("releases leased working when explicitly interrupting the rest cycle", async () => {
      const { runtime } = setup();
      await runtime.dispatch({ type: "play-action-group", actionToken: "working", actionGroupId: "working", presenceLeaseId: "chat" });
      await runtime.dispatch({ type: "interrupt-rest-cycle" });
      expect(runtime.getDiagnosticSnapshot().mode).toBe("idle");
      runtime.detach();
      expect(vi.getTimerCount()).toBe(0);
    });

    it("keeps work running when the context menu opens chat and the desktop is hidden and restored", async () => {
      const { runtime } = setup();
      const target = { actionToken: "working", actionGroupId: "working", presenceLeaseId: "chat" } as const;
      await runtime.dispatch({ type: "play-action-group", ...target });
      await runtime.dispatch({ type: "open-context-menu-pose" });
      await runtime.dispatch({ type: "close-context-menu-pose", delayMs: 100 });
      await runtime.dispatch({ type: "refresh-rest-cycle" });
      runtime.setRenderingActive(false);
      await vi.advanceTimersByTimeAsync(PET_PRESENCE_HEARTBEAT_INTERVAL_MS);
      runtime.setRenderingActive(true);
      expect(await runtime.dispatch({ type: "renew-action-group-presence", ...target }))
        .toMatchObject({ status: "accepted", mode: "working" });
      expect(await runtime.dispatch({ type: "stop-action-group", ...target }))
        .toMatchObject({ status: "accepted", mode: "idle" });
      runtime.detach();
    });

    it("preserves ordinary action duration and ignores late presence cleanup after a manual replay", async () => {
      const { runtime } = setup();
      const target = { actionToken: "feedback-thinking", actionGroupId: "feedback-thinking" } as const;
      await runtime.dispatch({ type: "play-action-group", ...target, presenceLeaseId: "chat" });
      await runtime.dispatch({ type: "play-action-group", ...target });
      expect(await runtime.dispatch({ type: "stop-action-group", ...target, presenceLeaseId: "chat" })).toMatchObject({ status: "ignored" });
      expect(await runtime.dispatch({ type: "renew-action-group-presence", ...target, presenceLeaseId: "chat" })).toMatchObject({ status: "ignored" });
      await vi.advanceTimersByTimeAsync(4_999);
      expect(runtime.getDiagnosticSnapshot().mode).toBe("feedback-thinking");
      await vi.advanceTimersByTimeAsync(1);
      expect(runtime.getDiagnosticSnapshot().mode).toBe("idle");
      await runtime.dispatch({ type: "play-action-group", actionToken: "working", actionGroupId: "working" });
      await vi.advanceTimersByTimeAsync(PET_PRESENCE_LEASE_TIMEOUT_MS);
      expect(runtime.getDiagnosticSnapshot().mode).toBe("working");
      expect(runtime.getAnimationProjection()).toMatchObject({ actionId: null, playbackMode: null, effectPresets: [] });
      runtime.detach();
    });

    it("keeps presence across unrelated free-activity updates and releases it when its group disappears", async () => {
      const { runtime, presentation, start, model } = setup();
      presentation.enqueuePresence(start);
      await vi.advanceTimersByTimeAsync(6_000);
      await runtime.dispatch({ type: "update-free-activity-action-groups", freeActivityActionGroups: [] });
      await vi.advanceTimersByTimeAsync(PET_PRESENCE_LEASE_TIMEOUT_MS + 1);
      expect(runtime.getDiagnosticSnapshot().mode).toBe("feedback-thinking");
      await runtime.dispatch({ type: "update-action-groups", actionGroups: model.actionGroups.filter((group) => group.id !== "feedback-thinking") });
      expect(runtime.getDiagnosticSnapshot().mode).toBe("idle");
      presentation.dispose();
      runtime.detach();
      await vi.advanceTimersByTimeAsync(0);
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  it("stops the active action group only when the scoped command matches", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
    });

    runtime.attach();
    await runtime.dispatch({
      type: "play-action-group",
      actionToken: "feedback-thinking",
      actionGroupId: "feedback-thinking",
    });

    expect(harness.stage.className).toBe("pet-stage pet--feedback-thinking");

    const result = await runtime.dispatch({
      type: "stop-action-group",
      actionToken: "feedback-thinking",
      actionGroupId: "feedback-thinking",
    });

    expect(result).toMatchObject({
      status: "accepted",
      mode: "idle",
      actionToken: "feedback-thinking",
      actionGroupId: "feedback-thinking",
      snapshot: {
        mode: "idle",
        visualSlot: "idle",
        assetKey: "idle",
      },
    });
    expect(harness.stage.className).toBe("pet-stage pet--idle");

    await vi.advanceTimersByTimeAsync(PET_FEEDBACK_DURATION_MS);

    expect(harness.stage.className).toBe("pet-stage pet--idle");
  });

  it("ignores scoped action group stop commands for a different active action", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
    });

    runtime.attach();
    await runtime.dispatch({
      type: "play-action-group",
      actionToken: "feedback-thinking",
      actionGroupId: "feedback-thinking",
    });

    const result = await runtime.dispatch({
      type: "stop-action-group",
      actionToken: "feedback-shy",
      actionGroupId: "feedback-shy",
    });

    expect(result).toMatchObject({
      status: "ignored",
      reason: "action-not-active",
      mode: "feedback-thinking",
      actionToken: "feedback-shy",
      actionGroupId: "feedback-shy",
      snapshot: {
        mode: "feedback-thinking",
        visualSlot: "feedback-thinking",
        actionToken: "feedback-thinking",
        actionGroupId: "feedback-thinking",
      },
    });
    expect(harness.stage.className).toBe("pet-stage pet--feedback-thinking");
  });

  it("returns to idle when current non-idle mode becomes unavailable", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      availableActionGroupModes: ["idle", "expression-singing"],
    });

    runtime.attach();
    await runtime.dispatch({
      type: "play-action-group",
      actionToken: "expression-singing",
      actionGroupId: "expression-singing",
    });

    expect(harness.stage.className).toBe("pet-stage pet--expression-singing");

    await runtime.dispatch({
      type: "update-available-action-group-modes",
      availableActionGroupModes: ["idle"],
    });

    expect(harness.stage.className).toBe("pet-stage pet--idle");
  });

  it("keeps the phone-call feedback pose active while the context menu remains open, then returns after close", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
    });

    harness.controlSurface.isContextMenuOpen.mockReturnValue(true);
    runtime.attach();
    await runtime.dispatch({ type: "open-context-menu-pose" });

    expect(harness.stage.className).toBe("pet-stage pet--feedback-phone-call");

    await vi.advanceTimersByTimeAsync(1_199);
    expect(harness.stage.className).toBe("pet-stage pet--feedback-phone-call");

    await vi.advanceTimersByTimeAsync(1);
    expect(harness.stage.className).toBe("pet-stage pet--feedback-phone-call");
    expect(harness.stage.dataset.petAppliedActionId).toBeUndefined();
    expect(harness.stage.dataset.petPlaybackMode).toBeUndefined();

    harness.controlSurface.isContextMenuOpen.mockReturnValue(false);
    await runtime.dispatch({ type: "close-context-menu-pose", delayMs: 1000 });
    await vi.advanceTimersByTimeAsync(999);
    expect(harness.stage.className).toBe("pet-stage pet--feedback-phone-call");

    await vi.advanceTimersByTimeAsync(1);
    expect(harness.stage.className).toBe("pet-stage pet--idle");
  });

  it("keeps the first click feedback and its return clock when another body area is tapped", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
    });

    runtime.attach();
    harness.card.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientY: 40 }),
    );
    expect(harness.stage.className).toBe("pet-stage pet--feedback-head-pat");

    await vi.advanceTimersByTimeAsync(720);
    expect(await runtime.dispatchClickAtPoint({ x: 70, y: 140 })).toMatchObject({ status: "accepted" });
    expect(harness.stage.className).toBe("pet-stage pet--feedback-head-pat");

    await vi.advanceTimersByTimeAsync(PET_FEEDBACK_DURATION_MS - 721);
    expect(harness.stage.className).toBe("pet-stage pet--feedback-head-pat");
    await vi.advanceTimersByTimeAsync(1);

    expect(harness.stage.className).toBe("pet-stage pet--idle");
    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

    expect(
      harness.frontFace
        .querySelector<HTMLImageElement>(".pet-image")
        ?.getAttribute("src"),
    ).toBe("/idle.png");
    expect(
      harness.backFace
        .querySelector<HTMLImageElement>(".pet-image")
        ?.getAttribute("src"),
    ).toBe("/idle.png");
  });

  it("lets static free activity return on its original clock after a tap", async () => {
    const harness = createRuntimeHarness();
    const random = vi
      .fn()
      .mockReturnValueOnce(1)
      .mockReturnValueOnce(0.7)
      .mockReturnValueOnce(1);
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      actionGroups: createRuntimeFreeActivityGroups({ durationMs: PET_REST_DURATION_MS }),
      freeActivityActionGroups: createRuntimeFreeActivityGroups({ durationMs: PET_REST_DURATION_MS }),
      random,
    });

    runtime.attach();
    await vi.advanceTimersByTimeAsync(
      PET_IDLE_REST_DELAY_MS + PET_IDLE_REST_DELAY_JITTER_MS,
    );
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");

    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
    expect(await runtime.dispatchClickAtPoint({ x: 70, y: 40 })).toMatchObject({ status: "accepted" });
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");

    await vi.advanceTimersByTimeAsync(PET_REST_DURATION_MS + PET_REST_DURATION_JITTER_MS - PET_FLIP_TRANSITION_MS - 1);
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");
    await vi.advanceTimersByTimeAsync(1);

    expect(harness.stage.className).toBe("pet-stage pet--idle");
  });

  it("uses the same flip transition when entering free activity from idle", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      actionGroups: createRuntimeFreeActivityGroups({ durationMs: PET_REST_DURATION_MS }),
      freeActivityActionGroups: createRuntimeFreeActivityGroups({ durationMs: PET_REST_DURATION_MS }),
      random,
    });

    runtime.attach();
    await vi.advanceTimersByTimeAsync(
      PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS,
    );

    expect(harness.stage.className).toBe("pet-stage pet--free-activity");
    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(
      true,
    );
    expect(harness.card.classList.contains("pet-card--back-visible")).toBe(
      true,
    );

    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(
      false,
    );
    expect(harness.card.classList.contains("pet-card--back-visible")).toBe(
      true,
    );
  });

  it("uses the same flip transition when returning from free activity to idle", async () => {
    const harness = createRuntimeHarness();
    const random = vi
      .fn()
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      actionGroups: createRuntimeFreeActivityGroups({ durationMs: PET_REST_DURATION_MS }),
      freeActivityActionGroups: createRuntimeFreeActivityGroups({ durationMs: PET_REST_DURATION_MS }),
      random,
    });

    runtime.attach();
    await vi.advanceTimersByTimeAsync(
      PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS,
    );
    await vi.advanceTimersByTimeAsync(
      PET_REST_DURATION_MS - PET_REST_DURATION_JITTER_MS,
    );

    expect(harness.stage.className).toBe("pet-stage pet--idle");
    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(
      true,
    );
    expect(harness.card.classList.contains("pet-card--front-visible")).toBe(
      true,
    );

    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);

    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(
      false,
    );
    expect(harness.card.classList.contains("pet-card--front-visible")).toBe(
      true,
    );
  });

  it("can render from a shared image manager without owning a second image manager", async () => {
    const harness = createRuntimeHarness();
    const imageManager = createPetImageManager({
      appearance: createTestAppearance(),
    });
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      imageManager,
    });

    runtime.attach();

    const nextAppearance = createDefaultPetAppearanceConfig({
      idle: "/idle-custom.png",
      working: "/working-custom.png",
      "free-activity": "/free-activity-custom.png",
      "feedback-head-pat": "/feedback-head-pat-custom.png",
      "feedback-shy": "/feedback-shy-custom.png",
      "feedback-phone-call": "/feedback-phone-call-custom.png",
    });
    imageManager.updateAppearance(nextAppearance);

    await runtime.dispatch({
      type: "update-appearance",
      appearance: nextAppearance,
    });

    expect(
      harness.frontFace
        .querySelector<HTMLImageElement>(".pet-image")
        ?.getAttribute("src"),
    ).toBe("/idle-custom.png");
    expect(
      harness.backFace
        .querySelector<HTMLImageElement>(".pet-image")
        ?.getAttribute("src"),
    ).toBe("/idle-custom.png");
  });

  it("forces interaction on when a pointer gesture is active", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
    });

    await runtime.dispatch({ type: "refresh-interactivity" });

    expect(harness.windowController.setInteractiveCalls).toEqual([true]);
    expect(harness.hitTester.calls).toEqual([]);
  });

  it("dispatches refresh-interactivity through the runtime method hook", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
    });

    const syncInteractivitySpy = vi
      .spyOn(runtime, "syncInteractivityFromCursor")
      .mockResolvedValue(undefined);

    await runtime.dispatch({ type: "refresh-interactivity" });

    expect(syncInteractivitySpy).toHaveBeenCalledTimes(1);
  });

  it("protects menu navigation while allowing clicks through transparent gaps", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
    });

    await runtime.dispatch({ type: "refresh-interactivity" });

    expect(harness.controlSurface.syncPointerProtection).toHaveBeenCalledWith({
      x: 60,
      y: 80,
      cursorInsidePet: false,
    });
    expect(harness.windowController.setInteractiveCalls).toEqual([false]);

    harness.controlSurface.isInteractiveOverlayAt.mockReturnValue(true);
    await runtime.dispatch({ type: "refresh-interactivity" });
    expect(harness.controlSurface.syncPointerProtection).toHaveBeenLastCalledWith({
      x: 60,
      y: 80,
      cursorInsidePet: true,
    });
    expect(harness.windowController.setInteractiveCalls).toEqual([false, true]);
  });

  it("keeps a visible desktop reply overlay clickable while the pet pixels stay click-through", async () => {
    const harness = createRuntimeHarness();
    harness.windowController.cursorPosition = { x: 220, y: 120 };
    harness.controlSurface.isInteractiveOverlayAt.mockImplementation(({ x, y }) =>
      x >= 200 && x <= 340 && y >= 90 && y <= 160,
    );

    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
    });

    await runtime.syncInteractivityFromCursor();
    expect(harness.windowController.setInteractiveCalls).toEqual([true]);

    harness.windowController.cursorPosition = { x: 500, y: 500 };
    await runtime.syncInteractivityFromCursor();
    expect(harness.windowController.setInteractiveCalls).toEqual([true, false]);
  });

  it("uses the updated mode for hit testing after a flip", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
    });

    runtime.attach();
    await runtime.syncInteractivityFromCursor();
    harness.card.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientY: 40 }),
    );
    await runtime.syncInteractivityFromCursor();

    expect(harness.hitTester.calls).toEqual(["idle", "feedback-head-pat"]);
  });

  it("dispatches explicit interactive commands without reapplying duplicate state", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
    });

    const commands: PetRuntimeCommand[] = [
      { type: "set-interactive", interactive: false },
      { type: "set-interactive", interactive: false },
      { type: "set-interactive", interactive: true },
    ];

    for (const command of commands) {
      await runtime.dispatch(command);
    }

    expect(harness.windowController.setInteractiveCalls).toEqual([false, true]);
  });

  it("enters a group-backed free activity after the idle timeout elapses", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      actionGroups: createRuntimeFreeActivityGroups(),
      freeActivityActionGroups: createRuntimeFreeActivityGroups(),
      random,
    });

    runtime.attach();
    await vi.advanceTimersByTimeAsync(
      PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS - 1,
    );

    expect(harness.stage.className).toBe("pet-stage pet--idle");

    await vi.advanceTimersByTimeAsync(1);

    expect(harness.stage.className).toBe("pet-stage pet--free-activity");
    expect(
      harness.frontFace
        .querySelector<HTMLImageElement>(".pet-image")
        ?.getAttribute("src"),
    ).toBe("/idle.png");
    expect(
      harness.backFace
        .querySelector<HTMLImageElement>(".pet-image")
        ?.getAttribute("src"),
    ).toBe("data:image/png;base64,user-free-activity");
    expect(random).toHaveBeenCalledTimes(3);
  });

  it("does not infer group identity from a visual slot when an explicit catalog is present", async () => {
    const harness = createRuntimeHarness();
    const groups = createRuntimeFreeActivityGroups();
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      actionGroups: groups,
      freeActivityActionGroups: groups,
    });
    expect(await runtime.dispatch({ type: "play-action-group", actionToken: "free-activity" }))
      .toMatchObject({ status: "ignored", reason: "unavailable-action" });
    expect(harness.stage.className).toBe("pet-stage pet--idle");
  });

  it("returns to idle after the active free-activity group duration elapses", async () => {
    const harness = createRuntimeHarness();
    const random = vi
      .fn()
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      actionGroups: createRuntimeFreeActivityGroups({ durationMs: PET_REST_DURATION_MS }),
      freeActivityActionGroups: createRuntimeFreeActivityGroups({ durationMs: PET_REST_DURATION_MS }),
      random,
    });

    runtime.attach();
    await vi.advanceTimersByTimeAsync(
      PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS,
    );

    expect(harness.stage.className).toBe("pet-stage pet--free-activity");

    await vi.advanceTimersByTimeAsync(
      PET_REST_DURATION_MS - PET_REST_DURATION_JITTER_MS - 1,
    );
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");

    await vi.advanceTimersByTimeAsync(1);

    expect(harness.stage.className).toBe("pet-stage pet--idle");
    expect(harness.image.getAttribute("src")).toBe("/idle.png");
    expect(random).toHaveBeenCalledTimes(4);
  });

  it("resumes free activity after a pointer gesture blocks the idle deadline", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      actionGroups: createRuntimeFreeActivityGroups(),
      freeActivityActionGroups: createRuntimeFreeActivityGroups(),
      random,
    });

    runtime.attach();
    harness.controlSurface.hasActivePointerGesture.mockReturnValue(true);

    const idleDelayMs = PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS;
    await vi.advanceTimersByTimeAsync(idleDelayMs);

    expect(harness.stage.className).toBe("pet-stage pet--idle");
    expect(harness.image.getAttribute("src")).toBe("/idle.png");

    harness.controlSurface.hasActivePointerGesture.mockReturnValue(false);
    await vi.advanceTimersByTimeAsync(idleDelayMs - 1);
    expect(harness.stage.className).toBe("pet-stage pet--idle");
    await vi.advanceTimersByTimeAsync(1);
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");
  });

  it("does not schedule idle rest while working", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: { mode: "working" },
      appearance: createTestAppearance(),
      random,
    });

    runtime.attach();
    await vi.advanceTimersByTimeAsync(30_000);

    expect(harness.stage.className).toBe("pet-stage pet--working");
    expect(harness.image.getAttribute("src")).toBe("/working.png");
    expect(random).not.toHaveBeenCalled();
  });

  it("interrupts rest immediately and refreshes idle scheduling", async () => {
    const harness = createRuntimeHarness();
    const random = vi
      .fn()
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(1)
      .mockReturnValueOnce(1)
      .mockReturnValueOnce(0.7)
      .mockReturnValueOnce(1);
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      actionGroups: createRuntimeFreeActivityGroups(),
      freeActivityActionGroups: createRuntimeFreeActivityGroups(),
      random,
    });

    runtime.attach();
    await vi.advanceTimersByTimeAsync(
      PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS,
    );

    expect(harness.stage.className).toBe("pet-stage pet--free-activity");

    await runtime.dispatch({ type: "refresh-rest-cycle" });

    expect(harness.stage.className).toBe("pet-stage pet--idle");
    expect(harness.image.getAttribute("src")).toBe("/idle.png");

    await vi.advanceTimersByTimeAsync(
      PET_IDLE_REST_DELAY_MS + PET_IDLE_REST_DELAY_JITTER_MS - 1,
    );
    expect(harness.stage.className).toBe("pet-stage pet--idle");

    await vi.advanceTimersByTimeAsync(1);
    // The single configured group remains the only candidate after refresh.
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");
    expect(random).toHaveBeenCalledTimes(6);
  });

  it("reschedules the idle rest timer when the scheduler config changes", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      actionGroups: createRuntimeFreeActivityGroups(),
      freeActivityActionGroups: createRuntimeFreeActivityGroups(),
      random,
    });

    runtime.attach();
    await runtime.dispatch({
      type: "update-scheduler-config",
      schedulerConfig: {
        freeActivityDelayMs: 5_000,
        freeActivityDelayJitterMs: 0,
      },
    });

    await vi.advanceTimersByTimeAsync(4_999);
    expect(harness.stage.className).toBe("pet-stage pet--idle");

    await vi.advanceTimersByTimeAsync(1);
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");
  });

  it("applies a snapshot when its scheduler config returns to the initial value", async () => {
    const harness = createRuntimeHarness();
    const initialSchedulerConfig = {
      freeActivityDelayMs: 1_500,
      freeActivityDelayJitterMs: 0,
    };
    const runtimeGroups = createRuntimeFreeActivityGroups();
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      schedulerConfig: initialSchedulerConfig,
      freeActivityActionGroups: runtimeGroups,
      triggerBindings: createTestTriggerBindings(),
      random: vi.fn(() => 0),
    });

    const createSnapshot = (generation: number, schedulerConfig: typeof initialSchedulerConfig): PetRuntimeSnapshot => ({
      generation,
      schedulerConfig,
      restDurationOverrides: {},
      feedbackDurationOverrides: {},
      selectedAppliedActionIds: {},
      templateDefinitions: [],
      triggerBindings: createTestTriggerBindings(),
      capabilityDiagnostics: [],
      actionGroups: runtimeGroups,
      freeActivityActionGroups: runtimeGroups,
      availableActionGroupModes: ["free-activity"],
      availableActionCapabilities: [],
      dividerPercent: 50,
      appearance: createTestAppearance(),
    });

    runtime.attach();
    await runtime.dispatch({
      type: "commit-snapshot",
      snapshot: createSnapshot(1, { freeActivityDelayMs: 2_000, freeActivityDelayJitterMs: 0 }),
    });
    await runtime.dispatch({
      type: "commit-snapshot",
      snapshot: createSnapshot(2, initialSchedulerConfig),
    });

    await vi.advanceTimersByTimeAsync(1_499);
    expect(harness.stage.className).toBe("pet-stage pet--idle");
    await vi.advanceTimersByTimeAsync(1);
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");
  });

  it("uses free-activity duration overrides for the active action group", async () => {
    const harness = createRuntimeHarness();
    const random = vi.fn(() => 0.5);
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: { mode: "free-activity" },
      appearance: createTestAppearance(),
      restDurationOverrides: {
        "free-activity": 2_500,
      },
      random,
    });

    runtime.attach();
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");

    await vi.advanceTimersByTimeAsync(2_499);
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");

    await vi.advanceTimersByTimeAsync(1);
    expect(harness.stage.className).toBe("pet-stage pet--idle");
  });

  it("reschedules an active free-activity return when its duration override changes", async () => {
    const harness = createRuntimeHarness();
    const random = vi.fn(() => 0.5);
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: { mode: "free-activity" },
      appearance: createTestAppearance(),
      restDurationOverrides: {
        "free-activity": 2_500,
      },
      random,
    });

    runtime.attach();
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");

    await vi.advanceTimersByTimeAsync(1_000);
    await runtime.dispatch({
      type: "update-rest-duration-overrides",
      restDurationOverrides: {
        "free-activity": 6_000,
      },
    });

    await vi.advanceTimersByTimeAsync(1_500);
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");

    await vi.advanceTimersByTimeAsync(3_499);
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");

    await vi.advanceTimersByTimeAsync(1);
    expect(harness.stage.className).toBe("pet-stage pet--idle");
  });

  it("returns immediately when an active free-activity duration override is shortened below elapsed time", async () => {
    const harness = createRuntimeHarness();
    const random = vi.fn(() => 0.5);
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: { mode: "free-activity" },
      appearance: createTestAppearance(),
      restDurationOverrides: {
        "free-activity": 6_000,
      },
      random,
    });

    runtime.attach();
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");

    await vi.advanceTimersByTimeAsync(4_000);
    await runtime.dispatch({
      type: "update-rest-duration-overrides",
      restDurationOverrides: {
        "free-activity": 2_500,
      },
    });

    expect(harness.stage.className).toBe("pet-stage pet--free-activity");

    await vi.advanceTimersByTimeAsync(0);
    expect(harness.stage.className).toBe("pet-stage pet--idle");
  });

  it("does not reset the idle countdown when free-activity overrides change before entry", async () => {
    const harness = createRuntimeHarness();
    const random = vi
      .fn()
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      actionGroups: createRuntimeFreeActivityGroups(),
      freeActivityActionGroups: createRuntimeFreeActivityGroups(),
      random,
    });

    const idleFireDelayMs = PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS;
    const halfIdleDelayMs = Math.floor(idleFireDelayMs / 2);

    runtime.attach();
    await vi.advanceTimersByTimeAsync(halfIdleDelayMs);
    await runtime.dispatch({
      type: "update-rest-duration-overrides",
      restDurationOverrides: {
        "free-activity": 2_500,
      },
    });

    await vi.advanceTimersByTimeAsync(idleFireDelayMs - halfIdleDelayMs - 1);
    expect(harness.stage.className).toBe("pet-stage pet--idle");

    await vi.advanceTimersByTimeAsync(1);
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");
  });

  it("updates the rendered sprite immediately when the appearance changes", async () => {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
    });

    runtime.attach();
    await runtime.dispatch({
      type: "update-appearance",
      appearance: createDefaultPetAppearanceConfig({
        idle: "/custom-idle.png",
        working: "/working.png",
        "free-activity": "/free-activity.webp",
        "feedback-head-pat": "/feedback-head-pat.webp",
        "feedback-shy": "/feedback-shy.webp",
        "feedback-phone-call": "/feedback-phone-call.webp",
      }),
    });

    expect(
      harness.frontFace
        .querySelector<HTMLImageElement>(".pet-image")
        ?.getAttribute("src"),
    ).toBe("/custom-idle.png");
    expect(
      harness.backFace
        .querySelector<HTMLImageElement>(".pet-image")
        ?.getAttribute("src"),
    ).toBe("/custom-idle.png");
  });
});

describe("ZP-2026-0229 speech playback hold", () => {
  beforeEach(() => vi.useFakeTimers());

  function setup(random: () => number = () => 0) {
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
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      actionGroups: createDistinctRuntimeFreeActivityGroups(),
      freeActivityActionGroups: createDistinctRuntimeFreeActivityGroups(),
      random,
    });
    runtime.attach();
    return { harness, runtime };
  }

  const idleDelayMs = PET_IDLE_REST_DELAY_MS - PET_IDLE_REST_DELAY_JITTER_MS;

  it("keeps the pet idle across two activity intervals while a reply speaks, then waits a whole interval", async () => {
    const { harness, runtime } = setup();
    const idle = "pet-stage pet--idle";

    expect(await runtime.dispatch({ type: "begin-speech-playback", playbackId: "reply-1" })).toMatchObject({ status: "accepted" });
    await vi.advanceTimersByTimeAsync(idleDelayMs * 2 + PET_REST_DURATION_MS);
    expect(harness.stage.className).toBe(idle);
    expect(await runtime.dispatch({ type: "request-free-activity" })).toMatchObject({ status: "ignored", reason: "unavailable-action" });
    await vi.advanceTimersByTimeAsync(idleDelayMs);
    expect(harness.stage.className).toBe(idle);

    expect(await runtime.dispatch({ type: "end-speech-playback", playbackId: "reply-1" })).toMatchObject({ status: "accepted" });
    await vi.advanceTimersByTimeAsync(idleDelayMs - 1);
    expect(harness.stage.className).toBe(idle);
    await vi.advanceTimersByTimeAsync(1);
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");
  });

  it("cuts a running free activity short when the reply begins without drawing the next candidate", async () => {
    const random = vi.fn().mockReturnValueOnce(0).mockReturnValue(0.5);
    const { harness, runtime } = setup(random);
    await vi.advanceTimersByTimeAsync(idleDelayMs);
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");
    const drawsBefore = random.mock.calls.length;

    await runtime.dispatch({ type: "begin-speech-playback", playbackId: "reply-1" });
    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
    expect(harness.stage.className).toBe("pet-stage pet--idle");
    await vi.advanceTimersByTimeAsync(PET_REST_DURATION_MS * 2);
    expect(harness.stage.className).toBe("pet-stage pet--idle");
    // The return itself and the suppressed refresh never touch the shuffle bag.
    expect(random.mock.calls.length).toBe(drawsBefore);

    await runtime.dispatch({ type: "end-speech-playback", playbackId: "reply-1" });
    await vi.advanceTimersByTimeAsync(PET_IDLE_REST_DELAY_MS + PET_IDLE_REST_DELAY_JITTER_MS);
    expect(harness.stage.className).toBe("pet-stage pet--free-activity");
  });

  it("ignores a stale end from another reply and releases the newer hold only once", async () => {
    const { runtime } = setup();
    await runtime.dispatch({ type: "begin-speech-playback", playbackId: "reply-1" });
    await runtime.dispatch({ type: "begin-speech-playback", playbackId: "reply-2" });
    expect(await runtime.dispatch({ type: "end-speech-playback", playbackId: "reply-1" })).toMatchObject({ status: "ignored", reason: "speech-playback-not-active" });
    expect(await runtime.dispatch({ type: "request-free-activity" })).toMatchObject({ status: "ignored" });

    expect(await runtime.dispatch({ type: "end-speech-playback", playbackId: "reply-2" })).toMatchObject({ status: "accepted" });
    expect(await runtime.dispatch({ type: "end-speech-playback", playbackId: "reply-2" })).toMatchObject({ status: "ignored", reason: "speech-playback-not-active" });
  });

  it("does not interrupt working or a leased pose when the reply begins", async () => {
    const { harness, runtime } = setup();
    await runtime.dispatch({ type: "toggle-working" });
    await runtime.dispatch({ type: "begin-speech-playback", playbackId: "reply-1" });
    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
    expect(harness.stage.className).toBe("pet-stage pet--working");
    await runtime.dispatch({ type: "end-speech-playback", playbackId: "reply-1" });
    await vi.advanceTimersByTimeAsync(PET_IDLE_REST_DELAY_MS + PET_IDLE_REST_DELAY_JITTER_MS);
    expect(harness.stage.className).toBe("pet-stage pet--working");
  });

  it("keeps a leased free-activity group through a speech hold without drawing a random activity or arming its return", async () => {
    const random = vi.fn(() => 0);
    const { runtime } = setup(random);
    const shared = {
      actionToken: "free-activity" as const,
      actionGroupId: "user-free-activity-second",
      presenceLeaseId: "speech-lease",
    };
    const before = random.mock.calls.length;
    expect(await runtime.dispatch({ type: "play-action-group", ...shared })).toMatchObject({ status: "accepted" });
    await runtime.dispatch({ type: "begin-speech-playback", playbackId: "reply-1" });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(runtime.getDiagnosticSnapshot().actionGroupId).toBe(shared.actionGroupId);
    expect(await runtime.dispatch({ type: "request-free-activity" })).toMatchObject({ status: "ignored" });
    await runtime.dispatch({ type: "end-speech-playback", playbackId: "reply-1" });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(runtime.getDiagnosticSnapshot().actionGroupId).toBe(shared.actionGroupId);
    expect(random.mock.calls.length).toBe(before);
    expect(await runtime.dispatch({ type: "stop-action-group", ...shared })).toMatchObject({ status: "accepted" });
    await vi.advanceTimersByTimeAsync(idleDelayMs);
    expect(runtime.getDiagnosticSnapshot().actionGroupId).toBe("user-free-activity-first");
  });

  it("keeps the current leased picture until the paragraph ends when an edit removes its group", async () => {
    const { harness, runtime } = setup();
    const target = { actionToken: "free-activity" as const, actionGroupId: "user-free-activity-first", presenceLeaseId: "speech" };
    await runtime.dispatch({ type: "begin-speech-playback", playbackId: "reply" });
    await runtime.dispatch({ type: "play-action-group", ...target });
    await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
    const before = runtime.getDiagnosticSnapshot();
    expect(before.actionGroupId).toBe(target.actionGroupId);
    await runtime.dispatch({ type: "commit-snapshot", snapshot: {
      generation: 1, schedulerConfig: { freeActivityDelayMs: 10000, freeActivityDelayJitterMs: 0 },
      restDurationOverrides: {}, feedbackDurationOverrides: {}, selectedAppliedActionIds: {},
      templateDefinitions: [], triggerBindings: createTestTriggerBindings(), capabilityDiagnostics: [],
      actionGroups: [], freeActivityActionGroups: [], availableActionGroupModes: ["idle"],
      availableActionCapabilities: [], dividerPercent: 50, appearance: createTestAppearance(),
    } });
    expect(runtime.getDiagnosticSnapshot()).toMatchObject({ actionGroupId: before.actionGroupId, assetKey: before.assetKey });
    expect(harness.card.classList.contains(PET_FLIP_TRANSITION_CLASS)).toBe(false);
    expect(await runtime.dispatch({ type: "stop-action-group", ...target })).toMatchObject({ status: "accepted" });
    expect(harness.stage.className).toBe("pet-stage pet--idle");
    await runtime.dispatch({ type: "end-speech-playback", playbackId: "reply" });
  });

  it("pins the requested material of a group without consuming its shuffle bag", async () => {
    const harness = createRuntimeHarness();
    const materials = [
      { id: "pose-a", assetRef: { type: "system" as const, assetId: "a" }, src: "/pose-a.png", enabled: true, isLegacySingleMaterial: false },
      { id: "pose-b", assetRef: { type: "system" as const, assetId: "b" }, src: "/pose-b.png", enabled: true, isLegacySingleMaterial: false },
    ];
    const group: PetRuntimeActionGroup = {
      id: "speaking-group",
      slot: "expression",
      editable: { durationMs: 5_000, selectedAppliedActionId: null },
      materialPool: {
        actionGroupId: "speaking-group",
        usesLegacySingleMaterial: false,
        coverMaterial: materials[1],
        enabledMaterials: materials,
        materials,
      },
      resolvedVisual: { src: "/pose-a.png", hitTestSrc: "/pose-a.png", assetKey: "pose-a" },
      summary: { selectedTemplateFailureReason: null, runtimeSelectedAppliedActionId: null },
    };
    // An unpinned draw with this random lands on pose-a; a pinned id must win instead.
    const random = vi.fn(() => 0.99);
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      performanceProfile: RUNTIME_TEST_PERFORMANCE_PROFILE,
      state: harness.state,
      appearance: createTestAppearance(),
      actionGroups: [group],
      availableActionGroupModes: ["expression"],
      random,
    });
    runtime.attach();
    const drawsBefore = random.mock.calls.length;

    await runtime.dispatch({ type: "play-action-group", actionToken: "expression", actionGroupId: "speaking-group", materialId: "pose-b", presenceLeaseId: "lease-1" });
    expect(runtime.getDiagnosticSnapshot().assetKey).toBe("pose-b");
    expect(random.mock.calls.length).toBe(drawsBefore);

    await runtime.dispatch({ type: "stop-action-group", actionToken: "expression", actionGroupId: "speaking-group", presenceLeaseId: "lease-1" });
    const drawsAfterStop = random.mock.calls.length;
    await runtime.dispatch({ type: "play-action-group", actionToken: "expression", actionGroupId: "speaking-group", materialId: "missing", presenceLeaseId: "lease-2" });
    expect(runtime.getDiagnosticSnapshot().assetKey).toBe("pose-a");
    expect(random.mock.calls.length).toBe(drawsAfterStop + 1);
  });
});
