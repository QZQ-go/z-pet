import { getPetModeClass, type PetState } from './pet-state';

interface RenderPetStageOptions {
  state: PetState;
  assetUrl: string;
}

export function renderPetStage({ state, assetUrl }: RenderPetStageOptions): string {
  return `
    <div class="pet-shell">
      <div class="pet-stage ${getPetModeClass(state)}" data-tauri-drag-region>
        <img class="pet-image" src="${assetUrl}" alt="Desktop pet" draggable="false" />
      </div>
    </div>
  `.trim();
}
