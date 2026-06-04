import type { Zippable } from 'fflate';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import {
  createPetSuitePackageBundle,
  type PetSuitePackageAssetPayloads,
  type PetSuitePackageBundle,
  type PetSuitePackagePreviewPayload,
} from './pet-suite-package-bundle';
import {
  parsePetSuitePackageManifestJson,
  serializePetSuitePackageManifest,
} from './pet-suite-package-manifest';

const MANIFEST_ARCHIVE_PATH = 'manifest.json';
const ASSET_ARCHIVE_PATH_PREFIX = 'assets/';
const PREVIEW_ARCHIVE_PATH = 'thumbnails/preview.webp';
const FIXED_ARCHIVE_MTIME = new Date('1980-01-01T00:00:00Z');

export async function serializePetSuitePackageArchive(bundle: PetSuitePackageBundle): Promise<Uint8Array> {
  const entries: Zippable = {
    [MANIFEST_ARCHIVE_PATH]: [
      strToU8(serializePetSuitePackageManifest(bundle.manifest)),
      { level: 6, mtime: FIXED_ARCHIVE_MTIME },
    ],
  };

  for (const asset of Object.values(bundle.assets)) {
    if (!isSafeArchiveAssetPath(asset.path)) {
      return new Uint8Array();
    }

    entries[asset.path] = [
      asset.bytes,
      { level: 0, mtime: FIXED_ARCHIVE_MTIME },
    ];
  }

  if (bundle.preview) {
    entries[bundle.preview.path] = [
      bundle.preview.bytes,
      { level: 0, mtime: FIXED_ARCHIVE_MTIME },
    ];
  }

  return zipSync(entries, { level: 6, mtime: FIXED_ARCHIVE_MTIME });
}

export async function parsePetSuitePackageArchive(archiveBytes: Uint8Array): Promise<PetSuitePackageBundle | null> {
  let files: Record<string, Uint8Array>;

  try {
    files = unzipSync(archiveBytes, {
      filter(file) {
        return file.name === MANIFEST_ARCHIVE_PATH
          || file.name.startsWith(ASSET_ARCHIVE_PATH_PREFIX)
          || file.name === PREVIEW_ARCHIVE_PATH;
      },
    });
  } catch {
    return null;
  }

  const manifestBytes = files[MANIFEST_ARCHIVE_PATH];
  if (!manifestBytes) {
    return null;
  }

  const manifest = parsePetSuitePackageManifestJson(strFromU8(manifestBytes));
  if (!manifest) {
    return null;
  }

  const archiveAssetPaths = Object.keys(files).filter((path) => path.startsWith(ASSET_ARCHIVE_PATH_PREFIX));
  const manifestAssetPaths = Object.values(manifest.assets).map((asset) => asset.path);
  if (
    archiveAssetPaths.length !== manifestAssetPaths.length ||
    archiveAssetPaths.some((path) => !manifestAssetPaths.includes(path))
  ) {
    return null;
  }

  const assets = Object.entries(manifest.assets).reduce<PetSuitePackageAssetPayloads | null>((payloads, [assetId, asset]) => {
    if (payloads === null || !isSafeArchiveAssetPath(asset.path)) {
      return null;
    }

    const bytes = files[asset.path];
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

  const preview = createPreviewPayload(files[PREVIEW_ARCHIVE_PATH]);

  return createPetSuitePackageBundle(manifest, assets, preview);
}

function isSafeArchiveAssetPath(path: string): boolean {
  return path.startsWith(ASSET_ARCHIVE_PATH_PREFIX)
    && !path.startsWith('/')
    && !path.includes('://')
    && !path.includes('..')
    && !path.includes('\\')
    && !path.includes('\0');
}

function createPreviewPayload(bytes: Uint8Array | undefined): PetSuitePackagePreviewPayload | undefined {
  if (!bytes) {
    return undefined;
  }

  return {
    path: PREVIEW_ARCHIVE_PATH,
    mime: 'image/webp',
    size: bytes.byteLength,
    bytes,
  };
}
