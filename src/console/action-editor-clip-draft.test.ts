import { describe, expect, it } from "vitest";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import { createEditablePetPreferences } from "../state/editable-pet-test-fixture";
import { getActiveSuite, updateActiveSuite } from "../state/pet-preferences-service-state";
import { createActionWorkflowPreviewData } from "../action-authoring/pet-action-workflow-preview";
import { createClipTimelineDraft } from "./action-editor-clip-timeline";
import { projectPetActionEditorInputsFromActionGroupsV2, type PetActionGroupMaterialV2 } from "../suite/pet-action-group-v2";
import {
  clipMaterials, clipTextReferences, installedClipChoices, materialTrialSuite, replaceMaterialPortrait,
  saveClipDraft, selectMaterialClip, setMaterialClipEnabled,
} from "./action-editor-clip-draft";

function withPopsicleAlternate(preferences: ReturnType<typeof createEditablePetPreferences>) {
  const base = getActiveSuite(preferences);
  const groups = structuredClone(base.actionGroupsV2!);
  const group = groups.groups.find(group => group.id === "rest-popsicle")!;
  const [first] = group.visual.materialPool.materials;
  const second: PetActionGroupMaterialV2 = {
    id: "popsicle-alternate",
    assetRef: { type: "system", assetId: "bundled/xiaoz-rest-popsicle-2" },
    enabled: true,
  };
  group.visual.materialPool = { coverMaterialId: first.id, materials: [first, second] };
  const pools = projectPetActionEditorInputsFromActionGroupsV2(groups)!.actionGroupMaterialPools;
  return updateActiveSuite(preferences, { actionGroupsV2: groups, actionGroupMaterialPools: pools });
}

describe("material clip drafts", () => {
  it("binds an idle head-pat clip, repairs a disabled binding in preview and preserves touch lines", () => {
    const prefs = createEditablePetPreferences();
    const base = getActiveSuite(prefs);
    const target = clipMaterials(base).find(entry => entry.headPat)!;
    const initial = base.actionGroupsV2!.groups.find(group => group.id === target.actionGroupId)!;
    const choices = installedClipChoices([base]);
    expect(() => selectMaterialClip(base, target, choices.find(clip => clip.clip.kind === "flip")!)).toThrow("Invalid clip binding");
    const choice = choices.find(clip => clip.id === "sleep")!;
    const bound = selectMaterialClip(base, target, choice);
    const disabled = setMaterialClipEnabled(bound, target, false);
    const draftTarget = clipMaterials(disabled).find(entry => entry.materialId === target.materialId && entry.headPat)!;
    expect(draftTarget.material.clipRef).toEqual({ id: choice.id, enabled: false });
    expect(createClipTimelineDraft(disabled, draftTarget)).toBeUndefined();
    const trial = materialTrialSuite(disabled, target);
    expect(clipMaterials(trial).find(entry => entry.materialId === target.materialId && entry.headPat)?.material.clipRef?.enabled).toBe(true);
    const detached = selectMaterialClip(disabled, target, null);
    const group = detached.actionGroupsV2!.groups.find(group => group.id === target.actionGroupId)!;
    expect(group.lines).toEqual(initial.lines);
    expect(group.visual.materialPool.materials.find(material => material.id === target.materialId)?.clipRef).toBeUndefined();
  });

  it("rejects a clip draft targeting the built-in suite before persistence", () => {
    const preferences = createDefaultPetPreferences();
    const suite = getActiveSuite(preferences);
    const draft = setMaterialClipEnabled(suite, "all-flips", false);
    expect(() => saveClipDraft(preferences, suite, draft)).toThrow("suite-protected");
  });

  it("keeps distinct names and portraits for a shared clip, even when reused earlier in the pool", () => {
    const base = getActiveSuite(withPopsicleAlternate(createEditablePetPreferences()));
    const original = installedClipChoices([base]).find(choice => choice.id === "butterfly")!;
    const [first, second] = clipMaterials(base).filter(item => item.actionGroupId === "rest-popsicle");
    let draft = selectMaterialClip(base, second, original);
    draft = selectMaterialClip(draft, first, original);
    draft = replaceMaterialPortrait(draft, first, first.material.assetRef, "同名");
    draft = replaceMaterialPortrait(draft, second, second.material.assetRef, "同名");
    const aliases = installedClipChoices([draft]).filter(choice => choice.id === original.id);
    expect(aliases).toHaveLength(3);
    expect(aliases).toContainEqual(original);
    const samePortrait = replaceMaterialPortrait(draft, second, first.material.assetRef, "同名");
    expect(installedClipChoices([samePortrait]).filter(choice => choice.id === original.id)).toHaveLength(2);
    const other = { ...samePortrait, id: "other", name: "另一个套组" };
    expect(installedClipChoices([samePortrait, other]).filter(choice => choice.id === original.id)).toHaveLength(4);
  });

  it("isolates identical portraits, preserves manual stops and changes only the requested representation", () => {
    const preferences = withPopsicleAlternate(createEditablePetPreferences());
    const base = getActiveSuite(preferences);
    const [first, second] = clipMaterials(base).filter(item => item.actionGroupId === "rest-popsicle");
    const shared = replaceMaterialPortrait(base, second, first.material.assetRef, "同一代表图");
    const flip = installedClipChoices([base]).find(choice => choice.id === "ice")!;
    const bound = selectMaterialClip(shared, second, flip);
    const disabled = setMaterialClipEnabled(bound, "all-flips", false);
    const trial = createActionWorkflowPreviewData(materialTrialSuite(disabled, second));
    const materials = trial.projection.runtimeActionGroups.find(group => group.id === first.actionGroupId)!.materialPool;
    expect(materials.coverMaterial?.id).toBe(first.materialId);
    expect(materials.materials.map(item => [item.id, item.clipRef?.enabled])).toEqual([
      [first.materialId, false], [second.materialId, true],
    ]);
    expect(materials.materials[0].src).toBe(materials.materials[1].src);
    expect(clipMaterials(disabled).filter(item => item.clip?.kind === "idle").every(item => item.material.clipRef?.enabled)).toBe(true);
    expect(clipMaterials(base).filter(item => !item.headPat && item.material.clipRef)).toHaveLength(6);
    expect(second.material.clipRef).toBeUndefined();

    const saved = saveClipDraft(preferences, base, selectMaterialClip(disabled, first, null));
    const suite = getActiveSuite(saved);
    expect(suite.triggerBindings).toEqual(base.triggerBindings);
    expect(suite.clips?.[flip.id]).toEqual(flip.clip);
    expect(clipMaterials(suite).filter(item => item.actionGroupId === first.actionGroupId)
      .map(item => item.material.clipRef)).toEqual([undefined, { id: flip.id, enabled: false }]);
    const detached = selectMaterialClip(suite, second, null);
    expect(detached.clips?.[flip.id]).toBeUndefined();
  });

  it("detaches the last clip without dropping the avatar, public persona, knowledge or still-only behavior", () => {
    const preferences = createEditablePetPreferences();
    const suite = getActiveSuite(preferences);
    suite.knowledgeSkill = { schemaVersion: 1, kind: "lore", text: "小 Z 喜欢观察窗外。" };
    const expected = structuredClone(suite);
    for (const group of expected.actionGroupsV2!.groups) {
      for (const material of group.visual.materialPool.materials) delete material.clipRef;
      const lines = group.lines?.filter(line => !('clipId' in line));
      const descriptions = group.descriptions?.filter(description => !('clipId' in description));
      if (lines?.length) group.lines = lines; else delete group.lines;
      if (descriptions?.length) group.descriptions = descriptions; else delete group.descriptions;
    }
    let draft = suite;
    for (const entry of clipMaterials(suite)) {
      if (entry.material.clipRef) draft = selectMaterialClip(draft, entry, null);
    }
    const saved = getActiveSuite(saveClipDraft(preferences, suite, draft));
    expect(saved.clips).toBeUndefined();
    expect(saved.avatar).toBeDefined();
    expect(saved.aiPersona).toBeDefined();
    expect(saved.avatar).toEqual(expected.avatar);
    expect(saved.aiPersona).toEqual(expected.aiPersona);
    expect(saved.knowledgeSkill).toEqual(expected.knowledgeSkill);
    expect(saved.galleryItems).toEqual(expected.galleryItems);
    expect(saved.appearanceRefs).toEqual(expected.appearanceRefs);
    expect(saved.triggerBindings).toEqual(expected.triggerBindings);
    expect(saved.actionGroupsV2).toEqual(expected.actionGroupsV2);
  });

  it("cleans only the requested binding, even when a sibling uses both the same image and clip", () => {
    const preferences = withPopsicleAlternate(createEditablePetPreferences());
    const base = getActiveSuite(preferences);
    const [first, second] = clipMaterials(base).filter(item => item.actionGroupId === "rest-popsicle");
    const choices = installedClipChoices([base]);
    const shared = replaceMaterialPortrait(base, second, first.material.assetRef, "同一代表图");
    const draft = selectMaterialClip(shared, second, choices.find(choice => choice.id === "ice")!);
    const group = draft.actionGroupsV2!.groups.find(group => group.id === first.actionGroupId)!;
    const firstLine = group.lines!.find(line => "cues" in line && line.materialId === first.materialId)!;
    if (!("cues" in firstLine)) throw new Error("Missing original clip line");
    firstLine.cues[0].bubblePlacement = { center: { x: -0.2, y: 0.35 }, tip: { x: 0.2, y: 0.4 } };
    const general = { trigger: "scheduler.free-activity" as const, text: "通用句" };
    const sibling = { trigger: "scheduler.free-activity" as const, materialId: second.materialId,
      clipId: "ice", cues: [{ atMs: 2800, text: firstLine.cues[0].text,
        bubblePlacement: { center: { x: 0.4, y: 1.2 }, tip: { x: 0.6, y: 0.7 } } }] };
    const siblingStage = { materialId: second.materialId, clipId: "ice", cues: [{ atMs: 300, description: "第二份动作" }] };
    group.lines!.push(general, sibling);
    group.descriptions!.push(siblingStage);
    const both = getActiveSuite(saveClipDraft(preferences, base, draft));
    const savedLines = both.actionGroupsV2!.groups.find(item => item.id === group.id)!.lines!;
    expect(savedLines).toContainEqual(firstLine);
    expect(savedLines).toContainEqual(sibling);
    expect(clipTextReferences(draft, first, "ice")).toEqual([
      "2.8 秒 · 台词「好冷……喵」",
      "0.4 秒 · 阶段描述「小 Z 把手绕到身后，抽出一支巧克力冰棍。」",
      "0.9 秒 · 阶段描述「小 Z 咬了一口，保持着咬冰棍的姿势定住。」",
      "2 秒 · 阶段描述「小 Z 还愣在原地，眼睛睁得大大的。」",
      "3 秒 · 阶段描述「小 Z 才眯起眼睛，轻轻缩了缩肩膀。」",
      "3.834 秒 · 阶段描述「小 Z 小声打了个寒颤，身体轻轻晃了晃。」",
      "4.6 秒 · 阶段描述「小 Z 闭着眼睛，忍不住笑了。」",
    ]);
    expect(clipTextReferences(draft, first)).toHaveLength(7);
    const replacement = choices.find(choice => choice.id === "butterfly")!;
    const changed = selectMaterialClip(draft, first, replacement);
    const saved = getActiveSuite(saveClipDraft(preferences, base, changed));
    const result = saved.actionGroupsV2!.groups.find(group => group.id === first.actionGroupId)!;
    expect(result.lines).toEqual([general, sibling]);
    expect(result.descriptions).toEqual([siblingStage]);
    expect(clipTextReferences(saved, first, "butterfly")).toEqual([]);
    expect(clipTextReferences(getActiveSuite(preferences), first, "ice")).toHaveLength(7);
  });

  it("copies an installed definition from a different suite and refuses stale source or target writes", () => {
    const preferences = withPopsicleAlternate(createEditablePetPreferences());
    const base = getActiveSuite(preferences);
    const other = structuredClone(base);
    other.id = "other";
    other.clips!.ice.frameCount -= 1;
    preferences.suiteLibrary.suites.push(other);
    const selected = installedClipChoices([other]).find(choice => choice.id === "ice")!;
    const target = clipMaterials(base).find(item => !item.material.clipRef)!;
    const draft = selectMaterialClip(base, target, selected);
    const current = { ...preferences };
    const saved = saveClipDraft(current, base, draft);
    const suite = getActiveSuite(saved);
    expect(suite.clips?.ice.frameCount).toBe(base.clips!.ice.frameCount);
    expect(clipMaterials(suite).find(item => item.materialId === target.materialId && item.actionGroupId === target.actionGroupId)
      ?.clip?.frameCount).toBe(other.clips!.ice.frameCount);
    const changed = updateActiveSuite(current, { actionGroupsV2: setMaterialClipEnabled(base, "all-flips", false).actionGroupsV2 });
    expect(() => saveClipDraft(changed, base, draft)).toThrow();
    current.suiteLibrary.suites.pop();
    expect(() => saveClipDraft(current, base, draft)).toThrow();
  });
});
