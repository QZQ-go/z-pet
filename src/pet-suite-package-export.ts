import { loadAppDataAssetStoreIndex } from './pet-app-data-asset-store';
import type { PetVisualSlot } from './pet-appearance';
import { DEFAULT_SYSTEM_ASSET_IDS } from './pet-asset-registry';
import type { InstalledUserAssetEntry } from './pet-installed-asset-store';
import {
  exportActivePetSuitePackage,
  type PetGalleryItem,
  type PetPreferences,
  type SuiteAssetRef,
} from './pet-preferences';
import { serializePetSuitePackageArchive } from './pet-suite-package-archive';
import {
  createPetSuitePackageBundle,
  type PetSuitePackageAssetPayloads,
} from './pet-suite-package-bundle';
import {
  sanitizePetSuitePackageManifest,
  type PetSuitePackageAppearanceRefs,
  type PetSuitePackageManifest,
  type PetSuitePackageManifestAssets,
  type PetSuitePackageManifestGalleryItem,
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

  const exportAppearanceRefs = resolveExportAppearanceRefs(preferences, suitePackage.suite.appearanceRefs);
  const activeSuite = preferences.suiteLibrary.suites.find(
    (suite) => suite.id === preferences.suiteLibrary.activeSuiteId,
  );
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

  const manifest = sanitizePetSuitePackageManifest({
    format: suitePackage.format,
    version: suitePackage.version,
    suite: {
      ...suitePackage.suite,
      appearanceSources: {},
      appearanceRefs,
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

function resolveExportAppearanceRefs(
  preferences: PetPreferences,
  appearanceRefs: PetSuitePackageAppearanceRefs,
): PetSuitePackageAppearanceRefs {
  const activeSuiteId = preferences.suiteLibrary.activeSuiteId;
  const hasRefs = Object.keys(appearanceRefs).length > 0;

  if (activeSuiteId !== 'default-suite' || hasRefs) {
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

    if (item.assetId?.startsWith('user:') && !assetRef) {
      return null;
    }

    manifestGalleryItems.push({
      ...item,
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

  if (!item.assetId?.startsWith('user:')) {
    return undefined;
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
  const sha256 = await sha256Hex(bytes);
  const manifestAsset = {
    path,
    mime: installedAsset.mime,
    sha256,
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

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}
