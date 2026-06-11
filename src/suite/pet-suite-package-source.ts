import { strFromU8 } from 'fflate';
import {
  createPetSuitePackageBundle,
  type PetSuitePackageAssetPayloads,
  type PetSuitePackageBundle,
  type PetSuitePackagePreviewPayload,
} from './pet-suite-package-bundle';
import { ZPET_PACKAGE_LIMITS } from './pet-suite-package-format';
import { parsePetSuitePackageManifestJson } from './pet-suite-package-manifest';

export type PetSuitePackageSourceKind = 'zpet' | 'zip' | 'directory';

export type PetSuitePackageSourceEntries = Record<string, Uint8Array>;

export interface PetSuitePackageSource {
  kind: PetSuitePackageSourceKind;
  entries: PetSuitePackageSourceEntries;
}

const MANIFEST_SOURCE_PATH = 'manifest.json';
const ASSET_SOURCE_PATH_PREFIX = 'assets/';
const PREVIEW_SOURCE_PATH = 'thumbnails/preview.webp';

export function createPetSuitePackageBundleFromEntries(
  entries: PetSuitePackageSourceEntries,
): PetSuitePackageBundle | null {
  if (!areSourceEntriesAllowed(entries)) {
    return null;
  }

  const manifestBytes = entries[MANIFEST_SOURCE_PATH];
  if (!manifestBytes || manifestBytes.byteLength > ZPET_PACKAGE_LIMITS.manifestMaxBytes) {
    return null;
  }

  const manifest = parsePetSuitePackageManifestJson(strFromU8(manifestBytes));
  if (!manifest) {
    return null;
  }

  const sourceAssetPaths = Object.keys(entries).filter((path) => path.startsWith(ASSET_SOURCE_PATH_PREFIX));
  const manifestAssetPaths = Object.values(manifest.assets).map((asset) => asset.path);
  if (
    sourceAssetPaths.length !== manifestAssetPaths.length
    || sourceAssetPaths.some((path) => !manifestAssetPaths.includes(path))
  ) {
    return null;
  }

  const assets = Object.entries(manifest.assets).reduce<PetSuitePackageAssetPayloads | null>((payloads, [assetId, asset]) => {
    if (payloads === null || !isSafePackageSourceAssetPath(asset.path)) {
      return null;
    }

    const bytes = entries[asset.path];
    if (!bytes) {
      return null;
    }

    payloads[assetId] = {
      ...asset,
      bytes,
    };
    return payloads;
  }, {});

  if (assets === null) {
    return null;
  }

  return createPetSuitePackageBundle(
    manifest,
    assets,
    createPreviewPayload(entries[PREVIEW_SOURCE_PATH]),
  );
}

export function isSafePackageSourceEntryPath(path: string): boolean {
  return path.length > 0
    && path.length <= ZPET_PACKAGE_LIMITS.pathMaxLength
    && !path.startsWith('/')
    && !path.includes('\\')
    && !path.includes('\0')
    && !/^[A-Za-z][A-Za-z0-9+.-]*:/u.test(path)
    && path.split('/').every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

export function isSafePackageSourceAssetPath(path: string): boolean {
  return path.startsWith(ASSET_SOURCE_PATH_PREFIX)
    && isSafePackageSourceEntryPath(path);
}

function createPreviewPayload(bytes: Uint8Array | undefined): PetSuitePackagePreviewPayload | undefined {
  if (!bytes) {
    return undefined;
  }

  return {
    path: PREVIEW_SOURCE_PATH,
    mime: 'image/webp',
    size: bytes.byteLength,
    bytes,
  };
}

function areSourceEntriesAllowed(entries: PetSuitePackageSourceEntries): boolean {
  const paths = Object.keys(entries);
  const totalBytes = Object.values(entries).reduce((total, bytes) => total + bytes.byteLength, 0);
  if (totalBytes > ZPET_PACKAGE_LIMITS.archiveMaxBytes) {
    return false;
  }

  return paths.every((path) =>
    path === MANIFEST_SOURCE_PATH
    || path === PREVIEW_SOURCE_PATH
    || isSafePackageSourceAssetPath(path),
  );
}
