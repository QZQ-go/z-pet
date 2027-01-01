import { PET_ACTION_LINE_DURATION_MS, petActionCueEndMs, type PetActionLineCue } from "./pet-action-lines";
import { currentPetActionCueIndex } from "./pet-action-line-selection";
import { speechBeatMs, speechGraphemes } from "./pet-speech-rhythm";

const READING_MS = 600;

export type PetActionLinePlan = readonly {
  text: string;
  atMs: number;
  endMs: number;
  steps: readonly { atMs: number; prefix: string }[];
}[];

function planCue({ text, atMs, revealPoints }: PetActionLineCue, endMs: number) {
  const letters = speechGraphemes(text);
  const beats = [0];
  for (let i = 1; i < letters.length; i++) {
    beats.push(beats[i - 1] + speechBeatMs(letters[i - 1]));
  }

  // Scale the whole interval between two authored glyphs. Rounding individual
  // delays would drift past the target frame, especially in a short cue.
  const times = [atMs];
  function fillThrough(last: number, targetMs: number) {
    const first = times.length - 1;
    const span = targetMs - times[first];
    for (let i = first + 1; i < last; i++) {
      times[i] = times[first] + span * (beats[i] - beats[first]) / (beats[last] - beats[first]);
    }
    times[last] = targetMs;
  }
  for (const point of revealPoints ?? []) fillThrough(point.graphemeIndex, point.atMs);

  // Only the unpinned tail yields to reading time. Very short windows can
  // expose several graphemes on the same paint, including the entire line.
  const pin = times.length - 1;
  const last = letters.length - 1;
  if (last > pin) {
    const available = Math.max(0, endMs - READING_MS - times[pin]);
    fillThrough(last, times[pin] + Math.min(available, beats[last] - beats[pin]));
  }
  let prefix = "";
  const steps = letters.map((letter, i) => {
    prefix += letter;
    return { atMs: times[i], prefix };
  });
  return { text, atMs, endMs, steps };
}

export function planPetActionClipLines(cues: readonly PetActionLineCue[], durationMs: number): PetActionLinePlan {
  return cues.map((cue, index) => planCue(cue, petActionCueEndMs(cues, index, durationMs)));
}

export function planPetActionLine(text: string, durationMs = PET_ACTION_LINE_DURATION_MS): PetActionLinePlan {
  return planPetActionClipLines([{ atMs: 0, text }], durationMs);
}

/** Stateless so a seek, late placement and a jump across pages sample the same ink. */
export function petActionLineAt(plan: PetActionLinePlan, atMs: number) {
  const cueIndex = currentPetActionCueIndex(plan, atMs);
  if (cueIndex < 0) return;
  const { text, endMs, steps } = plan[cueIndex];
  const next = steps.findIndex(step => step.atMs > atMs);
  const complete = next === -1;
  return {
    cueIndex, text, complete,
    prefix: complete ? text : steps[next - 1].prefix,
    nextAtMs: complete ? endMs : steps[next].atMs,
  };
}

/** Stills alone run a local clock. Start this only when the surface is ready
 * to reveal its first glyph. A late timer catches up instead of adding drift. */
export function playPetActionLine(text: string, { durationMs, reducedMotion, show, onEnd }: {
  durationMs?: number;
  reducedMotion?: boolean;
  show(prefix: string): void;
  onEnd(): void;
}) {
  const plan = planPetActionLine(text, durationMs);
  const started = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  function advance() {
    const elapsed = performance.now() - started;
    const line = petActionLineAt(plan, elapsed);
    if (!line) return onEnd();
    const next = reducedMotion ? plan[0].endMs : line.nextAtMs;
    timer = setTimeout(advance, Math.ceil(next - elapsed));
    show(reducedMotion ? text : line.prefix);
  }
  advance();
  return () => clearTimeout(timer);
}
