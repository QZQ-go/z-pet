import type { PetStageVisualSnapshot } from '../asset-store/pet-appearance';
import { PET_STAGE_BASE_HEIGHT_PX, PET_STAGE_BASE_WIDTH_PX } from './pet-runtime-contract';
import { getPetModeClass, type PetMode } from './pet-state';

export interface PetStageContextMenuAction {
  id: string;
  label: string;
  destructive?: boolean;
  checked?: boolean;
}

export interface PetStageContextMenuGroup {
  label: string;
  kind?: 'danger';
  actions: readonly PetStageContextMenuAction[];
}

export interface RenderPetStageOptions {
  visualSnapshot: PetStageVisualSnapshot;
  petScale?: number;
  contextMenuGroups?: readonly PetStageContextMenuGroup[];
  resizeUi?: {
    isMenuOpen: boolean;
    menuX: number;
    menuY: number;
    isEditing: boolean;
    scaleLabel: string;
  };
}

export interface RenderPetSubjectStageOptions {
  visualSnapshot: PetStageVisualSnapshot;
  petScale?: number;
  label?: string;
}

const resizeCorners = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;

function getPetCardClass(mode: PetMode): string {
  return mode === 'working'
    ? 'pet-card pet-card--working pet-card--front-visible'
    : 'pet-card pet-card--idle pet-card--front-visible';
}

export function renderPetMotionLayerStack(imageMarkup: string): string {
	return `
    <div class="pet-motion-frame" data-pet-motion-layer="frame">
      <div class="pet-motion-frame-bob" data-pet-motion-sublayer="translate-y-bob">
        <div class="pet-motion-frame-overshoot" data-pet-motion-sublayer="overshoot-bounce">
          <div class="pet-motion-frame-freeze" data-pet-motion-sublayer="freeze-then-release">
            <div class="pet-motion-frame-alert" data-pet-motion-sublayer="alert-pop">
              <div class="pet-motion-tilt" data-pet-motion-layer="tilt">
                <div class="pet-motion-scale" data-pet-motion-layer="scale">
                  <div class="pet-motion-mask" data-pet-motion-layer="mask">
                    ${imageMarkup}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
	`.trim();
}

function renderPetContextMenuGroups(groups: readonly PetStageContextMenuGroup[] = []): string {
  return groups.map((group, index) => `
        ${index > 0 ? '<div class="pet-context-menu__separator" role="separator" aria-hidden="true"></div>' : ''}
        <div class="pet-context-menu__group${group.kind === 'danger' ? ' pet-context-menu__group--danger' : ''}" role="group" aria-label="${group.label}">
          ${group.actions.map((action) => {
            const role = typeof action.checked === 'boolean' ? 'menuitemcheckbox' : 'menuitem';
            const checkedAttribute = typeof action.checked === 'boolean'
              ? ` aria-checked="${action.checked ? 'true' : 'false'}" data-checked="${action.checked ? 'true' : 'false'}"`
              : '';
            return `<button class="pet-context-menu__action" role="${role}" type="button" data-action="${action.id}"${checkedAttribute}${action.destructive ? ' data-destructive="true"' : ''}>${action.label}</button>`;
          }).join('')}
        </div>
      `.trim()).join('');
}

export function renderPetSubjectStage({
  visualSnapshot,
  petScale = 1,
  label = "Desktop pet",
}: RenderPetSubjectStageOptions): string {
  const petCardClass = getPetCardClass(visualSnapshot.mode);
  const subjectFrameWidth = Math.round(PET_STAGE_BASE_WIDTH_PX * petScale);
  const subjectFrameHeight = Math.round(PET_STAGE_BASE_HEIGHT_PX * petScale);
  const stageStyle = `--pet-scale: ${petScale}; --pet-subject-frame-width: ${subjectFrameWidth}px; --pet-subject-frame-height: ${subjectFrameHeight}px;`;

  return `
    <div class="pet-stage ${getPetModeClass(visualSnapshot)} pet-stage--embedded" data-embedded-pet-stage style="${stageStyle}">
      <div class="pet-central-stage">
        <div class="pet-subject-frame" data-pet-subject-frame>
          <div class="${petCardClass}" role="img" aria-label="${label}">
            <div class="pet-card__flip-layer">
              <div class="pet-card__face pet-card__face--front pet-card__face--idle">
                ${renderPetMotionLayerStack(`<img class="pet-image pet-card__image pet-card__image--front" src="${visualSnapshot.frontAssetSrc}" alt="${label}" draggable="false" />`)}
              </div>
              <div class="pet-card__face pet-card__face--back pet-card__face--working">
                ${renderPetMotionLayerStack(`<img class="pet-image pet-card__image pet-card__image--back" src="${visualSnapshot.backAssetSrc}" alt="${label}" draggable="false" />`)}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `.trim();
}

export function renderPetStage({
  visualSnapshot,
  petScale = 1,
  contextMenuGroups,
  resizeUi,
}: RenderPetStageOptions): string {
  const isEditing = resizeUi?.isEditing ?? false;
  const isMenuOpen = (resizeUi?.isMenuOpen ?? false) && !isEditing;
  const menuX = resizeUi?.menuX ?? 0;
  const menuY = resizeUi?.menuY ?? 0;
  const scaleLabel = resizeUi?.scaleLabel ?? '';
  const petCardClass = getPetCardClass(visualSnapshot.mode);
  const subjectFrameWidth = Math.round(PET_STAGE_BASE_WIDTH_PX * petScale);
  const subjectFrameHeight = Math.round(PET_STAGE_BASE_HEIGHT_PX * petScale);
  const stageStyle = `--pet-scale: ${petScale}; --pet-subject-frame-width: ${subjectFrameWidth}px; --pet-subject-frame-height: ${subjectFrameHeight}px;`;

  return `
    <div class="pet-shell">
      <div class="pet-context-menu" role="menu" aria-label="Pet options" aria-orientation="vertical"${isMenuOpen ? '' : ' hidden'} style="left: ${menuX}px; top: ${menuY}px;">
        ${renderPetContextMenuGroups(contextMenuGroups)}
      </div>
      <div class="pet-stage ${getPetModeClass(visualSnapshot)}" data-tauri-drag-region style="${stageStyle}">
        <div class="pet-central-stage">
          <div class="pet-subject-frame" data-pet-subject-frame>
            <button class="${petCardClass}" type="button" aria-label="Toggle pet mode" data-tauri-drag-region="false">
              <div class="pet-card__flip-layer">
                <div class="pet-card__face pet-card__face--front pet-card__face--idle">
                  ${renderPetMotionLayerStack(`<img class="pet-image pet-card__image pet-card__image--front" src="${visualSnapshot.frontAssetSrc}" alt="Desktop pet" draggable="false" />`)}
                </div>
                <div class="pet-card__face pet-card__face--back pet-card__face--working">
                  ${renderPetMotionLayerStack(`<img class="pet-image pet-card__image pet-card__image--back" src="${visualSnapshot.backAssetSrc}" alt="Desktop pet" draggable="false" />`)}
                </div>
              </div>
            </button>
          </div>
        </div>
        <div class="pet-resize-overlay" data-tauri-drag-region="false"${isEditing ? '' : ' hidden'}>
          <div class="pet-visual-frame" data-tauri-drag-region="false">
            ${resizeCorners.map((corner) => `<button class="pet-resize-handle" type="button" aria-label="调整桌宠大小" data-resize-corner="${corner}" data-tauri-drag-region="false"${isEditing ? '' : ' hidden'}></button>`).join('')}
          </div>
          <div class="pet-resize-actions">
            <div class="pet-resize-scale-label" data-resize-scale-label title="双击输入目标大小"${isEditing ? '' : ' hidden'}><span class="pet-resize-scale-label__value" data-resize-scale-label-value role="textbox" aria-label="目标大小百分比" contenteditable="false">${scaleLabel}</span></div>
            <button class="pet-resize-action" type="button" data-action="save-resize" data-tauri-drag-region="false"${isEditing ? '' : ' hidden'}>保存</button>
            <button class="pet-resize-action" type="button" data-action="cancel-resize" data-tauri-drag-region="false"${isEditing ? '' : ' hidden'}>取消</button>
          </div>
        </div>
      </div>
    </div>
  `.trim();
}
