import { isPetFreeActivityClipSlot, isPetHeadPatClipSlot, isPetMaterialClipRef, type PetMaterialClipRef } from './pet-material-clip';
import {
  clonePetSuiteActionGroupsV2,
  materializePetSuiteActionGroupsV2,
  mergePetSuiteActionGroupsV2FromLegacy,
  projectPetTriggerBindingsFromActionGroupsV2,
  projectPetActionEditorInputsFromActionGroupsV2,
  projectPetSuiteActionGroupsV2,
} from './pet-action-group-v2';
import {
  applyPetActionRoutesToActionGroupsV2TriggerRefs,
  derivePetActionRoutesFromLegacy,
  prunePetActionRoutesForActionGroupsV2,
  projectPetTriggerBindingsFromActionRoutes,
  sanitizePetActionRoutesV1,
} from './pet-action-routes';
import type { PetSuite, PetSuiteClip } from './pet-suite-model';
import { boundPetSuiteClips, sanitizePetSuiteClip } from './pet-suite-clips';
import { createUniquePackageAssetId } from './pet-suite-package-format';
import type { PetActionEditorResolvedActionGroupMaterialPool } from './pet-action-editor-model';
import {
  sanitizeActionEditorActionGroupSettings,
  sanitizeActionEditorSuiteActionGroups,
} from './pet-suite-sanitizers';
import {
  findPetActionTextReferenceIssue,
  sanitizePetActionDescriptions,
  sanitizePetActionLines,
  type PetActionDescription,
  type PetActionLine,
} from './pet-action-lines';

type ActionGroupState = Pick<
  PetSuite,
  | 'provenance'
  | 'appearanceRefs'
  | 'actionEditorActionGroupSettings'
  | 'actionGroups'
  | 'actionGroupsV2'
  | 'actionRoutes'
  | 'createdActionGroups'
  | 'actionGroupMaterialPools'
  | 'removedActionEditorActionGroupIds'
  | 'triggerBindings'
>;

export type PetActionGroupUpdate = Partial<ActionGroupState>;

export function updatePetActionGroupText(
  state: ActionGroupState & Pick<PetSuite, 'clips'>,
  actionGroupId: string,
  patch: { lines?: unknown; descriptions?: unknown },
) {
  const group = state.actionGroupsV2?.groups.find((candidate) => candidate.id === actionGroupId);
  if (!group) throw new Error('Unknown action group');
  const headPat = isPetHeadPatClipSlot(group.behavior.stateGroupId, group.visual.slotRef);
  const checkReferences = (entry: PetActionLine | PetActionDescription) =>
    !(headPat && 'cues' in entry) && !findPetActionTextReferenceIssue(entry, group.visual.materialPool.materials, state.clips);
  const lines = sanitizePetActionLines(patch.lines, { accepts: checkReferences });
  const descriptions = sanitizePetActionDescriptions(patch.descriptions, { accepts: checkReferences });
  if ((patch.lines !== undefined && (!Array.isArray(patch.lines) || lines?.length !== patch.lines.length)) ||
    (patch.descriptions !== undefined && (!Array.isArray(patch.descriptions) || descriptions?.length !== patch.descriptions.length))) {
    throw new Error('动作台词或描述无效，请检查引用、文字和时点。');
  }
  const groups = state.actionGroupsV2!.groups.map((candidate) => candidate.id === actionGroupId
    ? {
        ...candidate,
        ...(lines ? { lines: lines.length ? lines : undefined } : {}),
        ...(descriptions ? { descriptions: descriptions.length ? descriptions : undefined } : {}),
      }
    : candidate);
  return updatePetActionGroupState(state, { actionGroupsV2: { version: 2, groups } });
}


/** Copy an installed definition into an editor draft. Selecting a different
 * suite's identically named clip must not replace other materials' bindings. */
export function bindPetActionMaterialClip(
  suite: PetSuite,
  actionGroupId: string,
  materialId: string,
  selection: { id: string; clip: PetSuiteClip; enabled: boolean } | null,
) {
  const clips = { ...suite.clips };
  let ref: PetMaterialClipRef | null = null;
  if (selection) {
    const clip = sanitizePetSuiteClip(selection.clip);
    if (!clip || !isPetMaterialClipRef({ id: selection.id, enabled: selection.enabled })) {
      throw new Error('Invalid installed clip');
    }
    const existing = Object.keys(clips).find(id => JSON.stringify(sanitizePetSuiteClip(clips[id])) === JSON.stringify(clip));
    const id = existing ?? createUniquePackageAssetId(selection.id, clips);
    clips[id] = clip;
    ref = { id, enabled: selection.enabled };
  }
  const patch = setPetActionMaterialClip({ ...suite, clips }, actionGroupId, materialId, ref);
  return { ...patch, clips: boundPetSuiteClips(clips, patch.actionGroupsV2) };
}

/** Update one canonical binding. The caller supplies a reference from its validated clip table.
 * A null reference detaches the clip; enabled=false still owns that reference. */
export function setPetActionMaterialClip(
  state: ActionGroupState & Pick<PetSuite, 'clips'>,
  actionGroupId: string,
  materialId: string,
  clipRef: PetMaterialClipRef | null,
) {
  const group = state.actionGroupsV2?.groups.find(item => item.id === actionGroupId);
  const target = group?.visual.materialPool.materials.find(item => item.id === materialId);
  if (!group || group.lifecycle.state !== 'active' || !target || (clipRef !== null && !isPetMaterialClipRef(clipRef))) {
    throw new Error(`Invalid clip binding for ${actionGroupId}/${materialId}`);
  }
  // Free activities also accept references from a separately validated table.
  // Only a head pat needs to verify a particular transition kind here.
  const { behavior: { stateGroupId }, visual: { slotRef } } = group;
  const headPat = isPetHeadPatClipSlot(stateGroupId, slotRef);
  if (!isPetFreeActivityClipSlot(stateGroupId, slotRef)
    && !(headPat && (clipRef === null || state.clips?.[clipRef.id]?.kind === 'idle'))) {
    throw new Error(`Invalid clip binding for ${actionGroupId}/${materialId}`);
  }
  const groups = state.actionGroupsV2!.groups.map(item => {
    if (item !== group) return item;
    const pool = item.visual.materialPool;
    const materials = pool.materials.map(material => {
      if (material !== target) return material;
      const { clipRef: _previous, ...still } = material;
      return clipRef ? { ...still, clipRef } : still;
    });
    return { ...item, visual: { ...item.visual, materialPool: { ...pool, materials } } };
  });
  return updatePetActionGroupState(state, { actionGroupsV2: { version: 2, groups } });
}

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
  const materialPools = patch.actionGroupMaterialPools ?? projection.actionGroupMaterialPools;
  // Restoring a removed pool must not carry bindings from the old candidates
  // onto template images (which may have multiple owners in the old pool).
  const suppliedPools = patch.actionGroupMaterialPools &&
    new Set(patch.actionGroupMaterialPools.map(pool => pool.actionGroupId));
  const actionGroupsV2 = patch.actionGroupsV2
    ? clonePetSuiteActionGroupsV2(patch.actionGroupsV2)!
    : hasLegacyUpdate
      ? mergePetSuiteActionGroupsV2FromLegacy({
          ...current,
          ...projection,
          ...patch,
          actionGroups: sanitizeActionEditorSuiteActionGroups(actionGroups, []),
          actionGroupMaterialPools: materialPools,
          existingActionGroupsV2: suppliedPools ? {
            ...canonical,
            groups: canonical.groups.map(group => suppliedPools.has(group.id) ? group : {
              ...group, visual: { ...group.visual, materialPool: { materials: [] } },
            }),
          } : canonical,
          materializeLegacyMaterialIds: true,
          preserveExistingTriggers: patch.triggerBindings === undefined,
        })
      : canonical;
  // Canonical route write path: an explicit actionRoutes patch is the new
  // truth (V2 trigger refs and legacy bindings are re-projected from it);
  // a legacy triggerBindings patch re-derives the routes once; group
  // membership changes only prune dangling route targets; material edits
  // leave routes untouched.
  const existingById = new Map(canonical.groups.map((group) => [group.id, group]));
  let actionRoutes = current.actionRoutes;
  if (patch.actionRoutes !== undefined) {
    // A malformed route patch is rejected by the compatibility boundary and
    // must not erase the last known canonical route graph.
    actionRoutes = sanitizePetActionRoutesV1(patch.actionRoutes) ?? current.actionRoutes;
  } else if (patch.triggerBindings !== undefined) {
    actionRoutes = derivePetActionRoutesFromLegacy({
      actionGroupsV2,
      triggerBindings: patch.triggerBindings,
    });
  } else if (
    patch.actionGroups !== undefined ||
    patch.createdActionGroups !== undefined ||
    patch.removedActionEditorActionGroupIds !== undefined ||
    patch.actionGroupsV2 !== undefined
  ) {
    const hasLegacyActionProjectionPatch = patch.actionGroups !== undefined ||
      patch.createdActionGroups !== undefined ||
      patch.actionGroupMaterialPools !== undefined ||
      patch.removedActionEditorActionGroupIds !== undefined ||
      patch.actionEditorActionGroupSettings !== undefined;
    const hasNewGroupSet = !current.actionGroupsV2 ||
      actionGroupsV2.groups.length !== current.actionGroupsV2.groups.length;
    // A candidate-only edit supplies a full V2 snapshot too. Its one triggerRef
    // per group cannot reconstruct extra legacy bindings to that same group.
    // Only infer bindings from a V2-only patch if it changed the trigger graph.
    const changedTrigger = actionGroupsV2.groups.some(group => {
      const previous = existingById.get(group.id);
      return !previous || group.lifecycle.state !== previous.lifecycle.state ||
        group.behavior.trigger.triggerRef !== previous.behavior.trigger.triggerRef;
    });
    const deriveFromV2 = patch.actionGroupsV2 !== undefined &&
      (hasNewGroupSet || (!hasLegacyActionProjectionPatch && (!current.triggerBindings || changedTrigger)));
    actionRoutes = actionRoutes
      ? prunePetActionRoutesForActionGroupsV2(actionRoutes, actionGroupsV2)
      : derivePetActionRoutesFromLegacy({
          actionGroupsV2,
          triggerBindings: deriveFromV2
            ? projectPetTriggerBindingsFromActionGroupsV2(actionGroupsV2, current.triggerBindings)
            : current.triggerBindings,
        });
  }
  // Routes own trigger relations. Re-apply them after every group update so
  // the lossy V2 triggerRef projection can never drift from a multi-target
  // route graph.
  const routedActionGroupsV2 = (patch.actionRoutes !== undefined || current.actionRoutes !== undefined) && actionRoutes
    ? applyPetActionRoutesToActionGroupsV2TriggerRefs(actionGroupsV2, actionRoutes)
    : actionGroupsV2;
  if (!patch.actionGroupsV2) {
    routedActionGroupsV2.groups = routedActionGroupsV2.groups.map((group) => {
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
          (!changedGroup.assetRef && changedGroup.imageSrc !== legacyGroup.imageSrc));
      const replacementPool = imageChanged ? projectPetSuiteActionGroupsV2({
        appearanceRefs: {},
        actionEditorActionGroupSettings: {},
        actionGroups: [{ ...changedGroup, source: 'user' }],
      }).groups[0]?.visual.materialPool : undefined;
      const display = { ...previous.display, ...(group.display.name ? { name: group.display.name } : {}) };
      if (changedGroup && Object.prototype.hasOwnProperty.call(changedGroup, 'description')) {
        const description = changedGroup.description?.trim();
        if (description) display.description = description;
        else delete display.description;
      }
      return {
        ...group,
        source: previous.source,
        display,
        visual: materialChanged
          ? group.visual
          : { ...group.visual, materialPool: replacementPool ?? previous.visual.materialPool },
      };
    });
  }
  const next = projectPetActionGroupState({
    ...current,
    ...patch,
    actionGroupsV2: routedActionGroupsV2,
    ...(actionRoutes ? { actionRoutes } : {}),
  });
  const triggerBindings = actionRoutes
    ? projectPetTriggerBindingsFromActionRoutes(actionRoutes, next.triggerBindings)
    : next.triggerBindings;
  return {
    actionGroupsV2: next.actionGroupsV2,
    ...(actionRoutes ? { actionRoutes } : {}),
    actionGroups: next.actionGroups,
    createdActionGroups: next.createdActionGroups,
    actionEditorActionGroupSettings: next.actionEditorActionGroupSettings,
    actionGroupMaterialPools: next.actionGroupMaterialPools,
    removedActionEditorActionGroupIds: next.removedActionEditorActionGroupIds,
    triggerBindings,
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
