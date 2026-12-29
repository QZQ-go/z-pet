import { loadAppDataAssetStoreIndex } from "../asset-store/pet-app-data-asset-store";
import { DEFAULT_INSTALLED_ASSET_STORE_INDEX } from "../asset-store/pet-installed-asset-store";
import { resolveClip } from "../runtime/pet-clip-resolver";
import {
  createActionWorkflowPreviewData, mountActionMaterialPreview,
} from "../action-authoring/pet-action-workflow-preview";
import type { PetPreferences } from "../state/pet-preferences";
import type { PetSuite, PetSuiteClip } from "../suite/pet-suite-model";
import type { PetRuntimePlaybackEvent } from "../runtime/pet-runtime-contract";
import type { MountActionEditorPanelInteractionsOptions } from "./action-editor-panel";
import type { ActionEditorPickerCatalog } from "./action-editor-gallery-catalog-adapter";
import { createActionEditorMaterialPoolCatalogItems } from "./action-editor-material-pool";
import { areSuiteAssetRefsEqual } from "./action-editor-material-pool-actions";
import {
  ClipDraftError, clipDraftRevision, clipMaterials, describeClip, installedClipChoices, newClipBindings, verifyClipDraftSources,
  materialTrialSuite, replaceMaterialPortrait, sameClipTarget, saveClipDraft,
  selectMaterialClip, setMaterialClipEnabled, type ClipTarget,
} from "./action-editor-clip-draft";
import { renderClipDialog, renderClipReview, renderClipSettings } from "./action-editor-clip-view";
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

function desktopStatus(entry: Entry, data: Preview, preferences: PetPreferences) {
  if (!entry.material.enabled) return "素材已停用";
  if (!entry.material.clipRef?.enabled) return "短片已停用";
  if (preferences.freeActivityClipsEnabled === false) return "本机已关闭自动短片";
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
    const status = desktopStatus(entry, preview, preferences);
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
  modal.innerHTML = renderClipDialog(review);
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
  const save = button("[data-clip-save]");
  const lifetime = new AbortController();
  const revision = clipDraftRevision(base);
  let draft = base;
  let target: ClipTarget = first;
  let kind: PetSuiteClip["kind"] = first.clip?.kind ?? "idle";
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
  };
  function close() {
    signal.removeEventListener("abort", close);
    lifetime.abort();
    stopTrial();
    modal.remove();
    for (const element of background) element.removeAttribute("inert");
    if (!signal.aborted) opener.focus({ preventScroll: true });
  }
  signal.addEventListener("abort", close, { once: true });

  function setStatus(message: string, playing = false) {
    status.textContent = message;
    stop.disabled = !playing;
  }
  function onPlayback(event: PetRuntimePlaybackEvent) {
    if (event.type === "started") {
      playingId = event.playbackId;
      fallback = "";
      setStatus("准备试演…", true);
    } else if (playingId === event.playbackId) {
      if (event.type === "visible") {
        if (lastPresentation === "clip" && event.reason) fallback = failures[event.reason];
        setStatus(fallback ? `${fallback}，已改用静图` : event.presentation === "clip" ? "正在播放短片" : "正在试演静图", true);
      } else {
        playingId = undefined;
        setStatus(event.outcome === "cancelled" ? "已停止" : event.outcome === "failed"
          ? "试演失败，请检查短片资源" : fallback ? `${fallback}，静图试演完成` : "试演完成");
      }
    }
  }

  function render(focusSelector?: string) {
    stopTrial();
    const entries = clipMaterials(draft);
    const selected = entries.find(item => sameClipTarget(item, target))!;
    const binding = selected.material.clipRef;
    const scroll = settings.scrollTop;
    settings.innerHTML = review
      ? renderClipReview(entries.filter(item => item.clip?.kind === "flip"), selected, registry)
      : renderClipSettings({
          target: selected, choices, portraits, registry, kind,
          changedPortrait: !areSuiteAssetRefsEqual(first.material.assetRef, selected.material.assetRef),
        });
    settings.scrollTop = scroll;
    const availability = settings.querySelector<HTMLElement>("[data-clip-availability]")!;
    const changed = clipDraftRevision(draft) !== revision;
    notice.textContent = changed ? "保存后在桌面生效" : "试演不会影响桌面";
    save.disabled = !changed;
    playStill.textContent = "试演静图";
    playClip.textContent = "试演短片";
    playClip.disabled = true;
    setStatus("准备试演…");
    const data = createActionWorkflowPreviewData(materialTrialSuite(draft, selected), registry, performanceProfile);
    const playable = data.projection.actionGroups.find(group => group.id === selected.actionGroupId)
      ?.materialPool.enabledMaterials.some(material => material.id === selected.materialId && material.src);
    playStill.disabled = !playable;
    const limit = motionLimit(performanceProfile);
    trial = mountActionMaterialPreview(stage, data, {
      actionGroupId: selected.actionGroupId, materialId: selected.materialId, clipId: binding?.id,
    }, onPlayback, message => setStatus(message));
    setStatus(playable ? "待试演" : "代表图或动作模板不可用");
    if (binding && playable) {
      const controller = new AbortController();
      pending = controller;
      availability.textContent = "正在检查短片…";
      void checkClip(data, draft.id, selected, controller.signal).then(error => {
        if (controller.signal.aborted) return;
        playClip.disabled = !!(error || limit);
        availability.textContent = error || limit || `可试演 · ${desktopStatus(selected, data, preferences) || "桌面选中此素材时会自动播放"}`;
      });
    } else {
      availability.textContent = binding ? "请更换代表图或检查动作模板。" : "可先试演静图，再从已安装的桌宠中选择一段成品。";
    }
    if (focusSelector) (settings.querySelector<HTMLElement>(focusSelector) ?? dialog).focus({ preventScroll: true });
  }

  async function submit() {
    if (busy || save.disabled) return;
    busy = true;
    stopTrial();
    dialog.setAttribute("aria-busy", "true");
    checking = true;
    for (const control of modal.querySelectorAll<HTMLButtonElement>("button:not([data-clip-cancel]), select")) control.disabled = true;
    notice.textContent = "正在检查桌宠包…";
    let failure = "保存失败，请重试或重新打开素材。";
    try {
      const needsUserIndex = newClipBindings(base, draft).some(({ clip }) =>
        clip?.pages.some(page => page.type === "user"));
      const index = options.appDataAssetStoreDriver && needsUserIndex
        ? await loadAppDataAssetStoreIndex(options.appDataAssetStoreDriver)
        : options.installedAssetStoreIndex ?? DEFAULT_INSTALLED_ASSET_STORE_INDEX;
      if (lifetime.signal.aborted) return;
      await verifyClipDraftSources(base, draft, index, registry, lifetime.signal);
      if (lifetime.signal.aborted) return;
      checking = false;
      modal.querySelectorAll<HTMLButtonElement>("button[data-clip-cancel]").forEach(control => { control.disabled = true; });
      notice.textContent = "正在保存…";
      const outcome = await options.applyLocalPreferenceUpdate(() => options.preferencesService.submitPlan({
        kind: "suite-field", targetSuiteId: base.id,
        fingerprintSource: { operation: "edit-material-clips", revision, next: clipDraftRevision(draft) },
        recompute: current => saveClipDraft(current, base, draft, index),
      }));
      if (lifetime.signal.aborted) return;
      if (outcome.status === "committed" || outcome.status === "unchanged") {
        close();
        options.syncMarkup();
        const action = review ? root.querySelector<HTMLElement>("[data-clip-review]")
          : [...root.querySelectorAll<HTMLElement>("[data-clip-entry]")].find(row => row.dataset.clipEntry === first.materialId)
              ?.querySelector<HTMLElement>("[data-clip-open]");
        action?.focus();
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
    modal.querySelectorAll<HTMLButtonElement>("[data-clip-cancel]").forEach(item => { item.disabled = false; });
    render();
    notice.textContent = failure;
    save.focus();
  }

  function play(presentation: "static" | "clip") {
    if (busy || !trial) return;
    const replay = lastPresentation === presentation;
    lastPresentation = presentation;
    playClip.textContent = presentation === "clip" ? "重播短片" : "试演短片";
    playStill.textContent = presentation === "static" ? "重播静图" : "试演静图";
    if (replay) trial.replay();
    else trial.play(presentation);
  }

  playStill.addEventListener("click", () => play("static"));
  playClip.addEventListener("click", () => play("clip"));
  stop.addEventListener("click", () => trial?.stop());
  save.addEventListener("click", () => void submit());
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
    if (clipChoice !== undefined) {
      draft = selectMaterialClip(draft, target, choices[Number(clipChoice)]);
      render(`[data-clip-choice="${clipChoice}"]`);
    } else if (clipKind === "idle" || clipKind === "flip") {
      kind = clipKind;
      render(`[data-clip-kind="${kind}"]`);
    } else if (clipTarget !== undefined) {
      target = clipMaterials(draft).filter(item => item.clip?.kind === "flip")[Number(clipTarget)];
      render(`[data-clip-target="${clipTarget}"]`);
    } else if (action.hasAttribute("data-clip-toggle")) {
      const current = clipMaterials(draft).find(item => sameClipTarget(target, item));
      draft = setMaterialClipEnabled(draft, target, !current?.material.clipRef?.enabled);
      render("[data-clip-toggle]");
    } else if (action.hasAttribute("data-clip-disable-flips")) {
      draft = setMaterialClipEnabled(draft, "all-flips", false);
      render("[data-clip-toggle]");
    } else if (action.hasAttribute("data-clip-unbind")) {
      draft = selectMaterialClip(draft, target, null);
      render('[data-clip-kind][aria-pressed="true"]');
    }
  });
  window.matchMedia?.("(prefers-reduced-motion: reduce)").addEventListener?.("change", () => {
    if (!busy) render();
  }, { signal: lifetime.signal });
  window.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!busy || checking) close();
    } else if (event.key === "Tab") {
      const controls = [...dialog.querySelectorAll<HTMLElement>("button:enabled, select:enabled")];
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
