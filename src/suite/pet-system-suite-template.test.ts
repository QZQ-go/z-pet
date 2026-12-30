import { describe, expect, it } from 'vitest';
import { createDefaultPetPreferences } from '../state/pet-preferences-defaults';
import { sanitizePetPreferences } from '../state/pet-preferences-migration';
import { cloneSuite, getActiveSuite, resetSuiteFromTemplateInPreferences, setActiveSuiteInPreferences } from '../state/pet-preferences-service-state';
import { BUILT_IN_ASSET_REGISTRY } from '../asset-store/pet-asset-registry';
import { resolveClip } from '../runtime/pet-clip-resolver';
import { exportActivePetSuitePackageArchive } from '../state/pet-preferences-package-io';
import { parsePetSuitePackageArchive } from './pet-suite-package-archive';
import { createPetRuntimeProjectionFromPreferences } from '../pet-app/runtime-projection';
import { createPetRuntimeMaterialSelector } from '../runtime/pet-runtime-material-selector';
import { DEFAULT_SYSTEM_SUITE_TEMPLATE } from './pet-system-suite-template';
import { updatePetActionGroupText } from './pet-action-group-updates';

function previousWorkingCopy(version: 5 | 6) {
  const suite = DEFAULT_SYSTEM_SUITE_TEMPLATE.createWorkingSuite();
  suite.provenance = { type: 'template-seeded', templateId: DEFAULT_SYSTEM_SUITE_TEMPLATE.id, templateVersion: version };
  const newer = new Set(['xiaoz-butterfly']);
  if (version === 5) {
    newer.add('xiaoz-sleep');
    newer.add('xiaoz-stretch');
    delete suite.clips;
  } else {
    const { sleep, stretch, ice } = suite.clips!;
    ice.frameCount = 120;
    for (let page = 15; page < 20; page++) {
      ice.pages.push({ type: 'system', assetId: 'motion/ice/pet-' + page + '.webp' });
    }
    suite.clips = { sleep, stretch, ice };
  }
  suite.actionGroupsV2!.groups = suite.actionGroupsV2!.groups.filter(group => !newer.has(group.id));
  suite.actionGroups = suite.actionGroups!.filter(group => !newer.has(group.id));
  suite.createdActionGroups = suite.createdActionGroups.filter(group => !newer.has(group.id));
  suite.actionGroupMaterialPools = suite.actionGroupMaterialPools!.filter(pool => !newer.has(pool.actionGroupId));
  for (const group of suite.actionGroupsV2!.groups) {
    if (!group.id.startsWith('rest-')) continue;
    const pool = suite.actionGroupMaterialPools.find(pool => pool.actionGroupId === group.id)!;
    for (const material of [...pool.materialRefs, ...group.visual.materialPool.materials]) {
      if (version === 5 || group.id !== 'rest-popsicle') delete material.clipRef;
      material.enabled = true;
    }
  }
  return suite;
}

describe('working copies of 小 Z', () => {
  it('keeps a v7 working copy free of the v8 sample text until reset', () => {
    const old = DEFAULT_SYSTEM_SUITE_TEMPLATE.createWorkingSuite();
    old.provenance = { type: 'template-seeded', templateId: DEFAULT_SYSTEM_SUITE_TEMPLATE.id, templateVersion: 7 };
    for (const group of old.actionGroupsV2!.groups) {
      delete group.lines;
      delete group.descriptions;
    }
    const loaded = sanitizePetPreferences({ suiteLibrary: { activeSuiteId: old.id, suites: [old] } });
    expect(getActiveSuite(loaded).provenance).toMatchObject({ templateVersion: 7 });
    expect(getActiveSuite(loaded).actionGroupsV2!.groups.every((group) => !group.lines && !group.descriptions)).toBe(true);
    const reset = getActiveSuite(resetSuiteFromTemplateInPreferences(loaded, old.id));
    expect(reset.provenance).toMatchObject({ templateVersion: 8 });
    expect(reset.actionGroupsV2!.groups.find(({ id }) => id === 'xiaoz-butterfly')).toMatchObject({
      lines: [{ cues: [{ atMs: 1000, text: '哇，有一只蝴蝶～' }, { atMs: 8000, text: '呜呜...' }] }],
      descriptions: [{ cues: [{ atMs: 1000 }, { atMs: 3000 }, { atMs: 8000 }] }],
    });
  });

  it('isolates invalid text entries on load and refuses invalid author edits', () => {
    const suite = DEFAULT_SYSTEM_SUITE_TEMPLATE.createWorkingSuite();
    const group = suite.actionGroupsV2!.groups.find(({ id }) => id === 'rest-popsicle')!;
    const [still, sequence] = group.lines!;
    const [stillDescription, stageDescriptions] = group.descriptions!;
    if (!('cues' in sequence) || !('cues' in stageDescriptions)) throw new Error('Expected timed samples');
    const overrun = { ...sequence, cues: [{ atMs: 3750, text: '片尾越界。' }] };
    const overrunDescription = { ...stageDescriptions, cues: [{ atMs: 3750, description: '片尾越界。' }] };
    expect(() => updatePetActionGroupText(suite, group.id, { lines: [still, overrun] })).toThrow();
    expect(() => updatePetActionGroupText(suite, group.id, { descriptions: [stillDescription, overrunDescription] })).toThrow();
    expect(group.lines).toEqual([still, sequence]);
    expect(group.descriptions).toEqual([stillDescription, stageDescriptions]);

    group.lines = [overrun, still, { ...sequence, clipId: 'look' }, sequence];
    group.descriptions = [overrunDescription, stillDescription, { ...stageDescriptions, materialId: 'missing' }, stageDescriptions];
    const preferences = sanitizePetPreferences({ suiteLibrary: { activeSuiteId: suite.id, suites: [suite] } });
    const loaded = getActiveSuite(preferences).actionGroupsV2!.groups.find(({ id }) => id === group.id)!;
    expect(loaded.lines).toEqual([still, sequence]);
    expect(loaded.descriptions).toEqual([stillDescription, stageDescriptions]);

    const material = group.visual.materialPool.materials[0];
    delete material.clipRef;
    const withoutBinding = sanitizePetPreferences({ suiteLibrary: { activeSuiteId: suite.id, suites: [suite] } });
    const repaired = getActiveSuite(withoutBinding).actionGroupsV2!.groups.find(({ id }) => id === group.id)!;
    expect(repaired.lines).toEqual([still]);
    expect(repaired.descriptions).toEqual([stillDescription]);
  });

  it('seeds six ordinary playable bindings and keeps every still when copied', async () => {
    const original = createDefaultPetPreferences();
    const suite = getActiveSuite(original);
    const copy = cloneSuite(suite, {id: 'copy', name: '副本'});
    const next = setActiveSuiteInPreferences({
      ...original, suiteLibrary: {...original.suiteLibrary, suites: [suite, copy]},
    }, copy.id);
    expect(suite.provenance).toMatchObject({templateVersion: 8});
    const signal = new AbortController().signal;
    for (const prefs of [original, next]) {
      const projection = createPetRuntimeProjectionFromPreferences(prefs);
      const source = projection.clipSource!;
      expect(projection.triggerBindings['scheduler.free-activity']?.poolActionGroupIds).toEqual([
        'rest-phone', 'rest-tiptoe', 'rest-popsicle', 'xiaoz-sleep', 'xiaoz-stretch', 'xiaoz-butterfly',
      ]);
      const groups = projection.runtimeFreeActivityActionGroups;
      for (const [groupId, clipId, assetId, kind, frameCount, pageCount] of [
        ['rest-phone', 'phone', 'default-pet/rest-phone', 'flip', 120, 20],
        ['rest-tiptoe', 'look', 'default-pet/rest-tiptoe', 'idle', 120, 20],
        ['rest-popsicle', 'ice', 'default-pet/rest-popsicle', 'flip', 90, 15],
        ['xiaoz-sleep', 'sleep', 'bundled/xiaoz-rest-sleep', 'idle', 120, 20],
        ['xiaoz-stretch', 'stretch', 'bundled/xiaoz-rest-stretch', 'idle', 120, 20],
        ['xiaoz-butterfly', 'butterfly', 'default-pet/rest-tiptoe', 'flip', 240, 40],
      ] as const) {
        const group = groups.find(item => item.id === groupId)!;
        expect(group.materialPool.enabledMaterials).toHaveLength(1);
        const [material] = group.materialPool.enabledMaterials;
        expect(material.src).toBe(BUILT_IN_ASSET_REGISTRY[assetId].src);
        expect(group.materialPool.materials.slice(1).every(item => !item.enabled && !item.clipRef)).toBe(true);
        const selected = createPetRuntimeMaterialSelector(() => 0)(group, material.id, 'preview')!.selection!;
        expect(selected).toMatchObject({suiteId: getActiveSuite(prefs).id, clipRef: {id: clipId, enabled: true}});
        if (selected.kind !== 'clip-candidate') throw new Error(groupId);
        const result = await resolveClip(source, selected, source.revision, signal);
        if (!result.ok) throw new Error(result.reason);
        expect(result.entryIdleMatch).toBe(clipId === 'butterfly');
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
    expect(originalGroup.lines).toMatchObject([{ cues: [{ atMs: 1000, text: '哇，有一只蝴蝶～' }, { atMs: 8000 }] }]);
  });

  it('reopens and exports all twenty ice pages of a version 6 working copy', async () => {
    const old = previousWorkingCopy(6);
    const loaded = sanitizePetPreferences({suiteLibrary: {activeSuiteId: old.id, suites: [old]}});
    const suite = getActiveSuite(loaded);
    expect(suite.provenance).toMatchObject({ templateVersion: 6 });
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

  it.each([true, false])('leaves version 5 working copies untouched until reset (edited: %s)', edited => {
    const old = previousWorkingCopy(5);
    const original = old.actionGroupsV2!.groups.find(group => group.id === 'rest-popsicle')!.visual.materialPool.materials[0];
    const originalRef = old.actionGroupMaterialPools!.find(pool => pool.actionGroupId === 'rest-popsicle')!.materialRefs[0];
    for (const material of [original, originalRef]) {
      delete material.clipRef;
      material.enabled = !edited;
    }
    const loaded = sanitizePetPreferences({suiteLibrary: {activeSuiteId: old.id, suites: [old]}});
    const projection = createPetRuntimeProjectionFromPreferences(loaded);
    expect(projection.clipSource).toBeUndefined();
    expect(projection.runtimeFreeActivityActionGroups.map(group => group.id)).toEqual(['rest-phone', 'rest-tiptoe', 'rest-popsicle']);
    expect(getActiveSuite(loaded).provenance).toMatchObject({templateVersion: 5});
    expect(getActiveSuite(loaded).clips).toBeUndefined();
    const still = projection.runtimeFreeActivityActionGroups[2].materialPool.materials[0];
    expect(still).toMatchObject({id: original.id, enabled: !edited});
    expect(still.clipRef).toBeUndefined();
    const reset = resetSuiteFromTemplateInPreferences(loaded, old.id);
    expect(getActiveSuite(reset).provenance).toMatchObject({templateVersion: 8});
    expect(getActiveSuite(reset).clips?.ice.frameCount).toBe(90);
    expect(getActiveSuite(reset).clips?.butterfly.frameCount).toBe(240);
    expect(getActiveSuite(loaded).clips).toBeUndefined();
  });
});
