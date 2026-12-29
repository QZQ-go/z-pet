import { createRuntimePetClipReaders, matchesPetClipIdle } from "../asset-store/pet-clip-assets";
import type { PetClipCandidate, PetRuntimeClipSource, PetRuntimeClipResolution } from "./pet-runtime-contract";

/** Resolve only the accepted material against its own immutable resource set.
 * The source is data. Each playback creates private readers after the checks. */
export async function resolveClip(
  source: PetRuntimeClipSource,
  selection: PetClipCandidate,
  version: string,
  signal: AbortSignal,
): Promise<PetRuntimeClipResolution> {
  const id = selection.clipRef.id;
  if (signal.aborted || version !== source.revision || selection.suiteId !== source.suiteId || !selection.clipRef.enabled
    || (selection.source !== "automatic" && selection.source !== "preview")
    || !source.bindings.some(binding => binding.actionGroupId === selection.actionGroupId
      && binding.materialId === selection.materialId && binding.clipId === id)) {
    return {ok: false, reason: "stale"};
  }
  const record = source.clips.find(clip => clip.id === id);
  if (!record) return {ok: false, reason: "missing"};
  const {kind, width, height, fps, frameCount, columns, rows, pages} = record;
  const alignment = {...record.alignment};
  const readers = createRuntimePetClipReaders(record, pages);
  try {
    if (!await matchesPetClipIdle(record, source.idleSrc, signal)) return {ok: false, reason: "idle-mismatch"};
    if (signal.aborted) return {ok: false, reason: "stale"};
    return {ok: true, description: {
      kind, width, height, alignment, fps, frameCount, columns, rows, pageCount: pages.length, ...readers,
    }};
  } catch {
    return {ok: false, reason: signal.aborted ? "stale" : "read-failed"};
  }
}
