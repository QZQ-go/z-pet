import {
  normalizePetActionText, PET_ACTION_LINE_MAX_CODE_POINTS,
  type PetActionLineCue, type PetActionRevealPoint,
} from "../suite/pet-action-lines";
import { speechGraphemes } from "../suite/pet-speech-rhythm";

export function cueGraphemes(cue: PetActionLineCue): string[] {
  const text = normalizePetActionText(cue.text, PET_ACTION_LINE_MAX_CODE_POINTS);
  return text ? speechGraphemes(text) : [];
}

function commonLengths(before: string[], after: string[]): number[][] {
  const lengths = Array.from({ length: before.length + 1 }, () => Array<number>(after.length + 1).fill(0));
  for (let i = 0; i < before.length; i++) {
    for (let j = 0; j < after.length; j++) {
      lengths[i + 1][j + 1] = before[i] === after[j]
        ? lengths[i][j] + 1 : Math.max(lengths[i][j + 1], lengths[i + 1][j]);
    }
  }
  return lengths;
}

/** Keep a glyph only if every longest common subsequence matches it to the
 * same position. Inserting one more … into …… must not silently move a beat. */
function uniqueMatches(before: string[], after: string[]): number[] {
  const left = commonLengths(before, after);
  const right = commonLengths([...before].reverse(), [...after].reverse());
  const longest = left[before.length][after.length];
  return before.map((glyph, i) => {
    const suffix = right[before.length - i - 1];
    let match = -1;
    for (let j = 0; j <= after.length; j++) {
      if (left[i][j] + suffix[after.length - j] === longest) return -1; // Could skip this glyph.
      if (glyph !== after[j] || left[i][j] + 1 + suffix[after.length - j - 1] !== longest) continue;
      if (match !== -1) return -1;
      match = j;
    }
    return match;
  });
}

/** Retain the author's last explicit assignment through intermediate edits
 * (including an empty text field or number input). Only cues are serialized. */
export function createClipAlignment() {
  const sources = new WeakMap<PetActionRevealPoint, { glyphs: string[]; index: number }>();
  const starts = new WeakMap<PetActionLineCue, number>();
  const selected = new WeakMap<PetActionLineCue, number>();

  function editText(cue: PetActionLineCue, value: string) {
    const before = cueGraphemes(cue);
    cue.text = value;
    const after = cueGraphemes(cue);
    const matches = new Map<string[], number[]>();
    for (const point of cue.revealPoints ?? []) {
      const source = sources.get(point) ?? { glyphs: before, index: point.graphemeIndex };
      sources.set(point, source);
      const positions = matches.get(source.glyphs) ?? uniqueMatches(source.glyphs, after);
      matches.set(source.glyphs, positions);
      point.graphemeIndex = positions[source.index];
    }
    if (selected.has(cue)) selected.set(cue, 0);
  }

  function moveCue(cue: PetActionLineCue, atMs: number) {
    if (Number.isSafeInteger(cue.atMs)) starts.set(cue, cue.atMs);
    cue.atMs = atMs;
    const start = starts.get(cue);
    if (start === undefined || !Number.isSafeInteger(atMs)) return;
    for (const point of cue.revealPoints ?? []) point.atMs += atMs - start;
  }

  function glyph(point: PetActionRevealPoint, glyphs: string[]) {
    const source = sources.get(point);
    return source ? source.glyphs[source.index] : glyphs[point.graphemeIndex];
  }

  function pin(cue: PetActionLineCue, index: number, atMs: number, replace?: PetActionRevealPoint) {
    const points = cue.revealPoints ??= [];
    const current = replace ?? points.find(point => point.graphemeIndex === index);
    const next = { graphemeIndex: index, atMs };
    if (current) points.splice(points.indexOf(current), 1);
    const following = points.findIndex(point => point.graphemeIndex > index);
    points.splice(following === -1 ? points.length : following, 0, next);
  }

  function remove(cue: PetActionLineCue, pointIndex: number) {
    cue.revealPoints?.splice(pointIndex, 1);
    if (!cue.revealPoints?.length) delete cue.revealPoints;
  }

  return { selected, editText, moveCue, glyph, pin, remove };
}
