import { describe, expect, it } from "vitest";
import { getRuntimeActionTemplateCatalog } from "../runtime/pet-applied-actions";
import {
	createDesktopPetActionEditorModel,
	getPetActionEditorActionGroupDefinition,
	type PetActionEditorCreatedActionGroupInput,
	resolvePetActionEditorActionGroupSlot,
} from "./pet-action-editor-model";

describe("pet-action-editor-model", () => {
	it("resolves actionEditor action group ids to visual slots", () => {
		expect(resolvePetActionEditorActionGroupSlot("idle")).toBe("idle");
		expect(resolvePetActionEditorActionGroupSlot("feedback-shy")).toBe(
			"feedback-shy",
		);
		expect(resolvePetActionEditorActionGroupSlot("expression")).toBe(
			"expression",
		);
	});

	it("resolves actionEditor action group ids to canonical definitions", () => {
		expect(getPetActionEditorActionGroupDefinition("rest-phone")).toMatchObject({
			id: "rest-phone",
			visualSlot: "free-activity",
			behaviorState: "free-activity",
		});
	});

	it("uses stored author display metadata for built-in and created groups", () => {
		const model = createDesktopPetActionEditorModel({
			appearanceSources: {},
			actionGroupSettings: {},
			actionGroups: [
				{
					id: "idle",
					stateGroupId: "idle",
					visualSlot: "idle",
					durationMs: 5000,
					selectedAppliedActionId: null,
				},
				{
					id: "rest-phone",
					name: "猫咪理毛",
					description: "用爪子整理脸侧的毛。",
					stateGroupId: "free-activity",
					visualSlot: "free-activity",
					durationMs: 5000,
					selectedAppliedActionId: null,
				},
				{
					id: "cat-stretch",
					name: "伸懒腰",
					description: "趴低前身，再缓缓抬起。",
					stateGroupId: "free-activity",
					visualSlot: "free-activity",
					durationMs: 5000,
					selectedAppliedActionId: null,
				},
			],
		});

		expect(model.actionGroups.find((group) => group.id === "rest-phone")?.definition)
			.toMatchObject({ name: "猫咪理毛", description: "用爪子整理脸侧的毛。" });
		expect(model.actionGroups.find((group) => group.id === "cat-stretch")?.definition)
			.toMatchObject({ name: "伸懒腰", description: "趴低前身，再缓缓抬起。" });
	});

	it("gives unnamed free-activity groups stable neutral display names", () => {
		const model = createDesktopPetActionEditorModel({
			appearanceSources: {},
			actionGroupSettings: {},
			actionGroups: [
				{ id: "idle", stateGroupId: "idle", visualSlot: "idle", durationMs: 5000, selectedAppliedActionId: null },
				{ id: "rest-phone", stateGroupId: "free-activity", visualSlot: "free-activity", durationMs: 5000, selectedAppliedActionId: null },
				{ id: "rest-looking", stateGroupId: "free-activity", visualSlot: "free-activity", durationMs: 5000, selectedAppliedActionId: null },
			],
		});

		expect(model.actionGroups.filter((group) => group.summary.stateGroupId === "free-activity").map((group) => group.definition.name))
			.toEqual(["随机动作组 1", "随机动作组 2"]);
	});

	function getActionGroup(
		slot: string,
		actionGroupSettings: Record<
			string,
			{ durationMs: number; selectedAppliedActionId: string | null }
		> = {},
	) {
		const model = createDesktopPetActionEditorModel({
			appearanceSources: {},
			actionGroupSettings,
		});
		const actionGroup = model.actionGroups.find(
			(group) => group.id === slot || group.slot === slot,
		);

		expect(actionGroup).toBeDefined();

		if (!actionGroup) {
			throw new Error(`Expected action group for ${slot}`);
		}

		return actionGroup;
	}

	function getActionGroupById(
		id: string,
		actionGroupSettings: Record<
			string,
			{ durationMs: number; selectedAppliedActionId: string | null }
		> = {},
	) {
		const model = createDesktopPetActionEditorModel({
			appearanceSources: {},
			actionGroupSettings,
		});
		const actionGroup = model.actionGroups.find(
			(group) => "id" in group && group.id === id,
		);

		expect(actionGroup).toBeDefined();

		if (!actionGroup) {
			throw new Error(`Expected action group for ${id}`);
		}

		return actionGroup;
	}

	function createModelWithCreatedActionGroups(
		createdActionGroups: PetActionEditorCreatedActionGroupInput[],
	) {
		return createDesktopPetActionEditorModel({
			appearanceSources: {},
			actionGroupSettings: {},
			createdActionGroups,
		});
	}

	it("returns flat action groups with attached state-group metadata", () => {
		const model = createDesktopPetActionEditorModel({
			appearanceSources: {},
			actionGroupSettings: {},
		});

		expect(model.actionGroups.map((group) => group.slot)).toEqual([
			"idle",
			"free-activity",
			"free-activity",
			"free-activity",
			"feedback-head-pat",
			"feedback-shy",
			"feedback-phone-call",
			"feedback-thinking",
			"expression",
			"expression-singing",
			"expression-crying",
			"expression-angry",
			"expression-happy",
			"expression-sleepy",
			"expression-smug",
			"expression-confused",
			"working",
		]);

		expect(getActionGroup("rest-phone")).toMatchObject({
			summary: {
				stateGroupId: "free-activity",
				stateGroupName: "自由活动状态组",
				stateGroupTag: "自由活动",
				stateGroupRuleSummary: "空闲后触发，随机选择动作组，再回到静息态。",
			},
		});

		expect(getActionGroup("feedback-shy")).toMatchObject({
			summary: {
				stateGroupId: "user-feedback",
				stateGroupName: "用户反馈状态组",
				stateGroupTag: "用户反馈",
			},
		});

		expect(getActionGroup("expression")).toMatchObject({
			definition: {
				id: "expression",
				name: "星星眼表情组",
				visualSlot: "expression",
				behaviorState: "expression",
			},
			summary: {
				stateGroupId: "expression",
				stateGroupName: "表情状态组",
				stateGroupTag: "表情",
				stateGroupRuleSummary: "由 LLM 受控触发，短暂表达后回到静息态。",
			},
		});

		expect(
			model.actionGroups
				.filter((group) => group.summary.stateGroupId === "expression")
				.map((group) => group.definition.name),
		).toEqual([
			"星星眼表情组",
			"唱歌表情组",
			"大哭表情组",
			"生气表情组",
			"开心表情组",
			"困倦表情组",
			"得意表情组",
			"疑惑表情组",
		]);
		expect(model.actionGroups.map((group) => group.id)).not.toContain(
			"expression-angry-2",
		);
	});

	it("merges created free-activity items after built-in free-activity groups and marks them as user-owned", () => {
		const model = createModelWithCreatedActionGroups([
			{
				id: "user-rest-1",
				name: "摸鱼伸展",
				stateGroupId: "free-activity",
				visualSlot: "free-activity",
				imageSrc: "data:image/png;base64,custom-rest",
				durationMs: 6400,
				selectedAppliedActionId: null,
			},
		]);

		expect(model.actionGroups.map((group) => group.id)).toEqual([
			"idle",
			"rest-phone",
			"rest-tiptoe",
			"rest-popsicle",
			"user-rest-1",
			"feedback-head-pat",
			"feedback-shy",
			"feedback-phone-call",
			"feedback-thinking",
			"expression",
			"expression-singing",
			"expression-crying",
			"expression-angry",
			"expression-happy",
			"expression-sleepy",
			"expression-smug",
			"expression-confused",
			"working",
		]);

		expect(
			model.actionGroups.find((group) => group.id === "user-rest-1"),
		).toMatchObject({
			source: "user",
			definition: {
				name: "摸鱼伸展",
			},
			editable: {
				durationMs: 6400,
				imageSrc: "data:image/png;base64,custom-rest",
			},
			resolvedVisual: {
				assetKey: "user-rest-1",
				src: "data:image/png;base64,custom-rest",
				hitTestSrc: "data:image/png;base64,custom-rest",
			},
		});
	});

	it("filters removed non-idle built-in action groups while preserving idle", () => {
		const model = createDesktopPetActionEditorModel({
			appearanceSources: {},
			actionGroupSettings: {},
			removedActionEditorActionGroupIds: [
				"rest-phone",
				"feedback-shy",
				"expression",
				"working",
				"idle",
			],
			createdActionGroups: [
				{
					id: "user-rest-1",
					stateGroupId: "free-activity",
					visualSlot: "free-activity",
					durationMs: 6400,
					selectedAppliedActionId: null,
				},
			],
		});

		expect(model.actionGroups.map((group) => group.id)).toEqual([
			"idle",
			"rest-tiptoe",
			"rest-popsicle",
			"user-rest-1",
			"feedback-head-pat",
			"feedback-phone-call",
			"feedback-thinking",
			"expression-singing",
			"expression-crying",
			"expression-angry",
			"expression-happy",
			"expression-sleepy",
			"expression-smug",
			"expression-confused",
		]);
	});

	it("projects authoring policy for idle fallback and editable non-idle groups", () => {
		const model = createModelWithCreatedActionGroups([
			{
				id: "user-rest-policy",
				stateGroupId: "free-activity",
				visualSlot: "free-activity",
				durationMs: 6400,
				selectedAppliedActionId: null,
			},
		]);
		const idle = model.actionGroups.find((group) => group.id === "idle");
		const feedback = model.actionGroups.find(
			(group) => group.id === "feedback-shy",
		);
		const userGroup = model.actionGroups.find(
			(group) => group.id === "user-rest-policy",
		);

		expect(idle?.authoringPolicy).toEqual({
			canEditAsset: true,
			canEditDuration: true,
			canEditTemplate: false,
			canDelete: false,
			canBindToTriggers: false,
			templateCatalogScope: "fallback-only",
			protectedReason: "idle-fallback",
		});
		expect(feedback?.authoringPolicy).toMatchObject({
			canEditAsset: true,
			canEditDuration: true,
			canEditTemplate: true,
			canDelete: true,
			canBindToTriggers: true,
			templateCatalogScope: "all-runtime-templates",
		});
		expect(userGroup?.authoringPolicy).toMatchObject({
			canDelete: true,
			canBindToTriggers: true,
			templateCatalogScope: "all-runtime-templates",
		});
	});

	it("keeps created free-activity groups visible after all built-in free-activity groups are removed", () => {
		const model = createDesktopPetActionEditorModel({
			appearanceSources: {},
			actionGroupSettings: {},
			removedActionEditorActionGroupIds: [
				"rest-phone",
				"rest-tiptoe",
				"rest-popsicle",
			],
			createdActionGroups: [
				{
					id: "user-rest-1",
					name: "摸鱼伸展",
					stateGroupId: "free-activity",
					visualSlot: "free-activity",
					durationMs: 6400,
					selectedAppliedActionId: null,
				},
			],
		});

		expect(model.actionGroups.map((group) => group.id)).toEqual([
			"idle",
			"user-rest-1",
			"feedback-head-pat",
			"feedback-shy",
			"feedback-phone-call",
			"feedback-thinking",
			"expression",
			"expression-singing",
			"expression-crying",
			"expression-angry",
			"expression-happy",
			"expression-sleepy",
			"expression-smug",
			"expression-confused",
			"working",
		]);
	});

	it("lets non-idle built-in and created groups choose any runtime action template", () => {
		const model = createModelWithCreatedActionGroups([
			{
				id: "user-rest-phone-panic",
				name: "慌乱摸鱼",
				stateGroupId: "free-activity",
				visualSlot: "free-activity",
				durationMs: 7000,
				selectedAppliedActionId: "expression-angry-pop",
			},
		]);
		const createdGroup = model.actionGroups.find(
			(group) => group.id === "user-rest-phone-panic",
		);
		const builtInRestPhone = model.actionGroups.find((group) => group.id === "rest-phone");
		const builtInWorking = model.actionGroups.find((group) => group.id === "working");

		expect(createdGroup).toMatchObject({
			source: "user",
			slot: "free-activity",
			editable: {
				selectedAppliedActionId: "expression-angry-pop",
			},
			summary: {
				selectedAppliedActionId: "expression-angry-pop",
				runtimeSelectedAppliedActionId: "expression-angry-pop",
				selectedAppliedActionLabel: "强力回弹",
				previewRuntimePlaybackType: "once",
			},
		});
		expect(createdGroup?.summary.availableAppliedActions).toContainEqual({
			id: "expression-angry-pop",
			label: "强力回弹",
		});
		expect(createdGroup?.summary.availableAppliedActions).toContainEqual({
			id: "thinking-tilt",
			label: "思考歪头",
		});
		expect(builtInRestPhone?.authoringPolicy.templateCatalogScope).toBe("all-runtime-templates");
		expect(builtInRestPhone?.summary.availableAppliedActions).toContainEqual({
			id: "expression-angry-pop",
			label: "强力回弹",
		});
		expect(builtInWorking?.summary.availableAppliedActions).toContainEqual({
			id: "expression-angry-pop",
			label: "强力回弹",
		});
	});

	it("accepts created action-group instances in non-idle state groups and rejects idle", () => {
		const model = createModelWithCreatedActionGroups([
			{
				id: "user-rest-2",
				stateGroupId: "free-activity",
				visualSlot: "free-activity",
				durationMs: 6400,
				selectedAppliedActionId: null,
			},
			{
				id: "user-working-1",
				stateGroupId: "working",
				visualSlot: "working",
				durationMs: 5000,
				selectedAppliedActionId: null,
			},
			{
				id: "bad-idle-1",
				stateGroupId: "idle",
				visualSlot: "idle",
				durationMs: 5000,
				selectedAppliedActionId: null,
			},
		]);

		expect(model.actionGroups.map((group) => group.id)).toEqual([
			"idle",
			"rest-phone",
			"rest-tiptoe",
			"rest-popsicle",
			"user-rest-2",
			"feedback-head-pat",
			"feedback-shy",
			"feedback-phone-call",
			"feedback-thinking",
			"expression",
			"expression-singing",
			"expression-crying",
			"expression-angry",
			"expression-happy",
			"expression-sleepy",
			"expression-smug",
			"expression-confused",
			"working",
			"user-working-1",
		]);
		expect(model.actionGroups.map((group) => group.id)).not.toContain(
			"bad-idle-1",
		);
	});

	it("separates canonical definition, editable projection, and derived summary", () => {
		const group = getActionGroupById("rest-phone", {
			"free-activity": { durationMs: 6500, selectedAppliedActionId: null },
		});

		expect(group).toMatchObject({
			id: "rest-phone",
			definition: {
				id: "rest-phone",
				visualSlot: "free-activity",
				behaviorState: "free-activity",
			},
			editable: {
				durationMs: 6500,
			},
			summary: {
				stateGroupTag: "自由活动",
			},
		});
	});

	it("maps slot-keyed settings through action-group identity", () => {
		const group = getActionGroupById("feedback-shy", {
			"feedback-shy": {
				durationMs: 7000,
				selectedAppliedActionId: "expression-angry-pop",
			},
		});

		expect(group).toMatchObject({
			id: "feedback-shy",
			definition: {
				visualSlot: "feedback-shy",
			},
			editable: {
				selectedAppliedActionId: "expression-angry-pop",
			},
			summary: {
				selectedAppliedActionLabel: "强力回弹",
			},
		});
	});

	it("keeps authored builtin selections playable instead of falling back", () => {
		const selections = [
			["feedback-shy", "shy-hide"],
			["feedback-shy", "slow-blink"],
			["feedback-phone-call", "tiny-wave"],
			["working", "loading-sway"],
		] as const;

		for (const [slot, templateId] of selections) {
			const group = getActionGroupById(slot, {
				[slot]: { durationMs: 6000, selectedAppliedActionId: templateId },
			});

			expect(group.summary).toMatchObject({
				selectedAppliedActionId: templateId,
				runtimeSelectedAppliedActionId: templateId,
				selectedTemplateCompatibility: "compatible",
				selectedTemplateFailureReason: null,
			});
			expect(
				group.summary.templateCatalogEntries.find((entry) => entry.id === templateId),
				`${templateId} should be an offerable template for ${slot}`,
			).toMatchObject({ id: templateId, compatible: true });
		}
	});

	it("keeps invalid stored selected ids unavailable without a silent fallback", () => {
		const group = getActionGroupById("feedback-shy", {
			"feedback-shy": {
				durationMs: 7000,
				selectedAppliedActionId: "missing-action",
			},
		});

		expect(group).toMatchObject({
			editable: {
				selectedAppliedActionId: "missing-action",
			},
			summary: {
				selectedAppliedActionId: "missing-action",
				runtimeSelectedAppliedActionId: null,
				previewAppliedActionId: null,
				selectedAppliedActionLabel: null,
				selectedTemplateCompatibility: "fallback",
			},
		});
		expect(group.summary.runtimeActionSummary).toContain("可选模板");
		expect(group.summary.selectedTemplateFailureReason).toContain(
			"missing-action",
		);
	});

	it("derives duration, customization status, and runtime summaries per flat action group", () => {
		const model = createDesktopPetActionEditorModel({
			appearanceSources: {
				idle: "data:image/png;base64,idle",
				"free-activity": "data:image/png;base64,phone",
			},
			actionGroupSettings: {
				"free-activity": { durationMs: 6500, selectedAppliedActionId: null },
			},
		});
		const restPhone = model.actionGroups.find(
			(group) => group.id === "rest-phone",
		);
		const idle = model.actionGroups.find((group) => group.slot === "idle");

		expect(restPhone).toMatchObject({
			editable: {
				durationMs: 6500,
				isCustomized: true,
			},
			summary: {
				runtimeActionSummary: "当前模板：强力回弹",
				selectedAppliedActionLabel: "强力回弹",
			},
		});
		expect(restPhone?.definition.stateGroupRuleSummary).toContain(
			"随机选择动作组",
		);

		expect(idle).toMatchObject({
			editable: {
				isCustomized: true,
			},
			summary: {
				runtimeActionSummary: "可选模板：静息",
			},
		});
		expect(idle?.definition.stateGroupRuleSummary).toContain("默认回到这里");
	});

	it("projects legacy built-in single images as read-only material pools", () => {
		const model = createDesktopPetActionEditorModel({
			appearanceSources: {
				"free-activity": "data:image/png;base64,phone",
			},
			actionGroupSettings: {},
		});
		const restPhone = model.actionGroups.find(
			(group) => group.id === "rest-phone",
		);

		expect(restPhone?.materialPool).toEqual({
			actionGroupId: "rest-phone",
			coverMaterial: {
				id: "rest-phone:legacy-single",
				assetRef: null,
				src: "data:image/png;base64,phone",
				enabled: true,
			label: "随机动作组 1",
				isLegacySingleMaterial: true,
			},
			enabledMaterials: [
				{
					id: "rest-phone:legacy-single",
					assetRef: null,
					src: "data:image/png;base64,phone",
					enabled: true,
					label: "随机动作组 1",
					isLegacySingleMaterial: true,
				},
			],
			materials: [
				{
					id: "rest-phone:legacy-single",
					assetRef: null,
					src: "data:image/png;base64,phone",
					enabled: true,
					label: "随机动作组 1",
					isLegacySingleMaterial: true,
				},
			],
			usesLegacySingleMaterial: true,
		});
	});

	it("keeps empty legacy built-in groups represented as empty material pools", () => {
		const group = getActionGroupById("feedback-thinking");

		expect(group.materialPool).toMatchObject({
			actionGroupId: "feedback-thinking",
			coverMaterial: {
				id: "feedback-thinking:legacy-single",
				assetRef: null,
				src: null,
				enabled: false,
				isLegacySingleMaterial: true,
			},
			enabledMaterials: [],
			usesLegacySingleMaterial: true,
		});
		expect(group.materialPool.materials).toHaveLength(1);
	});

	it("resolves bundled system material refs without precomputed material sources", () => {
		const model = createDesktopPetActionEditorModel({
			appearanceSources: {},
			actionGroupSettings: {},
			actionGroupMaterialPools: [
				{
					actionGroupId: "rest-phone",
					coverAssetRef: {
						type: "system",
						assetId: "bundled/xiaoz-rest-phone-2",
					},
					materialRefs: [
						{
							assetRef: {
								type: "system",
								assetId: "bundled/xiaoz-rest-phone-2",
							},
							enabled: true,
							label: "小Z（休息态-玩手机-2）",
						},
					],
				},
			],
		});
		const restPhone = model.actionGroups.find(
			(group) => group.id === "rest-phone",
		);

		expect(restPhone?.materialPool.coverMaterial).toMatchObject({
			assetRef: { type: "system", assetId: "bundled/xiaoz-rest-phone-2" },
			enabled: true,
			label: "小Z（休息态-玩手机-2）",
			isLegacySingleMaterial: false,
		});
		expect(restPhone?.materialPool.coverMaterial?.src).toContain(
			"pet-xiaoz-rest-phone-2.webp",
		);
	});

	it("projects created action-group asset refs and images into single-material pools", () => {
		const model = createModelWithCreatedActionGroups([
			{
				id: "user-rest-material",
				name: "摸鱼伸展",
				stateGroupId: "free-activity",
				visualSlot: "free-activity",
				assetRef: { type: "user", assetId: "gallery/rest-phone" },
				imageSrc: " data:image/png;base64,user-rest ",
				durationMs: 6400,
				selectedAppliedActionId: null,
			},
		]);
		const userGroup = model.actionGroups.find(
			(group) => group.id === "user-rest-material",
		);

		expect(userGroup?.materialPool).toEqual({
			actionGroupId: "user-rest-material",
			coverMaterial: {
				id: "user-rest-material:legacy-single",
				assetRef: { type: "user", assetId: "gallery/rest-phone" },
				src: "data:image/png;base64,user-rest",
				enabled: true,
				label: "摸鱼伸展",
				isLegacySingleMaterial: true,
			},
			enabledMaterials: [
				{
					id: "user-rest-material:legacy-single",
					assetRef: { type: "user", assetId: "gallery/rest-phone" },
					src: "data:image/png;base64,user-rest",
					enabled: true,
					label: "摸鱼伸展",
					isLegacySingleMaterial: true,
				},
			],
			materials: [
				{
					id: "user-rest-material:legacy-single",
					assetRef: { type: "user", assetId: "gallery/rest-phone" },
					src: "data:image/png;base64,user-rest",
					enabled: true,
					label: "摸鱼伸展",
					isLegacySingleMaterial: true,
				},
			],
			usesLegacySingleMaterial: true,
		});
	});

	it("exposes the full runtime template catalog for non-idle groups by default", () => {
		const model = createDesktopPetActionEditorModel({
			appearanceSources: {},
			actionGroupSettings: {},
		});
		const restPhone = model.actionGroups.find(
			(group) => group.id === "rest-phone",
		);
		const working = model.actionGroups.find(
			(group) => group.slot === "working",
		);

		expect(restPhone).toMatchObject({
			editable: {
				selectedAppliedActionId: "expression-angry-pop",
			},
			summary: {
				selectedAppliedActionLabel: "强力回弹",
				canSwitchAction: true,
				hasRuntimeAction: true,
			},
		});
		expect(restPhone?.summary.availableAppliedActions).toContainEqual({
			id: "expression-angry-pop",
			label: "强力回弹",
		});
		expect(restPhone?.summary.availableAppliedActions).toContainEqual({
			id: "expression-angry-pop",
			label: "强力回弹",
		});
		expect(restPhone?.summary.templateCandidateGroups.map((group) => group.scope)).toEqual([
			"slot-local",
			"shared-representative",
			"cross-slot",
		]);
		expect(restPhone?.summary.templateCandidateGroups[0].options).toEqual([
			{
				id: "sleepy-float",
				label: "昏昏漂浮",
				baseSlot: "free-activity",
			},
		]);
		expect(
			restPhone?.summary.templateCandidateGroups
				.flatMap((group) => group.options.map((option) => option.id))
				.sort(),
		).toEqual(getRuntimeActionTemplateCatalog().map((action) => action.reviewActionId).sort());

		expect(working).toMatchObject({
			editable: {
				selectedAppliedActionId: "expression-angry-pop",
			},
			summary: {
				selectedAppliedActionLabel: "强力回弹",
				canSwitchAction: true,
				hasRuntimeAction: true,
			},
		});
		expect(working?.summary.availableAppliedActions).toContainEqual({
			id: "expression-angry-pop",
			label: "强力回弹",
		});
		expect(working?.summary.availableAppliedActions).toContainEqual({
			id: "expression-angry-pop",
			label: "强力回弹",
		});
		expect(working?.summary.templateCandidateGroups.map((group) => group.scope)).toEqual([
			"slot-local",
			"shared-representative",
			"cross-slot",
		]);
		expect(working?.summary.templateCandidateGroups[0].options).toEqual([
			{
				id: "loading-sway",
				label: "加载摇摆",
				baseSlot: "working",
			},
		]);
		expect(working?.summary.templateCandidateGroups[1].options).toEqual([
			{
				id: "expression-angry-pop",
				label: "强力回弹",
				baseSlot: "expression-angry",
			},
		]);
		expect(working?.summary.templateCandidateGroups[2].options).toContainEqual({
			id: "soft-breath",
			label: "静息",
			baseSlot: "idle",
		});
	});

	it("exposes basic LLM-controlled expression action templates", () => {
		const expectations = [
			["expression", "expression-pop", "弹起回落"],
			["expression-singing", "expression-singing-pop", "探头显现"],
			["expression-crying", "smug-tilt", "轻轻歪头"],
			["expression-angry", "expression-angry-pop", "强力回弹"],
			["expression-happy", "expression-pop", "弹起回落"],
			["expression-sleepy", "sleepy-float", "昏昏漂浮"],
			["expression-smug", "expression-singing-pop", "探头显现"],
			["expression-confused", "smug-tilt", "轻轻歪头"],
		] as const;

		for (const [slot, selectedAppliedActionId, label] of expectations) {
			const expressionGroup = getActionGroup(slot);

			expect(expressionGroup).toMatchObject({
				editable: {
					selectedAppliedActionId,
				},
				summary: {
					selectedAppliedActionLabel: label,
					canSwitchAction: true,
					hasRuntimeAction: true,
					previewRuntimePlaybackType: ["smug-tilt", "sleepy-float"].includes(selectedAppliedActionId) ? "loop" : "once",
				},
			});
			expect(expressionGroup.summary.availableAppliedActions).toContainEqual({
				id: selectedAppliedActionId,
				label,
			});
			expect(expressionGroup.summary.availableAppliedActions).toContainEqual({
				id: "expression-angry-pop",
				label: "强力回弹",
			});
		}
		expect(getActionGroup("expression").summary.selectedAppliedActionEffectPresets).toContain(
			"alert-pop",
		);
	});

	it("keeps the group default while exposing cross-group templates", () => {
		const model = createDesktopPetActionEditorModel({
			appearanceSources: {},
			actionGroupSettings: {},
		});
		const restPhone = model.actionGroups.find(
			(group) => group.id === "rest-phone",
		);

		expect(restPhone).toMatchObject({
			editable: {
				selectedAppliedActionId: "expression-angry-pop",
			},
			summary: {
				defaultAppliedActionId: "expression-angry-pop",
				selectedAppliedActionLabel: "强力回弹",
				canSwitchAction: true,
			},
		});
		expect(restPhone?.summary.availableAppliedActions).toContainEqual({
			id: "expression-angry-pop",
			label: "强力回弹",
		});
		expect(restPhone?.summary.availableAppliedActions).toContainEqual({
			id: "expression-angry-pop",
			label: "强力回弹",
		});
	});

	it("includes applied action labels and selects the current runtime action for remapped slots", () => {
		const model = createDesktopPetActionEditorModel({
			appearanceSources: {},
			actionGroupSettings: {
				"feedback-shy": {
					durationMs: 7000,
					selectedAppliedActionId: "smug-tilt",
				},
			},
		});
		const shyGroup = model.actionGroups.find(
			(group) => group.slot === "feedback-shy",
		);
		const tiptoeGroup = model.actionGroups.find(
			(group) => group.id === "rest-tiptoe",
		);

			expect(tiptoeGroup).toMatchObject({
			editable: {
				selectedAppliedActionId: "expression-angry-pop",
			},
				summary: {
				runtimeActionSummary: "当前模板：强力回弹",
				selectedAppliedActionLabel: "强力回弹",
					selectedTemplatePlaybackType: "once",
					selectedTemplatePlaybackLabel: "单次播放",
					previewRuntimePlaybackType: "once",
				},
			});
		expect(tiptoeGroup?.summary.selectedAppliedActionEffectPresets).toContain(
			"alert-pop",
		);

		expect(shyGroup).toMatchObject({
			editable: {
				selectedAppliedActionId: "smug-tilt",
			},
			summary: {
				runtimeActionSummary: "当前模板：轻轻歪头",
				selectedAppliedActionLabel: "轻轻歪头",
				selectedTemplatePlaybackType: "loop",
				selectedTemplatePlaybackLabel: "循环播放",
			},
		});
		expect(tiptoeGroup?.summary.runtimeActionLabels).toContain("弹起回落");
		expect(tiptoeGroup?.summary.runtimeActionLabels).toContain("强力回弹");
		expect(shyGroup?.summary.availableAppliedActions).toContainEqual({
			id: "smug-tilt",
			label: "轻轻歪头",
		});
		expect(shyGroup?.summary.availableAppliedActions).toContainEqual({
			id: "expression-angry-pop",
			label: "强力回弹",
		});
		expect(shyGroup?.summary.selectedAppliedActionEffectPresets).toContain(
			"micro-tilt",
		);
	});

	it("exposes the required motion duration for the preview action", () => {
		const model = createDesktopPetActionEditorModel({
			appearanceSources: {},
			actionGroupSettings: {
				"free-activity": {
					durationMs: 5000,
					selectedAppliedActionId: "expression-pop",
				},
			},
		});
		const tiptoeGroup = model.actionGroups.find((group) => group.id === "rest-tiptoe");

		expect(tiptoeGroup?.summary.previewAppliedActionId).toBe("expression-pop");
		expect(tiptoeGroup?.summary.requiredMotionDurationMs).toBe(900);
		expect(tiptoeGroup?.summary.previewAppliedActionMotionCycleMs).toBeNull();
		expect(tiptoeGroup?.summary.previewAppliedActionMotionDurationMs).toBe(1200);
	});

	it("projects the runtime completion duration independently from preset cadence requirements", () => {
		const template = {
			schemaVersion: 1 as const, id: "user/slow-tilt", display: { label: "Slow tilt" }, baseSlot: "idle" as const,
			motion: { effectPresets: ["micro-tilt"] as const, playbackType: "once" as const, motionCycleMs: 3400 },
		};
		const model = createDesktopPetActionEditorModel({
			appearanceSources: {}, actionGroupSettings: {
				"free-activity": { durationMs: 5000, selectedAppliedActionId: template.id },
				working: { durationMs: 5000, selectedAppliedActionId: "expression-angry-pop" },
			}, actionTemplates: [template],
		});
		expect(model.actionGroups.find((group) => group.id === "rest-phone")?.summary).toMatchObject({
			requiredMotionDurationMs: 900, previewAppliedActionMotionCycleMs: 3400, previewAppliedActionMotionDurationMs: 3400,
		});
		const restPhone = model.actionGroups.find((group) => group.id === "rest-phone");
		expect(
			restPhone?.summary.templateCandidateGroups
				.find((group) => group.scope === "cross-slot")
				?.options,
		).toContainEqual({
			id: template.id,
			label: "Slow tilt",
			baseSlot: "idle",
		});
		expect(model.actionGroups.find((group) => group.id === "working")?.summary).toMatchObject({
			previewAppliedActionMotionCycleMs: null, previewAppliedActionMotionDurationMs: 900,
		});
	});

	it("keeps idle unbound by default while still exposing idle template candidates", () => {
		const idleGroup = getActionGroup("idle");

		expect(idleGroup).toBeDefined();
		expect(idleGroup?.summary.availableAppliedActions).toContainEqual({
			id: "soft-breath",
			label: "静息",
		});
		expect(idleGroup?.summary.defaultAppliedActionId).toBe("soft-breath");
		expect(idleGroup?.summary.systemRole).toBe("baseline-fallback");
		expect(idleGroup?.summary.usesSystemDefault).toBe(true);
		expect(idleGroup?.summary).toMatchObject({
			previewAppliedActionId: "soft-breath",
			previewTemplatePlaybackType: "loop",
			previewAppliedActionEffectPresets: "translate-y-bob micro-tilt",
		});
		expect(idleGroup?.editable.selectedAppliedActionId).toBe(null);
		expect(idleGroup?.summary.selectedAppliedActionId).toBe(null);
		expect(idleGroup?.summary.runtimeSelectedAppliedActionId).toBe(null);
		expect(idleGroup?.summary.selectedAppliedActionLabel).toBe(null);
		expect(idleGroup?.summary.runtimeActionSummary).toBe("可选模板：静息");
		expect(idleGroup?.summary.canSwitchAction).toBe(false);
		expect(idleGroup?.definition.systemRole).toBe("baseline-fallback");
		expect(idleGroup?.definition.isFallbackAnchor).toBe(true);
	});

	it("keeps non-idle groups out of the system baseline role", () => {
		const restPhoneGroup = getActionGroup("rest-phone");

		expect(restPhoneGroup?.definition.systemRole).toBe(null);
		expect(restPhoneGroup?.definition.isFallbackAnchor).toBe(false);
		expect(restPhoneGroup?.summary.systemRole).toBe(null);
		expect(restPhoneGroup?.summary.usesSystemDefault).toBe(false);
		expect(restPhoneGroup?.summary.runtimeSelectedAppliedActionId).toBe(
			"expression-angry-pop",
		);
	});

	it("prefers a valid stored selected applied action id over the slot default", () => {
		const shyGroup = getActionGroup("feedback-shy", {
			"feedback-shy": {
				durationMs: 7000,
				selectedAppliedActionId: "expression-angry-pop",
			},
		});

		expect(shyGroup?.summary.availableAppliedActions).toContainEqual({
			id: "smug-tilt",
			label: "轻轻歪头",
		});
		expect(shyGroup?.summary.availableAppliedActions).toContainEqual({
			id: "expression-angry-pop",
			label: "强力回弹",
		});
		expect(shyGroup?.summary.defaultAppliedActionId).toBe("smug-tilt");
		expect(shyGroup?.editable.selectedAppliedActionId).toBe("expression-angry-pop");
		expect(shyGroup?.summary.runtimeSelectedAppliedActionId).toBe(
			"expression-angry-pop",
		);
		expect(shyGroup?.summary.selectedAppliedActionLabel).toBe("强力回弹");
		expect(shyGroup?.summary.canSwitchAction).toBe(true);
	});

	it("keeps idle selection empty when only one template candidate exists", () => {
		const idleGroup = getActionGroup("idle");

		expect(idleGroup?.summary.availableAppliedActions).toHaveLength(1);
		expect(idleGroup?.summary.selectedAppliedActionLabel).toBe(null);
		expect(idleGroup?.editable.selectedAppliedActionId).toBe(null);
		expect(idleGroup?.summary.canSwitchAction).toBe(false);
	});

	it("exposes switchable action facts when multiple actions exist", () => {
		const shyGroup = getActionGroup("feedback-shy");

		expect(shyGroup?.summary.availableAppliedActions).toContainEqual({
			id: "smug-tilt",
			label: "轻轻歪头",
		});
		expect(shyGroup?.summary.availableAppliedActions).toContainEqual({
			id: "expression-angry-pop",
			label: "强力回弹",
		});
		expect(shyGroup?.summary.defaultAppliedActionId).toBe("smug-tilt");
		expect(shyGroup?.editable.selectedAppliedActionId).toBe("smug-tilt");
		expect(shyGroup?.summary.runtimeSelectedAppliedActionId).toBe("smug-tilt");
		expect(shyGroup?.summary.selectedAppliedActionLabel).toBe("轻轻歪头");
		expect(shyGroup?.summary.canSwitchAction).toBe(true);
	});

	it("drops invalid stored selected action ids from the read model", () => {
		const shyGroup = getActionGroup("feedback-shy", {
			"feedback-shy": {
				durationMs: 7000,
				selectedAppliedActionId: "missing-action",
			},
		});

		expect(shyGroup?.summary.defaultAppliedActionId).toBe("smug-tilt");
		expect(shyGroup?.editable.selectedAppliedActionId).toBe("missing-action");
		expect(shyGroup?.summary.selectedAppliedActionLabel).toBe(null);
		expect(shyGroup?.summary.selectedTemplateCompatibility).toBe("fallback");
		expect(shyGroup?.summary.selectedTemplateFailureReason).toContain("missing-action");
	});

	it("keeps runtime-applied facts separate from removed legacy flat aliases", () => {
		const shyGroup = createDesktopPetActionEditorModel({
			appearanceSources: {},
			actionGroupSettings: {
				"feedback-shy": {
					durationMs: 7000,
					selectedAppliedActionId: "expression-angry-pop",
				},
			},
		}).actionGroups.find((group) => group.slot === "feedback-shy");

		expect(shyGroup?.summary.runtimeActionSummary).toBe("当前模板：强力回弹");
		expect(shyGroup?.editable.selectedAppliedActionId).toBe("expression-angry-pop");
		expect(shyGroup).not.toHaveProperty("actionType");
		expect(shyGroup).not.toHaveProperty("runtimeActionSummary");
		expect(shyGroup).not.toHaveProperty("selectedAppliedActionId");
		expect(shyGroup).not.toHaveProperty("availableAppliedActions");
	});
});
