import type {
  PetRuntimeActionGroup,
  PetRuntimeActionGroupMaterial,
} from "./pet-runtime-contract";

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
  ): PetRuntimeActionGroup | null {
    if (!actionGroup || actionGroup.materialPool.usesLegacySingleMaterial) {
      return actionGroup;
    }

    const candidates = actionGroup.materialPool.enabledMaterials.filter(
      (material) => material.src,
    );
    if (candidates.length === 0) {
      return actionGroup;
    }

    // A pinned material is a deliberate replay of an earlier choice. It does
    // not touch the shuffle bag, so a random draw later is unaffected.
    const pinnedMaterial = materialId === undefined
      ? undefined
      : candidates.find((material) => material.id === materialId);
    const selectedMaterial = pinnedMaterial
      ?? drawRuntimeMaterialFromShuffleBag({
        actionGroupId: actionGroup.id,
        candidates,
      });
    if (!selectedMaterial.src) {
      return actionGroup;
    }

    return {
      ...actionGroup,
      resolvedVisual: {
        src: selectedMaterial.src,
        hitTestSrc: selectedMaterial.src,
        assetKey: selectedMaterial.id,
      },
    };
  }

  function drawRuntimeMaterialFromShuffleBag({
    actionGroupId,
    candidates,
  }: {
    actionGroupId: string;
    candidates: PetRuntimeActionGroupMaterial[];
  }): PetRuntimeActionGroupMaterial {
    const candidateById = new Map(
      candidates.map((material) => [material.id, material]),
    );
    const signature = createRuntimeMaterialPoolSignature(candidates);
    const existingBag = materialShuffleBags.get(actionGroupId);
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
    materialShuffleBags.set(actionGroupId, bag);

    return selectedMaterial;
  }

  function createRuntimeMaterialPoolSignature(
    candidates: PetRuntimeActionGroupMaterial[],
  ): string {
    return candidates
      .map((material) => `${material.id}:${material.src ?? ""}`)
      .join("|");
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
