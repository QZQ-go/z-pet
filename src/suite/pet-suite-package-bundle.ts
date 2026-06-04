import type {
  PetSuitePackageAssetMime,
  PetSuitePackageManifest,
  PetSuitePackageManifestAsset,
} from './pet-suite-package-manifest';

export interface PetSuitePackageAssetPayload {
  path: string;
  mime: PetSuitePackageAssetMime;
  sha256: string;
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

  return [
    ...(manifest.suite.actionGroups ?? []),
    ...manifest.suite.createdActionGroups,
  ].reduce<string[]>((assetIds, actionGroup) => {
    const ref = actionGroup.assetRef;
    if (ref?.type === 'package' && !assetIds.includes(ref.assetId)) {
      assetIds.push(ref.assetId);
    }

    return assetIds;
  }, galleryAssetIds);
}

export function validatePackageAssetPayload(
  asset: PetSuitePackageManifestAsset,
  payload: PetSuitePackageAssetPayload,
): boolean {
  return asset.path === payload.path
    && asset.mime === payload.mime
    && asset.sha256 === payload.sha256
    && asset.size === payload.size
    && payload.bytes.byteLength === asset.size;
}

export function validatePackagePreviewPayload(
  preview: PetSuitePackagePreviewPayload,
): boolean {
  return preview.path === 'thumbnails/preview.webp'
    && preview.mime === 'image/webp'
    && preview.size > 0
    && preview.bytes.byteLength === preview.size;
}

export function createPetSuitePackageBundle(
  manifest: PetSuitePackageManifest,
  assets: PetSuitePackageAssetPayloads,
  preview?: PetSuitePackagePreviewPayload,
): PetSuitePackageBundle | null {
  const referencedAssetIds = listPackageAssetRefs(manifest);
  const manifestAssetIds = Object.keys(manifest.assets);
  const payloadAssetIds = Object.keys(assets);

  if (
    referencedAssetIds.length !== payloadAssetIds.length
    || referencedAssetIds.length !== manifestAssetIds.length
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

  if (preview && !validatePackagePreviewPayload(preview)) {
    return null;
  }

  return {
    manifest,
    assets,
    ...(preview ? { preview } : {}),
  };
}
