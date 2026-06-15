import { createEmptyPetAiPersona } from "../ai/pet-ai-persona";
import type { PetPreferences } from "../state/pet-preferences";
import type { PetPreferencesService } from "../state/pet-preferences-service";
import {
	createPetAiPersonaFromTraitsDraft,
	createPetTraitsDraftFromPersona,
	resolvePetTraitsAvatarSrc,
	resolvePetTraitsDisplayName,
	resolvePetTraitsIdentitySummary,
	resolvePetTraitsPreferencePreview,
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
	const avatarInput = root.querySelector<HTMLInputElement>(
		'[data-traits-setting="avatarSrc"]',
	);
	const avatarReset = root.querySelector<HTMLButtonElement>(
		"[data-traits-avatar-reset]",
	);
	const avatarStatus = root.querySelector<HTMLElement>(
		"[data-traits-avatar-status]",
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
		!avatarInput ||
		!avatarReset ||
		!avatarStatus ||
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

	const readFileAsDataUrl = (file: File): Promise<string> =>
		new Promise((resolve, reject) => {
			const reader = new FileReader();

			reader.addEventListener(
				"load",
				() => {
					if (typeof reader.result === "string") {
						resolve(reader.result);
						return;
					}

					reject(new Error("Unsupported avatar file reader result"));
				},
				{ once: true },
			);
			reader.addEventListener(
				"error",
				() => reject(reader.error ?? new Error("Failed to read avatar image")),
				{ once: true },
			);
			reader.readAsDataURL(file);
		});

	const readImageDimensions = (
		src: string,
	): Promise<{ width: number; height: number }> =>
		new Promise((resolve, reject) => {
			const image = new Image();

			image.addEventListener(
				"load",
				() => {
					resolve({
						width: image.naturalWidth || image.width,
						height: image.naturalHeight || image.height,
					});
				},
				{ once: true },
			);
			image.addEventListener(
				"error",
				() => reject(new Error("Failed to decode avatar image")),
				{ once: true },
			);
			image.src = src;
		});

	const syncTraitsPanel = (): void => {
		const nameDisplays = root.querySelectorAll<HTMLElement>(
			'[data-traits-display="name"]',
		);
		const previewName = root.querySelector<HTMLElement>(
			"[data-traits-preview-name]",
		);
		const identityDisplay = root.querySelector<HTMLElement>(
			'[data-traits-display="identity"]',
		);
		const statusCopy = root.querySelector<HTMLElement>(
			"[data-traits-status] p",
		);
		const avatarMeta = root.querySelector<HTMLElement>(
			'[data-traits-meta="avatar"]',
		);
		const memoryMeta = root.querySelector<HTMLElement>(
			'[data-traits-meta="memory"]',
		);
		const avatarPreviews = root.querySelectorAll<HTMLImageElement>(
			"[data-traits-avatar-preview]",
		);
		const readAvatar = root.querySelector<HTMLImageElement>(
			"[data-traits-read-avatar]",
		);
		const readAvatarBlank = root.querySelector<HTMLElement>(
			"[data-traits-read-avatar-blank]",
		);
		const avatarPreviewBlank = root.querySelector<HTMLElement>(
			"[data-traits-avatar-preview-blank]",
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
		const avatarSrc = resolvePetTraitsAvatarSrc(traitsDraft);
		const hasAvatarSrc = avatarSrc.length > 0;

		nameDisplays.forEach((nameDisplay) => {
			nameDisplay.textContent = displayName;
		});

		if (previewName) {
			previewName.textContent = displayName;
		}

		if (identityDisplay) {
			identityDisplay.textContent = resolvePetTraitsIdentitySummary(traitsDraft);
		}

		if (statusCopy) {
			statusCopy.textContent = resolvePetTraitsPreferencePreview(traitsDraft);
		}

		if (avatarMeta) {
			avatarMeta.textContent = hasAvatarSrc ? "已设置" : "未设置";
		}

		if (memoryMeta) {
			memoryMeta.textContent =
				traitsDraft.memorySummary.trim().length > 0 ? "已填写" : "未填写";
		}

		avatarPreviews.forEach((preview) => {
			if (hasAvatarSrc) {
				preview.src = avatarSrc;
			} else {
				preview.removeAttribute("src");
			}
			preview.alt = `${displayName}头像`;
			preview.hidden = !hasAvatarSrc;
		});

		if (readAvatar) {
			if (hasAvatarSrc) {
				readAvatar.src = avatarSrc;
			} else {
				readAvatar.removeAttribute("src");
			}
			readAvatar.alt = `${displayName}头像`;
			readAvatar.hidden = !hasAvatarSrc;
		}

		if (readAvatarBlank) {
			readAvatarBlank.hidden = hasAvatarSrc;
		}

		if (avatarPreviewBlank) {
			avatarPreviewBlank.hidden = hasAvatarSrc;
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
		modeAction.classList.toggle("pet-ui-button--primary", isEditingTraits);
		modeAction.classList.toggle("pet-ui-button--ghost", !isEditingTraits);
	};

	const commitTraitsDraft = (nextTraitsDraft: PetTraitsDraft): void => {
		const nextPreferences = applyLocalPreferenceUpdate(() =>
			preferencesService.setActiveSuitePersona(
				createPetAiPersonaFromTraitsDraft(
					nextTraitsDraft,
					getPreferences().aiPersona ?? createEmptyPetAiPersona(),
				),
			),
		);
		traitsDraft = createPetTraitsDraftFromPersona(
			nextPreferences.aiPersona ?? createEmptyPetAiPersona(),
		);
		setTraitsDraft(traitsDraft);
		syncTraitsPanel();
	};

	const syncTraitsDraftFromControls = (): void => {
		avatarStatus.textContent = "";
		commitTraitsDraft({
			name: nameInput.value,
			avatarSrc: traitsDraft.avatarSrc,
			identityBrief: identityBriefInput.value,
			soulPrompt: soulPromptInput.value,
			memorySummary: memorySummaryInput.value,
		});
	};

	nameInput.addEventListener("input", syncTraitsDraftFromControls);
	identityBriefInput.addEventListener("input", syncTraitsDraftFromControls);
	soulPromptInput.addEventListener("input", syncTraitsDraftFromControls);
	memorySummaryInput.addEventListener("input", syncTraitsDraftFromControls);
	avatarInput.addEventListener("change", () => {
		void (async () => {
			const file = avatarInput.files?.[0];

			if (!file) {
				return;
			}

			try {
				const avatarSrc = await readFileAsDataUrl(file);
				const { width, height } = await readImageDimensions(avatarSrc);

				if (width === 0 || height === 0 || width !== height) {
					avatarStatus.textContent = "头像必须是方形图片。";
					return;
				}

				avatarStatus.textContent = "";
				commitTraitsDraft({
					...traitsDraft,
					avatarSrc,
				});
			} catch {
				avatarStatus.textContent = "头像读取失败，请换一张图片。";
			} finally {
				avatarInput.value = "";
			}
		})();
	});
	avatarReset.addEventListener("click", () => {
		avatarStatus.textContent = "";
		commitTraitsDraft({
			...traitsDraft,
			avatarSrc: "",
		});
	});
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
