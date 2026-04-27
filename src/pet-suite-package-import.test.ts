import { describe, expect, it } from 'vitest';
import type { AppDataAssetStoreDriver } from './pet-app-data-asset-store';
import { sanitizePetPreferences } from './pet-preferences';
import { DEFAULT_PET_REST_CONFIG } from './pet-runtime-contract';
import { serializePetSuitePackageArchive } from './pet-suite-package-archive';
import type { PetSuitePackageBundle } from './pet-suite-package-bundle';
import { importPetSuitePackageArchive } from './pet-suite-package-import';

const SHA256 = 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd';

function createDriver(): AppDataAssetStoreDriver & {
  assetWrites: { path: string; bytes: Uint8Array }[];
} {
  const assetWrites: { path: string; bytes: Uint8Array }[] = [];
  let indexJson: string | null = null;

  return {
    assetWrites,
    async readIndexJson() {
      return indexJson;
    },
    async writeIndexJson(json) {
      indexJson = json;
    },
    async writeAssetFile(path, bytes) {
      assetWrites.push({ path, bytes });
      return path;
    },
    assetPathToSrc(path) {
      return `asset://local/${path}`;
    },
  };
}

function createFailingWriteDriver(): AppDataAssetStoreDriver {
  return {
    async readIndexJson() {
      return null;
    },
    async writeIndexJson() {
      throw new Error('writeIndexJson should not be reached after asset write fails');
    },
    async writeAssetFile() {
      throw new Error('disk full');
    },
    assetPathToSrc(path) {
      return `asset://local/${path}`;
    },
  };
}

function createBundle(): PetSuitePackageBundle {
  return {
    manifest: {
      format: 'z-pet-suite',
      version: 1,
      suite: {
        name: 'Imported Archive Pet',
        restConfig: DEFAULT_PET_REST_CONFIG,
        appearanceSources: {},
        appearanceRefs: {
          idle: { type: 'package', assetId: 'idle' },
          working: { type: 'system', assetId: 'default-pet/working' },
        },
        terminalActionGroupSettings: {},
        createdActionGroups: [],
      },
      assets: {
        idle: {
          path: 'assets/idle.webp',
          mime: 'image/webp',
          sha256: SHA256,
          size: 4,
        },
      },
    },
    assets: {
      idle: {
        path: 'assets/idle.webp',
        mime: 'image/webp',
        sha256: SHA256,
        size: 4,
        bytes: new Uint8Array([1, 2, 3, 4]),
      },
    },
  };
}

describe('pet-suite-package-import', () => {
  it('installs package assets and imports the suite without changing the active suite', async () => {
    const preferences = sanitizePetPreferences({});
    const driver = createDriver();
    const archiveBytes = await serializePetSuitePackageArchive(createBundle());

    const importedPreferences = await importPetSuitePackageArchive(preferences, archiveBytes, driver, {
      packageId: 'pkg-1',
    });

    expect(importedPreferences).not.toBeNull();
    expect(importedPreferences?.suiteLibrary.activeSuiteId).toBe(preferences.suiteLibrary.activeSuiteId);
    expect(importedPreferences?.suiteLibrary.suites).toHaveLength(2);
    expect(importedPreferences?.suiteLibrary.suites[1]).toMatchObject({
      id: 'suite-1',
      name: 'Imported Archive Pet',
      appearanceRefs: {
        idle: { type: 'user', assetId: 'user:imported/pkg-1/idle' },
        working: { type: 'system', assetId: 'default-pet/working' },
      },
    });
    expect(driver.assetWrites).toEqual([
      { path: 'imported/pkg-1/idle.webp', bytes: new Uint8Array([1, 2, 3, 4]) },
    ]);
  });

  it('adds imported package assets to the new suite-scoped gallery library', async () => {
    const preferences = sanitizePetPreferences({});
    const driver = createDriver();
    const archiveBytes = await serializePetSuitePackageArchive(createBundle());

    const importedPreferences = await importPetSuitePackageArchive(preferences, archiveBytes, driver, {
      packageId: 'pkg-1',
    });

    expect(importedPreferences?.galleryItems).toEqual([
      expect.objectContaining({
        id: 'suite-1-gallery-idle',
        name: 'idle',
        originalImageName: 'idle.webp',
        src: 'asset://local/imported/pkg-1/idle.webp',
        suiteId: 'suite-1',
      }),
    ]);
  });

  it('rejects invalid archives before installing assets or appending suites', async () => {
    const preferences = sanitizePetPreferences({});
    const driver = createDriver();

    await expect(importPetSuitePackageArchive(preferences, new Uint8Array([1, 2, 3]), driver, {
      packageId: 'pkg-1',
    })).resolves.toBeNull();

    expect(driver.assetWrites).toEqual([]);
  });

  it('rejects unsafe package ids before installing assets or appending suites', async () => {
    const preferences = sanitizePetPreferences({});
    const driver = createDriver();
    const archiveBytes = await serializePetSuitePackageArchive(createBundle());

    await expect(importPetSuitePackageArchive(preferences, archiveBytes, driver, {
      packageId: '../pkg-1',
    })).resolves.toBeNull();

    expect(driver.assetWrites).toEqual([]);
  });

  it('returns null when asset installation fails before appending suites', async () => {
    const preferences = sanitizePetPreferences({});
    const archiveBytes = await serializePetSuitePackageArchive(createBundle());

    await expect(importPetSuitePackageArchive(preferences, archiveBytes, createFailingWriteDriver(), {
      packageId: 'pkg-1',
    })).resolves.toBeNull();
  });
});
