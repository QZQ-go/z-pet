import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { compilePetClipPages } from "../asset-store/pet-clip-assets";
import { computePreferencesMutationFingerprint } from "../state/pet-preferences-repository";
import type { PetRuntimeActionGroup, PetRuntimeClipSource, PetRuntimeCompiledClip } from "../runtime/pet-runtime-contract";
import type { PetSuite } from "../suite/pet-suite-model";
import { isPetClipSlotAllowed } from "../suite/pet-material-clip";

/** Observe late registry hydration even when the suite and page IDs haven't changed. */
export function clipPageVersions(clips: PetSuite["clips"], registry: InstalledAssetRegistry = {}) {
  return Object.values(clips ?? {}).flatMap(clip => clip.pages.map(ref => {
    const entry = ref.type === "user" ? registry[ref.assetId] : undefined;
    return [ref.type, ref.assetId, entry?.src, entry?.geometryMetadata?.assetIdentity?.sha256];
  }));
}

export function createRuntimeClipSource(
  suiteId: string | undefined,
  idleSrc: string,
  clips: PetSuite["clips"],
  groups: readonly PetRuntimeActionGroup[],
  registry: InstalledAssetRegistry = {},
): PetRuntimeClipSource | undefined {
  if (!suiteId || !clips) return;
  const bindings: PetRuntimeClipSource["bindings"][number][] = [];
  for (const group of groups) {
    if (group.suiteId !== suiteId) continue;
    for (const material of group.materialPool.enabledMaterials) {
      if (material.enabled && material.src && material.clipRef?.enabled
        && isPetClipSlotAllowed(group.summary.stateGroupId, group.slot, clips[material.clipRef.id]?.kind)) {
        bindings.push({actionGroupId: group.id, materialId: material.id, clipId: material.clipRef.id, slot: group.slot});
      }
    }
  }
  // Capture the page sources now. A newly installed version may use the
  // same clip ID, but cannot change the URLs behind an accepted request.
  const compiled: PetRuntimeCompiledClip[] = [];
  for (const [id, value] of Object.entries(clips)) {
    const pages = compilePetClipPages(value, registry);
    if (!pages) continue;
    const {kind, width, height, alignment, fps, frameCount, columns, rows, idleSha256, entryIdleSha256} = value;
    compiled.push({id, kind, width, height, alignment: {...alignment}, fps, frameCount, columns, rows,
      idleSha256, entryIdleSha256, pages});
  }
  const revision = computePreferencesMutationFingerprint({suiteId, idleSrc, clips: compiled, bindings});
  return {revision, suiteId, idleSrc, bindings, clips: compiled};
}
