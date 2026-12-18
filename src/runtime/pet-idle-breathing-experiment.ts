import { emit } from "@tauri-apps/api/event";
import type {
  PetIdleAnimationDriver,
  PetIdleAnimationDriverExperiment,
} from "./pet-idle-animation-driver";

export const IDLE_BREATHING_EXPERIMENT_EVENT = "idle-breathing-experiment-sample";

interface IdleBreathingExperiment {
  mode: PetIdleAnimationDriverExperiment;
  sampleMs: number | null;
  targetFps?: number | null;
}

export function readIdleBreathingExperiment(stage: HTMLElement): IdleBreathingExperiment | undefined {
  const view = stage.ownerDocument.defaultView as (Window & {
    __zpetIdleBreathingExperiment?: IdleBreathingExperiment;
  }) | null;
  return view?.__zpetIdleBreathingExperiment;
}

export function sampleIdleBreathingExperiment(
  stage: HTMLElement,
  driver: PetIdleAnimationDriver,
  sampleMs: number,
): () => void {
  function report(phase: "start" | "end"): void {
    const snapshot = driver.getExperimentSnapshot();
    if (!snapshot) return;
    emitIdleBreathingExperimentEvent(stage, {
      phase,
      ...snapshot,
      timestampMs: performance.now(),
      visible: document.visibilityState === "visible",
      event: "snapshot",
    });
  }

  let endTimer: number | undefined;
  const startTimer = window.setTimeout(() => {
    report("start");
    endTimer = window.setTimeout(() => report("end"), sampleMs);
  }, 4_000);
  return () => {
    window.clearTimeout(startTimer);
    window.clearTimeout(endTimer);
  };
}

export function emitIdleBreathingExperimentEvent(
  stage: HTMLElement,
  event: Record<string, unknown>,
): void {
  const stageBounds = stage.getBoundingClientRect();
  const image = stage.querySelector<HTMLImageElement>(
    '.pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame img',
  );
  const { writes, ...driverState } = event;
  void emit(IDLE_BREATHING_EXPERIMENT_EVENT, {
    ...driverState,
    styleWrites: writes,
    viewport: [window.innerWidth, window.innerHeight],
    stage: [stageBounds.x, stageBounds.y, stageBounds.width, stageBounds.height],
    dpr: window.devicePixelRatio,
    image: image?.complete && image.naturalWidth > 0 ? {
      src: image.currentSrc || image.src,
      width: image.naturalWidth,
      height: image.naturalHeight,
    } : null,
  }).catch((error: unknown) => console.warn("Idle breathing probe event failed", error));
}
