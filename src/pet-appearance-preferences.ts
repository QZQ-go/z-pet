import {
	getPetSlotBindings,
	type PetAppearanceConfig,
	type PetVisualSlot,
	replacePetAssetSource,
	resolveAssetForSlot,
} from './pet-appearance';

export const PET_VISUAL_SLOTS: PetVisualSlot[] = [
	'idle',
	'working',
	'rest-phone',
	'rest-tiptoe',
	'rest-popsicle',
	'rest-looking',
	'feedback-head-pat',
	'feedback-shy',
	'feedback-phone-call',
	'expression',
	'expression-singing',
	'expression-crying',
	'expression-angry',
];

export function applySavedAppearanceSources(
	baseAppearance: PetAppearanceConfig,
	appearanceSources: Partial<Record<PetVisualSlot, string>>,
): PetAppearanceConfig {
	const slotBindings = getPetSlotBindings(baseAppearance);

	return Object.entries(appearanceSources).reduce(
		(appearanceConfig, [slot, source]) => {
			if (!source) {
				return appearanceConfig;
			}

			return replacePetAssetSource(
				appearanceConfig,
				slotBindings[slot as PetVisualSlot],
				{
					src: source,
					hitTestSrc: source,
				},
			);
		},
		baseAppearance,
	);
}

export function createAppearancePreviewSources(
	appearance: PetAppearanceConfig,
): Record<PetVisualSlot, string> {
	return PET_VISUAL_SLOTS.reduce<Record<PetVisualSlot, string>>(
		(sources, slot) => {
			sources[slot] = resolveAssetForSlot(appearance, slot).src;
			return sources;
		},
		{
			idle: '',
			working: '',
			'rest-phone': '',
			'rest-tiptoe': '',
			'rest-popsicle': '',
			'rest-looking': '',
			'feedback-head-pat': '',
			'feedback-shy': '',
			'feedback-phone-call': '',
			expression: '',
			'expression-singing': '',
			'expression-crying': '',
			'expression-angry': '',
		},
	);
}

export function createCustomizedSlots(
	appearanceSources: Partial<Record<PetVisualSlot, string>>,
): Partial<Record<PetVisualSlot, boolean>> {
	return PET_VISUAL_SLOTS.reduce<Partial<Record<PetVisualSlot, boolean>>>(
		(customizedSlots, slot) => {
			if (appearanceSources[slot]) {
				customizedSlots[slot] = true;
			}

			return customizedSlots;
		},
		{},
	);
}
