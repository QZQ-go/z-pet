import type { PetActionEffectPreset } from './pet-motion-contract';
import type { PetVisualSlot } from '../asset-store/pet-visual-slots';

/** Portable V1 facts shared by builtin authors and the registry implementation. */
export const PET_ACTION_TEMPLATE_SCHEMA_VERSION = 1 as const;

export type PetActionTemplateSource = 'builtin' | 'user' | 'imported';
export type PetActionTemplatePlaybackType = 'once' | 'loop';
export type PetActionTemplateTimingPolicy = 'preset' | 'uniform';

export interface PetActionTemplateDefinitionV1 {
	readonly schemaVersion: typeof PET_ACTION_TEMPLATE_SCHEMA_VERSION;
	readonly id: string;
	readonly display: {
		readonly label: string;
		readonly englishName?: string;
		readonly description?: string;
	};
	readonly baseSlot: PetVisualSlot;
	readonly motion: {
		readonly effectPresets: readonly PetActionEffectPreset[];
		readonly playbackType: PetActionTemplatePlaybackType;
		readonly motionCycleMs: number;
		readonly timingPolicy?: PetActionTemplateTimingPolicy;
	};
	readonly notes?: string;
}
