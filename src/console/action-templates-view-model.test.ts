import { describe, expect, it } from "vitest";
import type { PetActionEditorModelInput } from "../suite/pet-action-editor-model";
import { createDesktopPetActionEditorModel } from "../suite/pet-action-editor-model";
import { createActionTemplatesViewModel, filterCurrentSuiteTemplates } from "./action-templates-view-model";

function createViewModelFromInput(input: PetActionEditorModelInput) {
	return createActionTemplatesViewModel({
		actionEditorModel: createDesktopPetActionEditorModel(input),
	});
}

function findTemplate(viewModel: ReturnType<typeof createViewModelFromInput>, templateId: string) {
	const template = viewModel.allTemplates.find((entry) => entry.id === templateId);

	if (!template) {
		throw new Error(`Expected template ${templateId} to be present in the view model`);
	}

	return template;
}

function findGroup(viewModel: ReturnType<typeof createViewModelFromInput>, actionGroupId: string) {
	const group = viewModel.currentSuiteGroups.find(
		(entry) => entry.actionGroupId === actionGroupId,
	);

	if (!group) {
		throw new Error(`Expected action group ${actionGroupId} to be present in the view model`);
	}

	return group;
}

const PLAYABLE_TEMPLATE_IDS = [
	"soft-breath", "slow-blink", "sleepy-float", "happy-sway", "notice-loop",
	"expression-pop", "expression-singing-pop", "expression-angry-pop",
	"smug-tilt", "shy-hide", "tiny-wave", "thinking-tilt", "loading-sway",
];

function createAggregationEditorModel() {
	return createDesktopPetActionEditorModel({
		appearanceSources: {},
		actionGroupSettings: {},
		actionGroups: [
			{ id: "phone", name: "看手机", stateGroupId: "free-activity", visualSlot: "free-activity", imageSrc: "/fixtures/phone.webp", durationMs: 4300, selectedAppliedActionId: "expression-pop" },
			{ id: "work", name: "工作", stateGroupId: "working", visualSlot: "working", imageSrc: "/fixtures/work.webp", durationMs: 6000, selectedAppliedActionId: "happy-sway" },
			{ id: "feedback", name: "摸头", stateGroupId: "user-feedback", visualSlot: "feedback-head-pat", imageSrc: "/fixtures/feedback.webp", durationMs: 2200, selectedAppliedActionId: "expression-pop" },
			{ id: "eat", name: "吃点心", stateGroupId: "free-activity", visualSlot: "free-activity", imageSrc: "/fixtures/eat.webp", durationMs: 5100, selectedAppliedActionId: "expression-pop" },
		],
	});
}

describe("action-templates-view-model", () => {
	it("aggregates effective template IDs in first-seen order without losing usage context", () => {
		const actionEditorModel = createAggregationEditorModel();
		const sourceSnapshot = JSON.stringify(actionEditorModel);
		const viewModel = createActionTemplatesViewModel({ actionEditorModel });

		expect(viewModel.currentSuiteTemplates.map((entry) => entry.templateId)).toEqual(["expression-pop", "happy-sway"]);
		const pop = viewModel.currentSuiteTemplates[0];
		expect(pop.template).toBe(findTemplate(viewModel, "expression-pop"));
		expect(pop.usageCount).toBe(3);
		expect(pop.totalUsageCount).toBe(3);
		expect(pop.usages.map((usage) => usage.actionGroupId)).toEqual(["phone", "feedback", "eat"]);
		expect(pop.usages.map((usage) => [usage.name, usage.stateGroup.id, usage.slotId, usage.duration.actionGroupStayText])).toEqual([
			["看手机", "free-activity", "free-activity", "4.3s"],
			["摸头", "user-feedback", "feedback-head-pat", "2.2s"],
			["吃点心", "free-activity", "free-activity", "5.1s"],
		]);
		expect(pop.usages[1].returnTargetLabel).toBe("结束后回到触发前的状态");
		expect(pop.usages[0]).toBe(findGroup(viewModel, "phone"));
		expect(JSON.stringify(actionEditorModel)).toBe(sourceSnapshot);
	});

	it("filters usages before recomputing counts and removes empty aggregate rows", () => {
		const viewModel = createActionTemplatesViewModel({ actionEditorModel: createAggregationEditorModel() });
		const filtered = filterCurrentSuiteTemplates(viewModel.currentSuiteTemplates, "free-activity");

		expect(filtered).toHaveLength(1);
		expect(filtered[0]).toMatchObject({ templateId: "expression-pop", usageCount: 2, totalUsageCount: 3 });
		expect(filtered[0].usages.map((usage) => usage.actionGroupId)).toEqual(["phone", "eat"]);
		expect(filterCurrentSuiteTemplates(viewModel.currentSuiteTemplates, "expression")).toEqual([]);
		expect(filterCurrentSuiteTemplates(viewModel.currentSuiteTemplates, null)).toBe(viewModel.currentSuiteTemplates);
		expect(viewModel.currentSuiteTemplates[0].usageCount).toBe(3);
		expect(viewModel.currentSuiteTemplates[0].usages).toHaveLength(3);
	});

	it("keeps resolved disabled entries preview-only and distinguishes entries with the same URL", () => {
		const viewModel = createViewModelFromInput({
			appearanceSources: {},
			actionGroupSettings: {},
			actionGroupMaterialPools: [{
				actionGroupId: "rest-phone",
				coverAssetRef: null,
				materialRefs: [
					{ assetRef: { type: "user", assetId: "first" }, enabled: true, label: "当前素材" },
					{ assetRef: { type: "user", assetId: "second" }, enabled: false, label: "停用素材" },
					{ assetRef: { type: "user", assetId: "unresolved" }, enabled: true },
				],
				resolvedMaterialSources: { first: " /fixtures/shared.webp ", second: "/fixtures/shared.webp" },
			}],
		});
		const group = findGroup(viewModel, "rest-phone");

		expect(group.materials).toEqual([
			{ id: "rest-phone:material-1", src: "/fixtures/shared.webp", label: "当前素材", enabled: true, previewOnly: false },
			{ id: "rest-phone:material-2", src: "/fixtures/shared.webp", label: "停用素材", enabled: false, previewOnly: true },
		]);
		expect(viewModel.currentSuiteTemplates).toHaveLength(1);
		expect(viewModel.currentSuiteTemplates[0].usages).toEqual([group]);
		expect(group.previewActionGroup.materialPool.enabledMaterials.map((material) => material.id)).toEqual(["rest-phone:material-1", "rest-phone:material-3"]);
	});

	it("excludes empty and unresolved usages but retains disabled-only and missing-template usages", () => {
		const actionEditorModel = createAggregationEditorModel();
		const phone = actionEditorModel.actionGroups.find((group) => group.id === "phone")!;
		const work = actionEditorModel.actionGroups.find((group) => group.id === "work")!;
		const feedback = actionEditorModel.actionGroups.find((group) => group.id === "feedback")!;
		const eat = actionEditorModel.actionGroups.find((group) => group.id === "eat")!;
		phone.materialPool.materials[0].enabled = false;
		phone.materialPool.enabledMaterials = [];
		work.materialPool.materials = [];
		feedback.materialPool.materials[0].src = "  ";
		eat.summary.previewAppliedActionId = "missing.template";
		const viewModel = createActionTemplatesViewModel({ actionEditorModel });

		expect(viewModel.currentSuiteTemplates.map((entry) => entry.templateId)).toEqual(["expression-pop", "missing.template"]);
		expect(viewModel.currentSuiteTemplates[0]).toMatchObject({ usageCount: 1, totalUsageCount: 1 });
		expect(viewModel.currentSuiteTemplates[0].usages[0].materials[0].previewOnly).toBe(true);
		expect(viewModel.currentSuiteTemplates[1].template.runtime.availability.reasonCode).toBe("missing-template");
		expect(viewModel.currentSuiteTemplates.flatMap((entry) => entry.usages.map((usage) => usage.actionGroupId))).toEqual(["phone", "eat"]);
		expect(viewModel.currentSuiteGroups.map((group) => group.actionGroupId)).toEqual(["idle", "phone", "work", "feedback", "eat"]);
	});

	it("aggregates by effective ID and keeps same-name templates distinct", () => {
		const actionEditorModel = createDesktopPetActionEditorModel({
			appearanceSources: { working: "/fixtures/shared.webp", "free-activity": "/fixtures/shared.webp" },
			actionGroupSettings: {
				working: { durationMs: 5000, selectedAppliedActionId: "user/one" },
				"free-activity": { durationMs: 5000, selectedAppliedActionId: "user/two" },
			},
			actionTemplates: ["user/one", "user/two"].map((id) => ({
				schemaVersion: 1, id, display: { label: "同名模板" }, baseSlot: "working",
				motion: { effectPresets: ["scale-pulse"], playbackType: "once", motionCycleMs: 900 },
			})),
		});
		const viewModel = createActionTemplatesViewModel({ actionEditorModel });
		expect(viewModel.currentSuiteTemplates).toHaveLength(2);
		expect(new Set(viewModel.currentSuiteTemplates.map((entry) => entry.templateId))).toEqual(new Set(["user/one", "user/two"]));
		expect(viewModel.currentSuiteTemplates.map((entry) => entry.template.label)).toEqual(["同名模板", "同名模板"]);

		const phone = actionEditorModel.actionGroups.find((group) => group.id === "rest-phone")!;
		phone.summary.previewAppliedActionId = "user/one";
		const fallbackView = createActionTemplatesViewModel({ actionEditorModel });
		expect(fallbackView.currentSuiteTemplates).toHaveLength(2);
		expect(fallbackView.currentSuiteTemplates[0]).toMatchObject({ templateId: "user/one", usageCount: 2 });
		expect(findGroup(fallbackView, "rest-phone").selectedTemplate.explicitSelectedTemplateId).toBe("user/two");
	});

	it("gives missing and duplicate material IDs distinct stable page identities", () => {
		const actionEditorModel = createAggregationEditorModel();
		const phone = actionEditorModel.actionGroups.find((group) => group.id === "phone")!;
		const material = phone.materialPool.materials[0];
		phone.materialPool.materials = [
			{ ...material, id: "" },
			{ ...material, id: "same-entry" },
			{ ...material, id: "same-entry" },
		];
		const viewModel = createActionTemplatesViewModel({ actionEditorModel });
		const ids = findGroup(viewModel, "phone").materials.map((entry) => entry.id);
		expect(new Set(ids).size).toBe(3);
		expect(ids[1]).toBe("same-entry");
		expect(findGroup(createActionTemplatesViewModel({ actionEditorModel }), "phone").materials.map((entry) => entry.id)).toEqual(ids);
	});

	it("keeps missing suite template references visible as unavailable entries", () => {
		const viewModel = createViewModelFromInput({
			appearanceSources: {},
			actionGroupSettings: {
				"free-activity": { durationMs: 5000, selectedAppliedActionId: "unknown.template" },
			},
		});
		expect(findGroup(viewModel, "rest-phone").selectedTemplate).toMatchObject({
			templateId: "unknown.template",
			explicitSelectedTemplateId: "unknown.template",
			failureReason: expect.any(String),
		});
		expect(findTemplate(viewModel, "unknown.template")).toMatchObject({
			id: "unknown.template",
			runtime: { registered: false, availability: { status: "unavailable", reasonCode: "missing-template" } },
			currentSuiteUsage: { selectedByActionGroupIds: ["rest-phone", "rest-tiptoe", "rest-popsicle"], isSelectedInCurrentSuite: true },
		});
		expect(viewModel.exhibitTemplates.some((template) => template.id === "unknown.template")).toBe(false);
	});

	it("shows suite-owned templates from the shared runtime catalog", () => {
		const viewModel = createViewModelFromInput({
			appearanceSources: {},
			actionGroupSettings: {
				working: { durationMs: 5000, selectedAppliedActionId: "user/tiny-cheer" },
			},
			actionTemplates: [{
				schemaVersion: 1,
				id: "user/tiny-cheer",
				display: { label: "小小欢呼", englishName: "Tiny cheer" },
				baseSlot: "working",
				motion: { effectPresets: ["scale-pulse"], playbackType: "once", motionCycleMs: 900 },
			}],
		});

		expect(findTemplate(viewModel, "user/tiny-cheer")).toMatchObject({
			source: "user",
			label: "小小欢呼",
			canonicalRole: "action-template",
			timingPolicy: "uniform",
			runtime: { registered: true, availability: { status: "available" } },
		});
	});

	it("keeps builtin registry ownership and metadata in the template projection", () => {
		const viewModel = createViewModelFromInput({
			appearanceSources: {},
			actionGroupSettings: {},
		});

		expect(findTemplate(viewModel, "expression-angry-pop")).toMatchObject({
			source: "builtin",
			canonicalRole: "action-template",
			templateGroup: { id: "interaction" },
			requiresNewArt: false,
		});
		expect(findTemplate(viewModel, "idle-baseline")).toMatchObject({
			source: "builtin",
			canonicalRole: "system-baseline",
			templateGroup: { id: "system" },
		});
	});

	it("keeps template playback consistent across target slots and retains copied preset timing", () => {
		const viewModel = createViewModelFromInput({
			appearanceSources: {},
			actionGroupSettings: {},
			actionTemplates: [{
				schemaVersion: 1,
				id: "user/copied-peek",
				display: { label: "摇摆副本" },
				baseSlot: "feedback-head-pat",
				motion: { effectPresets: ["peek-hide-reveal", "micro-tilt"], playbackType: "once", motionCycleMs: 1500, timingPolicy: "preset" },
			}],
		});
		for (const id of ["expression-singing-pop", "expression-pop", "user/copied-peek"]) {
			const template = findTemplate(viewModel, id);
			expect(template.timingPolicy).toBe("preset");
			expect(template.runtime.playbackBySlot).toMatchObject({
				"feedback-head-pat": "once",
				"expression-crying": "once",
				"free-activity": "once",
				working: "once",
			});
		}
		for (const id of ["happy-sway", "notice-loop", "soft-breath"]) {
			expect(findTemplate(viewModel, id).runtime.playbackBySlot).toMatchObject({
				"feedback-head-pat": "loop",
				"expression-crying": "loop",
				"free-activity": "loop",
				working: "loop",
			});
		}
		expect(findTemplate(viewModel, "expression-singing-pop")).toMatchObject({ label: "探头显现" });
		expect(findTemplate(viewModel, "expression-pop")).toMatchObject({ label: "弹起回落" });
		expect(findTemplate(viewModel, "happy-sway")).toMatchObject({ label: "快乐摇摆" });
		expect(findTemplate(viewModel, "expression-singing-pop").runtime.motionDurationBySlot).toMatchObject({
			working: 900,
			"free-activity": 1200,
		});
	});

	it("covers every canonical template with runtime registration and compatibility facts", () => {
		const viewModel = createViewModelFromInput({
			appearanceSources: {},
			actionGroupSettings: {},
		});

		expect(viewModel.allTemplates).toHaveLength(14);
		expect(viewModel.allTemplates.map((template) => template.id)).toEqual(
			expect.arrayContaining(["idle-baseline", "soft-breath", "slow-blink", "expression-angry-pop"]),
		);

		expect(viewModel.exhibitTemplates).toHaveLength(13);
		expect(viewModel.exhibitTemplates.every((template) => template.runtime.registered)).toBe(true);
		expect(
			viewModel.exhibitTemplates.every(
				(template) => template.runtime.availability.status === "available",
			),
		).toBe(true);
		expect(viewModel.exhibitTemplates.map((template) => template.id)).toEqual(
			expect.arrayContaining(PLAYABLE_TEMPLATE_IDS),
		);
		expect(viewModel.exhibitTemplates.map((template) => template.id)).not.toEqual(
			expect.arrayContaining(["idle-baseline"]),
		);
		expect(viewModel.allTemplates.map((template) => template.id)).not.toEqual(
			expect.arrayContaining(["double-take", "notice-pop"]),
		);

		for (const template of viewModel.exhibitTemplates) {
			expect(template.technical.requiredMotionDurationMs).toBe(
				template.runtime.availability.requiredDurationMs,
			);
			expect(template.templateGroup.label, `Expected ${template.id} group label`).toBeTruthy();
			expect(template.baseSlot.label, `Expected ${template.id} base slot label`).toBeTruthy();
			expect(["循环播放", "单次播放"]).toContain(template.playback.label);
			expect(template.effectComposition.summaryText, `Expected ${template.id} effects`).toBeTruthy();
		}
	});

	it("keeps the system baseline unavailable while authored templates stay playable", () => {
		const viewModel = createViewModelFromInput({
			appearanceSources: {},
			actionGroupSettings: {},
		});
		const slowBlink = findTemplate(viewModel, "slow-blink");
		const idleBaseline = findTemplate(viewModel, "idle-baseline");

		expect(slowBlink.runtime).toMatchObject({
			registered: true,
			availability: {
				status: "available",
				reasonCode: null,
			},
		});
		expect(slowBlink.playback).toMatchObject({
			playbackType: "loop",
			label: "循环播放",
		});
		expect(slowBlink.duration.templateMotionCycleText).toBe("1.8s");
		expect(slowBlink.technical.actionId).toBe("slow-blink");

		expect(idleBaseline.canonicalRole).toBe("system-baseline");
		expect(idleBaseline.runtime.availability.reasonCode).toBe("not-runtime-registered");
		expect(idleBaseline.runtime.availability.message).toContain("idle-baseline");
		expect(idleBaseline.runtime.availability.repairDirection).toContain("改选已注册模板");
	});

	it("keeps the template motion cycle separate from the action group stay duration", () => {
		const viewModel = createViewModelFromInput({
			appearanceSources: {},
			actionGroupSettings: {
				"free-activity": {
					durationMs: 800,
					selectedAppliedActionId: null,
				},
			},
		});
		const idleGroup = findGroup(viewModel, "idle");
		const restPhoneGroup = findGroup(viewModel, "rest-phone");

		expect(idleGroup.selectedTemplate.templateId).toBe("soft-breath");
		expect(idleGroup.duration.templateMotionCycleText).toBe("2.4s");
		expect(idleGroup.duration.actionGroupStayText).toBe("5s");
		expect(idleGroup.duration.hasSeparatedStayDuration).toBe(true);
		expect(idleGroup.duration.stayExceedsMotionCycle).toBe(true);
		expect(idleGroup.duration.note).toBeTruthy();

		expect(restPhoneGroup.selectedTemplate.templateId).toBe("expression-angry-pop");
		expect(restPhoneGroup.duration.templateMotionCycleText).toBe("1.2s");
		expect(restPhoneGroup.duration.actionGroupStayText).toBe("0.8s");
		expect(restPhoneGroup.duration.hasSeparatedStayDuration).toBe(true);
		expect(restPhoneGroup.duration.stayExceedsMotionCycle).toBe(false);
		expect(restPhoneGroup.duration.note).toBeNull();

		const strongReboundTilt = findTemplate(viewModel, "expression-angry-pop");
		expect(strongReboundTilt.duration.hasSeparatedStayDuration).toBe(false);
		expect(strongReboundTilt.duration.templateMotionCycleText).toBe("1.2s");
	});

	it("marks catalog base assets as sample-only previews and keeps runtime facts independent", () => {
		const viewModel = createViewModelFromInput({
			appearanceSources: {},
			actionGroupSettings: {},
		});
		const restPhoneGroup = findGroup(viewModel, "rest-phone");
		const strongReboundTilt = findTemplate(viewModel, "expression-angry-pop");

		expect(restPhoneGroup.asset).toMatchObject({
			status: "missing",
			reasonCode: "missing-action-group-material",
			enabledMaterialCount: 0,
		});
		expect(restPhoneGroup.asset.message).toBeTruthy();
		expect(restPhoneGroup.asset.repairDirection).toContain("导入并启用");
		expect(restPhoneGroup.previewAsset).toMatchObject({
			source: "catalog-base",
			isSampleAsset: true,
		});
		expect(restPhoneGroup.previewAsset.note).toContain("示例素材");

		expect(strongReboundTilt.currentSuiteUsage.isSelectedInCurrentSuite).toBe(true);
		expect(strongReboundTilt.currentSuiteUsage.selectedByActionGroupIds).toContain("rest-phone");
		expect(strongReboundTilt.previewAsset).toMatchObject({
			source: "catalog-base",
			isSampleAsset: true,
		});
		expect(strongReboundTilt.previewAsset.note).toContain("当前套组选择了该模板，但没有可用素材");
		expect(strongReboundTilt.runtime.availability.status).toBe("available");
	});

	it("does not silently treat missing materials in a non-default suite as runtime-available", () => {
		const viewModel = createViewModelFromInput({
			appearanceSources: {},
			actionGroupSettings: {},
			actionGroups: [
				{
					id: "rest-phone",
					stateGroupId: "free-activity",
					visualSlot: "free-activity",
					durationMs: 4200,
					selectedAppliedActionId: "expression-angry-pop",
					source: "user",
				},
			],
		});
		const restPhoneGroup = findGroup(viewModel, "rest-phone");
		const strongReboundTilt = findTemplate(viewModel, "expression-angry-pop");

		expect(viewModel.currentSuiteGroups.map((group) => group.actionGroupId)).toEqual([
			"idle",
			"rest-phone",
		]);

		expect(restPhoneGroup.asset).toMatchObject({
			status: "missing",
			reasonCode: "missing-action-group-material",
		});
		expect(restPhoneGroup.previewAsset.source).toBe("catalog-base");
		expect(restPhoneGroup.previewAsset.isSampleAsset).toBe(true);
		expect(restPhoneGroup.selectedTemplate.explicitSelectedTemplateId).toBe("expression-angry-pop");

		expect(strongReboundTilt.previewAsset.isSampleAsset).toBe(true);
		expect(strongReboundTilt.previewAsset.source).toBe("catalog-base");
		expect(strongReboundTilt.currentSuiteUsage.isSelectedInCurrentSuite).toBe(true);

		expect(viewModel.currentSuiteSelectedTemplateIds).toEqual(["soft-breath", "expression-angry-pop"]);
	});

	it("uses current suite materials when the action group has previewable materials", () => {
		const viewModel = createViewModelFromInput({
			appearanceSources: {
				"free-activity": "/fixtures/rest-phone.webp",
			},
			actionGroupSettings: {},
		});
		const restPhoneGroup = findGroup(viewModel, "rest-phone");
		const strongReboundTilt = findTemplate(viewModel, "expression-angry-pop");

		expect(restPhoneGroup.asset).toMatchObject({
			status: "ready",
			enabledMaterialCount: 1,
			previewableMaterialCount: 1,
			coverSrc: "/fixtures/rest-phone.webp",
			reasonCode: null,
		});
		expect(restPhoneGroup.previewAsset).toMatchObject({
			source: "current-suite-material",
			src: "/fixtures/rest-phone.webp",
			isSampleAsset: false,
			note: null,
		});
		expect(strongReboundTilt.previewAsset).toMatchObject({
			source: "current-suite-material",
			src: "/fixtures/rest-phone.webp",
			isSampleAsset: false,
		});
	});

	it("exposes action group context, runtime playback projection and authoring policy", () => {
		const viewModel = createViewModelFromInput({
			appearanceSources: {},
			actionGroupSettings: {},
		});
		const idleGroup = findGroup(viewModel, "idle");
		const restPhoneGroup = findGroup(viewModel, "rest-phone");
		const headPatGroup = findGroup(viewModel, "feedback-head-pat");
		const softBreath = findTemplate(viewModel, "soft-breath");

		expect(idleGroup.name).toBe("默认动作组");
		expect(idleGroup.slotLabel).toBe("待机");
		expect(idleGroup.stateGroup).toMatchObject({
			id: "idle",
			name: "静息状态组",
			tag: "静息",
			ruleSummary: "其他状态结束后默认回到这里。",
		});
		expect(idleGroup.returnTargetLabel).toBe("其他状态结束后回到这里");
		expect(idleGroup.selectedTemplate).toMatchObject({
			templateId: "soft-breath",
			explicitSelectedTemplateId: null,
			usesSystemDefault: true,
			selectionNote: "使用系统默认模板",
			compatibility: "system-default",
			failureReason: null,
		});
		expect(idleGroup.authoringPolicy.canEditTemplate).toBe(false);

		expect(restPhoneGroup.stateGroup).toMatchObject({
			id: "free-activity",
			name: "自由活动状态组",
			tag: "自由活动",
		});
		expect(restPhoneGroup.returnTargetLabel).toBe("结束后回到静息");
		expect(restPhoneGroup.authoringPolicy.canEditTemplate).toBe(true);

		expect(headPatGroup.selectedTemplate.templateId).toBe("happy-sway");
		expect(headPatGroup.templatePlayback).toMatchObject({
			templatePlaybackType: "loop",
			runtimeLivePlaybackType: "loop",
			differsFromRuntime: false,
		});
		expect(headPatGroup.templatePlayback.playback).toMatchObject({
			label: "循环播放",
			description: "可持续播放，直到停止",
		});

		expect(softBreath.label).toBe("轻呼吸");
		expect(softBreath.displayLabel).toBe("轻呼吸");
		expect(softBreath.runtimeLabel).toBe("静息");
		expect(softBreath.effectComposition.summaryText).toBe("上下轻晃 · 细小歪头");
		expect(softBreath.technical).toMatchObject({
			actionId: "soft-breath",
			baseSlotId: "idle",
			playbackType: "loop",
			requiredMotionDurationMs: 900,
		});

		expect(viewModel.currentSuiteSelectedTemplateIds).toEqual(
			expect.arrayContaining(["soft-breath", "expression-angry-pop", "expression-angry-pop"]),
		);
	});

	it("projects a default-pet library material separately from active-suite material", () => {
		const viewModel = createViewModelFromInput({
			appearanceSources: { "free-activity": "/suite/rest-phone.webp" },
			actionGroupSettings: {},
		});
		const template = findTemplate(viewModel, "expression-angry-pop");

		expect(viewModel.templateLibraryItems).toEqual(viewModel.exhibitTemplates);
		expect(viewModel.currentPetActionGroups).toEqual(viewModel.currentSuiteGroups);
		expect(template.previewAsset).toMatchObject({
			source: "current-suite-material",
			src: "/suite/rest-phone.webp",
		});
		expect(template.templateLibraryPreviewAsset).toMatchObject({
			source: "default-pet-material",
			isSampleAsset: true,
		});
		expect(template.templateLibraryPreviewAsset.src).not.toBe("/suite/rest-phone.webp");
		expect(template.templateLibraryMaterials[0]).toMatchObject({
			slot: "expression-angry",
			source: "default-pet-material",
			isDefault: true,
		});
		expect(template.templateLibraryMaterials.some((material) => !material.isDefault)).toBe(true);
	});
});
