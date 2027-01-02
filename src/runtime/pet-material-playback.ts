import { resolveClip } from "./pet-clip-resolver";
import type {
  PetClipCandidate,
  PetClipUnavailableReason,
  PetRuntimeClipSource,
  PetRuntimeMaterialSelection,
  PetRuntimePlaybackEvent,
} from "./pet-runtime-contract";
import type { PreparedPetPresentation, createPetRuntimeRenderer } from "./pet-runtime-renderer";

type PlaybackOutcome = Extract<PetRuntimePlaybackEvent, {type: "finished"}>["outcome"];
type FallbackReason = PetClipUnavailableReason | "restricted";
type Renderer = ReturnType<typeof createPetRuntimeRenderer>;

interface MaterialPlayback {
  playbackId: number;
  selection: PetRuntimeMaterialSelection;
  revision: string;
  visible: boolean;
  reason?: FallbackReason;
  controller?: AbortController;
  presentation?: PreparedPetPresentation;
  clipDurationMs?: number;
  stillEndsAtMs?: number;
}

/** The same accepted selection owns preparation, fallback and completion.
 * The scheduler and orchestrator remain responsible for when and where to return. */
export function createPetMaterialPlayback({
  renderer, pauseBreathing, emit, onEnd,
}: {
  renderer: Renderer;
  pauseBreathing: () => void;
  emit?: (event: PetRuntimePlaybackEvent) => void;
  onEnd: (outcome: "completed" | "failed", flip: boolean) => void;
}) {
  let sequence = 0;
  let active: MaterialPlayback | undefined;

  function finish(outcome: PlaybackOutcome = "cancelled"): void {
    if (!active) return;
    const { playbackId, selection, revision, controller } = active;
    active = undefined;
    controller?.abort();
    emit?.({ type: "finished", playbackId, selection, revision, outcome });
  }

  function visible() {
    const current = active;
    if (!current || current.visible) return;
    const { playbackId, selection, revision, presentation, reason } = current;
    const visual = renderer.getHitTestVisual();
    if (visual.transitioning || (current.controller && !presentation)) return;
    if (presentation && visual.clipFrame !== presentation.frame) return;
    if (!presentation && visual.image?.decode && (!visual.image.complete || !visual.image.naturalWidth)) return;
    current.visible = true;
    if (!presentation) {
      // A cached still can render synchronously, just before its owner arms
      // the return timer (including scheduler jitter). Read it before paint.
      queueMicrotask(() => {
        if (active !== current) return;
        const durationMs = current.stillEndsAtMs === undefined ? undefined
          : Math.max(0, current.stillEndsAtMs - performance.now());
        emit?.({ type: "visible", playbackId, selection, revision, presentation: "static", durationMs,
          ...(reason ? { reason } : {}) });
      });
      return;
    }
    const clock = presentation.player.start(atMs => {
      if (active === current) emit?.({ type: "progress", playbackId, selection, revision, atMs });
    });
    emit?.({ type: "visible", playbackId, selection, revision, presentation: "clip",
      durationMs: current.clipDurationMs, atMs: presentation.player.startAtMs });
    void clock.then(result => {
      if (active !== current || result === "cancelled") return;
      onEnd(result === "ended" ? "completed" : "failed", result === "failed" || presentation.kind === "flip");
    });
  }

  async function prepare(
    current: MaterialPlayback,
    candidate: PetClipCandidate,
    source: PetRuntimeClipSource,
    present: (clip?: PreparedPetPresentation) => void,
    startAtMs?: number,
  ) {
    const controller = new AbortController();
    current.controller = controller;
    const { signal } = controller;
    const fallback = (reason: FallbackReason) => {
      if (active !== current || signal.aborted) return;
      current.controller = undefined;
      current.reason = reason;
      controller.abort();
      present();
    };
    // This deadline also covers resolution, e.g. a stalled idle source read.
    const timeout = setTimeout(() => fallback("read-failed"), 2_000);
    signal.addEventListener("abort", () => clearTimeout(timeout), { once: true });
    let clip: PreparedPetPresentation;
    try {
      const result = await resolveClip(source, candidate, current.revision, signal);
      if (signal.aborted) return;
      if (!result.ok) return fallback(result.reason);
      current.clipDurationMs = result.description.frameCount * 1_000 / result.description.fps;
      const requiresIdle = result.description.kind === "idle";
      const matchesIdle = () => {
        const visual = renderer.getHitTestVisual();
        return !visual.transitioning && visual.snapshot?.slot === "idle" && visual.snapshot.src === source.idleSrc
          && visual.image?.getAttribute("src") === source.idleSrc
          && (requiresIdle || (!visual.clipFrame && !visual.hoverLayer && visual.image.complete && visual.image.naturalWidth > 0));
      };
      if (requiresIdle && !matchesIdle()) return fallback("idle-mismatch");
      clip = await renderer.preparePresentation(candidate.clipRef.id, result.description, signal, startAtMs);
      if (signal.aborted) return;
      if (requiresIdle && !matchesIdle()) return fallback("idle-mismatch");
      if (requiresIdle || (clip.player.startAtMs === 0 && result.entryIdleMatch && matchesIdle())) {
        await renderer.settleBreathing(signal, pauseBreathing);
        // The first pose may match even when the last one requires a flip back.
        if (!requiresIdle && matchesIdle()) clip.flipOnEntry = false;
      }
    } catch {
      return fallback("read-failed");
    } finally {
      clearTimeout(timeout);
    }
    if (active !== current || signal.aborted) return;
    current.presentation = clip;
    present(clip);
  }

  return {
    begin(selection: PetRuntimeMaterialSelection | undefined, source: PetRuntimeClipSource | undefined,
      allowed: boolean, present: (clip?: PreparedPetPresentation) => void, previewStartAtMs?: number) {
      finish();
      if (!selection) return present();
      const revision = source?.revision ?? "";
      const playbackId = ++sequence;
      const current: MaterialPlayback = { playbackId, selection, revision, visible: false };
      active = current;
      emit?.({type: "started", playbackId, selection, revision});
      if (active !== current) return;
      if (selection.kind === "clip-candidate") {
        if (source && allowed) {
          void prepare(current, selection, source, present, selection.source === "preview" ? previewStartAtMs : undefined);
          return;
        }
        current.reason = !source ? "missing" : "restricted";
      }
      present();
    },
    get active() { return active; },
    repeatTouch(source: "pet-click.head" | "pet-click.body") {
      if (!active?.selection.userTouch || active.selection.source !== source) return;
      const { playbackId, selection, revision } = active;
      emit?.({ type: "touch-repeat", playbackId, selection, revision });
    },
    get hasClip() { return !!active?.controller; },
    get preparing() { return !!active?.controller && !active.presentation; },
    setStillDuration(remainingMs: number) {
      if (active && !active.presentation) active.stillEndsAtMs = performance.now() + remainingMs;
    },
    visible,
    finish,
  };
}
