import { createDefaultPetAiPersona } from "../ai/pet-ai-persona";
import type { PetPreferences } from "../state/pet-preferences";
import type { PetPreferencesService } from "../state/pet-preferences-service";
import {
	createPetAiPersonaFromTraitsDraft,
	createPetTraitsDraftFromPersona,
	resolvePetTraitsIdentitySummary,
	resolvePetTraitsPreferencePreview,
	resolvePetTraitsDisplayName,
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
	const identityBriefInput = root.querySelector<HTMLTextAreaElement>(
		'[data-traits-setting="identityBrief"]',
	);
	const soulPromptInput = root.querySelector<HTMLTextAreaElement>(
		'[data-traits-setting="soulPrompt"]',
	);
	const memorySummaryInput = root.querySelector<HTMLTextAreaElement>(
		'[data-traits-setting="memorySummary"]',
	);

	if (
		!nameInput ||
		!identityBriefInput ||
		!soulPromptInput ||
		!memorySummaryInput
	) {
		throw new Error("Console pet traits controls failed to mount");
	}

	const syncTraitsPanel = (): void => {
		const nameDisplay = root.querySelector<HTMLElement>(
			'[data-traits-display="name"]',
		);
		const toneDisplay = root.querySelector<HTMLElement>(
			'[data-traits-display="identity"]',
		);
		const preferenceDisplay = root.querySelector<HTMLElement>(
			'[data-traits-display="preference"]',
		);

		if (nameDisplay) {
			nameDisplay.textContent = resolvePetTraitsDisplayName(traitsDraft);
		}

		if (toneDisplay) {
			toneDisplay.textContent = resolvePetTraitsIdentitySummary(traitsDraft);
		}

		if (preferenceDisplay) {
			preferenceDisplay.textContent =
				resolvePetTraitsPreferencePreview(traitsDraft);
		}
	};

	const syncTraitsDraftFromControls = (): void => {
		const nextTraitsDraft: PetTraitsDraft = {
			name: nameInput.value,
			identityBrief: identityBriefInput.value,
			soulPrompt: soulPromptInput.value,
			memorySummary: memorySummaryInput.value,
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
	identityBriefInput.addEventListener("input", syncTraitsDraftFromControls);
	soulPromptInput.addEventListener("input", syncTraitsDraftFromControls);
	memorySummaryInput.addEventListener("input", syncTraitsDraftFromControls);

	syncTraitsPanel();
}
