import { petActionCueEndMs } from "./pet-action-lines";
import type {
  PetActionClipLines,
  PetActionLine,
  PetActionLineTouch,
  PetActionLineTrigger,
  PetActionSingleLine,
} from "./pet-action-lines";

export { PET_ACTION_LINE_DURATION_MS } from "./pet-action-lines";

interface LineSelection {
  trigger: PetActionLineTrigger;
  materialId: string;
  touch?: PetActionLineTouch;
  previousText?: string;
  random?: () => number;
}

/** Use a separate draw from the scheduler and the material shuffle bag. */
export function drawPetActionLineRandom(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] / 0x1_0000_0000;
}

/** Keep the original entry so a visible bubble can acknowledge its exact index. */
export function selectPetActionLine(
  lines: readonly PetActionLine[],
  { trigger, materialId, touch, previousText, random = drawPetActionLineRandom }: LineSelection,
): PetActionSingleLine | undefined {
  let best = -1;
  const matches: PetActionSingleLine[] = [];
  for (const line of lines) {
    if (!("text" in line) || line.trigger !== trigger) continue;
    if (line.materialId && line.materialId !== materialId) continue;
    if (line.touch && line.touch !== touch) continue;
    // A material-specific reaction wins over a group-wide count match.
    const score = (line.materialId ? 2 : 0) + (line.touch ? 1 : 0);
    if (score < best) continue;
    if (score > best) matches.length = 0;
    best = score;
    matches.push(line);
  }
  const fresh = matches.filter(line => line.text !== previousText);
  const pool = fresh.length ? fresh : matches;
  return pool.length > 1 ? pool[Math.floor(random() * pool.length)] : pool[0];
}

export function findPetActionClipLines(
  lines: readonly PetActionLine[], materialId: string, clipId: string,
): PetActionClipLines | undefined {
  return lines.find((line): line is PetActionClipLines =>
    "cues" in line && line.materialId === materialId && line.clipId === clipId);
}

/** Recompute from the displayed frame, including after a seek or a dropped page. */
export function currentPetActionCueIndex(cues: readonly { atMs: number; endMs?: number }[], atMs: number): number {
  for (let index = cues.length - 1; index >= 0; index--) {
    if (atMs < cues[index].atMs) continue;
    const endMs = cues[index].endMs ?? petActionCueEndMs(cues, index, Infinity);
    return atMs < endMs ? index : -1;
  }
  return -1;
}
