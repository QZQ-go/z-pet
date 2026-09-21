import {
  clonePetSuiteActionGroupsV2,
  materializePetSuiteActionGroupsV2,
  mergePetSuiteActionGroupsV2FromLegacy,
  projectPetActionEditorInputsFromActionGroupsV2,
  projectPetSuiteActionGroupsV2,
} from './pet-action-group-v2';
import type { PetSuite } from '../state/pet-preferences-types';
import type { PetActionEditorResolvedActionGroupMaterialPool } from './pet-action-editor-model';
import {
  sanitizeActionEditorActionGroupSettings,
  sanitizeActionEditorSuiteActionGroups,
} from '../state/pet-preferences-sanitizers';
import { createDefaultSystemSuiteActionGroupMaterialPools } from '../state/pet-system-suite-template';

type ActionGroupState = Pick<
  PetSuite,
  | 'provenance'
  | 'appearanceRefs'
  | 'actionEditorActionGroupSettings'
  | 'actionGroups'
  | 'actionGroupsV2'
  | 'createdActionGroups'
  | 'actionGroupMaterialPools'
  | 'removedActionEditorActionGroupIds'
  | 'triggerBindings'
>;

export type PetActionGroupUpdate = Partial<ActionGroupState>;

// Old editor commands are accepted here; their unchanged projections never rebuild V2.
export function updatePetActionGroupState(
  current: ActionGroupState,
  patch: PetActionGroupUpdate,
): Omit<ActionGroupState, 'appearanceRefs' | 'provenance'> {
  const canonical = clonePetSuiteActionGroupsV2(current.actionGroupsV2) ??
    materializePetSuiteActionGroupsV2(projectPetSuiteActionGroupsV2(current));
  const projection = projectPetActionEditorInputsFromActionGroupsV2(canonical)!;
  let actionGroups = patch.actionGroups ?? projection.actionGroups ?? [];

  if (patch.createdActionGroups && !patch.actionGroups) {
    const userIds = new Set(projection.createdActionGroups.map((group) => group.id));
    actionGroups = [
      ...actionGroups.filter((group) => !userIds.has(group.id)),
      ...patch.createdActionGroups.map((group) => ({ ...group, source: 'user' as const })),
    ];
  }
  if (patch.actionEditorActionGroupSettings && !patch.actionGroups) {
    const settings = sanitizeActionEditorActionGroupSettings(patch.actionEditorActionGroupSettings);
    actionGroups = actionGroups.map((group) => {
      const setting = settings[group.visualSlot];
      return group.source !== 'user' && setting ? { ...group, ...setting } : group;
    });
  }
  if (patch.removedActionEditorActionGroupIds) {
    const removed = new Set(patch.removedActionEditorActionGroupIds);
    actionGroups = actionGroups.filter((group) => !removed.has(group.id));
  }

  const hasLegacyUpdate = patch.actionGroups !== undefined ||
    patch.createdActionGroups !== undefined ||
    patch.actionEditorActionGroupSettings !== undefined ||
    patch.actionGroupMaterialPools !== undefined ||
    patch.removedActionEditorActionGroupIds !== undefined ||
    patch.triggerBindings !== undefined;
  // Removing a legacy pool entry is the existing "restore default" command.
  const materialPools = patch.actionGroupMaterialPools && current.provenance?.type === 'template-seeded'
    ? [
        ...patch.actionGroupMaterialPools,
        ...createDefaultSystemSuiteActionGroupMaterialPools().filter((pool) =>
          !patch.actionGroupMaterialPools!.some((candidate) => candidate.actionGroupId === pool.actionGroupId)),
      ]
    : patch.actionGroupMaterialPools ?? projection.actionGroupMaterialPools;
  const actionGroupsV2 = patch.actionGroupsV2
    ? clonePetSuiteActionGroupsV2(patch.actionGroupsV2)!
    : hasLegacyUpdate
      ? mergePetSuiteActionGroupsV2FromLegacy({
          ...current,
          ...projection,
          ...patch,
          actionGroups: sanitizeActionEditorSuiteActionGroups(actionGroups, []),
          actionGroupMaterialPools: materialPools,
          existingActionGroupsV2: canonical,
          materializeLegacyMaterialIds: true,
          preserveExistingTriggers: patch.triggerBindings === undefined,
        })
      : canonical;
  const existingById = new Map(canonical.groups.map((group) => [group.id, group]));
  if (!patch.actionGroupsV2) {
    actionGroupsV2.groups = actionGroupsV2.groups.map((group) => {
      const previous = existingById.get(group.id);
      if (!previous) return group;
      const nextPool = patch.actionGroupMaterialPools?.find((pool) => pool.actionGroupId === group.id);
      const previousPool = projection.actionGroupMaterialPools.find((pool) => pool.actionGroupId === group.id);
      const materialChanged = patch.actionGroupMaterialPools !== undefined &&
        JSON.stringify(nextPool) !== JSON.stringify(previousPool);
      const changedGroup = (patch.createdActionGroups ?? patch.actionGroups)?.find(
        (candidate) => candidate.id === group.id,
      );
      const legacyGroup = [...current.createdActionGroups, ...(current.actionGroups ?? [])].find(
        (candidate) => candidate.id === group.id,
      );
      const imageChanged = changedGroup && legacyGroup &&
        (JSON.stringify(changedGroup.assetRef) !== JSON.stringify(legacyGroup.assetRef) ||
          changedGroup.imageSrc !== legacyGroup.imageSrc);
      const replacementPool = imageChanged ? projectPetSuiteActionGroupsV2({
        appearanceRefs: {},
        actionEditorActionGroupSettings: {},
        actionGroups: [{ ...changedGroup, source: 'user' }],
      }).groups[0]?.visual.materialPool : undefined;
      return {
        ...group,
        source: previous.source,
        display: { ...previous.display, ...(group.display.name ? { name: group.display.name } : {}) },
        visual: materialChanged
          ? group.visual
          : { ...group.visual, materialPool: replacementPool ?? previous.visual.materialPool },
      };
    });
  }
  const next = projectPetActionGroupState({ ...current, ...patch, actionGroupsV2 });
  return {
    actionGroupsV2: next.actionGroupsV2,
    actionGroups: next.actionGroups,
    createdActionGroups: next.createdActionGroups,
    actionEditorActionGroupSettings: next.actionEditorActionGroupSettings,
    actionGroupMaterialPools: next.actionGroupMaterialPools,
    removedActionEditorActionGroupIds: next.removedActionEditorActionGroupIds,
    triggerBindings: next.triggerBindings,
  };
}

export function projectPetActionGroupState<T extends ActionGroupState>(state: T): T {
  const projection = projectPetActionEditorInputsFromActionGroupsV2(state.actionGroupsV2);
  if (!projection) {
    return state;
  }
  const legacyById = new Map([
    ...(state.actionGroups ?? []),
    ...state.createdActionGroups,
  ].map((group) => [group.id, group]));
  const canonicalById = new Map(state.actionGroupsV2?.groups.map((group) => [group.id, group]));
  const restoreSource = <G extends { id: string }>(group: G): G => {
    const legacy = legacyById.get(group.id);
    const assetRef = canonicalById.get(group.id)?.visual.materialPool.materials[0]?.assetRef;
    return {
      ...group,
      ...(assetRef ? { assetRef } : {}),
      ...(legacy?.imageSrc ? { imageSrc: legacy.imageSrc } : {}),
    };
  };
  const settings = { ...state.actionEditorActionGroupSettings };
  for (const group of projection.actionGroups ?? []) {
    if (group.source !== 'user' && settings[group.visualSlot]) {
      settings[group.visualSlot] = {
        durationMs: group.durationMs,
        selectedAppliedActionId: group.selectedAppliedActionId,
      };
    }
  }
  const resolvedPoolsById = new Map(
    (state.actionGroupMaterialPools ?? []).map((pool) => [
      pool.actionGroupId, pool as PetActionEditorResolvedActionGroupMaterialPool,
    ]),
  );
  const actionGroupMaterialPools = projection.actionGroupMaterialPools.map((pool) => {
    const previous = resolvedPoolsById.get(pool.actionGroupId);
    const resolvedMaterialSources: Partial<Record<string, string>> = {};
    for (const { assetRef } of pool.materialRefs) {
      const src = previous?.resolvedMaterialSources?.[assetRef.assetId];
      if (assetRef.type === 'user' && src && previous?.materialRefs.some((material) =>
        material.assetRef.type === assetRef.type && material.assetRef.assetId === assetRef.assetId)) {
        resolvedMaterialSources[assetRef.assetId] = src;
      }
    }
    return Object.keys(resolvedMaterialSources).length > 0
      ? { ...pool, resolvedMaterialSources }
      : pool;
  });
  return {
    ...state,
    ...projection,
    actionGroupMaterialPools,
    actionEditorActionGroupSettings: settings,
    actionGroups: projection.actionGroups?.map(restoreSource),
    createdActionGroups: projection.createdActionGroups.map(restoreSource),
  };
}
