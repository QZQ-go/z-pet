import { describe, expect, it } from 'vitest';
import { loadAppDataAssetStoreIndex, type AppDataAssetStoreDriver } from '../asset-store/pet-app-data-asset-store';
import { resolveInstalledUserAssetPath, type InstalledUserAssetEntry } from '../asset-store/pet-installed-asset-store';
import { sanitizePetPreferences, type PetGalleryItem } from '../state/pet-preferences';
import { createBlankSuite } from '../state/pet-preferences-service-state';
import { exportActivePetSuitePackageArchive, importPetSuitePackageArchive } from '../state/pet-preferences-package-io';
import { installPetGalleryUploads } from './pet-gallery-upload';

const PNG_BYTES = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP94AAAAASUVORK5CYII='), (character) => character.charCodeAt(0));
const PNG_SRC = `data:image/png;base64,${btoa(String.fromCharCode(...PNG_BYTES))}`;

function createItem(id: string): PetGalleryItem {
  return { id, suiteId: 'user-suite', name: id, originalImageName: `${id}.png`, userImageName: '', src: PNG_SRC };
}

function createDriver(): AppDataAssetStoreDriver & {
  files: Map<string, Uint8Array>;
  readAssetBytes(asset: InstalledUserAssetEntry): Promise<Uint8Array | null>;
} {
  let indexJson: string | null = null;
  const files = new Map<string, Uint8Array>();
  return {
    files,
    async readIndexJson() { return indexJson; },
    async writeIndexJson(json) { indexJson = json; },
    async writeAssetFile(path, bytes) { files.set(path, bytes); return path; },
    async deleteAssetFile(path) { files.delete(path); },
    assetPathToSrc(path) { return `asset://local/${path}`; },
    async readAssetBytes(asset) { return files.get(resolveInstalledUserAssetPath(asset)!) ?? null; },
  };
}

describe('pet-gallery-upload', () => {
  it('rejects a batch targeting the built-in pet before the first asset or index write', async () => {
    const driver = createDriver();
    const items = [createItem('first'), { ...createItem('second'), suiteId: 'default-suite' }];
    await expect(installPetGalleryUploads(items, driver)).rejects.toThrow('suite-protected');
    await expect(installPetGalleryUploads(items, null)).rejects.toThrow('suite-protected');
    expect(driver.files.size).toBe(0);
    expect(await driver.readIndexJson()).toBeNull();
  });

  it('installs every file in a batch with persistent asset IDs and no inline payloads', async () => {
    const driver = createDriver();
    const items = await installPetGalleryUploads([createItem('first'), createItem('second')], driver);
    const index = await loadAppDataAssetStoreIndex(driver);

    expect(items.map((item) => item.assetId)).toEqual(['user:upload/first', 'user:upload/second']);
    expect(items.map((item) => item.assetRef)).toEqual([
      { type: 'user', assetId: 'user:upload/first' },
      { type: 'user', assetId: 'user:upload/second' },
    ]);
    expect(items.map((item) => item.src)).toEqual(index.assets.map((asset) => asset.src));
    expect(index.assets).toHaveLength(2);
    for (const asset of index.assets) {
      const name = asset.assetId.slice('user:upload/'.length);
      expect(asset.installedPath).toMatch(new RegExp(`^uploads/${name}\\.[a-f0-9]{32}\\.png$`));
      expect(asset.src).toBe(driver.assetPathToSrc(asset.installedPath!));
      expect(driver.files.get(asset.installedPath!)).toEqual(PNG_BYTES);
    }
    expect([...driver.files.values()]).toEqual([PNG_BYTES, PNG_BYTES]);
  });

  it('rolls back earlier files when a later image cannot be installed', async () => {
    const driver = createDriver();
    await expect(installPetGalleryUploads([
      createItem('first'),
      { ...createItem('broken'), src: 'data:image/png;base64,YnJva2Vu' },
    ], driver)).rejects.toThrow('could not be installed');

    expect(driver.files.size).toBe(0);
    expect(JSON.parse((await driver.readIndexJson())!).assets).toEqual([]);
  });

  it('preserves the asset index when uploads overlap', async () => {
    const driver = createDriver();
    await Promise.all([
      installPetGalleryUploads([createItem('first')], driver),
      installPetGalleryUploads([createItem('second')], driver),
    ]);
    expect(JSON.parse((await driver.readIndexJson())!).assets).toHaveLength(2);
  });

  it.each(['installed', 'browser fallback'] as const)('keeps uploaded image bytes after export and reimport with %s storage', async (mode) => {
    const uploadDriver = createDriver();
    const items = await installPetGalleryUploads([createItem('uploaded')], mode === 'installed' ? uploadDriver : null);
    const user = { ...createBlankSuite(sanitizePetPreferences({}), '上传测试'), id: 'user-suite', galleryItems: items };
    const preferences = sanitizePetPreferences({ suiteLibrary: { activeSuiteId: user.id, suites: [user] } });
    const archive = await exportActivePetSuitePackageArchive(preferences, uploadDriver);
    expect(archive).not.toBeNull();

    const importDriver = createDriver();
    const imported = await importPetSuitePackageArchive(sanitizePetPreferences({}), archive!, importDriver, {
      createPackageInstanceId: () => 'roundtrip',
      precomputeTransparentBounds: async () => true,
    });
    const importedSuite = imported?.suiteLibrary.suites[imported.suiteLibrary.suites.length - 1];
    const installed = (await loadAppDataAssetStoreIndex(importDriver)).assets.find(
      (asset) => asset.assetId === 'user:imported/roundtrip/uploaded',
    );
    expect(installed?.installedPath).toMatch(/^imported\/roundtrip\/uploaded\.[a-f0-9]{32}\.png$/);
    expect(installed?.src).toBe(importDriver.assetPathToSrc(installed!.installedPath!));
    expect(importedSuite?.galleryItems).toContainEqual(expect.objectContaining({
      name: 'uploaded',
      assetId: 'user:imported/roundtrip/uploaded',
      src: installed!.src,
    }));
    expect([...importDriver.files.values()]).toEqual([PNG_BYTES]);
  });
});
