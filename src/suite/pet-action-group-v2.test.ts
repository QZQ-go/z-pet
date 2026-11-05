import { describe, expect, it } from "vitest";
import { DEFAULT_PET_TRIGGER_BINDINGS } from "../state/pet-trigger-bindings";
import {
	mergePetSuiteActionGroupsV2FromLegacy,
	projectPetSuiteActionGroupsV2,
	projectPetTriggerBindingsFromActionGroupsV2,
} from "./pet-action-group-v2";

describe("projectPetSuiteActionGroupsV2", () => {
	it("projects built-in action groups with behavior contract and legacy appearance material", () => {
		const projection = projectPetSuiteActionGroupsV2({
			appearanceRefs: {
				"free-activity": { type: "system", assetId: "default-pet/rest-phone" },
			},
			actionEditorActionGroupSettings: {
				"free-activity": {
					durationMs: 6400,
					selectedAppliedActionId: "soft-breath",
				},
			},
		});

		const restPhone = projection.groups.find((group) => group.id === "rest-phone");

		expect(projection.version).toBe(2);
		expect(restPhone).toMatchObject({
			id: "rest-phone",
			source: "system",
			lifecycle: { state: "active" },
			behavior: {
				stateGroupId: "free-activity",
				trigger: { triggerRef: "scheduler.free-activity" },
				motion: { selectedAppliedActionId: "soft-breath" },
				duration: { type: "fixed", durationMs: 6400 },
				returnTarget: { type: "idle" },
			},
			visual: {
				slotRef: "free-activity",
				materialPool: {
					materials: [
						{
							assetRef: { type: "system", assetId: "default-pet/rest-phone" },
							enabled: true,
							label: "自由活动动作组",
						},
					],
				},
			},
		});
		expect(restPhone?.visual.materialPool.coverMaterialId).toMatch(
			/^legacy:rest-phone:/,
		);
		expect(restPhone?.visual.materialPool.materials[0]?.id).toBe(
			restPhone?.visual.materialPool.coverMaterialId,
		);
	});

	it("projects v1 material pools as visual contract materials with stable ids", () => {
		const firstProjection = projectPetSuiteActionGroupsV2({
			appearanceRefs: {},
			actionEditorActionGroupSettings: {},
			actionGroupMaterialPools: [
				{
					actionGroupId: "feedback-thinking",
					coverAssetRef: { type: "user", assetId: "user:thinking-b" },
					materialRefs: [
						{
							assetRef: { type: "user", assetId: "user:thinking-a" },
							enabled: false,
							label: "A",
						},
						{
							assetRef: { type: "user", assetId: "user:thinking-b" },
							enabled: true,
						},
					],
				},
			],
		});
		const secondProjection = projectPetSuiteActionGroupsV2({
			appearanceRefs: {},
			actionEditorActionGroupSettings: {},
			actionGroupMaterialPools: [
				{
					actionGroupId: "feedback-thinking",
					coverAssetRef: { type: "user", assetId: "user:thinking-b" },
					materialRefs: [
						{
							assetRef: { type: "user", assetId: "user:thinking-a" },
							enabled: false,
							label: "A",
						},
						{
							assetRef: { type: "user", assetId: "user:thinking-b" },
							enabled: true,
						},
					],
				},
			],
		});

		const thinking = firstProjection.groups.find(
			(group) => group.id === "feedback-thinking",
		);
		const nextThinking = secondProjection.groups.find(
			(group) => group.id === "feedback-thinking",
		);

		expect(thinking?.visual.materialPool.materials).toEqual([
			{
				id: expect.stringMatching(/^legacy:feedback-thinking:/),
				assetRef: { type: "user", assetId: "user:thinking-a" },
				enabled: false,
				label: "A",
			},
			{
				id: expect.stringMatching(/^legacy:feedback-thinking:/),
				assetRef: { type: "user", assetId: "user:thinking-b" },
				enabled: true,
			},
		]);
		expect(thinking?.visual.materialPool.coverMaterialId).toBe(
			thinking?.visual.materialPool.materials[1]?.id,
		);
		expect(nextThinking?.visual.materialPool.materials.map((material) => material.id)).toEqual(
			thinking?.visual.materialPool.materials.map((material) => material.id),
		);
	});

	it("projects created action groups and explicit trigger bindings by action group id", () => {
		const projection = projectPetSuiteActionGroupsV2({
			provenance: { type: "user" },
			appearanceRefs: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [
				{
					id: "user-rest-phone",
					name: "Phone Alt",
					stateGroupId: "free-activity",
					visualSlot: "free-activity",
					assetRef: { type: "user", assetId: "user:phone-alt" },
					durationMs: 7200,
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
				"ai.presence.thinking": "feedback-thinking",
			},
		});

		const created = projection.groups.find(
			(group) => group.id === "user-rest-phone",
		);

		expect(created).toMatchObject({
			source: "user",
			display: {
				name: "Phone Alt",
			},
			behavior: {
				stateGroupId: "free-activity",
				trigger: { triggerRef: "scheduler.free-activity" },
				motion: { selectedAppliedActionId: "soft-breath" },
				duration: { type: "fixed", durationMs: 7200 },
			},
			visual: {
				slotRef: "free-activity",
				materialPool: {
					materials: [
						{
							assetRef: { type: "user", assetId: "user:phone-alt" },
							enabled: true,
							label: "Phone Alt",
						},
					],
				},
			},
		});
	});

	it("keeps removed built-in action groups as inactive lifecycle records", () => {
		const projection = projectPetSuiteActionGroupsV2({
			appearanceRefs: {},
			actionEditorActionGroupSettings: {},
			removedActionEditorActionGroupIds: ["feedback-shy", "idle"],
		});

		const feedbackShy = projection.groups.find(
			(group) => group.id === "feedback-shy",
		);

		expect(projection.groups.map((group) => group.id)).toContain("idle");
		expect(feedbackShy).toMatchObject({
			id: "feedback-shy",
			source: "system",
			lifecycle: { state: "removed" },
			behavior: {
				stateGroupId: "user-feedback",
				returnTarget: { type: "previous" },
			},
		});
	});

	it("merges legacy material edits into existing v2 material identities and metadata", () => {
		const projection = mergePetSuiteActionGroupsV2FromLegacy({
			existingActionGroupsV2: {
				version: 2,
				groups: [
					{
						id: "rest-phone",
						source: "system",
						lifecycle: { state: "active" },
						display: { name: "手机动作组" },
						behavior: {
							stateGroupId: "free-activity",
							trigger: { triggerRef: "scheduler.free-activity" },
							motion: { selectedAppliedActionId: null },
							duration: { type: "fixed", durationMs: 5_000 },
							returnTarget: { type: "idle" },
						},
						visual: {
							slotRef: "free-activity",
							materialPool: {
								coverMaterialId: "mat_existing",
								materials: [
									{
										id: "mat_existing",
										assetRef: { type: "user", assetId: "user:phone-a" },
										enabled: true,
										label: "A",
										weight: 2,
										tags: ["warmup"],
									},
								],
							},
						},
					},
				],
			},
			appearanceRefs: {},
			actionEditorActionGroupSettings: {},
			actionGroupMaterialPools: [
				{
					actionGroupId: "rest-phone",
					coverAssetRef: { type: "user", assetId: "user:phone-a" },
					materialRefs: [
						{
							assetRef: { type: "user", assetId: "user:phone-a" },
							enabled: false,
							label: "Phone A",
						},
						{
							assetRef: { type: "user", assetId: "user:phone-b" },
							enabled: true,
							label: "Phone B",
						},
					],
				},
			],
			materializeLegacyMaterialIds: true,
		});

		const restPhone = projection.groups.find((group) => group.id === "rest-phone");

		expect(restPhone?.visual.materialPool.materials).toEqual([
			{
				id: "mat_existing",
				assetRef: { type: "user", assetId: "user:phone-a" },
				enabled: false,
				label: "Phone A",
				weight: 2,
				tags: ["warmup"],
			},
			{
				id: expect.stringMatching(/^mat_/),
				assetRef: { type: "user", assetId: "user:phone-b" },
				enabled: true,
				label: "Phone B",
			},
		]);
		expect(restPhone?.visual.materialPool.coverMaterialId).toBe("mat_existing");
	});

	it("can project trigger bindings from v2 behavior triggers", () => {
		const projection = projectPetTriggerBindingsFromActionGroupsV2({
			version: 2,
			groups: [
				{
					id: "feedback-shy",
					source: "system",
					lifecycle: { state: "active" },
					display: {},
					behavior: {
						stateGroupId: "user-feedback",
						trigger: { triggerRef: "pet-click.head" },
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
		});

		expect(projection?.["pet-click.head"]).toBe("feedback-shy");
		expect(projection?.["pet-click.body"]).toBeNull();
	});

	it("backfills the working trigger for old v2 suites without overriding an explicit disable", () => {
		const workingGroup = {
			id: "working",
			source: "system" as const,
			lifecycle: { state: "active" as const },
			display: {},
			behavior: {
				stateGroupId: "working" as const,
				trigger: { triggerRef: null },
				motion: { selectedAppliedActionId: null },
				duration: { type: "fixed" as const, durationMs: 5_000 },
				returnTarget: { type: "idle" as const },
			},
			visual: {
				slotRef: "working" as const,
				materialPool: { materials: [] },
			},
		};
		const actionGroupsV2 = { version: 2 as const, groups: [workingGroup] };

		expect(projectPetTriggerBindingsFromActionGroupsV2(actionGroupsV2)?.["ai.presence.working"])
			.toBe("working");
		expect(projectPetTriggerBindingsFromActionGroupsV2(actionGroupsV2, {
			...DEFAULT_PET_TRIGGER_BINDINGS,
			"ai.presence.working": null,
		})?.["ai.presence.working"]).toBeNull();
	});
});
