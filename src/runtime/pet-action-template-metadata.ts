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

const runtimeRegistered = new Set([
	'soft-breath', 'sleepy-float', 'happy-sway', 'peek-out', 'notice-pop', 'notice-loop', 'double-take',
	'expression-pop', 'expression-singing-pop', 'expression-crying-pop',
	'expression-angry-pop', 'smug-tilt', 'thinking-tilt',
]);

const groups: Record<PetActionTemplateBuiltinId, PetActionTemplateBuiltinGroup> = {
	'idle-baseline': 'system', 'soft-breath': 'healing', 'slow-blink': 'healing', 'sleepy-float': 'healing',
	'happy-sway': 'mischievous', 'peek-out': 'mischievous', 'double-take': 'mischievous', 'expression-pop': 'interaction',
	'expression-singing-pop': 'interaction', 'expression-crying-pop': 'interaction', 'expression-angry-pop': 'interaction',
	'smug-tilt': 'mischievous', 'notice-pop': 'interaction', 'notice-loop': 'interaction', 'shy-hide': 'interaction', 'tiny-wave': 'interaction',
	'thinking-tilt': 'interaction', 'loading-sway': 'work-interruption',
};

const requiresNewArt = new Set(['sleepy-float', 'happy-sway', 'peek-out', 'double-take', 'smug-tilt', 'tiny-wave']);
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
