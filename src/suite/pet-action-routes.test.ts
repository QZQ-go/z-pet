import { describe, expect, it } from "vitest";
import {
	DEFAULT_PET_TRIGGER_BINDINGS,
	SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
} from "../state/pet-trigger-bindings";
import {
	createDefaultPetActionRoutes,
	createPetActionRouteId,
	clonePetActionRoutesV1,
	bindPetActionRoute,
	derivePetActionRoutesFromLegacy,
	getPetActionRouteSanitizationDiagnostics,
	projectPetTriggerBindingsFromActionRoutes,
	unbindPetActionRoute,
	resolvePetActionRoutesForRuntime,
	sanitizePetActionRoutesV1,
	sanitizePetActionRoutesV1WithDiagnostics,
} from "./pet-action-routes";
import {
	createDefaultSuiteActionChainFixture,
	createDisabledGroupChainFixture,
	createMultiEntryTouchFeedbackChainFixture,
	createMultiGroupFreeActivityPoolChainFixture,
	createPoolOnlyAssetChainFixture,
} from "./pet-action-chain-fixtures";
import { projectPetSuiteActionGroupsV2 } from "./pet-action-group-v2";

function findRoute(routes: ReturnType<typeof createDefaultPetActionRoutes>, token: string) {
	return routes.routes.find((route) => route.trigger.token === token);
}

describe("pet-action-routes schema", () => {
	it("binds and unbinds only controlled single routes", () => {
		const initial = createDefaultPetActionRoutes();
		const unbound = unbindPetActionRoute(initial, { token: "pet-click.head" });
		expect(unbound.status).toBe("committed");
		const bound = bindPetActionRoute(unbound.actionRoutes, {
			token: "pet-click.head",
			actionGroupId: "feedback-head-pat",
		});
		expect(bound.status).toBe("committed");
		expect(bound.actionRoutes.routes.find((route) => route.trigger.token === "pet-click.head")?.selection)
			.toEqual({ type: "single", actionGroupId: "feedback-head-pat" });
		expect(bindPetActionRoute(bound.actionRoutes, {
			token: "pet-click.head",
			actionGroupId: "feedback-shy",
		}).status).toBe("conflict");
		expect(bindPetActionRoute(bound.actionRoutes, {
			token: "scheduler.free-activity",
			actionGroupId: "feedback-shy",
		}).status).toBe("failed");
	});
	it("builds default routes from the default bindings", () => {
		const routes = createDefaultPetActionRoutes();

		const freeActivity = findRoute(routes, "scheduler.free-activity");
		expect(freeActivity?.selection).toEqual({
			type: "pool",
			actionGroupIds: ["rest-phone", "rest-tiptoe", "rest-popsicle"],
			policy: "shuffle-bag",
			avoidImmediateRepeat: true,
		});
		expect(freeActivity?.completion).toEqual({ type: "return", target: "idle" });

		const clickBody = findRoute(routes, "pet-click.body");
		expect(clickBody?.selection).toEqual({ type: "single", actionGroupId: "feedback-shy" });
		expect(clickBody?.completion).toEqual({ type: "return", target: "previous" });

		const expression = findRoute(routes, "ai.action.expression-happy");
		expect(expression?.selection).toEqual({ type: "single", actionGroupId: "expression-happy" });
		expect(expression?.completion).toEqual({ type: "return", target: "idle" });

		expect(findRoute(routes, "ai.presence.working")?.selection).toEqual({
			type: "single",
			actionGroupId: "working",
		});
	});

	it("sanitizes valid routes and rejects structurally invalid ones", () => {
		const routes = createDefaultPetActionRoutes();

		expect(sanitizePetActionRoutesV1(routes)).toEqual(routes);
		expect(sanitizePetActionRoutesV1({ version: 2, routes: [] })).toBeUndefined();
		expect(sanitizePetActionRoutesV1({ version: 1, routes: "nope" })).toBeUndefined();

		expect(
			sanitizePetActionRoutesV1({
				version: 1,
				routes: [
					{
						id: "route:unknown",
						trigger: { token: "pet-click.unknown" },
						selection: { type: "single", actionGroupId: "feedback-shy" },
						completion: { type: "return", target: "idle" },
					},
				],
			}),
		).toEqual({ version: 1, routes: [] });

		expect(
			sanitizePetActionRoutesV1({
				version: 1,
				routes: [
					{
						id: "route:empty-pool",
						trigger: { token: "scheduler.free-activity" },
						selection: {
							type: "pool",
							actionGroupIds: [],
							policy: "shuffle-bag",
							avoidImmediateRepeat: true,
						},
						completion: { type: "return", target: "idle" },
					},
				],
			}),
		).toEqual({ version: 1, routes: [] });

		expect(
			sanitizePetActionRoutesV1({
				version: 1,
				routes: [
					{
						id: "route:bad-completion",
						trigger: { token: "pet-click.body" },
						selection: { type: "single", actionGroupId: "feedback-shy" },
						completion: { type: "loop" },
					},
				],
			}),
		).toEqual({ version: 1, routes: [] });

		const duplicated = sanitizePetActionRoutesV1({
			version: 1,
			routes: [
				{
					id: "route:a",
					trigger: { token: "pet-click.body" },
					selection: { type: "single", actionGroupId: "feedback-shy" },
					completion: { type: "return", target: "previous" },
				},
				{
					id: "route:b",
					trigger: { token: "pet-click.body" },
					selection: { type: "single", actionGroupId: "feedback-head-pat" },
					completion: { type: "return", target: "previous" },
				},
			],
		});
		expect(duplicated?.routes).toHaveLength(1);
		expect(duplicated?.routes[0]?.id).toBe("route:a");
	});

	it("retains structured diagnostics for malformed route entries", () => {
		const result = sanitizePetActionRoutesV1WithDiagnostics({
			version: 1,
			routes: [
				{
					id: "route:bad-completion",
					trigger: { token: "ai.expression.shy" },
					selection: { type: "single", actionGroupId: "feedback-shy" },
					completion: { type: "loop" },
				},
			],
		});

		expect(result.routes?.routes).toEqual([]);
		expect(result.diagnostics).toEqual([
			expect.objectContaining({
				routeId: "route:bad-completion",
				token: "ai.expression.shy",
				status: "unavailable",
				reason: "malformed-route",
			}),
		]);
		expect(getPetActionRouteSanitizationDiagnostics(result.routes)).toEqual(result.diagnostics);
		// The compatibility wrapper keeps the historical portable DTO shape.
		expect(sanitizePetActionRoutesV1({ version: 1, routes: [] })).toEqual({ version: 1, routes: [] });
	});

	it("clones routes deeply", () => {
		const routes = createDefaultPetActionRoutes();
		const cloned = clonePetActionRoutesV1(routes);

		expect(cloned).toEqual(routes);
		expect(cloned).not.toBe(routes);
		expect(cloned?.routes[0]).not.toBe(routes.routes[0]);
		expect(clonePetActionRoutesV1(undefined)).toBeUndefined();
	});
});

describe("pet-action-routes legacy derivation", () => {
	it("keeps multi-entry touch feedback relations from the same group", () => {
		const fixture = createMultiEntryTouchFeedbackChainFixture();

		const clickBodyRoute = fixture.actionRoutes.routes.find(
			(route) => route.trigger.token === "pet-click.body",
		);
		const expressionRoute = fixture.actionRoutes.routes.find(
			(route) => route.trigger.token === "ai.expression.shy",
		);
		const menuRoute = fixture.actionRoutes.routes.find(
			(route) => route.trigger.token === "context-menu.feedback",
		);

		expect(clickBodyRoute?.selection).toEqual({ type: "single", actionGroupId: "feedback-shy" });
		expect(expressionRoute?.selection).toEqual({ type: "single", actionGroupId: "feedback-shy" });
		expect(menuRoute?.selection).toEqual({ type: "single", actionGroupId: "feedback-shy" });

		const bindings = projectPetTriggerBindingsFromActionRoutes(fixture.actionRoutes);
		expect(bindings["pet-click.body"]).toBe("feedback-shy");
		expect(bindings["ai.expression.shy"]).toBe("feedback-shy");
		expect(bindings["context-menu.feedback"]).toBe("feedback-shy");
	});

	it("derives a free-activity pool that includes created groups", () => {
		const fixture = createMultiGroupFreeActivityPoolChainFixture();
		const freeActivity = fixture.actionRoutes.routes.find(
			(route) => route.trigger.token === "scheduler.free-activity",
		);

		expect(freeActivity?.selection).toEqual({
			type: "pool",
			actionGroupIds: ["rest-phone", "rest-tiptoe", "rest-popsicle", "rest-phone-custom"],
			policy: "shuffle-bag",
			avoidImmediateRepeat: true,
		});

		const bindings = projectPetTriggerBindingsFromActionRoutes(fixture.actionRoutes);
		expect(bindings["scheduler.free-activity"]).toBe(SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID);
	});

	it("omits routes for disabled or dangling bindings", () => {
		const fixture = createDisabledGroupChainFixture();

		expect(
			fixture.actionRoutes.routes.find((route) => route.trigger.token === "pet-click.head"),
		).toBeUndefined();

		const thinkingRoute = fixture.actionRoutes.routes.find(
			(route) => route.trigger.token === "ai.presence.thinking",
		);
		expect(thinkingRoute?.selection).toEqual({ type: "single", actionGroupId: "feedback-thinking" });

		const bindings = projectPetTriggerBindingsFromActionRoutes(fixture.actionRoutes);
		expect(bindings["pet-click.head"]).toBeNull();
		expect(bindings["ai.presence.thinking"]).toBe("feedback-thinking");
	});

	it("carries eligibility refs and keeps ai.presence.working fallback", () => {
		const actionGroupsV2 = projectPetSuiteActionGroupsV2({
			appearanceRefs: {},
			actionEditorActionGroupSettings: {},
			triggerBindings: { ...DEFAULT_PET_TRIGGER_BINDINGS },
		});
		const withEligibility = {
			version: 2 as const,
			groups: actionGroupsV2.groups.map((group) =>
				group.id === "feedback-shy"
					? {
							...group,
							behavior: {
								...group.behavior,
								trigger: {
									triggerRef: group.behavior.trigger.triggerRef,
									eligibilityRef: "eligibility/feedback-cooldown",
								},
							},
						}
					: group,
			),
		};

		const routes = derivePetActionRoutesFromLegacy({
			actionGroupsV2: withEligibility,
			triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
		});
		const clickBody = routes.routes.find((route) => route.trigger.token === "pet-click.body");
		expect(clickBody?.trigger.eligibilityRef).toBe("eligibility/feedback-cooldown");

		const bindingsWithoutWorking = { ...DEFAULT_PET_TRIGGER_BINDINGS };
		delete (bindingsWithoutWorking as Partial<Record<string, string | null>>)["ai.presence.working"];
		const routesWithoutWorking = derivePetActionRoutesFromLegacy({
			actionGroupsV2,
			triggerBindings: bindingsWithoutWorking,
		});
		expect(
			routesWithoutWorking.routes.find((route) => route.trigger.token === "ai.presence.working")
				?.selection,
		).toEqual({ type: "single", actionGroupId: "working" });
	});

	it("roundtrips derivation through the bindings projection idempotently", () => {
		const fixture = createMultiGroupFreeActivityPoolChainFixture();
		const projectedBindings = projectPetTriggerBindingsFromActionRoutes(fixture.actionRoutes);
		const rederived = derivePetActionRoutesFromLegacy({
			actionGroupsV2: fixture.actionGroupsV2,
			triggerBindings: projectedBindings,
		});

		expect(rederived).toEqual(fixture.actionRoutes);
	});

	it("projects default routes back to the default bindings", () => {
		const routes = createDefaultPetActionRoutes();
		const bindings = projectPetTriggerBindingsFromActionRoutes(routes);

		expect(bindings).toEqual(DEFAULT_PET_TRIGGER_BINDINGS);
	});
});

describe("pet-action-routes runtime resolution", () => {
	it("reports available single routes", () => {
		const fixture = createPoolOnlyAssetChainFixture();
		const resolved = resolvePetActionRoutesForRuntime({
			actionRoutes: fixture.actionRoutes,
			runtimeActiveActionGroupIds: new Set(["idle", "feedback-thinking"]),
			existingActionGroupIds: new Set(fixture.actionGroupsV2.groups.map((group) => group.id)),
		});

		const thinking = resolved.find((target) => target.token === "ai.presence.thinking");
		expect(thinking?.diagnostic.status).toBe("available");
		expect(thinking?.selection).toEqual({ type: "single", actionGroupId: "feedback-thinking" });
	});

	it("diagnoses missing and inactive single targets", () => {
		const fixture = createDefaultSuiteActionChainFixture();
		const existingIds = new Set(
			fixture.actionGroupsV2.groups
				.filter((group) => group.lifecycle.state === "active")
				.map((group) => group.id),
		);

		const resolved = resolvePetActionRoutesForRuntime({
			actionRoutes: {
				version: 1,
				routes: [
					{
						id: createPetActionRouteId("pet-click.head"),
						trigger: { token: "pet-click.head" },
						selection: { type: "single", actionGroupId: "missing-group" },
						completion: { type: "return", target: "previous" },
					},
					{
						id: createPetActionRouteId("pet-click.body"),
						trigger: { token: "pet-click.body" },
						selection: { type: "single", actionGroupId: "feedback-shy" },
						completion: { type: "return", target: "previous" },
					},
				],
			},
			runtimeActiveActionGroupIds: new Set(["idle"]),
			existingActionGroupIds: existingIds,
		});

		const missing = resolved.find((target) => target.token === "pet-click.head");
		expect(missing?.diagnostic).toEqual({
			routeId: "route:pet-click.head",
			token: "pet-click.head",
			status: "unavailable",
			reason: "missing-action-group",
			skippedActionGroupIds: ["missing-group"],
		});

		const inactive = resolved.find((target) => target.token === "pet-click.body");
		expect(inactive?.diagnostic.status).toBe("unavailable");
		expect(inactive?.diagnostic.reason).toBe("inactive-action-group");
	});

	it("diagnoses a route targeting the idle anchor", () => {
		const resolved = resolvePetActionRoutesForRuntime({
			actionRoutes: {
				version: 1,
				routes: [{
					id: "route:pet-click.head",
					trigger: { token: "pet-click.head" },
					selection: { type: "single", actionGroupId: "idle" },
					completion: { type: "return", target: "previous" },
				}],
			},
			runtimeActiveActionGroupIds: new Set(["idle"]),
			existingActionGroupIds: new Set(["idle"]),
			idleActionGroupIds: new Set(["idle"]),
		});

		expect(resolved[0]?.diagnostic).toEqual({
			routeId: "route:pet-click.head",
			token: "pet-click.head",
			status: "unavailable",
			reason: "idle-target",
			skippedActionGroupIds: ["idle"],
		});
	});

	it("trims unavailable pool targets and degrades instead of dropping", () => {
		const fixture = createMultiGroupFreeActivityPoolChainFixture();
		const existingIds = new Set(
			fixture.actionGroupsV2.groups.map((group) => group.id),
		);

		const resolved = resolvePetActionRoutesForRuntime({
			actionRoutes: fixture.actionRoutes,
			runtimeActiveActionGroupIds: new Set(["idle", "rest-phone", "rest-phone-custom"]),
			existingActionGroupIds: existingIds,
		});

		const pool = resolved.find((target) => target.token === "scheduler.free-activity");
		expect(pool?.selection).toEqual({
			type: "pool",
			actionGroupIds: ["rest-phone", "rest-phone-custom"],
			policy: "shuffle-bag",
			avoidImmediateRepeat: true,
		});
		expect(pool?.diagnostic.status).toBe("degraded");
		expect(pool?.diagnostic.skippedActionGroupIds).toEqual(["rest-tiptoe", "rest-popsicle"]);
	});

	it("marks pools whose targets cannot run as unavailable with a reason", () => {
		const fixture = createMultiGroupFreeActivityPoolChainFixture();

		const allInactive = resolvePetActionRoutesForRuntime({
			actionRoutes: fixture.actionRoutes,
			runtimeActiveActionGroupIds: new Set(["idle"]),
			existingActionGroupIds: new Set(fixture.actionGroupsV2.groups.map((group) => group.id)),
		});
		const pool = allInactive.find((target) => target.token === "scheduler.free-activity");
		expect(pool?.diagnostic.status).toBe("unavailable");
		expect(pool?.diagnostic.reason).toBe("inactive-action-group");
		expect(pool?.selection.type).toBe("pool");

		const allMissing = resolvePetActionRoutesForRuntime({
			actionRoutes: {
				version: 1,
				routes: [
					{
						id: createPetActionRouteId("scheduler.free-activity"),
						trigger: { token: "scheduler.free-activity" },
						selection: {
							type: "pool",
							actionGroupIds: ["ghost-a", "ghost-b"],
							policy: "shuffle-bag",
							avoidImmediateRepeat: true,
						},
						completion: { type: "return", target: "idle" },
					},
				],
			},
			runtimeActiveActionGroupIds: new Set(["idle"]),
			existingActionGroupIds: new Set(["idle"]),
		});
		const ghostPool = allMissing.find((target) => target.token === "scheduler.free-activity");
		expect(ghostPool?.diagnostic.reason).toBe("missing-action-group");
	});
});
