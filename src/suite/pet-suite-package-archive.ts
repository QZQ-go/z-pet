import type { Zippable } from 'fflate';
import { strFromU8, strToU8, unzip, zipSync, type UnzipFileInfo } from 'fflate';
import {
  type PetSuitePackageBundle,
} from './pet-suite-package-bundle';
import { serializePetSuitePackageManifest } from './pet-suite-package-manifest';
import { ZPET_PACKAGE_LIMITS } from './pet-suite-package-format';
import {
  createPetSuitePackageBundleFromEntries,
  isSafePackageSourceAssetPath,
  isSafePackageSourceEntryPath,
} from './pet-suite-package-source';

const MANIFEST_ARCHIVE_PATH = 'manifest.json';
const FIXED_ARCHIVE_MTIME = new Date('1980-01-01T00:00:00Z');

/**
 * Read only manifest.json from an archive so the importer can explain why a
 * package was refused (legacy version, missing routes, dangling route
 * targets) without inflating the whole payload.
 */
export async function readPetSuitePackageArchiveManifestJson(
  archiveBytes: Uint8Array,
): Promise<string | null> {
  if (archiveBytes.byteLength === 0 || archiveBytes.byteLength > ZPET_PACKAGE_LIMITS.archiveMaxBytes) {
    return null;
  }

  const files = await new Promise<Record<string, Uint8Array> | null>((resolve) => {
    unzip(archiveBytes, { filter: (file) => file.name === MANIFEST_ARCHIVE_PATH }, (error, extracted) => {
      resolve(error || !extracted ? null : extracted);
    });
  });

  const manifestBytes = files?.[MANIFEST_ARCHIVE_PATH];
  if (!manifestBytes || manifestBytes.byteLength > ZPET_PACKAGE_LIMITS.manifestMaxBytes) {
    return null;
  }

  try {
    return strFromU8(manifestBytes);
  } catch {
    return null;
  }
}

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

  // Malformed ZIP metadata can throw before fflate invokes its callback.
  const files = await unzipPackageArchiveWithLimits(archiveBytes).catch(() => null);
  if (!files) {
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
    isSafePackageSourceEntryPath(path),
  );
}

function unzipPackageArchiveWithLimits(
  archiveBytes: Uint8Array,
): Promise<Record<string, Uint8Array> | null> {
  return new Promise((resolve) => {
    let totalOriginalBytes = 0;
    let shouldReject = false;
    const directoryPaths: string[] = [];
    const filePaths: string[] = [];

    const terminate = unzip(
      archiveBytes,
      {
        filter(file) {
          if (shouldReject) {
            return false;
          }

          if (isZipDirectoryEntry(file.name)) {
            directoryPaths.push(file.name);
            return false;
          }

          if (!isArchiveFileEntryAllowedBeforeInflate(file)) {
            shouldReject = true;
            return false;
          }

          totalOriginalBytes += file.originalSize;
          if (totalOriginalBytes > ZPET_PACKAGE_LIMITS.archiveMaxBytes) {
            shouldReject = true;
            return false;
          }

          filePaths.push(file.name);
          return true;
        },
      },
      (error, files) => {
        if (
          error
          || shouldReject
          || !files
          || !areArchiveDirectoryEntriesAllowed(directoryPaths, filePaths)
        ) {
          resolve(null);
          return;
        }

        resolve(files);
      },
    );

    if (shouldReject) {
      terminate();
    }
  });
}

function isArchiveFileEntryAllowedBeforeInflate(file: UnzipFileInfo): boolean {
  return isSafePackageSourceEntryPath(file.name)
    && Number.isSafeInteger(file.originalSize)
    && file.originalSize > 0
    && file.originalSize <= ZPET_PACKAGE_LIMITS.archiveMaxBytes
    && Number.isSafeInteger(file.size)
    && file.size > 0
    && file.size <= ZPET_PACKAGE_LIMITS.archiveMaxBytes
    && (file.compression !== 0 || file.size === file.originalSize)
    && (file.compression === 0 || file.compression === 8);
}

function isZipDirectoryEntry(path: string): boolean {
  return path.endsWith('/');
}

function areArchiveDirectoryEntriesAllowed(
  directoryPaths: readonly string[],
  filePaths: readonly string[],
): boolean {
  return directoryPaths.every((directoryPath) => {
    const normalizedDirectory = directoryPath.replace(/\/+$/u, '');
    if (!isSafePackageSourceEntryPath(normalizedDirectory)) {
      return false;
    }

    const directoryPrefix = `${normalizedDirectory}/`;
    return filePaths.some((filePath) => filePath.startsWith(directoryPrefix));
  });
}
