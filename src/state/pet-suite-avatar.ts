import { BUILT_IN_ASSET_REGISTRY } from '../asset-store/pet-asset-registry';
import { sanitizeSuiteAssetRef } from './pet-preferences-sanitizers';
import type { PetSuiteAvatar, PetSuiteAvatarCrop, SuiteAssetRef } from './pet-preferences-types';

export function sanitizePetSuiteAvatarCrop(value: unknown): PetSuiteAvatarCrop | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const { x, y, width, height } = value as Partial<PetSuiteAvatarCrop>;
  if (
    typeof x !== 'number' || typeof y !== 'number' ||
    typeof width !== 'number' || typeof height !== 'number' ||
    ![x, y, width, height].every(Number.isFinite) ||
    x < 0 || y < 0 || width <= 0 || height <= 0 ||
    x + width > 1 + Number.EPSILON || y + height > 1 + Number.EPSILON
  ) return undefined;
  return { x, y, width, height };
}

/** A square in source pixels need not have equal normalized width and height. */
export function isPetSuiteAvatarCropSquare(
  crop: PetSuiteAvatarCrop,
  size: { width: number; height: number },
): boolean {
  return !!sanitizePetSuiteAvatarCrop(crop) &&
    Number.isFinite(size.width) && Number.isFinite(size.height) &&
    size.width > 0 && size.height > 0 &&
    Math.abs(crop.width * size.width - crop.height * size.height) <= 1;
}

export function sanitizePetSuiteAvatar<TRef = SuiteAssetRef>(
  value: unknown,
  sanitizeRef: (value: unknown) => TRef | undefined = sanitizeAvatarAssetRef as (value: unknown) => TRef | undefined,
): PetSuiteAvatar<TRef> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const candidate = value as Partial<PetSuiteAvatar<TRef>>;
  if (candidate.schemaVersion !== 1) return undefined;
  const assetRef = sanitizeRef(candidate.assetRef);
  if (!assetRef) return undefined;
  if (candidate.source === undefined) return { schemaVersion: 1, assetRef };
  if (!candidate.source || typeof candidate.source !== 'object' || Array.isArray(candidate.source)) return undefined;
  const sourceRef = sanitizeRef(candidate.source.assetRef);
  const crop = sanitizePetSuiteAvatarCrop(candidate.source.crop);
  if (!sourceRef || !crop) return undefined;
  return { schemaVersion: 1, assetRef, source: { assetRef: sourceRef, crop } };
}

/**
 * The built-in avatar belongs to the template-seeded default suite. A copy of
 * that ref on a user/imported suite is legacy projection residue, not a
 * selectable custom avatar.
 */
export function isDefaultPetSuiteAvatar(
  avatar: PetSuiteAvatar | undefined,
): boolean {
  return avatar?.assetRef.type === 'system' && avatar.assetRef.assetId === 'default-pet/avatar';
}

function sanitizeAvatarAssetRef(value: unknown): SuiteAssetRef | undefined {
  const ref = sanitizeSuiteAssetRef(value);
  if (!ref || (ref.type === 'system' && !BUILT_IN_ASSET_REGISTRY[ref.assetId])) return undefined;
  return ref;
}

export function clonePetSuiteAvatar<TRef extends { type: string; assetId: string }>(
  avatar: PetSuiteAvatar<TRef>,
): PetSuiteAvatar<TRef> {
  return {
    schemaVersion: 1,
    assetRef: { ...avatar.assetRef },
    ...(avatar.source ? {
      source: { assetRef: { ...avatar.source.assetRef }, crop: { ...avatar.source.crop } },
    } : {}),
  };
}

export function arePetSuiteAvatarsEqual(
  left: PetSuiteAvatar | undefined,
  right: PetSuiteAvatar | undefined,
): boolean {
  return JSON.stringify(left ? clonePetSuiteAvatar(left) : null) ===
    JSON.stringify(right ? clonePetSuiteAvatar(right) : null);
}
