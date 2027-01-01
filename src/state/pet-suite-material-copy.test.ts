import { describe, expect, it } from 'vitest';
import { projectPetActionGroupState, updatePetActionGroupText } from '../suite/pet-action-group-updates';
import { findPetActionClipLines } from '../suite/pet-action-line-selection';
import { createEditablePetPreferences } from './editable-pet-test-fixture';
import { createDefaultPetPreferences } from './pet-preferences-defaults';
import { createFakePreferencesRepository } from './pet-preferences-repository-fake';
import { createPetPreferencesRepositoryService } from './pet-preferences-repository-service';
import { createPetPreferencesOperations } from './pet-preferences-service-operations';
import { cloneSuite, getActiveSuite, updateSuiteById } from './pet-preferences-service-state';
import type { PetSuite } from './pet-preferences-types';

function pool(suite: PetSuite) {
  return suite.actionGroupsV2!.groups.find((group) => group.id === 'rest-phone')!.visual.materialPool;
}

function projectedPool(suite: PetSuite) {
  return suite.actionGroupMaterialPools!.find((item) => item.actionGroupId === 'rest-phone')!;
}

function createSource() {
  const suite = getActiveSuite(createDefaultPetPreferences());
  suite.id = 'local-source';
  suite.provenance = { type: 'imported' };
  const activity = pool(suite);
  const { assetRef } = activity.materials[0];
  activity.coverMaterialId = 'C';
  activity.materials = [
    { id: 'A', enabled: true, assetRef, clipRef: { id: 'answer', enabled: true } },
    { id: 'C', enabled: true, assetRef, clipRef: { id: 'check', enabled: false } },
  ];
  return projectPetActionGroupState(suite);
}

describe('copying same-image materials', () => {
  it('persists bubble placement independently for materials sharing a clip and for suite copies', async () => {
    const source = getActiveSuite(createEditablePetPreferences());
    const groupId = 'rest-phone';
    const group = (suite: PetSuite) => suite.actionGroupsV2!.groups.find(({ id }) => id === groupId)!;
    const [material] = pool(source).materials;
    const clipId = material.clipRef!.id;
    const secondMaterialId = 'same-clip';
    const clipLine = (suite: PetSuite, materialId = material.id) => {
      return findPetActionClipLines(group(suite).lines ?? [], materialId, clipId)!;
    };
    const initial = { center: { x: 0.25, y: 0.4 }, tip: { x: 0.64, y: 0.48 } };
    const secondPlacement = { center: { x: 1.25, y: 0.5 }, tip: { x: 0.55, y: 0.3 } };
    const originalLine = clipLine(source);
    originalLine.cues[1].bubblePlacement = initial;
    pool(source).materials.push({ ...material, id: secondMaterialId });
    group(source).lines!.push({
      ...originalLine, materialId: secondMaterialId,
      cues: [{ ...originalLine.cues[1], bubblePlacement: secondPlacement }],
    });
    const clonedPlacement = clipLine(cloneSuite(source, { id: 'copy', name: '副本' })).cues[1].bubblePlacement!;
    expect(clonedPlacement).toEqual(initial);
    expect(clonedPlacement.center).not.toBe(initial.center);
    expect(clonedPlacement.tip).not.toBe(initial.tip);

    const repository = createFakePreferencesRepository();
    const service = createPetPreferencesRepositoryService({ repository });
    await service.mount();
    const operations = createPetPreferencesOperations(service);
    expect((await operations.appendImportedSuite(source)).status).toBe('committed');
    expect((await operations.setActiveSuiteId(source.id)).status).toBe('committed');
    expect((await operations.duplicateActiveSuite('副本')).status).toBe('committed');
    const duplicateId = getActiveSuite(service.getSnapshot()!).id;
    const edited = { center: { x: -0.25, y: 0.4 }, tip: { x: 0.92, y: 0.65 } };
    expect((await operations.submitPlan({
      kind: 'suite-field', targetSuiteId: duplicateId, fingerprintSource: edited,
      recompute(current) {
        const duplicate = getActiveSuite(current);
        const line = clipLine(duplicate);
        const lines = group(duplicate).lines!.map((candidate) => candidate === line
          ? { ...line, cues: [line.cues[0], { ...line.cues[1], bubblePlacement: edited }] }
          : candidate);
        return updateSuiteById(current, duplicateId, updatePetActionGroupText(duplicate, groupId, { lines }));
      },
    })).status).toBe('committed');
    service.unmount();

    const reloaded = createPetPreferencesRepositoryService({ repository });
    await reloaded.mount();
    const saved = reloaded.getSnapshot()!;
    const original = saved.suiteLibrary.suites.find((suite) => suite.id === source.id)!;
    const duplicate = getActiveSuite(saved);
    expect(clipLine(original).cues[1].bubblePlacement).toEqual(initial);
    expect(clipLine(duplicate).cues).toEqual([
      originalLine.cues[0],
      { ...originalLine.cues[1], bubblePlacement: edited },
    ]);
    expect(clipLine(original, secondMaterialId).cues[0].bubblePlacement).toEqual(secondPlacement);
    expect(clipLine(duplicate, secondMaterialId).cues[0].bubblePlacement).toEqual(secondPlacement);
    reloaded.unmount();
  });

  it('clones the cover and each binding in the canonical and editor pools', () => {
    const source = createSource();
    const copy = cloneSuite(source, { id: 'copy', name: '副本' });
    expect(pool(copy)).toEqual(pool(source));
    expect(projectedPool(copy)).toMatchObject({
      coverMaterialId: 'C',
      materialRefs: [
        { materialId: 'A', clipRef: { id: 'answer', enabled: true } },
        { materialId: 'C', clipRef: { id: 'check', enabled: false } },
      ],
    });
    for (const index of [0, 1]) {
      expect(pool(copy).materials[index].clipRef).not.toBe(pool(source).materials[index].clipRef);
      expect(projectedPool(copy).materialRefs[index].clipRef).not.toBe(projectedPool(source).materialRefs[index].clipRef);
    }
  });

  it('persists a clip edit only on the selected material of the duplicate', async () => {
    const repository = createFakePreferencesRepository();
    const service = createPetPreferencesRepositoryService({ repository });
    await service.mount();
    const operations = createPetPreferencesOperations(service);
    const source = createSource();
    expect((await operations.appendImportedSuite(source)).status).toBe('committed');
    expect((await operations.setActiveSuiteId(source.id)).status).toBe('committed');
    expect((await operations.duplicateActiveSuite('副本')).status).toBe('committed');
    const copy = getActiveSuite(service.getSnapshot()!);
    expect(copy.id).not.toBe(source.id);
    expect(pool(copy)).toEqual(pool(source));

    const edited = structuredClone(copy);
    pool(edited).materials.find((material) => material.id === 'C')!.clipRef!.enabled = true;
    const result = await operations.submitPlan({
      kind: 'suite-field', targetSuiteId: copy.id, fingerprintSource: 'enable-check',
      recompute: (current) => updateSuiteById(current, copy.id, { actionGroupsV2: edited.actionGroupsV2 }),
    });
    expect(result.status).toBe('committed');
    service.unmount();

    const reloaded = createPetPreferencesRepositoryService({ repository });
    await reloaded.mount();
    const saved = reloaded.getSnapshot()!;
    const original = saved.suiteLibrary.suites.find((suite) => suite.id === source.id)!;
    const duplicate = getActiveSuite(saved);
    expect(duplicate.id).toBe(copy.id);
    expect(pool(original)).toEqual(pool(source));
    expect(pool(duplicate)).toEqual(pool(edited));
    expect(projectedPool(original)).toEqual(projectedPool(source));
    expect(projectedPool(duplicate)).toEqual(projectedPool(projectPetActionGroupState(edited)));
    reloaded.unmount();
  });
});
