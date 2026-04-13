export type PetMode = 'idle' | 'working';

export interface PetState {
  mode: PetMode;
}

export function createPetState(): PetState {
  return { mode: 'idle' };
}

export function getPetModeClass(state: PetState): string {
  return `pet--${state.mode}`;
}

export function togglePetMode(state: PetState): PetState {
  return { mode: state.mode === 'idle' ? 'working' : 'idle' };
}
