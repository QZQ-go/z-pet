import { describe, expect, it } from 'vitest';
import { createDefaultTemplateSeededSuite } from '../state/pet-system-suite-template';
import { updatePetActionGroupState } from './pet-action-group-updates';
import { loadPetPreferences, savePetPreferences, PREFERENCES_KEY } from '../state/pet-preferences';

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

describe('canonical action group updates', () => {
  it('loads valid V2 even when redundant legacy group fields are malformed', () => {
    const store = storage();
    const initial = loadPetPreferences(store);
    const raw = JSON.parse(JSON.stringify(initial));
    raw.suiteLibrary.suites[0].actionGroupsV2.groups[0].display.name = 'Recovered V2';
    raw.suiteLibrary.suites[0].createdActionGroups = {};
    raw.suiteLibrary.suites[0].actionGroups = 'invalid';
    store.setItem(PREFERENCES_KEY, JSON.stringify(raw));

    expect(loadPetPreferences(store).actionGroupsV2).toEqual(raw.suiteLibrary.suites[0].actionGroupsV2);
  });

  it('saves V2 over conflicting legacy fields and keeps it across unrelated writes', () => {
    const store = storage();
    const initial = loadPetPreferences(store);
    const canonical = structuredClone(initial.actionGroupsV2!);
    const phone = canonical.groups.find((group) => group.id === 'rest-phone')!;
    phone.display = { name: 'Phone variants', description: 'Author description' };
    phone.behavior.duration.durationMs = 7300;
    phone.visual.materialPool.materials = [
      { id: 'material-phone', assetRef: { type: 'system', assetId: 'default-pet/rest-phone' }, enabled: false, weight: 3, tags: ['custom'] },
    ];
    phone.visual.materialPool.coverMaterialId = 'material-phone';
    savePetPreferences(store, { ...initial, actionGroupsV2: canonical });
    const loaded = loadPetPreferences(store);
    expect(loaded.actionGroupsV2).toEqual(canonical);
    expect(loaded.actionGroups?.find((group) => group.id === phone.id)?.durationMs).toBe(7300);
    expect(loaded.actionGroupMaterialPools?.find((pool) => pool.actionGroupId === phone.id)?.materialRefs).toEqual([
      { assetRef: phone.visual.materialPool.materials[0].assetRef, enabled: false },
    ]);
    savePetPreferences(store, { ...loaded, petScale: 1.2 });
    expect(loadPetPreferences(store).actionGroupsV2).toEqual(canonical);
    expect(JSON.parse(store.getItem(PREFERENCES_KEY)!).actionGroupsV2).toEqual(canonical);
  });

  it('adds a user group without rebuilding existing behavior and material metadata', () => {
    const suite = createDefaultTemplateSeededSuite();
    const phone = suite.actionGroupsV2!.groups.find((group) => group.id === 'rest-phone')!;
    phone.display.description = 'Custom description';
    phone.behavior.duration.durationMs = 7800;
    phone.visual.materialPool.materials[0].weight = 7;
    phone.visual.materialPool.materials[0].tags = ['favorite'];
    const next = updatePetActionGroupState(suite, {
      createdActionGroups: [{
        id: 'user-phone', name: 'My phone', stateGroupId: 'free-activity', visualSlot: 'rest-phone',
        assetRef: { type: 'system', assetId: 'default-pet/rest-phone' }, durationMs: 5000, selectedAppliedActionId: null,
      }],
    });
    expect(next.actionGroupsV2!.groups.find((group) => group.id === phone.id)).toEqual(phone);
    expect(next.actionGroupsV2!.groups.find((group) => group.id === 'user-phone')?.visual.materialPool.materials).toHaveLength(1);
    expect(next.createdActionGroups.map((group) => group.id)).toEqual(['user-phone']);
  });

  it('keeps material identity and metadata through edits and reload, including an empty pool', () => {
    const store = storage();
    const initial = loadPetPreferences(store);
    const canonical = structuredClone(initial.actionGroupsV2!);
    const phone = canonical.groups.find((group) => group.id === 'rest-phone')!;
    phone.visual.materialPool.materials[0].weight = 4;
    phone.visual.materialPool.materials[0].tags = ['favorite'];
    savePetPreferences(store, { ...initial, actionGroupsV2: canonical });
    const loaded = loadPetPreferences(store);
    const next = updatePetActionGroupState(loaded, {
      actionGroupMaterialPools: loaded.actionGroupMaterialPools!.map((pool) => pool.actionGroupId === phone.id
        ? { ...pool, materialRefs: pool.materialRefs.map((material) => ({ ...material, enabled: false })) }
        : pool),
    });
    savePetPreferences(store, { ...loaded, ...next });
    const saved = loadPetPreferences(store);
    expect(saved.actionGroupsV2!.groups.find((group) => group.id === phone.id)?.visual.materialPool.materials).toEqual(
      phone.visual.materialPool.materials.map((material) => ({ ...material, enabled: false })),
    );
    const empty = updatePetActionGroupState(saved, {
      actionGroupMaterialPools: saved.actionGroupMaterialPools!.map((pool) => pool.actionGroupId === phone.id
        ? { ...pool, coverAssetRef: null, materialRefs: [] }
        : pool),
    });
    savePetPreferences(store, { ...saved, ...empty });
    expect(loadPetPreferences(store).actionGroupsV2!.groups.find((group) => group.id === phone.id)?.visual.materialPool.materials).toEqual([]);
  });
});
