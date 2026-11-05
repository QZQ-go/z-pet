import { describe, expect, it } from "vitest";
import { createPetRuntimeProjection } from "./runtime-projection";
import {
	createDisabledGroupChainFixture,
	createMultiEntryTouchFeedbackChainFixture,
	createMultiGroupFreeActivityPoolChainFixture,
	createPoolOnlyAssetChainFixture,
} from "../suite/pet-action-chain-fixtures";
import { sanitizePetActionRoutesV1 } from "../suite/pet-action-routes";

describe("runtime projection action routes", () => {
	it("keeps both entries of a multi-entry touch feedback group runnable", () => {
		const fixture = createMultiEntryTouchFeedbackChainFixture();
		const projection = createPetRuntimeProjection({
			appearanceSources: {
				idle: "/idle.webp",
				"feedback-shy": "/shy.webp",
			},
			actionEditorActionGroupSettings: {},
			actionGroups: [
				{
					id: "feedback-shy",
					stateGroupId: "user-feedback",
					visualSlot: "feedback-shy",
					durationMs: 2000,
					selectedAppliedActionId: null,
				},
			],
			triggerBindings: fixture.triggerBindings,
			actionRoutes: fixture.actionRoutes,
		});

		expect(projection.triggerBindings["pet-click.body"]).toMatchObject({
			actionGroupId: "feedback-shy",
			actionToken: "feedback-shy",
			completion: { type: "return", target: "previous" },
		});
		expect(projection.triggerBindings["ai.expression.shy"]).toMatchObject({
			actionGroupId: "feedback-shy",
		});
		expect(projection.triggerBindings["context-menu.feedback"]).toMatchObject({
			actionGroupId: "feedback-shy",
		});
		expect(projection.actionCapabilityRegistry.get("feedback-shy")).toMatchObject({
			status: "available",
			routeId: "route:ai.expression.shy",
		});
	});

	it("exposes the free-activity pool targets to the scheduler binding", () => {
		const fixture = createMultiGroupFreeActivityPoolChainFixture();
		const projection = createPetRuntimeProjection({
			appearanceSources: {
				idle: "/idle.webp",
				"free-activity": "/rest-phone.webp",
			},
			actionEditorActionGroupSettings: {},
			createdActionGroups: fixture.createdActionGroups,
			triggerBindings: fixture.triggerBindings,
			actionRoutes: fixture.actionRoutes,
		});

		const schedulerBinding = projection.triggerBindings["scheduler.free-activity"];
		expect(schedulerBinding?.poolActionGroupIds).toEqual([
			"rest-phone",
			"rest-tiptoe",
			"rest-popsicle",
			"rest-phone-custom",
		]);
		expect(schedulerBinding?.completion).toEqual({ type: "return", target: "idle" });
	});

	it("diagnoses routes whose target materials cannot resolve", () => {
		const fixture = createDisabledGroupChainFixture();
		const projection = createPetRuntimeProjection({
			appearanceSources: {
				idle: "/idle.webp",
				"feedback-shy": "/shy.webp",
				"feedback-thinking": "",
			},
			actionEditorActionGroupSettings: {},
			triggerBindings: fixture.triggerBindings,
			actionRoutes: fixture.actionRoutes,
		});

		const thinkingDiagnostic = projection.actionRouteDiagnostics.find(
			(diagnostic) => diagnostic.token === "ai.presence.thinking",
		);
		expect(thinkingDiagnostic).toMatchObject({
			status: "unavailable",
			reason: "inactive-action-group",
		});
		// The disabled pet-click.head entry has no route at all and stays
		// absent from the diagnostics instead of borrowing a default group.
		expect(projection.triggerBindings["pet-click.head"]).toBeNull();
		expect(
			projection.actionRouteDiagnostics.some(
				(diagnostic) => diagnostic.token === "pet-click.head",
			),
		).toBe(false);
	});

	it("retains malformed route diagnostics at the runtime projection boundary", () => {
		const actionRoutes = sanitizePetActionRoutesV1({
			version: 1,
			routes: [{
				id: "route:malformed",
				trigger: { token: "ai.expression.shy" },
				selection: { type: "single", actionGroupId: "feedback-shy" },
				completion: { type: "loop" },
			}],
		});
		const projection = createPetRuntimeProjection({
			appearanceSources: { idle: "/idle.webp" },
			actionEditorActionGroupSettings: {},
			actionRoutes,
		});

		expect(projection.actionRouteDiagnostics).toEqual([
			expect.objectContaining({
				routeId: "route:malformed",
				token: "ai.expression.shy",
				status: "unavailable",
				reason: "malformed-route",
			}),
		]);
		expect(projection.actionCapabilityRegistry.get("feedback-shy")).toMatchObject({
			status: "unavailable",
			reason: "malformed-route",
		});
	});

	it("degrades a pool route instead of dropping it when some targets lack material", () => {
		const fixture = createMultiGroupFreeActivityPoolChainFixture();
		const projection = createPetRuntimeProjection({
			appearanceSources: {
				idle: "/idle.webp",
				"free-activity": "/rest-phone.webp",
			},
			actionEditorActionGroupSettings: {},
			createdActionGroups: fixture.createdActionGroups,
			actionGroupMaterialPools: [
				{ actionGroupId: "rest-tiptoe", coverAssetRef: null, materialRefs: [] },
				{ actionGroupId: "rest-popsicle", coverAssetRef: null, materialRefs: [] },
			],
			triggerBindings: fixture.triggerBindings,
			actionRoutes: fixture.actionRoutes,
		});

		// The two built-in targets have empty pools; the custom target stays runnable
		// through the legacy slot-source fallback for source-only groups.
		expect(projection.triggerBindings["scheduler.free-activity"]?.poolActionGroupIds).toEqual([
			"rest-phone",
			"rest-phone-custom",
		]);
		const poolDiagnostic = projection.actionRouteDiagnostics.find(
			(diagnostic) => diagnostic.token === "scheduler.free-activity",
		);
		expect(poolDiagnostic?.status).toBe("degraded");
		expect(poolDiagnostic?.skippedActionGroupIds).toEqual([
			"rest-tiptoe",
			"rest-popsicle",
		]);
	});

	it("activates pool-only material groups for their routes", () => {
		const fixture = createPoolOnlyAssetChainFixture();
		const projection = createPetRuntimeProjection({
			appearanceSources: { idle: "/idle.webp" },
			actionEditorActionGroupSettings: {},
			triggerBindings: fixture.triggerBindings,
			actionRoutes: fixture.actionRoutes,
			actionGroupMaterialPools: [
				{
					actionGroupId: "feedback-thinking",
					coverAssetRef: { type: "user", assetId: "user:fixture/thinking-only-pool" },
					materialRefs: [
						{
							assetRef: { type: "user", assetId: "user:fixture/thinking-only-pool" },
							enabled: true,
						},
					],
					resolvedMaterialSources: {
						"user:fixture/thinking-only-pool": "/thinking.webp",
					},
				},
			],
		});

		expect(projection.triggerBindings["ai.presence.thinking"]).toMatchObject({
			actionGroupId: "feedback-thinking",
			actionToken: "feedback-thinking",
			completion: { type: "return", target: "previous" },
		});
	});
});
