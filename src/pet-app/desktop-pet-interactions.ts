import type { PetRuntimeMaterialSelection, PetRuntimePlaybackEvent } from "../runtime/pet-runtime-contract";
import type { PetInteractionHost, PetInteractionResult, PetTouchPart } from "../shell/pet-interaction";
import { desktopPetSettings } from "../state/pet-interaction-settings";
import type { PetPreferences } from "../state/pet-preferences-types";
import type { PetActionClipLines, PetActionLineBubblePlacement, PetActionLineTrigger, PetActionSingleLine } from "../suite/pet-action-lines";
import {
  petActionLineAt, planPetActionClipLines, playPetActionLine, type PetActionLinePlan,
} from "../suite/pet-action-line-timing";
import {
  drawPetActionLineRandom,
  findPetActionClipLines,
  selectPetActionLine,
} from "../suite/pet-action-line-selection";
import { createPetInteractionObserver, type PetInteractionObservation } from "./pet-interaction-observation";
import { projectPetInteractionAction } from "./runtime-projection";

const TOUCH_INTERVAL_MS = 450;
const MAX_TOUCH_RUN_MS = 3_000;
const TOUCH_LINE_COOLDOWN_MS = 3_000;
const TOUCH_REPLY_TIMEOUT_MS = 2_500;
const MAX_TOUCH_HISTORY = 8;

type Timer = ReturnType<typeof setTimeout>;
type Action = NonNullable<ReturnType<typeof projectPetInteractionAction>>;

type TouchSource = Exclude<PetActionLineTrigger, "scheduler.free-activity">;
interface TouchRun {
  started: number;
  last: number;
  source: TouchSource;
  group: string;
  touches: PetTouchPart[];
  total: number;
  repeated: boolean;
  spoken: boolean;
}

interface LineHistory {
  nextTouch: number;
  previous: Map<string, string>;
}

interface Playback {
  playbackId: number;
  selection: PetRuntimeMaterialSelection;
  action: Action;
  settings: ReturnType<typeof desktopPetSettings>;
  history: LineHistory;
  touch?: TouchRun;
  observation?: PetInteractionObservation;
  decideTimer?: Timer;
  answerDeadline?: number;
  bubble?: { local: boolean; reveal(prefix: string): void; hide(): void };
  endsAt?: number;
  visible: boolean;
  clipId?: string;
  sequence?: { line: PetActionClipLines; plan: PetActionLinePlan };
  atMs: number;
  cueIndex: number;
  stageTimes: number[];
}

interface PlacedPetLine {
  reducedMotion: boolean;
  show(prefix: string): boolean;
}

export type PresentPetLine = (
  text: string, onPlaced: (view: PlacedPetLine) => void, placement?: PetActionLineBubblePlacement,
) => () => void;

/** One owner for a desktop action's speaking opportunity. The runtime always
 * owns the pose and end time. Trials, chat stages and debug commands stay out. */
export function createDesktopPetInteractions({
  initialPreferences, host, present, now = () => performance.now(), random = drawPetActionLineRandom,
}: {
  initialPreferences: PetPreferences;
  host: PetInteractionHost;
  present: PresentPetLine;
  now?: () => number;
  random?: () => number;
}) {
  let preferences = initialPreferences;
  let current: Playback | undefined;
  let run: TouchRun | undefined;
  let visible = true;
  let occupied = false;
  let disposed = false;
  const histories = new Map<string, LineHistory>();
  const observer = createPetInteractionObserver(host);

  function finish(completed = false) {
    const playing = current;
    if (!playing) return;
    current = undefined;
    clearTimeout(playing.decideTimer);
    playing.bubble?.hide();
    if (completed && !playing.touch) playing.observation?.activity(playing.clipId, playing.atMs, true);
    else playing.observation?.cancel();
  }

  function interrupt() {
    run = undefined;
    observer.invalidate();
    finish();
  }

  function observe(playing: Playback) {
    return observer.open({
      suiteId: playing.settings.suiteId,
      playbackId: playing.playbackId,
      interactionId: crypto.randomUUID(),
      actionGroupId: playing.selection.actionGroupId,
      materialId: playing.action.materialId,
    });
  }

  function lineKey(playing: Playback) {
    return playing.selection.source + ":" + playing.selection.actionGroupId;
  }

  function single(playing: Playback, trigger: PetActionLineTrigger) {
    return selectPetActionLine(playing.action.lines, {
      trigger,
      materialId: playing.action.materialId,
      touch: playing.touch && (playing.touch.repeated ? "repeat" : "single"),
      previousText: playing.history.previous.get(lineKey(playing)),
      random,
    });
  }

  function show(playing: Playback, text: string, line?: PetActionSingleLine | PetActionClipLines,
    clip?: { cueIndex: number; prefix: string }) {
    if (current !== playing || (line && !playing.settings.actionLinesEnabled)) return;
    playing.bubble?.hide();
    const lineIndex = line && playing.action.lines.indexOf(line);
    let surface: PlacedPetLine | undefined;
    let pending = clip?.prefix;
    let visiblePrefix = "";
    let stopClock: (() => void) | undefined;
    let release: (() => void) | undefined;
    const bubble = {
      local: !!line,
      reveal(prefix: string) {
        if (current !== playing || playing.bubble !== bubble || prefix === visiblePrefix) return;
        // While a native move is pending only the latest painted frame matters.
        if (!surface) {
          pending = prefix;
          return;
        }
        // Native placement can finish before an overdue timeout task. Only
        // that task may retire an unspoken answer and start a local fallback.
        if (playing.answerDeadline !== undefined && now() >= playing.answerDeadline) return bubble.hide();
        const shown = surface.show(prefix);
        if (playing.bubble !== bubble) return;
        if (!shown) return interrupt();
        if (!visiblePrefix) {
          if (playing.touch) {
            playing.touch.spoken = true;
            playing.answerDeadline = undefined;
            clearTimeout(playing.decideTimer);
            if (line) playing.history.nextTouch = now() + TOUCH_LINE_COOLDOWN_MS;
          }
          if (line) playing.history.previous.set(lineKey(playing), text);
        }
        visiblePrefix = prefix;
        if (visiblePrefix === text) {
          // The actual paint may be later than the last scheduled glyph.
          if (clip) playing.observation?.activity(playing.clipId, playing.atMs);
          playing.observation?.confirm(lineIndex, clip?.cueIndex);
        }
      },
      hide() {
        if (playing.bubble !== bubble) return;
        playing.bubble = undefined;
        stopClock?.();
        release?.();
      },
    };
    playing.bubble = bubble;
    const onPlaced = (view: PlacedPetLine) => {
      if (current !== playing || playing.bubble !== bubble || surface) return;
      surface = view;
      if (pending !== undefined) return bubble.reveal(pending);
      stopClock = playPetActionLine(text, {
        durationMs: playing.endsAt === undefined ? undefined : playing.endsAt - now(),
        reducedMotion: view.reducedMotion,
        show: bubble.reveal,
        onEnd: bubble.hide,
      });
      // The first reveal runs synchronously and can already lose the surface.
      if (playing.bubble !== bubble) stopClock();
    };
    const placement = clip && line && "cues" in line ? line.cues[clip.cueIndex].bubblePlacement : undefined;
    release = placement ? present(text, onPlaced, placement) : present(text, onPlaced);
    if (playing.bubble !== bubble) release();
  }

  function takeTouch(source: TouchSource, group: string, time = now()): TouchRun {
    const part = source === "pet-click.head" ? "head" : "body";
    // A touch source has a single binding. A different group for the same
    // source means the binding changed, even if the previous pose has ended.
    if (!run || time - run.last > TOUCH_INTERVAL_MS || (run.source === source && run.group !== group)) {
      run = { started: time, last: time, source, group, touches: [part], total: 1, repeated: false, spoken: false };
    } else {
      run.repeated = run.source === source;
      run.last = time;
      run.source = source;
      run.group = group;
      run.total++;
      run.touches.push(part);
      if (run.touches.length > MAX_TOUCH_HISTORY) run.touches.shift();
    }
    return run;
  }

  function decideTouch(playing: Playback, touch: TouchRun) {
    const endsAt = playing.endsAt ?? Infinity;
    if (current !== playing || touch.spoken || touch.last - touch.started > MAX_TOUCH_RUN_MS || now() >= endsAt) return;
    function useLocal() {
      if (!playing.settings.actionLinesEnabled || now() < playing.history.nextTouch || now() >= endsAt) return;
      const candidate = single(playing, touch.source);
      if (candidate) show(playing, candidate.text, candidate);
    }
    if (!playing.settings.touchAi) return useLocal();
    const observation = playing.observation = observe(playing);
    // The host also enforces its per-suite single flight and billing cooldown.
    // A blocked model can still acknowledge a locally displayed fallback.
    const started = now();
    const deadline = Math.min(started + TOUCH_REPLY_TIMEOUT_MS, endsAt);
    playing.answerDeadline = deadline;
    function expireAnswer() {
      if (current !== playing || playing.answerDeadline === undefined) return;
      if (now() >= endsAt) return finish();
      playing.answerDeadline = undefined;
      clearTimeout(playing.decideTimer);
      playing.bubble?.hide();
      observation.expireAnswer();
      useLocal();
    }
    function settle(result: PetInteractionResult) {
      if (current !== playing || playing.answerDeadline === undefined) return;
      // Placement can wait for a stable cheek anchor or a native window move.
      // An offered answer retains its deadline until it is actually visible.
      if (result.status === "reply") {
        if (now() >= deadline) return expireAnswer();
        return show(playing, result.text);
      }
      playing.answerDeadline = undefined;
      clearTimeout(playing.decideTimer);
      if (result.status === "fallback") useLocal();
    }
    playing.decideTimer = setTimeout(expireAnswer, Math.ceil(deadline - started));
    void observation.touch([...touch.touches], touch.total, () => now() < deadline).then(settle);
  }

  function visibleTouch(playing: Playback, touch: TouchRun) {
    const countMatters = playing.action.lines.some(line => line.trigger === touch.source && "text" in line
      && line.touch && (!line.materialId || line.materialId === playing.action.materialId));
    // Recheck the last touch when the timer fires. A repeat may extend this
    // window, but cannot reopen it or replace an answer once decided.
    function decideWhenQuiet() {
      const wait = touch.last + TOUCH_INTERVAL_MS + 1 - now();
      if (wait > 0) playing.decideTimer = setTimeout(decideWhenQuiet, Math.ceil(wait));
      else decideTouch(playing, touch);
    }
    if (playing.settings.touchAi || countMatters) decideWhenQuiet();
    else decideTouch(playing, touch);
  }

  function progress(playing: Playback, atMs: number) {
    if (!playing.visible || !playing.clipId || atMs < playing.atMs) return;
    playing.atMs = atMs;
    const points = playing.stageTimes;
    if (points.length && points[0] <= atMs) {
      while (points.length && points[0] <= atMs) points.shift();
      playing.observation?.activity(playing.clipId, atMs);
    }
    const sequence = playing.sequence;
    if (!sequence) return;
    const cue = petActionLineAt(sequence.plan, atMs);
    if (!cue) {
      playing.bubble?.hide();
    } else if (cue.cueIndex !== playing.cueIndex) {
      playing.cueIndex = cue.cueIndex;
      show(playing, cue.text, sequence.line, cue);
    } else {
      playing.bubble?.reveal(cue.prefix);
    }
  }

  function visibleActivity(playing: Playback, event: Extract<PetRuntimePlaybackEvent, { type: "visible" }>) {
    const { action, selection, settings } = playing;
    const clipId = event.presentation === "clip" ? selection.clipRef?.id : undefined;
    playing.clipId = clipId;
    playing.atMs = clipId ? event.atMs ?? 0 : 0;
    if (settings.activityContext) {
      playing.observation = observe(playing);
      playing.observation.activity(clipId, playing.atMs);
      const stages = action.descriptions.find(item => "cues" in item
        && item.materialId === action.materialId && item.clipId === clipId);
      if (stages && "cues" in stages) {
        playing.stageTimes = stages.cues.map(cue => cue.atMs).filter(at => at > playing.atMs);
      }
    }
    if (settings.actionLinesEnabled) {
      const candidate = clipId ? findPetActionClipLines(action.lines, action.materialId, clipId)
        : single(playing, "scheduler.free-activity");
      if (candidate && random() < settings.freeActivityLineChancePercent / 100) {
        if ("cues" in candidate) {
          playing.sequence = { line: candidate, plan: planPetActionClipLines(candidate.cues, event.durationMs ?? Infinity) };
        }
        else show(playing, candidate.text, candidate);
      }
    }
    if (clipId) progress(playing, playing.atMs);
  }

  function start(playbackId: number, selection: PetRuntimeMaterialSelection) {
    observer.invalidate();
    finish();
    const { source } = selection;
    const touch = selection.userTouch && (source === "pet-click.head" || source === "pet-click.body");
    if (!touch) run = undefined;
    if (!visible || occupied || (!touch && source !== "automatic")) return;
    const action = projectPetInteractionAction(preferences, selection);
    if (!action) {
      run = undefined;
      return;
    }
    const settings = desktopPetSettings(preferences);
    let history = histories.get(settings.suiteId);
    if (!history) {
      history = { nextTouch: 0, previous: new Map() };
      histories.set(settings.suiteId, history);
    }
    current = {
      playbackId, selection, action, settings, history, visible: false,
      touch: touch ? takeTouch(source, selection.actionGroupId) : undefined,
      atMs: 0, cueIndex: -1, stageTimes: [],
    };
  }

  return {
    handle(event: PetRuntimePlaybackEvent) {
      if (disposed) return;
      if (event.type === "started") return start(event.playbackId, event.selection);
      if (current?.playbackId !== event.playbackId) return;
      if (event.type === "finished") return finish(event.outcome === "completed");
      if (event.type === "touch-repeat") {
        const { touch } = current;
        const { selection } = event;
        const time = now();
        if (touch && selection.userTouch && selection.source === touch.source && selection.actionGroupId === touch.group
          && selection.suiteId === current.selection.suiteId && time - touch.last <= TOUCH_INTERVAL_MS) {
          takeTouch(touch.source, touch.group, time);
        }
        return;
      }
      if (event.type === "progress") return progress(current, event.atMs);
      if (current.visible) return;
      current.visible = true;
      if ((current.touch || event.presentation === "static") && event.durationMs !== undefined) {
        const remaining = event.durationMs - (event.atMs ?? 0);
        if (remaining <= 0) return;
        current.endsAt = now() + remaining;
      }
      if (current.touch) visibleTouch(current, current.touch);
      else visibleActivity(current, event);
    },
    update(next: PetPreferences) {
      const switched = next.suiteLibrary.activeSuiteId !== preferences.suiteLibrary.activeSuiteId;
      const settings = desktopPetSettings(next);
      if (!current?.touch && !settings.activityContext) observer.invalidate();
      preferences = next;
      for (const id of histories.keys()) {
        if (!next.suiteLibrary.suites.some(suite => suite.id === id)) histories.delete(id);
      }
      if (switched) return interrupt();
      if (!current) return;
      if (current.action.revision !== projectPetInteractionAction(next, current.selection)?.revision) return interrupt();
      // Enabling a preference never replays or reports the previous action.
      if (!settings.actionLinesEnabled) {
        current.settings.actionLinesEnabled = false;
        current.sequence = undefined;
        if (current.bubble?.local) current.bubble.hide();
      }
      if (current.touch && current.settings.touchAi && !settings.touchAi) {
        if (!current.bubble?.local) return interrupt();
        current.settings.touchAi = false;
        current.observation?.cancel();
        current.observation = undefined;
      }
      if (!current.touch && !settings.activityContext) {
        current.settings.activityContext = false;
        current.observation?.cancel();
        current.observation = undefined;
      }
    },
    setVisible(value: boolean) {
      visible = value;
      if (!value) interrupt();
    },
    setOccupied(value: boolean) {
      occupied = value;
      if (value) interrupt();
    },
    interrupt,
    dispose() {
      disposed = true;
      interrupt();
    },
  };
}
