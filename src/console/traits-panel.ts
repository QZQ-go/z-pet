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
import type { AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import { installUploadedAppDataAsset } from "../asset-store/pet-app-data-asset-store";
import { readPetImageDataUrl } from "../asset-store/pet-image-data-url";
import { resolveAssetForSlot, type PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { PetSuiteAvatar } from "../state/pet-preferences";
import { BUILT_IN_ASSET_REGISTRY, type InstalledAssetRegistry } from "../asset-store/pet-asset-registry";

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
	appearanceConfig?: PetAppearanceConfig;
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
	installedAssetRegistry = {},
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
	const avatarUseIdle = root.querySelector<HTMLButtonElement>("[data-traits-avatar-use-idle]");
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

	const decodeImage = (src: string): Promise<HTMLImageElement> => new Promise((resolve, reject) => {
		const image = new Image();
		image.addEventListener("load", () => resolve(image), { once: true });
		image.addEventListener("error", () => reject(new Error("Failed to decode avatar image")), { once: true });
		image.src = src;
	});

	const createAvatarDialog = (src: string, initialCrop?: PetSuiteAvatar["source"]): Promise<{ dataUrl: string; crop: NonNullable<PetSuiteAvatar["source"]>["crop"] } | null> => {
		return new Promise((resolve) => {
			const modal = document.createElement("div");
			modal.className = "pet-console-avatar-crop-modal";
			modal.innerHTML = `<div class="pet-console-avatar-crop-dialog" role="dialog" aria-modal="true" aria-labelledby="pet-avatar-crop-title"><header><div><p>头像</p><h2 id="pet-avatar-crop-title">裁切头像</h2></div><button type="button" data-avatar-crop-cancel aria-label="关闭">×</button></header><div class="pet-console-avatar-crop-body"><div class="pet-console-avatar-crop-preview"><canvas data-avatar-crop-canvas width="256" height="256" tabindex="0" aria-label="头像裁切区域"></canvas></div><label>缩放<input type="range" min="1" max="3" step="0.01" value="1" data-avatar-crop-zoom /></label><button type="button" data-avatar-crop-reset>重置裁切</button></div><footer><button type="button" data-avatar-crop-cancel>取消</button><button type="button" data-avatar-crop-save>保存头像</button></footer></div>`;
		document.body.append(modal);
		const dialog = modal.querySelector<HTMLElement>(".pet-console-avatar-crop-dialog")!;
		const canvas = modal.querySelector<HTMLCanvasElement>("canvas")!;
		const zoomInput = modal.querySelector<HTMLInputElement>("[data-avatar-crop-zoom]")!;
		const imagePromise = decodeImage(src);
		let image: HTMLImageElement | null = null;
		let crop = initialCrop?.crop ?? { x: 0, y: 0, width: 1, height: 1 };
		let zoom = 1;
		let dragStart: { x: number; y: number; crop: typeof crop } | null = null;
		const draw = (): void => {
			if (!image) return;
			const context = canvas.getContext("2d"); if (!context) return;
			const side = Math.min(image.naturalWidth, image.naturalHeight) / zoom;
			const sx = Math.max(0, Math.min(image.naturalWidth - side, (crop.x * image.naturalWidth) + (crop.width * image.naturalWidth - side) / 2));
			const sy = Math.max(0, Math.min(image.naturalHeight - side, (crop.y * image.naturalHeight) + (crop.height * image.naturalHeight - side) / 2));
			context.clearRect(0, 0, 256, 256); context.drawImage(image, sx, sy, side, side, 0, 0, 256, 256);
			crop = { x: sx / image.naturalWidth, y: sy / image.naturalHeight, width: side / image.naturalWidth, height: side / image.naturalHeight };
		};
		const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const close = (value: { dataUrl: string; crop: NonNullable<PetSuiteAvatar["source"]>["crop"] } | null): void => {
			modal.remove();
			if (previouslyFocused?.isConnected) previouslyFocused.focus();
			resolve(value);
		};
		modal.querySelectorAll("[data-avatar-crop-cancel]").forEach((button) => button.addEventListener("click", () => close(null)));
		modal.addEventListener("keydown", (event) => {
			if (event.key === "Escape") {
				event.preventDefault();
				close(null);
			}
		});
		zoomInput.addEventListener("input", () => { zoom = Number(zoomInput.value); draw(); });
		const reset = (): void => {
			zoom = 1;
			zoomInput.value = "1";
			crop = { x: 0, y: 0, width: 1, height: 1 };
			draw();
		};
		modal.querySelector("[data-avatar-crop-reset]")?.addEventListener("click", reset);
		canvas.addEventListener("pointerdown", (event) => {
			if (!image) return;
			canvas.setPointerCapture(event.pointerId);
			dragStart = { x: event.clientX, y: event.clientY, crop: { ...crop } };
		});
		canvas.addEventListener("pointermove", (event) => {
			if (!image || !dragStart) return;
			const side = Math.min(image.naturalWidth, image.naturalHeight) / zoom;
			const rect = canvas.getBoundingClientRect();
			const dx = ((event.clientX - dragStart.x) / Math.max(1, rect.width)) * side / image.naturalWidth;
			const dy = ((event.clientY - dragStart.y) / Math.max(1, rect.height)) * side / image.naturalHeight;
			crop = {
				...dragStart.crop,
				x: Math.max(0, Math.min(1 - dragStart.crop.width, dragStart.crop.x - dx)),
				y: Math.max(0, Math.min(1 - dragStart.crop.height, dragStart.crop.y - dy)),
			};
			draw();
		});
		canvas.addEventListener("pointerup", () => { dragStart = null; });
		canvas.addEventListener("pointercancel", () => { dragStart = null; });
		canvas.addEventListener("keydown", (event) => {
			if (!image || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
			event.preventDefault();
			const step = 0.01;
			const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
			const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
			crop = { ...crop, x: Math.max(0, Math.min(1 - crop.width, crop.x + dx)), y: Math.max(0, Math.min(1 - crop.height, crop.y + dy)) };
			draw();
		});
		modal.querySelector("[data-avatar-crop-save]")?.addEventListener("click", () => {
			if (!image) return;
			const output = document.createElement("canvas"); output.width = 256; output.height = 256;
			output.getContext("2d")?.drawImage(canvas, 0, 0);
			const dataUrl = output.toDataURL("image/png");
			void readPetImageDataUrl(dataUrl).then((payload) => payload && close({ dataUrl, crop: { ...crop } }));
		});
		void imagePromise.then((decoded) => { image = decoded; draw(); }).catch(() => close(null));
		(dialog.querySelector("[data-avatar-crop-cancel]") as HTMLElement)?.focus();
		});
	};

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
			avatarEdit,
			avatarUseIdle,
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
	avatarInput.addEventListener("change", () => {
		void (async () => {
			const file = avatarInput.files?.[0];

			if (!file) {
				return;
			}

			try {
				const sourceSrc = await readFileAsDataUrl(file);
				const sourceImage = await decodeImage(sourceSrc);
				if (!sourceImage.naturalWidth || !sourceImage.naturalHeight) {
					throw new Error("avatar dimensions invalid");
				}
				if (!appDataAssetStoreDriver) {
					if (sourceImage.naturalWidth !== sourceImage.naturalHeight) {
						avatarStatus.textContent = "头像必须是方形图片。";
						return;
					}
					avatarStatus.textContent = "";
					commitTraitsDraft({ ...traitsDraft, avatarSrc: sourceSrc });
					return;
				}
				const cropped = await createAvatarDialog(sourceSrc);
				if (!cropped) return;
				const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
				const sourcePayload = await readPetImageDataUrl(sourceSrc);
				const outputPayload = await readPetImageDataUrl(cropped.dataUrl);
				if (!sourcePayload || !outputPayload) throw new Error("avatar payload invalid");
				const sourceAsset = await installUploadedAppDataAsset(appDataAssetStoreDriver, {
					assetId: `user:upload/avatar-source-${nonce}`,
					...sourcePayload,
					originalName: file.name,
				});
				const outputAsset = await installUploadedAppDataAsset(appDataAssetStoreDriver, {
					assetId: `user:upload/avatar-${nonce}`,
					...outputPayload,
					originalName: "avatar.png",
				});
				if (!sourceAsset || !outputAsset) throw new Error("avatar install failed");
				const outcome = await applyLocalPreferenceUpdate(() => preferencesService.setActiveSuiteAvatar({
					schemaVersion: 1,
					assetRef: { type: "user", assetId: outputAsset.assetId },
					source: { assetRef: { type: "user", assetId: sourceAsset.assetId }, crop: cropped.crop },
				}));
				if (outcome.status === "committed" || outcome.status === "unchanged") {
					traitsDraft = { ...traitsDraft, avatarSrc: outputAsset.src };
					setTraitsDraft(traitsDraft);
					syncTraitsPanel();
				}
				avatarStatus.textContent = "";
			} catch {
				avatarStatus.textContent = "头像读取或保存失败，请换一张图片后重试。";
			} finally {
				avatarInput.value = "";
			}
		})();
	});
	avatarUseIdle?.addEventListener("click", () => {
		void (async () => {
			const idleSrc = appearanceConfig ? resolveAssetForSlot(appearanceConfig, "idle").src : "";
			if (!idleSrc) {
				avatarStatus.textContent = "当前套组没有可用的人设图。";
				return;
			}
			try {
				const cropped = await createAvatarDialog(idleSrc);
				if (!cropped) return;
				if (!appDataAssetStoreDriver) {
					commitTraitsDraft({ ...traitsDraft, avatarSrc: cropped.dataUrl });
					return;
				}
				const outputPayload = await readPetImageDataUrl(cropped.dataUrl);
				if (!outputPayload) throw new Error("avatar payload invalid");
				const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
				const outputAsset = await installUploadedAppDataAsset(appDataAssetStoreDriver, {
					assetId: `user:upload/avatar-${nonce}`,
					...outputPayload,
					originalName: "avatar.png",
				});
				if (!outputAsset) throw new Error("avatar install failed");
				const currentPreferences = getPreferences();
				const activeSuite = currentPreferences.suiteLibrary.suites.find((suite) => suite.id === currentPreferences.suiteLibrary.activeSuiteId);
				let sourceRef = activeSuite?.appearanceRefs.idle;
				if (!sourceRef) {
					const sourcePayload = await readPetImageDataUrl(idleSrc);
					if (!sourcePayload) throw new Error("idle source payload invalid");
					const sourceAsset = await installUploadedAppDataAsset(appDataAssetStoreDriver, {
						assetId: `user:upload/avatar-source-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
						...sourcePayload,
						originalName: "idle-source.png",
					});
					if (!sourceAsset) throw new Error("idle source install failed");
					sourceRef = { type: "user", assetId: sourceAsset.assetId };
				}
				const outcome = await applyLocalPreferenceUpdate(() => preferencesService.setActiveSuiteAvatar({
					schemaVersion: 1,
					assetRef: { type: "user", assetId: outputAsset.assetId },
					source: { assetRef: { ...sourceRef }, crop: cropped.crop },
				}));
				if (outcome.status === "committed" || outcome.status === "unchanged") {
					traitsDraft = { ...traitsDraft, avatarSrc: outputAsset.src };
					setTraitsDraft(traitsDraft);
					syncTraitsPanel();
				}
			} catch {
				avatarStatus.textContent = "人设图读取或保存失败，请先设置有效的人设图。";
			}
		})();
	});
	avatarEdit?.addEventListener("click", () => {
		void (async () => {
			const preferences = getPreferences();
			const activeSuite = preferences.suiteLibrary.suites.find(
				(suite) => suite.id === preferences.suiteLibrary.activeSuiteId,
			);
			const existingSource = activeSuite?.avatar?.source;
			const sourceRef = existingSource?.assetRef;
			const sourceSrc = sourceRef
				? (sourceRef.type === "system"
					? BUILT_IN_ASSET_REGISTRY[sourceRef.assetId]?.src
					: installedAssetRegistry[sourceRef.assetId]?.src)
				: traitsDraft.avatarSrc;
			if (!sourceSrc) {
				avatarStatus.textContent = "头像来源不可用，请重新选择人设图或上传图片。";
				return;
			}
			try {
				const cropped = await createAvatarDialog(sourceSrc, existingSource);
				if (!cropped) return;
				if (!appDataAssetStoreDriver) {
					commitTraitsDraft({ ...traitsDraft, avatarSrc: cropped.dataUrl });
					return;
				}
				const outputPayload = await readPetImageDataUrl(cropped.dataUrl);
				if (!outputPayload) throw new Error("avatar payload invalid");
				const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
				const outputAsset = await installUploadedAppDataAsset(appDataAssetStoreDriver, {
					assetId: `user:upload/avatar-${nonce}`,
					...outputPayload,
					originalName: "avatar.png",
				});
				if (!outputAsset) throw new Error("avatar install failed");
				let persistedSourceRef = sourceRef;
				if (!persistedSourceRef || !sourceSrc) {
					const sourcePayload = await readPetImageDataUrl(sourceSrc);
					if (!sourcePayload) throw new Error("avatar source payload invalid");
					const sourceAsset = await installUploadedAppDataAsset(appDataAssetStoreDriver, {
						assetId: `user:upload/avatar-source-${nonce}`,
						...sourcePayload,
						originalName: "avatar-source.png",
					});
					if (!sourceAsset) throw new Error("avatar source install failed");
					persistedSourceRef = { type: "user", assetId: sourceAsset.assetId };
				}
				const outcome = await applyLocalPreferenceUpdate(() => preferencesService.setActiveSuiteAvatar({
					schemaVersion: 1,
					assetRef: { type: "user", assetId: outputAsset.assetId },
					source: { assetRef: persistedSourceRef!, crop: cropped.crop },
				}));
				if (outcome.status === "committed" || outcome.status === "unchanged") {
					traitsDraft = { ...traitsDraft, avatarSrc: outputAsset.src };
					setTraitsDraft(traitsDraft);
					syncTraitsPanel();
				}
				avatarStatus.textContent = "";
			} catch {
				avatarStatus.textContent = "头像读取或保存失败，请换一个来源后重试。";
			}
		})();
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
		if (resizeObserver) {
			resizeObserver.disconnect();
		} else {
			window.removeEventListener("resize", syncReadValueClamp);
		}
	};
}
