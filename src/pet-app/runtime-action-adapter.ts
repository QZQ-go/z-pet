import type { PetActionEditorActionGroup } from "../suite/pet-action-editor-model";
import type {
  PetRuntimeActionGroup,
  PetRuntimeActionGroupMaterial,
} from "../runtime/pet-runtime-contract";

/**
 * One-way boundary from the editor read model into the runtime DTO.  Keep the
 * mapping explicit so adding an authoring field cannot silently expand the
 * runtime contract.
 */
export function compilePetRuntimeActionGroup(
  group: PetActionEditorActionGroup,
  suiteId?: string,
): PetRuntimeActionGroup {
  const compileMaterial = (
    material: PetActionEditorActionGroup["materialPool"]["materials"][number],
  ): PetRuntimeActionGroupMaterial => ({
    id: material.id,
    ...(material.clipRef ? { clipRef: { ...material.clipRef } } : {}),
    assetRef: material.assetRef,
    src: material.src,
    enabled: material.enabled,
    ...(material.label !== undefined ? { label: material.label } : {}),
    isLegacySingleMaterial: material.isLegacySingleMaterial,
  });
  const materialPool = group.materialPool;
  const materials = materialPool.materials.map(compileMaterial);
  const enabledMaterials = materialPool.enabledMaterials.map(compileMaterial);
  const coverMaterial = materialPool.coverMaterial
    ? compileMaterial(materialPool.coverMaterial)
    : null;

  return {
    id: group.id,
    ...(suiteId ? { suiteId } : {}),
    slot: group.slot,
    editable: {
      durationMs: group.editable.durationMs,
      selectedAppliedActionId: group.editable.selectedAppliedActionId,
    },
    materialPool: {
      actionGroupId: materialPool.actionGroupId,
      coverMaterial,
      enabledMaterials,
      materials,
      usesLegacySingleMaterial: materialPool.usesLegacySingleMaterial,
    },
    ...(group.resolvedVisual
      ? {
          resolvedVisual: {
            src: group.resolvedVisual.src,
            hitTestSrc: group.resolvedVisual.hitTestSrc,
            assetKey: group.resolvedVisual.assetKey,
          },
        }
      : {}),
    summary: {
      stateGroupId: group.summary.stateGroupId,
      selectedTemplateFailureReason: group.summary.selectedTemplateFailureReason,
      hasRuntimeAction: group.summary.hasRuntimeAction,
      previewRuntimePlaybackType: group.summary.previewRuntimePlaybackType,
      ...(group.summary.selectedAppliedActionLabel !== undefined
        ? { selectedAppliedActionLabel: group.summary.selectedAppliedActionLabel }
        : {}),
      runtimeSelectedAppliedActionId: group.summary.runtimeSelectedAppliedActionId,
      selectedAppliedActionId: group.summary.selectedAppliedActionId,
    },
    ...(group.source ? { source: group.source } : {}),
  };
}

export function compilePetRuntimeActionGroups(
  groups: readonly PetActionEditorActionGroup[],
  suiteId?: string,
): PetRuntimeActionGroup[] {
  return groups.map(group => compilePetRuntimeActionGroup(group, suiteId));
}
