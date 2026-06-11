import type { Zippable } from 'fflate';
import { strToU8, unzipSync, zipSync } from 'fflate';
import {
  type PetSuitePackageBundle,
} from './pet-suite-package-bundle';
import { serializePetSuitePackageManifest } from './pet-suite-package-manifest';
import { ZPET_PACKAGE_LIMITS } from './pet-suite-package-format';
import {
  createPetSuitePackageBundleFromEntries,
  isSafePackageSourceAssetPath,
} from './pet-suite-package-source';

const MANIFEST_ARCHIVE_PATH = 'manifest.json';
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
  if (archiveBytes.byteLength === 0 || archiveBytes.byteLength > ZPET_PACKAGE_LIMITS.archiveMaxBytes) {
    return null;
  }

  let files: Record<string, Uint8Array>;

  try {
    files = unzipSync(archiveBytes);
  } catch {
    return null;
  }

  if (!areArchiveEntriesAllowed(files)) {
    return null;
  }

  return createPetSuitePackageBundleFromEntries(files);
}

function isSafeArchiveAssetPath(path: string): boolean {
  return isSafePackageSourceAssetPath(path);
}

function areArchiveEntriesAllowed(files: Record<string, Uint8Array>): boolean {
  const paths = Object.keys(files);
  const totalBytes = Object.values(files).reduce((total, bytes) => total + bytes.byteLength, 0);
  if (totalBytes > ZPET_PACKAGE_LIMITS.archiveMaxBytes) {
    return false;
  }

  return paths.every((path) =>
    path === MANIFEST_ARCHIVE_PATH
    || path === PREVIEW_ARCHIVE_PATH
    || isSafeArchiveAssetPath(path),
  );
}
