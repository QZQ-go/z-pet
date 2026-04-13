export type PetRuntimeCommand =
  | { type: 'set-interactive'; interactive: boolean }
  | { type: 'refresh-interactivity' };
