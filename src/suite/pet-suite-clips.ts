import { isUserAssetId } from '../asset-store/pet-installed-asset-store';
import type { PetSuiteActionGroupsV2 } from './pet-action-group-v2';
import { PET_CLIP_PACKAGE_LIMITS, clipAllocation, readClipShape } from './pet-suite-clip-manifest';
import type { PetSuite, PetSuiteClip, SuiteAssetRef } from './pet-suite-model';

export function sanitizePetSuiteClip(value: unknown): PetSuiteClip | undefined {
  try {
    const clip = readClipShape(value, 'suite.clips');
    const { peakDecodedPageBytes, maskBytes } = clipAllocation(clip);
    if (peakDecodedPageBytes > PET_CLIP_PACKAGE_LIMITS.peakDecodedPageBytes
      || maskBytes > PET_CLIP_PACKAGE_LIMITS.clipMaskBytes) return;
    const refs: SuiteAssetRef[] = [];
    for (const raw of clip.pages) {
      if (typeof raw !== 'object' || !raw) return;
      const { type, assetId } = raw as Partial<SuiteAssetRef>;
      if (typeof assetId !== 'string' || !assetId || assetId.length > 256) return;
      if (type !== 'user' && type !== 'system') return;
      if (type === 'user' && !isUserAssetId(assetId)) return;
      refs.push({ type, assetId });
    }
    return { ...clip, pages: refs };
  } catch {
    return;
  }
}

/** Keep disabled candidates and idle clips awaiting a matching pose. Unbinding
 * the last owner removes only this suite's reference, never an asset file. */
export function boundPetSuiteClips(
  clips: unknown,
  groups?: PetSuiteActionGroupsV2,
): PetSuite['clips'] {
  if (!clips || typeof clips !== 'object' || !groups) return;
  const owned = new Map<string, PetSuiteClip>();
  for (const group of groups.groups) {
    for (const { clipRef } of group.visual.materialPool.materials) {
      if (!clipRef || owned.has(clipRef.id) || !Object.prototype.hasOwnProperty.call(clips, clipRef.id)) continue;
      const clip = sanitizePetSuiteClip((clips as Record<string, unknown>)[clipRef.id]);
      if (clip) owned.set(clipRef.id, clip);
    }
  }
  return owned.size ? Object.fromEntries(owned) : undefined;
}
