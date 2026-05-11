import { createDefaultPetAppearanceConfig } from "../pet-appearance";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import { savePetPreferences } from "../state/pet-preferences";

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

export function createTestAppearance() {
	return createDefaultPetAppearanceConfig({
		idle: "/idle.webp",
		working: "/working.webp",
		"rest-phone": "/rest-phone.webp",
		"rest-tiptoe": "/rest-tiptoe.webp",
		"rest-popsicle": "/rest-popsicle.webp",
		"rest-looking": "/rest-looking.webp",
		"feedback-head-pat": "/feedback-head-pat.webp",
		"feedback-shy": "/feedback-shy.webp",
		"feedback-phone-call": "/feedback-phone-call.webp",
	});
}

export function openSuitePanel(root: HTMLElement): void {
	root.querySelector<HTMLElement>('[data-console-nav="suite"]')?.click();
}

export function openGalleryPanel(root: HTMLElement): void {
	root.querySelector<HTMLElement>('[data-console-nav="gallery"]')?.click();
}

export function openParametersPanel(root: HTMLElement): void {
	root.querySelector<HTMLElement>('[data-console-nav="parameters"]')?.click();
}

export function openDividerPanel(root: HTMLElement): void {
	root.querySelector<HTMLElement>('[data-console-nav="divider"]')?.click();
}

export function openActionEditorAssetsPanel(root: HTMLElement): void {
	root.querySelector<HTMLElement>('[data-console-nav="assets"]')?.click();
}

export function getActionEditorActionCard(
	root: HTMLElement,
	slot: string,
): HTMLElement {
	const card = root.querySelector<HTMLElement>(
		`[data-action-editor-action-card="${slot}"]`,
	);

	if (!card) {
		throw new Error(`Expected ${slot} actionEditor card to mount`);
	}

	return card;
}

export function openRestPhoneActionEditorPicker(
	root: HTMLElement,
	triggerType: "choose-library" | "preview" = "choose-library",
): HTMLButtonElement {
	openActionEditorAssetsPanel(root);

	const selector =
		triggerType === "preview"
			? '[data-action-editor-preview-trigger="rest-phone"]'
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

export function seedTwoSuitePreferences(
	storage: Storage,
	activeSuiteId = "default-suite",
): void {
	savePetPreferences(storage, {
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
