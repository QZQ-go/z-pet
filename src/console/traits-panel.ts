import { createDefaultPetAiPersona } from "../ai/pet-ai-persona";
import type { PetPreferences } from "../state/pet-preferences";
import type { PetPreferencesService } from "../state/pet-preferences-service";
import {
	clampPetTraitScore,
	createPetAiPersonaFromTraitsDraft,
	createPetTraitsDraftFromPersona,
	PET_TRAIT_DIMENSIONS,
	resolvePetTraitsDisplayName,
	resolvePetTraitsDominantSummary,
	resolvePetTraitsPreferencePreview,
	type PetTraitDimension,
	type PetTraitsDraft,
} from "./persona";

export interface MountTraitsPanelInteractionsOptions {
	root: HTMLElement;
	preferencesService: PetPreferencesService;
	applyLocalPreferenceUpdate: (
		update: () => PetPreferences,
	) => PetPreferences;
	getPreferences: () => PetPreferences;
	initialTraitsDraft: PetTraitsDraft;
	setTraitsDraft: (traitsDraft: PetTraitsDraft) => void;
}

export function mountTraitsPanelInteractions({
	root,
	preferencesService,
	applyLocalPreferenceUpdate,
	getPreferences,
	initialTraitsDraft,
	setTraitsDraft,
}: MountTraitsPanelInteractionsOptions): void {
	let traitsDraft = initialTraitsDraft;

	const nameInput = root.querySelector<HTMLInputElement>(
		'[data-traits-setting="name"]',
	);
	const speciesInput = root.querySelector<HTMLInputElement>(
		'[data-traits-setting="species"]',
	);
	const roleInput = root.querySelector<HTMLInputElement>(
		'[data-traits-setting="role"]',
	);
	const shortDescriptionInput = root.querySelector<HTMLTextAreaElement>(
		'[data-traits-setting="shortDescription"]',
	);
	const relationshipInput = root.querySelector<HTMLTextAreaElement>(
		'[data-traits-setting="relationshipToUser"]',
	);
	const boundariesInput = root.querySelector<HTMLTextAreaElement>(
		'[data-traits-setting="boundaries"]',
	);
	const speechToneInput = root.querySelector<HTMLInputElement>(
		'[data-traits-setting="speechTone"]',
	);
	const catchphrasesInput = root.querySelector<HTMLTextAreaElement>(
		'[data-traits-setting="catchphrases"]',
	);
	const exampleLinesInput = root.querySelector<HTMLTextAreaElement>(
		'[data-traits-setting="exampleLines"]',
	);
	const memorySummaryInput = root.querySelector<HTMLTextAreaElement>(
		'[data-traits-setting="memorySummary"]',
	);
	const preferredEmotionsInput = root.querySelector<HTMLTextAreaElement>(
		'[data-traits-setting="preferredEmotions"]',
	);
	const actionBiasesInput = root.querySelector<HTMLTextAreaElement>(
		'[data-traits-setting="actionBiases"]',
	);
	const responseLengthSelect = root.querySelector<HTMLSelectElement>(
		'[data-traits-setting="responseLength"]',
	);
	const personalityInputs = Object.fromEntries(
		PET_TRAIT_DIMENSIONS.map((trait) => [
			trait.id,
			root.querySelector<HTMLInputElement>(
				`[data-traits-setting="${trait.id}"]`,
			),
		]),
	) as Record<PetTraitDimension, HTMLInputElement | null>;

	if (
		!nameInput ||
		!speciesInput ||
		!roleInput ||
		!shortDescriptionInput ||
		!relationshipInput ||
		!boundariesInput ||
		!speechToneInput ||
		!catchphrasesInput ||
		!exampleLinesInput ||
		!memorySummaryInput ||
		!preferredEmotionsInput ||
		!actionBiasesInput ||
		!responseLengthSelect ||
		PET_TRAIT_DIMENSIONS.some((trait) => !personalityInputs[trait.id])
	) {
		throw new Error("Console pet traits controls failed to mount");
	}

	const syncTraitsPanel = (): void => {
		const nameDisplay = root.querySelector<HTMLElement>(
			'[data-traits-display="name"]',
		);
		const toneDisplay = root.querySelector<HTMLElement>(
			'[data-traits-display="tone"]',
		);
		const preferenceDisplay = root.querySelector<HTMLElement>(
			'[data-traits-display="preference"]',
		);

		if (nameDisplay) {
			nameDisplay.textContent = resolvePetTraitsDisplayName(traitsDraft);
		}

		if (toneDisplay) {
			toneDisplay.textContent = resolvePetTraitsDominantSummary(traitsDraft);
		}

		if (preferenceDisplay) {
			preferenceDisplay.textContent =
				resolvePetTraitsPreferencePreview(traitsDraft);
		}

		PET_TRAIT_DIMENSIONS.forEach((trait) => {
			const output = root.querySelector<HTMLOutputElement>(
				`[data-traits-output="${trait.id}"]`,
			);

			if (output) {
				output.textContent = String(traitsDraft.personality[trait.id]);
			}
		});
	};

	const syncTraitsDraftFromControls = (): void => {
		const nextTraitsDraft: PetTraitsDraft = {
			name: nameInput.value,
			species: speciesInput.value,
			role: roleInput.value,
			shortDescription: shortDescriptionInput.value,
			relationshipToUser: relationshipInput.value,
			boundaries: boundariesInput.value,
			speechTone: speechToneInput.value,
			catchphrases: catchphrasesInput.value,
			exampleLines: exampleLinesInput.value,
			memorySummary: memorySummaryInput.value,
			preferredEmotions: preferredEmotionsInput.value,
			actionBiases: actionBiasesInput.value,
			responseLength:
				responseLengthSelect.value === "short" ||
				responseLengthSelect.value === "medium" ||
				responseLengthSelect.value === "long"
					? responseLengthSelect.value
					: "",
			personality: PET_TRAIT_DIMENSIONS.reduce<Record<PetTraitDimension, number>>(
				(nextPersonality, trait) => {
					nextPersonality[trait.id] = clampPetTraitScore(
						Number(personalityInputs[trait.id]?.value ?? 50),
					);
					return nextPersonality;
				},
				{
					gentle: 50,
					sharp: 50,
					humor: 50,
					talkative: 50,
				},
			),
		};
		const nextPreferences = applyLocalPreferenceUpdate(() =>
			preferencesService.setActiveSuitePersona(
				createPetAiPersonaFromTraitsDraft(
					nextTraitsDraft,
					getPreferences().aiPersona ?? createDefaultPetAiPersona(),
				),
			),
		);
		traitsDraft = createPetTraitsDraftFromPersona(
			nextPreferences.aiPersona ?? createDefaultPetAiPersona(),
		);
		setTraitsDraft(traitsDraft);
		syncTraitsPanel();
	};

	nameInput.addEventListener("input", syncTraitsDraftFromControls);
	speciesInput.addEventListener("input", syncTraitsDraftFromControls);
	roleInput.addEventListener("input", syncTraitsDraftFromControls);
	shortDescriptionInput.addEventListener("input", syncTraitsDraftFromControls);
	relationshipInput.addEventListener("input", syncTraitsDraftFromControls);
	boundariesInput.addEventListener("input", syncTraitsDraftFromControls);
	speechToneInput.addEventListener("input", syncTraitsDraftFromControls);
	catchphrasesInput.addEventListener("input", syncTraitsDraftFromControls);
	exampleLinesInput.addEventListener("input", syncTraitsDraftFromControls);
	memorySummaryInput.addEventListener("input", syncTraitsDraftFromControls);
	preferredEmotionsInput.addEventListener("input", syncTraitsDraftFromControls);
	actionBiasesInput.addEventListener("input", syncTraitsDraftFromControls);
	responseLengthSelect.addEventListener("input", syncTraitsDraftFromControls);
	responseLengthSelect.addEventListener("change", syncTraitsDraftFromControls);
	PET_TRAIT_DIMENSIONS.forEach((trait) => {
		personalityInputs[trait.id]?.addEventListener(
			"input",
			syncTraitsDraftFromControls,
		);
	});

	syncTraitsPanel();
}
