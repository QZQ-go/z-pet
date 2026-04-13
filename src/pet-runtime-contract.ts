export const PET_IDLE_REST_DELAY_MS = 20_000;
export const PET_IDLE_REST_DELAY_JITTER_MS = 2_000;
export const PET_REST_DURATION_MS = 5_000;
export const PET_REST_DURATION_JITTER_MS = 800;

export const PET_FLIP_TRANSITION_MS = 680;
export const PET_FLIP_TRANSITION_CLASS = 'pet-card--flipping';
export const PET_FLIP_TO_WORKING_CLASS = 'pet-card--flipping-to-working';
export const PET_FLIP_TO_IDLE_CLASS = 'pet-card--flipping-to-idle';

export type PetRuntimeCommand =
  | { type: 'set-interactive'; interactive: boolean }
  | { type: 'refresh-interactivity' }
  | { type: 'interrupt-rest-cycle' }
  | { type: 'refresh-rest-cycle' };
