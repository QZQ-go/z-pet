import {
  clonePetActionDescriptions, clonePetActionLines, PET_ACTION_LINE_MAX_COUNT, petActionClipDurationMs,
  type PetActionClipDescriptions, type PetActionClipLines, type PetActionLine, type PetActionDescription,
} from "../suite/pet-action-lines";
import { findPetActionClipLines } from "../suite/pet-action-line-selection";
import type { PetSuite } from "../suite/pet-suite-model";
import { validatePetActionDescriptions, validatePetActionLines } from "../action-authoring/pet-action-text-validation";
import { clipMaterials } from "./action-editor-clip-draft";
import { renderClipMarkers, renderClipRows, renderClipTimeline } from "./action-editor-clip-view";

/** Keep in-progress inputs outside the validated suite. The preview reads the
 * same cloned lines on every painted frame, including while paused. */
export function createClipTimelineDraft(suite: PetSuite, target: ReturnType<typeof clipMaterials>[number]) {
  const { actionGroupId, materialId, clip } = target;
  const clipId = target.material.clipRef?.id;
  const group = suite.actionGroupsV2?.groups.find(candidate => candidate.id === actionGroupId);
  if (!group || !clipId || !clip) return;
  const lines = clonePetActionLines(group.lines) ?? [];
  const descriptions = clonePetActionDescriptions(group.descriptions) ?? [];
  const line: PetActionClipLines = findPetActionClipLines(lines, materialId, clipId) ?? {
    materialId, clipId, trigger: "scheduler.free-activity", cues: [],
  };
  const description = descriptions.find((item): item is PetActionClipDescriptions =>
    "cues" in item && item.materialId === materialId && item.clipId === clipId) ?? { materialId, clipId, cues: [] };
  if (!lines.includes(line)) lines.push(line);
  if (!descriptions.includes(description)) descriptions.push(description);
  const snapshot = () => JSON.stringify([line.cues, description.cues]);
  const initial = snapshot();
  return {
    lines, descriptions, cues: line.cues, descriptionCues: description.cues,
    materials: clipMaterials(suite).filter(entry => entry.actionGroupId === actionGroupId).map(entry => ({
      id: entry.materialId,
      label: entry.name,
      clipId: entry.material.clipRef?.id,
      durationMs: entry.clip && petActionClipDurationMs(entry.clip),
    })),
    maxMs: Math.ceil(petActionClipDurationMs(clip)) - 1,
    changed: () => initial !== snapshot(),
    text: () => ({
      lines: lines.filter(item => item !== line || line.cues.length > 0),
      descriptions: descriptions.filter(item => item !== description || description.cues.length > 0),
    }),
  };
}

export type ClipTimelineDraft = NonNullable<ReturnType<typeof createClipTimelineDraft>>;

function count(entries: readonly (PetActionLine | PetActionDescription)[]): number {
  return entries.reduce((total, item) => total + ("cues" in item ? item.cues.length : 1), 0);
}

function insertByTime<T extends { atMs: number }>(cues: T[], cue: T): number {
  const next = cues.findIndex(item => item.atMs > cue.atMs);
  const index = next < 0 ? cues.length : next;
  cues.splice(index, 0, cue);
  return index;
}

export function mountClipTimeline(
  host: HTMLElement, draft: ClipTimelineDraft,
  options: { seek(atMs: number, play: boolean): void; onEdit(): void; notice: HTMLElement },
) {
  let atMs = 0;
  let playable = false;
  let pendingSeek = false;
  host.innerHTML = renderClipTimeline(draft);
  const range = host.querySelector<HTMLInputElement>("[data-clip-timeline-range]")!;
  const output = host.querySelector<HTMLElement>("[data-clip-timeline-time]")!;
  const track = host.querySelector<HTMLElement>("[data-clip-timeline-track]")!;
  const rows = host.querySelector<HTMLElement>("[data-clip-timeline-rows]")!;
  const { notice } = options;

  function progress(value: number) {
    atMs = Math.max(0, Math.min(draft.maxMs, Math.floor(value)));
    const label = `${(atMs / 1000).toFixed(3)} 秒`;
    range.value = String(atMs);
    range.setAttribute("aria-valuetext", label);
    output.textContent = label;
  }

  function seek(value: number, play = false) {
    if (!Number.isSafeInteger(value) || value < 0 || value > draft.maxMs) return;
    progress(value);
    if (playable) options.seek(atMs, play);
    else pendingSeek = true;
  }

  function setPlayable(enabled: boolean) {
    playable = enabled;
    if (enabled && pendingSeek) {
      pendingSeek = false;
      options.seek(atMs, false);
    }
    for (const button of rows.querySelectorAll<HTMLButtonElement>("[data-clip-cue-trial]")) {
      button.disabled = !enabled;
    }
  }

  function clearError() {
    const field = host.querySelector('[aria-invalid="true"]');
    field?.removeAttribute("aria-invalid");
    field?.removeAttribute("aria-describedby");
  }

  function validate(): boolean {
    clearError();
    const { lines, descriptions } = draft.text();
    const error = validatePetActionLines(lines, draft.materials)[0] ?? validatePetActionDescriptions(descriptions, draft.materials)[0];
    if (!error) return true;
    notice.textContent = error.message;
    const [list, entryIndex, kind, cueIndex, property] = error.path.split(".");
    const isLine = list === "lines";
    const entry = (isLine ? lines : descriptions)[Number(entryIndex)];
    if (kind !== "cues" || !entry || !("cues" in entry)) return false;
    if (entry.cues !== draft.cues && entry.cues !== draft.descriptionCues) return false;
    const prefix = isLine ? "clip-cue" : "clip-description-cue";
    const selector = `[data-${prefix}-${property === "atMs" ? "time" : "text"}="${cueIndex}"]`;
    const field = host.querySelector<HTMLElement>(selector);
    if (field) {
      notice.textContent = `第 ${Number(cueIndex) + 1} ${isLine ? "句" : "条阶段描述"} · ${error.message}`;
      field.setAttribute("aria-invalid", "true");
      field.setAttribute("aria-describedby", notice.id);
      field.focus();
    }
    return false;
  }

  function renderRows(focus?: string) {
    rows.innerHTML = renderClipRows(draft);
    track.innerHTML = renderClipMarkers(draft);
    setPlayable(playable);
    if (focus) {
      options.onEdit();
      host.querySelector<HTMLElement>(focus)?.focus();
    }
  }

  rows.addEventListener("focusin", event => {
    if (event.target instanceof HTMLElement) event.target.scrollIntoView?.({ block: "nearest" });
  });

  host.addEventListener("input", event => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) || input.disabled) return;
    if (input === range) return seek(range.valueAsNumber);
    const row = input.closest<HTMLElement>("[data-clip-timeline-cue], [data-clip-description-cue]");
    if (!row) return;
    const cue = row.dataset.clipTimelineCue !== undefined
      ? draft.cues[Number(row.dataset.clipTimelineCue)] : draft.descriptionCues[Number(row.dataset.clipDescriptionCue)];
    if (input instanceof HTMLInputElement && input.type === "number") {
      cue.atMs = input.valueAsNumber;
    } else if ("text" in cue) cue.text = input.value;
    else cue.description = input.value;
    track.innerHTML = renderClipMarkers(draft);
    clearError();
    options.onEdit();
  });

  host.addEventListener("click", event => {
    const button = event.target instanceof Element ? event.target.closest("button") : null;
    if (!button || button.disabled) return;
    const data = button.dataset;
    const row = button.closest<HTMLElement>("[data-clip-timeline-cue], [data-clip-description-cue]");
    const isLine = data.clipAddLineAt !== undefined || data.clipCueMarker !== undefined || row?.dataset.clipTimelineCue !== undefined;
    const cues = isLine ? draft.cues : draft.descriptionCues;
    const inputSelector = (index: number) => isLine
      ? `[data-clip-cue-text="${index}"]` : `[data-clip-description-cue-text="${index}"]`;
    const index = Number(data.clipCueMarker ?? data.clipDescriptionMarker ?? row?.dataset.clipTimelineCue ?? row?.dataset.clipDescriptionCue);
    if (data.clipCueRemove !== undefined || data.clipDescriptionRemove !== undefined) {
      cues.splice(index, 1);
      const add = isLine ? "[data-clip-add-line-at]" : "[data-clip-add-description-at]";
      renderRows(cues.length ? inputSelector(Math.min(index, cues.length - 1)) : add);
      return;
    }
    const adding = data.clipAddLineAt !== undefined || data.clipAddDescriptionAt !== undefined;
    if (adding || data.clipMoveHere !== undefined) {
      const existing = cues.findIndex(item => item.atMs === atMs);
      if (existing !== -1) {
        host.querySelector<HTMLElement>(inputSelector(existing))?.focus();
        notice.textContent = isLine ? "这个时点已有台词。" : "这个时点已有阶段描述。";
        return;
      }
      if (adding && count(isLine ? draft.lines : draft.descriptions) >= PET_ACTION_LINE_MAX_COUNT) {
        notice.textContent = `每组最多 ${PET_ACTION_LINE_MAX_COUNT} ${isLine ? "句台词" : "条描述"}。`;
        return;
      }
      seek(atMs);
      let next: number;
      if (isLine) {
        const text = adding ? "" : draft.cues.splice(index, 1)[0].text;
        next = insertByTime(draft.cues, { atMs, text });
      } else {
        const description = adding ? "" : draft.descriptionCues.splice(index, 1)[0].description;
        next = insertByTime(draft.descriptionCues, { atMs, description });
      }
      renderRows(inputSelector(next));
      return;
    }
    if (cues[index]) {
      if (data.clipCueTrial !== undefined && !validate()) return;
      seek(cues[index].atMs, data.clipCueTrial !== undefined);
    }
  });

  renderRows();
  progress(0);
  return { progress, setPlayable, validate, currentTime: () => atMs };
}
