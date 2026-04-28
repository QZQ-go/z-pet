import { type AppDataAssetStoreDriver, installImportedAppDataAsset } from './pet-app-data-asset-store';
import type { InstalledAssetRegistry } from './pet-asset-registry';
import { importPetSuitePackage, type PetGalleryItem, type PetPreferences } from './pet-preferences';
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

  const installedAssets: Record<string, { assetId: string; src: string }> = {};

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

    installedAssets[packageAssetId] = {
      assetId: installedAsset.assetId,
      src: installedAsset.src,
    };
  }

  const importedPreferences = importPetSuitePackage(preferences, {
    format: bundle.manifest.format,
    version: bundle.manifest.version,
    suite: {
      ...bundle.manifest.suite,
      appearanceSources: {},
      appearanceRefs: Object.fromEntries(
        Object.entries(bundle.manifest.suite.appearanceRefs).flatMap(([slot, ref]) => {
          const rewrittenRef = rewritePackageAssetRef(ref, Object.fromEntries(
            Object.entries(installedAssets).map(([assetId, installedAsset]) => [assetId, installedAsset.assetId]),
          ));
          return rewrittenRef ? [[slot, rewrittenRef]] : [];
        }),
      ),
    },
  }, {
    installedAssetRegistry: createImportedInstalledAssetRegistry(installedAssets),
  });

  if (!importedPreferences) {
    return null;
  }

  const importedSuite = importedPreferences.suiteLibrary.suites[importedPreferences.suiteLibrary.suites.length - 1];
  const importedGalleryItems = createImportedSuiteGalleryItems({
    installedAssets,
    packageAssets: bundle.manifest.assets,
    suiteId: importedSuite.id,
  });

  return {
    ...importedPreferences,
    galleryItems: [...importedPreferences.galleryItems, ...importedGalleryItems],
    localAppState: {
      ...importedPreferences.localAppState,
      galleryItems: [...importedPreferences.localAppState.galleryItems, ...importedGalleryItems],
    },
  };
}

function createImportedInstalledAssetRegistry(
  installedAssets: Record<string, { assetId: string; src: string }>,
): InstalledAssetRegistry {
  return Object.values(installedAssets).reduce<InstalledAssetRegistry>((registry, asset) => {
    registry[asset.assetId] = {
      type: 'user',
      assetId: asset.assetId,
      src: asset.src,
      hitTestSrc: asset.src,
    };

    return registry;
  }, {});
}

function createImportedSuiteGalleryItems({
  installedAssets,
  packageAssets,
  suiteId,
}: {
  installedAssets: Record<string, { assetId: string; src: string }>;
  packageAssets: Record<string, { path: string }>;
  suiteId: string;
}): PetGalleryItem[] {
  return Object.entries(installedAssets).map(([packageAssetId, installedAsset]) => {
    const originalImageName = packageAssets[packageAssetId]?.path.split('/').pop() ?? `${packageAssetId}.webp`;

    return {
      id: `${suiteId}-gallery-${packageAssetId}`,
      name: packageAssetId,
      originalImageName,
      userImageName: '',
      src: installedAsset.src,
      suiteId,
    };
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
