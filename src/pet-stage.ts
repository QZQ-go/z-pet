import { getPetModeClass, type PetState } from './pet-state';

interface RenderPetStageOptions {
  state: PetState;
  idleAssetUrl: string;
  workingAssetUrl: string;
  petScale?: number;
  resizeUi?: {
    isMenuOpen: boolean;
    menuX: number;
    menuY: number;
    isEditing: boolean;
  };
}

const resizeCorners = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;

export function renderPetStage({
  state,
  idleAssetUrl,
  workingAssetUrl,
  petScale = 1,
  resizeUi,
}: RenderPetStageOptions): string {
  const frontFaceClass = state.mode === 'working' ? 'pet-card__face pet-card__face--front pet-card__face--hidden' : 'pet-card__face pet-card__face--front';
  const backFaceClass = state.mode === 'idle' ? 'pet-card__face pet-card__face--back pet-card__face--hidden' : 'pet-card__face pet-card__face--back';
  const isMenuOpen = resizeUi?.isMenuOpen ?? false;
  const isEditing = resizeUi?.isEditing ?? false;
  const menuX = resizeUi?.menuX ?? 0;
  const menuY = resizeUi?.menuY ?? 0;

  return `
    <div class="pet-shell">
      <div class="pet-context-menu" role="menu" aria-label="Pet options"${isMenuOpen ? '' : ' hidden'} style="left: ${menuX}px; top: ${menuY}px;">
        <button class="pet-context-menu__action" role="menuitem" type="button" data-action="resize">调整大小</button>
        <button class="pet-context-menu__action" role="menuitem" type="button" data-action="close-window">关闭桌宠</button>
      </div>
      <div class="pet-stage ${getPetModeClass(state)}" data-tauri-drag-region style="--pet-scale: ${petScale}">
        <button class="pet-card" type="button" aria-label="Toggle pet mode" data-tauri-drag-region="false">
          <span class="${frontFaceClass}">
            <img class="pet-image" src="${idleAssetUrl}" alt="Desktop pet" draggable="false" />
          </span>
          <span class="${backFaceClass}">
            <img class="pet-image" src="${workingAssetUrl}" alt="Desktop pet" draggable="false" />
          </span>
        </button>
        <div class="pet-resize-overlay"${isEditing ? '' : ' hidden'}>
          <div class="pet-resize-actions">
            <button class="pet-resize-action" type="button" data-action="save-resize"${isEditing ? '' : ' hidden'}>保存</button>
            <button class="pet-resize-action" type="button" data-action="cancel-resize"${isEditing ? '' : ' hidden'}>取消</button>
          </div>
          ${resizeCorners.map((corner) => `<button class="pet-resize-handle" type="button" aria-label="Resize pet" data-resize-corner="${corner}"${isEditing ? '' : ' hidden'}></button>`).join('')}
        </div>
      </div>
    </div>
  `.trim();
}
