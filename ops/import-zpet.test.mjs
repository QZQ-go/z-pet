import { afterEach, describe, expect, it } from 'vitest';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';

import {
  appDataAssetPathToSrc,
  createFsAppDataAssetStoreDriver,
  isSafeAppDataAssetPath,
} from './zpet-fs-asset-store-driver.mjs';
import { applyPackage, parseImporterArgs, runImportZpet, summarizePackageBundle } from './import-zpet.mjs';
import { createPetSuitePackageBundle } from '../src/suite/pet-suite-package-bundle';
import { serializePetSuitePackageArchive } from '../src/suite/pet-suite-package-archive';
import { createPetSuitePackageManifestFixture } from '../src/suite/pet-suite-package-manifest-fixture';
import { loadAppDataAssetStoreIndex } from '../src/asset-store/pet-app-data-asset-store';
import {
  buildInstalledUserAssetRegistry,
  resolveInstalledUserAssetPath,
} from '../src/asset-store/pet-installed-asset-store';
import { normalizeSuiteGalleryCatalog } from '../src/state/pet-suite-asset-catalog';
import { sanitizePetPreferences } from '../src/state/pet-preferences';
import { createStoredPetPreferencesValue } from '../src/state/pet-preferences-storage';

const temporaryRoots = [];

function createTemporaryRoot() {
  const root = mkdtempSync(join(tmpdir(), 'zp0148-'));
  temporaryRoots.push(root);
  return root;
}

afterEach(() => {
  while (temporaryRoots.length > 0) {
    rmSync(temporaryRoots.pop(), { recursive: true, force: true });
  }
});

function writeUint32(bytes, offset, value) {
  bytes[offset] = (value >>> 24) & 0xff;
  bytes[offset + 1] = (value >>> 16) & 0xff;
  bytes[offset + 2] = (value >>> 8) & 0xff;
  bytes[offset + 3] = value & 0xff;
}

/** Header-only PNG payload: the store validates the IHDR dimensions only. */
function createPngBytes(width = 8, height = 8) {
  const bytes = new Uint8Array(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  bytes.set([0x00, 0x00, 0x00, 0x0d], 8);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  writeUint32(bytes, 16, width);
  writeUint32(bytes, 20, height);
  return bytes;
}

const PNG_BYTES = createPngBytes();

async function createFixturePackageBytes({ suiteName = 'Fixture Pet' } = {}) {
  const manifest = createPetSuitePackageManifestFixture({
    suiteName,
    assets: { idle: { path: 'assets/idle.png', mime: 'image/png', size: PNG_BYTES.byteLength } },
    galleryItems: [
      {
        id: 'fixture-gallery-idle',
        name: 'idle',
        originalImageName: 'idle.png',
        assetRef: { type: 'package', assetId: 'idle' },
      },
    ],
  });
  const bundle = createPetSuitePackageBundle(manifest, {
    idle: {
      bytes: PNG_BYTES,
      mime: 'image/png',
      path: 'assets/idle.png',
      size: PNG_BYTES.byteLength,
    },
  });
  if (!bundle) {
    throw new Error('fixture package bundle is invalid');
  }

  return { bytes: await serializePetSuitePackageArchive(bundle), bundle };
}

function createLegacyPackageBytes() {
  return new Uint8Array(zipSync({
    'manifest.json': strToU8(JSON.stringify({
      format: 'z-pet-suite',
      version: 1,
      suite: { name: 'Legacy Pet' },
    })),
  }));
}

function writeFixturePackage(directory, name, bytes) {
  mkdirSync(directory, { recursive: true });
  const path = join(directory, name);
  writeFileSync(path, bytes);
  return path;
}

function createAppDataFixture({ revision = 12, receipts = [] } = {}) {
  const appDataRoot = join(createTemporaryRoot(), 'AppLocalData');
  mkdirSync(join(appDataRoot, 'state'), { recursive: true, mode: 0o700 });
  mkdirSync(join(appDataRoot, 'pet-images'), { recursive: true, mode: 0o700 });

  const envelope = {
    schemaVersion: 1,
    revision,
    revisionWatermark: revision,
    updatedAt: '2026-10-24T00:00:00.000Z',
    preferences: createStoredPetPreferencesValue(sanitizePetPreferences({})),
    receipts,
    migration: { version: 1, appliedCandidates: [] },
  };
  const raw = JSON.stringify(envelope, null, 2);
  writeFileSync(join(appDataRoot, 'state', 'preferences.json'), raw, { mode: 0o600 });
  writeFileSync(join(appDataRoot, 'state', 'preferences.last-good.json'), raw, { mode: 0o600 });
  writeFileSync(join(appDataRoot, 'state', 'preferences.revision-watermark'), String(revision), { mode: 0o600 });

  return appDataRoot;
}

function readCanonical(appDataRoot) {
  return JSON.parse(readFileSync(join(appDataRoot, 'state', 'preferences.json'), 'utf8'));
}

function readAssetIndex(appDataRoot) {
  const path = join(appDataRoot, 'pet-images', 'installed-assets.json');
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
}

const IS_WINDOWS = process.platform === 'win32';
/** Tauri `convertFileSrc` 在 Windows 走 http://asset.localhost，其余平台走 asset://。 */
const ASSET_SRC_PREFIX = IS_WINDOWS ? 'http://asset.localhost/' : 'asset://localhost/';

/**
 * 普通用户进程在 Windows 上没有 SeCreateSymbolicLinkPrivilege，创建文件符号链接会
 * 抛 EPERM。这里先探测能力，再决定是否运行依赖 symlink 的负例，避免把环境缺失
 * 当成被测行为通过。
 */
const CAN_CREATE_FILE_SYMLINK = (() => {
  const probeRoot = mkdtempSync(join(tmpdir(), 'zpet-symlink-probe-'));
  try {
    const target = join(probeRoot, 'target.txt');
    writeFileSync(target, 'probe');
    symlinkSync(target, join(probeRoot, 'link.txt'));
    return true;
  } catch {
    return false;
  } finally {
    rmSync(probeRoot, { recursive: true, force: true });
  }
})();

function listAssetFiles(appDataRoot) {
  const importedRoot = join(appDataRoot, 'pet-images', 'imported');
  if (!existsSync(importedRoot)) {
    return [];
  }

  const found = [];
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const entryPath = join(directory, entry.name);
      if (entry.isDirectory()) walk(entryPath);
      else if (entry.isFile()) found.push(entryPath);
    }
  };
  walk(importedRoot);
  return found.sort();
}

async function runImporter(appDataRoot, extraArgs, runtime = {}) {
  const lines = [];
  const errors = [];
  const result = await runImportZpet(
    ['--app-data', appDataRoot, ...extraArgs],
    {
      log: (line) => lines.push(line),
      logError: (line) => errors.push(line),
      findRunningProcesses: () => [],
      backupDirectory: join(createTemporaryRoot(), 'backups'),
      ...runtime,
    },
  );

  return { ...result, lines, errors };
}

describe('import-zpet CLI gates', () => {
  it('parses flags with the documented defaults', () => {
    const options = parseImporterArgs(['--app-data', '/tmp/x', 'a.zpet', '--apply', '--trust-lore']);

    expect(options).toMatchObject({
      apply: true,
      trustPersona: true,
      trustLore: true,
      force: false,
      appDataRoot: '/tmp/x',
      packages: ['a.zpet'],
    });
  });

  it('refuses to run while a z-pet process appears to be running', async () => {
    const appDataRoot = createAppDataFixture();
    const packagePath = writeFixturePackage(createTemporaryRoot(), 'fixture.zpet', (await createFixturePackageBytes()).bytes);

    await expect(runImporter(appDataRoot, [packagePath], {
      findRunningProcesses: () => ['4242 /Applications/z-pet.app/Contents/MacOS/z-pet'],
    })).rejects.toThrow(/appears to be running/);
    expect(readCanonical(appDataRoot).revision).toBe(12);
  });

  it('refuses an app-data directory that is not a stopped z-pet AppLocalData', async () => {
    const emptyRoot = createTemporaryRoot();
    const packagePath = writeFixturePackage(createTemporaryRoot(), 'fixture.zpet', (await createFixturePackageBytes()).bytes);

    await expect(runImporter(emptyRoot, [packagePath]))
      .rejects.toThrow(/does not look like a z-pet AppLocalData root/);
  });

  it('refuses packages under a do-not-import path unless explicitly allowed', async () => {
    const appDataRoot = createAppDataFixture();
    const archivedDirectory = join(createTemporaryRoot(), 'zpet-archive-do-not-import');
    const packagePath = writeFixturePackage(archivedDirectory, 'fixture.zpet', (await createFixturePackageBytes()).bytes);

    await expect(runImporter(appDataRoot, [packagePath]))
      .rejects.toThrow(/refusing to import from a "do-not-import" path/);

    const allowed = await runImporter(appDataRoot, [packagePath, '--allow-archived-content']);
    expect(allowed.receipt.packages[0].status).toBe('importable');
  });
});

describe('import-zpet dry-run', () => {
  it('reports package facts without writing anything', async () => {
    const appDataRoot = createAppDataFixture();
    const packagePath = writeFixturePackage(createTemporaryRoot(), 'fixture.zpet', (await createFixturePackageBytes()).bytes);

    const { exitCode, receipt } = await runImporter(appDataRoot, [packagePath]);

    expect(exitCode).toBe(0);
    expect(receipt.mode).toBe('dry-run');
    expect(receipt.backupDirectory).toBeNull();
    expect(receipt.trust).toEqual({ persona: true, lore: false });
    expect(receipt.packages[0]).toMatchObject({
      status: 'importable',
      byteLength: expect.any(Number),
      instanceId: expect.stringMatching(/^zpet-[0-9a-f]{16}$/),
      operationId: expect.stringMatching(/^ops-import-[0-9a-f]{16}$/),
      summary: {
        suiteName: 'Fixture Pet',
        assetCount: 1,
        slotCount: 2,
        actionGroupCount: 1,
        routeCount: 1,
        galleryItemCount: 1,
      },
    });

    expect(readCanonical(appDataRoot).revision).toBe(12);
    expect(readAssetIndex(appDataRoot)).toBeNull();
    expect(listAssetFiles(appDataRoot)).toHaveLength(0);
  });

  it('reports a legacy package as legacy-package-version and exits non-zero', async () => {
    const appDataRoot = createAppDataFixture();
    const packagePath = writeFixturePackage(createTemporaryRoot(), 'legacy.zpet', createLegacyPackageBytes());

    const { exitCode, receipt } = await runImporter(appDataRoot, [packagePath]);

    expect(exitCode).toBe(1);
    expect(receipt.packages[0]).toMatchObject({ status: 'failed', reason: 'legacy-package-version' });
    expect(readCanonical(appDataRoot).revision).toBe(12);
  });

  it('summarizes the reviewable lore block and reports a missing persona as null', async () => {
    const manifest = createPetSuitePackageManifestFixture({
      suiteName: 'Lore Pet',
      assets: { idle: { path: 'assets/idle.png', mime: 'image/png', size: PNG_BYTES.byteLength } },
      knowledgeSkill: {
        schemaVersion: 1,
        kind: 'lore',
        text: '角色的背景资料。',
        source: '作者手记',
        spoilerPolicy: 'safe',
      },
    });
    const bundle = createPetSuitePackageBundle(manifest, {
      idle: {
        bytes: PNG_BYTES,
        mime: 'image/png',
        path: 'assets/idle.png',
        size: PNG_BYTES.byteLength,
      },
    });

    const summary = summarizePackageBundle(bundle);

    expect(summary.lore).toEqual({
      kind: 'lore',
      source: '作者手记',
      spoilerPolicy: 'safe',
      textLength: 8,
    });
    expect(summary.persona).toBeNull();
  });
});

describe('import-zpet apply', () => {
  it('installs the suite, advances both revisions, and verifies the result', async () => {
    const appDataRoot = createAppDataFixture();
    const packagePath = writeFixturePackage(createTemporaryRoot(), 'fixture.zpet', (await createFixturePackageBytes()).bytes);

    const { exitCode, receipt } = await runImporter(appDataRoot, [packagePath, '--apply']);

    expect(exitCode).toBe(0);
    expect(receipt.backupDirectory).toEqual(expect.any(String));

    const canonical = readCanonical(appDataRoot);
    expect(canonical.revision).toBe(13);
    expect(canonical.revisionWatermark).toBe(13);
    expect(canonical.receipts).toHaveLength(1);
    expect(canonical.receipts[0]).toMatchObject({
      operationId: receipt.packages[0].operationId,
      mutation: { kind: 'suite-import' },
      committedRevision: 13,
    });
    expect(canonical.preferences.suiteLibrary.suites).toHaveLength(2);

    const importedSuite = canonical.preferences.suiteLibrary.suites[1];
    const packageEntry = receipt.packages[0];
    expect(importedSuite.galleryItems).toHaveLength(1);
    expect(importedSuite.galleryItems[0].assetId)
      .toBe(`user:imported/${packageEntry.instanceId}/idle`);
    expect(importedSuite.galleryItems[0].src.startsWith(ASSET_SRC_PREFIX)).toBe(true);

    const index = readAssetIndex(appDataRoot);
    expect(index.revision).toBe(1);
    expect(index.assets).toHaveLength(1);
    expect(index.assets[0]).toMatchObject({
      assetId: `user:imported/${packageEntry.instanceId}/idle`,
      packageId: packageEntry.instanceId,
      source: 'imported',
      mime: 'image/png',
      installedPath: expect.stringMatching(
        new RegExp(`^imported/${packageEntry.instanceId}/idle\\.[0-9a-f]{32}\\.png$`),
      ),
    });
    // src 里的绝对路径先按 convertFileSrc 语义规范成正斜杠，再整体百分号编码。
    expect(index.assets[0].src)
      .toContain(encodeURIComponent(join(appDataRoot, 'pet-images').split('\\').join('/')));
    expect(listAssetFiles(appDataRoot)).toHaveLength(1);

    expect(receipt.packages[0]).toMatchObject({
      status: 'imported',
      commitStatus: 'committed',
      committedRevision: 13,
      verification: {
        committedRevision: 13,
        watermark: 13,
        suitePresent: true,
        assetIndexRevision: 1,
        unresolvedAssetRefs: [],
      },
    });

    const backupDirectory = receipt.backupDirectory;
    expect(existsSync(join(backupDirectory, 'preferences.json'))).toBe(true);
    expect(existsSync(join(backupDirectory, 'installed-assets.json'))).toBe(false);
    expect(existsSync(join(backupDirectory, 'preferences.revision-watermark'))).toBe(true);
    const sums = readFileSync(join(backupDirectory, 'SHA256SUMS'), 'utf8');
    expect(sums).toMatch(/^[0-9a-f]{64} {2}preferences\.json$/m);
    expect(JSON.parse(readFileSync(join(backupDirectory, 'preferences.json'), 'utf8')).revision).toBe(12);
  });

  it('is idempotent for the same package content', async () => {
    const appDataRoot = createAppDataFixture();
    const packagePath = writeFixturePackage(createTemporaryRoot(), 'fixture.zpet', (await createFixturePackageBytes()).bytes);

    await runImporter(appDataRoot, [packagePath, '--apply']);
    const filesAfterFirstRun = listAssetFiles(appDataRoot);

    const rerun = await runImporter(appDataRoot, [packagePath, '--apply']);

    expect(rerun.exitCode).toBe(0);
    expect(rerun.receipt.backupDirectory).toBeNull();
    expect(rerun.receipt.packages[0].status).toBe('already-imported');
    expect(readCanonical(appDataRoot).revision).toBe(13);
    expect(readCanonical(appDataRoot).receipts).toHaveLength(1);
    expect(readAssetIndex(appDataRoot).revision).toBe(1);
    expect(listAssetFiles(appDataRoot)).toEqual(filesAfterFirstRun);
  });

  it('re-imports the same content under a new operation id without duplicating assets', async () => {
    const appDataRoot = createAppDataFixture();
    const packagePath = writeFixturePackage(createTemporaryRoot(), 'fixture.zpet', (await createFixturePackageBytes()).bytes);

    const first = await runImporter(appDataRoot, [packagePath, '--apply']);
    const second = await runImporter(appDataRoot, [packagePath, '--apply', '--operation-id', 'ops-import-second']);

    expect(second.exitCode).toBe(0);
    expect(second.receipt.packages[0].status).toBe('imported');
    expect(second.receipt.packages[0].instanceId).toBe(first.receipt.packages[0].instanceId);
    expect(readCanonical(appDataRoot).revision).toBe(14);
    expect(readCanonical(appDataRoot).preferences.suiteLibrary.suites).toHaveLength(3);
    expect(readAssetIndex(appDataRoot).assets).toHaveLength(1);
    expect(listAssetFiles(appDataRoot)).toHaveLength(1);
  });

  it('changes the asset namespace when the instance id is overridden', async () => {
    const appDataRoot = createAppDataFixture();
    const packagePath = writeFixturePackage(createTemporaryRoot(), 'fixture.zpet', (await createFixturePackageBytes()).bytes);

    const { exitCode, receipt } = await runImporter(
      appDataRoot,
      [packagePath, '--apply', '--instance-id', 'zpet-custom-namespace'],
    );

    expect(exitCode).toBe(0);
    expect(readAssetIndex(appDataRoot).assets[0].assetId).toBe('user:imported/zpet-custom-namespace/idle');
    expect(receipt.packages[0].verification.unresolvedAssetRefs).toEqual([]);
  });

  it('leaves every user reference resolvable for the app gallery catalog', async () => {
    const appDataRoot = createAppDataFixture();
    const packagePath = writeFixturePackage(createTemporaryRoot(), 'fixture.zpet', (await createFixturePackageBytes()).bytes);
    await runImporter(appDataRoot, [packagePath, '--apply']);

    const driver = createFsAppDataAssetStoreDriver({ appDataRoot });
    const index = await loadAppDataAssetStoreIndex(driver);
    const srcByAssetId = new Map();
    for (const asset of index.assets) {
      const relativePath = resolveInstalledUserAssetPath(asset);
      if (relativePath) {
        srcByAssetId.set(asset.assetId, driver.assetPathToSrc(await driver.resolveAssetFilePath(relativePath)));
      }
    }
    const installedAssetRegistry = buildInstalledUserAssetRegistry(index, {
      resolveAssetSrc: (asset) => srcByAssetId.get(asset.assetId),
    });

    const suites = readCanonical(appDataRoot).preferences.suiteLibrary.suites;
    expect(suites).toHaveLength(2);
    for (const suite of suites) {
      const catalog = normalizeSuiteGalleryCatalog(suite, { installedAssetRegistry });
      expect(catalog.diagnostics).toEqual([]);
      expect(catalog.galleryItems.every((item) => item.assetRef?.type !== 'user' || item.src)).toBe(true);
    }
  });
});

describe('import-zpet rollback', () => {
  it('removes newly installed assets and leaves canonical untouched when the commit fails', async () => {
    const appDataRoot = createAppDataFixture();
    const api = await import('./load-zpet-import-api.mjs');
    const driver = createFsAppDataAssetStoreDriver({ appDataRoot });
    const { bundle } = await createFixturePackageBytes();
    const canonicalBefore = readFileSync(join(appDataRoot, 'state', 'preferences.json'), 'utf8');

    const outcome = await applyPackage({
      api,
      driver,
      engine: {
        load: async () => ({
          status: 'ready',
          snapshot: { revision: 12, preferences: sanitizePetPreferences({}) },
        }),
        commit: async () => ({ status: 'storage-failure' }),
      },
      canonicalPath: join(appDataRoot, 'state', 'preferences.json'),
      facts: {
        path: 'fixture.zpet',
        fileName: 'fixture.zpet',
        instanceId: 'zpet-rollback-case',
        operationId: 'ops-import-rollback-case',
        bundle,
        status: 'importable',
      },
      options: { trustPersona: true, trustLore: false },
      preRunAssetIds: new Set(),
    });

    expect(outcome).toMatchObject({ status: 'failed', reason: 'commit-storage-failure' });
    expect(outcome.rollback.deleted).toEqual(['user:imported/zpet-rollback-case/idle']);
    expect(outcome.rollback.retained).toEqual([]);
    expect(readAssetIndex(appDataRoot)?.assets ?? []).toHaveLength(0);
    expect(listAssetFiles(appDataRoot)).toHaveLength(0);
    expect(readFileSync(join(appDataRoot, 'state', 'preferences.json'), 'utf8')).toBe(canonicalBefore);
  });

  it('keeps assets that a previously committed import already owns', async () => {
    const appDataRoot = createAppDataFixture();
    const packagePath = writeFixturePackage(createTemporaryRoot(), 'fixture.zpet', (await createFixturePackageBytes()).bytes);
    const first = await runImporter(appDataRoot, [packagePath, '--apply']);

    const api = await import('./load-zpet-import-api.mjs');
    const driver = createFsAppDataAssetStoreDriver({ appDataRoot });
    const { bundle } = await createFixturePackageBytes();
    const assetId = `user:imported/${first.receipt.packages[0].instanceId}/idle`;
    const canonical = readCanonical(appDataRoot);

    const outcome = await applyPackage({
      api,
      driver,
      engine: {
        load: async () => ({ status: 'ready', snapshot: { revision: canonical.revision, preferences: sanitizePetPreferences({}) } }),
        commit: async () => ({ status: 'revision-conflict', currentRevision: canonical.revision + 1 }),
      },
      canonicalPath: join(appDataRoot, 'state', 'preferences.json'),
      facts: {
        path: 'fixture.zpet',
        fileName: 'fixture.zpet',
        instanceId: first.receipt.packages[0].instanceId,
        operationId: 'ops-import-second-attempt',
        bundle,
        status: 'importable',
      },
      options: { trustPersona: true, trustLore: false },
      preRunAssetIds: new Set([assetId]),
    });

    expect(outcome).toMatchObject({ status: 'failed', reason: 'commit-revision-conflict' });
    expect(outcome.rollback.deleted).toEqual([]);
    expect(outcome.rollback.retained).toEqual([assetId]);
    expect(readAssetIndex(appDataRoot).assets).toHaveLength(1);
    expect(listAssetFiles(appDataRoot)).toHaveLength(1);
  });
});

function collectSuiteUserAssetIds(value, collected = new Set()) {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectSuiteUserAssetIds(item, collected);
    }
    return collected;
  }
  if (value === null || typeof value !== 'object') {
    return collected;
  }
  if (value.type === 'user' && typeof value.assetId === 'string') {
    collected.add(value.assetId);
  }
  for (const nested of Object.values(value)) {
    collectSuiteUserAssetIds(nested, collected);
  }
  return collected;
}

/**
 * 重新读取 canonical / asset index / 磁盘 bytes，检查所有有效 user asset 引用
 * 都能解析且内容存在（ZP-2026-0151 N3 验收口径，与回执内的声明无关）。
 */
async function verifyAllUserAssetReferencesResolve(appDataRoot) {
  const driver = createFsAppDataAssetStoreDriver({ appDataRoot });
  const index = await loadAppDataAssetStoreIndex(driver);
  const problems = [];

  for (const suite of readCanonical(appDataRoot).preferences.suiteLibrary.suites) {
    for (const assetId of collectSuiteUserAssetIds(suite)) {
      const entry = index.assets.find((asset) => asset.assetId === assetId);
      if (!entry) {
        problems.push({ assetId, suiteId: suite.id, kind: 'unresolved-in-index' });
        continue;
      }
      const relativePath = resolveInstalledUserAssetPath(entry);
      if (!relativePath) {
        problems.push({ assetId, suiteId: suite.id, kind: 'unresolvable-path' });
        continue;
      }
      let absolutePath;
      try {
        absolutePath = await driver.resolveAssetFilePath(relativePath);
      } catch {
        problems.push({ assetId, suiteId: suite.id, kind: 'missing-bytes' });
        continue;
      }
      if (readFileSync(absolutePath).byteLength === 0) {
        problems.push({ assetId, suiteId: suite.id, kind: 'empty-bytes' });
      }
    }
  }

  return problems;
}

describe('import-zpet same-batch duplicates and rollback ownership (ZP-2026-0151 N3)', () => {
  it('imports a repeated same-path package once and keeps the committed suite usable', async () => {
    const appDataRoot = createAppDataFixture();
    const bytes = (await createFixturePackageBytes()).bytes;
    const packagePath = writeFixturePackage(createTemporaryRoot(), 'fixture.zpet', bytes);

    const { exitCode, receipt } = await runImporter(appDataRoot, [packagePath, packagePath, '--apply']);

    expect(exitCode).toBe(0);
    expect(receipt.packages).toHaveLength(2);
    expect(receipt.packages[0]).toMatchObject({ status: 'imported', commitStatus: 'committed' });
    expect(receipt.packages[1]).toMatchObject({
      status: 'already-imported',
      duplicateOf: packagePath,
      suiteId: receipt.packages[0].suiteId,
    });

    const canonical = readCanonical(appDataRoot);
    expect(canonical.revision).toBe(13);
    expect(canonical.receipts).toHaveLength(1);
    expect(canonical.preferences.suiteLibrary.suites).toHaveLength(2);
    expect(readAssetIndex(appDataRoot).assets).toHaveLength(1);
    expect(listAssetFiles(appDataRoot)).toHaveLength(1);
    expect(await verifyAllUserAssetReferencesResolve(appDataRoot)).toEqual([]);
    expect(receipt.finalState).toMatchObject({
      consistent: true,
      unresolvedUserAssetRefs: [],
      assetIdsWithMissingBytes: [],
    });
  });

  it('treats identical content under a different path as the same batch identity', async () => {
    const appDataRoot = createAppDataFixture();
    const directory = createTemporaryRoot();
    const bytes = (await createFixturePackageBytes()).bytes;
    const firstPath = writeFixturePackage(directory, 'fixture.zpet', bytes);
    const secondPath = writeFixturePackage(directory, 'fixture-copy.zpet', bytes);

    const dryRun = await runImporter(appDataRoot, [firstPath, secondPath]);
    expect(dryRun.exitCode).toBe(0);
    expect(dryRun.receipt.packages[1]).toMatchObject({
      status: 'duplicate-package',
      duplicateOf: firstPath,
    });
    expect(readAssetIndex(appDataRoot)).toBeNull();
    expect(listAssetFiles(appDataRoot)).toHaveLength(0);

    const { exitCode, receipt } = await runImporter(appDataRoot, [firstPath, secondPath, '--apply']);

    expect(exitCode).toBe(0);
    expect(receipt.packages[0]).toMatchObject({ status: 'imported', commitStatus: 'committed' });
    expect(receipt.packages[1]).toMatchObject({
      status: 'already-imported',
      duplicateOf: firstPath,
      suiteId: receipt.packages[0].suiteId,
    });

    expect(readCanonical(appDataRoot).revision).toBe(13);
    expect(readCanonical(appDataRoot).receipts).toHaveLength(1);
    expect(readAssetIndex(appDataRoot).assets).toHaveLength(1);
    expect(listAssetFiles(appDataRoot)).toHaveLength(1);
    expect(await verifyAllUserAssetReferencesResolve(appDataRoot)).toEqual([]);
    expect(receipt.finalState.consistent).toBe(true);

    const rerun = await runImporter(appDataRoot, [firstPath, '--apply']);
    expect(rerun.exitCode).toBe(0);
    expect(rerun.receipt.packages[0].status).toBe('already-imported');
    expect(rerun.receipt.packages[0].duplicateOf).toBeUndefined();
    expect(readCanonical(appDataRoot).revision).toBe(13);
    expect(readAssetIndex(appDataRoot).revision).toBe(1);
    expect(listAssetFiles(appDataRoot)).toHaveLength(1);
  });

  it('keeps the earlier committed suite when a later package fails on a shared operation id', async () => {
    const appDataRoot = createAppDataFixture();
    const directory = createTemporaryRoot();
    const firstPath = writeFixturePackage(directory, 'first.zpet', (await createFixturePackageBytes({ suiteName: 'First Pet' })).bytes);
    const secondPath = writeFixturePackage(directory, 'second.zpet', (await createFixturePackageBytes({ suiteName: 'Second Pet' })).bytes);
    const thirdPath = writeFixturePackage(directory, 'third.zpet', (await createFixturePackageBytes({ suiteName: 'Third Pet' })).bytes);

    const { exitCode, receipt } = await runImporter(
      appDataRoot,
      [firstPath, secondPath, thirdPath, '--apply', '--operation-id', 'ops-import-shared'],
    );

    expect(exitCode).toBe(1);
    expect(receipt.packages[0]).toMatchObject({ status: 'imported', commitStatus: 'committed' });
    expect(receipt.packages[1]).toMatchObject({ status: 'failed', reason: 'commit-invalid-request' });
    expect(receipt.rollback).toMatchObject({
      packagePath: secondPath,
      deleted: [`user:imported/${receipt.packages[1].instanceId}/idle`],
      retained: [],
    });
    expect(receipt.packages[2]).toMatchObject({
      status: 'not-attempted',
      reason: expect.stringContaining('batch-stopped-after-failure'),
    });

    const canonical = readCanonical(appDataRoot);
    expect(canonical.revision).toBe(13);
    expect(canonical.preferences.suiteLibrary.suites).toHaveLength(2);
    expect(canonical.preferences.suiteLibrary.suites[1].name).toBe('First Pet');
    expect(readAssetIndex(appDataRoot).assets.map((asset) => asset.assetId))
      .toEqual([`user:imported/${receipt.packages[0].instanceId}/idle`]);
    expect(listAssetFiles(appDataRoot)).toHaveLength(1);
    expect(await verifyAllUserAssetReferencesResolve(appDataRoot)).toEqual([]);
    expect(receipt.finalState).toMatchObject({ consistent: true, unresolvedUserAssetRefs: [] });
  });

  it('retains assets a committed canonical references when a shared-namespace item rolls back', async () => {
    const appDataRoot = createAppDataFixture();
    const directory = createTemporaryRoot();
    const firstPath = writeFixturePackage(directory, 'first.zpet', (await createFixturePackageBytes({ suiteName: 'Namespace Owner' })).bytes);
    const first = await runImporter(appDataRoot, [firstPath, '--apply', '--instance-id', 'shared-ns']);
    expect(first.exitCode).toBe(0);

    const api = await import('./load-zpet-import-api.mjs');
    const driver = createFsAppDataAssetStoreDriver({ appDataRoot });
    const canonicalPath = join(appDataRoot, 'state', 'preferences.json');
    const { bundle } = await createFixturePackageBytes({ suiteName: 'Namespace Sharer' });

    const outcome = await applyPackage({
      api,
      driver,
      engine: {
        load: async () => {
          const decoded = api.decodePreferencesEnvelope(readFileSync(canonicalPath, 'utf8'));
          if (decoded.status !== 'ok') {
            return { status: 'storage-failure', snapshot: null };
          }
          return {
            status: 'ready',
            snapshot: { revision: decoded.envelope.revision, preferences: decoded.envelope.preferences },
          };
        },
        commit: async () => ({ status: 'revision-conflict', currentRevision: 99 }),
      },
      canonicalPath,
      facts: {
        path: 'second.zpet',
        fileName: 'second.zpet',
        instanceId: 'shared-ns',
        operationId: 'ops-import-shared-ns-second',
        bundle,
        status: 'importable',
      },
      options: { trustPersona: true, trustLore: false },
      preRunAssetIds: new Set(),
    });

    const sharedAssetId = 'user:imported/shared-ns/idle';
    expect(outcome).toMatchObject({ status: 'failed', reason: 'commit-revision-conflict' });
    expect(outcome.rollback.deleted).toEqual([]);
    expect(outcome.rollback.retained).toEqual([sharedAssetId]);
    expect(outcome.rollback.retainedReasons[sharedAssetId]).toBe('referenced-by-committed-preferences');
    expect(readAssetIndex(appDataRoot).assets.map((asset) => asset.assetId)).toEqual([sharedAssetId]);
    expect(listAssetFiles(appDataRoot)).toHaveLength(1);
    expect(await verifyAllUserAssetReferencesResolve(appDataRoot)).toEqual([]);
  });
});

describe('zpet-fs-asset-store-driver parity', () => {
  function createDriver(options = {}) {
    const appDataRoot = options.appDataRoot ?? createAppDataFixture();
    return { appDataRoot, driver: createFsAppDataAssetStoreDriver({ appDataRoot }) };
  }

  it('stamps the next revision and writes sorted, pretty JSON without a trailing newline', async () => {
    const { appDataRoot, driver } = createDriver();

    await driver.writeIndexJson(JSON.stringify({ version: 1, assets: [{ assetId: 'user:imported/a/x' }] }), 0);

    const raw = readFileSync(join(appDataRoot, 'pet-images', 'installed-assets.json'), 'utf8');
    expect(raw.indexOf('"assets"')).toBeLessThan(raw.indexOf('"revision"'));
    expect(raw.endsWith('}')).toBe(true);
    expect(JSON.parse(raw)).toMatchObject({ version: 1, revision: 1 });
    // Windows 没有 POSIX 权限位，writeFileSync 的 mode 参数被忽略；该平台靠用户目录 ACL。
    if (!IS_WINDOWS) {
      expect(lstatSync(join(appDataRoot, 'pet-images', 'installed-assets.json')).mode & 0o777).toBe(0o600);
    }
  });

  it('rejects a write without a CAS token and reports a revision conflict like the Rust command', async () => {
    const { driver } = createDriver();
    await driver.writeIndexJson(JSON.stringify({ version: 1, assets: [] }), 0);

    await expect(driver.writeIndexJson(JSON.stringify({ version: 1, assets: [] })))
      .rejects.toThrow('App data asset index expected revision is required');
    await expect(driver.writeIndexJson(JSON.stringify({ version: 1, assets: [] }), 0))
      .rejects.toThrow('App data asset index revision conflict: current 1');
  });

  it('refuses an unsupported schema', async () => {
    const { driver } = createDriver();
    await expect(driver.writeIndexJson(JSON.stringify({ version: 2, assets: [] }), 0))
      .rejects.toThrow('App data asset index schema is unsupported');
  });

  it.skipIf(!CAN_CREATE_FILE_SYMLINK)('refuses a symlinked index', async () => {
    const { appDataRoot, driver } = createDriver();
    const externalIndex = join(createTemporaryRoot(), 'external-index.json');
    writeFileSync(externalIndex, JSON.stringify({ version: 1, assets: [] }));
    symlinkSync(externalIndex, join(appDataRoot, 'pet-images', 'installed-assets.json'));
    await expect(driver.readIndexJson())
      .rejects.toThrow('App data asset index must be a regular file without symlink');
  });

  it('keeps asset paths inside the asset root', async () => {
    const { appDataRoot, driver } = createDriver();

    await expect(driver.writeAssetFile('../escape.png', PNG_BYTES)).rejects.toThrow(/Invalid app data asset path/);
    await expect(driver.writeAssetFile('/tmp/absolute.png', PNG_BYTES)).rejects.toThrow(/Invalid app data asset path/);
    await expect(driver.writeAssetFile('assets/idle.gif', PNG_BYTES)).rejects.toThrow(/Invalid app data asset path/);
    await expect(driver.writeAssetFile('assets/idle.webp', new Uint8Array()))
      .rejects.toThrow(/empty asset payload/);

    expect(isSafeAppDataAssetPath('imported/pkg/idle.webp')).toBe(true);
    expect(isSafeAppDataAssetPath('imported/pkg/../idle.webp')).toBe(false);
    expect(isSafeAppDataAssetPath('imported\\pkg\\idle.webp')).toBe(false);

    const absolutePath = await driver.writeAssetFile('imported/pkg/idle.png', PNG_BYTES);
    expect(absolutePath).toBe(join(appDataRoot, 'pet-images', 'imported', 'pkg', 'idle.png'));
    expect(driver.assetPathToSrc(absolutePath))
      .toBe(`${ASSET_SRC_PREFIX}${encodeURIComponent(absolutePath.split('\\').join('/'))}`);
  });

  it('formats asset sources the way convertFileSrc does', () => {
    expect(appDataAssetPathToSrc('/Users/qzq/a b.png', 'darwin'))
      .toBe('asset://localhost/%2FUsers%2Fqzq%2Fa%20b.png');
    expect(appDataAssetPathToSrc('C:\\Users\\qzq\\a.png', 'win32'))
      .toBe(`http://asset.localhost/${encodeURIComponent('C:/Users/qzq/a.png')}`);
  });

  it('removes empty asset directories when an asset is deleted', async () => {
    const { appDataRoot, driver } = createDriver();
    await driver.writeAssetFile('imported/pkg/idle.png', PNG_BYTES);

    await driver.deleteAssetFile('imported/pkg/idle.png');
    await driver.deleteAssetFile('imported/pkg/idle.png');

    expect(existsSync(join(appDataRoot, 'pet-images', 'imported', 'pkg'))).toBe(false);
    expect(existsSync(join(appDataRoot, 'pet-images'))).toBe(true);
  });
});
