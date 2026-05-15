import { createDefaultPetAiPersona } from "../ai/pet-ai-persona";
import type { PetPreferences } from "../state/pet-preferences";
import type { PetPreferencesService } from "../state/pet-preferences-service";
import {
	createPetAiPersonaFromTraitsDraft,
	createPetTraitsDraftFromPersona,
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
	let isEditingTraits = false;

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
	const traitsInspector = root.querySelector<HTMLElement>(
		"[data-traits-inspector]",
	);
	const traitsReadPanel = root.querySelector<HTMLElement>("[data-traits-read]");
	const traitsForm = root.querySelector<HTMLElement>("[data-traits-form]");
	const modeAction = root.querySelector<HTMLButtonElement>(
		"[data-traits-mode-action]",
	);

	if (
		!nameInput ||
		!identityBriefInput ||
		!soulPromptInput ||
		!memorySummaryInput ||
		!traitsInspector ||
		!traitsReadPanel ||
		!traitsForm ||
		!modeAction
	) {
		throw new Error("Console pet traits controls failed to mount");
	}

	const resolveReadValue = (value: string): string => {
		const normalizedValue = value.trim();
		return normalizedValue.length > 0 ? normalizedValue : "未填写";
	};

	const syncTraitsPanel = (): void => {
		const nameDisplay = root.querySelector<HTMLElement>(
			'[data-traits-display="name"]',
		);
		const readName = root.querySelector<HTMLElement>(
			'[data-traits-read-value="name"]',
		);
		const readIdentityBrief = root.querySelector<HTMLElement>(
			'[data-traits-read-value="identityBrief"]',
		);
		const readSoulPrompt = root.querySelector<HTMLElement>(
			'[data-traits-read-value="soulPrompt"]',
		);
		const readMemorySummary = root.querySelector<HTMLElement>(
			'[data-traits-read-value="memorySummary"]',
		);
		const displayName = resolvePetTraitsDisplayName(traitsDraft);

		if (nameDisplay) {
			nameDisplay.textContent = displayName;
		}

		if (readName) {
			readName.textContent = displayName;
		}

		if (readIdentityBrief) {
			readIdentityBrief.textContent = resolveReadValue(
				traitsDraft.identityBrief,
			);
		}

		if (readSoulPrompt) {
			readSoulPrompt.textContent = resolveReadValue(traitsDraft.soulPrompt);
		}

		if (readMemorySummary) {
			readMemorySummary.textContent = resolveReadValue(
				traitsDraft.memorySummary,
			);
		}
	};

	const syncTraitsMode = (): void => {
		traitsInspector.dataset.traitsMode = isEditingTraits ? "edit" : "read";
		traitsReadPanel.hidden = isEditingTraits;
		traitsForm.hidden = !isEditingTraits;
		modeAction.dataset.traitsModeAction = isEditingTraits ? "done" : "edit";
		modeAction.textContent = isEditingTraits ? "完成" : "编辑";
		modeAction.classList.toggle("pet-console-button--primary", isEditingTraits);
		modeAction.classList.toggle("pet-console-button--ghost", !isEditingTraits);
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
	modeAction.addEventListener("click", () => {
		isEditingTraits = !isEditingTraits;
		syncTraitsMode();

		if (isEditingTraits) {
			nameInput.focus();
		}
	});

	syncTraitsPanel();
	syncTraitsMode();
}
