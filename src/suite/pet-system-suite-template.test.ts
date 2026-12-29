import { describe, expect, it } from 'vitest';
import { createDefaultPetPreferences } from '../state/pet-preferences-defaults';
import { sanitizePetPreferences } from '../state/pet-preferences-migration';
import { cloneSuite, getActiveSuite, resetSuiteFromTemplateInPreferences, setActiveSuiteInPreferences } from '../state/pet-preferences-service-state';
import { BUILT_IN_ASSET_REGISTRY } from '../asset-store/pet-asset-registry';
import { resolveClip } from "../runtime/pet-clip-resolver";
import { createPetRuntimeProjectionFromPreferences } from '../pet-app/runtime-projection';
import { createPetRuntimeMaterialSelector } from '../runtime/pet-runtime-material-selector';
import { DEFAULT_SYSTEM_SUITE_TEMPLATE } from './pet-system-suite-template';

describe('working copies of 小 Z', () => {
  it('seeds three ordinary playable bindings and keeps every still when copied', async () => {
    const original = createDefaultPetPreferences();
    const suite = getActiveSuite(original);
    const copy = cloneSuite(suite, {id: 'copy', name: '副本'});
    const next = setActiveSuiteInPreferences({
      ...original, suiteLibrary: {...original.suiteLibrary, suites: [suite, copy]},
    }, copy.id);
    expect(suite.provenance).toMatchObject({templateVersion: 6});
    const signal = new AbortController().signal;
    for (const prefs of [original, next]) {
      const projection = createPetRuntimeProjectionFromPreferences(prefs);
      const source = projection.clipSource!;
      expect(projection.triggerBindings['scheduler.free-activity']?.poolActionGroupIds).toEqual([
        'rest-phone', 'rest-tiptoe', 'rest-popsicle', 'xiaoz-sleep', 'xiaoz-stretch',
      ]);
      const groups = projection.runtimeFreeActivityActionGroups;
      for (const [groupId, clipId, assetId, kind] of [
        ['rest-popsicle', 'ice', 'default-pet/rest-popsicle', 'flip'],
        ['xiaoz-sleep', 'sleep', 'bundled/xiaoz-rest-sleep', 'idle'],
        ['xiaoz-stretch', 'stretch', 'bundled/xiaoz-rest-stretch', 'idle'],
      ] as const) {
        const group = groups.find(item => item.id === groupId)!;
        const [material, other] = group.materialPool.enabledMaterials;
        expect(material.src).toBe(BUILT_IN_ASSET_REGISTRY[assetId].src);
        expect(other?.clipRef).toBeUndefined();
        const selected = createPetRuntimeMaterialSelector(() => 0)(group, material.id, 'preview')!.selection!;
        expect(selected).toMatchObject({suiteId: getActiveSuite(prefs).id, clipRef: {id: clipId, enabled: true}});
        if (selected.kind !== 'clip-candidate') throw new Error(groupId);
        const result = await resolveClip(source, selected, source.revision, signal);
        if (!result.ok) throw new Error(result.reason);
        expect(result.description).toMatchObject({kind, frameCount: 120, pageCount: 20});
        expect((await result.description.readPage(19, signal)).size).toBeGreaterThan(0);
      }
    }
    copy.clips!.ice.pages.pop();
    expect(suite.clips!.ice.pages).toHaveLength(20);
  });

  it.each([true, false])('leaves version 5 working copies untouched until reset (edited: %s)', edited => {
    const old = DEFAULT_SYSTEM_SUITE_TEMPLATE.createWorkingSuite();
    old.provenance = {type: 'template-seeded', templateId: DEFAULT_SYSTEM_SUITE_TEMPLATE.id, templateVersion: 5};
    delete old.clips;
    const groupIds = ['xiaoz-sleep', 'xiaoz-stretch'];
    old.actionGroupsV2!.groups = old.actionGroupsV2!.groups.filter(group => !groupIds.includes(group.id));
    old.actionGroups = old.actionGroups!.filter(group => !groupIds.includes(group.id));
    old.createdActionGroups = old.createdActionGroups.filter(group => !groupIds.includes(group.id));
    old.actionGroupMaterialPools = old.actionGroupMaterialPools!.filter(pool => !groupIds.includes(pool.actionGroupId));
    const original = old.actionGroupsV2!.groups.find(group => group.id === 'rest-popsicle')!.visual.materialPool.materials[0];
    const originalRef = old.actionGroupMaterialPools.find(pool => pool.actionGroupId === 'rest-popsicle')!.materialRefs[0];
    for (const material of [original, originalRef]) {
      delete material.clipRef;
      material.enabled = !edited;
    }
    const loaded = sanitizePetPreferences({suiteLibrary: {activeSuiteId: old.id, suites: [old]}});
    const projection = createPetRuntimeProjectionFromPreferences(loaded);
    expect(projection.clipSource).toBeUndefined();
    expect(projection.runtimeFreeActivityActionGroups.map(group => group.id)).toEqual(['rest-phone', 'rest-tiptoe', 'rest-popsicle']);
    const still = projection.runtimeFreeActivityActionGroups[2].materialPool.materials[0];
    expect(still).toMatchObject({id: original.id, enabled: !edited});
    expect(still.clipRef).toBeUndefined();
    const reset = resetSuiteFromTemplateInPreferences(loaded, old.id);
    expect(getActiveSuite(reset).provenance).toMatchObject({templateVersion: 6});
    expect(getActiveSuite(reset).clips?.ice.frameCount).toBe(120);
    expect(getActiveSuite(loaded).clips).toBeUndefined();
  });
});
