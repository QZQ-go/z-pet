import type { SuiteAppearanceRefs } from "../state/pet-preferences-types";
import {
	DEFAULT_PET_TRIGGER_BINDINGS,
	SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
	type PetTriggerBindings,
} from "../state/pet-trigger-bindings";
import {
	projectPetSuiteActionGroupsV2,
	type PetSuiteActionGroupsV2,
} from "./pet-action-group-v2";
import type { PetActionEditorCreatedActionGroupInput } from "./pet-action-editor-model";
import {
	derivePetActionRoutesFromLegacy,
	type PetActionRoutesV1,
} from "./pet-action-routes";

/**
 * Canonical action-chain fixtures shared by route, projection, manifest and
 * import tests (ZP-2026-0068 Phase 0). Each fixture is declarative suite
 * facts only: canonical V2 action groups plus action routes. No runtime
 * state, timers or resolved sources live here.
 */
export interface PetActionChainFixture {
	actionGroupsV2: PetSuiteActionGroupsV2;
	actionRoutes: PetActionRoutesV1;
	appearanceRefs: SuiteAppearanceRefs;
	triggerBindings: PetTriggerBindings;
	createdActionGroups?: PetActionEditorCreatedActionGroupInput[];
}

function systemRef(assetId: string): { type: "system"; assetId: string } {
	return { type: "system", assetId };
}

function createFixture({
	appearanceRefs,
	triggerBindings,
	createdActionGroups = [],
	actionGroupMaterialPools = [],
}: {
	appearanceRefs: SuiteAppearanceRefs;
	triggerBindings: PetTriggerBindings;
	createdActionGroups?: PetActionEditorCreatedActionGroupInput[];
	actionGroupMaterialPools?: PetActionChainFixtureMaterialPool[];
}): PetActionChainFixture {
	const actionGroupsV2 = projectPetSuiteActionGroupsV2({
		appearanceRefs,
		actionEditorActionGroupSettings: {},
		createdActionGroups,
		actionGroupMaterialPools: actionGroupMaterialPools.map((pool) => ({
			actionGroupId: pool.actionGroupId,
			coverAssetRef: pool.coverAssetRef,
			materialRefs: pool.materialRefs,
		})),
		triggerBindings,
	});

	return {
		actionGroupsV2,
		actionRoutes: derivePetActionRoutesFromLegacy({
			actionGroupsV2,
			triggerBindings,
		}),
		appearanceRefs,
		triggerBindings,
		...(createdActionGroups.length > 0 ? { createdActionGroups } : {}),
	};
}

export interface PetActionChainFixtureMaterialPool {
	actionGroupId: string;
	coverAssetRef: { type: "system" | "user"; assetId: string } | null;
	materialRefs: Array<{
		assetRef: { type: "system" | "user"; assetId: string };
		enabled: boolean;
		label?: string;
	}>;
}

/** Template-seeded default suite: default groups, default routes. */
export function createDefaultSuiteActionChainFixture(): PetActionChainFixture {
	const appearanceRefs: SuiteAppearanceRefs = {
		idle: systemRef("default-pet/idle"),
		working: systemRef("default-pet/working"),
		"rest-phone": systemRef("default-pet/rest-phone"),
		"rest-tiptoe": systemRef("default-pet/rest-tiptoe"),
		"rest-popsicle": systemRef("default-pet/rest-popsicle"),
		"feedback-head-pat": systemRef("default-pet/feedback-head-pat"),
		"feedback-shy": systemRef("default-pet/feedback-shy"),
		"feedback-phone-call": systemRef("default-pet/feedback-phone-call"),
	};

	return createFixture({
		appearanceRefs,
		triggerBindings: { ...DEFAULT_PET_TRIGGER_BINDINGS },
	});
}

/**
 * Touch feedback group reachable from two entries: pet-click.body and
 * ai.expression.shy both route to feedback-shy. This is the relation the
 * v1 portable projection lost (one group could only keep one trigger).
 */
export function createMultiEntryTouchFeedbackChainFixture(): PetActionChainFixture {
	const appearanceRefs: SuiteAppearanceRefs = {
		idle: systemRef("default-pet/idle"),
		"feedback-shy": systemRef("default-pet/feedback-shy"),
	};

	return createFixture({
		appearanceRefs,
		triggerBindings: {
			...DEFAULT_PET_TRIGGER_BINDINGS,
			"pet-click.body": "feedback-shy",
			"ai.expression.shy": "feedback-shy",
			"context-menu.feedback": "feedback-shy",
		},
	});
}

/** Free-activity pool with a user-created fourth group in the same slot. */
export function createMultiGroupFreeActivityPoolChainFixture(): PetActionChainFixture {
	const appearanceRefs: SuiteAppearanceRefs = {
		idle: systemRef("default-pet/idle"),
		"rest-phone": systemRef("default-pet/rest-phone"),
		"rest-tiptoe": systemRef("default-pet/rest-tiptoe"),
		"rest-popsicle": systemRef("default-pet/rest-popsicle"),
	};

	return createFixture({
		appearanceRefs,
		triggerBindings: {
			...DEFAULT_PET_TRIGGER_BINDINGS,
			"scheduler.free-activity": SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
		},
		createdActionGroups: [
			{
				id: "rest-phone-custom",
				stateGroupId: "free-activity",
				visualSlot: "rest-phone",
				durationMs: 6000,
				selectedAppliedActionId: null,
				assetRef: { type: "user", assetId: "user:fixture/rest-phone-custom" },
			},
		],
	});
}

/**
 * Disabled entries: pet-click.head is explicitly unbound (no route, the
 * feedback-head-pat group stays lifecycle-active but unreachable), and the
 * feedback-thinking route targets a group whose slot has no material at
 * all (runtime-unavailable with a diagnosable reason).
 */
export function createDisabledGroupChainFixture(): PetActionChainFixture {
	const appearanceRefs: SuiteAppearanceRefs = {
		idle: systemRef("default-pet/idle"),
		"feedback-shy": systemRef("default-pet/feedback-shy"),
	};

	return createFixture({
		appearanceRefs,
		triggerBindings: {
			...DEFAULT_PET_TRIGGER_BINDINGS,
			"pet-click.head": null,
			"ai.presence.thinking": "feedback-thinking",
		},
	});
}

/**
 * Pool-only asset: feedback-thinking is referenced exclusively through its
 * material pool (no appearanceRefs entry), the way imported suites carry
 * materials that only exist inside the action group.
 */
export function createPoolOnlyAssetChainFixture(): PetActionChainFixture {
	const appearanceRefs: SuiteAppearanceRefs = {
		idle: systemRef("default-pet/idle"),
	};

	return createFixture({
		appearanceRefs,
		triggerBindings: {
			...DEFAULT_PET_TRIGGER_BINDINGS,
			"ai.presence.thinking": "feedback-thinking",
		},
		actionGroupMaterialPools: [
			{
				actionGroupId: "feedback-thinking",
				coverAssetRef: { type: "user", assetId: "user:fixture/thinking-only-pool" },
				materialRefs: [
					{
						assetRef: { type: "user", assetId: "user:fixture/thinking-only-pool" },
						enabled: true,
						label: "Thinking (pool only)",
					},
				],
			},
		],
	});
}
