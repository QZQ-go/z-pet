import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { resolveSuiteAssetRef } from "../suite/pet-suite-asset-resolver";
import type { PetSuiteClip, SuiteAssetRef } from "../suite/pet-suite-model";
import {
  CLIP_KIND_LABELS, describeClip, type clipMaterials, type installedClipChoices, sameClipTarget,
} from "./action-editor-clip-draft";
import { computePreferencesMutationFingerprint } from "../state/pet-preferences-repository";
import { areSuiteAssetRefsEqual } from "./action-editor-material-pool-actions";
import type { ActionEditorMaterialPoolCatalogItem } from "./action-editor-material-pool";
import type { PetActionDescriptionCue, PetActionLineCue } from "../suite/pet-action-lines";
import type { ClipTimelineDraft } from "./action-editor-clip-timeline";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES as ui } from "./ui-classes";

type ClipEntry = ReturnType<typeof clipMaterials>[number];
type ClipChoice = ReturnType<typeof installedClipChoices>[number];

export function renderClipDialog(review: boolean): string {
  return `
    <div class="${ui.secondaryWindowScrim}" data-clip-cancel></div>
    <section class="${ui.secondaryWindow} pet-clip-panel" role="dialog" aria-modal="true" aria-labelledby="pet-clip-heading" tabindex="-1">
      <header class="${ui.secondaryWindowHeader}">
        <h2 class="${ui.secondaryWindowTitle}" id="pet-clip-heading">${review ? "换装检查" : "动作短片"}</h2>
        <button type="button" class="${ui.secondaryWindowClose}" data-clip-cancel aria-label="关闭短片编辑">×</button>
      </header>
      <div class="${ui.secondaryWindowBody} pet-clip-panel__body">
        <section class="pet-clip-panel__trial" aria-label="素材试演">
          <div class="pet-clip-panel__viewport">
            <div class="pet-clip-panel__stage" data-clip-stage></div>
          </div>
          <span role="status" data-clip-status></span>
          <div class="pet-clip-panel__actions">
            <button type="button" class="${ui.buttonGhostCompact}" data-clip-play="clip">试演短片</button>
            <button type="button" class="${ui.buttonGhostCompact}" data-clip-pause disabled>暂停</button>
            <button type="button" class="${ui.buttonGhostCompact}" data-clip-stop disabled>停止</button>
            <button type="button" class="${ui.buttonGhostCompact}" data-clip-play="static">试演静图</button>
          </div>
        </section>
        <section class="pet-clip-panel__settings ${ui.compactControls}" data-clip-settings aria-label="${review ? "本套组的翻牌演出" : "素材与短片"}"></section>
      </div>
      <footer class="${ui.secondaryWindowFooter}">
        <span class="${ui.secondaryWindowFooterNote}" id="pet-clip-notice" data-clip-notice role="alert"></span>
        <button type="button" class="${ui.buttonGhost}" data-clip-cancel>取消</button>
        <button type="button" class="${ui.buttonPrimary}" data-clip-save disabled>保存</button>
      </footer>
    </section>`;
}

function thumbnail(ref: SuiteAssetRef, registry: InstalledAssetRegistry): string {
  const src = resolveSuiteAssetRef(ref, registry)?.src;
  return src ? `<img src="${escapeHtml(src)}" alt="" />` : "";
}

function rowCopy(name: string, caption: string): string {
  return `<span class="pet-clip-panel__copy">
    <strong title="${escapeHtml(name)}">${escapeHtml(name)}</strong>
    <span title="${escapeHtml(caption)}">${escapeHtml(caption)}</span>
  </span>`;
}

export function renderClipReview(
  entries: ClipEntry[], target: ClipEntry, registry: InstalledAssetRegistry,
): string {
  const enabled = entries.filter(entry => entry.material.clipRef?.enabled).length;
  return `
    <h3>本套组的翻牌演出</h3>
    <p>更换静息图后，翻牌演出可能仍穿着旧衣。选中一项试演，或一起停用这些短片。</p>
    <div class="pet-clip-panel__choices">
      ${entries.map((entry, index) => `
        <button class="pet-clip-panel__row" type="button" data-clip-target="${index}" aria-pressed="${sameClipTarget(entry, target)}">
          ${thumbnail(entry.material.assetRef, registry)}
          ${rowCopy(entry.name, `${describeClip(entry.clip!)} · ${entry.material.clipRef?.enabled ? "已启用" : "已停用"}`)}
        </button>`).join("")}
    </div>
    <p data-clip-availability></p>
    <div class="pet-clip-panel__actions">
      ${renderToggle(target)}
      <button type="button" class="${ui.buttonGhost}" data-clip-disable-flips${enabled ? "" : " disabled"}>全部停用（${enabled}）</button>
    </div>`;
}

function renderToggle(target: ClipEntry) {
  return `<button type="button" class="${ui.buttonGhost}" data-clip-toggle>${target.material.clipRef?.enabled ? "停用短片" : "启用短片"}</button>`;
}

export function renderClipSettings({
  target, choices, portraits, registry, kind, changedPortrait,
}: {
  target: ClipEntry;
  choices: ClipChoice[];
  portraits: ActionEditorMaterialPoolCatalogItem[];
  registry: InstalledAssetRegistry;
  kind: PetSuiteClip["kind"];
  changedPortrait: boolean;
}): string {
  const ref = target.material.clipRef;
  const caption = target.clip ? describeClip(target.clip) + (ref?.enabled ? "" : " · 已停用")
    : ref ? "短片资源缺失" : "未绑定短片";
  const selected = portraits.findIndex(item => areSuiteAssetRefsEqual(item.assetRef, target.material.assetRef));
  const activeClip = target.clip && computePreferencesMutationFingerprint(target.clip);
  const list = choices.map((choice, index) => {
    if (choice.clip.kind !== kind) return "";
    const current = activeClip === computePreferencesMutationFingerprint(choice.clip);
    return `
      <button class="pet-clip-panel__row" type="button" data-clip-choice="${index}" aria-pressed="${current}">
        ${thumbnail(choice.assetRef, registry)}
        ${rowCopy(choice.name, `${choice.suiteName} · ${describeClip(choice.clip)}`)}
        <span>${current ? "已绑定" : ref ? "替换" : "添加"}</span>
      </button>`;
  }).join("");
  return `
    ${target.clip ? '<section class="pet-clip-panel__timeline" data-clip-timeline aria-label="短片时间轴"></section>' : ""}
    <div class="pet-clip-panel__portrait">
      ${thumbnail(target.material.assetRef, registry)}
      <label>
        <strong>静态代表图</strong>
        <select class="${ui.select}" data-clip-portrait aria-label="更换代表图">
          ${selected < 0 ? `<option value="-1" selected>${escapeHtml(target.name)}</option>` : ""}
          ${portraits.map((item, i) => `<option value="${i}"${selected === i ? " selected" : ""}>${escapeHtml(item.title)}</option>`).join("")}
        </select>
      </label>
    </div>
    <p>${changedPortrait ? "请试演静图，核对换图后的台词和素材描述。" : "动作组的停留时长和模板仅对静图生效。"}</p>
    <div class="pet-clip-panel__binding">
      <strong>${caption}</strong>
      ${ref ? `<div class="pet-clip-panel__actions">
        ${renderToggle(target)}
        <button type="button" class="${ui.buttonGhostDanger}" data-clip-unbind>解除绑定</button>
      </div>` : ""}
    </div>
    <p data-clip-availability></p>
    <h3>${ref ? "替换短片" : "添加短片"}</h3>
    <div class="pet-clip-panel__filters" role="group" aria-label="衔接方式">
      ${(["idle", "flip"] as const).map(mode => `<button type="button" class="${ui.buttonGhost}" data-clip-kind="${mode}" aria-pressed="${mode === kind}">${CLIP_KIND_LABELS[mode]}</button>`).join("")}
    </div>
    <p>${kind === "idle" ? "从匹配的静息图自然起落。" : "直接翻到短片首帧，演完再翻回。"}</p>
    <div class="pet-clip-panel__choices">
      ${list || "<p>已安装的桌宠中没有这类短片。请先导入含此类短片的桌宠包。</p>"}
    </div>`;
}

export function renderClipTimeline({ maxMs }: ClipTimelineDraft): string {
  return `
    <div class="pet-clip-panel__timeline-head" data-clip-duration-ms="${maxMs + 1}">
      <div class="pet-clip-panel__timeline-title">
        <h3>片中台词与描述</h3>
        <span><span data-clip-timeline-time></span> / ${(maxMs + 1) / 1000} 秒</span>
      </div>
      <input type="range" min="0" max="${maxMs}" step="1" value="0" data-clip-timeline-range aria-label="短片时间轴" />
      <div class="pet-clip-panel__timeline-track" data-clip-timeline-track></div>
      <div class="pet-clip-panel__timeline-actions">
        <button type="button" class="${ui.buttonGhostCompact}" data-clip-add-line-at>在这里添加台词</button>
        <button type="button" class="${ui.buttonGhostCompact}" data-clip-add-description-at>添加阶段描述</button>
      </div>
    </div>
    <div data-clip-timeline-rows></div>`;
}

/** Coincident lines and descriptions share one stop. Grid auto-placement
 * stacks close stops instead of letting adjacent buttons obscure each other. */
export function renderClipMarkers({ cues, descriptionCues, maxMs }: ClipTimelineDraft): string {
  const stops = new Map<number, { atMs: number; index: number; label: string; line: boolean }>();
  descriptionCues.forEach(({ atMs, description }, index) => {
    stops.set(atMs, { atMs, index, label: description || "阶段描述", line: false });
  });
  cues.forEach(({ atMs, text }, index) => {
    stops.set(atMs, { atMs, index, label: text || "台词", line: true });
  });
  return [...stops.values()].filter(stop => Number.isSafeInteger(stop.atMs) && stop.atMs >= 0 && stop.atMs <= maxMs)
    .sort((a, b) => a.atMs - b.atMs).map(({ atMs, index, label, line }) => {
      const title = `${atMs / 1000} 秒 · ${escapeHtml(label)}`;
      const column = Math.round(atMs / Math.max(1, maxMs) * 92) + 1;
      return `
        <button type="button" class="pet-clip-panel__timeline-marker" style="grid-column: ${column} / span 8"
          data-clip-${line ? "cue" : "description"}-marker="${index}" title="${title}"
          aria-label="定位到 ${title}">${line ? index + 1 : ""}</button>`;
    }).join("");
}

function renderCue(cue: PetActionLineCue | PetActionDescriptionCue, index: number, maxMs: number): string {
  const isLine = "text" in cue;
  const label = `第 ${index + 1} ${isLine ? "句台词" : "条阶段描述"}`;
  const field = isLine ? "cue" : "description-cue";
  const value = escapeHtml(isLine ? cue.text : cue.description);
  const input = isLine
    ? `<input class="${ui.textInput}" data-clip-cue-text="${index}" aria-label="${label}" value="${value}" placeholder="台词，最多 48 个字" />`
    : `<textarea class="${ui.textarea}" data-clip-description-cue-text="${index}" aria-label="${label}"
        rows="2" placeholder="写到这一刻为止的动作，最多 160 个字">${value}</textarea>`;
  return `
    <li class="pet-clip-panel__timeline-cue" data-clip-${isLine ? "timeline-cue" : "description-cue"}="${index}">
      <div class="pet-clip-panel__cue-content">
        ${input}
        <button type="button" class="pet-ui-icon-button pet-ui-icon-button--quiet" aria-label="删除${label}"
          data-clip-${isLine ? "cue" : "description"}-remove="${index}">×</button>
      </div>
      <div class="pet-clip-panel__cue-controls">
        <label>
          <input class="${ui.textInput}" type="number" min="0" max="${maxMs}" step="1"
            value="${Number.isFinite(cue.atMs) ? cue.atMs : ""}" data-clip-${field}-time="${index}" aria-label="${label}时点（毫秒）" />
          毫秒
        </label>
        <button type="button" class="${ui.buttonGhostCompact}" data-clip-${isLine ? "cue" : "description"}-seek="${index}">定位</button>
        <button type="button" class="${ui.buttonGhostCompact}" data-clip-move-here>移到此处</button>
        ${isLine ? `<button type="button" class="${ui.buttonGhostCompact}" data-clip-cue-trial="${index}">试演这句</button>` : ""}
      </div>
    </li>`;
}

export function renderClipRows({ cues, descriptionCues, maxMs }: ClipTimelineDraft): string {
  return `
    <ol class="pet-clip-panel__timeline-cues" data-clip-timeline-cues aria-label="片中台词">
      ${cues.map((cue, i) => renderCue(cue, i, maxMs)).join("")}
    </ol>
    ${descriptionCues.length ? `
      <h3>阶段描述</h3>
      <p>开启自由活动上下文后，聊天会参考画面已到达的最近一条描述。</p>
      <ol class="pet-clip-panel__timeline-cues" data-clip-description-cues>
        ${descriptionCues.map((cue, i) => renderCue(cue, i, maxMs)).join("")}
      </ol>` : ""}`;
}

export function renderClipChangeConfirmation(replacing: boolean, references: string[]): string {
  const action = replacing ? "替换短片" : "解除绑定";
  return `
    <div class="pet-ui-modal__scrim" data-clip-keep></div>
    <section class="pet-ui-dialog" role="alertdialog" aria-modal="true" aria-labelledby="clip-change-heading">
      <h3 class="pet-ui-dialog__title" id="clip-change-heading">${action}？</h3>
      <div class="pet-ui-dialog__body">
        保存后将删除以下内容。${replacing ? "新短片可重新编排。" : ""}
        <ul>${references.map(reference => `<li>${escapeHtml(reference)}</li>`).join("")}</ul>
      </div>
      <div class="pet-ui-dialog__actions">
        <button type="button" class="${ui.buttonGhost}" data-clip-keep>取消</button>
        <button type="button" class="${ui.buttonDanger}" data-clip-confirm>${action}</button>
      </div>
    </section>`;
}
