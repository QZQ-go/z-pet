import type {
  PetActionEditorActionGroup,
} from "../suite/pet-action-editor-model";
import type { PetVisualSlot } from "../asset-store/pet-appearance";
import {
  type PetActionGroupMaterialRef,
  type PetGalleryItem,
  type PetPreferences,
  type SuiteAssetRef,
} from "../state/pet-preferences";
import {
  renderActionEditorEmptyPreview,
  resolveGalleryItemLabel,
  type PetSystemGalleryItem,
} from "./panels";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";
import { resolveActionEditorPickerItemAssetRef } from "./action-editor-picker";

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

function createActionEditorMaterialPoolCatalogItems({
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
  material,
  isCover,
  catalogItem,
}: {
  actionGroupId: string;
  material: PetActionGroupMaterialRef;
  isCover: boolean;
  catalogItem: ActionEditorMaterialPoolCatalogItem | null;
}): string {
  const materialRefId = escapeHtml(formatActionEditorAssetRefId(material.assetRef));
  const label = escapeHtml(material.label ?? catalogItem?.title ?? material.assetRef.assetId);
  const previewSrc = catalogItem?.src ?? "";
  const coverActionAttributes = isCover ? " disabled aria-disabled=\"true\"" : "";

  return `
		<li class="pet-action-editor-material-pool__item" data-action-editor-material-item="${materialRefId}">
			<div class="pet-action-editor-material-pool__thumb">
				${
          previewSrc
            ? `<img src="${escapeHtml(previewSrc)}" alt="${label}" />`
            : renderActionEditorEmptyPreview({
                slot: actionGroupId as PetVisualSlot,
                label,
              })
        }
			</div>
			<div class="pet-action-editor-material-pool__item-copy">
				<strong>${label}</strong>
				<span>${isCover ? "封面素材" : material.enabled ? "运行时启用" : "已停用"}</span>
			</div>
			<div class="pet-action-editor-material-pool__item-actions">
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-action-editor-material-toggle="${escapeHtml(actionGroupId)}" data-action-editor-material-ref="${materialRefId}">${material.enabled ? "停用" : "启用"}</button>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-action-editor-material-cover="${escapeHtml(actionGroupId)}" data-action-editor-material-ref="${materialRefId}"${coverActionAttributes}>设为封面</button>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostDanger}" type="button" data-action-editor-material-remove="${escapeHtml(actionGroupId)}" data-action-editor-material-ref="${materialRefId}">移除</button>
			</div>
		</li>
	`.trim();
}

export function renderActionEditorMaterialPoolPage({
  actionGroup,
  systemItems,
  galleryItems,
  preferencesSnapshot,
}: {
  actionGroup: PetActionEditorActionGroup;
  systemItems: readonly PetSystemGalleryItem[];
  galleryItems: readonly PetGalleryItem[];
  preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
}): string {
  const catalogItems = createActionEditorMaterialPoolCatalogItems({
    systemItems,
    galleryItems,
    preferencesSnapshot,
  });
  const persistentMaterials = actionGroup.materialPool.materials.filter(
    (material) => !material.isLegacySingleMaterial && material.assetRef,
  );
  const coverAssetRef =
    actionGroup.materialPool.coverMaterial?.isLegacySingleMaterial
      ? null
      : actionGroup.materialPool.coverMaterial?.assetRef ?? null;
  const materialListMarkup =
    persistentMaterials.length === 0
      ? `
				<div class="pet-action-editor-material-pool__empty" data-action-editor-material-empty="${escapeHtml(actionGroup.id)}">
					<strong>当前素材池为空</strong>
					<span>从下方素材中添加后，运行时会在启用素材里随机选择。</span>
				</div>
			`.trim()
      : `
				<ul class="pet-action-editor-material-pool__list" data-action-editor-material-list="${escapeHtml(actionGroup.id)}">
					${persistentMaterials
            .map((material) =>
              renderActionEditorMaterialPoolItem({
                actionGroupId: actionGroup.id,
                material: {
                  assetRef: material.assetRef as SuiteAssetRef,
                  enabled: material.enabled,
                  ...(material.label ? { label: material.label } : {}),
                },
                isCover:
                  coverAssetRef?.type === material.assetRef?.type &&
                  coverAssetRef?.assetId === material.assetRef?.assetId,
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

  return `
		<div class="pet-action-editor-picker-page pet-action-editor-material-pool-page" data-action-editor-material-manager="${escapeHtml(actionGroup.id)}">
			<div class="pet-action-editor-picker-page__header">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Material Pool / ${escapeHtml(actionGroup.slot)}</p>
					<h2>${escapeHtml(actionGroup.definition.name)}</h2>
					<p class="pet-console-section__caption">管理这个动作组的多张素材；运行时会从启用素材中随机挑选，封面用于卡片预览。</p>
				</div>
				<button class="${PET_CONSOLE_UI_CLASSES.button} pet-action-editor-picker-page__back" type="button" data-action-editor-material-back>返回动作组列表</button>
			</div>
			<section class="pet-action-editor-material-pool">
				<div class="pet-action-editor-material-pool__summary">
					<span class="${PET_CONSOLE_UI_CLASSES.tag}" data-action-editor-material-count="${escapeHtml(actionGroup.id)}">${persistentMaterials.length} 张素材</span>
					<span class="${PET_CONSOLE_UI_CLASSES.tag}" data-action-editor-material-enabled-count="${escapeHtml(actionGroup.id)}">${actionGroup.materialPool.enabledMaterials.filter((material) => !material.isLegacySingleMaterial).length} 张启用</span>
				</div>
				${materialListMarkup}
			</section>
			<section class="pet-action-editor-material-pool__catalog" aria-label="可加入素材">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Add Material</p>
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
								<button class="pet-action-editor-material-pool__catalog-item" type="button" data-action-editor-material-add="${escapeHtml(actionGroup.id)}" data-action-editor-material-catalog-item="${escapeHtml(item.id)}"${isAdded ? " disabled" : ""}>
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
	`.trim();
}
