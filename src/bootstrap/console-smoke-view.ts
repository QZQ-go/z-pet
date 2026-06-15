import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import { createMemoryAiSettingsStore } from "../ai/ai-settings-store";
import {
	BUNDLED_SYSTEM_GALLERY_ITEMS,
	DEFAULT_BUNDLED_PET_ASSET_SOURCES,
} from "../asset-store/pet-bundled-assets";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import {
	BUILT_IN_ASSET_REGISTRY,
} from "../asset-store/pet-asset-registry";
import {
	DEFAULT_INSTALLED_ASSET_STORE_INDEX,
} from "../asset-store/pet-installed-asset-store";
import { mountPetConsoleApp } from "../console/app";

function createConsoleSmokeStorage(): Storage {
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

export function mountConsoleSmokeView(root: HTMLElement): void {
	mountPetConsoleApp(root, {
		appearance: createDefaultPetAppearanceConfig({
			...DEFAULT_BUNDLED_PET_ASSET_SOURCES,
		}),
		aiCredentialStore: createMemoryAiCredentialStore(),
		aiSettingsStore: createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			serviceName: "Local endpoint",
			modelId: "local-model",
			modelIds: ["local-model", "local-fast"],
			baseURL: "http://localhost:11434/v1",
		}),
		bundledGalleryItems: BUNDLED_SYSTEM_GALLERY_ITEMS,
		installedAssetRegistry: BUILT_IN_ASSET_REGISTRY,
		installedAssetStoreIndex: DEFAULT_INSTALLED_ASSET_STORE_INDEX,
		storage: createConsoleSmokeStorage(),
	});
}
