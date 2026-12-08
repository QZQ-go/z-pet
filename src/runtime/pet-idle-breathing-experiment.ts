import { emit } from "@tauri-apps/api/event";
import type {
  PetIdleAnimationDriver,
  PetIdleAnimationDriverExperiment,
} from "./pet-idle-animation-driver";

interface IdleBreathingExperiment {
  mode: PetIdleAnimationDriverExperiment;
  sampleMs: number | null;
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
    const { writes, ...driverState } = snapshot;
    const image = stage.querySelector<HTMLImageElement>(
      '.pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame img',
    );
    void emit("idle-breathing-experiment-sample", {
      phase,
      ...driverState,
      styleWrites: writes,
      timestampMs: performance.now(),
      visible: document.visibilityState === "visible",
      viewport: [window.innerWidth, window.innerHeight],
      dpr: window.devicePixelRatio,
      image: image?.complete && image.naturalWidth > 0 ? {
        src: image.currentSrc || image.src,
        width: image.naturalWidth,
        height: image.naturalHeight,
      } : null,
    }).catch((error: unknown) => console.warn("Idle breathing sample failed", error));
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
