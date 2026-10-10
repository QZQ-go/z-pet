import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import { getAiConnectionApiFormat, getAiConnectionEndpointKind } from "../ai/ai-connection-diagnostic";
import { createMemoryAiSettingsStore } from "../ai/ai-settings-store";
import { getAiCredentialPolicyForSettings } from "../ai/ai-service-preset-catalog";
import { BUILT_IN_ASSET_REGISTRY } from "../asset-store/pet-asset-registry";
import { BUNDLED_SYSTEM_GALLERY_ITEMS, DEFAULT_BUNDLED_PET_ASSET_SOURCES } from "../asset-store/pet-bundled-assets";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import { DEFAULT_INSTALLED_ASSET_STORE_INDEX } from "../asset-store/pet-installed-asset-store";
import type { PetConsoleAiConnectionTester, PetConsoleAiModelDiscoverer } from "../console/ai-settings-wiring";
import { createBrowserSandboxPreferencesRepository } from "../state/pet-preferences-browser-sandbox-repository";
import { type PetSuite } from "../state/pet-preferences";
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

async function seedPreferences(storage: Storage, scenario: ConsoleSmokeScenarioId | undefined, dark: boolean): Promise<void> {
	const preferences = createDefaultPetPreferences();
	preferences.themePreference = dark ? "dark" : "light";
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
		// 角色知识 Skill 展示样本（ZP-2026-0074）
		...(index === 3 ? {
			knowledgeSkill: {
				schemaVersion: 1,
				kind: "lore",
				text: "# 星穹列车\n\n流萤在星穹列车上担任见习队员，随身带着一台老式摄像机。\n\n# 匹诺康尼\n\n她在梦境酒店里学会了骑旋转木马。",
				source: "作者手记",
				spoilerPolicy: "safe",
			},
		} : {}),
	}));
	if (scenario === "suite-list") preferences.suiteLibrary.suites.push(...suites);

	// ZP-2026-0070：legacy localStorage 不再自动采集，smoke 种子直接写 sandbox canonical。
	const repository = createBrowserSandboxPreferencesRepository({ storage, eventTarget: null });
	const initialization = await repository.initializeDefault();
	if (initialization.status !== "ready") {
		throw new Error(`smoke seed initialization failed: ${initialization.status}`);
	}
	const outcome = await repository.commit({
		expectedRevision: 0,
		operationId: "console-smoke:seed-suite-list",
		mutation: { kind: "app-field", fingerprint: "console-smoke-seed" },
		nextPreferences: preferences,
	});
	if (outcome.status !== "committed") {
		throw new Error(`smoke seed commit failed: ${outcome.status}`);
	}
}

export async function createConsoleSmokeFixtures(scenario?: ConsoleSmokeScenarioId, dark = false) {
	const storage = createConsoleSmokeStorage();
	if (scenario === "suite-list" || dark) await seedPreferences(storage, scenario, dark);
	const aiCredentialStore = createMemoryAiCredentialStore();
	const aiSettingsStore = createMemoryAiSettingsStore(scenario === "ai-empty" ? undefined : {
		providerId: "openai-compatible",
		servicePresetId: "ollama",
		serviceName: "Local endpoint",
		modelId: "local-model",
		modelIds: ["local-model", "local-fast"],
		baseURL: "http://localhost:11434/v1",
	});
	if (scenario?.startsWith("ai-") && scenario !== "ai-empty") {
		const longName = "陪伴与创作专用连接——用于检查名称、模型和行内操作在紧凑窗口中的排布";
		const models = Array.from({ length: scenario === "ai-overview" ? 5 : 14 }, (_, index) => ({
			id: index === 0 ? "companion-model-with-a-long-name-for-layout-checking" : `companion-model-${index + 1}`,
			enabled: index < (scenario === "ai-overview" ? 3 : 10),
			source: "manual",
		}));
		const configured = aiSettingsStore.saveConfiguration({
			providerId: "openai", serviceName: longName,
			baseURL: "https://configured.example.invalid/v1",
			modelId: models[0].id, models,
		});
		aiCredentialStore.setCredential(configured.credentialRef, "ui-fixture-placeholder");
		if (scenario !== "ai-overview") aiSettingsStore.saveConfiguration({
			providerId: "openai", serviceName: "待配置的备用连接",
			baseURL: "https://missing.example.invalid/v1", modelId: "backup-model",
		});
		if (scenario === "ai-overview") aiSettingsStore.recordConnectionTest(configured.id, {
			modelId: models[1].id, testedAt: "2026-10-10T12:00:00Z", ok: true,
		}, configured.testRevision);
		aiSettingsStore.setLastUsedModel({ configurationId: configured.id, modelId: configured.modelId });
	}

	// Use the real save/test/discovery flows with local results, never a provider.
	const aiConnectionTester: PetConsoleAiConnectionTester = async (input) => {
		const required = getAiCredentialPolicyForSettings(input) === "required";
		const configured = !!input.credentialRef
			&& aiCredentialStore.getCredentialStatus(input.credentialRef).status === "configured";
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
