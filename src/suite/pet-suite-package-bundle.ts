import { isStaticAlphaWebp } from './pet-suite-clip-package-webp';
import { measureClips } from './pet-suite-clip-manifest';
import type {
  PetSuitePackageAssetMime,
  PetSuitePackageManifest,
  PetSuitePackageManifestAsset,
} from './pet-suite-package-manifest';
import { ZPET_PACKAGE_LIMITS } from './pet-suite-package-format';

export interface PetSuitePackageAssetPayload {
  path: string;
  mime: PetSuitePackageAssetMime;
  size: number;
  bytes: Uint8Array;
}

export type PetSuitePackageAssetPayloads = Record<string, PetSuitePackageAssetPayload>;

export interface PetSuitePackagePreviewPayload {
  path: 'thumbnails/preview.webp';
  mime: 'image/webp';
  size: number;
  bytes: Uint8Array;
}

export interface PetSuitePackageBundle {
  manifest: PetSuitePackageManifest;
  assets: PetSuitePackageAssetPayloads;
  preview?: PetSuitePackagePreviewPayload;
}

export function listPackageAssetRefs(manifest: PetSuitePackageManifest): string[] {
  return [...listPackagePortraitRefs(manifest), ...Object.values(manifest.suite.clips ?? {}).flatMap(clip => clip.pages)];
}

export function listPackagePortraitRefs(manifest: PetSuitePackageManifest): string[] {
  const appearanceAssetIds = Object.values(manifest.suite.appearanceRefs).reduce<string[]>((assetIds, ref) => {
    if (ref?.type === 'package' && !assetIds.includes(ref.assetId)) {
      assetIds.push(ref.assetId);
    }

    return assetIds;
  }, []);

  const galleryAssetIds = (manifest.suite.galleryItems ?? []).reduce<string[]>((assetIds, item) => {
    const ref = item.assetRef;
    if (ref?.type === 'package' && !assetIds.includes(ref.assetId)) {
      assetIds.push(ref.assetId);
    }

    return assetIds;
  }, appearanceAssetIds);

  const avatarAssetIds = [...galleryAssetIds];
  const avatar = manifest.suite.avatar;
  for (const ref of [avatar?.assetRef, avatar?.source?.assetRef]) {
    if (ref?.type === 'package' && !avatarAssetIds.includes(ref.assetId)) {
      avatarAssetIds.push(ref.assetId);
    }
  }

  return manifest.suite.actionGroups.groups.reduce<string[]>((assetIds, actionGroup) => {
    for (const material of actionGroup.visual.materialPool.materials) {
      if (material.assetRef.type === 'package' && !assetIds.includes(material.assetRef.assetId)) {
        assetIds.push(material.assetRef.assetId);
      }
    }

    return assetIds;
  }, avatarAssetIds);
}

export function validatePackageAssetPayload(
  asset: PetSuitePackageManifestAsset,
  payload: PetSuitePackageAssetPayload,
): boolean {
  return asset.path === payload.path
    && asset.mime === payload.mime
    && asset.size === payload.size
    && payload.bytes.byteLength === asset.size
    && payload.bytes.byteLength <= ZPET_PACKAGE_LIMITS.assetMaxBytes
    && isValidPackageImagePayload(payload.bytes, asset.mime);
}

export function validatePackagePreviewPayload(
  preview: PetSuitePackagePreviewPayload,
): boolean {
  return preview.path === 'thumbnails/preview.webp'
    && preview.mime === 'image/webp'
    && preview.size > 0
    && preview.bytes.byteLength === preview.size
    && isValidPackageImagePayload(preview.bytes, preview.mime);
}

export function createPetSuitePackageBundle(
  manifest: PetSuitePackageManifest,
  assets: PetSuitePackageAssetPayloads,
  preview?: PetSuitePackagePreviewPayload,
): PetSuitePackageBundle | null {
  const clips = manifest.suite.clips;
  if (manifest.version === 4) {
    if (!clips || !Object.keys(clips).length) return null;
    try {
      measureClips(manifest, clips, new Set(listPackagePortraitRefs(manifest)), null);
    } catch {
      return null;
    }
  } else if (clips) return null;
  const referencedAssetIds = listPackageAssetRefs(manifest);
  const manifestAssetIds = Object.keys(manifest.assets);
  const payloadAssetIds = Object.keys(assets);
  const totalAssetBytes = Object.values(assets).reduce((total, asset) => total + asset.bytes.byteLength, 0);

  if (
    referencedAssetIds.length !== payloadAssetIds.length
    || referencedAssetIds.length !== manifestAssetIds.length
    || new Set(Object.values(manifest.assets).map(asset => asset.path)).size !== manifestAssetIds.length
    || manifestAssetIds.length > ZPET_PACKAGE_LIMITS.assetMaxCount
    || totalAssetBytes > ZPET_PACKAGE_LIMITS.totalAssetMaxBytes
  ) {
    return null;
  }

  for (const assetId of referencedAssetIds) {
    const manifestAsset = manifest.assets[assetId];
    const payload = assets[assetId];

    if (!manifestAsset || !payload || !validatePackageAssetPayload(manifestAsset, payload)) {
      return null;
    }
  }

  for (const assetId of payloadAssetIds) {
    if (!referencedAssetIds.includes(assetId)) {
      return null;
    }
  }

  for (const assetId of manifestAssetIds) {
    if (!referencedAssetIds.includes(assetId)) {
      return null;
    }
  }

  for (const clip of Object.values(clips ?? {})) {
    for (const id of clip.pages) {
      if (!isStaticAlphaWebp(assets[id].bytes, clip.width * clip.columns, clip.height * clip.rows)) return null;
    }
  }
  if (preview && !validatePackagePreviewPayload(preview)) {
    return null;
  }

  return {
    manifest,
    assets,
    ...(preview ? { preview } : {}),
  };
}

function isValidPackageImagePayload(bytes: Uint8Array, mime: PetSuitePackageAssetMime): boolean {
  const dimensions = mime === 'image/png'
    ? readPngDimensions(bytes)
    : readWebpDimensions(bytes);

  return dimensions !== null
    && dimensions.width > 0
    && dimensions.height > 0
    && dimensions.width <= ZPET_PACKAGE_LIMITS.imageMaxDimension
    && dimensions.height <= ZPET_PACKAGE_LIMITS.imageMaxDimension;
}

function readPngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (
    bytes.byteLength < 24
    || bytes[0] !== 0x89
    || bytes[1] !== 0x50
    || bytes[2] !== 0x4e
    || bytes[3] !== 0x47
    || bytes[4] !== 0x0d
    || bytes[5] !== 0x0a
    || bytes[6] !== 0x1a
    || bytes[7] !== 0x0a
    || readUint32BE(bytes, 8) !== 13
    || bytes[12] !== 0x49
    || bytes[13] !== 0x48
    || bytes[14] !== 0x44
    || bytes[15] !== 0x52
  ) {
    return null;
  }

  return {
    width: readUint32BE(bytes, 16),
    height: readUint32BE(bytes, 20),
  };
}

function readWebpDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (
    bytes.byteLength < 16
    || bytes[0] !== 0x52
    || bytes[1] !== 0x49
    || bytes[2] !== 0x46
    || bytes[3] !== 0x46
    || bytes[8] !== 0x57
    || bytes[9] !== 0x45
    || bytes[10] !== 0x42
    || bytes[11] !== 0x50
  ) {
    return null;
  }

  const chunkType = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
  if (chunkType === 'VP8X') {
    if (bytes.byteLength < 30) {
      return null;
    }

    return {
      width: readUint24LE(bytes, 24) + 1,
      height: readUint24LE(bytes, 27) + 1,
    };
  }

  if (
    chunkType === 'VP8 '
    && bytes.byteLength >= 30
    && bytes[23] === 0x9d
    && bytes[24] === 0x01
    && bytes[25] === 0x2a
  ) {
    return {
      width: readUint16LE(bytes, 26) & 0x3fff,
      height: readUint16LE(bytes, 28) & 0x3fff,
    };
  }

  if (chunkType === 'VP8L' && bytes.byteLength >= 25 && bytes[20] === 0x2f) {
    return {
      width: (((bytes[22] & 0x3f) << 8) | bytes[21]) + 1,
      height: (((bytes[24] & 0x0f) << 10) | (bytes[23] << 2) | ((bytes[22] & 0xc0) >> 6)) + 1,
    };
  }

  return null;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    bytes[offset] * 0x1000000
    + ((bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3])
  ) >>> 0;
}

function readUint24LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}
