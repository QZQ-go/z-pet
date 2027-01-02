import type { PetSuite, PetSuiteClip } from "../suite/pet-suite-model";
import { isPetClipSlotAllowed, isPetHeadPatClipSlot } from "../suite/pet-material-clip";
import type { PetGallerySourceFilter, PetGalleryUsageFilter } from "./gallery-contract";

export const CLIP_KIND_LABELS = { idle: "静息衔接", flip: "翻牌演出" };

export function clipDurationLabel(clip: PetSuiteClip): string {
  return `${Number((clip.frameCount / clip.fps).toFixed(2))} 秒`;
}

export function describeClip(clip: PetSuiteClip): string {
  return `${CLIP_KIND_LABELS[clip.kind]} · ${clipDurationLabel(clip)}`;
}

export function clipMaterials(suite: PetSuite) {
  return (suite.actionGroupsV2?.groups ?? []).flatMap(group => {
    const { behavior: { stateGroupId }, visual: { slotRef } } = group;
    if (group.lifecycle.state !== "active" || !isPetClipSlotAllowed(stateGroupId, slotRef, "idle")) return [];
    const headPat = isPetHeadPatClipSlot(stateGroupId, slotRef);
    const actionName = group.display.name || suite.actionGroups?.find(item => item.id === group.id)?.name
      || (headPat ? "摸头" : "自由活动");
    return group.visual.materialPool.materials.map((material, index) => {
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

export type ClipBinding = ReturnType<typeof clipMaterials>[number];

export interface GalleryClip {
  id: string;
  name: string;
  clip: PetSuiteClip;
  origin: "system" | "user";
  bindings: ClipBinding[];
}

export function filterGalleryClips(clips: readonly GalleryClip[], options: {
  sourceFilter: PetGallerySourceFilter;
  usageFilter: PetGalleryUsageFilter;
  searchQuery: string;
}) {
  // A disabled binding is still a reference, including for export and replacement.
  if (options.usageFilter === "action-group-unused") return [];
  const query = options.searchQuery.trim().toLowerCase();
  return clips.filter(({ id, clip, origin, bindings }) => {
    if (options.sourceFilter !== "all" && options.sourceFilter !== origin) return false;
    return !query || id.toLowerCase().includes(query) || CLIP_KIND_LABELS[clip.kind].includes(query)
      || bindings.some(binding => binding.name.toLowerCase().includes(query)
        || (binding.headPat ? "用户反馈" : "自由活动").includes(query));
  });
}

/** A clip can have many portraits and action names. Its ID is unique only within its owning suite. */
export function collectGalleryClips(suite: PetSuite): GalleryClip[] {
  const clips = new Map<string, GalleryClip>();
  for (const binding of clipMaterials(suite)) {
    const { clip, material, name } = binding;
    const id = material.clipRef?.id;
    if (!id || !clip) continue;
    const existing = clips.get(id);
    if (existing) {
      existing.bindings.push(binding);
    } else {
      const origin = clip.pages.every(page => page.type === "system") ? "system" : "user";
      clips.set(id, { id, clip, name, origin, bindings: [binding] });
    }
  }
  for (const entry of clips.values()) {
    if (entry.bindings.length > 1) {
      const names = new Set(entry.bindings.map(binding => binding.name));
      entry.name = [...names].join(" / ");
    }
  }
  return [...clips.values()];
}
