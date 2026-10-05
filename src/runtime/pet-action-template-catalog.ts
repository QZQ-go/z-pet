/**
 * @deprecated Compatibility projection for review/diagnostic consumers.
 * Production template facts live in pet-action-template-builtin.ts and the
 * registry. This module must never be imported by the registry implementation.
 */
import { PET_VISUAL_SLOTS } from '../asset-store/pet-visual-slots';
import { getBuiltInPetActionTemplateEntries, getBuiltInPetActionTemplateDefinitions } from './pet-action-template-registry';
import type { PetActionEffectPreset } from './pet-motion-contract';
export {
	PET_ACTION_EFFECT_PRESET_SEMANTICS,
	getPetActionEffectPresetLabel,
	type PetActionEffectPreset,
	type PetActionEffectPresetSemantic,
	type PetMotionHandoffContract,
	type PetMotionHandoffPoseId,
	type PetMotionHandoffProperty,
	type PetMotionHandoffTarget,
} from './pet-motion-contract';

export type PetActionReviewBaseSlotId = keyof typeof PET_VISUAL_SLOTS;
export type PetActionReviewGroupId = 'healing' | 'mischievous' | 'interaction' | 'work-interruption' | 'edge-behavior';
export interface PetActionReviewGroup { id: PetActionReviewGroupId; label: string; }
export interface PetActionReviewBaseSlot { id: PetActionReviewBaseSlotId; label: string; englishName: string; assetSrc: string; }
export interface PetActionReviewDefinition {
	id: string; group: PetActionReviewGroupId; label: string; englishName: string; description: string;
	baseSlot: PetActionReviewBaseSlotId; baseAssetSrc: string; effectPresets: PetActionEffectPreset[];
	durationMs: number; playbackType: 'once' | 'loop'; requiresNewArt: boolean; notes: string;
}
export type PetActionReviewItemRole = 'action-template' | 'system-baseline';
export interface PetActionReviewCanonicalItem {
	role: PetActionReviewItemRole; runtimeRegistered: boolean; deletable: boolean; isFallbackAnchor: boolean;
	group: PetActionReviewGroupId | 'system';
	id: string; label: string; englishName: string; description: string;
	baseSlot: PetActionReviewBaseSlotId; baseAssetSrc: string; effectPresets: readonly PetActionEffectPreset[];
	durationMs: number; playbackType: 'once' | 'loop'; requiresNewArt: boolean; notes: string;
}
export type PetActionReviewId = PetActionReviewDefinition['id'];

export const PET_ACTION_REVIEW_BASE_SLOTS = PET_VISUAL_SLOTS;
export const PET_ACTION_REVIEW_GROUPS: readonly PetActionReviewGroup[] = [
	{ id: 'healing', label: '治愈' }, { id: 'mischievous', label: '搞怪' },
	{ id: 'interaction', label: '互动' }, { id: 'work-interruption', label: '工作打断' },
	{ id: 'edge-behavior', label: '边缘行为' },
];

function toDefinition(id: string): PetActionReviewDefinition | undefined {
	const entry = getBuiltInPetActionTemplateEntries().find((candidate) => candidate.definition.id === id);
	if (!entry || entry.metadata?.role === 'system-baseline') return undefined;
	const definition = entry.definition;
	return {
		id: definition.id,
		group: entry.metadata?.group as PetActionReviewGroupId,
		label: definition.display.label,
		englishName: definition.display.englishName ?? definition.id,
		description: definition.display.description ?? '',
		baseSlot: definition.baseSlot,
		baseAssetSrc: PET_VISUAL_SLOTS[definition.baseSlot].assetSrc,
		effectPresets: [...definition.motion.effectPresets],
		durationMs: definition.motion.motionCycleMs,
		playbackType: definition.motion.playbackType,
		requiresNewArt: entry.metadata?.requiresNewArt ?? false,
		notes: definition.notes ?? '',
	};
}

export const PET_ACTION_REVIEW_DEFINITIONS: readonly PetActionReviewDefinition[] =
	getBuiltInPetActionTemplateDefinitions().flatMap((definition) => {
		const item = toDefinition(definition.id);
		return item ? [item] : [];
	});

export const PET_ACTION_REVIEW_CANONICAL_ITEMS: readonly PetActionReviewCanonicalItem[] =
	getBuiltInPetActionTemplateEntries().map((entry) => {
		const definition = entry.definition;
		const metadata = entry.metadata ?? { role: 'action-template' as const, group: 'interaction' as const, requiresNewArt: false, runtimeRegistered: entry.runtimeRegistered, deletable: entry.deletable, isFallbackAnchor: entry.isFallbackAnchor };
		return {
			id: definition.id,
			group: metadata.group,
			label: definition.display.label,
			englishName: definition.display.englishName ?? definition.id,
			description: definition.display.description ?? '',
			baseSlot: definition.baseSlot,
			baseAssetSrc: PET_VISUAL_SLOTS[definition.baseSlot].assetSrc,
			effectPresets: [...definition.motion.effectPresets],
			durationMs: definition.motion.motionCycleMs,
			playbackType: definition.motion.playbackType,
			requiresNewArt: metadata.requiresNewArt,
			notes: definition.notes ?? '',
			role: metadata.role,
			runtimeRegistered: entry.runtimeRegistered,
			deletable: entry.deletable,
			isFallbackAnchor: entry.isFallbackAnchor,
		};
	});

export function getPetActionReviewDefinitionById(actionId: string): PetActionReviewDefinition | undefined {
	return PET_ACTION_REVIEW_DEFINITIONS.find((action) => action.id === actionId);
}
