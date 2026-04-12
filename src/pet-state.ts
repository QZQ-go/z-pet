export type PetMode = 'idle';

export interface PetState {
  mode: PetMode;
}

export function createPetState(): PetState {
  return { mode: 'idle' };
}

export function getPetModeClass(state: PetState): string {
  return `pet--${state.mode}`;
}
