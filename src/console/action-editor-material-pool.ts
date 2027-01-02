import type {
  PetActionEditorActionGroup,
} from "../suite/pet-action-editor-model";
import type { PetVisualSlot } from "../asset-store/pet-appearance";
import {
  type PetActionGroupMaterialRef,
  type PetGalleryItem,
  type PetPreferences,
  type PetTriggerBindings,
  type SuiteAssetRef,
} from "../state/pet-preferences";
import {
  renderActionEditorEmptyPreview,
  resolveGalleryItemLabel,
  type PetSystemGalleryItem,
} from "./panels";
import { escapeHtml, formatDuration } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";
import { resolveActionEditorPickerItemAssetRef } from "./action-editor-picker";
import { renderActionEditorTriggerField } from "./action-editor-trigger-field";
import { renderActionEditorActionTemplateField } from "./action-editor-template-field";
import { isPetClipSlotAllowed, isPetFreeActivityClipSlot } from "../suite/pet-material-clip";

export function showMaterialChangeDialog({
  root, signal, opener, title, description, references = [], choice, confirmLabel,
}: {
  root: HTMLElement;
  signal: AbortSignal;
  opener: HTMLButtonElement;
  title: string;
  description: string;
  references?: readonly string[];
  choice?: HTMLSelectElement;
  confirmLabel: string;
}): Promise<boolean> {
  if (signal.aborted || root.querySelector("[data-action-editor-material-dialog]")) return Promise.resolve(false);
  const modal = document.createElement("div");
  modal.className = "pet-ui-modal";
  modal.dataset.actionEditorMaterialDialog = "";
  modal.innerHTML = `
    <div class="pet-ui-modal__scrim" data-material-dialog-cancel></div>
    <section class="pet-ui-dialog" role="dialog" aria-modal="true" aria-labelledby="material-change-title" aria-describedby="material-change-description" style="max-height:calc(100vh - 48px)">
      <h3 class="pet-ui-dialog__title" id="material-change-title">${escapeHtml(title)}</h3>
      <div class="pet-ui-dialog__body" data-material-dialog-body style="min-height:0;overflow:auto;overflow-wrap:anywhere">
        <p id="material-change-description">${escapeHtml(description)}</p>
        ${references.length ? '<ul data-material-dialog-references tabindex="0"></ul>' : ''}
      </div>
      <div class="pet-ui-dialog__actions pet-ui-dialog__actions--comfortable">
        <button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-material-dialog-cancel>取消</button>
        <button class="${choice ? PET_CONSOLE_UI_CLASSES.buttonPrimary : PET_CONSOLE_UI_CLASSES.buttonGhostDanger}" type="button" data-material-dialog-confirm>${escapeHtml(confirmLabel)}</button>
      </div>
    </section>`;
  const list = modal.querySelector<HTMLUListElement>("[data-material-dialog-references]");
  for (const reference of references) {
    const item = document.createElement("li");
    item.textContent = reference;
    list?.append(item);
  }
  if (choice) modal.querySelector("[data-material-dialog-body]")?.append(choice);
  const cancel = modal.querySelector<HTMLButtonElement>("button[data-material-dialog-cancel]")!;
  const confirm = modal.querySelector<HTMLButtonElement>("[data-material-dialog-confirm]")!;
  if (choice) {
    confirm.disabled = !choice.value;
    choice.addEventListener("change", () => { confirm.disabled = !choice.value; });
  }
  const background = [...root.children].filter((element) => !element.hasAttribute("inert"));
  for (const element of background) element.setAttribute("inert", "");
  root.append(modal);

  return new Promise((resolve) => {
    const finish = (accepted: boolean): void => {
      modal.remove();
      for (const element of background) element.removeAttribute("inert");
      window.removeEventListener("keydown", onKeyDown, true);
      signal.removeEventListener("abort", onAbort);
      if (!signal.aborted && opener.isConnected) opener.focus();
      resolve(accepted);
    };
    const onAbort = () => finish(false);
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
      }
      if (event.key !== "Tab") return;
      const controls = [list, choice, cancel, confirm.disabled ? null : confirm].filter(Boolean);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    for (const closer of modal.querySelectorAll("[data-material-dialog-cancel]")) {
      closer.addEventListener("click", () => finish(false));
    }
    confirm.addEventListener("click", () => finish(true));
    window.addEventListener("keydown", onKeyDown, true);
    signal.addEventListener("abort", onAbort, { once: true });
    (choice ?? cancel).focus();
  });
}

export interface ActionEditorMaterialPoolCatalogItem {
  id: string;
  title: string;
  src: string;
  assetRef?: SuiteAssetRef;
}

function formatActionEditorAssetRefId(assetRef: SuiteAssetRef): string {
  return `${assetRef.type}:${assetRef.assetId}`;
}

function resolveActionEditorMaterialPoolCatalogItemLabel(
  item: PetGalleryItem | PetSystemGalleryItem,
  preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">,
): string {
  return resolveGalleryItemLabel(item, preferencesSnapshot);
}

export function createActionEditorMaterialPoolCatalogItems({
  systemItems,
  galleryItems,
  preferencesSnapshot,
}: {
  systemItems: readonly PetSystemGalleryItem[];
  galleryItems: readonly PetGalleryItem[];
  preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
}): ActionEditorMaterialPoolCatalogItem[] {
  return [...galleryItems, ...systemItems].map((item) => ({
    id: item.id,
    title: resolveActionEditorMaterialPoolCatalogItemLabel(
      item,
      preferencesSnapshot,
    ),
    src: item.src,
    assetRef: resolveActionEditorPickerItemAssetRef(item),
  }));
}

function findActionEditorMaterialCatalogItemByRef({
  assetRef,
  catalogItems,
}: {
  assetRef: SuiteAssetRef | null;
  catalogItems: readonly ActionEditorMaterialPoolCatalogItem[];
}): ActionEditorMaterialPoolCatalogItem | null {
  if (!assetRef) {
    return null;
  }

  return (
    catalogItems.find(
      (item) =>
        item.assetRef?.type === assetRef.type &&
        item.assetRef?.assetId === assetRef.assetId,
    ) ?? null
  );
}

function renderActionEditorMaterialPoolItem({
  actionGroupId,
  actionName,
  hasClipEditor,
  material,
  isCover,
  catalogItem,
}: {
  actionGroupId: string;
  actionName: string;
  hasClipEditor: boolean;
  material: PetActionGroupMaterialRef & { src: string | null };
  isCover: boolean;
  catalogItem: ActionEditorMaterialPoolCatalogItem | null;
}): string {
  const materialRefId = escapeHtml(formatActionEditorAssetRefId(material.assetRef));
  const label = escapeHtml(material.label ?? catalogItem?.title ?? actionName);
  const previewSrc = material.src || catalogItem?.src || "";
  const coverActionAttributes = isCover ? " disabled aria-disabled=\"true\"" : "";
  const thumbMarkup = previewSrc
    ? `<button class="pet-action-editor-material-pool__thumb" type="button" title="${label}" aria-label="预览 ${label}" data-action-editor-material-preview-open="${escapeHtml(actionGroupId)}" data-action-editor-material-preview-src="${escapeHtml(previewSrc)}" data-action-editor-material-preview-label="${label}">
					<img src="${escapeHtml(previewSrc)}" alt="${label}" />
				</button>`
    : `<div class="pet-action-editor-material-pool__thumb">
					${renderActionEditorEmptyPreview({
            slot: actionGroupId as PetVisualSlot,
            label,
          })}
				</div>`;

  return `
		<li class="pet-action-editor-material-pool__item" data-action-editor-material-item="${materialRefId}">
			${thumbMarkup}
			<div class="pet-action-editor-material-pool__item-copy">
				<strong>${label}</strong>
				<span>${isCover ? "封面素材" : material.enabled ? "运行时启用" : "已停用"}</span>
			</div>
			<div class="pet-action-editor-material-pool__item-actions">
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-action-editor-material-toggle="${escapeHtml(actionGroupId)}" data-action-editor-material-id="${escapeHtml(material.materialId ?? "")}" data-action-editor-material-ref="${materialRefId}">${material.enabled ? "停用" : "启用"}</button>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-action-editor-material-cover="${escapeHtml(actionGroupId)}" data-action-editor-material-id="${escapeHtml(material.materialId ?? "")}" data-action-editor-material-ref="${materialRefId}"${coverActionAttributes}>设为封面</button>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-action-editor-material-replace="${escapeHtml(actionGroupId)}" data-action-editor-material-id="${escapeHtml(material.materialId ?? "")}" data-action-editor-material-ref="${materialRefId}">换图</button>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostDanger}" type="button" data-action-editor-material-remove="${escapeHtml(actionGroupId)}" data-action-editor-material-id="${escapeHtml(material.materialId ?? "")}" data-action-editor-material-ref="${materialRefId}">移除</button>
			</div>
			${hasClipEditor ? `<div class="pet-action-clip-entry" data-clip-entry="${escapeHtml(material.materialId ?? "")}" hidden>
				<span data-clip-summary></span>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-clip-open></button>
			</div>` : ""}
		</li>
	`.trim();
}

export function renderActionEditorMaterialPoolPage({
  actionGroup,
  systemItems,
  galleryItems,
  preferencesSnapshot,
  triggerBindings,
  showAdvancedInspector = false,
  showBackAction = true,
}: {
  actionGroup: PetActionEditorActionGroup;
  systemItems: readonly PetSystemGalleryItem[];
  galleryItems: readonly PetGalleryItem[];
  preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
  triggerBindings: PetTriggerBindings;
  showAdvancedInspector?: boolean;
  showBackAction?: boolean;
}): string {
  const catalogItems = createActionEditorMaterialPoolCatalogItems({
    systemItems,
    galleryItems,
    preferencesSnapshot,
  });
  const persistentMaterials = actionGroup.materialPool.materials.filter(
    (material) => material.assetRef,
  );
  const coverId = actionGroup.materialPool.coverMaterial?.id;
  const hasClipEditor = isPetClipSlotAllowed(actionGroup.summary.stateGroupId, actionGroup.slot, "idle");
  const hasClipReview = actionGroup.slot === "idle" || isPetFreeActivityClipSlot(actionGroup.summary.stateGroupId, actionGroup.slot);
  const materialListMarkup =
    persistentMaterials.length === 0
      ? `
					<div class="pet-action-editor-material-pool__empty" data-action-editor-material-empty="${escapeHtml(actionGroup.id)}">
						<strong>当前素材池为空</strong>
					</div>
			`.trim()
      : `
				<ul class="pet-action-editor-material-pool__list" data-action-editor-material-list="${escapeHtml(actionGroup.id)}">
					${persistentMaterials
            .map((material) =>
              renderActionEditorMaterialPoolItem({
                actionGroupId: actionGroup.id,
                actionName: actionGroup.definition.name,
                hasClipEditor,
                material: {
                  materialId: material.id,
                  src: material.src,
                  assetRef: material.assetRef as SuiteAssetRef,
                  enabled: material.enabled,
                  ...(material.label ? { label: material.label } : {}),
                },
                isCover: coverId === material.id,
                catalogItem: findActionEditorMaterialCatalogItemByRef({
                  assetRef: material.assetRef as SuiteAssetRef,
                  catalogItems,
                }),
              }),
            )
            .join("")}
				</ul>
			`.trim();
  const existingRefIds = new Set(
    persistentMaterials
      .map((material) => material.assetRef)
      .filter((assetRef): assetRef is SuiteAssetRef => assetRef !== null)
      .map(formatActionEditorAssetRefId),
  );
  const actionGroupId = escapeHtml(actionGroup.id);
  const editable = actionGroup.editable;
  const summary = actionGroup.summary;
  const selectDisabled =
    !summary.canSwitchAction ||
    !(actionGroup.authoringPolicy?.canEditTemplate ?? true);
  const actionFieldHint =
    summary.selectedTemplateFailureReason ??
    (summary.availableAppliedActions.length === 0
      ? "该动作组尚未注册模板。"
      : "修改后会在下次进入该动作组时生效。");
  const playbackFieldMarkup =
    summary.selectedTemplatePlaybackLabel === null
      ? ""
      : `
				<label class="${PET_CONSOLE_UI_CLASSES.field}">
					<div class="${PET_CONSOLE_UI_CLASSES.fieldHeader}">
						<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">播放类型</span>
					</div>
					<output data-action-editor-template-playback="${actionGroupId}">${summary.selectedTemplatePlaybackLabel}</output>
					<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">播放类型由当前动作模板决定，不在这里单独修改。</span>
				</label>
			`.trim();
  const advancedInspectorMarkup = showAdvancedInspector
    ? `
				<aside class="pet-action-editor-detail-page__inspector" data-action-editor-detail-inspector="${actionGroupId}">
					<label class="${PET_CONSOLE_UI_CLASSES.field}" for="action-editor-duration-${actionGroupId}">
						<div class="${PET_CONSOLE_UI_CLASSES.fieldHeader}">
							<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">停留时长</span>
							<output data-action-editor-duration-output="${actionGroupId}">${formatDuration(editable.durationMs)}</output>
						</div>
						<input id="action-editor-duration-${actionGroupId}" data-action-editor-duration="${actionGroupId}" type="range" min="2000" max="20000" step="500" value="${editable.durationMs}" />
						<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">修改后会同步更新该动作组的停留时长。</span>
					</label>
					<label class="${PET_CONSOLE_UI_CLASSES.field}" for="action-editor-action-template-${actionGroupId}-trigger">
						<div class="${PET_CONSOLE_UI_CLASSES.fieldHeader}">
							<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">动作模板</span>
						</div>
						${renderActionEditorActionTemplateField({
              actionGroupId: actionGroup.id,
              summary,
              disabled: selectDisabled,
            })}
						<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">${actionFieldHint}</span>
					</label>
					${renderActionEditorTriggerField({ actionGroup, triggerBindings })}
					${playbackFieldMarkup}
				</aside>
			`.trim()
    : "";

  return `
		<div class="pet-action-editor-picker-page pet-action-editor-material-pool-page" data-action-editor-material-manager="${actionGroupId}">
			<div class="pet-action-editor-picker-page__header">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">${escapeHtml(actionGroup.slot)} · 素材</p>
					<h2>${escapeHtml(actionGroup.definition.name)}</h2>
				</div>
				<div class="pet-action-editor-action-card__menu-row">
					${showBackAction ? `<button class="${PET_CONSOLE_UI_CLASSES.button} pet-action-editor-picker-page__back" type="button" data-action-editor-material-back>${showAdvancedInspector ? "返回高级动作编辑" : "返回动作素材"}</button>` : ""}
					<div class="pet-action-editor-action-card__menu-wrap">
						<button class="${PET_CONSOLE_UI_CLASSES.button} ${PET_CONSOLE_UI_CLASSES.menuTrigger}" type="button" data-action-editor-material-pool-menu-trigger aria-label="素材池更多操作" title="素材池更多操作" aria-haspopup="menu" aria-expanded="false" aria-controls="action-editor-material-pool-menu-${actionGroupId}">&#8943;</button>
						<div class="${PET_CONSOLE_UI_CLASSES.menu} pet-action-editor-action-card__menu" id="action-editor-material-pool-menu-${actionGroupId}" data-action-editor-material-pool-menu role="menu" hidden>
							<button class="${PET_CONSOLE_UI_CLASSES.menuItem}" type="button" role="menuitem" data-action-editor-reset-action-group-image="${actionGroupId}">恢复默认素材</button>
						</div>
					</div>
				</div>
			</div>
			<div class="pet-action-editor-detail-page__layout${showAdvancedInspector ? "" : " pet-action-editor-detail-page__layout--materials-only"}">
				<div class="pet-action-editor-detail-page__materials">
					<section class="pet-action-editor-material-pool">
						<div class="pet-action-editor-material-pool__summary">
							<span class="${PET_CONSOLE_UI_CLASSES.tag}" data-action-editor-material-count="${actionGroupId}">${persistentMaterials.length} 张素材</span>
							<span class="${PET_CONSOLE_UI_CLASSES.tag}" data-action-editor-material-enabled-count="${actionGroupId}">${actionGroup.materialPool.enabledMaterials.filter((material) => material.assetRef).length} 张启用</span>
							${hasClipReview ? `<button type="button" class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" data-clip-review hidden>换装检查</button>` : ""}
						</div>
						${materialListMarkup}
					</section>
					<section class="pet-action-editor-material-pool__catalog" aria-label="可加入素材">
						<div class="pet-console-section__heading">
							<h3>从当前套组图库加入</h3>
						</div>
						<div class="pet-action-editor-material-pool__catalog-grid">
							${catalogItems
                .filter((item) => item.assetRef)
                .map((item) => {
                  const assetRef = item.assetRef as SuiteAssetRef;
                  const refId = formatActionEditorAssetRefId(assetRef);
                  const isAdded = existingRefIds.has(refId);
                  return `
										<button class="pet-action-editor-material-pool__catalog-item" type="button" data-action-editor-material-add="${actionGroupId}" data-action-editor-material-catalog-item="${escapeHtml(item.id)}"${isAdded ? " disabled" : ""}>
											<img src="${escapeHtml(item.src)}" alt="${escapeHtml(item.title)}" />
											<span>${escapeHtml(item.title)}</span>
											<strong>${isAdded ? "已加入" : "加入"}</strong>
										</button>
									`.trim();
                })
                .join("")}
						</div>
					</section>
				</div>
				${advancedInspectorMarkup}
			</div>
			<div class="pet-action-editor-material-pool__preview" data-action-editor-material-preview hidden role="dialog" aria-label="素材预览">
				<button class="pet-action-editor-material-pool__preview-backdrop" type="button" aria-label="关闭预览" data-action-editor-material-preview-close></button>
				<figure class="pet-action-editor-material-pool__preview-dialog">
					<button class="pet-ui-icon-button pet-action-editor-material-pool__preview-close" type="button" aria-label="关闭预览" title="关闭预览" data-action-editor-material-preview-close data-action-editor-material-preview-dismiss>×</button>
					<img data-action-editor-material-preview-image alt="" />
					<figcaption data-action-editor-material-preview-label></figcaption>
				</figure>
			</div>
		</div>
	`.trim();
}
