import { describe, expect, it } from 'vitest';
import { createDefaultPetPreferences } from '../state/pet-preferences-defaults';
import { sanitizePetPreferences } from '../state/pet-preferences-migration';
import { cloneSuite, getActiveSuite, setActiveSuiteInPreferences } from '../state/pet-preferences-service-state';
import { BUILT_IN_ASSET_REGISTRY } from '../asset-store/pet-asset-registry';
import { resolveClip } from '../runtime/pet-clip-resolver';
import { exportActivePetSuitePackageArchive } from '../state/pet-preferences-package-io';
import { exportActivePetSuitePackage } from '../state/pet-preferences-suite-package';
import { parsePetSuitePackageArchive } from './pet-suite-package-archive';
import { createPetRuntimeProjectionFromPreferences } from '../pet-app/runtime-projection';
import { createPetRuntimeMaterialSelector } from '../runtime/pet-runtime-material-selector';
import { createEditablePetPreferences } from '../state/editable-pet-test-fixture';
import { resolveSuiteIdleMotionStyle } from '../state/pet-builtin-idle-motion';
import { updatePetActionGroupText } from './pet-action-group-updates';

function previousUserSuite(version: 5 | 6) {
  const suite = getActiveSuite(createEditablePetPreferences());
  delete suite.actionRoutes;
  const newer = new Set(['xiaoz-butterfly']);
  if (version === 5) {
    newer.add('xiaoz-sleep');
    newer.add('xiaoz-stretch');
    delete suite.clips;
  } else {
    const { sleep, stretch, ice } = suite.clips!;
    ice.frameCount = 120;
    suite.clips = { sleep, stretch, ice };
  }
  suite.actionGroupsV2!.groups = suite.actionGroupsV2!.groups.filter(group => !newer.has(group.id));
  suite.actionGroups = suite.actionGroups!.filter(group => !newer.has(group.id));
  suite.createdActionGroups = suite.createdActionGroups.filter(group => !newer.has(group.id));
  suite.actionGroupMaterialPools = suite.actionGroupMaterialPools!.filter(pool =>
    !newer.has(pool.actionGroupId) && pool.actionGroupId !== 'feedback-head-pat');
  for (const group of suite.actionGroupsV2!.groups) {
    if (group.id === 'feedback-head-pat') delete group.visual.materialPool.materials[0].clipRef;
    if (!group.id.startsWith('rest-')) continue;
    const pool = suite.actionGroupMaterialPools.find(pool => pool.actionGroupId === group.id)!;
    for (const material of [...pool.materialRefs, ...group.visual.materialPool.materials]) {
      if (version === 5 || group.id !== 'rest-popsicle') delete material.clipRef;
      material.enabled = true;
    }
  }
  return suite;
}

describe('bundled Xiao Z and user-owned pets', () => {
  it('ships the bundled pet with vertical breathing and keeps user choices in the profile', () => {
    const preferences = createDefaultPetPreferences();
    const builtin = getActiveSuite(preferences);
    expect(builtin.idleMotionStyle).toBe('vertical');
    expect(resolveSuiteIdleMotionStyle(builtin, preferences)).toBe('vertical');
    // The official default travels with the exported package; the profile choice never does.
    const exported = exportActivePetSuitePackage(preferences);
    expect(exported.suite.idleMotionStyle).toBe('vertical');
    expect(exported).not.toHaveProperty('builtinIdleMotionOverride');

    const deviated = sanitizePetPreferences({ ...preferences, builtinIdleMotionOverride: 'sway' });
    expect(deviated.suiteLibrary.suites[0]).toEqual(builtin);
    expect(resolveSuiteIdleMotionStyle(getActiveSuite(deviated), deviated)).toBe('sway');
  });

  it('excludes pending private memory from the public package before encoding the archive', () => {
    const preferences = createDefaultPetPreferences();
    getActiveSuite(preferences).aiPersona!.memorySummary = '本机私人记忆';
    expect(exportActivePetSuitePackage(preferences).suite.aiPersona).not.toHaveProperty('memorySummary');
  });

  it('replaces stale or duplicated reserved content and ignores forged ownership', () => {
    const current = createDefaultPetPreferences();
    const builtin = getActiveSuite(current);
    const stale = {
      ...builtin, name: '旧名', provenance: { type: 'template-seeded', templateId: 'default-pet', templateVersion: 7 },
      aiPersona: { ...builtin.aiPersona, identity: { name: '旧人格' } },
      clips: {}, actionGroupsV2: { version: 2, groups: [] }, appearanceRefs: {},
    };
    const user = { ...stale, id: 'user', provenance: { type: 'builtin' } };
    const loaded = sanitizePetPreferences({
      suiteLibrary: { activeSuiteId: 'user', suites: [stale, user, stale] },
      suiteRecoverySlots: { [builtin.id]: { suite: stale, savedAt: '2026-12-30' } },
      suiteRecoveryCorruptSuiteIds: [builtin.id],
    });
    expect(loaded.suiteLibrary.suites).toHaveLength(2);
    expect(loaded.suiteLibrary.suites[0]).toEqual(builtin);
    expect(getActiveSuite(loaded)).toMatchObject({ id: 'user', name: '旧名', provenance: { type: 'user' } });
    expect(loaded.suiteRecoverySlots).toEqual({});
    expect(loaded.suiteRecoveryCorruptSuiteIds).toEqual([]);
    expect(() => cloneSuite(builtin, { id: 'copy', name: '副本' })).toThrow('suite-protected');
    expect(builtin.actionGroupsV2!.groups.find(({ id }) => id === 'xiaoz-butterfly')).toMatchObject({
      lines: [{ cues: [{ atMs: 1000, text: '喵！蝴蝶，等等我～' }, { atMs: 7334, text: '喵呜……' }] }],
      descriptions: [{ cues: [
        { atMs: 1000 }, { atMs: 3000 },
        { atMs: 7334, description: expect.not.stringContaining('委屈') },
        { atMs: 7834, description: expect.stringContaining('委屈') },
      ] }],
    });
  });

  it('isolates invalid text entries on load and refuses invalid author edits', () => {
    const suite = getActiveSuite(createEditablePetPreferences());
    const group = suite.actionGroupsV2!.groups.find(({ id }) => id === 'rest-popsicle')!;
    const [sequence] = group.lines!;
    const [stageDescriptions] = group.descriptions!;
    if (!('cues' in sequence) || !('cues' in stageDescriptions)) throw new Error('Expected timed samples');
    const overrun = { ...sequence, cues: [{ atMs: 5000, text: '片尾越界。' }] };
    const overrunDescription = { ...stageDescriptions, cues: [{ atMs: 5000, description: '片尾越界。' }] };
    expect(() => updatePetActionGroupText(suite, group.id, { lines: [overrun] })).toThrow();
    expect(() => updatePetActionGroupText(suite, group.id, { descriptions: [overrunDescription] })).toThrow();
    expect(group.lines).toEqual([sequence]);
    expect(group.descriptions).toEqual([stageDescriptions]);

    group.lines = [overrun, { ...sequence, clipId: 'look' }, sequence];
    group.descriptions = [overrunDescription, { ...stageDescriptions, materialId: 'missing' }, stageDescriptions];
    const preferences = sanitizePetPreferences({ suiteLibrary: { activeSuiteId: suite.id, suites: [suite] } });
    const loaded = getActiveSuite(preferences).actionGroupsV2!.groups.find(({ id }) => id === group.id)!;
    expect(loaded.lines).toEqual([sequence]);
    expect(loaded.descriptions).toEqual([stageDescriptions]);

    const material = group.visual.materialPool.materials[0];
    delete material.clipRef;
    const withoutBinding = sanitizePetPreferences({ suiteLibrary: { activeSuiteId: suite.id, suites: [suite] } });
    const repaired = getActiveSuite(withoutBinding).actionGroupsV2!.groups.find(({ id }) => id === group.id)!;
    expect(repaired.lines).toBeUndefined();
    expect(repaired.descriptions).toBeUndefined();
  });

  it('projects six activities and a head pat for the bundled pet and a user copy', async () => {
    const original = createDefaultPetPreferences();
    const suite = getActiveSuite(original);
    const editable = createEditablePetPreferences();
    const copy = cloneSuite(getActiveSuite(editable), { id: 'copy', name: '副本' });
    const next = setActiveSuiteInPreferences({
      ...editable, suiteLibrary: { ...editable.suiteLibrary, suites: [...editable.suiteLibrary.suites, copy] },
    }, copy.id);
    expect(suite.provenance).toEqual({ type: 'builtin' });
    const signal = new AbortController().signal;
    for (const prefs of [original, next]) {
      const projection = createPetRuntimeProjectionFromPreferences(prefs);
      const source = projection.clipSource!;
      expect(projection.triggerBindings['scheduler.free-activity']?.poolActionGroupIds).toEqual([
        'rest-phone', 'rest-tiptoe', 'rest-popsicle', 'xiaoz-sleep', 'xiaoz-stretch', 'xiaoz-butterfly',
      ]);
      const groups = projection.runtimeActionGroups;
      for (const [groupId, clipId, assetId, kind, frameCount, pageCount] of [
        ['feedback-head-pat', 'head-pat', 'default-pet/feedback-head-pat', 'idle', 60, 10],
        ['rest-phone', 'phone', 'default-pet/idle', 'flip', 240, 40],
        ['rest-tiptoe', 'look', 'default-pet/idle', 'idle', 120, 20],
        ['rest-popsicle', 'ice', 'default-pet/idle', 'flip', 120, 20],
        ['xiaoz-sleep', 'sleep', 'default-pet/idle', 'idle', 120, 20],
        ['xiaoz-stretch', 'stretch', 'default-pet/idle', 'idle', 120, 20],
        ['xiaoz-butterfly', 'butterfly', 'default-pet/idle', 'flip', 240, 40],
      ] as const) {
        const group = groups.find(item => item.id === groupId)!;
        expect(group.materialPool.enabledMaterials).toHaveLength(1);
        const [material] = group.materialPool.enabledMaterials;
        expect(material.src).toBe(BUILT_IN_ASSET_REGISTRY[assetId].src);
        expect(group.materialPool.materials.slice(1).every(item => !item.enabled && !item.clipRef)).toBe(true);
        const select = createPetRuntimeMaterialSelector(() => 0);
        const selected = select(group, material.id, 'preview')!.selection!;
        expect(selected).toMatchObject({suiteId: getActiveSuite(prefs).id, clipRef: {id: clipId, enabled: true}});
        if (selected.kind !== 'clip-candidate') throw new Error(groupId);
        if (clipId === 'head-pat') {
          expect(select(group, undefined, 'pet-click.head')!.selection).toEqual({ ...selected, source: 'pet-click.head' });
          expect(await resolveClip(source, { ...selected, source: 'automatic' }, source.revision, signal))
            .toEqual({ ok: false, reason: 'stale' });
        }
        const result = await resolveClip(source, selected, source.revision, signal);
        if (!result.ok) throw new Error(result.reason);
        expect(result.entryIdleMatch).toBe(clipId === 'ice' || clipId === 'phone' || clipId === 'butterfly');
        expect(result.description).toMatchObject({kind, frameCount, pageCount});
        expect((await result.description.readPage(pageCount - 1, signal)).size).toBeGreaterThan(0);
      }
    }
    copy.clips!.butterfly.pages.pop();
    expect(copy.clips!.butterfly.pages).toHaveLength(39);
    expect(suite.clips!.butterfly.pages).toHaveLength(40);
    const originalGroup = suite.actionGroupsV2!.groups.find(({ id }) => id === 'xiaoz-butterfly')!;
    const copiedGroup = copy.actionGroupsV2!.groups.find(({ id }) => id === originalGroup.id)!;
    expect(copiedGroup.lines).toEqual(originalGroup.lines);
    expect(copiedGroup.descriptions).toEqual(originalGroup.descriptions);
    const copiedLine = copiedGroup.lines![0];
    if (!('cues' in copiedLine)) throw new Error('Expected butterfly cues');
    copiedLine.cues[0].text = '蝴蝶飞过来了。';
    copiedLine.cues[1].revealPoints![0].atMs = 7800;
    expect(originalGroup.lines).toMatchObject([{ cues: [
      { atMs: 1000, text: '喵！蝴蝶，等等我～' },
      { atMs: 7334, revealPoints: [{ atMs: 7834 }, { atMs: 8250 }, { atMs: 8625 }] },
    ] }]);
  });

  it('reopens and exports all twenty ice pages of an existing user suite', async () => {
    const old = previousUserSuite(6);
    const loaded = sanitizePetPreferences({suiteLibrary: {activeSuiteId: old.id, suites: [old]}});
    const suite = getActiveSuite(loaded);
    expect(suite.provenance).toEqual({ type: 'user' });
    expect(suite.clips).toEqual(old.clips);
    const archive = await exportActivePetSuitePackageArchive(loaded, {
      async readIndexJson() { return null; },
      async readAssetBytes() { throw new Error('Expected only bundled pages'); },
    });
    const bundle = await parsePetSuitePackageArchive(archive!);
    expect(Object.keys(bundle!.assets)).toHaveLength(60);
    expect(bundle!.manifest.suite.clips!.ice.frameCount).toBe(120);
    expect(bundle!.manifest.suite.clips!.ice.pages).toHaveLength(20);
  });

  it.each([true, false])('preserves existing user activity pools on reload (edited: %s)', edited => {
    const old = previousUserSuite(5);
    const original = old.actionGroupsV2!.groups.find(group => group.id === 'rest-popsicle')!.visual.materialPool.materials[0];
    const originalRef = old.actionGroupMaterialPools!.find(pool => pool.actionGroupId === 'rest-popsicle')!.materialRefs[0];
    for (const material of [original, originalRef]) {
      delete material.clipRef;
      material.enabled = !edited;
    }
    const loaded = sanitizePetPreferences({suiteLibrary: {activeSuiteId: old.id, suites: [old]}});
    const projection = createPetRuntimeProjectionFromPreferences(loaded);
    expect(projection.clipSource).toBeUndefined();
    expect(projection.runtimeFreeActivityActionGroups.map(group => group.id)).toEqual(
      edited ? ['rest-phone', 'rest-tiptoe'] : ['rest-phone', 'rest-tiptoe', 'rest-popsicle'],
    );
    expect(getActiveSuite(loaded).provenance).toEqual({ type: 'user' });
    expect(getActiveSuite(loaded).clips).toBeUndefined();
    if (!edited) {
      const still = projection.runtimeFreeActivityActionGroups[2].materialPool.materials[0];
      expect(still).toMatchObject({id: original.id, enabled: true});
      expect(still.clipRef).toBeUndefined();
    }
  });
});
