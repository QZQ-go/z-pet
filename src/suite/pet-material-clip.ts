/** The binding belongs to a single material. Turning off a clip keeps the still eligible. */
export interface PetMaterialClipRef {
  id: string;
  enabled: boolean;
}

export function isPetClipId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._~-]{0,79}$/u.test(value);
}

export function isPetMaterialClipRef(value: unknown): value is PetMaterialClipRef {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const ref = value as Partial<PetMaterialClipRef>;
  return isPetClipId(ref.id) && typeof ref.enabled === 'boolean'
    && Object.keys(ref).every(key => key === 'id' || key === 'enabled');
}

export function isPetHeadPatClipSlot(stateGroupId: string, slot: string): boolean {
  return stateGroupId === 'user-feedback' && slot === 'feedback-head-pat';
}

export function isPetFreeActivityClipSlot(stateGroupId: string, slot: string): boolean {
  return stateGroupId === 'free-activity' && slot === 'free-activity';
}

export function isPetClipSlotAllowed(stateGroupId: string, slot: string, kind: unknown): boolean {
  return (isPetFreeActivityClipSlot(stateGroupId, slot) && (kind === 'idle' || kind === 'flip'))
    || (isPetHeadPatClipSlot(stateGroupId, slot) && kind === 'idle');
}
