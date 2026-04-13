import { renderPetStage } from './pet-stage';
import { createPetState, getPetModeClass, togglePetMode, type PetState } from './pet-state';

interface MountPetAppOptions {
  idleAssetUrl: string;
  workingAssetUrl: string;
}

export function mountPetApp(root: HTMLElement, { idleAssetUrl, workingAssetUrl }: MountPetAppOptions): void {
  let state: PetState = createPetState();

  root.innerHTML = renderPetStage({
    state,
    idleAssetUrl,
    workingAssetUrl,
  });

  const stage = root.querySelector<HTMLElement>('.pet-stage');
  const card = root.querySelector<HTMLElement>('.pet-card');
  const frontFace = root.querySelector<HTMLElement>('.pet-card__face--front');
  const backFace = root.querySelector<HTMLElement>('.pet-card__face--back');

  if (!stage || !card || !frontFace || !backFace) {
    throw new Error('Pet stage failed to mount');
  }

  const mountedFrontFace = frontFace;
  const mountedBackFace = backFace;

  function syncFaceVisibility(): void {
    const isWorking = state.mode === 'working';

    mountedFrontFace.classList.toggle('pet-card__face--hidden', isWorking);
    mountedBackFace.classList.toggle('pet-card__face--hidden', !isWorking);
  }

  syncFaceVisibility();

  card.addEventListener('click', () => {
    stage.classList.remove(getPetModeClass(state));
    state = togglePetMode(state);
    stage.classList.add(getPetModeClass(state));
    syncFaceVisibility();
  });
}
