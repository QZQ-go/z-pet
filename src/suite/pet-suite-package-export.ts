import { loadAppDataAssetStoreIndex } from '../asset-store/pet-app-data-asset-store';
import type { PetVisualSlot } from '../asset-store/pet-appearance';
import { BUILT_IN_ASSET_REGISTRY, DEFAULT_SYSTEM_ASSET_IDS } from '../asset-store/pet-asset-registry';
import type { InstalledUserAssetEntry } from '../asset-store/pet-installed-asset-store';
import { readPetImageDataUrl } from '../asset-store/pet-image-data-url';
import {
  exportActivePetSuitePackage,
  isTemplateSeededSuite,
  type PetGalleryItem,
  type PetPreferences,
  type PetPortableSuite,
  type SuiteAssetRef,
} from '../state/pet-preferences';
import { serializePetSuitePackageArchive } from './pet-suite-package-archive';
import {
  createPetSuitePackageBundle,
  type PetSuitePackageAssetPayloads,
} from './pet-suite-package-bundle';
import {
  sanitizePetSuitePackageManifest,
  type PetSuitePackageAppearanceRefs,
  type PetSuitePackageManifest,
  type PetSuitePackageManifestActionGroupMaterialPool,
  type PetSuitePackageManifestActionGroupMaterialRef,
  type PetSuitePackageManifestAssets,
  type PetSuitePackageManifestCreatedActionGroup,
  type PetSuitePackageManifestGalleryItem,
  type PetSuitePackageManifestSuiteActionGroup,
} from './pet-suite-package-manifest';

export interface PetSuitePackageExportDriver {
  readIndexJson(): Promise<string | null>;
  readAssetBytes(asset: InstalledUserAssetEntry): Promise<Uint8Array | null>;
}

export async function exportActivePetSuitePackageArchive(
  preferences: PetPreferences,
  driver: PetSuitePackageExportDriver,
): Promise<Uint8Array | null> {
  const suitePackage = exportActivePetSuitePackage(preferences);
  const installedIndex = await loadAppDataAssetStoreIndex(driver);
  const installedAssetsById = new Map(installedIndex.assets.map((asset) => [asset.assetId, asset]));
  const appearanceRefs: PetSuitePackageAppearanceRefs = {};
  const manifestAssets: PetSuitePackageManifestAssets = {};
  const payloads: PetSuitePackageAssetPayloads = {};

  const activeSuite = preferences.suiteLibrary.suites.find(
    (suite) => suite.id === preferences.suiteLibrary.activeSuiteId,
  );
  const exportAppearanceRefs = resolveExportAppearanceRefs(activeSuite, suitePackage.suite.appearanceRefs);
  const packagedAssetsByUserAssetId = new Map<string, string>();

  for (const [rawSlot, ref] of Object.entries(exportAppearanceRefs)) {
    const slot = rawSlot as PetVisualSlot;
    if (!ref) {
      continue;
    }

    if (ref.type === 'system') {
      appearanceRefs[slot] = { ...ref };
      continue;
    }

    const packageAssetId = await packageUserAsset({
      userAssetId: ref.assetId,
      packageAssetId: createPackageAssetId(slot),
      installedAssetsById,
      manifestAssets,
      payloads,
      packagedAssetsByUserAssetId,
      driver,
    });

    if (!packageAssetId) {
      return null;
    }

    appearanceRefs[slot] = { type: 'package', assetId: packageAssetId };
  }

  const galleryItems = await packageGalleryItems({
    galleryItems: activeSuite?.galleryItems ?? [],
    installedAssetsById,
    manifestAssets,
    payloads,
    packagedAssetsByUserAssetId,
    driver,
  });

  if (!galleryItems) {
    return null;
  }

  const actionGroups = await packageActionGroups({
    actionGroups: suitePackage.suite.actionGroups,
    installedAssetsById,
    manifestAssets,
    payloads,
    packagedAssetsByUserAssetId,
    driver,
  });
  const createdActionGroups = await packageActionGroups({
    actionGroups: suitePackage.suite.createdActionGroups,
    installedAssetsById,
    manifestAssets,
    payloads,
    packagedAssetsByUserAssetId,
    driver,
  });

  if (!actionGroups || !createdActionGroups) {
    return null;
  }
  const actionGroupMaterialPools = await packageActionGroupMaterialPools({
    actionGroupMaterialPools: suitePackage.suite.actionGroupMaterialPools,
    installedAssetsById,
    manifestAssets,
    payloads,
    packagedAssetsByUserAssetId,
    driver,
  });

  if (!actionGroupMaterialPools) {
    return null;
  }

  const manifest = sanitizePetSuitePackageManifest({
    format: suitePackage.format,
    version: suitePackage.version,
    metadata: suitePackage.metadata,
    suite: {
      ...suitePackage.suite,
      appearanceSources: {},
      appearanceRefs,
      actionGroups,
      createdActionGroups,
      actionGroupMaterialPools,
      galleryItems,
    },
    assets: manifestAssets,
  } satisfies PetSuitePackageManifest);

  if (!manifest) {
    return null;
  }

  const bundle = createPetSuitePackageBundle(manifest, payloads);
  if (!bundle) {
    return null;
  }

  const archiveBytes = await serializePetSuitePackageArchive(bundle);
  return archiveBytes.byteLength > 0 ? archiveBytes : null;
}

async function packageActionGroupMaterialPools({
  actionGroupMaterialPools,
  installedAssetsById,
  manifestAssets,
  payloads,
  packagedAssetsByUserAssetId,
  driver,
}: {
  actionGroupMaterialPools: PetPortableSuite['actionGroupMaterialPools'];
  installedAssetsById: Map<string, InstalledUserAssetEntry>;
  manifestAssets: PetSuitePackageManifestAssets;
  payloads: PetSuitePackageAssetPayloads;
  packagedAssetsByUserAssetId: Map<string, string>;
  driver: PetSuitePackageExportDriver;
}): Promise<PetSuitePackageManifestActionGroupMaterialPool[] | null> {
  const pools: PetSuitePackageManifestActionGroupMaterialPool[] = [];

  for (const pool of actionGroupMaterialPools ?? []) {
    const coverAssetRef = await packageMaterialPoolAssetRef({
      ref: pool.coverAssetRef,
      installedAssetsById,
      manifestAssets,
      payloads,
      packagedAssetsByUserAssetId,
      driver,
    });
    if (pool.coverAssetRef?.type === 'user' && !coverAssetRef) {
      return null;
    }

    const materialRefs: PetSuitePackageManifestActionGroupMaterialRef[] = [];
    for (const materialRef of pool.materialRefs) {
      const assetRef = await packageMaterialPoolAssetRef({
        ref: materialRef.assetRef,
        installedAssetsById,
        manifestAssets,
        payloads,
        packagedAssetsByUserAssetId,
        driver,
      });
      if (materialRef.assetRef.type === 'user' && !assetRef) {
        return null;
      }
      if (assetRef) {
        materialRefs.push({
          assetRef,
          enabled: materialRef.enabled,
          ...(materialRef.label ? { label: materialRef.label } : {}),
        });
      }
    }

    pools.push({
      actionGroupId: pool.actionGroupId,
      coverAssetRef: coverAssetRef ?? null,
      materialRefs,
    });
  }

  return pools;
}

async function packageMaterialPoolAssetRef({
  ref,
  installedAssetsById,
  manifestAssets,
  payloads,
  packagedAssetsByUserAssetId,
  driver,
}: {
  ref: SuiteAssetRef | null;
  installedAssetsById: Map<string, InstalledUserAssetEntry>;
  manifestAssets: PetSuitePackageManifestAssets;
  payloads: PetSuitePackageAssetPayloads;
  packagedAssetsByUserAssetId: Map<string, string>;
  driver: PetSuitePackageExportDriver;
}): Promise<SuiteAssetRef | { type: 'package'; assetId: string } | null> {
  if (!ref) {
    return null;
  }

  if (ref.type === 'system') {
    return { ...ref };
  }

  const packageAssetId = await packageUserAsset({
    userAssetId: ref.assetId,
    packageAssetId: createPackageAssetIdFromUserAssetId(ref.assetId),
    installedAssetsById,
    manifestAssets,
    payloads,
    packagedAssetsByUserAssetId,
    driver,
  });

  return packageAssetId ? { type: 'package', assetId: packageAssetId } : null;
}

type PackagedActionGroup<T> = Omit<T, 'assetRef'> & {
  assetRef?: PetSuitePackageManifestCreatedActionGroup['assetRef'] | PetSuitePackageManifestSuiteActionGroup['assetRef'];
};

async function packageActionGroups<T extends NonNullable<PetPortableSuite['actionGroups']>[number] | PetPortableSuite['createdActionGroups'][number]>({
  actionGroups,
  installedAssetsById,
  manifestAssets,
  payloads,
  packagedAssetsByUserAssetId,
  driver,
}: {
  actionGroups: T[] | undefined;
  installedAssetsById: Map<string, InstalledUserAssetEntry>;
  manifestAssets: PetSuitePackageManifestAssets;
  payloads: PetSuitePackageAssetPayloads;
  packagedAssetsByUserAssetId: Map<string, string>;
  driver: PetSuitePackageExportDriver;
}): Promise<Array<PackagedActionGroup<T>> | null> {
  if (!actionGroups) {
    return [];
  }

  const packagedActionGroups: Array<PackagedActionGroup<T>> = [];

  for (const actionGroup of actionGroups) {
    const assetRef = await packageActionGroupAssetRef({
      actionGroup,
      installedAssetsById,
      manifestAssets,
      payloads,
      packagedAssetsByUserAssetId,
      driver,
    });

    if (actionGroup.assetRef?.type === 'user' && !assetRef) {
      return null;
    }

    const { assetRef: _assetRef, imageSrc: _imageSrc, ...portableActionGroup } = actionGroup;

    packagedActionGroups.push({
      ...portableActionGroup,
      ...(assetRef ? { assetRef } : {}),
    } as PackagedActionGroup<T>);
  }

  return packagedActionGroups;
}

async function packageActionGroupAssetRef({
  actionGroup,
  installedAssetsById,
  manifestAssets,
  payloads,
  packagedAssetsByUserAssetId,
  driver,
}: {
  actionGroup: NonNullable<PetPortableSuite['actionGroups']>[number] | PetPortableSuite['createdActionGroups'][number];
  installedAssetsById: Map<string, InstalledUserAssetEntry>;
  manifestAssets: PetSuitePackageManifestAssets;
  payloads: PetSuitePackageAssetPayloads;
  packagedAssetsByUserAssetId: Map<string, string>;
  driver: PetSuitePackageExportDriver;
}): Promise<SuiteAssetRef | { type: 'package'; assetId: string } | undefined> {
  const ref = actionGroup.assetRef;
  if (!ref) {
    return undefined;
  }

  if (ref.type === 'system') {
    return { ...ref };
  }

  const packageAssetId = await packageUserAsset({
    userAssetId: ref.assetId,
    packageAssetId: createPackageAssetIdFromUserAssetId(ref.assetId),
    installedAssetsById,
    manifestAssets,
    payloads,
    packagedAssetsByUserAssetId,
    driver,
  });

  return packageAssetId ? { type: 'package', assetId: packageAssetId } : undefined;
}

function resolveExportAppearanceRefs(
  activeSuite: PetPreferences['suiteLibrary']['suites'][number] | undefined,
  appearanceRefs: PetSuitePackageAppearanceRefs,
): PetSuitePackageAppearanceRefs {
  const hasRefs = Object.keys(appearanceRefs).length > 0;

  if (!isTemplateSeededSuite(activeSuite) || hasRefs) {
    return appearanceRefs;
  }

  return Object.fromEntries(
    Object.entries(DEFAULT_SYSTEM_ASSET_IDS).map(([slot, assetId]) => [
      slot,
      { type: 'system', assetId },
    ]),
  ) as PetSuitePackageAppearanceRefs;
}

function createPackageAssetId(slot: PetVisualSlot): string {
  return slot;
}

async function packageGalleryItems({
  galleryItems,
  installedAssetsById,
  manifestAssets,
  payloads,
  packagedAssetsByUserAssetId,
  driver,
}: {
  galleryItems: PetGalleryItem[];
  installedAssetsById: Map<string, InstalledUserAssetEntry>;
  manifestAssets: PetSuitePackageManifestAssets;
  payloads: PetSuitePackageAssetPayloads;
  packagedAssetsByUserAssetId: Map<string, string>;
  driver: PetSuitePackageExportDriver;
}): Promise<PetSuitePackageManifestGalleryItem[] | null> {
  const manifestGalleryItems: PetSuitePackageManifestGalleryItem[] = [];

  for (const item of galleryItems) {
    const assetRef = await packageGalleryItemAssetRef({
      item,
      installedAssetsById,
      manifestAssets,
      payloads,
      packagedAssetsByUserAssetId,
      driver,
    });

    if (!assetRef) {
      return null;
    }

    manifestGalleryItems.push({
      id: item.id,
      name: item.name,
      originalImageName: item.originalImageName,
      userImageName: item.userImageName,
      ...(assetRef ? { assetRef } : {}),
    });
  }

  return manifestGalleryItems;
}

async function packageGalleryItemAssetRef({
  item,
  installedAssetsById,
  manifestAssets,
  payloads,
  packagedAssetsByUserAssetId,
  driver,
}: {
  item: PetGalleryItem;
  installedAssetsById: Map<string, InstalledUserAssetEntry>;
  manifestAssets: PetSuitePackageManifestAssets;
  payloads: PetSuitePackageAssetPayloads;
  packagedAssetsByUserAssetId: Map<string, string>;
  driver: PetSuitePackageExportDriver;
}): Promise<SuiteAssetRef | { type: 'package'; assetId: string } | undefined> {
  if (item.assetId?.startsWith('system:')) {
    return { type: 'system', assetId: item.assetId.slice('system:'.length) };
  }
  if (item.assetId && BUILT_IN_ASSET_REGISTRY[item.assetId]?.type === 'system') {
    return { type: 'system', assetId: item.assetId };
  }

  if (!item.assetId?.startsWith('user:')) {
    const payload = await readPetImageDataUrl(item.src);
    if (!payload) {
      return undefined;
    }

    const packageAssetId = createUniquePackageAssetId(
      createPackageAssetIdFromUserAssetId(item.id),
      manifestAssets,
    );
    const manifestAsset = {
      path: `assets/${packageAssetId}.${extensionForMime(payload.mime)}`,
      mime: payload.mime,
      size: payload.bytes.byteLength,
    };
    manifestAssets[packageAssetId] = manifestAsset;
    payloads[packageAssetId] = { ...manifestAsset, bytes: payload.bytes };
    return { type: 'package', assetId: packageAssetId };
  }

  const packageAssetId = await packageUserAsset({
    userAssetId: item.assetId,
    packageAssetId: createPackageAssetIdFromUserAssetId(item.assetId),
    installedAssetsById,
    manifestAssets,
    payloads,
    packagedAssetsByUserAssetId,
    driver,
  });

  return packageAssetId ? { type: 'package', assetId: packageAssetId } : undefined;
}

async function packageUserAsset({
  userAssetId,
  packageAssetId,
  installedAssetsById,
  manifestAssets,
  payloads,
  packagedAssetsByUserAssetId,
  driver,
}: {
  userAssetId: string;
  packageAssetId: string;
  installedAssetsById: Map<string, InstalledUserAssetEntry>;
  manifestAssets: PetSuitePackageManifestAssets;
  payloads: PetSuitePackageAssetPayloads;
  packagedAssetsByUserAssetId: Map<string, string>;
  driver: PetSuitePackageExportDriver;
}): Promise<string | null> {
  const existingPackageAssetId = packagedAssetsByUserAssetId.get(userAssetId);
  if (existingPackageAssetId) {
    return existingPackageAssetId;
  }

  const installedAsset = installedAssetsById.get(userAssetId);
  if (!installedAsset) {
    return null;
  }

  const bytes = await driver.readAssetBytes(installedAsset);
  if (!bytes || bytes.byteLength === 0) {
    return null;
  }

  const uniquePackageAssetId = createUniquePackageAssetId(packageAssetId, manifestAssets);
  const path = `assets/${uniquePackageAssetId}.${extensionForMime(installedAsset.mime)}`;
  const manifestAsset = {
    path,
    mime: installedAsset.mime,
    size: bytes.byteLength,
  };

  manifestAssets[uniquePackageAssetId] = manifestAsset;
  payloads[uniquePackageAssetId] = {
    ...manifestAsset,
    bytes,
  };
  packagedAssetsByUserAssetId.set(userAssetId, uniquePackageAssetId);

  return uniquePackageAssetId;
}

function createPackageAssetIdFromUserAssetId(assetId: string): string {
  const assetIdParts = assetId.split('/');
  const rawAssetId = assetIdParts[assetIdParts.length - 1] ?? 'asset';
  return rawAssetId.replace(/[^A-Za-z0-9._~-]/g, '-').replace(/^-+/, '') || 'asset';
}

function createUniquePackageAssetId(
  preferredAssetId: string,
  manifestAssets: PetSuitePackageManifestAssets,
): string {
  if (!manifestAssets[preferredAssetId]) {
    return preferredAssetId;
  }

  for (let index = 2; ; index += 1) {
    const candidate = `${preferredAssetId}-${index}`;
    if (!manifestAssets[candidate]) {
      return candidate;
    }
  }
}

function extensionForMime(mime: InstalledUserAssetEntry['mime']): 'png' | 'webp' {
  return mime === 'image/png' ? 'png' : 'webp';
}
