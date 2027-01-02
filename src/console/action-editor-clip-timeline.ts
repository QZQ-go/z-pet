import {
  clonePetActionDescriptions, clonePetActionLines, isPetActionLineBubblePlacement, normalizePetActionText,
  PET_ACTION_LINE_MAX_CODE_POINTS, type PetActionLineCue, type PetActionLineBubblePlacement,
  PET_ACTION_LINE_MAX_COUNT, petActionClipDurationMs, petActionCueEndMs,
  type PetActionClipDescriptions, type PetActionClipLines, type PetActionLine, type PetActionDescription,
} from "../suite/pet-action-lines";
import { currentPetActionCueIndex, findPetActionClipLines } from "../suite/pet-action-line-selection";
import { isBuiltinPetSuite } from "../suite/pet-suite-policy";
import type { PetSuite } from "../suite/pet-suite-model";
import {
  validateCueAlignment, validatePetActionDescriptions, validatePetActionLines, type ActionLineValidationError,
} from "../action-authoring/pet-action-text-validation";
import { createClipAlignment } from "./action-editor-clip-alignment";
import { clipMaterials } from "./action-editor-clip-draft";
import { renderClipAlignment, renderClipMarkers, renderClipRows, renderClipTimeline } from "./action-editor-clip-view";

/** Keep in-progress inputs outside the validated suite and rebuild the preview
 * when the draft changes, including while paused. */
export function createClipTimelineDraft(suite: PetSuite, target: ReturnType<typeof clipMaterials>[number]) {
  const { actionGroupId, materialId, clip } = target;
  const clipId = target.material.clipRef?.id;
  const group = suite.actionGroupsV2?.groups.find(candidate => candidate.id === actionGroupId);
  if (!group || !clipId || !clip || target.headPat) return;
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
  const durationMs = petActionClipDurationMs(clip);
  const alignment = createClipAlignment();
  const preview = { ...line };
  const previewLines = lines.map(item => item === line ? preview : item);
  const previewRows: PetActionLineCue[] = [];
  const pointIssues = new Map<number, ActionLineValidationError>();

  // Keep unfinished edits in the dialog. The player always sees a valid,
  // normalized sequence, with automatic timing while a point needs repair.
  function refreshPreview() {
    pointIssues.clear();
    previewRows.length = 0;
    let previous = -1;
    const valid = line.cues.flatMap((cue, row) => {
      const { atMs } = cue;
      const text = normalizePetActionText(cue.text, PET_ACTION_LINE_MAX_CODE_POINTS);
      if (!text || !Number.isSafeInteger(atMs) || atMs <= previous || atMs >= durationMs) return [];
      previous = atMs;
      previewRows.push(cue);
      return [{ ...cue, text, row }];
    });
    preview.cues = valid.map(({ row, ...cue }, index) => {
      const end = petActionCueEndMs(valid, index, durationMs);
      const issue = validateCueAlignment(cue, end);
      if (issue) {
        pointIssues.set(row, issue);
        delete cue.revealPoints;
      }
      if (!isPetActionLineBubblePlacement(cue.bubblePlacement)) delete cue.bubblePlacement;
      return cue;
    });
  }
  refreshPreview();
  return {
    lines, descriptions, cues: line.cues, descriptionCues: description.cues,
    readOnly: isBuiltinPetSuite(suite), alignment, pointIssues, previewLines, previewRows, refreshPreview,
    materials: clipMaterials(suite).filter(entry => entry.actionGroupId === actionGroupId).map(entry => ({
      id: entry.materialId,
      label: entry.name,
      clipId: entry.material.clipRef?.id,
      durationMs: entry.clip && petActionClipDurationMs(entry.clip),
    })),
    maxMs: Math.ceil(durationMs) - 1,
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
  let positioning: PetActionLineCue | undefined;
  host.innerHTML = renderClipTimeline(draft);
  const range = host.querySelector<HTMLInputElement>("[data-clip-timeline-range]")!;
  const output = host.querySelector<HTMLElement>("[data-clip-timeline-time]")!;
  const track = host.querySelector<HTMLElement>("[data-clip-timeline-track]")!;
  const rows = host.querySelector<HTMLElement>("[data-clip-timeline-rows]")!;
  const { notice } = options;
  const { alignment, readOnly } = draft;

  function updatePositionControls() {
    for (const button of rows.querySelectorAll<HTMLButtonElement>("[data-clip-bubble-position]")) {
      const cue = draft.cues[Number(button.dataset.clipBubblePosition)];
      button.disabled = !playable || !draft.previewRows.includes(cue);
      button.setAttribute("aria-pressed", String(positioning === cue));
      const reset = button.parentElement!.querySelector<HTMLButtonElement>("[data-clip-bubble-reset]")!;
      reset.hidden = !("bubblePlacement" in cue);
    }
  }

  function endPositioning() {
    if (!positioning) return;
    positioning = undefined;
    updatePositionControls();
  }

  // The preview sequence can omit unfinished rows. Always edit the original
  // cue object, also when the same words occur twice or a cue changes order.
  function bubbleEdit(cueIndex: number) {
    const cue = draft.previewRows[cueIndex];
    if (!cue || cue !== positioning || !playable || readOnly) return;
    const opener = rows.querySelector<HTMLButtonElement>(`[data-clip-bubble-position="${draft.cues.indexOf(cue)}"]`)!;
    return {
      opener,
      commit(value: PetActionLineBubblePlacement) {
        if (positioning !== cue || !playable) return;
        cue.bubblePlacement = value;
        edited();
      },
    };
  }

  function progress(value: number) {
    atMs = Math.max(0, Math.min(draft.maxMs, Math.floor(value)));
    const label = `${(atMs / 1000).toFixed(3)} 秒`;
    range.value = String(atMs);
    range.setAttribute("aria-valuetext", label);
    output.textContent = label;
  }

  function seek(value: number, play = false) {
    if (!Number.isSafeInteger(value) || value < 0 || value > draft.maxMs) return;
    if (play || (positioning && draft.previewRows[currentPetActionCueIndex(draft.previewRows, value)] !== positioning)) {
      endPositioning();
    }
    progress(value);
    if (playable) options.seek(atMs, play);
    else pendingSeek = true;
  }

  function setPlayable(enabled: boolean) {
    playable = enabled;
    if (!enabled) positioning = undefined;
    updatePositionControls();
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
    const [list, entryIndex, kind, cueIndex, property, pointIndex] = error.path.split(".");
    const isLine = list === "lines";
    const entry = (isLine ? lines : descriptions)[Number(entryIndex)];
    if (kind !== "cues" || !entry || !("cues" in entry)) return false;
    if (entry.cues !== draft.cues && entry.cues !== draft.descriptionCues) return false;
    const prefix = isLine ? "clip-cue" : "clip-description-cue";
    const selector = `[data-${prefix}-${property === "atMs" ? "time" : "text"}="${cueIndex}"]`;
    let field = host.querySelector<HTMLElement>(selector);
    if (property === "bubblePlacement") {
      const row = rows.querySelector<HTMLElement>(`[data-clip-timeline-cue="${cueIndex}"]`)!;
      field = row.querySelector("[data-clip-bubble-position]:enabled") ?? row.querySelector("[data-clip-bubble-reset]");
    }
    if (property === "revealPoints") {
      const cue = draft.cues[Number(cueIndex)];
      if (!alignment.selected.has(cue)) alignment.selected.set(cue, 0);
      renderAlignment();
      const row = rows.querySelector<HTMLElement>(`[data-clip-timeline-cue="${cueIndex}"]`)!;
      field = row.querySelector<HTMLElement>(`[data-clip-point="${pointIndex}"] button:enabled`)
        ?? row.querySelector("[data-clip-align]");
    }
    if (field) {
      notice.textContent = `第 ${Number(cueIndex) + 1} ${isLine ? "句" : "条阶段描述"} · ${error.message}`;
      field.setAttribute("aria-invalid", "true");
      field.setAttribute("aria-describedby", notice.id);
      field.focus();
    }
    return false;
  }

  function renderAlignment() {
    for (const row of rows.querySelectorAll<HTMLElement>("[data-clip-timeline-cue]")) {
      const index = Number(row.dataset.clipTimelineCue);
      const cue = draft.cues[index];
      const issue = draft.pointIssues.get(index);
      const open = alignment.selected.has(cue);
      row.querySelector("[data-clip-align]")!.setAttribute("aria-expanded", String(open));
      const error = row.querySelector<HTMLElement>("[data-clip-point-error]")!;
      const message = issue?.message ?? "";
      if (error.textContent !== message) error.textContent = message;
      const section = row.querySelector<HTMLElement>("[data-clip-alignment]")!;
      section.hidden = !open;
      section.innerHTML = open ? renderClipAlignment(draft, cue, issue?.path) : "";
    }
    track.innerHTML = renderClipMarkers(draft);
  }

  function edited() {
    clearError();
    draft.refreshPreview();
    if (positioning && draft.previewRows[currentPetActionCueIndex(draft.previewRows, atMs)] !== positioning) {
      positioning = undefined;
    }
    updatePositionControls();
    renderAlignment();
    options.onEdit();
  }

  function renderRows(focus?: string) {
    rows.innerHTML = renderClipRows(draft);
    setPlayable(playable);
    if (focus) {
      edited();
      host.querySelector<HTMLElement>(focus)?.focus();
    } else {
      renderAlignment();
    }
  }

  rows.addEventListener("focusin", event => {
    // Keep keyboard focus below the sticky timeline. Scrolling a pressed
    // button here can move it away from the pointer before pointerup.
    if (event.target instanceof HTMLElement && !event.target.matches(":active")) {
      event.target.scrollIntoView?.({ block: "nearest" });
    }
  });

  host.addEventListener("input", event => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) || input.disabled) return;
    if (input === range) return seek(range.valueAsNumber);
    if (readOnly) return;
    const row = input.closest<HTMLElement>("[data-clip-timeline-cue], [data-clip-description-cue]");
    if (!row) return;
    const cue = row.dataset.clipTimelineCue !== undefined
      ? draft.cues[Number(row.dataset.clipTimelineCue)] : draft.descriptionCues[Number(row.dataset.clipDescriptionCue)];
    if (input instanceof HTMLInputElement && input.type === "number") {
      if ("text" in cue) alignment.moveCue(cue, input.valueAsNumber);
      else cue.atMs = input.valueAsNumber;
    } else if ("text" in cue) alignment.editText(cue, input.value);
    else cue.description = input.value;
    edited();
  });

  rows.addEventListener("keydown", event => {
    const target = event.target;
    if (!(target instanceof HTMLButtonElement) || !target.hasAttribute("data-clip-grapheme")) return;
    const glyphs = [...target.parentElement!.querySelectorAll<HTMLButtonElement>("[data-clip-grapheme]:enabled")];
    const current = glyphs.indexOf(target);
    const direction: Record<string, number> = {
      ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: glyphs.length - 1,
    };
    if (!(event.key in direction)) return;
    event.preventDefault();
    glyphs[direction[event.key]]?.click();
  });

  function align(row: HTMLElement, button: HTMLButtonElement) {
    const data = button.dataset;
    const cue = draft.cues[Number(row.dataset.clipTimelineCue)];
    const selected = alignment.selected.get(cue);
    if (data.clipAlign !== undefined) {
      if (selected === undefined) alignment.selected.set(cue, 0);
      else alignment.selected.delete(cue);
      renderAlignment();
      if (selected === undefined) {
        row.querySelector<HTMLElement>("[data-clip-alignment] button:enabled")?.scrollIntoView?.({ block: "nearest" });
      }
      return;
    }
    const index = Number(button.closest<HTMLElement>("[data-clip-point]")?.dataset.clipPoint);
    const point = cue.revealPoints?.[index];
    if (data.clipPointSeek !== undefined && point) return seek(point.atMs);
    if (readOnly) return;
    if (data.clipGrapheme !== undefined) {
      alignment.selected.set(cue, Number(data.clipGrapheme));
      renderAlignment();
      row.querySelector<HTMLButtonElement>(`[data-clip-grapheme="${data.clipGrapheme}"]`)?.focus();
      return;
    }
    let focus = "[data-clip-point-pin]";
    if (data.clipPointPin !== undefined && selected) {
      alignment.pin(cue, selected, atMs);
    } else if (point && data.clipPointRemove !== undefined) {
      alignment.remove(cue, index);
      focus = `[data-clip-point="${Math.min(index, (cue.revealPoints?.length ?? 0) - 1)}"] [data-clip-point-remove]`;
    } else if (point && data.clipPointReassign !== undefined && selected) {
      alignment.pin(cue, selected, point.atMs, point);
    } else if (point && data.clipPointMove !== undefined) {
      point.atMs = atMs;
      focus = `[data-clip-point="${index}"] [data-clip-point-move]`;
    } else return;
    edited();
    (row.querySelector<HTMLElement>(focus) ?? row.querySelector<HTMLElement>("[data-clip-align]"))?.focus();
  }

  host.addEventListener("click", event => {
    const button = event.target instanceof Element ? event.target.closest("button") : null;
    if (!button || button.disabled) return;
    const data = button.dataset;
    if (data.clipPointMarker !== undefined) return seek(Number(data.clipPointMarker));
    const row = button.closest<HTMLElement>("[data-clip-timeline-cue], [data-clip-description-cue]");
    if (row && (data.clipAlign !== undefined || button.closest("[data-clip-alignment]"))) return align(row, button);
    const isLine = data.clipAddLineAt !== undefined || data.clipCueMarker !== undefined || row?.dataset.clipTimelineCue !== undefined;
    const cues = isLine ? draft.cues : draft.descriptionCues;
    const inputSelector = (index: number) => isLine
      ? `[data-clip-cue-text="${index}"]` : `[data-clip-description-cue-text="${index}"]`;
    const index = Number(data.clipCueMarker ?? data.clipDescriptionMarker ?? row?.dataset.clipTimelineCue ?? row?.dataset.clipDescriptionCue);
    const adding = data.clipAddLineAt !== undefined || data.clipAddDescriptionAt !== undefined;
    const removing = data.clipCueRemove !== undefined || data.clipDescriptionRemove !== undefined;
    if (!readOnly && data.clipBubblePosition !== undefined) {
      const cue = draft.cues[index];
      if (positioning === cue) {
        endPositioning();
        options.onEdit();
      } else {
        positioning = cue;
        updatePositionControls();
        button.focus();
        seek(cue.atMs);
      }
      return;
    }
    if (!readOnly && data.clipBubbleReset !== undefined) {
      const cue = draft.cues[index];
      if (positioning === cue) endPositioning();
      delete cue.bubblePlacement;
      edited();
      const opener = row!.querySelector<HTMLButtonElement>("[data-clip-bubble-position]")!;
      (opener.disabled ? row!.querySelector<HTMLElement>("[data-clip-cue-text]") : opener)?.focus();
      return;
    }
    if (readOnly || (!adding && !removing && data.clipMoveHere === undefined)) {
      if (data.clipCueTrial !== undefined && !draft.previewRows.includes(draft.cues[index])) {
        validate();
        return;
      }
      if (cues[index]) seek(cues[index].atMs, data.clipCueTrial !== undefined);
      return;
    }
    if (removing) {
      cues.splice(index, 1);
      const add = isLine ? "[data-clip-add-line-at]" : "[data-clip-add-description-at]";
      renderRows(cues.length ? inputSelector(Math.min(index, cues.length - 1)) : add);
      return;
    }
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
      const cue = adding ? { atMs, text: "" } : draft.cues.splice(index, 1)[0];
      alignment.moveCue(cue, atMs);
      next = insertByTime(draft.cues, cue);
    } else {
      const description = adding ? "" : draft.descriptionCues.splice(index, 1)[0].description;
      next = insertByTime(draft.descriptionCues, { atMs, description });
    }
    renderRows(inputSelector(next));
  });

  renderRows();
  progress(0);
  return { progress, setPlayable, validate, bubbleEdit, endPositioning };
}
