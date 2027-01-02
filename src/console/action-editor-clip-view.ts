import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { resolveSuiteAssetRef } from "../suite/pet-suite-asset-resolver";
import type { PetSuiteClip, SuiteAssetRef } from "../suite/pet-suite-model";
import { type installedClipChoices, sameClipTarget } from "./action-editor-clip-draft";
import { CLIP_KIND_LABELS, clipDurationLabel, describeClip, type ClipBinding } from "./clip-catalog";
import { computePreferencesMutationFingerprint } from "../state/pet-preferences-repository";
import { areSuiteAssetRefsEqual } from "./action-editor-material-pool-actions";
import type { ActionEditorMaterialPoolCatalogItem } from "./action-editor-material-pool";
import type { PetActionDescriptionCue, PetActionLineCue } from "../suite/pet-action-lines";
import type { ClipTimelineDraft } from "./action-editor-clip-timeline";
import { cueGraphemes } from "./action-editor-clip-alignment";
import { escapeHtml } from "./rendering";
import { renderPetUiSearchFieldIcon } from "./search-field";
import { PET_CONSOLE_UI_CLASSES as ui } from "./ui-classes";

type ClipChoice = ReturnType<typeof installedClipChoices>[number];

export function renderClipDialog(review: boolean, readOnly: boolean): string {
  return `
    <div class="${ui.secondaryWindowScrim}" data-clip-cancel></div>
    <section class="${ui.secondaryWindow} pet-clip-panel" role="dialog" aria-modal="true" aria-labelledby="pet-clip-heading" tabindex="-1">
      <header class="${ui.secondaryWindowHeader}">
        <h2 class="${ui.secondaryWindowTitle}" id="pet-clip-heading">${review ? "换装检查" : "动作短片"}</h2>
        ${review || readOnly ? "" : `<button type="button" class="${ui.buttonGhostCompact}" data-clip-library>从媒体库选片</button>`}
        <button type="button" class="${ui.secondaryWindowClose}" data-clip-cancel aria-label="关闭动作短片">×</button>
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
        <button type="button" class="${ui.buttonGhost}" data-clip-cancel>${readOnly ? "关闭" : "取消"}</button>
        ${readOnly ? "" : `<button type="button" class="${ui.buttonPrimary}" data-clip-save disabled>保存</button>`}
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
  entries: ClipBinding[], target: ClipBinding, registry: InstalledAssetRegistry,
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

function renderToggle(target: ClipBinding) {
  return `<button type="button" class="${ui.buttonGhost}" data-clip-toggle>${target.material.clipRef?.enabled ? "停用短片" : "启用短片"}</button>`;
}

export function renderClipSettings({
  target, choices, suiteId, portraits, registry, kind, changedPortrait, readOnly,
}: {
  target: ClipBinding;
  choices: ClipChoice[];
  suiteId: string;
  portraits: ActionEditorMaterialPoolCatalogItem[];
  registry: InstalledAssetRegistry;
  kind: PetSuiteClip["kind"];
  changedPortrait: boolean;
  readOnly: boolean;
}): string {
  const timeline = target.clip && !target.headPat ? '<section class="pet-clip-panel__timeline" data-clip-timeline aria-label="短片时间轴"></section>' : "";
  if (readOnly) return timeline + '<p data-clip-availability></p>';
  const ref = target.material.clipRef;
  const caption = target.clip ? describeClip(target.clip) + (ref?.enabled ? "" : " · 已停用")
    : ref ? "短片资源缺失" : "未绑定短片";
  const selected = portraits.findIndex(item => areSuiteAssetRefsEqual(item.assetRef, target.material.assetRef));
  const activeClip = target.clip && computePreferencesMutationFingerprint(target.clip);
  // Only the presentation order changes. The draft still selects by the original index.
  const local: string[] = [];
  const others: string[] = [];
  choices.forEach((choice, index) => {
    if (choice.clip.kind !== kind) return;
    const sameSuite = choice.suiteId === suiteId;
    const rows = sameSuite ? local : others;
    const current = activeClip === computePreferencesMutationFingerprint(choice.clip);
    rows.push(`
      <button class="pet-clip-panel__row" type="button" data-clip-choice="${index}" aria-pressed="${current}">
        <span class="pet-clip-panel__poster">
          <canvas hidden aria-hidden="true"></canvas>
          ${thumbnail(choice.assetRef, registry)}
        </span>
        ${rowCopy(choice.name, `${clipDurationLabel(choice.clip)} · ${sameSuite ? "当前桌宠" : choice.suiteName}`)}
        <span>${current ? "已绑定" : ref ? "替换" : "添加"}</span>
      </button>`);
  });
  return `
    ${timeline}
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
      ${(["idle", "flip"] as const).filter(mode => !(target.headPat && mode === "flip")).map(mode => `<button type="button" class="${ui.buttonGhost}" data-clip-kind="${mode}" aria-pressed="${mode === kind}">${CLIP_KIND_LABELS[mode]}</button>`).join("")}
    </div>
    <p>${kind === "idle" ? "从匹配的静息图自然起落。" : "直接翻到短片首帧，演完再翻回。"}</p>
    <label class="${ui.searchField}">
      ${renderPetUiSearchFieldIcon()}
      <input type="search" class="${ui.searchInput}" data-clip-search aria-label="搜索媒体库短片" placeholder="搜索短片或桌宠名称" />
    </label>
    <div class="pet-clip-panel__choices">
      ${local.join("")}
      ${others.join("")}
      <p data-clip-empty hidden role="status">${local.length || others.length ? "没有匹配的短片" : "已安装的桌宠中没有这类短片。请先导入含此类短片的桌宠包。"}</p>
    </div>`;
}

export function renderClipTimeline({ maxMs, readOnly }: ClipTimelineDraft): string {
  return `
    <div class="pet-clip-panel__timeline-head" data-clip-duration-ms="${maxMs + 1}">
      <div class="pet-clip-panel__timeline-title">
        <h3>片中台词与描述</h3>
        <span><span data-clip-timeline-time></span> / ${(maxMs + 1) / 1000} 秒</span>
      </div>
      <input type="range" min="0" max="${maxMs}" step="1" value="0" data-clip-timeline-range aria-label="短片时间轴" />
      <div class="pet-clip-panel__timeline-track" data-clip-timeline-track></div>
      ${readOnly ? "" : `<div class="pet-clip-panel__timeline-actions">
        <button type="button" class="${ui.buttonGhostCompact}" data-clip-add-line-at>在这里添加台词</button>
        <button type="button" class="${ui.buttonGhostCompact}" data-clip-add-description-at>添加阶段描述</button>
      </div>`}
    </div>
    <div data-clip-timeline-rows></div>`;
}

/** Coincident lines and descriptions share one stop. Grid auto-placement
 * stacks close stops instead of letting adjacent buttons obscure each other. */
export function renderClipMarkers({ cues, descriptionCues, maxMs, alignment }: ClipTimelineDraft): string {
  const stops = new Map<number, { atMs: number; index: number; label: string; kind: string; mark: string }>();
  descriptionCues.forEach(({ atMs, description }, index) => {
    stops.set(atMs, { atMs, index, label: description || "阶段描述", kind: "description", mark: "" });
  });
  cues.forEach((cue, index) => {
    if (alignment.selected.has(cue) && cue.revealPoints) {
      const glyphs = cueGraphemes(cue);
      for (const point of cue.revealPoints) {
        const glyph = alignment.glyph(point, glyphs);
        stops.set(point.atMs, {
          atMs: point.atMs, index: point.atMs, kind: "point", mark: glyph === " " ? "␣" : glyph,
          label: `第 ${index + 1} 句「${glyph === " " ? "空格" : glyph}」`,
        });
      }
    }
    stops.set(cue.atMs, { atMs: cue.atMs, index, label: cue.text || "台词", kind: "cue", mark: String(index + 1) });
  });
  return [...stops.values()].filter(stop => Number.isSafeInteger(stop.atMs) && stop.atMs >= 0 && stop.atMs <= maxMs)
    .sort((a, b) => a.atMs - b.atMs).map(({ atMs, index, label, kind, mark }) => {
      const title = `${atMs / 1000} 秒 · ${escapeHtml(label)}`;
      const column = Math.round(atMs / Math.max(1, maxMs) * 92) + 1;
      return `
        <button type="button" class="pet-clip-panel__timeline-marker" style="grid-column: ${column} / span 8"
          data-clip-${kind}-marker="${index}" title="${title}"
          aria-label="定位到 ${title}">${escapeHtml(mark)}</button>`;
    }).join("");
}

function renderCue(cue: PetActionLineCue | PetActionDescriptionCue, index: number, draft: ClipTimelineDraft): string {
  const { readOnly, maxMs } = draft;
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
        ${readOnly ? `<span class="pet-clip-panel__cue-copy">${value}</span>` : `${input}
        <button type="button" class="pet-ui-icon-button pet-ui-icon-button--quiet" aria-label="删除${label}"
          data-clip-${isLine ? "cue" : "description"}-remove="${index}">×</button>`}
      </div>
      <div class="pet-clip-panel__cue-controls">
        ${readOnly ? `<span>${cue.atMs} 毫秒</span>` : `<label>
          <input class="${ui.textInput}" type="number" min="0" max="${maxMs}" step="1"
            value="${Number.isFinite(cue.atMs) ? cue.atMs : ""}" data-clip-${field}-time="${index}" aria-label="${label}时点（毫秒）" />
          毫秒
        </label>`}
        <button type="button" class="${ui.buttonGhostCompact}" data-clip-${isLine ? "cue" : "description"}-seek="${index}">定位</button>
        ${readOnly ? "" : `<button type="button" class="${ui.buttonGhostCompact}" data-clip-move-here>移到此处</button>`}
        ${isLine ? `<button type="button" class="${ui.buttonGhostCompact}" data-clip-cue-trial="${index}">试演这句</button>` : ""}
      </div>
      ${isLine ? `<div class="pet-clip-panel__cue-controls">
        <button type="button" class="${ui.buttonGhostCompact}" data-clip-align="${index}" aria-expanded="false"
          aria-controls="pet-clip-alignment-${index}">对齐画面</button>
        ${!readOnly ? `<button type="button" class="${ui.buttonGhostCompact}" data-clip-bubble-position="${index}"
          aria-pressed="false" disabled>气泡位置</button>
          <button type="button" class="${ui.buttonGhostCompact}" data-clip-bubble-reset="${index}" hidden>恢复自动</button>` : ""}
        ${readOnly && cue.bubblePlacement ? "<span>已指定气泡位置</span>" : ""}
      </div>
        <div class="pet-clip-panel__point-error" data-clip-point-error role="alert"></div>
        <div class="pet-clip-panel__alignment" id="pet-clip-alignment-${index}" data-clip-alignment hidden></div>` : ""}
    </li>`;
}

export function renderClipRows(draft: ClipTimelineDraft): string {
  const { cues, descriptionCues } = draft;
  return `
    <ol class="pet-clip-panel__timeline-cues" data-clip-timeline-cues aria-label="片中台词">
      ${cues.map((cue, i) => renderCue(cue, i, draft)).join("")}
    </ol>
    ${descriptionCues.length ? `
      <h3>阶段描述</h3>
      <p>开启自由活动上下文后，聊天会参考画面已到达的最近一条描述。</p>
      <ol class="pet-clip-panel__timeline-cues" data-clip-description-cues>
        ${descriptionCues.map((cue, i) => renderCue(cue, i, draft)).join("")}
      </ol>` : ""}`;
}

export function renderClipAlignment(draft: ClipTimelineDraft, cue: PetActionLineCue, errorPath?: string): string {
  const glyphs = cueGraphemes(cue);
  const points = cue.revealPoints ?? [];
  const selected = draft.alignment.selected.get(cue);
  const issue = Number(errorPath?.split(".")[1]);
  const list = points.map((point, index) => {
    const glyph = draft.alignment.glyph(point, glyphs);
    const label = escapeHtml(glyph === " " ? "空格" : glyph);
    // The same character can have several beats, including consecutive ellipses.
    const name = `${point.atMs} 毫秒的「${label}」`;
    const repair = point.graphemeIndex < 1 || (issue === index && errorPath?.endsWith(".graphemeIndex"));
    const available = selected && !points.some(item => item !== point && item.graphemeIndex === selected);
    const seekable = point.atMs >= 0 && point.atMs <= draft.maxMs;
    return `<div class="pet-clip-panel__cue-controls" data-clip-point="${index}"${issue === index ? " data-error" : ""}>
      <strong>「${label}」</strong><span>${point.atMs} 毫秒</span>
      <button type="button" class="${ui.buttonGhostCompact}" data-clip-point-seek aria-label="定位到${name}"${seekable ? "" : " disabled"}>定位</button>
      ${draft.readOnly ? "" : `${repair
        ? `<button type="button" class="${ui.buttonGhostCompact}" data-clip-point-reassign aria-label="重新指定${name}"${available ? "" : " disabled"}>重新指定</button>`
        : `<button type="button" class="${ui.buttonGhostCompact}" data-clip-point-move aria-label="将${name}移到此处">移到此处</button>`}
        <button type="button" class="${ui.buttonGhostCompact}" data-clip-point-remove aria-label="移除${name}的时点">移除</button>`}
    </div>`;
  }).join("");
  if (draft.readOnly) return list || "<span>整句自动排字</span>";
  const choices = glyphs.map((glyph, index) => {
    const pinned = points.some(point => point.graphemeIndex === index);
    const label = escapeHtml(glyph === " " ? "空格" : glyph);
    const title = index ? `第 ${index + 1} 个字「${label}」${pinned ? "，已对齐" : ""}` : "首字随句首出现";
    return `<button type="button" class="${ui.buttonGhostCompact}" data-clip-grapheme="${index}"
      aria-label="${title}" title="${title}" aria-pressed="${!!index && selected === index}"
      tabindex="${index === (selected || 1) ? 0 : -1}"${pinned ? " data-pinned" : ""}${index ? "" : " disabled"}>${label}</button>`;
  }).join("");
  return `${glyphs.length > 1 ? `<div class="pet-clip-panel__glyphs" role="group" aria-label="选择要对齐的字">
      ${choices}
      <button type="button" class="${ui.buttonGhostCompact}" data-clip-point-pin${selected ? "" : " disabled"}>让这个字在此出现</button>
    </div>` : "<span>首字随句首出现，请先写入后面的字。</span>"}
    ${list}`;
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
