export type PetMode =
  | 'idle'
  | 'working'
  | 'rest-phone'
  | 'rest-tiptoe'
  | 'rest-popsicle'
  | 'rest-looking'
  | 'feedback-head-pat'
  | 'feedback-shy'
  | 'feedback-phone-call'
  | 'feedback-thinking'
  | 'expression'
  | 'expression-singing'
  | 'expression-crying'
  | 'expression-angry'
  | 'expression-happy'
  | 'expression-sleepy'
  | 'expression-smug'
  | 'expression-confused';

export type PetMainlineMode = 'idle';

export interface PetState {
  mode: PetMode;
}

export function createPetState(): PetState {
  return { mode: 'idle' };
}

export function isMainlineMode(mode: PetMode): mode is PetMainlineMode {
  return mode === 'idle';
}

export function isTemporaryMode(mode: PetMode): boolean {
  return isRestMode(mode) || isFeedbackMode(mode) || isExpressionMode(mode);
}

export function isFeedbackMode(mode: PetMode): boolean {
  return mode.startsWith('feedback-');
}

export function isExpressionMode(mode: PetMode): boolean {
  return mode.startsWith('expression');
}

export function getMainlineMode(_mode: PetMode): PetMainlineMode {
  return 'idle';
}

export function getPetModeClass(state: PetState): string {
  return `pet--${state.mode}`;
}

export function isRestMode(mode: PetMode): boolean {
  return mode === 'rest-phone' || mode === 'rest-tiptoe' || mode === 'rest-popsicle' || mode === 'rest-looking';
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
