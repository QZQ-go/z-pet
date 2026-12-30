import type { PetRuntimeMaterialSelection, PetRuntimePlaybackEvent } from "../runtime/pet-runtime-contract";
import type { PetInteractionHost, PetInteractionResult, PetTouchPart } from "../shell/pet-interaction";
import { desktopPetSettings } from "../state/pet-interaction-settings";
import type { PetPreferences } from "../state/pet-preferences-types";
import type { PetActionClipLines, PetActionLineTrigger, PetActionSingleLine } from "../suite/pet-action-lines";
import {
  currentPetActionCueIndex,
  drawPetActionLineRandom,
  findPetActionClipLines,
  PET_ACTION_LINE_DURATION_MS,
  selectPetActionLine,
} from "../suite/pet-action-line-selection";
import { createPetInteractionObserver, type PetInteractionObservation } from "./pet-interaction-observation";
import { projectPetInteractionAction } from "./runtime-projection";

const TOUCH_INTERVAL_MS = 450;
const MAX_TOUCH_RUN_MS = 3_000;
const TOUCH_LINE_COOLDOWN_MS = 3_000;
const TOUCH_REPLY_TIMEOUT_MS = 2_500;
const ACTIVITY_LINE_COOLDOWN_MS = 90_000;
const ACTIVITY_LINE_CHANCE = 0.25;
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
  nextActivity: number;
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
  bubble?: { local: boolean; hide(): void };
  visible: boolean;
  clipId?: string;
  sequence?: PetActionClipLines;
  atMs: number;
  cueIndex: number;
  activityPoints: number[];
  activitySpoken?: boolean;
}

export type PresentPetLine = (text: string, onDisplayed: () => void) => () => void;

/** One owner for a desktop action's speaking opportunity. The runtime always
 * owns the pose and end time. Trials, chat stages and debug commands stay out. */
export function createDesktopPetInteractions({
  initialPreferences, host, present, now = Date.now, random = drawPetActionLineRandom,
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

  function show(playing: Playback, text: string, line?: PetActionSingleLine | PetActionClipLines, cueIndex?: number) {
    if (current !== playing || (line && !playing.settings.actionLinesEnabled)) return;
    playing.bubble?.hide();
    let timer: Timer | undefined;
    let displayed = false;
    let release: (() => void) | undefined;
    const bubble = {
      local: !!line,
      hide() {
        if (playing.bubble !== bubble) return;
        playing.bubble = undefined;
        clearTimeout(timer);
        release?.();
      },
    };
    playing.bubble = bubble;
    release = present(text, () => {
      if (current !== playing || playing.bubble !== bubble || displayed) return;
      displayed = true;
      if (playing.touch) {
        playing.touch.spoken = true;
        clearTimeout(playing.decideTimer);
      }
      if (line) {
        playing.history.previous.set(lineKey(playing), text);
        if (playing.touch) playing.history.nextTouch = now() + TOUCH_LINE_COOLDOWN_MS;
        else if (!playing.activitySpoken) {
          playing.activitySpoken = true;
          playing.history.nextActivity = now() + ACTIVITY_LINE_COOLDOWN_MS;
        }
      }
      playing.observation?.confirm(line && playing.action.lines.indexOf(line), cueIndex);
      timer = setTimeout(bubble.hide, PET_ACTION_LINE_DURATION_MS);
    });
  }

  function takeTouch(source: TouchSource, group: string): TouchRun {
    const time = now();
    const part = source === "pet-click.head" ? "head" : "body";
    if (!run || time - run.last > TOUCH_INTERVAL_MS) {
      run = { started: time, last: time, source, group, touches: [part], total: 1, repeated: false, spoken: false };
    } else {
      run.repeated = run.source === source && run.group === group;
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
    if (current !== playing || touch.spoken || touch.last - touch.started > MAX_TOUCH_RUN_MS) return;
    function useLocal() {
      if (!playing.settings.actionLinesEnabled || now() < playing.history.nextTouch) return;
      const candidate = single(playing, touch.source);
      if (candidate) show(playing, candidate.text, candidate);
    }
    if (!playing.settings.touchAi) return useLocal();
    const observation = playing.observation = observe(playing);
    // The host also enforces its per-suite single flight and billing cooldown.
    // A blocked model can still acknowledge a locally displayed fallback.
    let expired = false;
    function settle(result: PetInteractionResult) {
      if (current !== playing || expired) return;
      // Placement can wait for a stable cheek anchor or a native window move.
      // An offered answer retains its deadline until it is actually visible.
      if (result.status === "reply") return show(playing, result.text);
      clearTimeout(playing.decideTimer);
      if (result.status === "fallback") useLocal();
    }
    playing.decideTimer = setTimeout(() => {
      if (current !== playing || touch.spoken) return;
      expired = true;
      playing.bubble?.hide();
      observation.expireAnswer();
      useLocal();
    }, TOUCH_REPLY_TIMEOUT_MS);
    void observation.touch([...touch.touches], touch.total).then(settle);
  }

  function visibleTouch(playing: Playback, touch: TouchRun) {
    const countMatters = playing.action.lines.some(line => line.trigger === touch.source && "text" in line
      && line.touch && (!line.materialId || line.materialId === playing.action.materialId));
    // Exactly 450 ms still belongs to the same run.
    const wait = playing.settings.touchAi || countMatters ? touch.last + TOUCH_INTERVAL_MS + 1 - now() : 0;
    if (wait > 0) playing.decideTimer = setTimeout(() => decideTouch(playing, touch), wait);
    else decideTouch(playing, touch);
  }

  function progress(playing: Playback, atMs: number) {
    if (!playing.visible || !playing.clipId || atMs < playing.atMs) return;
    playing.atMs = atMs;
    const points = playing.activityPoints;
    if (points.length && points[0] <= atMs) {
      while (points.length && points[0] <= atMs) points.shift();
      playing.observation?.activity(playing.clipId, atMs);
    }
    const sequence = playing.sequence;
    if (!sequence) return;
    const index = currentPetActionCueIndex(sequence.cues, atMs);
    if (index === -1) {
      playing.bubble?.hide();
    } else if (index > playing.cueIndex) {
      playing.cueIndex = index;
      show(playing, sequence.cues[index].text, sequence, index);
    }
  }

  function collectActivityPoints(playing: Playback) {
    const { clipId, action } = playing;
    if (!clipId || !playing.observation) return;
    const stages = action.descriptions.find(item => "cues" in item
      && item.materialId === action.materialId && item.clipId === clipId);
    const descriptions = stages && "cues" in stages ? stages.cues : [];
    playing.activityPoints = [...descriptions, ...playing.sequence?.cues ?? []]
      .map(cue => cue.atMs).filter(at => at > playing.atMs).sort((a, b) => a - b);
  }

  function visibleActivity(playing: Playback, presentation: "clip" | "static") {
    const { action, selection, settings } = playing;
    const clipId = presentation === "clip" ? selection.clipRef?.id : undefined;
    playing.clipId = clipId;
    if (settings.activityContext) {
      playing.observation = observe(playing);
      playing.observation.activity(clipId, 0);
    }
    if (settings.actionLinesEnabled && now() >= playing.history.nextActivity) {
      const candidate = clipId ? findPetActionClipLines(action.lines, action.materialId, clipId)
        : single(playing, "scheduler.free-activity");
      if (candidate && random() < ACTIVITY_LINE_CHANCE) {
        if ("cues" in candidate) playing.sequence = candidate;
        else show(playing, candidate.text, candidate);
      }
    }
    collectActivityPoints(playing);
    if (clipId) progress(playing, 0);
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
      history = { nextTouch: 0, nextActivity: 0, previous: new Map() };
      histories.set(settings.suiteId, history);
    }
    current = {
      playbackId, selection, action, settings, history, visible: false,
      touch: touch ? takeTouch(source, selection.actionGroupId) : undefined,
      atMs: 0, cueIndex: -1, activityPoints: [],
    };
  }

  return {
    handle(event: PetRuntimePlaybackEvent) {
      if (disposed) return;
      if (event.type === "started") return start(event.playbackId, event.selection);
      if (current?.playbackId !== event.playbackId) return;
      if (event.type === "finished") return finish(event.outcome === "completed");
      if (event.type === "progress") return progress(current, event.atMs);
      if (current.visible) return;
      current.visible = true;
      if (current.touch) visibleTouch(current, current.touch);
      else visibleActivity(current, event.presentation);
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
        collectActivityPoints(current);
        if (current.bubble?.local) current.bubble.hide();
      }
      if (current.touch && current.settings.touchAi && !settings.touchAi) return interrupt();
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
