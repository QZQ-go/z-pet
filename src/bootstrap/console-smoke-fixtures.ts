import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import { getAiConnectionApiFormat, getAiConnectionEndpointKind } from "../ai/ai-connection-diagnostic";
import { createMemoryAiSettingsStore } from "../ai/ai-settings-store";
import { getAiCredentialPolicyForSettings } from "../ai/ai-service-preset-catalog";
import { BUILT_IN_ASSET_REGISTRY } from "../asset-store/pet-asset-registry";
import { BUNDLED_SYSTEM_GALLERY_ITEMS, DEFAULT_BUNDLED_PET_ASSET_SOURCES } from "../asset-store/pet-bundled-assets";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import { DEFAULT_INSTALLED_ASSET_STORE_INDEX } from "../asset-store/pet-installed-asset-store";
import type { PetConsoleAiConnectionTester, PetConsoleAiModelDiscoverer } from "../console/ai-settings-wiring";
import { savePetPreferences, type PetSuite } from "../state/pet-preferences";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import type { ConsoleSmokeScenarioId } from "./console-smoke-scenarios";

function createConsoleSmokeStorage(): Storage {
	const map = new Map<string, string>();
	return {
		get length() { return map.size; },
		clear() { map.clear(); },
		getItem(key) { return map.get(key) ?? null; },
		key(index) { return Array.from(map.keys())[index] ?? null; },
		removeItem(key) { map.delete(key); },
		setItem(key, value) { map.set(key, value); },
	};
}

function seedSuiteList(storage: Storage): void {
	const preferences = createDefaultPetPreferences();
	const template = preferences.suiteLibrary.suites[0];
	const names = [
		"午后小Z",
		"陪你整理桌面与记录灵感的小Z——用于检查长名称换行和当前状态的位置",
		"尚未添加预览",
		"夜间陪伴",
		"阅读搭子",
		"周末散步",
	];
	const suites: PetSuite[] = names.map((name, index) => ({
		...structuredClone(template),
		id: `smoke-suite-${index + 1}`,
		name,
		provenance: { type: "user" },
		...(index === 2 ? {
			appearanceSources: {}, appearanceRefs: {}, galleryItems: [],
			actionGroups: [], actionGroupsV2: undefined, createdActionGroups: [],
			actionEditorActionGroupSettings: {}, actionGroupMaterialPools: [],
		} : {}),
	}));
	preferences.suiteLibrary.suites.push(...suites);
	savePetPreferences(storage, preferences);
}

export function createConsoleSmokeFixtures(scenario?: ConsoleSmokeScenarioId) {
	const storage = createConsoleSmokeStorage();
	if (scenario === "suite-list") seedSuiteList(storage);
	const aiCredentialStore = createMemoryAiCredentialStore();
	const aiSettingsStore = createMemoryAiSettingsStore(scenario === "ai-empty" ? undefined : {
		providerId: "openai-compatible",
		serviceName: "Local endpoint",
		modelId: "local-model",
		modelIds: ["local-model", "local-fast"],
		baseURL: "http://localhost:11434/v1",
	});
	if (scenario?.startsWith("ai-") && scenario !== "ai-empty") {
		const longName = "陪伴与创作专用连接——用于检查名称、模型和行内操作在紧凑窗口中的排布";
		const models = Array.from({ length: 14 }, (_, index) => ({
			id: index === 0 ? "companion-model-with-a-long-name-for-layout-checking" : `companion-model-${index + 1}`,
			enabled: index < 10,
			source: "manual",
		}));
		const configured = aiSettingsStore.saveConfiguration({
			providerId: "openai", serviceName: longName,
			baseURL: "https://configured.example.invalid/v1",
			modelId: models[0].id, models,
		});
		aiCredentialStore.setCredential(configured.credentialRef, "ui-fixture-placeholder");
		aiSettingsStore.saveConfiguration({
			providerId: "openai", serviceName: "待配置的备用连接",
			baseURL: "https://missing.example.invalid/v1", modelId: "backup-model",
		});
		aiSettingsStore.setLastUsedModel({ configurationId: configured.id, modelId: configured.modelId });
	}

	// Use the real save/test/discovery flows with local results, never a provider.
	const aiConnectionTester: PetConsoleAiConnectionTester = async (input) => {
		const required = getAiCredentialPolicyForSettings(input) === "required";
		const configured = !!input.credentialRef && !!aiCredentialStore.getCredential(input.credentialRef);
		return {
			ok: !required || configured,
			providerId: input.providerId, modelId: input.modelId, baseURL: input.baseURL,
			apiFormat: getAiConnectionApiFormat(input.providerId, input.modelId, input.apiFormat),
			endpointKind: getAiConnectionEndpointKind(input.providerId, input.modelId, input.apiFormat),
			credentialSource: required ? configured ? "stored" : "missing" : "not-required",
			...(!required || configured ? { statusCode: 200 } : { errorKind: "missing-credential" as const }),
		};
	};
	const aiModelDiscoverer: PetConsoleAiModelDiscoverer = async (input) => ({
		ok: true, providerId: input.providerId,
		apiFormat: getAiConnectionApiFormat(input.providerId, input.modelId, input.apiFormat),
		models: ["discovered-companion", "discovered-vision"].map((id) => ({ id, source: "remote" })),
	});
	return {
		appearance: createDefaultPetAppearanceConfig({ ...DEFAULT_BUNDLED_PET_ASSET_SOURCES }),
		storage, aiCredentialStore, aiSettingsStore, aiConnectionTester, aiModelDiscoverer,
		aiFailureDiagnosticsProvider: async () => [],
		bundledGalleryItems: BUNDLED_SYSTEM_GALLERY_ITEMS,
		installedAssetRegistry: BUILT_IN_ASSET_REGISTRY,
		installedAssetStoreIndex: DEFAULT_INSTALLED_ASSET_STORE_INDEX,
	};
}
