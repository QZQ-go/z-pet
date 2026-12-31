import { expect } from "vitest";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import { sanitizePetPreferences, type PetPreferences, type PetPreferencesInput } from "../state/pet-preferences";
import { createEditablePetPreferences } from "../state/editable-pet-test-fixture";
import { createPetPreferencesSaveCandidate } from "../state/pet-preferences-storage";
import { getActiveSuite } from "../state/pet-preferences-service-state";
import { seedSandboxPreferences } from "../pet-app/test-helpers";
import { ACTION_WORKFLOW_NAVIGATE_EVENT } from "../action-authoring/pet-action-workflow-events";

export function createStorageStub(): Storage {
	const map = new Map<string, string>();

	return {
		get length() {
			return map.size;
		},
		clear() {
			map.clear();
		},
		getItem(key: string) {
			return map.get(key) ?? null;
		},
		key(index: number) {
			return Array.from(map.keys())[index] ?? null;
		},
		removeItem(key: string) {
			map.delete(key);
		},
		setItem(key: string, value: string) {
			map.set(key, value);
		},
	};
}

/** Seed an independent editable pet, including its own gallery and action projections. */
export async function seedEditableSuitePreferences(
	storage: Storage,
	overrides: Partial<PetPreferencesInput> = {},
): Promise<void> {
	const base = createEditablePetPreferences({
		galleryItems: overrides.galleryItems ?? [],
		...(overrides.appearanceSources?.idle ? { clips: undefined } : {}),
	});
	const appearanceRefs = { ...base.appearanceRefs };
	// Raw image fixtures model a saved slot without a competing bundled asset reference.
	for (const slot of Object.keys(overrides.appearanceSources ?? {}) as (keyof typeof appearanceRefs)[]) {
		delete appearanceRefs[slot];
	}
	const candidate = createPetPreferencesSaveCandidate({ ...base, appearanceRefs, ...overrides }, base);
	await seedSandboxPreferences(storage, sanitizePetPreferences(candidate));
}

export function createTestAppearance() {
	return createDefaultPetAppearanceConfig({
		idle: "/idle.webp",
		working: "/working.webp",
		"free-activity": "/rest-phone.webp",
		"feedback-head-pat": "/feedback-head-pat.webp",
		"feedback-shy": "/feedback-shy.webp",
		"feedback-phone-call": "/feedback-phone-call.webp",
	});
}

export function expectDefaultSuiteRestPhoneSource(
	preferences: PetPreferences,
): void {
	expect(preferences.appearanceSources["free-activity"]).toBe(
		"/src/assets/pet-xiaoz-idle.webp",
	);
	expect(getActiveSuite(preferences).appearanceSources["free-activity"]).toBe(
		"/src/assets/pet-xiaoz-idle.webp",
	);
}

/** 恢复默认后：slot 覆盖被移除，渲染时由默认 appearanceRef 解析回系统素材。 */
export function expectRestPhoneSlotOverrideCleared(
	preferences: PetPreferences,
): void {
	expect(preferences.appearanceSources["free-activity"]).toBeUndefined();
	expect(
		getActiveSuite(preferences).appearanceSources["free-activity"],
	).toBeUndefined();
}

export function openSuitePanel(root: HTMLElement): void {
	root.querySelector<HTMLElement>('[data-console-nav="suite"]')?.click();
}

export function openGalleryPanel(root: HTMLElement): void {
	root.querySelector<HTMLElement>('[data-console-nav="gallery"]')?.click();
}

export function openAiPanel(root: HTMLElement, page: "models" | "connections" | "advanced" = "connections"): void {
	root.querySelector<HTMLElement>('[data-console-nav="ai"]')?.click();
	root.querySelector<HTMLElement>(`[data-ai-settings-page-open="${page}"]`)?.click();
}

export function openAdvancedPanel(root: HTMLElement): void {
	root.querySelector<HTMLElement>('[data-console-nav="advanced"]')?.click();
}

export function openTraitsPanel(root: HTMLElement): void {
	root.querySelector<HTMLElement>('[data-console-nav="traits"]')?.click();
}

export function openAiSettingsForm(root: HTMLElement): HTMLFormElement {
	openAiProviderSelection(root);
	chooseAiServicePreset(root, "openai");

	const form = root.querySelector<HTMLFormElement>("[data-ai-settings-form]");

	if (!form) {
		throw new Error("Expected AI settings form to mount");
	}

	return form;
}

export function openAiSettingsFormForPreset(
	root: HTMLElement,
	servicePresetId: string,
): HTMLFormElement {
	openAiProviderSelection(root);
	return chooseAiServicePreset(root, servicePresetId);
}

export function openAiProviderSelection(root: HTMLElement): HTMLElement {
	const openButton = root.querySelector<HTMLButtonElement>(
		'[data-ai-settings-form-open="create"]',
	);

	if (!openButton) {
		throw new Error("Expected AI settings form open button to mount");
	}

	openButton.click();

	const chooser = root.querySelector<HTMLElement>("[data-ai-service-preset-chooser]");

	if (!chooser) {
		throw new Error("Expected AI service preset chooser to mount");
	}

	return chooser;
}

export function chooseAiServicePreset(
	root: HTMLElement,
	servicePresetId: string,
): HTMLFormElement {
	const chooseButton = root.querySelector<HTMLButtonElement>(
		`[data-ai-service-preset-choose="${servicePresetId}"]`,
	);

	if (!chooseButton) {
		throw new Error(`Expected ${servicePresetId} service preset action to mount`);
	}

	chooseButton.click();

	const form = root.querySelector<HTMLFormElement>("[data-ai-settings-form]");

	if (!form) {
		throw new Error("Expected AI settings form to mount after choosing a service preset");
	}

	return form;
}

export function openDividerPanel(root: HTMLElement): void {
	openAdvancedPanel(root);
	const openAction = root.querySelector<HTMLButtonElement>("[data-divider-open]");

	if (!openAction) {
		throw new Error("Expected divider calibration action to mount");
	}

	openAction.click();
}

export function openActionEditorAssetsPanel(root: HTMLElement): void {
	root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')?.click();
	root.querySelector<HTMLElement>("[data-action-workflow-blueprint-root]")?.dispatchEvent(
		new CustomEvent(ACTION_WORKFLOW_NAVIGATE_EVENT, {
			bubbles: true,
			detail: { section: "assets" },
		}),
	);
}

export function openActionEditorAdvancedEditor(root: HTMLElement): void {
	root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')?.click();
	root.querySelector<HTMLElement>("[data-action-workflow-blueprint-root]")?.dispatchEvent(
		new CustomEvent(ACTION_WORKFLOW_NAVIGATE_EVENT, {
			bubbles: true,
			detail: { section: "action-editor" },
		}),
	);
}

export function getActionEditorActionCard(
	root: HTMLElement,
	slot: string,
): HTMLElement {
	let card = root.querySelector<HTMLElement>(
		`[data-action-editor-action-card="${slot}"]`,
	);

	if (!card) {
		const currentActionSelect = root.querySelector<HTMLSelectElement>(
			"[data-action-editor-current-action]",
		);

		if (
			currentActionSelect &&
			Array.from(currentActionSelect.options).some(
				(option) => option.value === slot,
			)
		) {
			currentActionSelect.value = slot;
			currentActionSelect.dispatchEvent(new Event("change", { bubbles: true }));
			card = root.querySelector<HTMLElement>(
				`[data-action-editor-action-card="${slot}"]`,
			);
		}
	}

	if (!card) {
		throw new Error(`Expected ${slot} actionEditor card to mount`);
	}

	return card;
}

export function getVisibleActionEditorActionCards(root: HTMLElement): HTMLElement[] {
	return Array.from(
		root.querySelectorAll<HTMLElement>("[data-action-editor-action-card]"),
	).filter((card) => !card.hidden);
}

export function openRestPhoneActionEditorCard(root: HTMLElement): HTMLElement {
	openActionEditorAssetsPanel(root);

	return getActionEditorActionCard(root, "rest-phone");
}

export function openActionEditorCreateGroupForm(
	root: HTMLElement,
): HTMLFormElement {
	root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')?.click();
	const stateSelect = root.querySelector<HTMLSelectElement>(
		"[data-action-workflow-state-select]",
	);
	if (stateSelect) {
		stateSelect.value = "free-activity";
		stateSelect.dispatchEvent(new Event("change", { bubbles: true }));
	}
	root.querySelector<HTMLElement>("[data-action-workflow-blueprint-root]")?.dispatchEvent(
		new CustomEvent(ACTION_WORKFLOW_NAVIGATE_EVENT, {
			bubbles: true,
			detail: { section: "action-create", stateGroupId: "free-activity" },
		}),
	);

	const form = root.querySelector<HTMLFormElement>(
		"[data-action-editor-create-group-form]",
	);

	if (!form) {
		throw new Error("Expected custom action-group form to mount");
	}

	return form;
}

export function expectActionEditorRuntimePreview(
	card: HTMLElement,
	expected: {
		actionEditorPreviewStage: "runtime-action" | "runtime-idle";
		runtimePreview: "action" | "idle";
		appliedActionId: string | null;
		playbackMode: "once" | "loop" | null;
		effectPresets: string;
	},
): HTMLElement {
	const sharedPreviewStage = card.querySelector<HTMLElement>(
		"[data-action-editor-preview-stage]",
	);
	const runtimePreview = card.querySelector<HTMLElement>(
		`[data-action-editor-runtime-preview="${expected.runtimePreview}"]`,
	);

	if (!sharedPreviewStage || !runtimePreview) {
		throw new Error("Expected actionEditor runtime preview stage to mount");
	}

	expect(card.querySelector("[data-action-review-preview-stage]")).toBeNull();
	expect(
		sharedPreviewStage.classList.contains(
			"pet-action-editor-action-card__preview-stage",
		),
	).toBe(true);
	expect(sharedPreviewStage.dataset.actionEditorPreviewStage).toBe(
		expected.actionEditorPreviewStage,
	);
	expect(sharedPreviewStage.contains(runtimePreview)).toBe(true);
	expect(runtimePreview.classList.contains("pet-stage")).toBe(true);
	expect(runtimePreview.dataset.actionEditorRuntimePreview).toBe(
		expected.runtimePreview,
	);

	if (expected.appliedActionId === null) {
		expect(
			runtimePreview.getAttribute("data-pet-applied-action-id"),
		).toBeNull();
	} else {
		expect(runtimePreview.dataset.petAppliedActionId).toBe(
			expected.appliedActionId,
		);
	}

	if (expected.playbackMode === null) {
		expect(runtimePreview.getAttribute("data-pet-playback-mode")).toBeNull();
	} else {
		expect(runtimePreview.dataset.petPlaybackMode).toBe(expected.playbackMode);
	}

	if (expected.effectPresets.length === 0) {
		expect(runtimePreview.getAttribute("data-pet-effect-presets")).toBeNull();
	} else {
		expect(runtimePreview.dataset.petEffectPresets).toBe(
			expected.effectPresets,
		);
	}

	expect(
		runtimePreview.querySelector(
			'[data-pet-motion-sublayer="overshoot-bounce"]',
		),
	).not.toBeNull();
	expect(
		runtimePreview.querySelector('[data-pet-motion-layer="tilt"]'),
	).not.toBeNull();
	expect(
		runtimePreview.querySelector('[data-pet-motion-layer="scale"]'),
	).not.toBeNull();

	return runtimePreview;
}

export function openRestPhoneActionEditorPicker(
	root: HTMLElement,
	triggerType: "choose-library" | "preview" = "choose-library",
): HTMLButtonElement {
	openActionEditorAssetsPanel(root);

	const selector =
		triggerType === "preview"
			? '[data-action-editor-add-material="rest-phone"]'
			: '[data-action-editor-choose-library="rest-phone"]';
	const trigger = root.querySelector<HTMLButtonElement>(selector);

	if (!trigger) {
		throw new Error(
			`Expected rest-phone actionEditor ${triggerType} trigger to mount`,
		);
	}

	trigger.click();
	return trigger;
}

export function getAiModelOptionValues(root: HTMLElement): string[] {
	const defaultModelSelect = root.querySelector<HTMLSelectElement>(
		"[data-ai-default-model-select]",
	);

	if (defaultModelSelect) {
		return Array.from(defaultModelSelect.querySelectorAll<HTMLOptionElement>("option"))
			.map((option) => option.value);
	}

	const modelOptions = root.querySelector<HTMLDataListElement>(
		"datalist[id^='console-ai-model-options-']",
	);

	if (!modelOptions) {
		throw new Error("Expected AI model datalist to mount");
	}

	return [...new Set([
		...Array.from(modelOptions.querySelectorAll<HTMLOptionElement>("option")).map((option) => option.value),
		...Array.from(root.querySelectorAll<HTMLInputElement>("[data-ai-discovered-model]")).map((input) => input.value),
		...Array.from(root.querySelectorAll<HTMLElement>("[data-ai-model-list-item]")).map((item) => item.dataset.aiModelListItem!),
	])];
}

export async function seedTwoSuitePreferences(
	storage: Storage,
	activeSuiteId = "default-suite",
): Promise<void> {
	await seedSandboxPreferences(storage, {
		petScale: 1,
		restConfig: DEFAULT_PET_REST_CONFIG,
		appearanceSources: {},
		actionEditorActionGroupSettings: {},
		dividerPercent: 50,
		suiteLibrary: {
			activeSuiteId,
			suites: [
				{
					id: "default-suite",
					name: "默认桌宠",
					restConfig: DEFAULT_PET_REST_CONFIG,
					appearanceSources: {},
					appearanceRefs: {},
					actionEditorActionGroupSettings: {},
					createdActionGroups: [],
					galleryItems: [],
				},
				{
					id: "suite-bunny",
					name: "棉花兔",
					restConfig: DEFAULT_PET_REST_CONFIG,
					appearanceSources: {},
					appearanceRefs: {},
					actionEditorActionGroupSettings: {},
					createdActionGroups: [],
					galleryItems: [],
				},
			],
		},
	});
}
