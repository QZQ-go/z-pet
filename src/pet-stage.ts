import { getPetModeClass, type PetState } from './pet-state';

interface RenderPetStageOptions {
  state: PetState;
  idleAssetUrl: string;
  workingAssetUrl: string;
}

export function renderPetStage({ state, idleAssetUrl, workingAssetUrl }: RenderPetStageOptions): string {
  const frontFaceClass = state.mode === 'working' ? 'pet-card__face pet-card__face--front pet-card__face--hidden' : 'pet-card__face pet-card__face--front';
  const backFaceClass = state.mode === 'idle' ? 'pet-card__face pet-card__face--back pet-card__face--hidden' : 'pet-card__face pet-card__face--back';

  return `
    <div class="pet-shell">
      <div class="pet-stage ${getPetModeClass(state)}" data-tauri-drag-region>
        <button class="pet-card" type="button" aria-label="Toggle pet mode" data-tauri-drag-region="false">
          <span class="${frontFaceClass}">
            <img class="pet-image" src="${idleAssetUrl}" alt="Desktop pet" draggable="false" />
          </span>
          <span class="${backFaceClass}">
            <img class="pet-image" src="${workingAssetUrl}" alt="Desktop pet" draggable="false" />
          </span>
        </button>
      </div>
    </div>
  `.trim();
}
