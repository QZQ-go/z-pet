import { type AppDataAssetStoreDriver, installImportedAppDataAsset } from './pet-app-data-asset-store';
import { importPetSuitePackage, type PetPreferences } from './pet-preferences';
import { parsePetSuitePackageArchive } from './pet-suite-package-archive';
import type { PetSuitePackageAssetRef } from './pet-suite-package-manifest';

export interface ImportPetSuitePackageArchiveOptions {
  packageId: string;
}

export async function importPetSuitePackageArchive(
  preferences: PetPreferences,
  archiveBytes: Uint8Array,
  driver: AppDataAssetStoreDriver,
  options: ImportPetSuitePackageArchiveOptions,
): Promise<PetPreferences | null> {
  const bundle = await parsePetSuitePackageArchive(archiveBytes);
  if (!bundle || !isSafePackageId(options.packageId)) {
    return null;
  }

  const installedAssetIds: Record<string, string> = {};

  for (const [packageAssetId, payload] of Object.entries(bundle.assets)) {
    const installedAsset = await tryInstallImportedAsset(driver, {
      packageId: options.packageId,
      packageAssetId,
      bytes: payload.bytes,
      mime: payload.mime,
      sha256: payload.sha256,
    });

    if (!installedAsset) {
      return null;
    }

    installedAssetIds[packageAssetId] = installedAsset.assetId;
  }

  return importPetSuitePackage(preferences, {
    format: bundle.manifest.format,
    version: bundle.manifest.version,
    suite: {
      ...bundle.manifest.suite,
      appearanceSources: {},
      appearanceRefs: Object.fromEntries(
        Object.entries(bundle.manifest.suite.appearanceRefs).flatMap(([slot, ref]) => {
          const rewrittenRef = rewritePackageAssetRef(ref, installedAssetIds);
          return rewrittenRef ? [[slot, rewrittenRef]] : [];
        }),
      ),
    },
  });
}

async function tryInstallImportedAsset(
  driver: AppDataAssetStoreDriver,
  request: Parameters<typeof installImportedAppDataAsset>[1],
) {
  try {
    return await installImportedAppDataAsset(driver, request);
  } catch {
    return null;
  }
}

function rewritePackageAssetRef(
  ref: PetSuitePackageAssetRef | undefined,
  installedAssetIds: Record<string, string>,
) {
  if (!ref) {
    return undefined;
  }

  if (ref.type === 'package') {
    const assetId = installedAssetIds[ref.assetId];
    return assetId ? { type: 'user' as const, assetId } : undefined;
  }

  return ref.type === 'system' ? ref : undefined;
}

function isSafePackageId(packageId: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._~-]*$/.test(packageId);
}
