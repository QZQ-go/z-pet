import { createEditablePetPreferences } from '../state/editable-pet-test-fixture';
import { describe, expect, it } from 'vitest';
import { createBuiltinPetSuite } from '../state/pet-system-suite-template';
import { bindPetActionMaterialClip, projectPetActionGroupState, updatePetActionGroupState } from './pet-action-group-updates';
import { loadPetPreferences, savePetPreferences, sanitizePetPreferences, PREFERENCES_KEY } from '../state/pet-preferences';
import { updateActiveSuite } from '../state/pet-preferences-service-state';
import { createPetRuntimeProjectionFromPreferences } from '../pet-app/runtime-projection';
import type { PetActionEditorResolvedActionGroupMaterialPool } from './pet-action-editor-model';
import { clonePetActionRoutesV1 } from './pet-action-routes';

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

describe('canonical action group updates', () => {
  it('keeps all legacy entries targeting the same action on a V2-only clip edit', () => {
    const suite = createBuiltinPetSuite();
    suite.actionRoutes = undefined;
    const id = 'rest-popsicle';
    const material = suite.actionGroupsV2!.groups.find(group => group.id === id)!.visual.materialPool.materials[0];
    suite.triggerBindings = { ...suite.triggerBindings!, 'pet-click.body': id, 'context-menu.feedback': id };
    const patch = bindPetActionMaterialClip(suite, id, material.id, null);
    expect(patch.triggerBindings).toEqual(suite.triggerBindings);
    for (const token of ['pet-click.body', 'context-menu.feedback']) {
      expect(patch.actionRoutes?.routes.find(route => route.trigger.token === token)?.selection)
        .toEqual({ type: 'single', actionGroupId: id });
    }
  });

  it('keeps the canonical material pool when only a reference URL cache changes', () => {
    const suite = projectPetActionGroupState(createBuiltinPetSuite());
    const updated = updatePetActionGroupState(suite, {
      actionGroups: suite.actionGroups?.map((group) => ({ ...group, imageSrc: '/assets/resolved-cache.webp' })),
    });
    expect(updated.actionGroupsV2?.groups.map((group) => group.visual.materialPool))
      .toEqual(suite.actionGroupsV2?.groups.map((group) => group.visual.materialPool));
  });
  it('keeps imported materials playable through pool edits, save and reload', () => {
    const ref = { type: 'user' as const, assetId: 'user:imported/whale/feedback-shy' };
    const src = 'asset://local/imported/whale/feedback-shy.webp';
    const registry = { [ref.assetId]: { ...ref, src, hitTestSrc: src } };
    const initial = sanitizePetPreferences({
      installedAssetRegistry: registry,
      suiteLibrary: { activeSuiteId: 'whale', suites: [{
        id: 'whale', name: 'Whale', provenance: { type: 'imported' },
        appearanceSources: {}, appearanceRefs: { 'feedback-shy': ref },
        actionEditorActionGroupSettings: {},
        actionGroups: [{ id: 'feedback-shy', stateGroupId: 'user-feedback', visualSlot: 'feedback-shy', durationMs: 5000, selectedAppliedActionId: 'smug-tilt' }],
        actionGroupMaterialPools: [{ actionGroupId: 'feedback-shy', coverAssetRef: ref, materialRefs: [{ assetRef: ref, enabled: true }] }],
        createdActionGroups: [], galleryItems: [],
      }] },
    });
    const next = updateActiveSuite(initial, { actionGroupMaterialPools: initial.actionGroupMaterialPools });
    const store = storage();
    savePetPreferences(store, next);
    const reloaded = loadPetPreferences(store, { installedAssetRegistry: registry });
    const reloadedWithoutRegistry = loadPetPreferences(store);
    for (const preferences of [initial, next, reloaded, reloadedWithoutRegistry]) {
      expect(preferences.suiteLibrary.activeSuiteId).toBe('whale');
      const action = createPetRuntimeProjectionFromPreferences(preferences).actionGroups.find(group => group.id === 'feedback-shy');
      expect(action?.materialPool.enabledMaterials.map(material => material.src)).toEqual([src]);
      expect(action?.summary.runtimeSelectedAppliedActionId).toBe('smug-tilt');
    }
    const empty = updateActiveSuite(reloaded, {
      actionGroupMaterialPools: [{ actionGroupId: 'feedback-shy', coverAssetRef: null, materialRefs: [] }],
    });
    const pool = empty.actionGroupMaterialPools?.find(item => item.actionGroupId === 'feedback-shy') as PetActionEditorResolvedActionGroupMaterialPool;
    expect(pool.materialRefs).toEqual([]);
    expect(pool.resolvedMaterialSources).toBeUndefined();
    expect(createPetRuntimeProjectionFromPreferences(empty).actionGroups.map(group => group.id)).not.toContain('feedback-shy');
  });

  it('filters stale or unsafe cached material sources and prefers the installed registry', () => {
    const ref = { type: 'user' as const, assetId: 'user:imported/whale/feedback-shy' };
    const safeSrc = 'asset://local/imported/whale/feedback-shy.webp';
    const initial = sanitizePetPreferences({
      suiteLibrary: { activeSuiteId: 'whale', suites: [{
        id: 'whale', name: 'Whale', provenance: { type: 'imported' },
        appearanceSources: {}, appearanceRefs: {}, actionEditorActionGroupSettings: {},
        actionGroups: [{ id: 'feedback-shy', stateGroupId: 'user-feedback', visualSlot: 'feedback-shy', durationMs: 5000, selectedAppliedActionId: null }],
        actionGroupMaterialPools: [{
          actionGroupId: 'feedback-shy', coverAssetRef: ref, materialRefs: [{ assetRef: ref, enabled: true }],
          resolvedMaterialSources: { [ref.assetId]: 'javascript:alert(1)', 'user:removed': safeSrc },
        }],
        createdActionGroups: [], galleryItems: [],
      }] },
    });
    expect(initial.actionGroupMaterialPools?.[0]).not.toHaveProperty('resolvedMaterialSources');
    const restored = sanitizePetPreferences({
      ...initial,
      installedAssetRegistry: { [ref.assetId]: { ...ref, src: safeSrc, hitTestSrc: safeSrc } },
    });
    const pool = restored.actionGroupMaterialPools?.[0] as PetActionEditorResolvedActionGroupMaterialPool;
    expect(pool.resolvedMaterialSources).toEqual({ [ref.assetId]: safeSrc });
  });

  it('loads valid V2 even when redundant legacy group fields are malformed', () => {
    const store = storage();
    const initial = createEditablePetPreferences();
    const raw = JSON.parse(JSON.stringify(initial));
    raw.suiteLibrary.suites[1].actionGroupsV2.groups[0].display.name = 'Recovered V2';
    raw.suiteLibrary.suites[1].createdActionGroups = {};
    raw.suiteLibrary.suites[1].actionGroups = 'invalid';
    store.setItem(PREFERENCES_KEY, JSON.stringify(raw));

    expect(loadPetPreferences(store).actionGroupsV2).toEqual(raw.suiteLibrary.suites[1].actionGroupsV2);
  });

  it.each([{}, [null]])('loads valid V2 even when redundant legacy material pools are malformed: %j', (pools) => {
    const store = storage();
    const raw = createEditablePetPreferences();
    const candidate = JSON.parse(JSON.stringify(raw));
    candidate.suiteLibrary.suites[1].actionGroupMaterialPools = pools;
    store.setItem(PREFERENCES_KEY, JSON.stringify(candidate));
    expect(loadPetPreferences(store).actionGroupsV2).toEqual(raw.actionGroupsV2);
  });

  it('saves V2 over conflicting legacy fields and keeps it across unrelated writes', () => {
    const store = storage();
    const initial = createEditablePetPreferences();
    store.setItem(PREFERENCES_KEY, JSON.stringify(initial));
    const canonical = structuredClone(initial.actionGroupsV2!);
    const phone = canonical.groups.find((group) => group.id === 'rest-phone')!;
    delete phone.lines;
    delete phone.descriptions;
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
      {
        materialId: "material-phone",
        assetRef: phone.visual.materialPool.materials[0].assetRef,
        enabled: false,
        weight: 3,
        tags: ['custom'],
      },
    ]);
    savePetPreferences(store, { ...loaded, petScale: 1.2 });
    expect(loadPetPreferences(store).actionGroupsV2).toEqual(canonical);
    expect(JSON.parse(store.getItem(PREFERENCES_KEY)!).actionGroupsV2).toEqual(canonical);
  });

  it('persists action-group descriptions from legacy editor updates and clears them back to neutral defaults', () => {
    const suite = projectPetActionGroupState(createBuiltinPetSuite());
    const original = suite.actionGroupsV2!.groups.find((group) => group.id === 'rest-phone')!;
    const editedActionGroups = suite.actionGroups!.map((group) => group.id === original.id
      ? { ...group, name: '猫咪理毛', description: '用爪子整理脸侧的毛。' }
      : group);

    const updated = updatePetActionGroupState(suite, { actionGroups: editedActionGroups });
    const renamed = updated.actionGroupsV2!.groups.find((group) => group.id === original.id)!;
    expect(renamed.display).toEqual({ name: '猫咪理毛', description: '用爪子整理脸侧的毛。' });
    expect(renamed.id).toBe(original.id);
    expect(renamed.behavior).toEqual(original.behavior);
    expect(renamed.visual).toEqual(original.visual);

    const clearedActionGroups = updated.actionGroups!.map((group) => group.id === original.id
      ? { ...group, description: '' }
      : group);
    const cleared = updatePetActionGroupState({ ...suite, ...updated }, { actionGroups: clearedActionGroups });
    const clearedGroup = cleared.actionGroupsV2!.groups.find((group) => group.id === original.id)!;
    expect(clearedGroup.display).toEqual({ name: '猫咪理毛' });
    expect(clearedGroup.behavior).toEqual(original.behavior);
    expect(clearedGroup.visual).toEqual(original.visual);
  });

  it('adds a user group without rebuilding existing behavior and material metadata', () => {
    const suite = createBuiltinPetSuite();
    const phone = suite.actionGroupsV2!.groups.find((group) => group.id === 'rest-phone')!;
    phone.display.description = 'Custom description';
    phone.behavior.duration.durationMs = 7800;
    phone.visual.materialPool.materials[0].weight = 7;
    phone.visual.materialPool.materials[0].tags = ['favorite'];
    const next = updatePetActionGroupState(suite, {
      createdActionGroups: [{
        id: 'user-phone', name: 'My phone', stateGroupId: 'free-activity', visualSlot: 'free-activity',
        assetRef: { type: 'system', assetId: 'default-pet/rest-phone' }, durationMs: 5000, selectedAppliedActionId: null,
      }],
    });
    expect(next.actionGroupsV2!.groups.find((group) => group.id === phone.id)).toEqual(phone);
    expect(next.actionGroupsV2!.groups.find((group) => group.id === 'user-phone')?.visual.materialPool.materials).toHaveLength(1);
    expect(next.createdActionGroups.map((group) => group.id)).toEqual(['user-phone']);
  });

  it('keeps material identity and metadata through edits and reload, including an empty pool', () => {
    const store = storage();
    const initial = createEditablePetPreferences();
    store.setItem(PREFERENCES_KEY, JSON.stringify(initial));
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

  it('keeps canonical multi-target routes and completion through legacy projections and reload', () => {
    const store = storage();
    const initial = createEditablePetPreferences();
    store.setItem(PREFERENCES_KEY, JSON.stringify(initial));
    const route = {
      id: 'route:custom-feedback',
      trigger: { token: 'pet-click.body' as const, eligibilityRef: 'eligibility/cooldown' },
      selection: {
        type: 'pool' as const,
        actionGroupIds: ['feedback-shy', 'feedback-phone-call'],
        policy: 'shuffle-bag' as const,
        avoidImmediateRepeat: true,
      },
      completion: { type: 'return' as const, target: 'previous' as const },
    };
    const routes = {
      version: 1 as const,
      routes: [route],
    };

    const next = updatePetActionGroupState(initial, { actionRoutes: routes });
    expect(next.actionRoutes).toEqual(routes);
    expect(next.actionGroupsV2?.groups.find((group) => group.id === 'feedback-shy')?.behavior.trigger.triggerRef)
      .toBe('pet-click.body');
    expect(next.actionGroupsV2?.groups.find((group) => group.id === 'feedback-phone-call')?.behavior.trigger.triggerRef)
      .toBe('pet-click.body');

    savePetPreferences(store, { ...initial, ...next });
    const reloaded = loadPetPreferences(store);
    expect(reloaded.actionRoutes).toEqual(clonePetActionRoutesV1(routes));
    expect(reloaded.actionRoutes?.routes[0]?.completion).toEqual({ type: 'return', target: 'previous' });
    expect(reloaded.triggerBindings['pet-click.body']).toBe('feedback-shy');
  });

  it('prunes a route target only after its action group is removed', () => {
    const initial = loadPetPreferences(storage());
    const route = {
      version: 1 as const,
      routes: [{
        id: 'route:custom-pool',
        trigger: { token: 'pet-click.body' as const },
        selection: {
          type: 'pool' as const,
          actionGroupIds: ['feedback-shy', 'feedback-phone-call'],
          policy: 'shuffle-bag' as const,
          avoidImmediateRepeat: true,
        },
        completion: { type: 'return' as const, target: 'idle' as const },
      }],
    };
    const routed = updatePetActionGroupState(initial, { actionRoutes: route });
    const pruned = updatePetActionGroupState({ ...initial, ...routed }, {
      actionGroupsV2: {
        ...routed.actionGroupsV2!,
        groups: routed.actionGroupsV2!.groups.map((group) => group.id === 'feedback-phone-call'
          ? { ...group, lifecycle: { state: 'removed' as const } }
          : group),
      },
    });
    expect(pruned.actionRoutes?.routes[0]?.selection).toEqual({
      type: 'pool',
      actionGroupIds: ['feedback-shy'],
      policy: 'shuffle-bag',
      avoidImmediateRepeat: true,
    });
    expect(pruned.actionGroupsV2?.groups.find((group) => group.id === 'feedback-phone-call')?.lifecycle.state)
      .toBe('removed');
  });
});
