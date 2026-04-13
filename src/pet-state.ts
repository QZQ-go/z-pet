export type PetMode = 'idle' | 'working' | 'rest-phone' | 'rest-tiptoe';

export interface PetState {
  mode: PetMode;
}

export function createPetState(): PetState {
  return { mode: 'idle' };
}

export function getPetModeClass(state: PetState): string {
  return `pet--${state.mode}`;
}

export function isRestMode(mode: PetMode): boolean {
  return mode === 'rest-phone' || mode === 'rest-tiptoe';
}

export function getToggleAxisMode(mode: PetMode): 'idle' | 'working' {
  return mode === 'working' ? 'working' : 'idle';
}

export function getHitTestTargetMode(mode: PetMode): PetMode {
  return mode;
}

export function togglePetMode(state: PetState): PetState {
  return { mode: getToggleAxisMode(state.mode) === 'working' ? 'idle' : 'working' };
}
