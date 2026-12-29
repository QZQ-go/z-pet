import { describe, expect, it } from "vitest";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import { getActiveSuite, updateActiveSuite } from "../state/pet-preferences-service-state";
import { createActionWorkflowPreviewData } from "../action-authoring/pet-action-workflow-preview";
import {
  clipMaterials, installedClipChoices, materialTrialSuite, replaceMaterialPortrait,
  saveClipDraft, selectMaterialClip, setMaterialClipEnabled,
} from "./action-editor-clip-draft";

describe("material clip drafts", () => {
  it("isolates identical portraits, preserves manual stops and changes only the requested representation", () => {
    const preferences = createDefaultPetPreferences();
    const base = getActiveSuite(preferences);
    const [first, second] = clipMaterials(base).filter(item => item.actionGroupId === "rest-popsicle");
    const shared = replaceMaterialPortrait(base, second, first.material.assetRef, "同一代表图");
    const flip = installedClipChoices([base]).find(choice => choice.clip.kind === "flip")!;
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
    expect(clipMaterials(base).filter(item => item.material.clipRef)).toHaveLength(3);
    expect(second.material.clipRef).toBeUndefined();

    const saved = saveClipDraft(preferences, base, selectMaterialClip(disabled, first, null));
    const suite = getActiveSuite(saved);
    expect(suite.triggerBindings).toEqual(base.triggerBindings);
    expect(suite.clips?.[flip.id]).toEqual(flip.clip);
    expect(clipMaterials(suite).filter(item => item.actionGroupId === first.actionGroupId)
      .map(item => item.material.clipRef)).toEqual([undefined, { id: flip.id, enabled: false }]);
    const detached = selectMaterialClip(suite, second, null);
    expect(detached.clips?.[flip.id]).toBeUndefined();
    expect(saveClipDraft(saved, suite, detached).freeActivityClipsEnabled).toBe(preferences.freeActivityClipsEnabled);
  });

  it("detaches the last clip without dropping the avatar, public persona, knowledge or still-only behavior", () => {
    const preferences = createDefaultPetPreferences();
    const suite = getActiveSuite(preferences);
    suite.knowledgeSkill = { schemaVersion: 1, kind: "lore", text: "小 Z 喜欢观察窗外。" };
    const expected = structuredClone(suite);
    for (const group of expected.actionGroupsV2!.groups) {
      for (const material of group.visual.materialPool.materials) delete material.clipRef;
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

  it("copies an installed definition from a different suite and refuses stale source or target writes", () => {
    const preferences = createDefaultPetPreferences();
    const base = getActiveSuite(preferences);
    const other = structuredClone(base);
    other.id = "other";
    other.clips!.ice.frameCount -= 1;
    preferences.suiteLibrary.suites.push(other);
    const selected = installedClipChoices([other]).find(choice => choice.id === "ice")!;
    const target = clipMaterials(base).find(item => !item.material.clipRef)!;
    const draft = selectMaterialClip(base, target, selected);
    const current = { ...preferences, freeActivityClipsEnabled: false };
    const saved = saveClipDraft(current, base, draft);
    const suite = getActiveSuite(saved);
    expect(saved.freeActivityClipsEnabled).toBe(false);
    expect(suite.clips?.ice.frameCount).toBe(120);
    expect(clipMaterials(suite).find(item => item.materialId === target.materialId && item.actionGroupId === target.actionGroupId)
      ?.clip?.frameCount).toBe(119);
    const changed = updateActiveSuite(current, { actionGroupsV2: setMaterialClipEnabled(base, "all-flips", false).actionGroupsV2 });
    expect(() => saveClipDraft(changed, base, draft)).toThrow();
    current.suiteLibrary.suites.pop();
    expect(() => saveClipDraft(current, base, draft)).toThrow();
  });
});
