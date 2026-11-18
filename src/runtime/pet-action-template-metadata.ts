import type { PetActionTemplateBuiltinId } from './pet-action-template-builtin';

export type PetActionTemplateBuiltinRole = 'action-template' | 'system-baseline';
export type PetActionTemplateBuiltinGroup = 'healing' | 'mischievous' | 'interaction' | 'work-interruption' | 'edge-behavior' | 'system';
type BuiltinMetadataById = Record<PetActionTemplateBuiltinId, PetActionTemplateBuiltinMetadata>;

/** Derive a non-portable display group for user/imported definitions. */
export function derivePetActionTemplateGroupFromBaseSlot(baseSlot: string): Exclude<PetActionTemplateBuiltinGroup, 'system'> {
	if (baseSlot === 'idle' || baseSlot === 'working') return 'work-interruption';
	if (baseSlot.startsWith('rest-')) return 'healing';
	return 'interaction';
}

export interface PetActionTemplateBuiltinMetadata {
	readonly role: PetActionTemplateBuiltinRole;
	readonly group: PetActionTemplateBuiltinGroup;
	readonly requiresNewArt: boolean;
	readonly runtimeRegistered: boolean;
	readonly deletable: boolean;
	readonly isFallbackAnchor: boolean;
}

/**
 * Every authored builtin template is playable at runtime; only the system
 * baseline (`idle-baseline`) stays catalog-only.
 *
 * `slow-blink`, `shy-hide`, `tiny-wave` and `loading-sway` used to live in the
 * definition catalog without being listed here. Their presets and CSS layers
 * already existed and action plans kept selecting them, so a suite's saved
 * choice silently fell back at runtime and the blueprint could only report
 * "not registered for runtime playback". Since 2026-11-14 the definition
 * catalog is the single source: no builtin may be definable but unplayable.
 */
const runtimeRegistered = new Set([
	'soft-breath', 'slow-blink', 'sleepy-float', 'happy-sway', 'notice-loop',
	'expression-pop', 'expression-singing-pop',
	'expression-angry-pop', 'smug-tilt', 'shy-hide', 'tiny-wave',
	'thinking-tilt', 'loading-sway',
]);

const groups: Record<PetActionTemplateBuiltinId, PetActionTemplateBuiltinGroup> = {
	'idle-baseline': 'system', 'soft-breath': 'healing', 'slow-blink': 'healing', 'sleepy-float': 'healing',
	'happy-sway': 'mischievous', 'expression-pop': 'interaction',
	'expression-singing-pop': 'interaction', 'expression-angry-pop': 'interaction',
	'smug-tilt': 'mischievous', 'notice-loop': 'interaction', 'shy-hide': 'interaction', 'tiny-wave': 'interaction',
	'thinking-tilt': 'interaction', 'loading-sway': 'work-interruption',
};

const requiresNewArt = new Set(['sleepy-float', 'happy-sway', 'smug-tilt', 'tiny-wave']);
const builtinIds = Object.keys(groups) as PetActionTemplateBuiltinId[];

export const PET_ACTION_TEMPLATE_BUILTIN_METADATA: Readonly<BuiltinMetadataById> =
	Object.fromEntries(builtinIds.map((id) => [id, {
		role: id === 'idle-baseline' ? 'system-baseline' : 'action-template',
		group: groups[id],
		requiresNewArt: requiresNewArt.has(id),
		runtimeRegistered: runtimeRegistered.has(id),
		deletable: id !== 'idle-baseline',
		isFallbackAnchor: id === 'idle-baseline',
	}])) as BuiltinMetadataById;
