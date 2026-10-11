import { describe, expect, it } from 'vitest';
import {
  clonePetSuiteAvatar,
  isDefaultPetSuiteAvatar,
  isPetSuiteAvatarCropSquare,
  sanitizePetSuiteAvatar,
} from './pet-suite-avatar';

describe('pet suite avatar model', () => {
  it('sanitizes bounded normalized crop coordinates and deep clones metadata', () => {
    const avatar = sanitizePetSuiteAvatar({
      schemaVersion: 1,
      assetRef: { type: 'user', assetId: 'user:upload/avatar' },
      source: {
        assetRef: { type: 'user', assetId: 'user:upload/idle' },
        crop: { x: 0.1, y: 0, width: 0.5, height: 1 },
      },
    });
    expect(avatar).toBeDefined();
    expect(isPetSuiteAvatarCropSquare(avatar!.source!.crop, { width: 200, height: 100 })).toBe(true);
    const clone = clonePetSuiteAvatar(avatar!);
    clone.source!.crop.x = 0.2;
    expect(avatar!.source!.crop.x).toBe(0.1);
  });

  it('rejects invalid or out of bounds crop values', () => {
    expect(sanitizePetSuiteAvatar({
      schemaVersion: 1,
      assetRef: { type: 'user', assetId: 'user:avatar' },
      source: { assetRef: { type: 'user', assetId: 'user:source' }, crop: { x: 0, y: 0, width: 2, height: 1 } },
    })).toBeUndefined();
  });

  it('identifies the template-owned default avatar ref', () => {
    expect(isDefaultPetSuiteAvatar({
      schemaVersion: 1,
      assetRef: { type: 'system', assetId: 'default-pet/avatar' },
    })).toBe(true);
    expect(isDefaultPetSuiteAvatar({
      schemaVersion: 1,
      assetRef: { type: 'user', assetId: 'user:upload/avatar' },
    })).toBe(false);
    expect(isDefaultPetSuiteAvatar(undefined)).toBe(false);
  });
});
