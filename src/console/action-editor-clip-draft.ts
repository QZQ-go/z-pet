import { createPetClipReaders } from "../asset-store/pet-clip-assets";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { DEFAULT_INSTALLED_ASSET_STORE_INDEX, type InstalledAssetStoreIndex } from "../asset-store/pet-installed-asset-store";
import { planPetSuitePackageExport, type SuiteExportIssue } from "../suite/pet-suite-package-export";
import { ZPET_PACKAGE_LIMITS } from "../suite/pet-suite-package-format";
import { createSuitePackageForExport } from "../suite/pet-suite-portable";
import { computePreferencesMutationFingerprint } from "../state/pet-preferences-repository";
import { PetPreferencesMutationConflictError } from "../state/pet-preferences-repository-service";
import { updateSuiteById } from "../state/pet-preferences-service-state";
import { assertPetSuiteWritable } from "../suite/pet-suite-policy";
import type { PetPreferences } from "../state/pet-preferences";
import { bindPetActionMaterialClip, updatePetActionGroupState } from "../suite/pet-action-group-updates";
import type { PetActionGroupMaterialV2 } from "../suite/pet-action-group-v2";
import type { PetActionDescription, PetActionLine } from "../suite/pet-action-lines";
import type { PetSuite, PetSuiteClip, SuiteAssetRef } from "../suite/pet-suite-model";
import { isPetClipSlotAllowed, isPetHeadPatClipSlot } from "../suite/pet-material-clip";

export interface ClipTarget {
  actionGroupId: string;
  materialId: string;
}

export const CLIP_KIND_LABELS = { idle: "静息衔接", flip: "翻牌演出" };

export function describeClip(clip: PetSuiteClip): string {
  const seconds = Number((clip.frameCount / clip.fps).toFixed(2));
  return `${CLIP_KIND_LABELS[clip.kind]} · ${seconds} 秒`;
}

export function clipMaterials(suite: PetSuite) {
  return (suite.actionGroupsV2?.groups ?? []).flatMap(group => {
    const { behavior: { stateGroupId }, visual: { slotRef } } = group;
    if (group.lifecycle.state !== "active" || !isPetClipSlotAllowed(stateGroupId, slotRef, "idle")) return [];
    const headPat = isPetHeadPatClipSlot(stateGroupId, slotRef);
    return group.visual.materialPool.materials.map((material, index) => {
      const actionName = group.display.name || suite.actionGroups?.find(item => item.id === group.id)?.name
        || (headPat ? "摸头" : "自由活动");
      const number = group.visual.materialPool.materials.length > 1 ? ` · 素材 ${index + 1}` : "";
      const name = material.label ? `${actionName} · ${material.label}` : actionName + number;
      const clipId = material.clipRef?.id;
      const clip = clipId && suite.clips && Object.prototype.hasOwnProperty.call(suite.clips, clipId)
          ? suite.clips[clipId] : undefined;
      return {
        actionGroupId: group.id, materialId: material.id, material, name, headPat,
        clip: clip && isPetClipSlotAllowed(stateGroupId, slotRef, clip.kind) ? clip : undefined,
      };
    });
  });
}

export function installedClipChoices(suites: readonly PetSuite[]) {
  return suites.flatMap(suite => {
    const seen = new Set<string>();
    return clipMaterials(suite).flatMap(({ material, name, clip }) => {
      const id = material.clipRef?.id;
      if (!id || !clip) return [];
      // The binding owns the title and portrait. Keep distinct presentations of a shared clip.
      const key = JSON.stringify([id, name, material.assetRef.type, material.assetRef.assetId]);
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ id, name, suiteName: suite.name, clip, assetRef: material.assetRef }];
    });
  });
}

export function sameClipTarget(left: ClipTarget, right: ClipTarget): boolean {
  return left.actionGroupId === right.actionGroupId && left.materialId === right.materialId;
}

/** With a clip id, only the sequence on this exact binding will be removed.
 * Removing the material itself also affects its still lines and description. */
export function clipTextReferences(
  suite: PetSuite, target: ClipTarget, clipId?: string,
  text: { lines?: PetActionLine[]; descriptions?: PetActionDescription[] } | undefined =
    suite.actionGroupsV2?.groups.find(group => group.id === target.actionGroupId),
): string[] {
  const references: string[] = [];
  for (const item of [...(text?.lines ?? []), ...(text?.descriptions ?? [])]) {
    if (item.materialId !== target.materialId) continue;
    if ("cues" in item) {
      if (clipId !== undefined && item.clipId !== clipId) continue;
      for (const cue of item.cues) {
        const value = "text" in cue ? cue.text : cue.description;
        if (!value.trim()) continue;
        const label = "text" in cue ? "台词" : "阶段描述";
        const time = Number.isSafeInteger(cue.atMs) && cue.atMs >= 0 ? `${cue.atMs / 1000} 秒 · ` : "";
        references.push(`${time}${label}「${value}」`);
      }
    } else if (clipId === undefined) {
      references.push("text" in item ? `台词「${item.text}」` : `素材描述「${item.description}」`);
    }
  }
  return references;
}

/** Canonical copies retain cover, ordering, weight, tags and same-image siblings.
 * Always project the draft back to the view model before building a trial. */
function editMaterials(
  suite: PetSuite,
  edit: (material: PetActionGroupMaterialV2, groupId: string) => PetActionGroupMaterialV2,
): PetSuite {
  const groups = suite.actionGroupsV2!.groups.map(group => {
    if (group.lifecycle.state !== "active" || !isPetClipSlotAllowed(group.behavior.stateGroupId, group.visual.slotRef, "idle")) return group;
    const pool = group.visual.materialPool;
    const materials = pool.materials.map(material => edit(material, group.id));
    return { ...group, visual: { ...group.visual, materialPool: { ...pool, materials } } };
  });
  return { ...suite, ...updatePetActionGroupState(suite, { actionGroupsV2: { version: 2, groups } }) };
}

export function selectMaterialClip(
  suite: PetSuite, target: ClipTarget, choice: { id: string; clip: PetSuiteClip } | null,
): PetSuite {
  const patch = bindPetActionMaterialClip(suite, target.actionGroupId, target.materialId,
    choice && { id: choice.id, clip: choice.clip, enabled: true });
  // The binding update owns a cloned group. Keep the draft valid for export
  // checks before saving, and leave the original suite available for cancel.
  const group = patch.actionGroupsV2!.groups.find(item => item.id === target.actionGroupId)!;
  const binding = group.visual.materialPool.materials.find(item => item.id === target.materialId)!.clipRef;
  const keep = (entry: PetActionLine | PetActionDescription) =>
    !("cues" in entry) || entry.materialId !== target.materialId || entry.clipId === binding?.id;
  if (group.lines) {
    group.lines = group.lines.filter(keep);
    if (!group.lines.length) delete group.lines;
  }
  if (group.descriptions) {
    group.descriptions = group.descriptions.filter(keep);
    if (!group.descriptions.length) delete group.descriptions;
  }
  return { ...suite, ...patch };
}

export function replaceMaterialPortrait(
  suite: PetSuite, target: ClipTarget, assetRef: SuiteAssetRef, label: string,
): PetSuite {
  return editMaterials(suite, (material, actionGroupId) =>
    sameClipTarget({ actionGroupId, materialId: material.id }, target)
      ? { ...material, assetRef, label } : material);
}

/** A trial may inspect stopped material without re-enabling it in the saved draft. */
export function materialTrialSuite(suite: PetSuite, target: ClipTarget): PetSuite {
  return editMaterials(suite, (material, actionGroupId) =>
    sameClipTarget({ actionGroupId, materialId: material.id }, target)
      ? { ...material, enabled: true,
          ...(material.clipRef && { clipRef: { ...material.clipRef, enabled: true } }) }
      : material);
}

export function setMaterialClipEnabled(
  suite: PetSuite, target: ClipTarget | "all-flips", enabled: boolean,
): PetSuite {
  return editMaterials(suite, (material, actionGroupId) => {
    const ref = material.clipRef;
    if (!ref || !(target === "all-flips"
      ? suite.clips?.[ref.id]?.kind === "flip"
      : sameClipTarget({ actionGroupId, materialId: material.id }, target))) return material;
    return { ...material, clipRef: { ...ref, enabled } };
  });
}

export function clipDraftRevision(suite: PetSuite) {
  return computePreferencesMutationFingerprint([suite.actionGroupsV2, suite.clips, suite.appearanceRefs.idle]);
}

const issueMessages: Record<SuiteExportIssue, string> = {
  "asset-count": `素材超过 ${ZPET_PACKAGE_LIMITS.assetMaxCount} 项，请选更短的短片或先解除其他绑定。`,
  "asset-bytes": `素材超出包容量（单项 ${ZPET_PACKAGE_LIMITS.assetMaxBytes / 1048576} MiB，合计 ${ZPET_PACKAGE_LIMITS.totalAssetMaxBytes / 1048576} MiB），请换用较小的短片。`,
  "clip-budget": "短片解码或点击轮廓超出上限，请换用更短或尺寸更小的短片。",
  "manifest-size": "桌宠包清单过大，请精简素材或说明后再添加。",
  "invalid-manifest": "桌宠包信息不完整，请检查当前套组或更换短片。",
  "missing-idle": "缺少可分享的静息图，请先设置静息图。",
  "missing-asset": "短片或立绘已失效，请重新安装来源套组或更换素材。",
};

export class ClipDraftError extends Error {
  constructor(readonly issue: SuiteExportIssue) {
    super(issueMessages[issue]);
  }
}

// Unbinding and switching automatic playback off must remain available as
// repairs even if an earlier installation has gone missing.
export function newClipBindings(base: PetSuite, draft: PetSuite) {
  const key = (entry: ClipTarget) => JSON.stringify([entry.actionGroupId, entry.materialId]);
  const before = new Map(clipMaterials(base).map(entry => [key(entry), entry]));
  return clipMaterials(draft).filter(entry => {
    const ref = entry.material.clipRef;
    if (!ref) return false;
    const previous = before.get(key(entry));
    return previous?.material.clipRef?.id !== ref.id || computePreferencesMutationFingerprint(previous.clip)
      !== computePreferencesMutationFingerprint(entry.clip);
  });
}

function checkExport(draft: PetSuite, index: InstalledAssetStoreIndex) {
  const result = planPetSuitePackageExport(createSuitePackageForExport(draft), index, draft);
  if (!result.ok) throw new ClipDraftError(result.issue);
}

/** Only new external pages require a byte read. Previously installed portraits
 * and unchanged clips are budgeted by index, bundled sheets by build metadata. */
export async function verifyClipDraftSources(
  base: PetSuite, draft: PetSuite, index: InstalledAssetStoreIndex,
  registry: InstalledAssetRegistry, signal: AbortSignal,
) {
  const additions = newClipBindings(base, draft);
  if (!additions.length) return;
  checkExport(draft, index);
  const assets = new Map(index.assets.map(asset => [asset.assetId, asset]));
  for (const { clip } of additions) {
    if (!clip) throw new ClipDraftError("missing-asset");
    const readers = createPetClipReaders(clip, registry);
    if (!readers) throw new ClipDraftError("missing-asset");
    for (const [i, ref] of clip.pages.entries()) {
      if (ref.type === "system") continue;
      const asset = assets.get(ref.assetId);
      const identity = registry[ref.assetId]?.geometryMetadata?.assetIdentity;
      if (!asset || (asset.sha256 && asset.sha256 !== identity?.sha256)) throw new ClipDraftError("missing-asset");
      const page = await readers.readPage(i, signal).catch(() => null);
      if (!page || page.size !== asset.size) throw new ClipDraftError("missing-asset");
    }
  }
}

/** Reject a stale draft after a competing material edit or the removal of the
 * last installed source. Unrelated preferences and route edits stay intact. */
export function saveClipDraft(
  current: PetPreferences, base: PetSuite, draft: PetSuite,
  index: InstalledAssetStoreIndex = DEFAULT_INSTALLED_ASSET_STORE_INDEX,
): PetPreferences {
  assertPetSuiteWritable(base.id);
  const suite = current.suiteLibrary.suites.find(candidate => candidate.id === base.id);
  if (!suite) throw new PetPreferencesMutationConflictError("target-suite-missing");
  if (draft.id !== suite.id || clipDraftRevision(suite) !== clipDraftRevision(base)) {
    throw new PetPreferencesMutationConflictError("revision-conflict");
  }
  const installed = new Set(current.suiteLibrary.suites.flatMap(candidate =>
    Object.values(candidate.clips ?? {}).map(computePreferencesMutationFingerprint)));
  if (Object.values(draft.clips ?? {}).some(clip => !installed.has(computePreferencesMutationFingerprint(clip)))) {
    throw new PetPreferencesMutationConflictError("revision-conflict");
  }
  const next = updateSuiteById(current, suite.id, { actionGroupsV2: draft.actionGroupsV2, clips: draft.clips });
  // A concurrent gallery edit can change the budget during a repository retry.
  if (newClipBindings(base, draft).length) {
    checkExport(next.suiteLibrary.suites.find(candidate => candidate.id === suite.id)!, index);
  }
  return next;
}
