import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  collectAppDataAssetReferenceCounts, garbageCollectAppDataAssetStore, loadAppDataAssetStoreIndex,
  type AppDataAssetStoreDriver,
} from '../asset-store/pet-app-data-asset-store';
import { createPetClipReaders, matchesPetClipIdle } from '../asset-store/pet-clip-assets';
import { buildInstalledUserAssetRegistry, resolveInstalledUserAssetPath } from '../asset-store/pet-installed-asset-store';
import { createDefaultPetPreferences } from '../state/pet-preferences-defaults';
import { createEditablePetPreferences } from '../state/editable-pet-test-fixture';
import { loadPetPreferences, sanitizePetPreferences, savePetPreferences } from '../state/pet-preferences';
import { cloneSuite, updateSuiteById } from '../state/pet-preferences-service-state';
import { createFakePreferencesRepository } from '../state/pet-preferences-repository-fake';
import { createPetPreferencesRepositoryService } from '../state/pet-preferences-repository-service';
import { createPetPreferencesOperations } from '../state/pet-preferences-service-operations';
import {
  exportActivePetSuitePackageArchive, importPetSuitePackageArchiveWithResult, importPetSuitePackageBundleWithResult,
} from '../state/pet-preferences-package-io';
import { collectSuiteAssetRefs } from './pet-suite-asset-catalog';
import { bindPetActionMaterialClip } from './pet-action-group-updates';
import { createPetSuiteClipPackageFixture } from './pet-suite-clip-package-fixture';
import { createPetSuitePackageBundleFromEntries } from './pet-suite-package-source';
import { ZPET_PACKAGE_LIMITS } from './pet-suite-package-format';
import type { PetSuitePackageExportDriver } from './pet-suite-package-export';
import type { PetSuite } from './pet-suite-model';
import { parsePetSuitePackageArchive } from './pet-suite-package-archive';

function fixture() {
  const files = new Map<string, Uint8Array>();
  let index = '';
  const driver: AppDataAssetStoreDriver & PetSuitePackageExportDriver = {
    readIndexJson: async () => index,
    writeIndexJson: async json => { index = json; },
    writeAssetFile: async (path, bytes) => { files.set(path, bytes); return path; },
    readAssetBytes: async asset => files.get(resolveInstalledUserAssetPath(asset)!) ?? null,
    deleteAssetFile: async path => { files.delete(path); },
    assetPathToSrc: path => 'asset://localhost/' + path,
  };
  const base = createDefaultPetPreferences();
  async function install(id: string, version: 3 | 4 = 4) {
    const bundle = createPetSuitePackageBundleFromEntries(createPetSuiteClipPackageFixture(version))!;
    const bounds = vi.fn(async () => true);
    const result = await importPetSuitePackageBundleWithResult(base, bundle, driver, {
      createPackageInstanceId: () => id, suiteId: id, precomputeTransparentBounds: bounds,
      trustImportedPersona: true, trustImportedKnowledgeSkill: true,
    });
    expect(result.status).toBe('imported');
    if (result.status !== 'imported') throw new Error(JSON.stringify(result));
    const suite = result.preferences.suiteLibrary.suites.find(item => item.id === id)!;
    expect(bounds).toHaveBeenCalledTimes(3);
    return { ...result, suite };
  }
  return { base, files, driver, install };
}

function materials(suite: PetSuite) {
  return suite.actionGroupsV2!.groups.find(group => group.id === 'break')!.visual.materialPool.materials;
}

afterEach(() => vi.unstubAllGlobals());

describe('portable v4 performances', () => {
  it('promotes the enabled V2 idle cover when adding a clip to a v3 suite without an idle slot', async () => {
    const { base, driver, install } = fixture();
    const { suite: source } = await install('source');
    const raw = createPetSuiteClipPackageFixture(3);
    const manifest = JSON.parse(strFromU8(raw['manifest.json']));
    manifest.suite.appearanceRefs = {};
    const pool = manifest.suite.actionGroups.groups[0].visual.materialPool;
    pool.materials.unshift({ ...pool.materials[0], id: 'other', assetRef: { type: 'package', assetId: 'sleepy' } });
    pool.coverMaterialId = 'idle';
    raw['manifest.json'] = strToU8(JSON.stringify(manifest));
    const result = await importPetSuitePackageArchiveWithResult(base, zipSync(raw), driver, {
      suiteId: 'still', createPackageInstanceId: () => 'still',
    });
    if (result.status !== 'imported') throw new Error(JSON.stringify(result));
    const suite = result.preferences.suiteLibrary.suites.find(item => item.id === 'still')!;
    const patch = bindPetActionMaterialClip(suite, 'break', 'yawn', {
      id: 'yawn', enabled: true, clip: source.clips!.yawn,
    });
    const changed = updateSuiteById(result.preferences, suite.id, patch);
    const loaded = sanitizePetPreferences(changed).suiteLibrary.suites.find(item => item.id === suite.id)!;
    expect(loaded.appearanceRefs.idle).toEqual({ type: 'user', assetId: 'user:imported/still/idle' });
    expect(loaded.appearanceSources.idle).toBe(suite.galleryItems.find(item => item.id === 'idle')!.src);
    expect(suite.appearanceRefs).toEqual({});
    const archive = await exportActivePetSuitePackageArchive(changed, driver, suite.id);
    const bundle = await parsePetSuitePackageArchive(archive!);
    expect(bundle?.manifest.version).toBe(4);
    expect(bundle?.manifest.suite.appearanceRefs.idle).toEqual(
      bundle?.manifest.suite.actionGroups.groups[0].visual.materialPool.materials[1].assetRef,
    );
    expect(bundle?.manifest.suite.clips?.yawn.pages).toHaveLength(9);
  });

  it('keeps an explicit copy’s identity after the last unbind, reload and still-only package roundtrip', async () => {
    const { base, driver } = fixture();
    const editable = createEditablePetPreferences();
    const seed = editable.suiteLibrary.suites[1];
    const copy = cloneSuite(seed, { id: 'copy', name: '副本' });
    let prefs = { ...base, suiteLibrary: { ...base.suiteLibrary, suites: [...base.suiteLibrary.suites, copy] } };
    for (const group of copy.actionGroupsV2!.groups) {
      for (const material of group.visual.materialPool.materials) {
        if (!material.clipRef) continue;
        const current = prefs.suiteLibrary.suites[1];
        prefs = updateSuiteById(prefs, copy.id, bindPetActionMaterialClip(current, group.id, material.id, null));
      }
    }
    const stored = new Map<string, string>();
    const storage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, value: string) => { stored.set(k, value); } };
    savePetPreferences(storage, prefs);
    const loaded = loadPetPreferences(storage);
    const still = loaded.suiteLibrary.suites[1];
    expect(still.clips).toBeUndefined();
    expect(still.avatar).toEqual(seed.avatar);
    expect(still.aiPersona).toEqual(seed.aiPersona);
    const archive = await exportActivePetSuitePackageArchive(loaded, driver, copy.id);
    const bundle = await parsePetSuitePackageArchive(archive!);
    expect(bundle?.manifest.version).toBe(3);
    expect(bundle?.manifest.suite).not.toHaveProperty('ownsIdentity');
    const imported = await importPetSuitePackageArchiveWithResult(base, archive!, driver, { trustImportedPersona: true });
    if (imported.status !== 'imported') throw new Error(JSON.stringify(imported));
    const received = imported.preferences.suiteLibrary.suites[1];
    expect(received.avatar).toEqual(seed.avatar);
    expect(received.aiPersona).toEqual(seed.aiPersona);
    const empty = { ...received, avatar: undefined, aiPersona: undefined };
    const swapped = sanitizePetPreferences({
      ...editable,
      suiteRecoverySlots: { [seed.id]: { suite: { ...empty, id: seed.id }, savedAt: new Date().toISOString() } },
    });
    expect(swapped.suiteRecoverySlots[seed.id].suite.avatar).toBeUndefined();
    expect(swapped.suiteRecoverySlots[seed.id].suite.aiPersona).toBeUndefined();
  });

  it('installs actual WebP sheets privately and reconstructs alpha contours from the same bytes after reload', async () => {
    const { driver, files, install } = fixture();
    const { suite, preferences } = await install('cat');
    expect(files.size).toBe(14);
    expect(collectSuiteAssetRefs(suite).filter(usage => usage.role === 'clip-page')).toHaveLength(11);
    expect(suite.galleryItems.map(item => item.id)).toEqual(['idle', 'sleepy', 'present']);
    expect(suite.clips!.gift.pages[0]).toEqual({ type: 'user', assetId: 'user:imported/cat/gift-0' });
    expect(materials(suite).map(m => m.clipRef?.id)).toEqual(['yawn', 'gift', undefined]);
    const registry = buildInstalledUserAssetRegistry(await loadAppDataAssetStoreIndex(driver));
    const stored = new Map<string, string>();
    const storage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, value: string) => { stored.set(k, value); } };
    savePetPreferences(storage, preferences);
    const loaded = loadPetPreferences(storage, { installedAssetRegistry: registry });
    const after = loaded.suiteLibrary.suites.find(item => item.id === suite.id)!;
    expect(after.clips).toEqual(suite.clips);
    expect(after.galleryItems).toHaveLength(3);
    const signal = new AbortController().signal;
    const reader = createPetClipReaders(after.clips!.yawn, registry)!;
    vi.stubGlobal('fetch', async (src: string) => new Response(files.get(src.slice('asset://localhost/'.length))));
    expect(await matchesPetClipIdle(after.clips!.yawn, after.appearanceSources.idle!, signal)).toBe(true);
    expect(await matchesPetClipIdle(after.clips!.yawn, after.galleryItems[1].src, signal)).toBe(false);
    const page = await reader.readPage(8, signal);
    expect(page.type).toBe('image/webp');
    const { PhotonImage } = await import('@silvia-odwyer/photon-node');
    const image = PhotonImage.new_from_byteslice(new Uint8Array(await page.arrayBuffer()));
    const pixels = image.get_raw_pixels();
    image.free();
    const decoded = await reader.decodePage(8, signal);
    decoded.image.close();
    const { masks } = decoded;
    expect(masks.length).toBe(25);
    for (let pixel = 0; pixel < 13 * 15; pixel++) {
      const offset = Math.floor(pixel / 13) * 39 + pixel % 13;
      const hit = masks[pixel >> 3] & (0x80 >> (pixel & 7));
      expect(Boolean(hit)).toBe(pixels[offset * 4 + 3] >= 128);
    }
    expect(masks[masks.length - 1] & 31).toBe(0);
    await expect(reader.readPage(9, signal)).rejects.toThrow('clip-page-index');
    await expect(reader.decodePage(8, AbortSignal.abort())).rejects.toThrow();
    expect(createPetClipReaders(after.clips!.gift, {})).toBeNull();
    files.clear();
    await expect(reader.readPage(0, signal)).rejects.toThrow();
    expect(await exportActivePetSuitePackageArchive(loaded, driver, suite.id)).toBeNull();
  });

  it('shares a remixed copy without rebinding the original or leaking sender refs and settings', async () => {
    const { driver, install } = fixture();
    const { suite, preferences } = await install('first');
    const { suite: other } = await install('second');
    const copy = cloneSuite(suite, { id: 'copy', name: 'copy' });
    const patch = bindPetActionMaterialClip(copy, 'break', 'open-gift', {
      id: 'yawn', clip: other.clips!.gift, enabled: false,
    });
    const changed = updateSuiteById({
      ...preferences,
      suiteLibrary: { ...preferences.suiteLibrary, suites: [...preferences.suiteLibrary.suites, copy] },
    }, copy.id, patch);
    expect(materials(suite)[1].clipRef).toEqual({ id: 'gift', enabled: true });
    expect(Object.keys(suite.clips!)).toEqual(['yawn', 'gift']);
    expect(patch.clips!.yawn).not.toBe(suite.clips!.yawn);
    const archive = await exportActivePetSuitePackageArchive(changed, driver, copy.id);
    expect(archive).not.toBeNull();
    const json = strFromU8(unzipSync(archive!)['manifest.json']);
    expect(json).not.toMatch(/user:imported|asset:\/\/|freeActivityClipsEnabled|memorySummary|hit\.bin/);
    const third = fixture();
    const result = await importPetSuitePackageArchiveWithResult(third.base, archive!, third.driver, {
      suiteId: 'third', trustImportedKnowledgeSkill: true, trustImportedPersona: true, generateMissingAvatar: undefined,
    });
    if (result.status !== 'imported') throw new Error(JSON.stringify(result));
    const restored = result.preferences.suiteLibrary.suites.find(s => s.id === 'third')!;
    expect(materials(restored).map(m => m.clipRef)).toEqual([
      { id: 'yawn', enabled: true }, { id: 'yawn-2', enabled: false }, undefined,
    ]);
    expect(restored.clips!['yawn-2'].kind).toBe('flip');
    expect(restored.actionRoutes).toEqual(suite.actionRoutes);
    expect(restored.aiPersona).toEqual(suite.aiPersona);
    expect(restored.knowledgeSkill).toEqual(suite.knowledgeSkill);
    expect(restored.galleryItems).toHaveLength(3);
    const secondArchive = await exportActivePetSuitePackageArchive(result.preferences, third.driver, restored.id);
    expect((await parsePetSuitePackageArchive(secondArchive!))?.manifest.version).toBe(4);
  });

  it('rewrites only device-generated gallery keys on share, including copies with a conflicting authored key', async () => {
    const { base, driver, install } = fixture();
    const { suite } = await install('ext-1098765432abcdef');
    const copy = cloneSuite(suite, { id: 'copy', name: 'copy' });
    const [idle, sleepy, gift] = copy.galleryItems;
    idle.id = idle.assetId!;
    sleepy.id = 'gallery-idle';
    gift.id = suite.id + '-gallery-present';
    const prefs = { ...base, suiteLibrary: { activeSuiteId: copy.id, suites: [copy] } };
    const bytes = await exportActivePetSuitePackageArchive(prefs, driver, copy.id);
    const manifest = (await parsePetSuitePackageArchive(bytes!))!.manifest;
    expect(manifest.suite.galleryItems.map(item => item.id)).toEqual(['gallery-idle-2', 'gallery-idle', 'gallery-present']);
    expect(JSON.stringify(manifest.suite.galleryItems)).not.toMatch(/user:imported|ext-1098765432abcdef/);
    expect(copy.galleryItems[0].id).toBe(idle.assetId);
  });

  it('holds pages through copies and the upgrade/restore slot and releases only the last reference', async () => {
    const { driver, install } = fixture();
    const { suite } = await install('dynamic');
    const { suite: still } = await install('static', 3);
    const service = createPetPreferencesRepositoryService({ repository: createFakePreferencesRepository() });
    await service.mount();
    const operations = createPetPreferencesOperations(service);
    await operations.createSuite('Editable');
    const target = service.getSnapshot()!.suiteLibrary.activeSuiteId;
    async function replace(next: PetSuite, id: string, restore = false) {
      const outcome = await operations.replaceSuitePackage(target, next, {
        operationId: id, expectedRevision: service.getRevision()!,
        kind: restore ? 'suite-package-restore' : 'suite-package-upgrade',
      });
      expect(outcome.status).toBe('committed');
      return service.getSnapshot()!;
    }
    await replace(suite, 'dynamic-upgrade');
    const before = await replace(still, 'still-upgrade');
    expect(before.suiteLibrary.suites.find(item => item.id === target)!.clips).toBeUndefined();
    const recovery = before.suiteRecoverySlots[target].suite;
    expect(recovery.clips).toEqual(suite.clips);
    const copy = cloneSuite(suite, { id: 'copy', name: 'copy' });
    const index = await loadAppDataAssetStoreIndex(driver);
    const id = suite.clips!.gift.pages[0].assetId;
    expect(collectAppDataAssetReferenceCounts({ suites: [copy] }, index, [recovery]).byAssetId[id]).toBe(2);
    expect((await garbageCollectAppDataAssetStore(driver, before.suiteLibrary, [recovery])).deletedAssets).toEqual([]);
    const after = await replace(recovery, 'restore-dynamic', true);
    expect(after.suiteLibrary.suites.find(item => item.id === target)!.clips).toEqual(suite.clips);
    expect(after.suiteRecoverySlots[target].suite.clips).toBeUndefined();
    const again = await replace(after.suiteRecoverySlots[target].suite, 'restore-static', true);
    expect(again.suiteRecoverySlots[target].suite.clips).toEqual(suite.clips);
    const detached = { ...copy, ...bindPetActionMaterialClip(copy, 'break', 'open-gift', null) };
    expect(Object.keys(detached.clips!)).toEqual(['yawn']);
    const gc = await garbageCollectAppDataAssetStore(driver, { suites: [detached, still] });
    expect(gc.deletedAssets.map(asset => asset.assetId)).toEqual(suite.clips!.gift.pages.map(page => page.assetId));
  });

  it('respects the remaining expanded backup budget for every page before installation', async () => {
    const entries = createPetSuiteClipPackageFixture();
    const budget = Object.entries(entries).reduce((sum, [path, bytes]) => path === 'manifest.json' ? sum : sum + bytes.length, 0);
    const archive = zipSync(entries);
    expect((await parsePetSuitePackageArchive(archive, budget))?.manifest.version).toBe(4);
    expect(await parsePetSuitePackageArchive(archive, budget - 1)).toBeNull();
  });

  it('rolls back v4 if completing a partial gallery would make the suite impossible to share', async () => {
    const { base, driver, files } = fixture();
    const entries = createPetSuiteClipPackageFixture();
    const manifest = JSON.parse(strFromU8(entries['manifest.json']));
    manifest.suite.galleryItems = [];
    const display = manifest.suite.actionGroups.groups[1].display;
    display.description = '';
    display.description = 'x'.repeat(ZPET_PACKAGE_LIMITS.manifestMaxBytes - strToU8(JSON.stringify(manifest)).length);
    entries['manifest.json'] = strToU8(JSON.stringify(manifest));
    const archive = zipSync(entries);
    expect((await parsePetSuitePackageArchive(archive))?.manifest.version).toBe(4);
    const result = await importPetSuitePackageArchiveWithResult(base, archive, driver, {
      trustImportedKnowledgeSkill: true, trustImportedPersona: true,
    });
    expect(result).toMatchObject({ status: 'failed', issue: { code: 'manifest-size' } });
    expect(files.size).toBe(0);
    expect((await loadAppDataAssetStoreIndex(driver)).assets).toEqual([]);
  });

  it('skips the optional avatar when only the original v4 content fits in the manifest', async () => {
    const { base, driver, install } = fixture();
    const { preferences, suite } = await install('original');
    const exported = await exportActivePetSuitePackageArchive(preferences, driver, suite.id);
    const entries = unzipSync(exported!);
    const manifest = JSON.parse(strFromU8(entries['manifest.json']));
    const display = manifest.suite.actionGroups.groups[1].display;
    display.description = '';
    display.description = 'x'.repeat(ZPET_PACKAGE_LIMITS.manifestMaxBytes - strToU8(JSON.stringify(manifest)).length - 50);
    entries['manifest.json'] = strToU8(JSON.stringify(manifest));
    const next = fixture();
    const result = await importPetSuitePackageArchiveWithResult(base, zipSync(entries), next.driver, {
      trustImportedKnowledgeSkill: true, trustImportedPersona: true,
      generateMissingAvatar: async () => ({
        dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=',
        crop: { x: 0, y: 0, width: 1, height: 1 },
      }),
    });
    if (result.status !== 'imported') throw new Error(JSON.stringify(result));
    expect(next.files.size).toBe(14);
    expect(result.preferences.suiteLibrary.suites[1].avatar).toBeUndefined();
    const shared = await exportActivePetSuitePackageArchive(result.preferences, next.driver, result.importedSuiteId);
    expect((await parsePetSuitePackageArchive(shared!))?.manifest.suite.clips).toEqual(manifest.suite.clips);
  });

  it('rejects malformed pages before writing and rolls back a failed install', async () => {
    const { base, files, driver } = fixture();
    const raw = createPetSuiteClipPackageFixture();
    const bad = await importPetSuitePackageArchiveWithResult(base, zipSync(raw), driver, {
      decodeClipPage: async () => ({ width: 39, height: 30, rgba: new Uint8Array(39 * 30 * 4) }),
    });
    expect(bad).toMatchObject({ status: 'failed', issue: { code: 'empty-frame', path: 'assets/yawn-0.webp' } });
    expect(files.size).toBe(0);
    const manifest = JSON.parse(strFromU8(raw['manifest.json']));
    manifest.suite.clips.yawn.hitUrl = 'hit.bin';
    expect(await parsePetSuitePackageArchive(zipSync({ ...raw, 'manifest.json': strToU8(JSON.stringify(manifest)) }))).toBeNull();
    const write = driver.writeAssetFile;
    driver.writeAssetFile = async (path, bytes) => {
      if (files.size === 5) throw new Error('write-failed');
      return write(path, bytes);
    };
    const failed = await importPetSuitePackageArchiveWithResult(base, zipSync(raw), driver, {});
    expect(failed.status).toBe('failed');
    expect(files.size).toBe(0);
    expect((await loadAppDataAssetStoreIndex(driver)).assets).toEqual([]);
  });
});
