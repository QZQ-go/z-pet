import { createEmptyPetAiPersona } from "../ai/pet-ai-persona";
import type { PetPreferences } from "../state/pet-preferences";
import type { PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import {
	createPetAiPersonaFromTraitsDraft,
	createPetTraitsDraftFromPersona,
	formatPetTraitsReadValue,
	formatPetTraitsCopyText,
	resolvePetTraitsDisplayAvatarSrc,
	resolvePetTraitsDisplayName,
	type PetTraitsDraft,
} from "./persona";
import type { PetConsoleToastController } from "./pet-console-toast";

export interface MountTraitsPanelInteractionsOptions {
	root: HTMLElement;
	preferencesService: PetPreferencesOperations;
	applyLocalPreferenceUpdate: (
		update: () => Promise<PetPreferencesSubmitOutcome>,
	) => Promise<PetPreferencesSubmitOutcome>;
	getPreferences: () => PetPreferences;
	initialTraitsDraft: PetTraitsDraft;
	setTraitsDraft: (traitsDraft: PetTraitsDraft) => void;
	toastController: PetConsoleToastController;
}

const PET_TRAITS_READ_VALUE_LINE_HEIGHT_PX = 13 * 1.5;
const PET_TRAITS_READ_ROW_VERTICAL_PADDING_PX = 20;

export function mountTraitsPanelInteractions({
	root,
	preferencesService,
	applyLocalPreferenceUpdate,
	getPreferences,
	initialTraitsDraft,
	setTraitsDraft,
	toastController,
}: MountTraitsPanelInteractionsOptions): () => void {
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
	const avatarControls = root.querySelector<HTMLElement>(
		"[data-traits-avatar-controls]",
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
	const copyPersonaAction = root.querySelector<HTMLButtonElement>(
		"[data-traits-copy-persona]",
	);
	const traitsFields = root.querySelector<HTMLElement>("[data-traits-fields]");

	if (
		!nameInput ||
		!avatarInput ||
		!avatarReset ||
		!avatarStatus ||
		!avatarControls ||
		!identityBriefInput ||
		!soulPromptInput ||
		!memorySummaryInput ||
		!traitsInspector ||
		!traitsReadPanel ||
		!traitsForm ||
		!modeAction ||
		!copyPersonaAction ||
		!traitsFields
	) {
		throw new Error("Console pet traits controls failed to mount");
	}

	const setReadValue = (
		element: HTMLElement | null,
		value: string,
	): void => {
		if (!element) {
			return;
		}

		element.textContent = formatPetTraitsReadValue(value);
	};

	const syncReadValueClamp = (): void => {
		for (const row of root.querySelectorAll<HTMLElement>(
			".pet-console-traits-read__row--block",
		)) {
			const availableHeight = Math.max(
				0,
				row.getBoundingClientRect().height - PET_TRAITS_READ_ROW_VERTICAL_PADDING_PX,
			);
			const visibleLines = Math.max(
				1,
				Math.floor(availableHeight / PET_TRAITS_READ_VALUE_LINE_HEIGHT_PX),
			);

			row.style.setProperty(
				"--pet-console-traits-row-clamp",
				String(visibleLines),
			);
		}
	};
	const resizeObserver =
		typeof ResizeObserver === "undefined"
			? null
			: new ResizeObserver(syncReadValueClamp);

	if (resizeObserver) {
		resizeObserver.observe(traitsFields);
	} else {
		window.addEventListener("resize", syncReadValueClamp);
	}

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
		const avatarSrc = resolvePetTraitsDisplayAvatarSrc(traitsDraft);
		const hasAvatarSrc = avatarSrc.length > 0;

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

		setReadValue(readIdentityBrief, traitsDraft.identityBrief);
		setReadValue(readSoulPrompt, traitsDraft.soulPrompt);
		setReadValue(readMemorySummary, traitsDraft.memorySummary);
		syncReadValueClamp();
	};

	const syncTraitsMode = (): void => {
		const editableControls = [
			nameInput,
			avatarInput,
			avatarReset,
			identityBriefInput,
			soulPromptInput,
			memorySummaryInput,
		];

		traitsInspector.dataset.traitsMode = isEditingTraits ? "edit" : "read";
		traitsReadPanel.hidden = false;
		traitsForm.hidden = false;
		traitsReadPanel.setAttribute("aria-hidden", isEditingTraits ? "true" : "false");
		traitsForm.setAttribute("aria-hidden", isEditingTraits ? "false" : "true");
		modeAction.dataset.traitsModeAction = isEditingTraits ? "done" : "edit";
		modeAction.textContent = isEditingTraits ? "完成" : "编辑";
		modeAction.classList.toggle("pet-console-button--primary", isEditingTraits);
		modeAction.classList.toggle("pet-console-button--ghost", !isEditingTraits);
		modeAction.classList.toggle("pet-ui-button--primary", isEditingTraits);
		modeAction.classList.toggle("pet-ui-button--ghost", !isEditingTraits);
		copyPersonaAction.disabled = isEditingTraits;
		copyPersonaAction.setAttribute(
			"aria-hidden",
			isEditingTraits ? "true" : "false",
		);
		avatarControls.setAttribute(
			"aria-hidden",
			isEditingTraits ? "false" : "true",
		);
		editableControls.forEach((control) => {
			control.disabled = !isEditingTraits;
		});
	};

	const commitTraitsDraft = (nextTraitsDraft: PetTraitsDraft): void => {
		void applyLocalPreferenceUpdate(() =>
			preferencesService.setActiveSuitePersona(
				createPetAiPersonaFromTraitsDraft(
					nextTraitsDraft,
					getPreferences().aiPersona ?? createEmptyPetAiPersona(),
				),
			),
		).then((outcome) => {
			const nextPersona =
				outcome.status === "committed" || outcome.status === "unchanged"
					? (outcome.snapshot.aiPersona ?? createEmptyPetAiPersona())
					: (getPreferences().aiPersona ?? createEmptyPetAiPersona());
			traitsDraft = createPetTraitsDraftFromPersona(nextPersona);
			setTraitsDraft(traitsDraft);
			syncTraitsPanel();
		});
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
	copyPersonaAction.addEventListener("click", () => {
		const clipboard = navigator.clipboard;

		if (!clipboard?.writeText) {
			toastController.show({
				title: "无法复制人设",
				message: "当前环境不可用剪贴板写入。",
				tone: "neutral",
			});
			return;
		}

		void clipboard.writeText(formatPetTraitsCopyText(traitsDraft))
			.then(() => {
				toastController.show({
					title: "已复制人设",
					message: "可以粘贴到聊天、提示词或备份文档里。",
					tone: "success",
				});
			})
			.catch(() => {
				toastController.show({
					title: "复制人设失败",
					message: "请检查当前环境的剪贴板权限。",
					tone: "neutral",
				});
			});
	});
	modeAction.addEventListener("click", () => {
		isEditingTraits = !isEditingTraits;
		syncTraitsMode();

		if (isEditingTraits) {
			const focusNameInput = (): void => {
				nameInput.scrollIntoView?.({ block: "center", inline: "nearest" });
				nameInput.focus({ preventScroll: true });
			};

			if (typeof window.requestAnimationFrame === "function") {
				window.requestAnimationFrame(focusNameInput);
			} else {
				focusNameInput();
			}
		}
	});

	syncTraitsPanel();
	syncTraitsMode();
	syncReadValueClamp();

	return () => {
		if (resizeObserver) {
			resizeObserver.disconnect();
		} else {
			window.removeEventListener("resize", syncReadValueClamp);
		}
	};
}
