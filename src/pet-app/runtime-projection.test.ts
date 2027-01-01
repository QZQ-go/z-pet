import { describe, expect, it } from "vitest";
import {
  compileQuickReplySpeechPoseCandidates,
  createPetRuntimeProjection,
  createPetRuntimeProjectionFromPreferences,
} from "./runtime-projection";
import { DEFAULT_PET_REST_CONFIG, type PetRuntimeActionGroup, type PetRuntimeAvailableActionGroupMode } from "../runtime/pet-runtime-contract";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import { createEditablePetPreferences } from "../state/editable-pet-test-fixture";
import { BUILT_IN_ASSET_REGISTRY } from "../asset-store/pet-asset-registry";
import type { PetActionGroupMaterialPool } from "../state/pet-preferences";
import { DEFAULT_PET_TRIGGER_BINDINGS } from "../state/pet-trigger-bindings";
import { updateActiveSuite } from "../state/pet-preferences-service-state";
import { getAppliedPetActionForMode } from "../runtime/pet-applied-actions";
import type { PetActionGroupMaterialV2 } from "../suite/pet-action-group-v2";

function getLastItem<T>(items: T[]): T | undefined {
  return items[items.length - 1];
}

describe("createPetRuntimeProjection", () => {
  it("gives the bundled 小 Z its own hover pool and leaves body-click feedback separate", () => {
    const preferences = createDefaultPetPreferences();
    const projection = createPetRuntimeProjectionFromPreferences(preferences);
    expect(projection.triggerBindings["pet-hover"]).toMatchObject({
      actionGroupId: "xiaoz-hover", actionToken: "feedback-shy",
    });
    expect(projection.triggerBindings["pet-click.body"]?.actionGroupId).toBe("feedback-shy");
    const group = projection.runtimeActionGroups.find(({ id }) => id === "xiaoz-hover")!;
    expect(group.summary.runtimeSelectedAppliedActionId).toBe("smug-tilt");
    expect(group.materialPool.enabledMaterials.map(({ src }) => src)).toEqual([
      BUILT_IN_ASSET_REGISTRY["default-pet/expression-happy"].src,
      BUILT_IN_ASSET_REGISTRY["default-pet/expression-confused"].src,
      BUILT_IN_ASSET_REGISTRY["default-pet/feedback-shy"].src,
    ]);
  });

  it("keeps hover edits on a user suite separate from body-click feedback", () => {
    const preferences = createEditablePetPreferences();
    const hoverGroup = preferences.actionGroupsV2!.groups.find(({ id }) => id === "xiaoz-hover")!;
    hoverGroup.behavior.motion.selectedAppliedActionId = "happy-sway";
    const changed = createPetRuntimeProjectionFromPreferences(preferences);
    expect(changed.selectedAppliedActionIds["feedback-shy"]).toBe("smug-tilt");
    expect(changed.runtimeActionGroups.find(({ id }) => id === "xiaoz-hover")?.summary.runtimeSelectedAppliedActionId).toBe("happy-sway");
    hoverGroup.visual.materialPool.materials.forEach((material) => { material.enabled = false; });
    const disabled = createPetRuntimeProjectionFromPreferences(preferences);
    expect(disabled.triggerBindings["pet-hover"]).toBeNull();
    expect(disabled.triggerBindings["pet-click.body"]?.actionGroupId).toBe("feedback-shy");
  });

  it("projects the bundled narration pose only for the original character without exporting another action", () => {
    const preferences = createDefaultPetPreferences();
    const projection = createPetRuntimeProjectionFromPreferences(preferences);
    expect(projection.quickReplySpeechPose).toEqual({
      candidates: [{
        actionToken: "expression",
        actionGroupId: "system:quick-reply-narration",
        materialIds: [],
      }],
      frequency: "reply",
    });
    const target = projection.quickReplySpeechPose.candidates[0]!;
    const group = projection.runtimeActionGroups.find(({ id }) => id === target?.actionGroupId);
    expect(group?.resolvedVisual?.src).toBe(BUILT_IN_ASSET_REGISTRY["bundled/xiaoz-feedback-narrating"].src);
    expect(group?.resolvedVisual?.hitTestSrc).toBe(group?.resolvedVisual?.src);
    expect(projection.actionGroups.some(({ id }) => id === target?.actionGroupId)).toBe(false);
    const withCustomIdle = createPetRuntimeProjectionFromPreferences(preferences, {
      appearanceSources: { idle: "custom-idle.webp" },
    });
    expect(withCustomIdle.quickReplySpeechPose.candidates).toEqual([]);
    expect(withCustomIdle.runtimeActionGroups.some(({ id }) => id === target?.actionGroupId)).toBe(false);
    const imported = createEditablePetPreferences({ provenance: { type: "imported" } });
    expect(createPetRuntimeProjectionFromPreferences(imported).quickReplySpeechPose.candidates).toEqual([]);
  });

  it("uses the editable suite's speaking pool without the bundled narrator, including an explicit empty pool", () => {
    const preferences = createEditablePetPreferences({
      speechPose: { version: 1, actionGroupIds: [], frequency: "reply" },
    });
    const unbound = createPetRuntimeProjectionFromPreferences(preferences);
    expect(unbound.quickReplySpeechPose).toEqual({ candidates: [], frequency: "reply" });
    expect(unbound.runtimeActionGroups.some(({ id }) => id === "system:quick-reply-narration")).toBe(false);

    const bound = updateActiveSuite(preferences, {
      speechPose: { version: 1, actionGroupIds: ["system:quick-reply-narration", "expression-happy", "rest-phone"], frequency: "paragraph" },
    });
    const actionGroupsV2 = structuredClone(preferences.actionGroupsV2!);
    const phoneGroup = actionGroupsV2.groups.find(({ id }) => id === "rest-phone")!;
    const [phone] = phoneGroup.visual.materialPool.materials;
    const alternate: PetActionGroupMaterialV2 = {
      id: "speech-alternate",
      assetRef: { type: "system", assetId: "bundled/xiaoz-rest-phone-2" },
      enabled: false,
    };
    phoneGroup.visual.materialPool = { coverMaterialId: phone.id, materials: [phone, alternate] };
    const [happy] = actionGroupsV2.groups.find(({ id }) => id === "expression-happy")!.visual.materialPool.materials;
    happy.assetRef = { type: "system", assetId: "default-pet/expression-smug" };
    expect(phone).toMatchObject({ enabled: true, clipRef: { id: "phone", enabled: true } });
    expect(alternate.enabled).toBe(false);
    const configured = createPetRuntimeProjectionFromPreferences(updateActiveSuite(bound, { actionGroupsV2 }));
    expect(configured.quickReplySpeechPose.frequency).toBe("paragraph");
    expect(configured.quickReplySpeechPose.candidates).toEqual([
      { actionToken: "expression-happy", actionGroupId: "expression-happy", materialIds: [happy.id] },
      { actionToken: "free-activity", actionGroupId: "rest-phone", materialIds: [phone.id] },
    ]);

    alternate.enabled = true;
    const edited = createPetRuntimeProjectionFromPreferences(updateActiveSuite(bound, { actionGroupsV2 }));
    expect(edited.quickReplySpeechPose.candidates[1]?.materialIds).toEqual([phone.id, alternate.id]);
  });

  it.each(['', 'missing-template'])("preserves an unavailable idle template %s without enabling default motion", (selectedAppliedActionId) => {
		const projection = createPetRuntimeProjection({
			appearanceSources: {},
			actionEditorActionGroupSettings: { idle: { durationMs: 5_000, selectedAppliedActionId } },
		});
		expect(projection.availableActionGroupModes).toContain('idle');
		expect(projection.actionGroups.find((group) => group.slot === 'idle')?.summary.selectedTemplateFailureReason).toBeTruthy();
		expect(projection.selectedAppliedActionIds.idle).toBe(selectedAppliedActionId);
		expect(getAppliedPetActionForMode('idle', projection.selectedAppliedActionIds.idle)).toBeNull();
	});

	it.each(['', 'missing-template', 'notice-pop'])("disables an action group whose explicit template %s cannot run", (selectedAppliedActionId) => {
		const projection = createPetRuntimeProjection({
			appearanceSources: { 'free-activity': '/phone.webp' },
			actionEditorActionGroupSettings: { 'free-activity': { durationMs: 5_000, selectedAppliedActionId } },
			triggerBindings: { ...DEFAULT_PET_TRIGGER_BINDINGS, 'scheduler.free-activity': 'rest-phone' },
		});
		expect(projection.actionGroups.some((group) => group.id === 'rest-phone')).toBe(false);
		expect(projection.freeActivityActionGroups.some((group) => group.id === 'rest-phone')).toBe(false);
		expect(projection.availableActionGroupModes).not.toContain('free-activity');
		expect(projection.triggerBindings['scheduler.free-activity']).toBeNull();
	});

	it("carries suite-owned templates into runtime action-group projections", () => {
		const projection = createPetRuntimeProjection({
			appearanceSources: { working: "data:image/png;base64,working" },
			actionEditorActionGroupSettings: {
				working: { durationMs: 5000, selectedAppliedActionId: "user/tiny-cheer" },
			},
			actionTemplates: [{
				schemaVersion: 1,
				id: "user/tiny-cheer",
				display: { label: "小小欢呼" },
				baseSlot: "idle",
				motion: { effectPresets: ["scale-pulse"], playbackType: "once", motionCycleMs: 900 },
			}],
		});
		const working = projection.actionGroups.find((group) => group.slot === "working");

		expect(projection.actionTemplates).toHaveLength(1);
		expect(working?.summary).toMatchObject({
			runtimeSelectedAppliedActionId: "user/tiny-cheer",
			selectedAppliedActionLabel: "小小欢呼",
		});
	});

  it("projects created free-activity groups into the runtime-facing candidate list", () => {
    const projection = createPetRuntimeProjection({
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [
        {
          id: "user-rest-phone",
          stateGroupId: "free-activity",
          visualSlot: "free-activity",
          durationMs: 6400,
          selectedAppliedActionId: "soft-breath",
        },
      ],
    });

    expect(
      projection.freeActivityActionGroups.map((group) => group.id),
    ).toEqual([
      "rest-phone",
      "rest-tiptoe",
      "rest-popsicle",
      "user-rest-phone",
    ]);
    expect(projection.availableActionGroupModes).toContain("free-activity");
    expect(getLastItem(projection.freeActivityActionGroups)).toMatchObject({
      id: "user-rest-phone",
      source: "user",
      editable: {
        durationMs: 6400,
        selectedAppliedActionId: "soft-breath",
      },
      summary: {
        runtimeSelectedAppliedActionId: "soft-breath",
      },
    });
  });

  it("keeps the runtime-facing candidate list unchanged when no created free-activity groups exist", () => {
    const projection = createPetRuntimeProjection({
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
    });

    expect(
      projection.freeActivityActionGroups.map((group) => group.id),
    ).toEqual(["rest-phone", "rest-tiptoe", "rest-popsicle"]);
  });

  it("removes built-in free-activity groups from the runtime-facing candidate list", () => {
    const projection = createPetRuntimeProjection({
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      removedActionEditorActionGroupIds: ["rest-phone"],
    });

    expect(
      projection.freeActivityActionGroups.map((group) => group.id),
    ).toEqual(["rest-tiptoe", "rest-popsicle"]);
    expect(projection.selectedAppliedActionIds.idle).toBeNull();
  });

  it("removes built-in non-idle groups from runtime-facing availability", () => {
    const projection = createPetRuntimeProjection({
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      removedActionEditorActionGroupIds: [
        "feedback-shy",
        "expression",
        "working",
        "idle",
      ],
    });

    expect(projection.availableActionGroupModes).toContain("idle");
    expect(projection.availableActionGroupModes).not.toContain("feedback-shy");
    expect(projection.availableActionGroupModes).not.toContain("expression");
    expect(projection.availableActionGroupModes).not.toContain("working");
    expect(projection.selectedAppliedActionIds["feedback-shy"]).toBeUndefined();
    expect(projection.selectedAppliedActionIds.expression).toBeUndefined();
    expect(projection.selectedAppliedActionIds.working).toBeUndefined();
    expect(projection.triggerBindings["pet-click.body"]).toBeNull();
  });

  it("projects suite trigger bindings into runtime-facing action tokens", () => {
    const projection = createPetRuntimeProjection({
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      triggerBindings: {
        "pet-click.head": "expression-happy",
        "pet-click.body": null,
        "context-menu.feedback": "feedback-phone-call",
        "scheduler.free-activity": null,
        "ai.action.expression": "expression",
        "ai.action.expression-singing": "expression-singing",
        "ai.action.expression-crying": "expression-crying",
        "ai.action.expression-angry": "expression-angry",
        "ai.action.expression-happy": "expression-happy",
        "ai.action.expression-sleepy": "expression-sleepy",
        "ai.action.expression-smug": "expression-smug",
        "ai.action.expression-confused": "expression-confused",
        "ai.expression.happy": "expression-happy",
        "ai.expression.shy": "feedback-shy",
        "ai.presence.thinking": "expression-confused",
      },
    });

    expect(projection.triggerBindings).toEqual({
      "pet-click.head": {
        actionGroupId: "expression-happy",
        actionToken: "expression-happy",
      },
      "pet-click.body": null,
      "pet-hover": null,
      "context-menu.feedback": {
        actionGroupId: "feedback-phone-call",
        actionToken: "feedback-phone-call",
      },
      "scheduler.free-activity": null,
      "ai.action.expression": {
        actionGroupId: "expression",
        actionToken: "expression",
      },
      "ai.action.expression-singing": {
        actionGroupId: "expression-singing",
        actionToken: "expression-singing",
      },
      "ai.action.expression-crying": {
        actionGroupId: "expression-crying",
        actionToken: "expression-crying",
      },
      "ai.action.expression-angry": {
        actionGroupId: "expression-angry",
        actionToken: "expression-angry",
      },
      "ai.action.expression-happy": {
        actionGroupId: "expression-happy",
        actionToken: "expression-happy",
      },
      "ai.action.expression-sleepy": {
        actionGroupId: "expression-sleepy",
        actionToken: "expression-sleepy",
      },
      "ai.action.expression-smug": {
        actionGroupId: "expression-smug",
        actionToken: "expression-smug",
      },
      "ai.action.expression-confused": {
        actionGroupId: "expression-confused",
        actionToken: "expression-confused",
      },
      "ai.expression.happy": {
        actionGroupId: "expression-happy",
        actionToken: "expression-happy",
      },
      "ai.expression.shy": {
        actionGroupId: "feedback-shy",
        actionToken: "feedback-shy",
      },
      "ai.presence.thinking": {
        actionGroupId: "expression-confused",
        actionToken: "expression-confused",
      },
      "ai.presence.working": {
        actionGroupId: "working",
        actionToken: "working",
      },
    });
  });

  it("projects trigger bindings that point to deleted action groups as no response", () => {
    const projection = createPetRuntimeProjection({
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      removedActionEditorActionGroupIds: ["feedback-head-pat"],
      triggerBindings: {
        "pet-click.head": "feedback-head-pat",
        "pet-click.body": "feedback-shy",
        "context-menu.feedback": "feedback-phone-call",
        "scheduler.free-activity": null,
        "ai.action.expression": "expression",
        "ai.action.expression-singing": "expression-singing",
        "ai.action.expression-crying": "expression-crying",
        "ai.action.expression-angry": "expression-angry",
        "ai.action.expression-happy": "expression-happy",
        "ai.action.expression-sleepy": "expression-sleepy",
        "ai.action.expression-smug": "expression-smug",
        "ai.action.expression-confused": "expression-confused",
        "ai.expression.happy": "expression-happy",
        "ai.expression.shy": "feedback-shy",
        "ai.presence.thinking": "expression-confused",
      },
    });

    expect(projection.triggerBindings["pet-click.head"]).toBeNull();
    expect(projection.triggerBindings["pet-click.body"]).toEqual({
      actionGroupId: "feedback-shy",
      actionToken: "feedback-shy",
    });
    expect(projection.triggerBindings["ai.expression.happy"]).toEqual({
      actionGroupId: "expression-happy",
      actionToken: "expression-happy",
    });
    expect(projection.triggerBindings["ai.presence.thinking"]).toEqual({
      actionGroupId: "expression-confused",
      actionToken: "expression-confused",
    });
  });

  it("treats non-idle action groups with blank runtime visuals as inactive", () => {
    const projection = createPetRuntimeProjection({
      appearanceSources: {
        "feedback-thinking": "",
      },
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      triggerBindings: {
        "pet-click.head": "feedback-head-pat",
        "pet-click.body": "feedback-shy",
        "context-menu.feedback": "feedback-phone-call",
        "scheduler.free-activity": null,
        "ai.action.expression": "expression",
        "ai.action.expression-singing": "expression-singing",
        "ai.action.expression-crying": "expression-crying",
        "ai.action.expression-angry": "expression-angry",
        "ai.action.expression-happy": "expression-happy",
        "ai.action.expression-sleepy": "expression-sleepy",
        "ai.action.expression-smug": "expression-smug",
        "ai.action.expression-confused": "expression-confused",
        "ai.expression.happy": "expression-happy",
        "ai.expression.shy": "feedback-shy",
        "ai.presence.thinking": "feedback-thinking",
      },
    });

    expect(projection.actionGroups.map((group) => group.id)).not.toContain(
      "feedback-thinking",
    );
    expect(projection.availableActionGroupModes).not.toContain(
      "feedback-thinking",
    );
    expect(projection.selectedAppliedActionIds["feedback-thinking"]).toBeUndefined();
    expect(projection.triggerBindings["ai.presence.thinking"]).toBeNull();
  });

  it("activates action groups from enabled material pool sources", () => {
    const projection = createPetRuntimeProjection({
      appearanceSources: {
        "feedback-thinking": "",
      },
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      actionGroupMaterialPools: [
        {
          actionGroupId: "feedback-thinking",
          coverAssetRef: { type: "user", assetId: "user:thinking-a" },
          materialRefs: [
            {
              assetRef: { type: "user", assetId: "user:thinking-a" },
              enabled: true,
            },
          ],
          resolvedMaterialSources: {
            "user:thinking-a": "asset://local/thinking-a.webp",
          },
        },
      ],
      triggerBindings: {
        "pet-click.head": "feedback-head-pat",
        "pet-click.body": "feedback-shy",
        "context-menu.feedback": "feedback-phone-call",
        "scheduler.free-activity": null,
        "ai.action.expression": "expression",
        "ai.action.expression-singing": "expression-singing",
        "ai.action.expression-crying": "expression-crying",
        "ai.action.expression-angry": "expression-angry",
        "ai.action.expression-happy": "expression-happy",
        "ai.action.expression-sleepy": "expression-sleepy",
        "ai.action.expression-smug": "expression-smug",
        "ai.action.expression-confused": "expression-confused",
        "ai.expression.happy": "expression-happy",
        "ai.expression.shy": "feedback-shy",
        "ai.presence.thinking": "feedback-thinking",
      },
    });

    expect(projection.availableActionGroupModes).toContain("feedback-thinking");
    expect(projection.triggerBindings["ai.presence.thinking"]).toEqual({
      actionGroupId: "feedback-thinking",
      actionToken: "feedback-thinking",
    });
  });

  it("keeps an explicit material pool when the action group also has a base appearance", () => {
    const projection = createPetRuntimeProjectionFromPreferences({
      appearanceSources: {
        "feedback-head-pat": "/feedback-head-pat.webp",
      },
      actionEditorActionGroupSettings: {},
      actionGroups: undefined,
      createdActionGroups: [],
      actionGroupsV2: {
        version: 2,
        groups: [
          {
            id: "feedback-head-pat",
            source: "system",
            lifecycle: { state: "active" },
            display: { name: "摸头反馈组" },
            behavior: {
              stateGroupId: "user-feedback",
              trigger: { triggerRef: "pet-click.head" },
              motion: { selectedAppliedActionId: null },
              duration: { type: "fixed", durationMs: 5000 },
              returnTarget: { type: "previous" },
            },
            visual: {
              slotRef: "feedback-head-pat",
              materialPool: {
                coverMaterialId: "head-pat",
                materials: [
                  {
                    id: "head-pat",
                    assetRef: { type: "system", assetId: "default-pet/rest-looking" },
                    enabled: true,
                    label: "张望",
                  },
                ],
              },
            },
          },
        ],
      },
      removedActionEditorActionGroupIds: [],
      suiteLibrary: {
        activeSuiteId: "user-suite",
        suites: [
          {
            id: "user-suite",
            name: "Default",
            appearanceSources: {
              "feedback-head-pat": "/feedback-head-pat.webp",
            },
            appearanceRefs: {},
            actionEditorActionGroupSettings: {},
            createdActionGroups: [],
            galleryItems: [],
          },
        ],
      },
    });

    const headPat = projection.actionGroups.find(
      (group) => group.id === "feedback-head-pat",
    );
    expect(headPat?.materialPool.materials).toHaveLength(1);
    expect(headPat?.materialPool.materials[0]?.label).toBe("张望");
  });

  it("keeps the clip-only material in the default pool when a base appearance exists", () => {
    const projection = createPetRuntimeProjectionFromPreferences(
      createDefaultPetPreferences(),
      { appearanceSources: { "free-activity": "/rest-phone.webp" } },
    );
    const restPhone = projection.actionGroups.find(
      (group) => group.id === "rest-phone",
    );

    expect(restPhone?.materialPool.usesLegacySingleMaterial).toBe(false);
    expect(
      restPhone?.materialPool.materials.map(
        (material) => material.assetRef?.assetId,
      ),
    ).toEqual(["default-pet/idle"]);
  });

  it("keeps custom action group ids while projecting their runtime action token", () => {
    const projection = createPetRuntimeProjection({
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [
        {
          id: "user-rest-phone",
          stateGroupId: "free-activity",
          visualSlot: "free-activity",
          durationMs: 6400,
          selectedAppliedActionId: "soft-breath",
        },
      ],
      triggerBindings: {
        "pet-click.head": "feedback-head-pat",
        "pet-click.body": "feedback-shy",
        "context-menu.feedback": "feedback-phone-call",
        "scheduler.free-activity": "user-rest-phone",
        "ai.action.expression": "expression",
        "ai.action.expression-singing": "expression-singing",
        "ai.action.expression-crying": "expression-crying",
        "ai.action.expression-angry": "expression-angry",
        "ai.action.expression-happy": "expression-happy",
        "ai.action.expression-sleepy": "expression-sleepy",
        "ai.action.expression-smug": "expression-smug",
        "ai.action.expression-confused": "expression-confused",
        "ai.expression.happy": "expression-happy",
        "ai.expression.shy": "feedback-shy",
        "ai.presence.thinking": "user-rest-phone",
      },
    });

    expect(projection.triggerBindings["scheduler.free-activity"]).toEqual({
      actionGroupId: "user-rest-phone",
      actionToken: "free-activity",
    });
    expect(projection.triggerBindings["ai.presence.thinking"]).toEqual({
      actionGroupId: "user-rest-phone",
      actionToken: "free-activity",
    });
  });

  it("projects runtime availability from suite-owned action groups when present", () => {
    const projection = createPetRuntimeProjection({
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      actionGroups: [
        {
          id: "idle",
          stateGroupId: "idle",
          visualSlot: "idle",
          durationMs: 5_000,
          selectedAppliedActionId: null,
        },
        {
          id: "feedback-shy",
          stateGroupId: "user-feedback",
          visualSlot: "feedback-shy",
          durationMs: 7_000,
          selectedAppliedActionId: "expression-angry-pop",
        },
      ],
      createdActionGroups: [],
      removedActionEditorActionGroupIds: ["feedback-shy"],
    });

    expect(projection.availableActionGroupModes).toEqual([
      "idle",
      "feedback-shy",
    ]);
    expect(projection.selectedAppliedActionIds["feedback-shy"]).toBe(
      "expression-angry-pop",
    );
  });

  it("projects an empty free-activity candidate list when all built-in groups are removed", () => {
    const projection = createPetRuntimeProjection({
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      removedActionEditorActionGroupIds: [
        "rest-phone",
        "rest-tiptoe",
        "rest-popsicle",
      ],
    });

    expect(projection.freeActivityActionGroups).toEqual([]);
  });

  it("derives runtime selected action ids from the actionEditor summary instead of raw editable selections", () => {
    const projection = createPetRuntimeProjection({
      appearanceSources: {},
      actionEditorActionGroupSettings: {
        "feedback-shy": {
          durationMs: 7000,
          selectedAppliedActionId: "expression-angry-pop",
        },
      },
      createdActionGroups: [],
    });

    expect(projection.selectedAppliedActionIds.idle).toBeNull();
    expect(projection.selectedAppliedActionIds["feedback-shy"]).toBe(
      "expression-angry-pop",
    );
    expect(projection.selectedAppliedActionIds["free-activity"]).toBe("expression-angry-pop");
  });
});

describe("createPetRuntimeProjectionFromPreferences", () => {
  it.each(["disabled", "empty"])("does not revive a %s V2 pool from legacy appearance data", (state) => {
    const preferences = createEditablePetPreferences();
    const group = preferences.actionGroupsV2!.groups.find((candidate) => candidate.id === "rest-phone")!;
    group.visual.materialPool.materials = state === "empty"
      ? []
      : group.visual.materialPool.materials.map((material) => ({ ...material, enabled: false }));

    const projection = createPetRuntimeProjectionFromPreferences(preferences);

    expect(projection.actionGroups.some((candidate) => candidate.id === group.id)).toBe(false);
    expect(projection.freeActivityActionGroups.some((candidate) => candidate.id === group.id)).toBe(false);
    expect(projection.availableActionGroupModes).toContain("idle");
  });

  it("adapts preference fields into the runtime projection input", () => {
    const preferences: Parameters<
      typeof createPetRuntimeProjectionFromPreferences
    >[0] = {
      appearanceSources: {
        "feedback-shy": "/custom-shy.webp",
      },
      actionEditorActionGroupSettings: {
        "feedback-shy": {
          durationMs: 7000,
          selectedAppliedActionId: "expression-angry-pop",
        },
      },
      actionGroups: [
        {
          id: "idle",
          stateGroupId: "idle",
          visualSlot: "idle",
          durationMs: 5_000,
          selectedAppliedActionId: null,
        },
        {
          id: "feedback-shy",
          stateGroupId: "user-feedback",
          visualSlot: "feedback-shy",
          durationMs: 7_000,
          selectedAppliedActionId: "expression-angry-pop",
        },
      ],
      createdActionGroups: [
        {
          id: "user-rest-phone",
          stateGroupId: "free-activity",
          visualSlot: "free-activity",
          durationMs: 6400,
          selectedAppliedActionId: "soft-breath",
        },
      ],
      removedActionEditorActionGroupIds: undefined,
      suiteLibrary: {
        activeSuiteId: "user-suite",
        suites: [
          {
            id: "user-suite",
            name: "Default",
            restConfig: DEFAULT_PET_REST_CONFIG,
            appearanceSources: {
              "feedback-shy": "/custom-shy.webp",
            },
            appearanceRefs: {},
            actionEditorActionGroupSettings: {},
            createdActionGroups: [],
            galleryItems: [],
          },
        ],
      },
    };

    expect(createPetRuntimeProjectionFromPreferences(preferences)).toEqual(
      createPetRuntimeProjection({
        suiteId: preferences.suiteLibrary.activeSuiteId,
        appearanceSources: preferences.appearanceSources,
        actionEditorActionGroupSettings:
          preferences.actionEditorActionGroupSettings,
        actionGroups: preferences.actionGroups,
        createdActionGroups: preferences.createdActionGroups,
        removedActionEditorActionGroupIds: [],
      }),
    );
  });

  it("prefers actionGroupsV2 when projecting active suite runtime groups", () => {
    const preferences: Parameters<
      typeof createPetRuntimeProjectionFromPreferences
    >[0] = {
      appearanceSources: {
        "feedback-shy": "/legacy-shy.webp",
      },
      actionEditorActionGroupSettings: {
        "feedback-shy": {
          durationMs: 7_000,
          selectedAppliedActionId: "expression-angry-pop",
        },
      },
      actionGroups: [
        {
          id: "feedback-shy",
          stateGroupId: "user-feedback",
          visualSlot: "feedback-shy",
          durationMs: 7_000,
          selectedAppliedActionId: "expression-angry-pop",
        },
      ],
      actionGroupsV2: {
        version: 2,
        groups: [
          {
            id: "feedback-shy",
            source: "system",
            lifecycle: { state: "removed" },
            display: { name: "Shy" },
            behavior: {
              stateGroupId: "user-feedback",
              trigger: { triggerRef: "pet-click.body" },
              motion: { selectedAppliedActionId: null },
              duration: { type: "fixed", durationMs: 5_000 },
              returnTarget: { type: "previous" },
            },
            visual: {
              slotRef: "feedback-shy",
              materialPool: { materials: [] },
            },
          },
        ],
      },
      createdActionGroups: [],
      removedActionEditorActionGroupIds: [],
      suiteLibrary: {
        activeSuiteId: "user-suite",
        suites: [
          {
            id: "user-suite",
            name: "Default",
            restConfig: DEFAULT_PET_REST_CONFIG,
            appearanceSources: {
              "feedback-shy": "/legacy-shy.webp",
            },
            appearanceRefs: {},
            actionEditorActionGroupSettings: {},
            createdActionGroups: [],
            galleryItems: [],
          },
        ],
      },
    };

    const projection = createPetRuntimeProjectionFromPreferences(preferences);

    expect(projection.availableActionGroupModes).not.toContain("feedback-shy");
    expect(projection.selectedAppliedActionIds["feedback-shy"]).toBeUndefined();
    expect(projection.triggerBindings["pet-click.body"]).toBeNull();
  });

  it("keeps imported suite user materials resolvable through the V2 pool path", () => {
    const userAssetRef = {
      type: "user" as const,
      assetId: "user:imported/pkg-1/feedback-shy",
    };
    const resolvedRootPool = {
      actionGroupId: "feedback-shy",
      coverAssetRef: userAssetRef,
      materialRefs: [{ assetRef: userAssetRef, enabled: true }],
      resolvedMaterialSources: {
        "user:imported/pkg-1/feedback-shy":
          "app-data://imported/pkg-1/feedback-shy.webp",
      },
    } satisfies PetActionGroupMaterialPool & {
      resolvedMaterialSources: Record<string, string>;
    };
    const preferences: Parameters<
      typeof createPetRuntimeProjectionFromPreferences
    >[0] = {
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      actionGroups: [
        {
          id: "feedback-shy",
          stateGroupId: "user-feedback",
          visualSlot: "feedback-shy",
          durationMs: 5_000,
          selectedAppliedActionId: null,
        },
      ],
      actionGroupMaterialPools: [resolvedRootPool],
      actionGroupsV2: {
        version: 2,
        groups: [
          {
            id: "feedback-shy",
            source: "system",
            lifecycle: { state: "active" },
            display: { name: "害羞" },
            behavior: {
              stateGroupId: "user-feedback",
              trigger: { triggerRef: "pet-click.body" },
              motion: { selectedAppliedActionId: null },
              duration: { type: "fixed", durationMs: 5_000 },
              returnTarget: { type: "previous" },
            },
            visual: {
              slotRef: "feedback-shy",
              materialPool: {
                coverMaterialId: "mat_imported_shy",
                materials: [
                  { id: "mat_imported_shy", assetRef: userAssetRef, enabled: true },
                ],
              },
            },
          },
        ],
      },
      createdActionGroups: [],
      removedActionEditorActionGroupIds: [],
      suiteLibrary: {
        activeSuiteId: "imported-suite",
        suites: [
          {
            id: "imported-suite",
            name: "Imported",
            provenance: { type: "imported" },
            restConfig: DEFAULT_PET_REST_CONFIG,
            appearanceSources: {},
            appearanceRefs: { "feedback-shy": userAssetRef },
            actionEditorActionGroupSettings: {},
            createdActionGroups: [],
            galleryItems: [],
          },
        ],
      },
    };

    const projection = createPetRuntimeProjectionFromPreferences(preferences);
    const shyGroup = projection.actionGroups.find(
      (group) => group.id === "feedback-shy",
    );

    expect(shyGroup).toBeTruthy();
    expect(shyGroup?.materialPool.usesLegacySingleMaterial).toBe(false);
    expect(shyGroup?.materialPool.enabledMaterials[0]?.src).toBe(
      "app-data://imported/pkg-1/feedback-shy.webp",
    );
    expect(projection.availableActionGroupModes).toContain("feedback-shy");
  });

  it("disables missing optional action groups for non-default suites", () => {
    const preferences: Parameters<
      typeof createPetRuntimeProjectionFromPreferences
    >[0] = {
      appearanceSources: {
        idle: "/firefly-idle.webp",
        "feedback-shy": "/firefly-shy.webp",
      },
      actionEditorActionGroupSettings: {},
      actionGroups: undefined,
      createdActionGroups: [],
      removedActionEditorActionGroupIds: [],
      triggerBindings: {
        "pet-click.head": "feedback-head-pat",
        "pet-click.body": "feedback-shy",
        "context-menu.feedback": "feedback-phone-call",
        "scheduler.free-activity": null,
        "ai.action.expression": "expression",
        "ai.action.expression-singing": "expression-singing",
        "ai.action.expression-crying": "expression-crying",
        "ai.action.expression-angry": "expression-angry",
        "ai.action.expression-happy": "expression-happy",
        "ai.action.expression-sleepy": "expression-sleepy",
        "ai.action.expression-smug": "expression-smug",
        "ai.action.expression-confused": "expression-confused",
        "ai.expression.happy": "expression-happy",
        "ai.expression.shy": "feedback-shy",
        "ai.presence.thinking": "feedback-thinking",
      },
      suiteLibrary: {
        activeSuiteId: "user-firefly-suite",
        suites: [
          {
            id: "default-suite",
            name: "Default",
            restConfig: DEFAULT_PET_REST_CONFIG,
            appearanceSources: {},
            appearanceRefs: {},
            actionEditorActionGroupSettings: {},
            createdActionGroups: [],
            galleryItems: [],
          },
          {
            id: "user-firefly-suite",
            name: "Q Firefly",
            restConfig: DEFAULT_PET_REST_CONFIG,
            appearanceSources: {
              idle: "/firefly-idle.webp",
              "feedback-shy": "/firefly-shy.webp",
            },
            appearanceRefs: {},
            actionEditorActionGroupSettings: {},
            createdActionGroups: [],
            galleryItems: [],
          },
        ],
      },
    };

    const projection = createPetRuntimeProjectionFromPreferences(preferences);

    expect(projection.availableActionGroupModes).toContain("idle");
    expect(projection.availableActionGroupModes).toContain("feedback-shy");
    expect(projection.availableActionGroupModes).not.toContain(
      "feedback-thinking",
    );
    expect(projection.triggerBindings["ai.presence.thinking"]).toBeNull();
    expect(projection.triggerBindings["ai.expression.shy"]).toEqual({
      actionGroupId: "feedback-shy",
      actionToken: "feedback-shy",
    });
  });
});

describe("compileQuickReplySpeechPoseCandidates", () => {
  const groups = [
    { id: "talk-a", slot: "expression", materialPool: { usesLegacySingleMaterial: true, enabledMaterials: [] }, summary: { selectedTemplateFailureReason: null } },
    { id: "talk-b", slot: "expression", materialPool: { usesLegacySingleMaterial: true, enabledMaterials: [] }, summary: { selectedTemplateFailureReason: null } },
    { id: "broken", slot: "expression", materialPool: { usesLegacySingleMaterial: true, enabledMaterials: [] }, summary: { selectedTemplateFailureReason: "missing-template" } },
    { id: "empty-pool", slot: "free-activity", materialPool: { usesLegacySingleMaterial: false, enabledMaterials: [{ id: "x", src: "" }] }, summary: { selectedTemplateFailureReason: null } },
    { id: "pool", slot: "free-activity", materialPool: { usesLegacySingleMaterial: false, enabledMaterials: [{ id: "m1", src: "a.webp" }, { id: "m2", src: "b.webp" }] }, summary: { selectedTemplateFailureReason: null } },
    { id: "no-slot", slot: null, materialPool: { usesLegacySingleMaterial: true, enabledMaterials: [] }, summary: { selectedTemplateFailureReason: null } },
    { id: "idle", slot: "idle", materialPool: { usesLegacySingleMaterial: true, enabledMaterials: [] }, summary: { selectedTemplateFailureReason: null } },
  ] as unknown as PetRuntimeActionGroup[];
  const available = ["expression", "free-activity", "idle"] as PetRuntimeAvailableActionGroupMode[];

  it("keeps the configured order, drops duplicates and everything that cannot play", () => {
    expect(compileQuickReplySpeechPoseCandidates(
      ["pool", "talk-b", "pool", "missing", "broken", "empty-pool", "no-slot", "idle"],
      groups,
      available,
    )).toEqual([
      { actionToken: "free-activity", actionGroupId: "pool", materialIds: ["m1", "m2"] },
      { actionToken: "expression", actionGroupId: "talk-b", materialIds: [] },
    ]);
  });

  it("drops a group whose mode is not available at runtime", () => {
    expect(compileQuickReplySpeechPoseCandidates(["talk-a", "pool"], groups, ["expression"])).toEqual([
      { actionToken: "expression", actionGroupId: "talk-a", materialIds: [] },
    ]);
  });
});
