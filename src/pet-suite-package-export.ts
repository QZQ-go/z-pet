import { loadAppDataAssetStoreIndex } from './pet-app-data-asset-store';
import { DEFAULT_SYSTEM_ASSET_IDS } from './pet-asset-registry';
import { exportActivePetSuitePackage, type PetPreferences } from './pet-preferences';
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
} from './pet-suite-package-manifest';
import type { PetVisualSlot } from './pet-appearance';
import type { InstalledUserAssetEntry } from './pet-installed-asset-store';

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

  for (const [rawSlot, ref] of Object.entries(exportAppearanceRefs)) {
    const slot = rawSlot as PetVisualSlot;
    if (!ref) {
      continue;
    }

    if (ref.type === 'system') {
      appearanceRefs[slot] = { ...ref };
      continue;
    }

    const installedAsset = installedAssetsById.get(ref.assetId);
    if (!installedAsset) {
      return null;
    }

    const bytes = await driver.readAssetBytes(installedAsset);
    if (!bytes || bytes.byteLength === 0) {
      return null;
    }

    const packageAssetId = createPackageAssetId(slot);
    const path = `assets/${packageAssetId}.${extensionForMime(installedAsset.mime)}`;
    const sha256 = await sha256Hex(bytes);
    const manifestAsset = {
      path,
      mime: installedAsset.mime,
      sha256,
      size: bytes.byteLength,
    };

    appearanceRefs[slot] = { type: 'package', assetId: packageAssetId };
    manifestAssets[packageAssetId] = manifestAsset;
    payloads[packageAssetId] = {
      ...manifestAsset,
      bytes,
    };
  }

  const manifest = sanitizePetSuitePackageManifest({
    format: suitePackage.format,
    version: suitePackage.version,
    suite: {
      ...suitePackage.suite,
      appearanceSources: {},
      appearanceRefs,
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

function extensionForMime(mime: InstalledUserAssetEntry['mime']): 'png' | 'webp' {
  return mime === 'image/png' ? 'png' : 'webp';
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}
