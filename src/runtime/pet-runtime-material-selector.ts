import { isPetClickSource } from "./pet-feedback-target";
import type {
  PetRuntimeActionGroup,
  PetRuntimeActionGroupMaterial,
  PetRuntimeMaterialSelection,
  PetRuntimeMaterialSource,
} from "./pet-runtime-contract";

export interface SelectedPetRuntimeActionGroup extends PetRuntimeActionGroup {
  selection?: PetRuntimeMaterialSelection;
}

interface RuntimeMaterialShuffleBag {
  signature: string;
  remainingMaterialIds: string[];
  lastMaterialId: string | null;
}

export function createPetRuntimeMaterialSelector(random: () => number) {
  const materialShuffleBags = new Map<string, RuntimeMaterialShuffleBag>();

  function selectMaterial(
    actionGroup: PetRuntimeActionGroup | null,
    materialId?: string,
    source: PetRuntimeMaterialSource = "command",
  ): SelectedPetRuntimeActionGroup | null {
    if (!actionGroup) return null;

    const candidates = actionGroup.materialPool.enabledMaterials.filter(
      (material) => material.enabled && material.src,
    );
    const pinnedMaterial = materialId === undefined
      ? undefined
      : candidates.find((material) => material.id === materialId);
    // A speaking lease tolerates a stale preference. An explicit replay must
    // never substitute another material or consume a random draw on failure.
    if (materialId !== undefined && !pinnedMaterial && source !== "presence") return null;
    if (!candidates.length) return actionGroup;
    if (actionGroup.materialPool.usesLegacySingleMaterial) {
      // Keep the slot renderer and its original visual key. A single portrait
      // still has a playback lifetime, even without a shuffle bag.
      if (source !== "automatic" && source !== "preview" && !isPetClickSource(source)) {
        return actionGroup;
      }
      return {
        ...actionGroup,
        selection: {
          suiteId: actionGroup.suiteId, actionGroupId: actionGroup.id, materialId: candidates[0].id,
          kind: "static", source, reason: "unbound",
        },
      };
    }

    const selectedMaterial = pinnedMaterial
      ?? drawRuntimeMaterialFromShuffleBag({
        bagKey: JSON.stringify([actionGroup.suiteId, actionGroup.id]),
        candidates,
      });
    if (!selectedMaterial.src) {
      return actionGroup;
    }

    const identity = {
      suiteId: actionGroup.suiteId,
      actionGroupId: actionGroup.id,
      materialId: selectedMaterial.id,
      source,
    };
    const clipRef = selectedMaterial.clipRef;
    const clipRequested = source === "automatic" || (source === "preview" && pinnedMaterial !== undefined)
      || (actionGroup.slot === "feedback-head-pat" && isPetClickSource(source));
    return {
      ...actionGroup,
      selection: clipRef?.enabled && clipRequested
        ? { ...identity, kind: "clip-candidate", clipRef: { ...clipRef } }
        : {
            ...identity, kind: "static",
            ...(clipRef ? { clipRef: { ...clipRef } } : {}),
            reason: !clipRef ? "unbound" : !clipRef.enabled ? "disabled" : "source-not-eligible",
          },
      resolvedVisual: {
        src: selectedMaterial.src,
        hitTestSrc: selectedMaterial.src,
        assetKey: selectedMaterial.id,
      },
    };
  }

  function drawRuntimeMaterialFromShuffleBag({
    bagKey,
    candidates,
  }: {
    bagKey: string;
    candidates: PetRuntimeActionGroupMaterial[];
  }): PetRuntimeActionGroupMaterial {
    const candidateById = new Map(
      candidates.map((material) => [material.id, material]),
    );
    const signature = createRuntimeMaterialPoolSignature(candidates);
    const existingBag = materialShuffleBags.get(bagKey);
    const bag =
      existingBag && existingBag.signature === signature
        ? existingBag
        : {
            signature,
            remainingMaterialIds: [],
            lastMaterialId: existingBag?.lastMaterialId ?? null,
          };

    if (bag.remainingMaterialIds.length === 0) {
      bag.remainingMaterialIds = createShuffledRuntimeMaterialIds({
        candidates,
        previousMaterialId: bag.lastMaterialId,
      });
    }

    const selectedMaterialId = bag.remainingMaterialIds.shift();
    const selectedMaterial =
      (selectedMaterialId ? candidateById.get(selectedMaterialId) : undefined) ??
      candidates[0];

    bag.lastMaterialId = selectedMaterial.id;
    materialShuffleBags.set(bagKey, bag);

    return selectedMaterial;
  }

  function createRuntimeMaterialPoolSignature(
    candidates: PetRuntimeActionGroupMaterial[],
  ): string {
    // Editing a binding alone must not restart an in-progress material round.
    return JSON.stringify(candidates.map(({ id, src }) => [id, src]));
  }

  function createShuffledRuntimeMaterialIds({
    candidates,
    previousMaterialId,
  }: {
    candidates: PetRuntimeActionGroupMaterial[];
    previousMaterialId: string | null;
  }): string[] {
    const materialIds = candidates.map((material) => material.id);
    for (let index = materialIds.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.min(
        index,
        Math.max(0, Math.floor(random() * (index + 1))),
      );
      [materialIds[index], materialIds[swapIndex]] = [
        materialIds[swapIndex],
        materialIds[index],
      ];
    }

    if (
      materialIds.length > 1 &&
      previousMaterialId !== null &&
      materialIds[0] === previousMaterialId
    ) {
      [materialIds[0], materialIds[1]] = [materialIds[1], materialIds[0]];
    }

    return materialIds;
  }

  return selectMaterial;
}
