import { describe, expect, it } from 'vitest';
import { createPetRuntimeProjectionFromPreferences } from '../pet-app/runtime-projection';
import { exportActivePetSuitePackageArchive, importPetSuitePackageBundleWithResult } from '../state/pet-preferences-package-io';
import { createDefaultPetPreferences } from '../state/pet-preferences-defaults';
import { createEditablePetPreferences } from '../state/editable-pet-test-fixture';
import { loadPetPreferences, savePetPreferences } from '../state/pet-preferences';
import { cloneSuite, getActiveSuite, setActiveSuiteInPreferences, updateActiveSuite } from '../state/pet-preferences-service-state';
import { projectPetActionEditorInputsFromActionGroupsV2, projectPetSuiteActionGroupsV2 } from './pet-action-group-v2';
import { setPetActionMaterialClip } from './pet-action-group-updates';
import { createPetSuitePackageBundleFromEntries } from './pet-suite-package-source';
import { createPetSuiteClipPackageFixture } from './pet-suite-clip-package-fixture';
import { validatePetSuiteClipPackage } from './pet-suite-clip-package';
import type { PetActionGroupMaterialV2 } from './pet-action-group-v2';

function sample() {
  const data = new Map<string, string>();
  const store = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
  const initial = createEditablePetPreferences({ clips: undefined });
  // Only the candidates below own a clip reference, so the still-only writer
  // cannot fail because of an unrelated bundled clip or its timed text.
  const groups = projectPetSuiteActionGroupsV2({
    appearanceRefs: initial.appearanceRefs,
    actionEditorActionGroupSettings: {},
  });
  const phone = groups.groups.find(group => group.id === 'rest-phone')!;
  const sharedPortrait = { type: 'system' as const, assetId: 'default-pet/idle' };
  const alternatePortrait = { type: 'system' as const, assetId: 'bundled/xiaoz-rest-phone-2' };
  const materials: PetActionGroupMaterialV2[] = [
    { id: 'A', assetRef: sharedPortrait, enabled: true, clipRef: { id: 'yawn', enabled: true }, tags: ['light'] },
    { id: 'B', assetRef: alternatePortrait, enabled: true },
    { id: 'C', assetRef: sharedPortrait, enabled: true, clipRef: { id: 'gift', enabled: false }, weight: 3 },
  ];
  phone.visual.materialPool = { coverMaterialId: 'C', materials };
  const other = groups.groups.find(group => group.id === 'expression-happy')!;
  other.visual.materialPool = { coverMaterialId: 'A', materials: [{ id: 'A', assetRef: sharedPortrait, enabled: true }] };
  const active = updateActiveSuite(initial, { actionGroupsV2: groups });
  const pools = projectPetActionEditorInputsFromActionGroupsV2(groups)!.actionGroupMaterialPools;
  const pool = pools.find(item => item.actionGroupId === phone.id)!;
  const save = () => {
    savePetPreferences(store, updateActiveSuite(active, { actionGroupMaterialPools: pools }));
    return loadPetPreferences(store);
  };
  return { active, pool, materials, save };
}

describe('suite material identity', () => {
  it('imports a still-only pet and binds a validated clip by ID, independently of its shared portrait', async () => {
    const base = createPetSuitePackageBundleFromEntries(createPetSuiteClipPackageFixture(3))!;
    let index: string | null = null;
    const result = await importPetSuitePackageBundleWithResult(createDefaultPetPreferences(), base, {
      readIndexJson: async () => index,
      writeIndexJson: async (json) => { index = json; },
      writeAssetFile: async path => path,
      deleteAssetFile: async () => {},
      assetPathToSrc: path => 'asset://local/' + path,
    }, { createPackageInstanceId: () => 'fixture', precomputeTransparentBounds: async () => true });
    if (result.status !== 'imported') throw new Error('fixture import failed');
    const initial = setActiveSuiteInPreferences(result.preferences, result.importedSuiteId);
    const video = await validatePetSuiteClipPackage(createPetSuiteClipPackageFixture());
    if (!video.ok || video.manifest.version !== 4) throw new Error('fixture validation failed');
    const candidate = video.manifest.suite.actionGroups.groups[1].visual.materialPool.materials[1];
    const edit = (state: typeof initial, clip: PetActionGroupMaterialV2['clipRef'] | null) =>
      updateActiveSuite(state, setPetActionMaterialClip(state, 'break', candidate.id, clip ?? null));
    const bound = edit(initial, candidate.clipRef);
    const disabled = edit(bound, { ...candidate.clipRef!, enabled: false });
    const detached = edit(disabled, null);
    for (const [state, expected] of [[initial, undefined], [bound, true], [disabled, false], [detached, undefined]] as const) {
      const group = createPetRuntimeProjectionFromPreferences(state).runtimeFreeActivityActionGroups[0];
      expect(group.suiteId).toBe(result.importedSuiteId);
      const [, open, hold] = group.materialPool.enabledMaterials;
      expect(open.src).toBeTruthy();
      expect(open.src).toBe(hold.src);
      expect(open.clipRef?.enabled).toBe(expected);
      expect(hold.clipRef).toBeUndefined();
    }
    expect(() => setPetActionMaterialClip(initial, 'break', 'stale', null)).toThrow(/break\/stale/);
    expect(() => setPetActionMaterialClip(initial, 'idle', 'idle', candidate.clipRef!)).toThrow(/idle\/idle/);
  });

  it('keeps explicitly authored free-activity variants when copying a user suite', () => {
    const initial = createEditablePetPreferences();
    const projection = (prefs: typeof initial) => createPetRuntimeProjectionFromPreferences(prefs)
      .runtimeFreeActivityActionGroups.find(group => group.id === 'rest-popsicle')!.materialPool;
    const groups = structuredClone(initial.actionGroupsV2!);
    const group = groups.groups.find(group => group.id === 'rest-popsicle')!;
    const [ice] = group.visual.materialPool.materials;
    const alternate: PetActionGroupMaterialV2 = {
      id: 'authored-alternate',
      assetRef: { type: 'system', assetId: 'bundled/xiaoz-rest-popsicle-2' },
      enabled: false,
    };
    group.visual.materialPool = { coverMaterialId: ice.id, materials: [ice, alternate] };
    expect(ice).toMatchObject({ enabled: true, clipRef: { id: 'ice', enabled: true } });
    expect(alternate).toMatchObject({ enabled: false });
    expect(alternate.clipRef).toBeUndefined();
    expect(projection(initial).enabledMaterials.map(material => material.id)).toEqual([ice.id]);

    alternate.enabled = true;
    const authored = updateActiveSuite(initial, { actionGroupsV2: groups });
    const copy = cloneSuite(getActiveSuite(authored), { id: 'copy', name: 'copy' });
    const active = setActiveSuiteInPreferences({
      ...authored, suiteLibrary: { ...authored.suiteLibrary, suites: [...authored.suiteLibrary.suites, copy] },
    }, copy.id);
    expect(projection(active).enabledMaterials.map(material => material.id)).toEqual([ice.id, alternate.id]);
    expect(projection(active)).toEqual(projection(authored));
  });

  it('keeps same-image candidates distinct when toggling a third, reordering and saving', () => {
    const { pool, materials, save } = sample();
    const [a, b, c] = pool.materialRefs;
    expect(b.enabled).toBe(true);
    b.enabled = false;
    pool.materialRefs = [c, b, a];
    const saved = save();
    const phone = saved.actionGroupsV2!.groups.find(group => group.id === 'rest-phone')!;
    expect(phone.visual.materialPool).toEqual({
      coverMaterialId: 'C', materials: [materials[2], { ...materials[1], enabled: false }, materials[0]],
    });
    const projection = createPetRuntimeProjectionFromPreferences(saved);
    const runtime = projection.runtimeFreeActivityActionGroups.find(group => group.id === phone.id)!;
    expect(runtime.suiteId).toEqual(saved.suiteLibrary.activeSuiteId);
    expect(runtime.materialPool.coverMaterial?.id).toBe('C');
    expect(runtime.materialPool.enabledMaterials.map(m => [m.id, m.clipRef, m.src])).toEqual([
      ['C', { id: 'gift', enabled: false }, expect.any(String)],
      ['A', { id: 'yawn', enabled: true }, runtime.materialPool.coverMaterial!.src],
    ]);
    const other = projection.runtimeActionGroups.find(group => group.id === 'expression-happy')!;
    expect(other.materialPool.materials[0].id).toBe('A');
    expect(other.materialPool.materials[0].clipRef).toBeUndefined();
  });

  it('retains a binding on representative image replacement but never inherits it on a new ID', () => {
    const { pool, materials, save } = sample();
    const [a, b, c] = pool.materialRefs;
    pool.materialRefs = [{ ...a, assetRef: b.assetRef }, { materialId: 'new', assetRef: c.assetRef, enabled: true }];
    pool.coverMaterialId = 'new';
    const phone = save().actionGroupsV2!.groups.find(group => group.id === 'rest-phone')!;
    expect(phone.visual.materialPool).toEqual({ coverMaterialId: 'new', materials: [
      { ...materials[0], assetRef: b.assetRef },
      { id: 'new', assetRef: c.assetRef, enabled: true },
    ] });
  });

  it('never silently strips a disabled clip in the production v3 writer', async () => {
    const { pool, save } = sample();
    pool.materialRefs = [pool.materialRefs[2]];
    const saved = save();
    const driver = { readIndexJson: async () => null, readAssetBytes: async () => null };
    expect(getActiveSuite(saved).clips).toBeUndefined();
    const still = updateActiveSuite(saved, setPetActionMaterialClip(saved, 'rest-phone', 'C', null));
    expect(await exportActivePetSuitePackageArchive(still, driver)).not.toBeNull();
    const archive = await exportActivePetSuitePackageArchive(saved, driver);
    // Keep failure output bounded even if the exporter returns a full clip archive.
    expect(archive && archive.byteLength).toBeNull();
  });

  it('resets shared-image candidates without transferring a binding to the default portrait', () => {
    const { active } = sample();
    const next = updateActiveSuite(active, {
      actionGroupMaterialPools: active.actionGroupMaterialPools!.filter(pool => pool.actionGroupId !== 'rest-phone'),
    });
    const restored = next.actionGroupsV2!.groups.find(group => group.id === 'rest-phone')!;
    expect(restored.visual.materialPool.materials).toHaveLength(1);
    expect(restored.visual.materialPool.materials.every(m => !m.clipRef)).toBe(true);
  });

  it('respects supplied identities even when they look like legacy keys', () => {
    const { pool, save } = sample();
    pool.materialRefs[0].materialId = 'legacy:authored';
    pool.coverMaterialId = 'legacy:authored';
    const restored = save().actionGroupsV2!.groups.find(group => group.id === 'rest-phone')!;
    expect(restored.visual.materialPool.coverMaterialId).toBe('legacy:authored');
    expect(restored.visual.materialPool.materials[0].id).toBe('legacy:authored');
  });

  it('rejects ambiguous edits instead of borrowing a sibling binding', () => {
    const { pool, save } = sample();
    pool.materialRefs = [{ assetRef: pool.materialRefs[0].assetRef, enabled: true }];
    expect(save).toThrow(/Ambiguous material in rest-phone/);
  });
});
