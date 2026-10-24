import { createEmptyPetAiPersona } from "../ai/pet-ai-persona";
import type { PetPreferences } from "../state/pet-preferences";
import type { PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import {
	createPetAiPersonaFromTraitsDraft,
	createPetTraitsDraftFromPersona,
	formatPetTraitsReadValue,
	getPetTraitsFieldPresentation,
	parseExampleLines,
	renderTraitsExampleLinesBody,
	resolvePetTraitsDisplayAvatarSrc,
	resolvePetTraitsDisplayName,
	validatePetTraitsDraft,
	type PetTraitsDraft,
	type PetTraitsDraftField,
	type PetTraitsEditableField,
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
	let activeField: PetTraitsEditableField | null = null;
	let pendingField: PetTraitsEditableField | null = null;
	let hasInvalidDraft = false;
	let hasSaveFailure = false;
	let isSavingTraits = false;
	let traitsSaveSequence = 0;
	let isComposingTraitsText = false;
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
	const shortDescriptionInput = root.querySelector<HTMLTextAreaElement>(
		'[data-traits-setting="shortDescription"]',
	);
	const coreTraitsInput = root.querySelector<HTMLTextAreaElement>(
		'[data-traits-setting="coreTraits"]',
	);
	const relationshipInput = root.querySelector<HTMLTextAreaElement>(
		'[data-traits-setting="relationshipToUser"]',
	);
	const toneInput = root.querySelector<HTMLTextAreaElement>(
		'[data-traits-setting="tone"]',
	);
	const exampleLinesInput = root.querySelector<HTMLTextAreaElement>(
		'[data-traits-setting="exampleLines"]',
	);
	const memorySummaryInput = root.querySelector<HTMLTextAreaElement>(
		'[data-traits-setting="memorySummary"]',
	);
	const traitsInspector = root.querySelector<HTMLElement>(
		"[data-traits-inspector]",
	);
	const traitsFields = root.querySelector<HTMLElement>("[data-traits-fields]");
	const saveStatus = root.querySelector<HTMLElement>("[data-traits-save-status]");

	if (
		!nameInput ||
		!avatarReset ||
		!avatarEdit ||
		!avatarStatus ||
		!avatarControls ||
		!shortDescriptionInput ||
		!coreTraitsInput ||
		!relationshipInput ||
		!toneInput ||
		!exampleLinesInput ||
		!memorySummaryInput ||
		!traitsInspector ||
		!traitsFields ||
		!saveStatus
	) {
		throw new Error("Console pet traits controls failed to mount");
	}

	const inputByField = new Map<
		PetTraitsEditableField,
		HTMLInputElement | HTMLTextAreaElement
	>([
		["name", nameInput],
		["shortDescription", shortDescriptionInput],
		["coreTraits", coreTraitsInput],
		["relationshipToUser", relationshipInput],
		["tone", toneInput],
		["exampleLines", exampleLinesInput],
		["memorySummary", memorySummaryInput],
	]);

	for (const field of inputByField.keys()) {
		if (
			!root.querySelector(`[data-traits-field-row="${field}"]`) ||
			!root.querySelector(`[data-traits-field-read="${field}"]`) ||
			!root.querySelector(`[data-traits-field-editor="${field}"]`)
		) {
			throw new Error(`Console pet traits field failed to mount: ${field}`);
		}
	}

	const setSaveStatus = (
		state: "idle" | "saving" | "saved" | "invalid" | "error",
		text = "",
	): void => {
		saveStatus.dataset.state = state;
		saveStatus.textContent = text;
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


	// 读态折叠区展示逐条列表；编辑态的 textarea 由草稿与输入处理器负责，这里不回写。
	const syncTraitsExampleLines = (): void => {
		const exampleLineCount = parseExampleLines(traitsDraft.exampleLines).length;

		root.querySelectorAll<HTMLElement>("[data-traits-example-lines]").forEach((body) => {
			body.innerHTML = renderTraitsExampleLinesBody(traitsDraft);
		});
		root.querySelectorAll<HTMLElement>("[data-traits-example-lines-meta]").forEach((meta) => {
			meta.textContent = `${exampleLineCount > 0 ? `${exampleLineCount} 条` : "无"} · 可编辑`;
		});
	};

	const syncTraitsPanel = (): void => {
		const avatarPreviews = root.querySelectorAll<HTMLImageElement>(
			"[data-traits-avatar-preview]",
		);
		const avatarPreviewBlank = root.querySelector<HTMLElement>(
			"[data-traits-avatar-preview-blank]",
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

		if (avatarPreviewBlank) {
			avatarPreviewBlank.hidden = hasAvatarSrc;
		}

		const readValues: { field: PetTraitsEditableField; value: string }[] = [
			{ field: "name", value: traitsDraft.name },
			{ field: "shortDescription", value: traitsDraft.shortDescription },
			{ field: "coreTraits", value: traitsDraft.coreTraits },
			{ field: "relationshipToUser", value: traitsDraft.relationshipToUser },
			{ field: "tone", value: traitsDraft.tone },
			{ field: "memorySummary", value: traitsDraft.memorySummary },
		];

		for (const { field, value } of readValues) {
			const element = root.querySelector<HTMLElement>(
				`[data-traits-read-value="${field}"]`,
			);
			if (!element) continue;
			const presentation = getPetTraitsFieldPresentation(field);
			element.textContent = formatPetTraitsReadValue(value, presentation.emptyLabel);
			element.classList.toggle(
				"pet-console-traits-read__value--empty",
				value.trim().length === 0,
			);
		}

		syncTraitsExampleLines();
		syncReadValueClamp();
	};

	const fieldInputs: {
		field: PetTraitsDraftField;
		input: HTMLInputElement | HTMLTextAreaElement;
	}[] = [
		{ field: "shortDescription", input: shortDescriptionInput },
		{ field: "coreTraits", input: coreTraitsInput },
		{ field: "relationshipToUser", input: relationshipInput },
		{ field: "tone", input: toneInput },
		{ field: "exampleLines", input: exampleLinesInput },
		{ field: "memorySummary", input: memorySummaryInput },
	];
	const fieldErrorElements = new Map<PetTraitsDraftField, HTMLElement>();
	for (const { field } of fieldInputs) {
		const element = root.querySelector<HTMLElement>(
			`[data-traits-field-error="${field}"]`,
		);
		if (element) {
			fieldErrorElements.set(field, element);
		}
	}

	const setFieldErrors = (
		errors: { field: PetTraitsDraftField; message: string }[],
	): void => {
		const messages = new Map(errors.map((error) => [error.field, error.message]));
		for (const [field, element] of fieldErrorElements) {
			const message = messages.get(field);
			element.textContent = message ?? "";
			element.hidden = !message;
		}
	};

	const readDraftFromControls = (): PetTraitsDraft => ({
		name: nameInput.value,
		avatarSrc: traitsDraft.avatarSrc,
		shortDescription: shortDescriptionInput.value,
		coreTraits: coreTraitsInput.value,
		relationshipToUser: relationshipInput.value,
		tone: toneInput.value,
		exampleLines: exampleLinesInput.value,
		memorySummary: memorySummaryInput.value,
	});

	const syncEditorSize = (input: HTMLInputElement | HTMLTextAreaElement): void => {
		if (!(input instanceof HTMLTextAreaElement)) return;
		input.style.height = "auto";
		if (input.scrollHeight > 0) {
			input.style.height = `${Math.min(input.scrollHeight + 2, 240)}px`;
		}
	};

	const syncActiveField = (): void => {
		traitsInspector.dataset.traitsActiveField = activeField ?? "";
		for (const [field, input] of inputByField) {
			const editing = activeField === field;
			const row = root.querySelector<HTMLElement>(
				`[data-traits-field-row="${field}"]`,
			);
			const read = root.querySelector<HTMLElement>(
				`[data-traits-field-read="${field}"]`,
			);
			const editor = root.querySelector<HTMLElement>(
				`[data-traits-field-editor="${field}"]`,
			);
			if (row) row.dataset.traitsEditing = editing ? "true" : "false";
			if (read) read.hidden = editing;
			if (editor) editor.hidden = !editing;
			input.disabled = !editing;
			root
				.querySelectorAll<HTMLButtonElement>(`[data-traits-edit-field="${field}"]`)
				.forEach((trigger) => trigger.setAttribute("aria-expanded", String(editing)));
		}

		if (activeField === "exampleLines") {
			const disclosure = root.querySelector<HTMLDetailsElement>(
				"[data-traits-examples-disclosure]",
			);
			if (disclosure) disclosure.open = true;
		}
	};

	const focusField = (field: PetTraitsEditableField): void => {
		const input = inputByField.get(field);
		if (!input) return;
		const focus = (): void => {
			if (activeField !== field || lifetime.signal.aborted) return;
			input.scrollIntoView?.({ block: "nearest", inline: "nearest" });
			input.focus({ preventScroll: true });
			if (input instanceof HTMLInputElement) {
				input.setSelectionRange(input.value.length, input.value.length);
			}
			syncEditorSize(input);
		};
		if (typeof window.requestAnimationFrame === "function") {
			window.requestAnimationFrame(focus);
		} else {
			focus();
		}
	};

	const canLeaveActiveField = (): boolean =>
		!activeField || (!hasInvalidDraft && !hasSaveFailure && !isSavingTraits);

	const showDraftBlockedFeedback = (): void => {
		toastController.show({
			title: isSavingTraits ? "正在保存" : "修改尚未保存",
			message: isSavingTraits
				? "当前字段保存完成后即可继续。"
				: hasInvalidDraft
					? "请先修正当前字段，或按 Escape 放弃未保存修改。"
					: "保存失败，当前草稿仍保留。请重试，或按 Escape 放弃修改。",
			tone: "neutral",
		});
	};

	const finishActiveField = (restoreFocus = true): void => {
		if (!activeField) return;
		if (!canLeaveActiveField()) {
			showDraftBlockedFeedback();
			focusField(activeField);
			return;
		}
		const finishedField = activeField;
		activeField = null;
		pendingField = null;
		const input = inputByField.get(finishedField);
		if (input instanceof HTMLTextAreaElement) input.style.height = "";
		syncActiveField();
		if (restoreFocus) {
			root
				.querySelector<HTMLButtonElement>(
					`[data-traits-edit-field="${finishedField}"]`,
				)
				?.focus({ preventScroll: true });
		}
	};

	const requestEditField = (field: PetTraitsEditableField): void => {
		if (activeField === field) {
			focusField(field);
			return;
		}
		if (activeField && isSavingTraits && !hasInvalidDraft && !hasSaveFailure) {
			pendingField = field;
			return;
		}
		if (activeField && !canLeaveActiveField()) {
			showDraftBlockedFeedback();
			focusField(activeField);
			return;
		}
		activeField = field;
		pendingField = null;
		hasInvalidDraft = false;
		hasSaveFailure = false;
		setFieldErrors([]);
		setSaveStatus("idle");
		syncActiveField();
		focusField(field);
	};

	const commitTraitsDraft = (nextTraitsDraft: PetTraitsDraft): void => {
		const sequence = ++traitsSaveSequence;
		isSavingTraits = true;
		hasSaveFailure = false;
		setSaveStatus("saving", "保存中…");
		void applyLocalPreferenceUpdate(() =>
			preferencesService.setActiveSuitePersona(
				createPetAiPersonaFromTraitsDraft(
					nextTraitsDraft,
					getPreferences().aiPersona ?? createEmptyPetAiPersona(),
				),
			),
		).then((outcome) => {
			if (sequence !== traitsSaveSequence || lifetime.signal.aborted) return;
			isSavingTraits = false;
			const saved =
				outcome.status === "committed" || outcome.status === "unchanged";
			if (!saved) {
				hasSaveFailure = true;
				pendingField = null;
				setSaveStatus(
					"error",
					activeField ? "保存失败，草稿已保留" : "保存失败",
				);
				return;
			}

			const nextPersona = outcome.snapshot.aiPersona ?? createEmptyPetAiPersona();
			traitsDraft = createPetTraitsDraftFromPersona(nextPersona);
			setTraitsDraft(traitsDraft);
			syncTraitsPanel();
			if (hasInvalidDraft) {
				setSaveStatus("invalid", "有未保存修改");
				return;
			}
			setSaveStatus("saved", "已保存");
			if (pendingField) {
				const nextField = pendingField;
				pendingField = null;
				requestEditField(nextField);
			}
		}).catch(() => {
			if (sequence !== traitsSaveSequence || lifetime.signal.aborted) return;
			isSavingTraits = false;
			hasSaveFailure = true;
			pendingField = null;
			setSaveStatus(
				"error",
				activeField ? "保存失败，草稿已保留" : "保存失败",
			);
		});
	};

	const syncTraitsDraftFromControls = (): void => {
		avatarStatus.textContent = "";
		const nextTraitsDraft = readDraftFromControls();
		const errors = validatePetTraitsDraft(nextTraitsDraft);
		setFieldErrors(errors);

		if (errors.length > 0) {
			hasInvalidDraft = true;
			pendingField = null;
			setSaveStatus("invalid", "有未保存修改");
			return;
		}

		hasInvalidDraft = false;
		commitTraitsDraft(nextTraitsDraft);
	};

	const discardActiveDraft = (): void => {
		if (!activeField) return;
		pendingField = null;
		if (isSavingTraits) {
			showDraftBlockedFeedback();
			return;
		}
		if (!hasInvalidDraft && !hasSaveFailure) {
			finishActiveField();
			return;
		}
		const discardedField = activeField;
		const input = inputByField.get(discardedField);
		if (input) {
			input.value = traitsDraft[discardedField];
			if (input instanceof HTMLTextAreaElement) input.style.height = "";
		}
		activeField = null;
		hasInvalidDraft = false;
		hasSaveFailure = false;
		setFieldErrors([]);
		setSaveStatus("idle");
		syncTraitsPanel();
		syncActiveField();
		root
			.querySelector<HTMLButtonElement>(
				`[data-traits-edit-field="${discardedField}"]`,
			)
			?.focus({ preventScroll: true });
	};

	const handleTraitsTextInput = (event: Event): void => {
		const input = event.currentTarget as HTMLInputElement | HTMLTextAreaElement;
		syncEditorSize(input);
		if ((event as InputEvent).isComposing || isComposingTraitsText) return;
		syncTraitsDraftFromControls();
	};

	for (const [field, input] of inputByField) {
		input.addEventListener("input", handleTraitsTextInput);
		input.addEventListener("compositionstart", () => {
			isComposingTraitsText = true;
		});
		input.addEventListener("compositionend", () => {
			isComposingTraitsText = false;
			syncTraitsDraftFromControls();
		});
		input.addEventListener("keydown", (event) => {
			const keyboardEvent = event as KeyboardEvent;
			if (keyboardEvent.key === "Escape") {
				keyboardEvent.preventDefault();
				discardActiveDraft();
				return;
			}
			if (isComposingTraitsText || keyboardEvent.key !== "Enter") return;
			if (field === "name" || keyboardEvent.metaKey || keyboardEvent.ctrlKey) {
				keyboardEvent.preventDefault();
				finishActiveField();
			}
		});
		input.addEventListener("focusout", (event) => {
			if (activeField !== field) return;
			const row = root.querySelector<HTMLElement>(
				`[data-traits-field-row="${field}"]`,
			);
			const nextTarget = (event as FocusEvent).relatedTarget;
			if (nextTarget instanceof Node && row?.contains(nextTarget)) return;
			if (canLeaveActiveField()) finishActiveField(false);
		});
	}

	root.addEventListener("click", (event) => {
		if (!(event.target instanceof Element)) return;
		const trigger = event.target.closest<HTMLButtonElement>(
			"[data-traits-edit-field]",
		);
		if (!trigger) return;
		const field = trigger.dataset.traitsEditField;
		if (field && inputByField.has(field as PetTraitsEditableField)) {
			requestEditField(field as PetTraitsEditableField);
		}
	}, { signal: lifetime.signal });

	root.addEventListener("click", (event) => {
		if (!(event.target instanceof Element)) return;
		if (
			activeField === "exampleLines" &&
			event.target.closest("[data-traits-examples-disclosure] > summary")
		) {
			event.preventDefault();
			event.stopImmediatePropagation();
			return;
		}
		const navigation = event.target.closest(
			"[data-console-nav], [data-console-current-suite]",
		);
		if (!navigation || canLeaveActiveField()) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		showDraftBlockedFeedback();
		if (activeField) focusField(activeField);
	}, { capture: true, signal: lifetime.signal });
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
	syncTraitsPanel();
	syncActiveField();
	syncReadValueClamp();

	return () => {
		lifetime.abort();
		if (resizeObserver) {
			resizeObserver.disconnect();
		} else {
			window.removeEventListener("resize", syncReadValueClamp);
		}
	};
}
