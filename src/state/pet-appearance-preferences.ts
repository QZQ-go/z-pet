import {
	getPetSlotBindings,
	type PetAppearanceConfig,
	type PetVisualSlot,
	replacePetAssetSource,
	resolveAssetForSlot,
} from '../asset-store/pet-appearance';
import {
	isTemplateSeededSuite,
	type PetSuiteLibrary,
} from './pet-preferences';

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
	'feedback-thinking',
	'expression',
	'expression-singing',
	'expression-crying',
	'expression-angry',
	'expression-happy',
	'expression-sleepy',
	'expression-smug',
	'expression-confused',
];

const PET_SUITE_SCOPED_OPTIONAL_VISUAL_SLOTS = [
	'feedback-thinking',
	'expression',
	'expression-singing',
	'expression-crying',
	'expression-angry',
	'expression-happy',
	'expression-sleepy',
	'expression-smug',
	'expression-confused',
] as const satisfies readonly PetVisualSlot[];

export function createSuiteScopedAppearanceSources({
	appearanceSources,
	suiteLibrary,
}: {
	appearanceSources: Partial<Record<PetVisualSlot, string>>;
	suiteLibrary: PetSuiteLibrary;
}): Partial<Record<PetVisualSlot, string>> {
	const activeSuite = suiteLibrary.suites.find(
		(suite) => suite.id === suiteLibrary.activeSuiteId,
	) ?? suiteLibrary.suites[0];
	const scopedSources: Partial<Record<PetVisualSlot, string>> = {
		...appearanceSources,
	};

	if (!activeSuite || isTemplateSeededSuite(activeSuite)) {
		return scopedSources;
	}

	PET_SUITE_SCOPED_OPTIONAL_VISUAL_SLOTS.forEach((slot) => {
		if (scopedSources[slot] === undefined) {
			scopedSources[slot] = '';
		}
	});

	return scopedSources;
}

export function applySavedAppearanceSources(
	baseAppearance: PetAppearanceConfig,
	appearanceSources: Partial<Record<PetVisualSlot, string>>,
): PetAppearanceConfig {
	const slotBindings = getPetSlotBindings(baseAppearance);

	return Object.entries(appearanceSources).reduce(
		(appearanceConfig, [slot, source]) => {
			if (source === undefined) {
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
			'feedback-thinking': '',
			expression: '',
			'expression-singing': '',
			'expression-crying': '',
			'expression-angry': '',
			'expression-happy': '',
			'expression-sleepy': '',
			'expression-smug': '',
			'expression-confused': '',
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
