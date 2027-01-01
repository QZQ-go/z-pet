import { speechGraphemes } from "./pet-speech-rhythm";

/** Author-authored text attached to an action group.  These values are
 * deliberately plain data so they can be copied into a package without any
 * runtime state, model settings, or local paths. */

export type PetActionLineTrigger = "pet-click.head" | "pet-click.body" | "scheduler.free-activity";
export type PetActionLineTouch = "single" | "repeat";

export interface PetActionRevealPoint {
  graphemeIndex: number;
  atMs: number;
}

export interface PetActionLineBubblePlacement {
  center: { x: number; y: number };
  tip: { x: number; y: number };
}

export interface PetActionLineCue {
  atMs: number;
  text: string;
  revealPoints?: PetActionRevealPoint[];
  bubblePlacement?: PetActionLineBubblePlacement;
}

export interface PetActionSingleLine {
  trigger: PetActionLineTrigger;
  touch?: PetActionLineTouch;
  materialId?: string;
  text: string;
}

export interface PetActionClipLines {
  trigger: "scheduler.free-activity";
  materialId: string;
  clipId: string;
  cues: PetActionLineCue[];
}

export type PetActionLine = PetActionSingleLine | PetActionClipLines;

export interface PetActionMaterialDescription {
  materialId: string;
  description: string;
}

export interface PetActionDescriptionCue {
  atMs: number;
  description: string;
}

export interface PetActionClipDescriptions {
  materialId: string;
  clipId: string;
  cues: PetActionDescriptionCue[];
}

export type PetActionDescription = PetActionMaterialDescription | PetActionClipDescriptions;

export const PET_ACTION_LINE_MAX_CODE_POINTS = 48;
export const PET_ACTION_DESCRIPTION_MAX_CODE_POINTS = 160;
export const PET_ACTION_LINE_MAX_COUNT = 32;
export const PET_ACTION_LINE_DURATION_MS = 3_000;

export function petActionCueEndMs(cues: readonly { atMs: number }[], index: number, durationMs: number): number {
  return Math.min(cues[index].atMs + PET_ACTION_LINE_DURATION_MS, cues[index + 1]?.atMs ?? Infinity, durationMs);
}

export function normalizePetActionText(value: unknown, maxCodePoints: number): string | undefined {
  if (typeof value !== "string") return undefined;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029) return undefined;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return undefined;
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) return undefined;
  }
  const text = value.trim();
  if (!text || [...text].length > maxCodePoints) return undefined;
  return text;
}

function idValue(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const id = value.trim();
  return id.length > 0 ? id : undefined;
}

function cueAtMs(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function finiteNumberInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readBubblePoint(input: unknown, path: string, min: number, max: number) {
  if (!isRecord(input)) return path;
  const extraKey = Object.keys(input).find((key) => key !== "x" && key !== "y");
  if (extraKey !== undefined) return path + "." + extraKey;
  const { x, y } = input;
  if (!Object.prototype.hasOwnProperty.call(input, "x") || !finiteNumberInRange(x, min, max)) return path + ".x";
  if (!Object.prototype.hasOwnProperty.call(input, "y") || !finiteNumberInRange(y, min, max)) return path + ".y";
  return { x, y };
}

function readBubblePlacement(input: unknown): PetActionLineBubblePlacement | string {
  const path = "bubblePlacement";
  if (!isRecord(input)) return path;
  const extraKey = Object.keys(input).find((key) => key !== "center" && key !== "tip");
  if (extraKey !== undefined) return path + "." + extraKey;
  const centerPath = path + ".center";
  const tipPath = path + ".tip";
  if (!Object.prototype.hasOwnProperty.call(input, "center")) return centerPath;
  const center = readBubblePoint(input.center, centerPath, -1, 2);
  if (typeof center === "string") return center;
  if (!Object.prototype.hasOwnProperty.call(input, "tip")) return tipPath;
  const tip = readBubblePoint(input.tip, tipPath, 0, 1);
  if (typeof tip === "string") return tip;
  if (center.x === tip.x && center.y === tip.y) return tipPath;
  return { center, tip };
}

export function isPetActionLineBubblePlacement(input: unknown): input is PetActionLineBubblePlacement {
  return typeof readBubblePlacement(input) !== "string";
}

function clonePetActionLineBubblePlacement(value: PetActionLineBubblePlacement): PetActionLineBubblePlacement {
  return { ...value, center: { ...value.center }, tip: { ...value.tip } };
}

/** The first glyph belongs to the cue itself. Point times use the clip clock. */
export function findPetActionRevealPointIssue(cue: PetActionLineCue, endMs: number): string | undefined {
  if (!("revealPoints" in cue)) return undefined;
  const points = cue.revealPoints;
  if (!Array.isArray(points) || !points.length) return "revealPoints";
  const count = speechGraphemes(cue.text.trim()).length;
  let previousIndex = 0;
  let previousMs = cue.atMs;
  for (const [index, point] of points.entries()) {
    const path = `revealPoints[${index}]`;
    if (!point || typeof point !== "object" || !hasOnlyKeys(point, ["graphemeIndex", "atMs"])) return path;
    if (!Number.isSafeInteger(point.graphemeIndex) || point.graphemeIndex <= previousIndex || point.graphemeIndex >= count) {
      return path + ".graphemeIndex";
    }
    if (!Number.isSafeInteger(point.atMs) || point.atMs <= previousMs || point.atMs >= endMs) return path + ".atMs";
    previousIndex = point.graphemeIndex;
    previousMs = point.atMs;
  }
  return undefined;
}

function cloneRevealPoints(points: PetActionRevealPoint[]): PetActionRevealPoint[] {
  return points.map(({ graphemeIndex, atMs }) => ({ graphemeIndex, atMs }));
}

function readLineCues(values: unknown[]): PetActionLineCue[] | string {
  const cues: PetActionLineCue[] = [];
  for (const [index, value] of values.entries()) {
    const path = `cues[${index}]`;
    if (!isRecord(value) || !hasOnlyKeys(value, ["atMs", "text", "revealPoints", "bubblePlacement"])) return path;
    const candidate = value as Partial<PetActionLineCue>;
    const atMs = cueAtMs(candidate.atMs);
    if (atMs === undefined || (index > 0 && atMs <= cues[index - 1].atMs)) return path + ".atMs";
    const text = normalizePetActionText(candidate.text, PET_ACTION_LINE_MAX_CODE_POINTS);
    if (!text) return path + ".text";
    const cue: PetActionLineCue = { atMs, text };
    if ("revealPoints" in candidate) cue.revealPoints = candidate.revealPoints;
    if ("bubblePlacement" in candidate) {
      const placement = readBubblePlacement(candidate.bubblePlacement);
      if (typeof placement === "string") return path + "." + placement;
      cue.bubblePlacement = placement;
    }
    cues.push(cue);
  }
  // Each point also depends on the next cue's start. The clip duration is
  // checked when resolving the material binding below.
  for (const [index, cue] of cues.entries()) {
    const issue = findPetActionRevealPointIssue(cue, petActionCueEndMs(cues, index, Infinity));
    if (issue) return `cues[${index}].${issue}`;
    if (cue.revealPoints) cue.revealPoints = cloneRevealPoints(cue.revealPoints);
  }
  return cues;
}

function sanitizeDescriptionCue(value: unknown): PetActionDescriptionCue | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  if (!hasOnlyKeys(value as Record<string, unknown>, ["atMs", "description"])) return undefined;
  const candidate = value as Partial<PetActionDescriptionCue>;
  const atMs = cueAtMs(candidate.atMs);
  const description = normalizePetActionText(candidate.description, PET_ACTION_DESCRIPTION_MAX_CODE_POINTS);
  return atMs === undefined || description === undefined ? undefined : { atMs, description };
}

function strictlyIncreasing<T extends { atMs: number }>(cues: T[]): boolean {
  return cues.every((cue, index) => index === 0 || cue.atMs > cues[index - 1].atMs);
}

function hasOnlyKeys(value: object, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

function readPetActionLine(value: unknown): PetActionLine | string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const candidate = value as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(candidate, "bubblePlacement")) return "bubblePlacement";
  const trigger = candidate.trigger;
  if (trigger !== "pet-click.head" && trigger !== "pet-click.body" && trigger !== "scheduler.free-activity") {
    return undefined;
  }
  const hasMaterialId = Object.prototype.hasOwnProperty.call(candidate, "materialId");
  const materialId = idValue(candidate.materialId);
  if (hasMaterialId && !materialId) return undefined;
  const hasText = Object.prototype.hasOwnProperty.call(candidate, "text");
  const hasCues = Object.prototype.hasOwnProperty.call(candidate, "cues");
  if (hasText === hasCues) return undefined;
  if (hasCues) {
    if (!hasOnlyKeys(candidate, ["trigger", "materialId", "clipId", "cues"])) return undefined;
    const clipId = idValue(candidate.clipId);
    if (trigger !== "scheduler.free-activity" || !materialId || !clipId) {
      return undefined;
    }
    if (!Array.isArray(candidate.cues) || candidate.cues.length === 0 || candidate.cues.length > PET_ACTION_LINE_MAX_COUNT) return undefined;
    const cues = readLineCues(candidate.cues);
    if (typeof cues === "string") return cues;
    return { trigger, materialId, clipId, cues };
  }
  if (!hasOnlyKeys(candidate, ["trigger", "touch", "materialId", "text"])) return undefined;
  const text = normalizePetActionText(candidate.text, PET_ACTION_LINE_MAX_CODE_POINTS);
  if (text === undefined) return undefined;
  const touch = candidate.touch === "single" || candidate.touch === "repeat" ? candidate.touch : undefined;
  if (Object.prototype.hasOwnProperty.call(candidate, "touch") &&
    (trigger === "scheduler.free-activity" || touch === undefined)) return undefined;
  return {
    trigger,
    ...(touch ? { touch } : {}),
    ...(materialId ? { materialId } : {}),
    text,
  };
}

export function sanitizePetActionLine(value: unknown): PetActionLine | undefined {
  const line = readPetActionLine(value);
  return typeof line === "string" ? undefined : line;
}

export function sanitizePetActionLines(value: unknown, options?: ActionTextOptions<PetActionLine>): PetActionLine[] | undefined {
  return sanitizeActionTextEntries(value, readPetActionLine, (line) =>
    "cues" in line ? JSON.stringify([line.materialId, line.clipId]) : undefined, options);
}

function readPetActionDescription(value: unknown): PetActionDescription | string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const candidate = value as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(candidate, "bubblePlacement")) return "bubblePlacement";
  const materialId = idValue(candidate.materialId);
  if (!materialId) return undefined;
  const hasDescription = Object.prototype.hasOwnProperty.call(candidate, "description");
  const hasCues = Object.prototype.hasOwnProperty.call(candidate, "cues");
  if (hasDescription === hasCues) return undefined;
  if (hasCues) {
    if (!hasOnlyKeys(candidate, ["materialId", "clipId", "cues"])) return undefined;
    const clipId = idValue(candidate.clipId);
    if (!clipId || !Array.isArray(candidate.cues) || candidate.cues.length === 0 || candidate.cues.length > PET_ACTION_LINE_MAX_COUNT) return undefined;
    const misplaced = candidate.cues.findIndex((cue: unknown) => isRecord(cue) && Object.prototype.hasOwnProperty.call(cue, "bubblePlacement"));
    if (misplaced >= 0) return "cues[" + misplaced + "].bubblePlacement";
    const cues = Array.from(candidate.cues, sanitizeDescriptionCue);
    if (cues.some((cue) => !cue) || !strictlyIncreasing(cues as PetActionDescriptionCue[])) return undefined;
    return { materialId, clipId, cues: cues as PetActionDescriptionCue[] };
  }
  if (Object.prototype.hasOwnProperty.call(candidate, "clipId") || !hasOnlyKeys(candidate, ["materialId", "description"])) return undefined;
  const description = normalizePetActionText(candidate.description, PET_ACTION_DESCRIPTION_MAX_CODE_POINTS);
  return description === undefined ? undefined : { materialId, description };
}

export function sanitizePetActionDescription(value: unknown): PetActionDescription | undefined {
  const description = readPetActionDescription(value);
  return typeof description === "string" ? undefined : description;
}

export function sanitizePetActionDescriptions(
  value: unknown, options?: ActionTextOptions<PetActionDescription>,
): PetActionDescription[] | undefined {
  return sanitizeActionTextEntries(value, readPetActionDescription, (description) =>
    JSON.stringify([description.materialId, "cues" in description ? description.clipId : null]), options);
}

export type ActionTextOptions<T> = {
  accepts?: (entry: T, index: number) => boolean;
  onInvalid?: (index: number, path?: string) => void;
};

export function petActionClipDurationMs(clip: { frameCount: number; fps: number }): number {
  return clip.frameCount * 1000 / clip.fps;
}

export function findPetActionTextReferenceIssue(
  entry: PetActionLine | PetActionDescription,
  materials: readonly { id: string; clipRef?: { id: string } }[],
  clips?: Readonly<Record<string, { frameCount: number; fps: number }>>,
): string | undefined {
  if (typeof entry.materialId !== "string") return undefined;
  const material = materials.find((candidate) => candidate.id === entry.materialId);
  if (!material) return "materialId";
  if (!("cues" in entry)) return undefined;
  if (material.clipRef?.id !== entry.clipId) return "clipId";
  if (!clips || !Object.prototype.hasOwnProperty.call(clips, entry.clipId)) return "clipId";
  const clip = clips[entry.clipId];
  if (!clip || !Number.isFinite(clip.frameCount) || clip.frameCount <= 0 || !Number.isFinite(clip.fps) || clip.fps <= 0) return "clipId";
  const durationMs = petActionClipDurationMs(clip);
  for (const [index, cue] of entry.cues.entries()) {
    if (cue.atMs >= durationMs) return `cues[${index}].atMs`;
    if ("revealPoints" in cue && cue.revealPoints) {
      const point = cue.revealPoints.findIndex(({ atMs }) => atMs >= durationMs);
      if (point >= 0) return `cues[${index}].revealPoints[${point}].atMs`;
    }
  }
  return undefined;
}

function sanitizeActionTextEntries<T extends PetActionLine | PetActionDescription>(
  value: unknown,
  sanitizeEntry: (value: unknown) => T | string | undefined,
  getKey: (entry: T) => string | undefined,
  options?: ActionTextOptions<T>,
): T[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return undefined;
  const entries: T[] = [];
  let sentenceCount = 0;
  const keys = new Set<string>();
  for (const [index, candidate] of value.entries()) {
    const entry = sanitizeEntry(candidate);
    if (!entry || typeof entry === "string" || options?.accepts?.(entry, index) === false) {
      options?.onInvalid?.(index, typeof entry === "string" ? entry : undefined);
      continue;
    }
    const key = getKey(entry);
    const count = "cues" in entry ? entry.cues.length : 1;
    if ((key !== undefined && keys.has(key)) || sentenceCount + count > PET_ACTION_LINE_MAX_COUNT) {
      options?.onInvalid?.(index);
      continue;
    }
    if (key !== undefined) keys.add(key);
    entries.push(entry);
    sentenceCount += count;
  }
  return entries;
}

export function clonePetActionLines(lines: PetActionLine[] | undefined): PetActionLine[] | undefined {
  return lines?.map((line) => "cues" in line
    ? { ...line, cues: line.cues.map((cue) => ({
      ...cue,
      ...(cue.revealPoints ? { revealPoints: cloneRevealPoints(cue.revealPoints) } : {}),
      ...(cue.bubblePlacement ? { bubblePlacement: clonePetActionLineBubblePlacement(cue.bubblePlacement) } : {}),
    })) }
    : { ...line });
}

export function clonePetActionDescriptions(descriptions: PetActionDescription[] | undefined): PetActionDescription[] | undefined {
  return descriptions?.map((description) => "cues" in description
    ? { ...description, cues: description.cues.map((cue) => ({ ...cue })) }
    : { ...description });
}
