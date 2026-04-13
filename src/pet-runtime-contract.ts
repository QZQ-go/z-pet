export type PetRuntimeCommand =
  | { type: 'set-interactive'; interactive: boolean }
  | { type: 'refresh-interactivity' }
  | { type: 'interrupt-rest-cycle' }
  | { type: 'refresh-rest-cycle' };
