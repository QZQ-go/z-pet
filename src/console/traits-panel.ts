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
import {
	type AppDataAssetStoreDriver,
	installUploadedAppDataAsset,
	refreshInstalledAssetRegistry,
	resolveInstalledAssetRegistryRefreshDriver,
} from "../asset-store/pet-app-data-asset-store";
import { readPetImageDataUrl } from "../asset-store/pet-image-data-url";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { resolveAssetForSlot, type PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { PetGalleryItem, PetSuiteAvatar } from "../state/pet-preferences";
import { openAvatarCropDialog, type AvatarCropResult } from "./avatar-crop-dialog";
import { BUILT_IN_ASSET_REGISTRY } from "../asset-store/pet-asset-registry";
import { createPetIdleAnimationDriver } from "../runtime/pet-idle-animation-driver";
import { createPetPerformanceProfile } from "../runtime/pet-performance-profile";
import { resolvePlatformOs } from "../pet-app/runtime-environment";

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
	appDataAssetStoreDriver?: AppDataAssetStoreDriver | null;
	appearanceConfig: PetAppearanceConfig;
	installedAssetRegistry?: InstalledAssetRegistry;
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
	appDataAssetStoreDriver,
	appearanceConfig,
	installedAssetRegistry,
}: MountTraitsPanelInteractionsOptions): () => void {
	let traitsDraft = initialTraitsDraft;
	let isEditingTraits = false;
	const lifetime = new AbortController();
	let avatarDialogOpen = false;

	const nameInput = root.querySelector<HTMLInputElement>(
		'[data-traits-setting="name"]',
	);
	const avatarReset = root.querySelector<HTMLButtonElement>(
		"[data-traits-avatar-reset]",
	);
	const avatarEdit = root.querySelector<HTMLButtonElement>("[data-traits-avatar-edit]");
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

	// 静息预览复用真实桌宠的 idle 动画驱动，保持相同节奏与幅度。
	const idlePreviewStage = root.querySelector<HTMLElement>(
		'[data-traits-preview-stage="idle"]',
	);
	const idleAnimationDriver = idlePreviewStage
		? createPetIdleAnimationDriver({
				stage: idlePreviewStage,
				policy: createPetPerformanceProfile(resolvePlatformOs(), {
					powerMode: getPreferences().performancePowerMode,
				}).idleAnimation,
			})
		: null;
	idleAnimationDriver?.attach();
	idleAnimationDriver?.sync({ mode: "idle", appliedAction: null });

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
			avatarReset,
			avatarEdit,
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
		copyPersonaAction.disabled = isEditingTraits;
		copyPersonaAction.setAttribute(
			"aria-hidden",
			isEditingTraits ? "true" : "false",
		);
		avatarControls.setAttribute(
			"aria-hidden",
			isEditingTraits ? "false" : "true",
		);
		editableControls.filter((control): control is HTMLInputElement | HTMLButtonElement | HTMLTextAreaElement => Boolean(control)).forEach((control) => {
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
	const getActiveSuite = () => {
		const preferences = getPreferences();
		return preferences.suiteLibrary.suites.find((suite) => suite.id === preferences.suiteLibrary.activeSuiteId);
	};
	const editAvatar = async (
		source: string,
		sourceRef: PetSuiteAvatar["assetRef"] | undefined,
		crop: NonNullable<PetSuiteAvatar["source"]>["crop"] | undefined,
	): Promise<void> => {
		if (avatarDialogOpen || lifetime.signal.aborted) return;
		avatarDialogOpen = true;
		avatarStatus.textContent = "";
		const suite = getActiveSuite();
		const originalAvatar = JSON.stringify(suite?.avatar);
		const assertCurrent = (): void => {
			const current = getActiveSuite();
			if (lifetime.signal.aborted || !suite || current?.id !== suite.id || JSON.stringify(current.avatar) !== originalAvatar) {
				throw new Error("套组或头像已发生变化，请关闭后重新编辑。");
			}
		};
		try {
			await openAvatarCropDialog({
				src: source,
				initialCrop: crop,
				signal: lifetime.signal,
				onSave: async (result: AvatarCropResult) => {
					assertCurrent();
					let displaySrc = result.dataUrl;
					let avatar: PetSuiteAvatar | undefined;
					const avatarGalleryItems: PetGalleryItem[] = [];
					if (appDataAssetStoreDriver) {
						const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
						const payload = await readPetImageDataUrl(result.dataUrl);
						if (!payload) throw new Error("无法生成头像，请重试。");
						assertCurrent();
						const asset = await installUploadedAppDataAsset(appDataAssetStoreDriver, {
							assetId: `user:upload/avatar-${nonce}`,
							...payload,
							originalName: "avatar.png",
						});
						if (!asset) throw new Error("头像保存失败，请重试。");
						displaySrc = asset.src;
						avatarGalleryItems.push({
							id: asset.assetId,
							assetRef: { type: 'user', assetId: asset.assetId },
							assetId: asset.assetId,
							name: 'Avatar', originalImageName: 'avatar.png', userImageName: '', src: asset.src,
						});
						let persistedSourceRef = sourceRef;
						if (!persistedSourceRef) {
							const sourcePayload = await readPetImageDataUrl(source);
							if (!sourcePayload) throw new Error("默认人设图引用不可用，请重试。");
							const sourceAsset = await installUploadedAppDataAsset(appDataAssetStoreDriver, {
								assetId: `user:upload/avatar-source-${nonce}`,
								...sourcePayload,
								originalName: "avatar-source.png",
							});
							if (!sourceAsset) throw new Error("默认人设图保存失败，请重试。");
							persistedSourceRef = { type: "user", assetId: sourceAsset.assetId };
							avatarGalleryItems.push({
								id: sourceAsset.assetId,
								assetRef: { type: 'user', assetId: sourceAsset.assetId },
								assetId: sourceAsset.assetId,
								name: 'Avatar source', originalImageName: 'avatar-source.png', userImageName: '', src: sourceAsset.src,
							});
						}
						avatar = {
							schemaVersion: 1,
							assetRef: { type: "user", assetId: asset.assetId },
							source: { assetRef: persistedSourceRef, crop: result.crop },
						};
					}
					assertCurrent();
					const outcome = await applyLocalPreferenceUpdate(() => {
						assertCurrent();
						return appDataAssetStoreDriver
							? preferencesService.setActiveSuiteAvatar(avatar, avatarGalleryItems)
							: preferencesService.setActiveSuitePersona(createPetAiPersonaFromTraitsDraft(
								{ ...traitsDraft, avatarSrc: displaySrc },
								getPreferences().aiPersona ?? createEmptyPetAiPersona(),
							));
					});
					if (outcome.status !== "committed" && outcome.status !== "unchanged") {
						throw new Error("头像保存失败，请重试。");
					}
					// The crop installed new upload assets after this window built
					// its registry snapshot; suite avatars resolve through the
					// registry, so merge them now or a later full re-render (suite
					// switch, console re-open) falls back to the empty avatar state.
					const refreshDriver = resolveInstalledAssetRegistryRefreshDriver(appDataAssetStoreDriver);
					if (installedAssetRegistry && refreshDriver) {
						await refreshInstalledAssetRegistry(installedAssetRegistry, refreshDriver).catch(() => 0);
					}
					if (lifetime.signal.aborted) return;
					traitsDraft = { ...traitsDraft, avatarSrc: displaySrc };
					setTraitsDraft(traitsDraft);
					syncTraitsPanel();
				},
			});
		} finally {
			avatarDialogOpen = false;
		}
	};
	avatarEdit?.addEventListener("click", () => {
		const suite = getActiveSuite();
		let source = "";
		try {
			source = resolveAssetForSlot(appearanceConfig, "idle").src;
		} catch {
			// The dialog reports a missing source without substituting another pet.
		}
		const builtInSource = Object.values(BUILT_IN_ASSET_REGISTRY).find((entry) => entry.src === source);
		const sourceRef = suite?.appearanceRefs.idle
			?? (builtInSource ? { type: "system" as const, assetId: builtInSource.assetId } : undefined);
		const savedSource = suite?.avatar?.source;
		const crop = sourceRef && savedSource?.assetRef.type === sourceRef.type
			&& savedSource.assetRef.assetId === sourceRef.assetId ? savedSource.crop : undefined;
		void editAvatar(source, sourceRef, crop);
	});
	avatarReset.addEventListener("click", () => {
		avatarStatus.textContent = "";
		if (appDataAssetStoreDriver) {
			void applyLocalPreferenceUpdate(() => preferencesService.setActiveSuiteAvatar(undefined)).then((outcome) => {
				if (outcome.status === "committed" || outcome.status === "unchanged") {
					traitsDraft = { ...traitsDraft, avatarSrc: "" };
					setTraitsDraft(traitsDraft);
					syncTraitsPanel();
				}
			});
		} else {
			commitTraitsDraft({ ...traitsDraft, avatarSrc: "" });
		}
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
		lifetime.abort();
		idleAnimationDriver?.detach();
		if (resizeObserver) {
			resizeObserver.disconnect();
		} else {
			window.removeEventListener("resize", syncReadValueClamp);
		}
	};
}
