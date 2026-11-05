import contract from "../../contracts/hatch-interaction-profile.v2.json";

export const HATCH_INTERACTION_CONTRACT = contract;
export type HatchInteractionProfile = {
	relationship?: string;
	upperBodyClick?: string;
	lowerBodyClick?: string;
	freeActivity?: string[];
	forbiddenStates?: string[];
};

/** Normalized profile, or undefined for invalid input. Optional absence is handled by callers. */
export function validateHatchInteractionProfile(value: unknown): HatchInteractionProfile | undefined {
	if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
	const candidate = value as Record<string, unknown>;
	if (Object.keys(candidate).some((key) => !contract.keys.includes(key))) return undefined;
	const normalized: HatchInteractionProfile = {};
	if (candidate.relationship !== undefined) {
		if (typeof candidate.relationship !== "string" || /[\u0000-\u001f\u007f-\u009f]/u.test(candidate.relationship)) return undefined;
		const text = candidate.relationship.replace(/[ \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+/gu, " ").replace(/^ +| +$/gu, "");
		if (Array.from(text).length > contract.relationshipMaxChars || contract.sensitiveText.some((fragment) => text.toLowerCase().includes(fragment))) return undefined;
		if (text) normalized.relationship = text;
	}
	for (const [field, choices] of [["forbiddenStates", contract.forbiddenStateChoices]] as const) {
		const entries = candidate[field];
		if (entries === undefined) continue;
		if (!Array.isArray(entries) || entries.length === 0 || entries.length > choices.length || new Set(entries).size !== entries.length
			|| entries.some((entry) => typeof entry !== "string" || !choices.includes(entry))) return undefined;
		normalized[field] = [...entries];
	}
	if (candidate.freeActivity !== undefined) {
		const entries = candidate.freeActivity;
		const maxItems = contract.freeActivityMaxItems ?? 128;
		if (!Array.isArray(entries) || entries.length > maxItems || new Set(entries).size !== entries.length
			|| entries.some((entry) => typeof entry !== "string"
				|| entry.length === 0 || entry.length > 128
				|| !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(entry))) return undefined;
		normalized.freeActivity = [...entries];
	}
	for (const field of ["upperBodyClick", "lowerBodyClick"] as const) {
		const route = candidate[field];
		if (route === undefined) continue;
		if (typeof route !== "string" || !contract.routeChoices.includes(route)) return undefined;
		const conflict = contract.routeStateConflicts[route as keyof typeof contract.routeStateConflicts];
		if (conflict && normalized.forbiddenStates?.includes(conflict)) return undefined;
		normalized[field] = route;
	}
	return Object.keys(normalized).length > 0 ? normalized : undefined;
}
