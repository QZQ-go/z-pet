import {
	DEFAULT_PET_TRIGGER_BINDINGS,
	PET_TRIGGER_TOKENS,
	SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
	type PetTriggerBindings,
	type PetTriggerToken,
} from "../state/pet-trigger-bindings";
import type {
	PetSuiteActionGroupV2,
	PetSuiteActionGroupsV2,
} from "./pet-action-group-v2";
import { projectPetSuiteActionGroupsV2 } from "./pet-action-group-v2";

/**
 * Declarative action routes: "from which trigger, how to choose, where to
 * return". Action groups answer "what to perform"; routes answer how a
 * trigger reaches one or more groups. Route facts are stable ID relations:
 * one trigger maps to one route (single or pool) and one group may be
 * referenced by multiple routes. See ZP-2026-0068.
 */
export interface PetActionRouteTriggerV1 {
	token: PetTriggerToken;
	eligibilityRef?: string;
}

export type PetActionRouteSelectionV1 =
	| { type: "single"; actionGroupId: string }
	| {
			type: "pool";
			actionGroupIds: string[];
			policy: "shuffle-bag";
			avoidImmediateRepeat: boolean;
	  };

export interface PetActionRouteCompletionV1 {
	type: "return";
	target: "idle" | "previous";
}

export interface PetActionRouteV1 {
	id: string;
	trigger: PetActionRouteTriggerV1;
	selection: PetActionRouteSelectionV1;
	completion: PetActionRouteCompletionV1;
}

export interface PetActionRoutesV1 {
	version: 1;
	routes: PetActionRouteV1[];
}

export type PetActionRouteUnavailabilityReason =
	| "malformed-route"
	| "idle-target"
	| "missing-action-group"
	| "inactive-action-group"
	| "empty-pool";

export interface PetActionRouteDiagnostic {
	routeId: string;
	token?: PetTriggerToken;
	status: "available" | "degraded" | "unavailable";
	reason?: PetActionRouteUnavailabilityReason;
	skippedActionGroupIds: string[];
}

export interface PetActionRouteSanitizationResult {
	routes?: PetActionRoutesV1;
	diagnostics: PetActionRouteDiagnostic[];
}

// Sanitization happens at several persistence boundaries. Keep diagnostics
// out of the portable route DTO while preserving them for the in-memory
// runtime projection that consumes the sanitized object.
const PET_ACTION_ROUTE_SANITIZATION_DIAGNOSTICS = new WeakMap<
	PetActionRoutesV1,
	readonly PetActionRouteDiagnostic[]
>();

const ROUTE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const ACTION_GROUP_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

export function createPetActionRouteId(token: PetTriggerToken): string {
	return `route:${token}`;
}

export function clonePetActionRoutesV1(
	actionRoutes: PetActionRoutesV1 | undefined,
): PetActionRoutesV1 | undefined {
	if (!actionRoutes) {
		return undefined;
	}

	const cloned: PetActionRoutesV1 = {
		version: 1,
		routes: actionRoutes.routes.map((route) => ({
			id: route.id,
			trigger: {
				token: route.trigger.token,
				...(route.trigger.eligibilityRef
					? { eligibilityRef: route.trigger.eligibilityRef }
					: {}),
			},
			selection: clonePetActionRouteSelectionV1(route.selection),
			completion: { ...route.completion },
		})),
	};
	const diagnostics = getPetActionRouteSanitizationDiagnostics(actionRoutes);
	if (diagnostics.length > 0) {
		PET_ACTION_ROUTE_SANITIZATION_DIAGNOSTICS.set(cloned, diagnostics);
	}
	return cloned;
}

function clonePetActionRouteSelectionV1(
	selection: PetActionRouteSelectionV1,
): PetActionRouteSelectionV1 {
	if (selection.type === "single") {
		return { type: "single", actionGroupId: selection.actionGroupId };
	}

	return {
		type: "pool",
		actionGroupIds: [...selection.actionGroupIds],
		policy: selection.policy,
		avoidImmediateRepeat: selection.avoidImmediateRepeat,
	};
}

export function sanitizePetActionRoutesV1(
	value: unknown,
): PetActionRoutesV1 | undefined {
	return sanitizePetActionRoutesV1WithDiagnostics(value).routes;
}

/**
 * Sanitize a route graph while retaining structured diagnostics for entries
 * that cannot cross the DTO boundary. The compatibility wrapper above keeps
 * the historical `undefined` / sanitized-route API for persistence callers.
 */
export function sanitizePetActionRoutesV1WithDiagnostics(
	value: unknown,
): PetActionRouteSanitizationResult {
	if (typeof value !== "object" || value === null) {
		return {
			diagnostics: [createMalformedRouteDiagnostic("routes")],
		};
	}

	const candidate = value as Partial<PetActionRoutesV1>;
	if (candidate.version !== 1 || !Array.isArray(candidate.routes)) {
		return {
			diagnostics: [createMalformedRouteDiagnostic("routes")],
		};
	}

	const seenRouteIds = new Set<string>();
	const seenTokens = new Set<PetTriggerToken>();
	const diagnostics: PetActionRouteDiagnostic[] = [];
	const routes = candidate.routes.reduce<PetActionRouteV1[]>(
		(nextRoutes, routeCandidate, index) => {
			const route = sanitizePetActionRouteV1(routeCandidate);
			if (
				!route ||
				seenRouteIds.has(route.id) ||
				seenTokens.has(route.trigger.token)
			) {
				diagnostics.push(createMalformedRouteDiagnostic(getMalformedRouteId(routeCandidate, index), routeCandidate));
				return nextRoutes;
			}

			seenRouteIds.add(route.id);
			seenTokens.add(route.trigger.token);
			nextRoutes.push(route);
			return nextRoutes;
		},
		[],
	);

	const sanitized: PetActionRoutesV1 = { version: 1, routes };
	if (diagnostics.length > 0) {
		PET_ACTION_ROUTE_SANITIZATION_DIAGNOSTICS.set(sanitized, diagnostics);
	}
	return { routes: sanitized, diagnostics };
}

export function getPetActionRouteSanitizationDiagnostics(
	actionRoutes: PetActionRoutesV1 | undefined,
): readonly PetActionRouteDiagnostic[] {
	return actionRoutes
		? PET_ACTION_ROUTE_SANITIZATION_DIAGNOSTICS.get(actionRoutes) ?? []
		: [];
}

function createMalformedRouteDiagnostic(
	routeId: string,
	value?: unknown,
): PetActionRouteDiagnostic {
	const token = getCandidateRouteToken(value);
	return {
		routeId,
		...(token ? { token } : {}),
		status: "unavailable",
		reason: "malformed-route",
		skippedActionGroupIds: [],
	};
}

function getMalformedRouteId(value: unknown, index: number): string {
	if (typeof value === "object" && value !== null) {
		const id = (value as { id?: unknown }).id;
		if (typeof id === "string" && id.trim().length > 0) {
			return id.trim();
		}
	}
	return `malformed-route:${index}`;
}

function getCandidateRouteToken(value: unknown): PetTriggerToken | undefined {
	if (typeof value !== "object" || value === null) {
		return undefined;
	}
	const token = (value as { trigger?: { token?: unknown } }).trigger?.token;
	return typeof token === "string" && PET_TRIGGER_TOKENS.includes(token as PetTriggerToken)
		? token as PetTriggerToken
		: undefined;
}

function sanitizePetActionRouteV1(value: unknown): PetActionRouteV1 | undefined {
	if (typeof value !== "object" || value === null) {
		return undefined;
	}

	const candidate = value as Partial<PetActionRouteV1>;
	const id = typeof candidate.id === "string" ? candidate.id.trim() : "";
	if (id.length === 0 || id.length > 160 || !ROUTE_ID_PATTERN.test(id)) {
		return undefined;
	}

	const trigger = sanitizePetActionRouteTriggerV1(candidate.trigger);
	if (!trigger) {
		return undefined;
	}

	const selection = sanitizePetActionRouteSelectionV1(candidate.selection);
	if (!selection) {
		return undefined;
	}

	const completion = sanitizePetActionRouteCompletionV1(candidate.completion);
	if (!completion) {
		return undefined;
	}

	return { id, trigger, selection, completion };
}

function sanitizePetActionRouteTriggerV1(
	value: unknown,
): PetActionRouteTriggerV1 | undefined {
	if (typeof value !== "object" || value === null) {
		return undefined;
	}

	const candidate = value as Partial<PetActionRouteTriggerV1>;
	const token = candidate.token;
	if (typeof token !== "string" || !PET_TRIGGER_TOKENS.includes(token as PetTriggerToken)) {
		return undefined;
	}

	const eligibilityRef = typeof candidate.eligibilityRef === "string"
		? candidate.eligibilityRef.trim()
		: "";

	return {
		token: token as PetTriggerToken,
		...(eligibilityRef.length > 0 ? { eligibilityRef } : {}),
	};
}

function sanitizePetActionRouteSelectionV1(
	value: unknown,
): PetActionRouteSelectionV1 | undefined {
	if (typeof value !== "object" || value === null) {
		return undefined;
	}

	const candidate = value as Partial<PetActionRouteSelectionV1>;
	if (candidate.type === "single") {
		const actionGroupId = typeof candidate.actionGroupId === "string"
			? candidate.actionGroupId.trim()
			: "";
		if (!isSafeRouteActionGroupId(actionGroupId)) {
			return undefined;
		}

		return { type: "single", actionGroupId };
	}

	if (candidate.type === "pool") {
		if (
			candidate.policy !== "shuffle-bag" ||
			typeof candidate.avoidImmediateRepeat !== "boolean" ||
			!Array.isArray(candidate.actionGroupIds)
		) {
			return undefined;
		}

		const seenGroupIds = new Set<string>();
		const actionGroupIds = candidate.actionGroupIds.reduce<string[]>(
			(nextGroupIds, groupCandidate) => {
				const actionGroupId = typeof groupCandidate === "string"
					? groupCandidate.trim()
					: "";
				if (isSafeRouteActionGroupId(actionGroupId) && !seenGroupIds.has(actionGroupId)) {
					seenGroupIds.add(actionGroupId);
					nextGroupIds.push(actionGroupId);
				}
				return nextGroupIds;
			},
			[],
		);
		if (actionGroupIds.length === 0) {
			return undefined;
		}

		return {
			type: "pool",
			actionGroupIds,
			policy: "shuffle-bag",
			avoidImmediateRepeat: candidate.avoidImmediateRepeat,
		};
	}

	return undefined;
}

function sanitizePetActionRouteCompletionV1(
	value: unknown,
): PetActionRouteCompletionV1 | undefined {
	if (typeof value !== "object" || value === null) {
		return undefined;
	}

	const candidate = value as Partial<PetActionRouteCompletionV1>;
	if (candidate.type !== "return") {
		return undefined;
	}

	return candidate.target === "idle" || candidate.target === "previous"
		? { type: "return", target: candidate.target }
		: undefined;
}

function isSafeRouteActionGroupId(actionGroupId: string): boolean {
	return (
		actionGroupId.length > 0 &&
		actionGroupId.length <= 128 &&
		ACTION_GROUP_ID_PATTERN.test(actionGroupId)
	);
}

/**
 * One-time migration: derive canonical routes from the legacy V2 action
 * groups plus the legacy token -> action group bindings. Groups referenced
 * by the bindings keep their V2 eligibility and return-target facts; a
 * multi-group free-activity binding becomes a pool route. Bindings that
 * point at missing or removed groups produce no route (the entry stays
 * disabled, matching the previous runtime projection behavior).
 */
export function derivePetActionRoutesFromLegacy({
	actionGroupsV2,
	triggerBindings,
}: {
	actionGroupsV2?: PetSuiteActionGroupsV2;
	triggerBindings?: PetTriggerBindings;
}): PetActionRoutesV1 {
	const bindings = triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS;
	const groupsV2 = actionGroupsV2 ??
		projectPetSuiteActionGroupsV2({
			appearanceRefs: {},
			actionEditorActionGroupSettings: {},
			triggerBindings: bindings,
		});
	const activeGroupsById = new Map(
		groupsV2.groups
			.filter((group) => group.lifecycle.state === "active")
			.map((group) => [group.id, group]),
	);

	const routes: PetActionRouteV1[] = [];
	for (const token of PET_TRIGGER_TOKENS) {
		const boundActionGroupId = resolveLegacyBindingTarget(
			bindings[token],
			token,
			activeGroupsById,
		);
		if (!boundActionGroupId) {
			continue;
		}

		if (
			token === "scheduler.free-activity" &&
			boundActionGroupId === SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID
		) {
			const poolGroupIds = groupsV2.groups
				.filter(
					(group) =>
						group.lifecycle.state === "active" &&
						group.behavior.stateGroupId === "free-activity",
				)
				.map((group) => group.id);
			if (poolGroupIds.length === 0) {
				continue;
			}

			routes.push({
				id: createPetActionRouteId(token),
				trigger: { token },
				selection: {
					type: "pool",
					actionGroupIds: poolGroupIds,
					policy: "shuffle-bag",
					avoidImmediateRepeat: true,
				},
				completion: { type: "return", target: "idle" },
			});
			continue;
		}

		const group = activeGroupsById.get(boundActionGroupId);
		if (!group) {
			continue;
		}

		routes.push({
			id: createPetActionRouteId(token),
			trigger: {
				token,
				...(group.behavior.trigger.triggerRef === token &&
				group.behavior.trigger.eligibilityRef
					? { eligibilityRef: group.behavior.trigger.eligibilityRef }
					: {}),
			},
			selection: { type: "single", actionGroupId: group.id },
			completion: {
				type: "return",
				target: group.behavior.returnTarget.type,
			},
		});
	}

	return { version: 1, routes };
}

function resolveLegacyBindingTarget(
	boundActionGroupId: string | null | undefined,
	token: PetTriggerToken,
	activeGroupsById: ReadonlyMap<string, PetSuiteActionGroupV2>,
): string | null {
	if (boundActionGroupId === SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID) {
		return boundActionGroupId;
	}

	if (boundActionGroupId && activeGroupsById.has(boundActionGroupId)) {
		return boundActionGroupId;
	}

	// ai.presence.working stays optional in legacy bindings; keep the
	// historical fallback so a suite that never stored an explicit binding
	// still routes the working presence to its active working group.
	if (token === "ai.presence.working") {
		const fallbackActionGroupId = DEFAULT_PET_TRIGGER_BINDINGS[token];
		if (fallbackActionGroupId && activeGroupsById.has(fallbackActionGroupId)) {
			return fallbackActionGroupId;
		}
	}

	return null;
}

export function createDefaultPetActionRoutes(): PetActionRoutesV1 {
	return derivePetActionRoutesFromLegacy({
		triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
	});
}

/**
 * Legacy compatibility projection: collapse routes back into the flat
 * token -> action group id map that older consumers (editor UI, persisted
 * preferences projections) still read. A pool route with more than one
 * group collapses to the scheduler pool sentinel; a missing route projects
 * to a disabled (null) binding, except for the optional working-presence
 * token which stays omitted so the runtime can apply its own fallback.
 */
export function projectPetTriggerBindingsFromActionRoutes(
	actionRoutes: PetActionRoutesV1 | undefined,
	fallbackBindings: PetTriggerBindings = DEFAULT_PET_TRIGGER_BINDINGS,
): PetTriggerBindings {
	const routesByToken = new Map(
		(actionRoutes?.routes ?? []).map((route) => [route.trigger.token, route]),
	);

	const bindings = {} as PetTriggerBindings;
	for (const token of PET_TRIGGER_TOKENS) {
		const route = routesByToken.get(token);

		if (!route) {
			if (token === "ai.presence.working") {
				continue;
			}

			bindings[token] = null;
			continue;
		}

		if (route.selection.type === "single") {
			bindings[token] = route.selection.actionGroupId;
			continue;
		}

		bindings[token] =
			token === "scheduler.free-activity" && route.selection.actionGroupIds.length > 1
				? SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID
				: route.selection.actionGroupIds[0] ?? fallbackBindings[token] ?? null;
	}

	return bindings;
}

/**
 * Drop route targets that no longer exist as lifecycle-active groups, so a
 * removed group cannot keep a dangling route alive. Pool routes trim to
 * their remaining targets and disappear when the pool empties.
 */
export function prunePetActionRoutesForActionGroupsV2(
	actionRoutes: PetActionRoutesV1 | undefined,
	actionGroupsV2: PetSuiteActionGroupsV2,
): PetActionRoutesV1 | undefined {
	if (!actionRoutes) {
		return undefined;
	}

	const activeGroupIds = new Set(
		actionGroupsV2.groups
			.filter((group) => group.lifecycle.state === "active")
			.map((group) => group.id),
	);
	const routes = actionRoutes.routes.flatMap((route) => {
		if (route.selection.type === "single") {
			return activeGroupIds.has(route.selection.actionGroupId) ? [route] : [];
		}

		const actionGroupIds = route.selection.actionGroupIds.filter((actionGroupId) =>
			activeGroupIds.has(actionGroupId),
		);
		if (actionGroupIds.length === 0) {
			return [];
		}

		return actionGroupIds.length === route.selection.actionGroupIds.length
			? [route]
			: [
					{
						...route,
						selection: {
							...route.selection,
							actionGroupIds,
						},
					},
				];
	});

	return { version: 1, routes };
}

/**
 * Keep the single triggerRef field of each V2 group consistent with the
 * canonical routes: the first route referencing a group wins, groups
 * without routes go back to an unbound triggerRef. Multi-entry relations
 * live only in the routes; the V2 field stays a lossy legacy view.
 */
export function applyPetActionRoutesToActionGroupsV2TriggerRefs(
	actionGroupsV2: PetSuiteActionGroupsV2,
	actionRoutes: PetActionRoutesV1 | undefined,
): PetSuiteActionGroupsV2 {
	if (!actionRoutes) {
		return actionGroupsV2;
	}

	const routeByGroupId = new Map<string, PetActionRouteV1>();
	for (const route of actionRoutes.routes) {
		const actionGroupIds = route.selection.type === "single"
			? [route.selection.actionGroupId]
			: route.selection.actionGroupIds;
		for (const actionGroupId of actionGroupIds) {
			if (!routeByGroupId.has(actionGroupId)) {
				routeByGroupId.set(actionGroupId, route);
			}
		}
	}

	return {
		version: 2,
		groups: actionGroupsV2.groups.map((group) => {
			const route = routeByGroupId.get(group.id);
			const triggerRef = route?.trigger.token ?? null;
			const eligibilityRef = route?.trigger.eligibilityRef;

			return {
				...group,
				behavior: {
					...group.behavior,
					trigger: {
						triggerRef,
						...(eligibilityRef ? { eligibilityRef } : {}),
					},
				},
			};
		}),
	};
}

export interface ResolvedPetActionRouteTarget {
	routeId: string;
	token: PetTriggerToken;
	selection:
		| { type: "single"; actionGroupId: string }
		| { type: "pool"; actionGroupIds: string[]; policy: "shuffle-bag"; avoidImmediateRepeat: boolean };
	completion: PetActionRouteCompletionV1;
	diagnostic: PetActionRouteDiagnostic;
}

/**
 * Compile declarative routes against the runtime-active action group set.
 * Groups whose material cannot resolve stay visible in the diagnostic
 * (skipped / inactive) instead of being silently borrowed or dropped, and
 * routes whose targets are all unavailable report why.
 */
export function resolvePetActionRoutesForRuntime({
	actionRoutes,
	runtimeActiveActionGroupIds,
	existingActionGroupIds,
	idleActionGroupIds,
}: {
	actionRoutes: PetActionRoutesV1 | undefined;
	runtimeActiveActionGroupIds: ReadonlySet<string>;
	existingActionGroupIds: ReadonlySet<string>;
	/** Action groups with the idle visual slot cannot be runtime actions. */
	idleActionGroupIds?: ReadonlySet<string>;
}): ResolvedPetActionRouteTarget[] {
	const idleIds = idleActionGroupIds ?? new Set(["idle"]);
	return (actionRoutes?.routes ?? []).flatMap(
		(route): ResolvedPetActionRouteTarget[] => {
		const selection = route.selection;
		if (selection.type === "single") {
			const exists = existingActionGroupIds.has(selection.actionGroupId);
			const active = runtimeActiveActionGroupIds.has(selection.actionGroupId);
			const idleTarget = idleIds.has(selection.actionGroupId);
			if (!exists || !active || idleTarget) {
				return [{
					routeId: route.id,
					token: route.trigger.token,
					selection,
					completion: route.completion,
					diagnostic: {
						routeId: route.id,
						token: route.trigger.token,
						status: "unavailable",
						reason: !exists
							? "missing-action-group"
							: idleTarget
								? "idle-target"
								: "inactive-action-group",
						skippedActionGroupIds: [selection.actionGroupId],
					},
				}];
			}

			return [{
				routeId: route.id,
				token: route.trigger.token,
				selection,
				completion: route.completion,
				diagnostic: {
					routeId: route.id,
					token: route.trigger.token,
					status: "available",
					skippedActionGroupIds: [],
				},
			}];
		}

		const skippedActionGroupIds = selection.actionGroupIds.filter(
			(actionGroupId) =>
				!runtimeActiveActionGroupIds.has(actionGroupId) || idleIds.has(actionGroupId),
		);
		const availableActionGroupIds = selection.actionGroupIds.filter(
			(actionGroupId) =>
				runtimeActiveActionGroupIds.has(actionGroupId) && !idleIds.has(actionGroupId),
		);

		if (availableActionGroupIds.length === 0) {
			const missing = selection.actionGroupIds.filter(
				(actionGroupId) => !existingActionGroupIds.has(actionGroupId),
			);
			return [{
				routeId: route.id,
				token: route.trigger.token,
				selection,
				completion: route.completion,
				diagnostic: {
					routeId: route.id,
					token: route.trigger.token,
					status: "unavailable",
					reason: missing.length === selection.actionGroupIds.length
						? "missing-action-group"
						: missing.length > 0
							? "empty-pool"
							: selection.actionGroupIds.every((actionGroupId) => idleIds.has(actionGroupId))
								? "idle-target"
							: "inactive-action-group",
					skippedActionGroupIds,
				},
			}];
		}

		return [{
			routeId: route.id,
			token: route.trigger.token,
			selection: {
				type: "pool",
				actionGroupIds: availableActionGroupIds,
				policy: selection.policy,
				avoidImmediateRepeat: selection.avoidImmediateRepeat,
			},
			completion: route.completion,
				diagnostic: {
					routeId: route.id,
					token: route.trigger.token,
					status: skippedActionGroupIds.length > 0 ? "degraded" : "available",
					...(skippedActionGroupIds.some((actionGroupId) => idleIds.has(actionGroupId))
						? { reason: "idle-target" as const }
						: {}),
					skippedActionGroupIds,
				},
		}];
		},
	);
}
