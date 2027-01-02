import { loadAppDataAssetStoreIndex } from "../asset-store/pet-app-data-asset-store";
import { DEFAULT_INSTALLED_ASSET_STORE_INDEX } from "../asset-store/pet-installed-asset-store";
import { resolveClip } from "../runtime/pet-clip-resolver";
import { resolvePetScaleForScreen } from "../pet-app/layout";
import {
  createActionWorkflowPreviewData, mountActionMaterialPreview,
} from "../action-authoring/pet-action-workflow-preview";
import type { PetPreferences } from "../state/pet-preferences";
import type { PetSuite, PetSuiteClip } from "../suite/pet-suite-model";
import { isBuiltinPetSuite } from "../suite/pet-suite-policy";
import { updatePetActionGroupText } from "../suite/pet-action-group-updates";
import { PetPreferencesMutationConflictError } from "../state/pet-preferences-repository-service";
import type { PetRuntimePlaybackEvent } from "../runtime/pet-runtime-contract";
import { bindComposingTextInput } from "../text-input";
import type { MountActionEditorPanelInteractionsOptions } from "./action-editor-panel";
import type { ActionEditorPickerCatalog } from "./action-editor-gallery-catalog-adapter";
import { createActionEditorMaterialPoolCatalogItems } from "./action-editor-material-pool";
import { areSuiteAssetRefsEqual } from "./action-editor-material-pool-actions";
import {
  ClipDraftError, clipDraftRevision, clipMaterials, clipTextReferences,
  describeClip, installedClipChoices, materialTrialSuite, newClipBindings, replaceMaterialPortrait,
  sameClipTarget, saveClipDraft, selectMaterialClip, setMaterialClipEnabled, verifyClipDraftSources,
} from "./action-editor-clip-draft";
import { createClipTimelineDraft, mountClipTimeline } from "./action-editor-clip-timeline";
import { renderClipChangeConfirmation, renderClipDialog, renderClipReview, renderClipSettings } from "./action-editor-clip-view";
import { mountClipPoster } from "./clip-poster";
import { PET_CONSOLE_UI_CLASSES as ui } from "./ui-classes";
import type { PetPerformanceProfile } from "../runtime/pet-performance-profile";

interface ClipManagerOptions extends Pick<MountActionEditorPanelInteractionsOptions,
  "root" | "signal" | "installedAssetRegistry" | "installedAssetStoreIndex" | "appDataAssetStoreDriver" | "preferencesService" |
  "applyLocalPreferenceUpdate" | "syncMarkup" | "toastController"> {
  preferences: PetPreferences;
  actionGroupId: string;
  catalog: ActionEditorPickerCatalog;
  performanceProfile?: PetPerformanceProfile;
}

type Entry = ReturnType<typeof clipMaterials>[number];
type Preview = ReturnType<typeof createActionWorkflowPreviewData>;

const failures = {
  "idle-mismatch": "静息图已更换，请恢复原图或换用适配的短片",
  "missing": "短片资源缺失，请重新安装或替换",
  "read-failed": "短片读取失败，资源可能已损坏",
  "stale": "素材已变化，请重新打开",
  "restricted": "本机限制动态播放",
};

function motionLimit(profile?: PetPerformanceProfile) {
  if (profile?.powerMode === "low-power") return "省电模式下仅显示静图";
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return "系统已减少动态效果，仅显示静图";
  return "";
}

function desktopStatus(entry: Entry, data: Preview) {
  if (!entry.material.enabled) return "素材已停用";
  if (!entry.material.clipRef?.enabled) return "短片已停用";
  if (entry.headPat) {
    const bindings = data.projection.triggerBindings;
    const bound = bindings["pet-click.head"]?.actionGroupId === entry.actionGroupId
      || bindings["pet-click.body"]?.actionGroupId === entry.actionGroupId;
    return bound ? "点击桌宠并选中此素材时播放" : "未绑定点击区域";
  }
  const route = data.projection.triggerBindings["scheduler.free-activity"];
  if (!route || (route.poolActionGroupIds ? !route.poolActionGroupIds.includes(entry.actionGroupId)
    : route.actionGroupId && route.actionGroupId !== entry.actionGroupId)) return "未加入自动自由活动";
  return "";
}

async function checkClip(data: Preview, suiteId: string, entry: Entry, signal: AbortSignal) {
  const source = data.projection.clipSource;
  if (!entry.clip || !source || !entry.material.clipRef) return failures.missing;
  try {
    const result = await resolveClip(source, {
      suiteId, source: "preview", kind: "clip-candidate",
      actionGroupId: entry.actionGroupId, materialId: entry.materialId,
      clipRef: { ...entry.material.clipRef, enabled: true },
    }, source.revision, signal);
    return result.ok ? "" : failures[result.reason];
  } catch {
    return failures["read-failed"];
  }
}

/** Open the same draft from the blueprint inspector without changing pages. */
export function openMaterialClipEditor(
  options: ClipManagerOptions & { materialId: string; opener: HTMLButtonElement },
): boolean {
  const { preferences, signal, opener } = options;
  const { suites, activeSuiteId } = preferences.suiteLibrary;
  const base = suites.find(suite => suite.id === activeSuiteId);
  if (!base || signal.aborted || options.root.querySelector(".pet-clip-modal")) return false;
  const entry = clipMaterials(base).find(item => sameClipTarget(item, options));
  if (!entry) return false;
  openEditor(options, base, entry, opener, false);
  return true;
}

export function mountMaterialClipManager(options: ClipManagerOptions) {
  const { root, signal, actionGroupId, preferences, installedAssetRegistry, performanceProfile } = options;
  const base = preferences.suiteLibrary.suites.find(suite => suite.id === preferences.suiteLibrary.activeSuiteId);
  if (!base?.actionGroupsV2) return;
  const entries = clipMaterials(base);
  const review = root.querySelector<HTMLButtonElement>("[data-clip-review]");
  const firstFlip = entries.find(item => item.clip?.kind === "flip");
  if (review && firstFlip) {
    review.hidden = false;
    review.addEventListener("click", () => openEditor(options, base, firstFlip, review, true), { signal });
  }
  let preview: Preview | undefined;
  root.querySelectorAll<HTMLElement>("[data-clip-entry]").forEach(row => {
    const entry = entries.find(item => item.actionGroupId === actionGroupId && item.materialId === row.dataset.clipEntry);
    if (!entry) return;
    row.hidden = false;
    const open = row.querySelector<HTMLButtonElement>("[data-clip-open]")!;
    const summary = row.querySelector<HTMLElement>("[data-clip-summary]")!;
    const binding = entry.material.clipRef;
    open.textContent = binding ? "试演与编辑" : "添加与试演";
    open.addEventListener("click", () => openEditor(options, base, entry, open, false), { signal });
    if (!binding || !entry.clip) {
      summary.textContent = binding ? "短片资源缺失" : "未绑定短片";
      return;
    }
    const label = describeClip(entry.clip);
    if (!binding.enabled || !entry.material.enabled) {
      summary.textContent = label + (binding.enabled ? " · 素材停用" : " · 短片停用");
      return;
    }
    summary.textContent = label;
    preview ??= createActionWorkflowPreviewData(base, installedAssetRegistry, performanceProfile);
    const status = desktopStatus(entry, preview);
    void checkClip(preview, base.id, entry, signal).then(error => {
      if (signal.aborted) return;
      const hint = error || motionLimit(performanceProfile) || status;
      if (hint) summary.textContent = `${label} · ${hint}`;
    });
  });
}

function openEditor(
  options: ClipManagerOptions, base: PetSuite, first: Entry, opener: HTMLButtonElement, review: boolean,
) {
  const { root, preferences, signal, installedAssetRegistry: registry = {}, performanceProfile } = options;
  const choices = installedClipChoices(preferences.suiteLibrary.suites);
  const portraits = createActionEditorMaterialPoolCatalogItems({ ...options.catalog, preferencesSnapshot: preferences })
    .filter(item => item.assetRef && item.src);
  const modal = document.createElement("div");
  modal.className = `${ui.secondaryWindowModal} pet-clip-modal`;
  const readOnly = isBuiltinPetSuite(base);
  modal.innerHTML = renderClipDialog(review, readOnly);
  const background = [...root.children].filter(element => !element.hasAttribute("inert"));
  for (const element of background) element.setAttribute("inert", "");
  root.append(modal);
  const button = (selector: string) => modal.querySelector<HTMLButtonElement>(selector)!;
  const dialog = modal.querySelector<HTMLElement>("[role=dialog]")!;
  const settings = modal.querySelector<HTMLElement>("[data-clip-settings]")!;
  const stage = modal.querySelector<HTMLElement>("[data-clip-stage]")!;
  const status = modal.querySelector<HTMLElement>("[data-clip-status]")!;
  const notice = modal.querySelector<HTMLElement>("[data-clip-notice]")!;
  const playStill = button('[data-clip-play="static"]');
  const playClip = button('[data-clip-play="clip"]');
  const stop = button("[data-clip-stop]");
  const pause = button("[data-clip-pause]");
  const save = modal.querySelector<HTMLButtonElement>("[data-clip-save]");
  const lifetime = new AbortController();
  const revision = clipDraftRevision(base);
  let draft = base;
  let target = first;
  let timeline = review ? undefined : createClipTimelineDraft(base, first);
  let editor: ReturnType<typeof mountClipTimeline> | undefined;
  let confirmation: { element: HTMLElement; cancel(): void } | undefined;
  let changedBinding = false;
  let kind: PetSuiteClip["kind"] = first.clip?.kind ?? "idle";
  let choiceQuery = "";
  let trial: ReturnType<typeof mountActionMaterialPreview> | undefined;
  let pending: AbortController | undefined;
  let playingId: number | undefined;
  let lastPresentation: "static" | "clip" | undefined;
  let busy = false;
  let checking = false;
  let fallback = "";

  const stopTrial = () => {
    playingId = undefined;
    lastPresentation = undefined;
    pending?.abort();
    trial?.destroy();
    trial = undefined;
    pause.disabled = true;
    pause.textContent = "暂停";
  };
  function close() {
    signal.removeEventListener("abort", close);
    lifetime.abort();
    stopTrial();
    modal.remove();
    for (const element of background) element.removeAttribute("inert");
    // A window resize can put the original row outside its inspector's scroll area.
    if (!signal.aborted) opener.focus();
  }
  signal.addEventListener("abort", close, { once: true });

  function setStatus(message: string, playing = false) {
    status.textContent = message;
    const focused = document.activeElement;
    stop.disabled = !playing;
    pause.disabled = !playing || lastPresentation !== "clip" || !!fallback;
    pause.textContent = trial?.isPaused() ? "继续" : "暂停";
    if ((focused === stop && stop.disabled) || (focused === pause && pause.disabled)) {
      (lastPresentation === "clip" ? playClip : playStill).focus();
    }
  }

  function syncDraftStatus() {
    if (!save) {
      notice.textContent = "官方内置 · 只读";
      return;
    }
    const changed = changedBinding || timeline?.changed();
    const issue = timeline?.pointIssues.keys().next().value;
    notice.textContent = issue !== undefined ? `请修正第 ${issue + 1} 句的时点`
      : changed ? "保存后在桌面生效" : "试演不会影响桌面";
    save.disabled = !changed;
  }

  function restrictPlacement(message: string, playing = false) {
    editor?.setPlayable(false);
    setStatus(editor && !readOnly ? `${message}，当前画面无法摆放气泡` : message, playing);
  }

  function onPlayback(event: PetRuntimePlaybackEvent) {
    // Touch-repeat is a runtime caption/interaction signal, not a trial
    // playback lifecycle event. It must not finish or reset the editor.
    if (event.type === "touch-repeat") return;
    if (event.type === "started") {
      playingId = event.playbackId;
      fallback = "";
      setStatus("准备试演…", true);
      return;
    }
    if (playingId !== event.playbackId) return;
    if (event.type === "progress") {
      editor?.progress(event.atMs);
    } else if (event.type === "visible") {
      if (lastPresentation === "clip" && event.reason) fallback = failures[event.reason];
      if (event.presentation === "clip") {
        editor?.setPlayable(true);
        setStatus(trial?.isPaused() ? "已暂停" : "正在播放短片", true);
      } else if (fallback) restrictPlacement(`${fallback}，已改用静图`, true);
      else setStatus("正在试演静图", true);
    } else {
      playingId = undefined;
      if (event.outcome === "failed" && lastPresentation === "clip") return restrictPlacement("短片试演失败");
      if (fallback) return restrictPlacement(`${fallback}，静图试演完成`);
      setStatus(event.outcome === "cancelled" ? "已停止" : event.outcome === "failed"
        ? "试演失败，请检查短片资源" : "试演完成");
    }
  }

  function mountLibraryPicker(renderSignal: AbortSignal) {
    const search = settings.querySelector<HTMLInputElement>("[data-clip-search]");
    if (!search) return;
    const empty = settings.querySelector<HTMLElement>("[data-clip-empty]")!;
    const rows = [...settings.querySelectorAll<HTMLButtonElement>("[data-clip-choice]")].map(row => {
      const choice = choices[Number(row.dataset.clipChoice)];
      mountClipPoster(row.querySelector("canvas")!, choice.clip, registry, renderSignal);
      return { row, text: [choice.name, choice.suiteName].join(" ").toLowerCase() };
    });
    // Filter in place so typing never resets playback, timeline edits or keyboard focus.
    const filter = () => {
      choiceQuery = search.value;
      const query = choiceQuery.trim().toLowerCase();
      for (const { row, text } of rows) row.hidden = !text.includes(query);
      empty.hidden = rows.some(({ row }) => !row.hidden);
    };
    search.value = choiceQuery;
    filter();
    bindComposingTextInput(search, { signal: renderSignal, onCommit: filter });
  }

  function render(focusSelector?: string) {
    stopTrial();
    const controller = new AbortController();
    pending = controller;
    const entries = clipMaterials(draft);
    target = entries.find(item => sameClipTarget(item, target))!;
    const binding = target.material.clipRef;
    const scroll = settings.scrollTop;
    if (!review) dialog.querySelector("#pet-clip-heading")!.textContent = `动作短片 · ${target.name}`;
    settings.innerHTML = review
      ? renderClipReview(entries.filter(item => item.clip?.kind === "flip"), target, registry)
      : renderClipSettings({
          target, choices, suiteId: base.id, portraits, registry, kind, readOnly,
          changedPortrait: !areSuiteAssetRefsEqual(first.material.assetRef, target.material.assetRef),
        });
    mountLibraryPicker(controller.signal);
    const host = settings.querySelector<HTMLElement>("[data-clip-timeline]");
    editor = host && timeline ? mountClipTimeline(host, timeline, {
      notice, seek,
      onEdit() {
        syncDraftStatus();
        if (lastPresentation === "clip" && !fallback) trial?.refreshLines();
      },
    }) : undefined;
    changedBinding = clipDraftRevision(draft) !== revision;
    settings.scrollTop = scroll;
    const availability = settings.querySelector<HTMLElement>("[data-clip-availability]")!;
    syncDraftStatus();
    playStill.textContent = "试演静图";
    playClip.textContent = "试演短片";
    playClip.disabled = true;
    setStatus("准备试演…");
    const data = createActionWorkflowPreviewData(materialTrialSuite(draft, target), registry, performanceProfile, {
      petScale: resolvePetScaleForScreen(preferences.petScale, window.screen).effectivePetScale,
    });
    const action = data.viewModel.stateGroups.flatMap(group => group.actions).find(group => group.id === target.actionGroupId);
    const playable = action?.lineMaterials?.some(material => material.id === target.materialId && material.enabled);
    playStill.disabled = !playable;
    const limit = motionLimit(performanceProfile);
    const lines = timeline?.previewLines ?? action?.lines ?? [];
    trial = mountActionMaterialPreview(stage, data, {
      actionGroupId: target.actionGroupId, materialId: target.materialId, clipId: binding?.id,
    }, onPlayback, message => lastPresentation === "clip" ? restrictPlacement(message) : setStatus(message),
      () => lines, editor?.bubbleEdit);
    if (limit && binding) restrictPlacement(limit);
    else setStatus(playable ? "待试演" : "代表图或动作模板不可用");
    if (binding && playable) {
      availability.textContent = "正在检查短片…";
      void checkClip(data, draft.id, target, controller.signal).then(error => {
        if (controller.signal.aborted) return;
        playClip.disabled = !!(error || limit);
        availability.textContent = error || limit || `可试演 · ${desktopStatus(target, data) || "桌面选中此素材时会自动播放"}`;
        if (error || limit) restrictPlacement(error || limit);
        else editor?.setPlayable(true);
      });
    } else {
      if (binding) restrictPlacement("代表图或动作模板不可用");
      availability.textContent = binding ? "请更换代表图或检查动作模板。" : "可先试演静图，再从已安装的桌宠中选择一段成品。";
    }
    if (focusSelector) (settings.querySelector<HTMLElement>(focusSelector) ?? dialog).focus();
  }

  async function submit() {
    if (!save || busy || save.disabled || confirmation || (editor && !editor.validate())) return;
    busy = true;
    stopTrial();
    dialog.setAttribute("aria-busy", "true");
    checking = true;
    const controls = modal.querySelectorAll<HTMLButtonElement>("button:not([data-clip-cancel]), select, input, textarea");
    for (const control of controls) control.disabled = true;
    notice.textContent = "正在检查桌宠包…";
    let failure = "保存失败，请重试或重新打开素材。";
    try {
      const next = timeline?.changed()
        ? { ...draft, ...updatePetActionGroupText(draft, target.actionGroupId, timeline.text()) }
        : draft;
      const needsUserIndex = newClipBindings(base, next).some(({ clip }) =>
        clip?.pages.some(page => page.type === "user"));
      const index = options.appDataAssetStoreDriver && needsUserIndex
        ? await loadAppDataAssetStoreIndex(options.appDataAssetStoreDriver)
        : options.installedAssetStoreIndex ?? DEFAULT_INSTALLED_ASSET_STORE_INDEX;
      if (lifetime.signal.aborted) return;
      await verifyClipDraftSources(base, next, index, registry, lifetime.signal);
      if (lifetime.signal.aborted) return;
      checking = false;
      modal.querySelectorAll<HTMLButtonElement>("button[data-clip-cancel]").forEach(control => { control.disabled = true; });
      notice.textContent = "正在保存…";
      const outcome = await options.applyLocalPreferenceUpdate(() => options.preferencesService.submitPlan({
        kind: "suite-field", targetSuiteId: base.id,
        fingerprintSource: { operation: "edit-material-clips", revision, next: clipDraftRevision(next) },
        recompute: current => {
          if (current.suiteLibrary.activeSuiteId !== base.id) throw new PetPreferencesMutationConflictError("revision-conflict");
          return saveClipDraft(current, base, next, index);
        },
      }));
      if (lifetime.signal.aborted) return;
      if (outcome.status === "committed" || outcome.status === "unchanged") {
        close();
        options.syncMarkup();
        const row = [...root.querySelectorAll<HTMLElement>("[data-clip-entry]")]
          .find(item => item.dataset.clipEntry === first.materialId);
        const action = review ? root.querySelector<HTMLElement>("[data-clip-review]")
          : row?.querySelector<HTMLElement>("[data-clip-open]");
        if (action && !action.closest("[hidden], [inert], details:not([open])")) action.focus();
        options.toastController.show({ title: "动作短片已保存", tone: "success" });
        return;
      }
      if (outcome.status === "conflict") failure = "套组或来源已变化，请重新打开素材后再试。";
    } catch (error) {
      if (error instanceof ClipDraftError) failure = error.message;
    }
    if (lifetime.signal.aborted) return;
    busy = false;
    checking = false;
    dialog.removeAttribute("aria-busy");
    modal.querySelectorAll<HTMLButtonElement>("[data-clip-cancel], [data-clip-library]").forEach(item => { item.disabled = false; });
    render();
    notice.textContent = failure;
    save.focus();
  }

  function play(presentation: "static" | "clip", startAtMs = 0) {
    if (busy || !trial) return;
    lastPresentation = presentation;
    playClip.textContent = presentation === "clip" ? "重播短片" : "试演短片";
    playStill.textContent = presentation === "static" ? "重播静图" : "试演静图";
    if (presentation === "clip") editor?.progress(startAtMs);
    // During a return flip the session's last started request can still be the portrait.
    trial.play(presentation, startAtMs);
  }

  function seek(atMs: number, continuePlaying: boolean) {
    if (busy || playClip.disabled || !trial) return;
    if (playingId === undefined || lastPresentation !== "clip" || fallback) play("clip", atMs);
    // The session queues seeks until the first visible frame, including on a flip.
    trial.seek(atMs);
    editor?.progress(atMs);
    if (continuePlaying) trial.resume();
    setStatus(continuePlaying ? "正在播放短片" : "已暂停", true);
  }

  function changeBinding(action: HTMLButtonElement, choiceIndex?: string) {
    const choice = choiceIndex === undefined ? null : choices[Number(choiceIndex)];
    const apply = () => {
      draft = selectMaterialClip(draft, target, choice);
      target = clipMaterials(draft).find(entry => sameClipTarget(entry, target))!;
      timeline = createClipTimelineDraft(draft, target);
      render(choice ? `[data-clip-choice="${choiceIndex}"]` : '[data-clip-kind][aria-pressed="true"]');
    };
    const clipId = target.material.clipRef?.id;
    if (!clipId) return apply();
    const references = clipTextReferences(draft, target, clipId);
    if (timeline?.changed()) {
      for (const item of clipTextReferences(draft, target, clipId, timeline)) {
        if (!references.includes(item)) references.push(`草稿 · ${item}`);
      }
    }
    if (!references.length) return apply();
    if (!pause.disabled && !trial?.isPaused()) pause.click();
    const element = document.createElement("div");
    element.className = "pet-ui-modal pet-clip-confirm";
    element.innerHTML = renderClipChangeConfirmation(!!choice, references);
    dialog.setAttribute("inert", "");
    modal.append(element);
    function cancel() {
      confirmation = undefined;
      element.remove();
      dialog.removeAttribute("inert");
      action.focus({ preventScroll: true });
    }
    confirmation = { element, cancel };
    element.querySelectorAll("[data-clip-keep]").forEach(control => control.addEventListener("click", cancel));
    element.querySelector("[data-clip-confirm]")!.addEventListener("click", () => {
      cancel();
      apply();
    });
    element.querySelector<HTMLButtonElement>("button[data-clip-keep]")!.focus();
  }

  playStill.addEventListener("click", () => {
    editor?.endPositioning();
    play("static");
  });
  playClip.addEventListener("click", () => {
    editor?.endPositioning();
    play("clip");
  });
  pause.addEventListener("click", () => {
    if (!trial) return;
    if (trial.isPaused()) {
      editor?.endPositioning();
      trial.refreshLines();
      trial.resume();
      setStatus("正在播放短片", true);
    } else {
      trial.pause();
      setStatus("已暂停", true);
    }
  });
  stop.addEventListener("click", () => {
    editor?.endPositioning();
    trial?.stop();
  });
  save?.addEventListener("click", () => void submit());
  modal.querySelector("[data-clip-library]")?.addEventListener("click", () => {
    const search = settings.querySelector<HTMLInputElement>("[data-clip-search]")!;
    search.focus({ preventScroll: true });
    search.scrollIntoView?.({ block: "center" });
  });
  modal.querySelectorAll("[data-clip-cancel]").forEach(action =>
    action.addEventListener("click", () => { if (!busy || checking) close(); }));
  settings.addEventListener("change", event => {
    if (busy || !(event.target instanceof HTMLSelectElement)) return;
    const portrait = portraits[Number(event.target.value)];
    if (!portrait?.assetRef) return;
    draft = replaceMaterialPortrait(draft, target, portrait.assetRef, portrait.title);
    render("[data-clip-portrait]");
  });
  settings.addEventListener("click", event => {
    const action = event.target instanceof Element ? event.target.closest("button") : null;
    if (!action || busy || action.getAttribute("aria-pressed") === "true") return;
    const { clipChoice, clipKind, clipTarget } = action.dataset;
    if (clipChoice !== undefined || action.hasAttribute("data-clip-unbind")) {
      changeBinding(action, clipChoice);
    } else if (clipKind === "idle" || clipKind === "flip") {
      kind = clipKind;
      render(`[data-clip-kind="${kind}"]`);
    } else if (clipTarget !== undefined) {
      target = clipMaterials(draft).filter(item => item.clip?.kind === "flip")[Number(clipTarget)];
      render(`[data-clip-target="${clipTarget}"]`);
    } else if (action.hasAttribute("data-clip-toggle")) {
      draft = setMaterialClipEnabled(draft, target, !target.material.clipRef?.enabled);
      render("[data-clip-toggle]");
    } else if (action.hasAttribute("data-clip-disable-flips")) {
      draft = setMaterialClipEnabled(draft, "all-flips", false);
      render("[data-clip-toggle]");
    }
  });
  window.matchMedia?.("(prefers-reduced-motion: reduce)").addEventListener?.("change", () => {
    if (!busy) render();
  }, { signal: lifetime.signal });
  window.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      // Reserve Escape for the IME without also closing the parent material manager.
      event.stopImmediatePropagation();
      if (event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      if (confirmation) confirmation.cancel();
      else if (trial?.cancelBubbleDrag()) return;
      else if (!busy || checking) close();
    } else if (event.key === "Tab") {
      const focusRoot = confirmation?.element ?? dialog;
      const controls = [...focusRoot.querySelectorAll<HTMLElement>("button:enabled, select:enabled, input:enabled, textarea:enabled")]
        .filter(control => !control.closest("[hidden]") && control.tabIndex >= 0);
      const active = document.activeElement as HTMLElement;
      const boundary = event.shiftKey ? controls[0] : controls[controls.length - 1];
      if (!controls.includes(active) || active === boundary) {
        event.preventDefault();
        (event.shiftKey ? controls[controls.length - 1] : controls[0])?.focus();
      }
    }
  }, { capture: true, signal: lifetime.signal });
  render();
  dialog.focus();
}
