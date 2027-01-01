import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strToU8, unzipSync, zipSync } from 'fflate';
import {
  convertLegacyZpetArchive,
  convertLegacyZpetArchiveToDirectoryEntries,
  LEGACY_ZPET_CONVERSION_LIMITS,
} from './convert-legacy-zpet.mjs';
import { ZPET_PACKAGE_LIMITS } from '../src/suite/pet-suite-package-format';
import { createDirectoryLink } from './test-utils/filesystem-links.mjs';
import { parsePetSuitePackageArchive } from '../src/suite/pet-suite-package-archive';
import { createPetSuitePackageBundleFromEntries } from '../src/suite/pet-suite-package-source';
import { LEGACY_FREE_ACTIVITY_DEFAULT_ACTION_IDS } from './free-activity-upgrade-core.mjs';

const REPO_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

function createWebpBytes(width = 1, height = 1) {
  return new Uint8Array([
    0x52, 0x49, 0x46, 0x46,
    0x16, 0x00, 0x00, 0x00,
    0x57, 0x45, 0x42, 0x50,
    0x56, 0x50, 0x38, 0x58,
    0x0a, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00,
    (width - 1) & 0xff,
    ((width - 1) >> 8) & 0xff,
    ((width - 1) >> 16) & 0xff,
    (height - 1) & 0xff,
    ((height - 1) >> 8) & 0xff,
    ((height - 1) >> 16) & 0xff,
  ]);
}

function createLegacySuiteManifest(overrides = {}) {
  return {
    name: 'Legacy Pet',
    restConfig: {
      idleRestDelayMs: 20000,
      idleRestDelayJitterMs: 2000,
    },
    appearanceRefs: {
      idle: { type: 'package', assetId: 'idle' },
      'expression-happy': { type: 'package', assetId: 'happy' },
    },
    actionGroups: [
      {
        id: 'happy-action',
        stateGroupId: 'feedback',
        visualSlot: 'expression-happy',
        durationMs: 1200,
        assetRef: { type: 'package', assetId: 'happy' },
      },
    ],
    createdActionGroups: [],
    removedActionEditorActionGroupIds: [],
    triggerBindings: {},
    galleryItems: [
      {
        id: 'gallery-idle',
        name: 'Idle',
        originalImageName: 'idle.webp',
        userImageName: '',
        assetRef: { type: 'package', assetId: 'idle' },
      },
    ],
    actionEditorActionGroupSettings: {},
    ...overrides,
  };
}

function createLegacyArchive(manifestOverrides = {}, { format = 'z-pet-suite' } = {}) {
  const idleBytes = createWebpBytes();
  const happyBytes = createWebpBytes(2, 2);
  return zipSync({
    'manifest.json': strToU8(JSON.stringify({
      format,
      version: 1,
      suite: createLegacySuiteManifest(manifestOverrides),
      assets: {
        idle: {
          path: 'assets/idle.webp',
          mime: 'image/webp',
          size: idleBytes.byteLength,
          sha256: 'legacy-hash-not-carried-forward',
        },
        happy: {
          path: 'assets/happy.webp',
          mime: 'image/webp',
          size: happyBytes.byteLength,
          sha256: 'legacy-hash-not-carried-forward',
        },
      },
    })),
    'assets/idle.webp': idleBytes,
    'assets/happy.webp': happyBytes,
    'thumbnails/preview.webp': createWebpBytes(),
  });
}

function createV2PackageArchive() {
  const idleBytes = createWebpBytes();
  const restBytes = createWebpBytes(2, 2);
  const material = (id, assetId) => ({ id, assetRef: { type: 'package', assetId }, enabled: true });
  const group = (id, stateGroupId, slotRef, materials, name, description = '') => ({
    id,
    source: id === 'idle' ? 'system' : 'imported',
    lifecycle: { state: 'active' },
    display: { name, ...(description ? { description } : {}) },
    behavior: {
      stateGroupId,
      trigger: { triggerRef: null },
      motion: { selectedAppliedActionId: id === 'idle' ? null : 'user/slow-loop' },
      duration: { type: 'fixed', durationMs: id === 'idle' ? 5000 : 8200 },
      returnTarget: { type: 'idle' },
    },
    visual: { slotRef, materialPool: { coverMaterialId: materials[0]?.id, materials } },
  });
  return zipSync({
    'manifest.json': strToU8(JSON.stringify({
      format: 'zpet', version: 2,
      metadata: { id: 'v2-test', name: 'V2 Test Pet', author: 'Author', version: '1.1.4', description: 'Preserve this package.' },
      suite: {
        name: 'V2 Test Pet', schedulerConfig: { freeActivityDelayMs: 22000, freeActivityDelayJitterMs: 1300 },
        actionTemplatePlaybackVersion: 2,
        appearanceRefs: { idle: { type: 'package', assetId: 'idle' }, 'rest-phone': { type: 'package', assetId: 'phone' } },
        actionGroups: { version: 2, groups: [
          group('idle', 'idle', 'idle', [material('mat-idle', 'idle')], 'Idle'),
          group('rest-phone', 'free-activity', 'rest-phone', [material('mat-phone', 'phone')], '梳理毛发', '小猫整理自己的毛发。'),
        ] },
        actionTemplates: [{ schemaVersion: 1, id: 'user/slow-loop', display: { label: '慢动作', description: 'A custom template description.' }, baseSlot: 'rest-phone', motion: { effectPresets: ['micro-tilt'], playbackType: 'loop', motionCycleMs: 2400 } }],
        actionRoutes: { version: 1, routes: [{ id: 'route:scheduler.free-activity', trigger: { token: 'scheduler.free-activity' }, selection: { type: 'pool', actionGroupIds: ['rest-phone'], policy: 'shuffle-bag', avoidImmediateRepeat: true }, completion: { type: 'return', target: 'idle' } }] },
        galleryItems: [{ id: 'gallery-phone', name: '梳理样本', originalImageName: 'phone.webp', userImageName: '', assetRef: { type: 'package', assetId: 'phone' } }],
        aiPersona: { identity: { name: 'Test pet' } },
      },
      assets: {
        idle: { path: 'assets/idle.webp', mime: 'image/webp', size: idleBytes.byteLength },
        phone: { path: 'assets/phone.webp', mime: 'image/webp', size: restBytes.byteLength },
      },
    })),
    'assets/idle.webp': idleBytes,
    'assets/phone.webp': restBytes,
  });
}

function decodeManifest(bytes) {
  return JSON.parse(new TextDecoder().decode(bytes));
}

function editArchiveManifest(bytes, edit) {
  const entries = unzipSync(bytes);
  const manifest = decodeManifest(entries['manifest.json']);
  edit(manifest);
  entries['manifest.json'] = strToU8(JSON.stringify(manifest));
  return zipSync(entries);
}

function expectCanonicalV2Manifest(manifest) {
  expect(manifest.format).toBe('zpet');
  expect(manifest.version).toBe(3);
  expect(manifest.metadata).toMatchObject({
    id: 'legacy-pet',
    name: 'Legacy Pet',
    author: '',
    version: '2.0.0',
    description: '',
  });
  expect(manifest.suite.name).toBe('Legacy Pet');
  expect(manifest.suite.actionGroups.version).toBe(2);
  expect(Array.isArray(manifest.suite.actionGroups.groups)).toBe(true);
  expect(manifest.suite.actionRoutes.version).toBe(1);
  expect(manifest.suite.actionRoutes.routes.length).toBeGreaterThan(0);
  for (const route of manifest.suite.actionRoutes.routes) {
    expect(typeof route.id).toBe('string');
    expect(typeof route.trigger.token).toBe('string');
    expect(['single', 'pool']).toContain(route.selection.type);
    expect(route.completion).toEqual({ type: 'return', target: expect.stringMatching(/^(idle|previous)$/) });
  }
  expect(Object.values(manifest.assets)).toEqual([
    {
      path: 'assets/idle.webp',
      mime: 'image/webp',
      size: createWebpBytes().byteLength,
    },
    {
      path: 'assets/happy.webp',
      mime: 'image/webp',
      size: createWebpBytes(2, 2).byteLength,
    },
  ]);
  expect(JSON.stringify(manifest)).not.toContain('sha256');
  expect(JSON.stringify(manifest)).not.toContain('triggerBindings');
  expect(JSON.stringify(manifest)).not.toContain('createdActionGroups');
}

describe('convert-legacy-zpet ops script', () => {
  it('uses the canonical package capacity and manifest limits', () => {
    expect(LEGACY_ZPET_CONVERSION_LIMITS).toMatchObject({
      manifestMaxBytes: ZPET_PACKAGE_LIMITS.manifestMaxBytes,
      assetMaxBytes: ZPET_PACKAGE_LIMITS.assetMaxBytes,
      totalAssetMaxBytes: ZPET_PACKAGE_LIMITS.totalAssetMaxBytes,
      archiveMaxBytes: ZPET_PACKAGE_LIMITS.archiveMaxBytes,
      assetMaxCount: ZPET_PACKAGE_LIMITS.assetMaxCount,
    });
    const entries = unzipSync(createLegacyArchive());
    const manifestBytes = entries['manifest.json'];
    const atLimit = new Uint8Array(ZPET_PACKAGE_LIMITS.manifestMaxBytes).fill(32);
    atLimit.set(manifestBytes);
    entries['manifest.json'] = atLimit;
    expect(convertLegacyZpetArchive(zipSync(entries)).manifest.version).toBe(3);
  });

  it('materializes each old implicit motion before neutralizing slots without altering authored fields or asset bytes', () => {
    const sourceBytes = editArchiveManifest(createV2PackageArchive(), (manifest) => {
      const originalGroup = manifest.suite.actionGroups.groups[1];
      manifest.suite.actionGroups.groups.splice(1, 1, ...Object.keys(LEGACY_FREE_ACTIVITY_DEFAULT_ACTION_IDS).map((slot, index) => ({
        ...structuredClone(originalGroup),
        id: `authored-${index}`,
        display: { name: '相同作者名称', description: `作者说明 ${index}` },
        behavior: { ...originalGroup.behavior, motion: { selectedAppliedActionId: null } },
        visual: { ...originalGroup.visual, slotRef: slot },
      })));
      manifest.suite.actionRoutes.routes[0].selection.actionGroupIds = manifest.suite.actionGroups.groups.slice(1).map((group) => group.id);
      manifest.suite.provenance = { authorProject: 'keep-exactly', componentVersion: '0.1.0' };
      manifest.suite.aiPersona = { identity: { name: '作者人格' }, lore: [{ id: 'lore-1', text: '作者 lore 正文' }] };
    });
    const source = decodeManifest(unzipSync(sourceBytes)['manifest.json']);
    const converted = convertLegacyZpetArchive(sourceBytes);
    const output = converted.manifest;
    const expected = structuredClone(source);
    expected.version = 3;
    expected.suite.actionTemplates[0].baseSlot = 'free-activity';
    expected.suite.appearanceRefs['free-activity'] = expected.suite.appearanceRefs['rest-phone'];
    delete expected.suite.appearanceRefs['rest-phone'];
    for (const group of expected.suite.actionGroups.groups.slice(1)) {
      group.behavior.motion.selectedAppliedActionId = LEGACY_FREE_ACTIVITY_DEFAULT_ACTION_IDS[group.visual.slotRef];
      group.visual.slotRef = 'free-activity';
    }
    expect(output).toEqual(expected);
    for (const path of Object.keys(unzipSync(sourceBytes)).filter((path) => path.startsWith('assets/'))) {
      expect(unzipSync(converted.bytes)[path]).toEqual(unzipSync(sourceBytes)[path]);
    }
    expect(converted.report.changes).toContainEqual({ path: 'suite.actionGroups.groups.3.behavior.motion.selectedAppliedActionId', before: null, after: 'sleepy-float' });
    expect(converted.report.derived.notes.join(' ')).not.toContain('regenerated');
  });

  it('preserves uncertain legacy-looking author names and reports manual naming instead of guessing system provenance', () => {
    const bytes = editArchiveManifest(createV2PackageArchive(), (manifest) => {
      manifest.suite.actionGroups.groups[1].display.name = '手机动作组';
    });
    const result = convertLegacyZpetArchive(bytes);
    expect(result.manifest.suite.actionGroups.groups[1].display.name).toBe('手机动作组');
    expect(result.report.warnings.join(' ')).toContain('author/system-default origin is unproven');
  });

  it('reads v1 materials and duration from the old slot before neutralizing references', async () => {
    const bytes = createLegacyArchive({
      restConfig: { restDurationMs: 9300 },
      appearanceRefs: { idle: { type: 'package', assetId: 'idle' }, 'rest-popsicle': { type: 'package', assetId: 'happy' } },
      createdActionGroups: [{ id: 'cat-stretch', stateGroupId: 'free-activity', visualSlot: 'rest-popsicle', name: '伸懒腰', description: '作者描述' }],
    });
    const result = convertLegacyZpetArchive(bytes);
    const group = result.manifest.suite.actionGroups.groups.find((group) => group.id === 'cat-stretch');
    expect(group).toMatchObject({
      display: { name: '伸懒腰', description: '作者描述' },
      behavior: { duration: { durationMs: 9300 }, motion: { selectedAppliedActionId: 'sleepy-float' } },
      visual: { slotRef: 'free-activity', materialPool: { materials: [{ assetRef: { type: 'package', assetId: 'happy' } }] } },
    });
    expect(result.manifest.suite.appearanceRefs).toEqual({ idle: { type: 'package', assetId: 'idle' }, 'free-activity': { type: 'package', assetId: 'happy' } });
    expect(await parsePetSuitePackageArchive(result.bytes)).not.toBeNull();
  });

  it('rejects invalid output at the canonical boundary before writing any package', () => {
    const bytes = editArchiveManifest(createV2PackageArchive(), (manifest) => {
      manifest.suite.actionGroups.groups[1].visual.materialPool.materials[0].assetRef.assetId = 'missing';
    });
    expect(() => convertLegacyZpetArchive(bytes)).toThrow('failed canonical validation');
    const directory = mkdtempSync(join(tmpdir(), 'zpet-convert-invalid-'));
    const input = join(directory, 'original.zpet');
    const output = join(directory, 'existing.zpet');
    writeFileSync(input, bytes);
    writeFileSync(output, 'preserve original output');
    expect(() => execFileSync('node', ['ops/convert-legacy-zpet.mjs', input, '--output', output, '--force'], { cwd: REPO_ROOT, stdio: 'pipe' })).toThrow();
    expect(readFileSync(input)).toEqual(Buffer.from(bytes));
    expect(readFileSync(output, 'utf8')).toBe('preserve original output');
  });

  it('makes dry-run fully read-only while listing changed fields', () => {
    const directory = mkdtempSync(join(tmpdir(), 'zpet-convert-dry-run-'));
    const input = join(directory, 'original.zpet');
    const output = join(directory, 'converted.zpet');
    const report = join(directory, 'report.json');
    const bytes = createV2PackageArchive();
    writeFileSync(input, bytes);
    const stdout = execFileSync('node', ['ops/convert-legacy-zpet.mjs', input, '--output', output, '--report', report, '--dry-run'], { cwd: REPO_ROOT, encoding: 'utf8' });
    expect(stdout).toContain('change: suite.actionGroups.groups.1.visual.slotRef');
    expect(readdirSync(directory)).toEqual(['original.zpet']);
    expect(readFileSync(input)).toEqual(Buffer.from(bytes));
  });

  it('refuses input aliases and reports that would overwrite package inputs, even with force', () => {
    const directory = mkdtempSync(join(tmpdir(), 'zpet-convert-protected-'));
    const input = join(directory, 'original.zpet');
    const alias = join(directory, 'alias.zpet');
    const bytes = createV2PackageArchive();
    writeFileSync(input, bytes);
    // The alias lives under a directory link so Windows can exercise the
    // resolved-path guard without requiring file-symlink privileges.
    createDirectoryLink(directory, alias);
    const aliasFile = join(alias, 'original.zpet');
    for (const args of [
      ['--output', input],
      ['--output', aliasFile],
      ['--report', input],
      ['--output-format', 'directory', '--output', directory],
    ]) {
      expect(() => execFileSync('node', ['ops/convert-legacy-zpet.mjs', input, ...args, '--force'], { cwd: REPO_ROOT, stdio: 'pipe' })).toThrow();
      expect(readFileSync(input)).toEqual(Buffer.from(bytes));
    }
    expect(readdirSync(directory).sort()).toEqual(['alias.zpet', 'original.zpet']);
  });

  it('keeps an existing directory intact when conversion fails before replacement', () => {
    const directory = mkdtempSync(join(tmpdir(), 'zpet-convert-directory-'));
    const input = join(directory, 'original.zpet');
    const output = join(directory, 'authoring');
    const bytes = editArchiveManifest(createV2PackageArchive(), (manifest) => { manifest.version = 99; });
    writeFileSync(input, bytes);
    mkdirSync(output);
    writeFileSync(join(output, 'keep.txt'), 'author source');
    expect(() => execFileSync('node', ['ops/convert-legacy-zpet.mjs', input, '--output-format', 'directory', '--output', output, '--force'], { cwd: REPO_ROOT, stdio: 'pipe' })).toThrow();
    expect(readFileSync(join(output, 'keep.txt'), 'utf8')).toBe('author source');
    expect(readFileSync(input)).toEqual(Buffer.from(bytes));
  });

  it('upgrades canonical v2 to v3 while preserving identities, authored copy, templates, routes and materials', async () => {
    const converted = convertLegacyZpetArchive(createV2PackageArchive());
    const manifest = decodeManifest(unzipSync(converted.bytes)['manifest.json']);
    expect(manifest.version).toBe(3);
    expect(manifest.metadata).toMatchObject({ id: 'v2-test', author: 'Author', version: '1.1.4' });
    expect(manifest.suite.actionGroups.groups.map((group) => group.id)).toEqual(['idle', 'rest-phone']);
    expect(manifest.suite.actionGroups.groups[1]).toMatchObject({
      id: 'rest-phone',
      display: { name: '梳理毛发', description: '小猫整理自己的毛发。' },
      behavior: { motion: { selectedAppliedActionId: 'user/slow-loop' }, duration: { durationMs: 8200 } },
      visual: { slotRef: 'free-activity', materialPool: { materials: [{ id: 'mat-phone', assetRef: { type: 'package', assetId: 'phone' } }] } },
    });
    expect(manifest.suite.actionTemplates[0]).toMatchObject({ id: 'user/slow-loop', baseSlot: 'free-activity' });
    expect(manifest.suite.actionRoutes.routes[0].selection.actionGroupIds).toEqual(['rest-phone']);
    expect(manifest.suite.appearanceRefs).toEqual({ idle: { type: 'package', assetId: 'idle' }, 'free-activity': { type: 'package', assetId: 'phone' } });
    expect(converted.report.inputFormat).toBe('zpet v2');
    expect(await parsePetSuitePackageArchive(converted.bytes)).not.toBeNull();
  });

  it('converts legacy z-pet-suite packages to canonical zpet v3 archives accepted by package validation', async () => {
    const result = convertLegacyZpetArchive(createLegacyArchive(), { inputPath: '/tmp/Legacy.zpet' });
    const entries = unzipSync(result.bytes);
    const parsedBundle = await parsePetSuitePackageArchive(result.bytes);

    expect(Object.keys(entries).sort()).toEqual([
      'assets/happy.webp',
      'assets/idle.webp',
      'manifest.json',
      'thumbnails/preview.webp',
    ]);
    expectCanonicalV2Manifest(decodeManifest(entries['manifest.json']));
    expect(decodeManifest(entries['manifest.json'])).toEqual(result.manifest);
    expect(parsedBundle?.assets.idle.bytes).toEqual(createWebpBytes());
    expect(parsedBundle?.assets.happy.bytes).toEqual(createWebpBytes(2, 2));
    expect(parsedBundle?.preview?.path).toBe('thumbnails/preview.webp');
    expect(result.summary.packageName).toBe('Legacy Pet');
    expect(result.summary.assetCount).toBe(2);
    expect(result.summary.galleryItemCount).toBe(2);
    expect(result.summary.actionGroupCount).toBeGreaterThan(0);
    expect(result.summary.routeCount).toBeGreaterThan(0);
    expect(result.summary.hasPreview).toBe(true);
    expect(result.report.inputFormat).toBe('z-pet-suite v1');
    expect(Array.isArray(result.report.warnings)).toBe(true);
  });

  it('converts zpet v1 packages to canonical v3 archives', async () => {
    const result = convertLegacyZpetArchive(createLegacyArchive({}, { format: 'zpet' }), {
      inputPath: '/tmp/LegacyV1.zpet',
    });
    const parsedBundle = await parsePetSuitePackageArchive(result.bytes);

    expectCanonicalV2Manifest(result.manifest);
    expect(parsedBundle?.manifest.version).toBe(3);
    expect(result.report.inputFormat).toBe('zpet v1');
  });

  it('maps legacy state groups and keeps multi-trigger groups as separate routes', () => {
    const result = convertLegacyZpetArchiveToDirectoryEntries(
      createLegacyArchive({
        triggerBindings: {
          'pet-click.body': 'happy-action',
          'ai.expression.shy': 'happy-action',
        },
      }),
      { inputPath: '/tmp/Legacy.zpet' },
    );

    const routesByToken = new Map(
      result.manifest.suite.actionRoutes.routes.map((route) => [route.trigger.token, route]),
    );
    expect(routesByToken.get('pet-click.body')).toMatchObject({
      selection: { type: 'single', actionGroupId: 'happy-action' },
      completion: { type: 'return', target: 'previous' },
    });
    expect(routesByToken.get('ai.expression.shy')).toMatchObject({
      selection: { type: 'single', actionGroupId: 'happy-action' },
    });
    // legacy 'feedback' state group id is renamed to the canonical
    // 'user-feedback' state group with a previous-mode return target
    const happyGroup = result.manifest.suite.actionGroups.groups.find(
      (group) => group.id === 'happy-action',
    );
    expect(happyGroup?.behavior.stateGroupId).toBe('user-feedback');
    expect(happyGroup?.behavior.returnTarget).toEqual({ type: 'previous' });
    expect(result.report.warnings).toContain(
      'action group "happy-action" is bound by 2 triggers (pet-click.body, ai.expression.shy); v3 routes preserve every entry, which v1 packages could only represent for the first token.',
    );
  });

  it('warns about dangling trigger bindings instead of inventing routes', () => {
    const result = convertLegacyZpetArchiveToDirectoryEntries(
      createLegacyArchive({
        triggerBindings: {
          'context-menu.feedback': 'missing-feedback-group',
        },
      }),
      { inputPath: '/tmp/Legacy.zpet' },
    );

    const tokens = result.manifest.suite.actionRoutes.routes.map((route) => route.trigger.token);
    expect(tokens).not.toContain('context-menu.feedback');
    expect(result.report.warnings).toContain(
      'trigger "context-menu.feedback" is bound to action group "missing-feedback-group" which is missing or removed; the route was dropped.',
    );
  });

  it('warns about empty material pools for custom groups and keeps them importable', () => {
    const result = convertLegacyZpetArchiveToDirectoryEntries(
      createLegacyArchive({
        createdActionGroups: [
          {
            id: 'user-bare-group',
            stateGroupId: 'free-activity',
            visualSlot: 'rest-looking',
            durationMs: 4000,
            selectedAppliedActionId: null,
          },
        ],
      }),
      { inputPath: '/tmp/Legacy.zpet' },
    );

    const bareGroup = result.manifest.suite.actionGroups.groups.find(
      (group) => group.id === 'user-bare-group',
    );
    expect(bareGroup?.visual.materialPool).toEqual({ materials: [] });
    expect(result.report.warnings).toContain(
      'action group "user-bare-group" has no package material (no asset ref, material pool or appearance slot); it was converted with an empty material pool.',
    );
  });

  it('keeps built-in groups on explicit system default materials instead of empty pools', () => {
    const result = convertLegacyZpetArchiveToDirectoryEntries(createLegacyArchive(), {
      inputPath: '/tmp/Legacy.zpet',
    });

    const workingGroup = result.manifest.suite.actionGroups.groups.find(
      (group) => group.id === 'working',
    );
    expect(workingGroup?.visual.materialPool.materials).toEqual([
      expect.objectContaining({
        assetRef: { type: 'system', assetId: 'default-pet/working' },
        enabled: true,
      }),
    ]);
  });

  it('refuses already-converted v3 packages (idempotent boundary)', () => {
    const converted = convertLegacyZpetArchive(createLegacyArchive(), { inputPath: '/tmp/Legacy.zpet' });

    expect(() =>
      convertLegacyZpetArchive(converted.bytes, { inputPath: '/tmp/Legacy.v2.zpet' }),
    ).toThrow('Archive is already zpet v3; no legacy conversion is needed.');
  });

  it('produces byte-identical output when converting the same input twice', () => {
    const first = convertLegacyZpetArchive(createLegacyArchive(), { inputPath: '/tmp/Legacy.zpet' });
    const second = convertLegacyZpetArchive(createLegacyArchive(), { inputPath: '/tmp/Legacy.zpet' });

    expect(second.bytes).toEqual(first.bytes);
    expect(second.report).toEqual(first.report);
  });

  it('writes a machine-readable conversion report from the CLI', () => {
    const tempDirectory = mkdtempSync(join(tmpdir(), 'zpet-legacy-convert-'));
    const inputPath = join(tempDirectory, 'Legacy.zpet');
    const outputPath = join(tempDirectory, 'Legacy.v2.zpet');
    const reportPath = join(tempDirectory, 'Legacy.report.json');
    writeFileSync(inputPath, createLegacyArchive({
      triggerBindings: { 'context-menu.feedback': 'missing-feedback-group' },
    }));

    execFileSync('node', [
      'ops/convert-legacy-zpet.mjs',
      inputPath,
      '--output',
      outputPath,
      '--report',
      reportPath,
    ], { cwd: REPO_ROOT });

    const report = JSON.parse(readFileSync(reportPath, 'utf8'));
    expect(report.inputFormat).toBe('z-pet-suite v1');
    expect(report.outputVersion).toBe(3);
    expect(report.warnings).toContain(
      'trigger "context-menu.feedback" is bound to action group "missing-feedback-group" which is missing or removed; the route was dropped.',
    );
    expect(report.summary.routeCount).toBeGreaterThan(0);
    expect(existsSync(outputPath)).toBe(true);
  });

  it('writes zpet, zip, and directory carriers from the output-format CLI option', async () => {
    const tempDirectory = mkdtempSync(join(tmpdir(), 'zpet-legacy-convert-'));
    const inputPath = join(tempDirectory, 'Legacy.zpet');
    const zpetPath = join(tempDirectory, 'Legacy.v2.zpet');
    const zipPath = join(tempDirectory, 'Legacy.v2.zip');
    const directoryPath = join(tempDirectory, 'LegacyPet');
    writeFileSync(inputPath, createLegacyArchive());

    execFileSync('node', [
      'ops/convert-legacy-zpet.mjs',
      inputPath,
      '--output-format',
      'zpet',
      '--output',
      zpetPath,
    ], { cwd: REPO_ROOT });
    execFileSync('node', [
      'ops/convert-legacy-zpet.mjs',
      inputPath,
      '--output-format',
      'zip',
      '--output',
      zipPath,
    ], { cwd: REPO_ROOT });
    execFileSync('node', [
      'ops/convert-legacy-zpet.mjs',
      inputPath,
      '--output-format',
      'directory',
      '--output',
      directoryPath,
    ], { cwd: REPO_ROOT });

    const parsedZpet = await parsePetSuitePackageArchive(readFileSync(zpetPath));
    const parsedZip = await parsePetSuitePackageArchive(readFileSync(zipPath));
    const directoryEntries = {
      'manifest.json': readFileSync(join(directoryPath, 'manifest.json')),
      'assets/idle.webp': readFileSync(join(directoryPath, 'assets/idle.webp')),
      'assets/happy.webp': readFileSync(join(directoryPath, 'assets/happy.webp')),
      'thumbnails/preview.webp': readFileSync(join(directoryPath, 'thumbnails/preview.webp')),
    };
    const directoryBundle = createPetSuitePackageBundleFromEntries(directoryEntries);

    expect(parsedZpet?.manifest).toEqual(parsedZip?.manifest);
    expect(directoryBundle?.manifest).toEqual(parsedZpet?.manifest);
    expect(existsSync(zpetPath)).toBe(true);
    expect(existsSync(zipPath)).toBe(true);
    expect(statSync(directoryPath).isDirectory()).toBe(true);
    expectCanonicalV2Manifest(parsedZpet?.manifest);
  });
});
