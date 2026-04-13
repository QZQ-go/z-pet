import { getPetModeClass, type PetState } from './pet-state';

interface RenderPetStageOptions {
  state: PetState;
  idleAssetUrl: string;
  workingAssetUrl: string;
  restPhoneAssetUrl: string;
  restTiptoeAssetUrl: string;
  petScale?: number;
  resizeUi?: {
    isMenuOpen: boolean;
    menuX: number;
    menuY: number;
    isEditing: boolean;
  };
}

const resizeCorners = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;

function getPetCardClass(state: PetState): string {
  return state.mode === 'working'
    ? 'pet-card pet-card--working pet-card--front-visible'
    : 'pet-card pet-card--idle pet-card--front-visible';
}

function resolvePetAssetUrl({ state, idleAssetUrl, workingAssetUrl, restPhoneAssetUrl, restTiptoeAssetUrl }: RenderPetStageOptions): string {
  switch (state.mode) {
    case 'working':
      return workingAssetUrl;
    case 'rest-phone':
      return restPhoneAssetUrl;
    case 'rest-tiptoe':
      return restTiptoeAssetUrl;
    default:
      return idleAssetUrl;
  }
}

export function renderPetStage({
  state,
  idleAssetUrl,
  workingAssetUrl,
  restPhoneAssetUrl,
  restTiptoeAssetUrl,
  petScale = 1,
  resizeUi,
}: RenderPetStageOptions): string {
  const isMenuOpen = resizeUi?.isMenuOpen ?? false;
  const isEditing = resizeUi?.isEditing ?? false;
  const menuX = resizeUi?.menuX ?? 0;
  const menuY = resizeUi?.menuY ?? 0;
  const petCardClass = getPetCardClass(state);
  const petAssetUrl = resolvePetAssetUrl({ state, idleAssetUrl, workingAssetUrl, restPhoneAssetUrl, restTiptoeAssetUrl, petScale, resizeUi });

  return `
    <div class="pet-shell">
      <div class="pet-context-menu" role="menu" aria-label="Pet options"${isMenuOpen ? '' : ' hidden'} style="left: ${menuX}px; top: ${menuY}px;">
        <button class="pet-context-menu__action" role="menuitem" type="button" data-action="resize">调整大小</button>
        <button class="pet-context-menu__action" role="menuitem" type="button" data-action="close-window">关闭桌宠</button>
      </div>
      <div class="pet-stage ${getPetModeClass(state)}" data-tauri-drag-region style="--pet-scale: ${petScale}">
        <button class="${petCardClass}" type="button" aria-label="Toggle pet mode" data-tauri-drag-region="false">
          <div class="pet-card__flip-layer">
            <div class="pet-card__face pet-card__face--front pet-card__face--idle">
              <img class="pet-image pet-card__image pet-card__image--front" src="${petAssetUrl}" alt="Desktop pet" draggable="false" />
            </div>
            <div class="pet-card__face pet-card__face--back pet-card__face--working">
              <img class="pet-image pet-card__image pet-card__image--back" src="${state.mode === 'working' ? idleAssetUrl : state.mode === 'idle' ? workingAssetUrl : petAssetUrl}" alt="Desktop pet" draggable="false" />
            </div>
          </div>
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
