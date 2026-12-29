import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { resolveSuiteAssetRef } from "../suite/pet-suite-asset-resolver";
import type { PetSuiteClip, SuiteAssetRef } from "../suite/pet-suite-model";
import {
  CLIP_KIND_LABELS, describeClip, type clipMaterials, type installedClipChoices, sameClipTarget,
} from "./action-editor-clip-draft";
import { computePreferencesMutationFingerprint } from "../state/pet-preferences-repository";
import { areSuiteAssetRefsEqual } from "./action-editor-material-pool-actions";
import type { ActionEditorMaterialPoolCatalogItem } from "./action-editor-material-pool";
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
          <div class="pet-clip-panel__stage" data-clip-stage></div>
          <span role="status" data-clip-status></span>
          <div class="pet-clip-panel__actions">
            <button type="button" class="${ui.buttonGhost}" data-clip-play="static">试演静图</button>
            <button type="button" class="${ui.buttonGhost}" data-clip-play="clip">试演短片</button>
            <button type="button" class="${ui.buttonGhost}" data-clip-stop disabled>停止</button>
          </div>
        </section>
        <section class="pet-clip-panel__settings" data-clip-settings aria-label="${review ? "本套组的翻牌演出" : "素材与短片"}"></section>
      </div>
      <footer class="${ui.secondaryWindowFooter}">
        <span class="${ui.secondaryWindowFooterNote}" data-clip-notice role="alert"></span>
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
    <p>${changedPortrait && ref ? "仅更换本项代表图，原短片不变。请试演核对服装。" : "动作组的停留时长和模板仅对静图生效。"}</p>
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
