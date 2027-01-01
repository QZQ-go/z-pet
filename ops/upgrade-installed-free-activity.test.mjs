import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  INSTALLED_FREE_ACTIVITY_INPUT_CONTRACT as from,
  parseInstalledUpgradeArgs,
  runInstalledFreeActivityUpgrade,
  upgradeInstalledFreeActivityEnvelope,
} from './upgrade-installed-free-activity.mjs';
import { createDirectoryLink } from './test-utils/filesystem-links.mjs';

const temporaryDirectories = [];
afterEach(() => {
  for (const path of temporaryDirectories.splice(0)) rmSync(path, { recursive: true, force: true });
});

function createGroup(id, slot, { durationMs = 5000, selectedAppliedActionId = null } = {}) {
  return {
    id, source: 'imported', lifecycle: { state: 'active' },
    display: { name: '手机动作组', description: '作者自选描述，并非系统默认名' },
    behavior: {
      stateGroupId: slot === 'idle' ? 'idle' : 'free-activity',
      trigger: { triggerRef: slot === 'idle' ? null : 'scheduler.free-activity' },
      motion: { selectedAppliedActionId }, duration: { type: 'fixed', durationMs }, returnTarget: { type: 'idle' },
    },
    visual: {
      slotRef: slot,
      materialPool: {
        coverMaterialId: `material-${id}`,
        materials: [{ id: `material-${id}`, assetRef: { type: 'user', assetId: `user:stable-${id}` }, enabled: true, label: '原图名.png', weight: 3, tags: ['作者标签'] }],
      },
    },
  };
}

function createSuite(id) {
  const groups = [createGroup('idle', 'idle'),
    createGroup('phone-id', 'rest-phone', { durationMs: 6200 }),
    createGroup('tiptoe-id', 'rest-tiptoe', { durationMs: 8100 }),
    createGroup('popsicle-id', 'rest-popsicle', { durationMs: 4300, selectedAppliedActionId: 'user/exact' }),
    createGroup('looking-id', 'rest-looking', { durationMs: 2750 })];
  const actionGroups = groups.map((group) => ({
    id: group.id, name: group.display.name, description: group.display.description,
    stateGroupId: group.behavior.stateGroupId, visualSlot: group.visual.slotRef,
    durationMs: group.behavior.duration.durationMs,
    selectedAppliedActionId: group.behavior.motion.selectedAppliedActionId,
    assetRef: group.visual.materialPool.materials[0].assetRef,
  }));
  return {
    id, name: '作者套组', importedAt: '2026-11-03T01:02:03Z',
    packageMetadata: { id: 'authored.package', name: '作者包', version: '1.2.3', author: '作者' },
    provenance: { type: 'imported', packageId: 'authored.package' },
    schedulerConfig: { freeActivityDelayMs: 28000, freeActivityDelayJitterMs: 1700 },
    restConfig: { restDurationMs: 19000 },
    appearanceRefs: Object.fromEntries(groups.map((group) => [group.visual.slotRef, group.visual.materialPool.materials[0].assetRef])),
    appearanceSources: Object.fromEntries(groups.map((group) => [group.visual.slotRef, `asset://${group.id}.png`])),
    actionGroupsV2: { version: 2, groups },
    actionGroups,
    createdActionGroups: [],
    actionEditorActionGroupSettings: { 'rest-phone': { durationMs: 6200, selectedAppliedActionId: null } },
    actionTemplatePlaybackVersion: 2,
    actionTemplates: [{ schemaVersion: 1, id: 'user/exact', display: { label: '作者模板', description: '保留' }, baseSlot: 'rest-popsicle', motion: { effectPresets: ['scale-pulse'], playbackType: 'once', motionCycleMs: 900, timingPolicy: 'uniform' }, notes: '模板说明' }],
    actionRoutes: { version: 1, routes: [{ id: 'route:scheduler.free-activity', trigger: { token: 'scheduler.free-activity' }, selection: { type: 'pool', actionGroupIds: groups.slice(1).map((group) => group.id), policy: 'shuffle-bag', avoidImmediateRepeat: true }, completion: { type: 'return', target: 'idle' } }] },
    triggerBindings: { 'scheduler.free-activity': '@pool:free-activity' },
    galleryItems: [{ id: 'gallery-stable', assetRef: { type: 'user', assetId: 'user:gallery-stable' }, name: '作者收藏', originalImageName: '原始.png', userImageName: '收藏.png', src: 'asset://gallery.png', suiteId: id }],
    aiPersona: { schemaVersion: 1, identity: { name: '猫' }, soul: { personality: '人格正文逐字保存' }, speechStyle: { tone: '保留口吻' }, memorySummary: '私人记忆不出设备' },
    knowledgeSkill: { schemaVersion: 1, kind: 'lore', text: 'lore 原文', source: '作者原始设定', spoilerPolicy: 'full' },
    avatar: { schemaVersion: 1, assetRef: { type: 'user', assetId: 'user:avatar' } },
  };
}

function createEnvelope() {
  const active = createSuite('active-suite');
  return {
    schemaVersion: 1, revision: 30, revisionWatermark: 38, updatedAt: '2026-11-03T01:02:03Z',
    receipts: [{ operationId: 'operation-preserve', mutation: { kind: 'suite-settings', fingerprint: 'keep-exactly', targetSuiteId: active.id }, committedRevision: 30, committedAt: '2026-11-03T01:02:03Z' }],
    migration: { version: 1, appliedCandidates: [{ candidateId: 'candidate-old', migrationVersion: 1, sourceCategory: 'manual-import', candidateHash: 'hash-old', appliedRevision: 11, appliedAt: '2026-11-01T01:00:00Z' }] },
    preferences: {
      ...structuredClone(active),
      suiteLibrary: { activeSuiteId: active.id, suites: [active, createSuite('retired-suite')] },
      localAppState: { petScale: 1, galleryItems: [], gallerySystemItemNames: {}, dividerPercent: 50 },
      themePreference: 'dark', performancePowerMode: 'low-power', rendererPreference: 'webview',
    },
    unrecognizedEnvelopeMetadata: { preserve: true },
  };
}

const scoped = (input) => upgradeInstalledFreeActivityEnvelope(input, { from, suiteIds: ['active-suite'] });
function filesFixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'zpet-installed-upgrade-')));
  temporaryDirectories.push(root);
  const sourceDir = join(root, 'source');
  const targetDir = join(root, 'isolated');
  mkdirSync(sourceDir); mkdirSync(targetDir);
  const input = join(sourceDir, 'preferences.json');
  writeFileSync(input, `${JSON.stringify(createEnvelope())}\n`);
  return { root, input, targetDir, output: join(targetDir, 'candidate.json'), from, suiteIds: ['active-suite'] };
}

describe('installed free-activity offline upgrade', () => {
  it('preserves identity, authorship, explicit configuration, assets and envelope history while materializing old defaults', () => {
    const input = createEnvelope();
    const before = structuredClone(input);
    const result = scoped(input);
    expect(input).toEqual(before);
    const output = result.envelope;
    const oldSuite = input.preferences.suiteLibrary.suites[0];
    const suite = output.preferences.suiteLibrary.suites[0];
    expect(output.preferences.suiteLibrary.suites[1]).toEqual(input.preferences.suiteLibrary.suites[1]);
    expect({ ...output, preferences: undefined }).toEqual({ ...input, preferences: undefined });
    expect(suite.actionGroupsV2.groups.map((group) => group.id)).toEqual(oldSuite.actionGroupsV2.groups.map((group) => group.id));
    expect(suite.actionGroupsV2.groups.slice(1).map((group) => group.visual.slotRef)).toEqual(Array(4).fill('free-activity'));
    expect(suite.actionGroupsV2.groups.slice(1).map((group) => group.behavior.motion.selectedAppliedActionId)).toEqual(['expression-angry-pop', 'expression-pop', 'user/exact', 'expression-singing-pop']);
    for (const [index, group] of suite.actionGroupsV2.groups.entries()) {
      expect(group.display).toEqual(oldSuite.actionGroupsV2.groups[index].display);
      expect(group.visual.materialPool).toEqual(oldSuite.actionGroupsV2.groups[index].visual.materialPool);
      expect(group.behavior.duration).toEqual(oldSuite.actionGroupsV2.groups[index].behavior.duration);
      expect(group.behavior.returnTarget).toEqual(oldSuite.actionGroupsV2.groups[index].behavior.returnTarget);
    }
    for (const key of ['name', 'packageMetadata', 'provenance', 'galleryItems', 'aiPersona', 'knowledgeSkill', 'avatar', 'actionRoutes', 'triggerBindings', 'restConfig', 'schedulerConfig']) expect(suite[key]).toEqual(oldSuite[key]);
    expect(suite.actionTemplates).toEqual([{ ...oldSuite.actionTemplates[0], baseSlot: 'free-activity' }]);
    expect(suite.appearanceRefs).toEqual({ idle: oldSuite.appearanceRefs.idle });
    expect(suite.actionEditorActionGroupSettings).toEqual({});
    expect(output.preferences.actionGroupsV2).toEqual(suite.actionGroupsV2);
    expect(output.preferences.actionGroups).toEqual(suite.actionGroups);
    expect(result.report).toMatchObject({ status: 'upgraded', revision: 30, excludedSuiteIds: ['retired-suite'] });
    expect(scoped(output)).toMatchObject({ envelope: output, report: { status: 'no-op' } });
  });

  it('supports a single route and empty free pool without inventing a group or changing selections', () => {
    for (const selection of [{ type: 'single', actionGroupId: 'phone-id' }, null]) {
      const input = createEnvelope();
      if (selection) {
        input.preferences.actionRoutes.routes[0].selection = selection;
        input.preferences.suiteLibrary.suites[0].actionRoutes.routes[0].selection = selection;
      } else {
        input.preferences.actionRoutes.routes = [];
        input.preferences.suiteLibrary.suites[0].actionRoutes.routes = [];
      }
      const output = scoped(input).envelope.preferences.suiteLibrary.suites[0];
      expect(output.actionRoutes).toEqual(input.preferences.actionRoutes);
      expect(output.actionGroupsV2.groups).toHaveLength(5);
    }
  });

  it('retains ambiguous legacy-looking names and all same-name groups instead of inferring system provenance', () => {
    const result = scoped(createEnvelope());
    expect(result.envelope.preferences.suiteLibrary.suites[0].actionGroupsV2.groups.every((group) => group.display.name === '手机动作组')).toBe(true);
    expect(result.report.suites[0].upgradedGroupIds).toEqual(['phone-id', 'tiptoe-id', 'popsicle-id', 'looking-id']);
  });

  it.each([
    ['schema', (input) => { input.schemaVersion = 2; }, /schemaVersion 1/],
    ['mixed slots', (input) => { input.preferences.suiteLibrary.suites[0].actionGroupsV2.groups[1].visual.slotRef = 'free-activity'; }, /mixed old and neutral/],
    ['unknown appearance slot', (input) => { input.preferences.suiteLibrary.suites[0].appearanceRefs['rest-unknown'] = { type: 'system', assetId: 'default-pet/rest-looking' }; }, /unsupported slot/],
    ['group version', (input) => { input.preferences.suiteLibrary.suites[0].actionGroupsV2.version = 3; }, /version 2/],
    ['playback version', (input) => { delete input.preferences.suiteLibrary.suites[0].actionTemplatePlaybackVersion; }, /playback version 2/],
    ['duplicate group', (input) => { input.preferences.suiteLibrary.suites[0].actionGroupsV2.groups.push(structuredClone(input.preferences.suiteLibrary.suites[0].actionGroupsV2.groups[0])); }, /validator would change or discard/],
    ['missing route group', (input) => { input.preferences.suiteLibrary.suites[0].actionRoutes.routes[0].selection.actionGroupIds.push('missing'); }, /missing group/],
    ['missing template', (input) => { input.preferences.suiteLibrary.suites[0].actionGroupsV2.groups[0].behavior.motion.selectedAppliedActionId = 'missing-template'; }, /missing template/],
    ['lost material field', (input) => { input.preferences.suiteLibrary.suites[0].actionGroupsV2.groups[0].visual.materialPool.materials[0].unsupported = 'do not discard'; }, /validator would change or discard/],
    ['duration conflict', (input) => { input.preferences.suiteLibrary.suites[0].actionEditorActionGroupSettings['rest-phone'].durationMs = 12345; }, /settings conflict/],
    ['missing canonical duration', (input) => { delete input.preferences.suiteLibrary.suites[0].actionGroupsV2.groups[1].behavior.duration; }, /missing explicit duration/],
    ['stale active projection', (input) => { input.preferences.actionGroups[1].name = 'a different suite'; }, /active projection/],
    ['unique user image', (input) => { input.preferences.suiteLibrary.suites[0].appearanceRefs['rest-phone'] = { type: 'user', assetId: 'user:unique' }; }, /unique user asset/],
  ])('rejects %s without changing the input', (_name, mutate, message) => {
    const input = createEnvelope(); mutate(input);
    const before = structuredClone(input);
    expect(() => scoped(input)).toThrow(message);
    expect(input).toEqual(before);
  });

  it('rejects partially upgraded projections and unknown bundled-only images', () => {
    const neutral = scoped(createEnvelope()).envelope;
    neutral.preferences.suiteLibrary.suites[0].appearanceRefs['rest-looking'] = { type: 'system', assetId: 'default-pet/rest-looking' };
    expect(() => scoped(neutral)).toThrow('mixed old projections');
    const unknown = createEnvelope();
    unknown.preferences.suiteLibrary.suites[0].appearanceRefs['rest-looking'] = { type: 'system', assetId: 'missing-bundled' };
    expect(() => scoped(unknown)).toThrow('unknown bundled asset');
  });

  it.each(['aiPersona', 'knowledgeSkill'])('rejects authored %s content that current app read-back would discard', (key) => {
    const input = createEnvelope();
    input.preferences.suiteLibrary.suites[0][key].unrecognizedAuthored = 'Must not be silently discarded';
    const before = structuredClone(input);
    expect(() => scoped(input)).toThrow(`${key}: current validator would change or discard`);
    expect(input).toEqual(before);
    const topLevel = createEnvelope();
    topLevel.preferences[key].unrecognizedAuthored = 'Active projection must also be readable';
    expect(() => scoped(topLevel)).toThrow(`preferences.${key}: current validator would change or discard`);
  });

  it('requires an explicit unique known suite scope and input contract', () => {
    const input = createEnvelope();
    for (const options of [{}, { from }, { from: 'auto', suiteIds: ['active-suite'] }, { from, suiteIds: ['missing'] }, { from, suiteIds: ['active-suite', 'active-suite'] }]) expect(() => upgradeInstalledFreeActivityEnvelope(input, options)).toThrow();
    expect(parseInstalledUpgradeArgs(['--input', 'a', '--from', from, '--suite', 'first', '--suite', 'second'])).toEqual({ input: 'a', from, suiteIds: ['first', 'second'] });
    expect(() => parseInstalledUpgradeArgs(['--apply'])).toThrow('Unknown option');
  });

  it('performs default dry-run without creating files and writes a read-back verified isolated candidate only when requested', () => {
    const options = filesFixture();
    const original = readFileSync(options.input);
    const dry = runInstalledFreeActivityUpgrade({ ...options, output: undefined });
    expect(dry.report).toMatchObject({ status: 'upgraded', written: false });
    expect(readdirSync(options.targetDir)).toEqual([]);
    const written = runInstalledFreeActivityUpgrade(options);
    expect(written.report).toMatchObject({ written: true, inputSha256: expect.any(String), outputSha256: expect.any(String) });
    expect(JSON.parse(readFileSync(options.output, 'utf8'))).toEqual(written.envelope);
    expect(readFileSync(options.input)).toEqual(original);
    expect(() => runInstalledFreeActivityUpgrade(options)).toThrow();
    expect(JSON.parse(readFileSync(options.output, 'utf8'))).toEqual(written.envelope);
  });

  it('never overwrites input, an existing output, a store path or a symlink alias', () => {
    const options = filesFixture();
    const original = readFileSync(options.input);
    // A directory junction is available on Windows without the symlink
    // privilege. The guarded file still resolves through a symlink ancestor,
    // which is exactly what assertNoSymlink must reject.
    const aliasDir = join(options.targetDir, 'alias');
    createDirectoryLink(join(options.root, 'source'), aliasDir);
    const alias = join(aliasDir, 'preferences.json');
    for (const output of [options.input, join(options.targetDir, 'preferences.json'), join(options.targetDir, 'preferences.last-good.json'), alias]) expect(() => runInstalledFreeActivityUpgrade({ ...options, output })).toThrow();
    expect(readFileSync(options.input)).toEqual(original);
  });

  it('creates no candidate when validation fails or the selected suites are already upgraded', () => {
    const options = filesFixture();
    const corrupt = createEnvelope();
    corrupt.preferences.suiteLibrary.suites[0].actionGroupsV2.groups[1].visual.slotRef = 'unknown';
    writeFileSync(options.input, JSON.stringify(corrupt));
    expect(() => runInstalledFreeActivityUpgrade(options)).toThrow();
    expect(readdirSync(options.targetDir)).toEqual([]);
    writeFileSync(options.input, JSON.stringify(scoped(createEnvelope()).envelope));
    expect(runInstalledFreeActivityUpgrade(options).report).toMatchObject({ status: 'no-op', written: false });
    expect(readdirSync(options.targetDir)).toEqual([]);
  });

  it('retracts its own published candidate when the source changes during publication', () => {
    const options = filesFixture();
    const hook = `
      import fs from 'node:fs';
      import { syncBuiltinESMExports } from 'node:module';
      const link = fs.linkSync;
      fs.linkSync = (source, destination) => {
        link(source, destination);
        fs.appendFileSync(process.env.ZPET_UPGRADE_TEST_INPUT, ' ');
      };
      syncBuiltinESMExports();
    `;
    expect(() => execFileSync(process.execPath, [
      '--import', `data:text/javascript;base64,${Buffer.from(hook).toString('base64')}`,
      'ops/upgrade-installed-free-activity.mjs', '--input', options.input,
      '--from', from, '--suite', 'active-suite', '--output', options.output,
    ], { encoding: 'utf8', stdio: 'pipe', env: { ...process.env, ZPET_UPGRADE_TEST_INPUT: options.input } })).toThrow(/Input changed during preparation/);
    expect(readdirSync(options.targetDir)).toEqual([]);
  });

  it('prints a machine-readable dry-run receipt through the real CLI', () => {
    const options = filesFixture();
    const stdout = execFileSync(process.execPath, ['ops/upgrade-installed-free-activity.mjs', '--input', options.input, '--from', from, '--suite', 'active-suite'], { encoding: 'utf8' });
    expect(JSON.parse(stdout)).toMatchObject({ status: 'upgraded', written: false, excludedSuiteIds: ['retired-suite'] });
    expect(readdirSync(options.targetDir)).toEqual([]);
  });
});
