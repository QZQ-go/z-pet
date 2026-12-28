import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLoreZpetArchive } from './build-lore-zpet.mjs';
import { parsePetSuitePackageArchive } from '../src/suite/pet-suite-package-archive';
import { importPetSuitePackageBundleWithResult } from '../src/state/pet-preferences-package-io';
import { sanitizePetPreferences } from '../src/state/pet-preferences';
import { createSystemBackedPetSuiteManifest } from '../src/suite/pet-suite-package-factory';
import { DEFAULT_PET_TRIGGER_BINDINGS } from '../src/state/pet-trigger-bindings';
import { projectPetTriggerBindingsFromActionRoutes } from '../src/suite/pet-action-routes';

const REPO_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SCRIPT_PATH = join(REPO_ROOT, 'ops', 'build-lore-zpet.mjs');

const LORE_TEXT = [
  '# 流萤',
  '',
  '流萤在星穹列车上担任见习队员，随身带着一台老式摄像机。',
  '',
  '# 匹诺康尼',
  '',
  '她在梦境酒店里学会了骑旋转木马。',
].join('\n');

function createUnusedDriver() {
  return {
    async readIndexJson() {
      return null;
    },
    async writeIndexJson() {},
    async writeAssetFile() {
      throw new Error('lore packages carry no assets; the driver must not be used');
    },
    async deleteAssetFile() {},
    assetPathToSrc(path) {
      return path;
    },
  };
}

describe('build-lore-zpet ops script', () => {
  it('builds an archive the real app parser accepts with the lore skill intact', async () => {
    const { bytes, manifest } = buildLoreZpetArchive({
      loreText: LORE_TEXT,
      name: '流萤知识包',
      source: '作者手记',
      spoilerPolicy: 'safe',
      personaName: '小火花',
    });

    const bundle = await parsePetSuitePackageArchive(bytes);
    expect(bundle).not.toBeNull();

    expect(bundle?.manifest.suite.knowledgeSkill).toEqual({
      schemaVersion: 1,
      kind: 'lore',
      text: LORE_TEXT,
      source: '作者手记',
      spoilerPolicy: 'safe',
    });
    expect(bundle?.manifest.suite.aiPersona).toMatchObject({ identity: { name: '小火花' } });
    expect(bundle?.manifest.suite.appearanceRefs).toMatchObject({
      idle: { type: 'system', assetId: 'default-pet/idle' },
    });
    expect(bundle?.assets).toEqual({});
    const canonical = createSystemBackedPetSuiteManifest(manifest.metadata);
    expect(manifest.suite.actionGroups).toEqual(canonical.suite.actionGroups);
    expect(manifest.suite.actionRoutes).toEqual(canonical.suite.actionRoutes);
    expect(projectPetTriggerBindingsFromActionRoutes(manifest.suite.actionRoutes))
      .toEqual({ ...DEFAULT_PET_TRIGGER_BINDINGS, 'pet-hover': 'xiaoz-hover' });
  });

  it('imports through the real bundle importer when the lore skill is trusted', async () => {
    const { bytes } = buildLoreZpetArchive({ loreText: LORE_TEXT, name: '流萤知识包' });
    const bundle = await parsePetSuitePackageArchive(bytes);
    expect(bundle).not.toBeNull();

    const untrusted = await importPetSuitePackageBundleWithResult(
      sanitizePetPreferences({}),
      bundle,
      createUnusedDriver(),
      { createPackageInstanceId: () => 'lore-pkg-1' },
    );
    expect(untrusted.status).toBe('imported');
    const untrustedSuite = untrusted.preferences.suiteLibrary.suites.find(
      (suite) => suite.id === untrusted.importedSuiteId,
    );
    expect(untrustedSuite).not.toHaveProperty('knowledgeSkill');

    const trusted = await importPetSuitePackageBundleWithResult(
      sanitizePetPreferences({}),
      bundle,
      createUnusedDriver(),
      { createPackageInstanceId: () => 'lore-pkg-2', trustImportedKnowledgeSkill: true },
    );
    expect(trusted.status).toBe('imported');
    const trustedSuite = trusted.preferences.suiteLibrary.suites.find(
      (suite) => suite.id === trusted.importedSuiteId,
    );
    expect(trustedSuite?.knowledgeSkill).toEqual({
      schemaVersion: 1,
      kind: 'lore',
      text: LORE_TEXT,
    });
  });

  it('runs end to end from a lore text file and writes an importable .zpet', async () => {
    const workDir = mkdtempSync(join(tmpdir(), 'zpet-lore-'));
    const lorePath = join(workDir, '流萤档案.txt');
    writeFileSync(lorePath, LORE_TEXT, 'utf8');

    execFileSync(process.execPath, [
      SCRIPT_PATH,
      lorePath,
      '--name', '流萤知识包',
      '--source', '作者手记',
      '--spoiler', 'safe',
    ], { encoding: 'utf8' });

    const bytes = readFileSync(join(workDir, '流萤档案.lore.zpet'));
    const bundle = await parsePetSuitePackageArchive(new Uint8Array(bytes));
    expect(bundle).not.toBeNull();
    expect(bundle?.manifest.suite.knowledgeSkill).toMatchObject({
      kind: 'lore',
      source: '作者手记',
      spoilerPolicy: 'safe',
    });
  });

  it('rejects overlong lore text instead of silently truncating it', () => {
    expect(() => buildLoreZpetArchive({ loreText: '档'.repeat(50_001), name: '超长' }))
      .toThrow(/limit is 50000/i);

    expect(() => buildLoreZpetArchive({ loreText: LORE_TEXT, name: 'x', spoilerPolicy: 'everything' }))
      .toThrow(/safe, mixed, or full/i);
  });
});
