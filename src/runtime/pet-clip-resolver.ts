import { createRuntimePetClipReaders, matchesPetClipIdle } from "../asset-store/pet-clip-assets";
import { isPetClickSource } from "./pet-feedback-target";
import type { PetClipCandidate, PetRuntimeClipSource, PetRuntimeClipResolution, PetRuntimeCompiledClip } from "./pet-runtime-contract";

/** An optional pose check must leave time for the usual flip if the idle file stalls. */
async function matchesOptionalEntry(record: PetRuntimeCompiledClip, idleSrc: string, signal: AbortSignal) {
  const check = new AbortController();
  const cancel = () => check.abort();
  signal.addEventListener("abort", cancel, {once: true});
  const timeout = setTimeout(cancel, 500);
  try {
    return await matchesPetClipIdle(record, idleSrc, check.signal);
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", cancel);
  }
}

/** Resolve only the accepted material against its own immutable resource set.
 * The source is data. Each playback creates private readers after the checks. */
export async function resolveClip(
  source: PetRuntimeClipSource,
  selection: PetClipCandidate,
  version: string,
  signal: AbortSignal,
): Promise<PetRuntimeClipResolution> {
  const id = selection.clipRef.id;
  const touch = isPetClickSource(selection.source);
  const slot = touch ? "feedback-head-pat" : "free-activity";
  if (signal.aborted || version !== source.revision || selection.suiteId !== source.suiteId || !selection.clipRef.enabled
    || (!touch && selection.source !== "automatic" && selection.source !== "preview")
    || !source.bindings.some(binding => binding.actionGroupId === selection.actionGroupId
      && (selection.source === "preview" || binding.slot === slot)
      && binding.materialId === selection.materialId && binding.clipId === id)) {
    return {ok: false, reason: "stale"};
  }
  const record = source.clips.find(clip => clip.id === id);
  if (!record) return {ok: false, reason: "missing"};
  const {kind, width, height, fps, frameCount, columns, rows, pages} = record;
  const alignment = {...record.alignment};
  const readers = createRuntimePetClipReaders(record, pages);
  try {
    if (kind === "idle" && !await matchesPetClipIdle(record, source.idleSrc, signal)) return {ok: false, reason: "idle-mismatch"};
    const entryIdleMatch = kind === "flip" && !!record.entryIdleSha256 && await matchesOptionalEntry(record, source.idleSrc, signal);
    if (signal.aborted) return {ok: false, reason: "stale"};
    return {ok: true, entryIdleMatch, description: {
      kind, width, height, alignment, fps, frameCount, columns, rows, pageCount: pages.length, ...readers,
    }};
  } catch {
    return {ok: false, reason: signal.aborted ? "stale" : "read-failed"};
  }
}
