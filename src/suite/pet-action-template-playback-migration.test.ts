import { describe, expect, it } from 'vitest';
import './pet-single-page-clips.test-setup';
import { adaptAppliedPetActionForMode } from '../runtime/pet-applied-actions';
import type { PetActionTemplateDefinitionV1 } from '../runtime/pet-action-template-registry';
import { resolveAppliedActionLivePlaybackMode } from '../runtime/pet-motion-lifecycle';
import { sanitizePetPreferences } from '../state/pet-preferences-migration';
import { createBlankSuite, cloneSuite } from '../state/pet-preferences-service-state';
import { createPortableSuite } from './pet-suite-portable';
import { parseStoredPetPreferencesCandidate, createStoredPetPreferencesValue } from '../state/pet-preferences-storage';
import { createBuiltinPetSuite } from '../state/pet-system-suite-template';
import type { PetSuite } from '../state/pet-preferences-types';
import { parsePetSuitePackageArchive } from './pet-suite-package-archive';
import { exportActivePetSuitePackageArchive, importPetSuitePackageBundleWithResult } from '../state/pet-preferences-package-io';
import { sanitizePetSuitePackageManifest } from './pet-suite-package-manifest';
import { migratePetSuiteActionTemplatePlayback } from './pet-action-template-playback-migration';

const CUSTOM_ONCE: PetActionTemplateDefinitionV1 = {
  schemaVersion: 1,
  id: 'user/slow-once',
  display: { label: 'Slow once', englishName: 'Slow once', description: 'Custom entry motion' },
  baseSlot: 'idle',
  motion: { effectPresets: ['micro-tilt', 'alert-pop'], playbackType: 'once', motionCycleMs: 3400, timingPolicy: 'uniform' },
};

function createLegacySuite(selection: string | null = null): PetSuite {
  const { actionTemplatePlaybackVersion: _version, ...suite } = createBuiltinPetSuite();
  return {
    ...suite,
    id: 'user-pet',
    provenance: { type: 'user' },
    actionTemplates: [CUSTOM_ONCE],
    actionGroupsV2: {
      ...suite.actionGroupsV2!,
      groups: suite.actionGroupsV2!.groups.map((group) => group.visual.slotRef === 'feedback-head-pat'
        ? { ...group, behavior: { ...group.behavior, motion: { selectedAppliedActionId: selection } } }
        : group),
    },
  };
}

function sanitizeSuite(suite: PetSuite) {
  return sanitizePetPreferences({ suiteLibrary: { activeSuiteId: suite.id, suites: [suite] } });
}

function headSelection(suite: PetSuite): string | null {
  return suite.actionGroupsV2?.groups.find((group) => group.visual.slotRef === 'feedback-head-pat')?.behavior.motion.selectedAppliedActionId
    ?? suite.actionGroups?.find((group) => group.visualSlot === 'feedback-head-pat')?.selectedAppliedActionId
    ?? null;
}

describe('explicit action template playback migration', () => {
	it.each([
		[null, 'happy-sway'],
		['peek-out', 'happy-sway'],
	] as const)('keeps the old head-pat %s motion through %s', (before, after) => {
    const migrated = migratePetSuiteActionTemplatePlayback(createLegacySuite(before));
    expect(headSelection(migrated)).toBe(after);
    expect(migrated.actionTemplates).toEqual([CUSTOM_ONCE]);
    expect(resolveAppliedActionLivePlaybackMode(adaptAppliedPetActionForMode(after, 'feedback-head-pat'))).toBe('loop');
    expect(migrated.actionTemplatePlaybackVersion).toBe(2);
    expect(migrated.actionGroupsV2?.groups.find((group) => group.visual.slotRef === 'expression-crying')?.behavior.motion.selectedAppliedActionId).toBeNull();
  });

	it.each(['notice-pop', 'double-take', 'expression-crying-pop'] as const)('preserves retired builtin %s as an invalid explicit selection', (retiredId) => {
		const migrated = migratePetSuiteActionTemplatePlayback(createLegacySuite(retiredId));
		expect(headSelection(migrated)).toBe(retiredId);
		expect(migrated.actionTemplates).toEqual([CUSTOM_ONCE]);
		expect(adaptAppliedPetActionForMode(retiredId, 'feedback-head-pat')).toBeNull();
		expect(migrated.actionTemplatePlaybackVersion).toBe(2);
	});

  it('preserves a custom old loop without changing the template used in another group', () => {
    const suite = createLegacySuite(CUSTOM_ONCE.id);
    suite.actionGroupsV2!.groups.find((group) => group.visual.slotRef === 'expression-crying')!.behavior.motion.selectedAppliedActionId = CUSTOM_ONCE.id;
    const migrated = migratePetSuiteActionTemplatePlayback(suite);
    const copy = migrated.actionTemplates!.find((template) => template.id === headSelection(migrated))!;
    expect(copy.motion).toEqual({ ...CUSTOM_ONCE.motion, playbackType: 'loop' });
    expect(copy.display).toEqual({ ...CUSTOM_ONCE.display, label: 'Slow once（循环）' });
    expect(migrated.actionTemplates).toContainEqual(CUSTOM_ONCE);
    expect(migrated.actionGroupsV2!.groups.find((group) => group.visual.slotRef === 'expression-crying')!.behavior.motion.selectedAppliedActionId).toBe(CUSTOM_ONCE.id);
    expect(migratePetSuiteActionTemplatePlayback(migrated)).toBe(migrated);
    expect(sanitizeSuite(migrated).suiteLibrary.suites[1].actionTemplates).toEqual(migrated.actionTemplates);
  });

  it('allocates a stable loop copy without overwriting a colliding user template', () => {
    const suite = createLegacySuite(CUSTOM_ONCE.id);
    const collision = { ...CUSTOM_ONCE, id: `user/legacy-head-pat-loop/${CUSTOM_ONCE.id}` };
    suite.actionTemplates!.push(collision);
    const migrated = migratePetSuiteActionTemplatePlayback(suite);
    expect(headSelection(migrated)).toBe(`${collision.id}-2`);
    expect(migrated.actionTemplates).toContainEqual(collision);
    expect(sanitizeSuite(migrated).suiteLibrary.suites[1].actionTemplates).toHaveLength(3);
  });

  it('uses canonical selection over conflicting legacy mirrors and migrates removed groups', () => {
	const suite = createLegacySuite('notice-pop');
    suite.actionGroups = suite.actionGroups!.map((group) => group.visualSlot === 'feedback-head-pat'
      ? { ...group, selectedAppliedActionId: CUSTOM_ONCE.id }
      : group);
    suite.actionEditorActionGroupSettings['feedback-head-pat'] = { durationMs: 5000, selectedAppliedActionId: CUSTOM_ONCE.id };
    suite.actionGroupsV2!.groups.find((group) => group.visual.slotRef === 'feedback-head-pat')!.lifecycle.state = 'removed';
    const migrated = sanitizeSuite(suite).suiteLibrary.suites[1];
	expect(headSelection(migrated)).toBe('notice-pop');
    expect(migrated.actionGroupsV2!.groups.find((group) => group.visual.slotRef === 'feedback-head-pat')!.lifecycle.state).toBe('removed');
    expect(migrated.actionTemplates).toEqual([CUSTOM_ONCE]);
  });

  it('migrates legacy created head-pat groups while keeping loop and missing references intact', () => {
    const suite = createLegacySuite();
    delete suite.actionGroupsV2;
    suite.createdActionGroups = [{ id: 'user/head-pat', name: 'Custom head pat', stateGroupId: 'user-feedback', visualSlot: 'feedback-head-pat', durationMs: 6000, selectedAppliedActionId: CUSTOM_ONCE.id }];
    suite.actionGroups!.push({ ...suite.createdActionGroups[0], source: 'user' });
    suite.actionGroups!.find((group) => group.visualSlot === 'feedback-head-pat')!.selectedAppliedActionId = 'missing/template';
    suite.actionGroups!.push({ ...suite.actionGroups![0], id: 'user/loop', source: 'user', visualSlot: 'feedback-head-pat', selectedAppliedActionId: 'soft-breath' });
    const migrated = sanitizeSuite(suite).suiteLibrary.suites[1];
    expect(migrated.createdActionGroups.find((group) => group.id === 'user/head-pat')?.selectedAppliedActionId).toMatch(/^user\/legacy-head-pat-loop\//);
    expect(migrated.actionGroups?.find((group) => group.id === 'feedback-head-pat')?.selectedAppliedActionId).toBe('missing/template');
    expect(migrated.actionGroups?.find((group) => group.id === 'user/loop')?.selectedAppliedActionId).toBe('soft-breath');
    expect(migrated.actionTemplates).toHaveLength(2);
  });

  it('migrates legacy suite preferences and preserves current once selections after storage reload', () => {
    const legacy = sanitizePetPreferences({ suiteLibrary: { activeSuiteId: 'user-pet', suites: [{
      id: 'user-pet', actionEditorActionGroupSettings: { 'feedback-head-pat': { durationMs: 6000, selectedAppliedActionId: 'peek-out' } },
    }] } });
    expect(legacy.actionGroups?.find((group) => group.visualSlot === 'feedback-head-pat')?.selectedAppliedActionId).toBe('happy-sway');
    const current = createLegacySuite('peek-out');
    current.actionTemplatePlaybackVersion = 2;
    const normalized = sanitizeSuite(current);
    const reloaded = sanitizePetPreferences(parseStoredPetPreferencesCandidate(JSON.stringify(createStoredPetPreferencesValue(normalized)))!);
    expect(headSelection(reloaded.suiteLibrary.suites[1])).toBe('peek-out');
    expect(reloaded.actionTemplatePlaybackVersion).toBe(2);
    expect(adaptAppliedPetActionForMode('peek-out', 'feedback-head-pat')).toBeNull();
  });

  it('marks new and duplicated suites and keeps an empty canonical group catalog empty', () => {
    const preferences = sanitizePetPreferences({});
    const blank = createBlankSuite(preferences, 'Blank');
    expect(blank.actionTemplatePlaybackVersion).toBe(2);
    expect(createBuiltinPetSuite().actionTemplatePlaybackVersion).toBe(2);
    expect(cloneSuite(blank, { id: 'copy', name: 'Copy' }).actionTemplatePlaybackVersion).toBe(2);
    const suite = createLegacySuite();
    suite.actionGroupsV2 = { version: 2, groups: [] };
    const migrated = sanitizeSuite(suite).suiteLibrary.suites[1];
    expect(migrated.actionGroupsV2?.groups).toEqual([]);
    expect(migrated.actionTemplates).toEqual([CUSTOM_ONCE]);
  });

  it.each([false, true])('roundtrips migrated templates and versioned once selections through a .zpet archive (current=%s)', async (current) => {
    const suite = createLegacySuite(current ? 'peek-out' : CUSTOM_ONCE.id);
    if (current) suite.actionTemplatePlaybackVersion = 2;
    const preferences = sanitizeSuite(suite);
    const portable = createPortableSuite(preferences.suiteLibrary.suites[1]);
    expect(portable.actionTemplatePlaybackVersion).toBe(2);
    const bytes = await exportActivePetSuitePackageArchive(preferences, {
      readIndexJson: async () => null,
      readAssetBytes: async () => null,
    });
    expect(bytes).not.toBeNull();
    const bundle = (await parsePetSuitePackageArchive(bytes!))!;
    expect(bundle.manifest.suite.actionTemplatePlaybackVersion).toBe(2);
    const imported = await importPetSuitePackageBundleWithResult(preferences, bundle, {
      readIndexJson: async () => null,
      writeIndexJson: async () => {},
      writeAssetFile: async (path) => path,
      deleteAssetFile: async () => {},
      assetPathToSrc: (path) => path,
    }, { createPackageInstanceId: () => 'explicit-playback-roundtrip' });
    expect(imported.status).toBe('imported');
    if (imported.status !== 'imported') throw new Error('Expected package import');
    const result = imported.preferences.suiteLibrary.suites.find((candidate) => candidate.id === imported.importedSuiteId)!;
    expect(result.actionTemplatePlaybackVersion).toBe(2);
    expect(result.triggerBindings?.['pet-hover']).toBe('xiaoz-hover');
    expect(result.actionGroupsV2?.groups.find(({ id }) => id === 'xiaoz-hover')?.visual.materialPool)
      .toEqual(suite.actionGroupsV2?.groups.find(({ id }) => id === 'xiaoz-hover')?.visual.materialPool);
    expect(headSelection(result)).toBe(headSelection(preferences.suiteLibrary.suites[1]));
    expect(result.actionTemplates).toEqual(preferences.suiteLibrary.suites[1].actionTemplates);
  });

  it('migrates an unversioned package once and rejects an unknown playback version', async () => {
    const suite = createLegacySuite(CUSTOM_ONCE.id);
    suite.actionTemplatePlaybackVersion = 2;
    const preferences = sanitizeSuite(suite);
    const bytes = (await exportActivePetSuitePackageArchive(preferences, { readIndexJson: async () => null, readAssetBytes: async () => null }))!;
    const bundle = (await parsePetSuitePackageArchive(bytes))!;
    expect(sanitizePetSuitePackageManifest({ ...bundle.manifest, suite: { ...bundle.manifest.suite, actionTemplatePlaybackVersion: 99 } })).toBeNull();
    delete bundle.manifest.suite.actionTemplatePlaybackVersion;
    const imported = await importPetSuitePackageBundleWithResult(preferences, bundle, {
      readIndexJson: async () => null,
      writeIndexJson: async () => {},
      writeAssetFile: async (path) => path,
      deleteAssetFile: async () => {},
      assetPathToSrc: (path) => path,
    }, { createPackageInstanceId: () => 'legacy-playback-import' });
    expect(imported.status).toBe('imported');
    if (imported.status !== 'imported') throw new Error('Expected legacy package import');
    const result = imported.preferences.suiteLibrary.suites.find((candidate) => candidate.id === imported.importedSuiteId)!;
    expect(result.actionTemplatePlaybackVersion).toBe(2);
    expect(headSelection(result)).toBe(`user/legacy-head-pat-loop/${CUSTOM_ONCE.id}`);
    expect(sanitizeSuite(result).suiteLibrary.suites[1].actionTemplates).toHaveLength(2);
  });
});
