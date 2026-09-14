import type { AiPetActionSuggestedEvent, AiPetEmotionSuggestedEvent } from "../ai/ai-chat-events";
import { resolveAiModelRoute } from "../ai/ai-model-routing";
import {
	createDefaultAiSettingsSnapshot,
	createStorageAiSettingsStore,
	type AiSettingsSnapshot,
	type AiSettingsStore,
} from "../ai/ai-settings-store";
import { createTauriAppScopedAiSettingsStore } from "../ai/ai-settings-persistence";
import {
	mountPetChatApp,
	type PetChatAppController,
	type PetChatResponder,
	type PetChatResponderFactory,
	type PetChatRouteCapability,
} from "./pet-chat-app";
import type { PetChatCompanionStageSnapshot } from "./pet-chat-companion-stage";
import { createConversationStoreFromPetChatHistoryStore } from "./conversation-history-store-adapter";
import { migrateLocalStorageV1ChatHistoryToSqlite } from "./conversation-local-storage-v1-migration";
import { createConversationTauriSqliteDriver, createConversationTauriSqliteStore } from "./conversation-tauri-sqlite-store";
import type { ConversationStore } from "./conversation-store";
import type { ConversationTitleGenerator } from "./conversation-title-generator";
import { createTauriChatAttachmentStorageDriver, type ChatAttachmentStorageDriver } from "./chat-attachment-storage";
import {
	PET_CHAT_HISTORY_KEY,
	createStoragePetChatHistoryStore,
	type PetChatHistoryStore,
} from "./pet-chat-history-store";
import { loadPetPreferences, PREFERENCES_KEY } from "../state/pet-preferences";
import { resolveActiveSuiteCompanionIdentity } from "../state/pet-suite-companion-identity";
import type { AiChatPresenceFeedbackSignal } from "./pet-chat-presence-feedback-router";

export type PetChatBootstrapMode = "ai" | "mock";

export type DefaultPetChatResponderFactory = (aiSettings?: AiSettingsSnapshot) => Promise<PetChatResponder>;

export interface MountDefaultPetChatAppOptions {
	createResponder?: DefaultPetChatResponderFactory;
	routeCapability?: PetChatRouteCapability;
	aiSettingsStore?: AiSettingsStore;
	onPetEmotionSuggested?: (event: AiPetEmotionSuggestedEvent) => void;
	onPetActionSuggested?: (event: AiPetActionSuggestedEvent) => void | Promise<void>;
	onPresenceFeedback?: (event: AiChatPresenceFeedbackSignal) => void | Promise<void>;
	conversationStore?: ConversationStore;
	titleGenerator?: ConversationTitleGenerator;
	attachmentStorage?: ChatAttachmentStorageDriver;
	chatHistoryStore?: PetChatHistoryStore;
	petPreferencesStorage?: Pick<Storage, "getItem">;
	companionStageSnapshot?: PetChatCompanionStageSnapshot;
}

export interface MountDefaultPetChatAppResult {
	mode: PetChatBootstrapMode;
}

async function createLazyDefaultPetChatAiResponder(aiSettings?: AiSettingsSnapshot): Promise<PetChatResponder> {
	const { createDefaultPetChatAiResponder } = await import(
		"./pet-chat-ai-responder"
	);

	return createDefaultPetChatAiResponder(aiSettings ? {
		providerId: aiSettings.providerId,
		modelId: aiSettings.modelId,
		apiFormat: aiSettings.apiFormat,
		baseURL: aiSettings.baseURL,
	} : undefined);
}

async function createLazyDefaultConversationTitleGenerator(
	aiSettingsStore: AiSettingsStore | undefined,
): Promise<ConversationTitleGenerator | undefined> {
	if (!aiSettingsStore) {
		return undefined;
	}

	const [
		{ createAiConversationTitleGenerator },
		{ createPersistentAiCredentialStore },
		{ createTauriLocalFileAiCredentialPersistence },
		{ createTauriAiTextStreamRunner },
	] = await Promise.all([
		import("./conversation-title-generator"),
		import("../ai/ai-credential-store"),
		import("../ai/ai-tauri-credential-persistence"),
		import("../ai/ai-tauri-text-chat-runner"),
	]);
	let credentialStore;

	try {
		credentialStore = await createPersistentAiCredentialStore(
			createTauriLocalFileAiCredentialPersistence(),
		);
	} catch {
		return undefined;
	}

	return createAiConversationTitleGenerator({
		aiSettingsStore,
		credentialStore,
		runTextStream: createTauriAiTextStreamRunner(),
	});
}

function createDefaultChatHistoryStore(): PetChatHistoryStore | undefined {
	if (typeof window === "undefined") {
		return undefined;
	}

	try {
		return createStoragePetChatHistoryStore(window.localStorage);
	} catch {
		return undefined;
	}
}

async function createDefaultConversationStore(
	legacyHistoryStorage: Pick<Storage, "getItem"> | undefined,
): Promise<ConversationStore | undefined> {
	if (typeof window === "undefined" || !('__TAURI_INTERNALS__' in window)) {
		return undefined;
	}

	try {
		const driver = createConversationTauriSqliteDriver();
		await driver.initialize();
		const store = createConversationTauriSqliteStore(driver);
		const migrationResult = await migrateLocalStorageV1ChatHistoryToSqlite({
			storage: legacyHistoryStorage,
			driver,
			store,
			historyKey: PET_CHAT_HISTORY_KEY,
		});

		if (migrationResult.status === "failed") {
			return undefined;
		}

		return store;
	} catch {
		return undefined;
	}
}

function createFallbackConversationStore(
	chatHistoryStore: PetChatHistoryStore | undefined,
): ConversationStore | undefined {
	return chatHistoryStore
		? createConversationStoreFromPetChatHistoryStore(chatHistoryStore)
		: undefined;
}

function createDefaultChatAttachmentStorage(): ChatAttachmentStorageDriver | undefined {
	if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
		return undefined;
	}

	return createTauriChatAttachmentStorageDriver();
}

function resolveDefaultAiSettingsSnapshot(options: MountDefaultPetChatAppOptions) {
	if (options.aiSettingsStore) {
		return options.aiSettingsStore.getSnapshot();
	}

	return typeof window === "undefined"
		? createDefaultAiSettingsSnapshot()
		: createStorageAiSettingsStore(window.localStorage).getSnapshot();
}

async function resolveDefaultAiSettingsStore(options: MountDefaultPetChatAppOptions): Promise<AiSettingsStore | undefined> {
	if (options.aiSettingsStore) {
		return options.aiSettingsStore;
	}

	if (typeof window === "undefined") {
		return undefined;
	}

	if ("__TAURI_INTERNALS__" in window || "__TAURI__" in window) {
		try {
			return await createTauriAppScopedAiSettingsStore({
				legacyStorage: window.localStorage,
			});
		} catch {
			// Fall back to WebView-local settings when the app-scoped store is unavailable.
		}
	}

	return createStorageAiSettingsStore(window.localStorage);
}

function resolveDefaultPetPreferencesStorage(
	storage: Pick<Storage, "getItem"> | undefined,
): Pick<Storage, "getItem"> | undefined {
	if (storage) {
		return storage;
	}

	if (typeof window === "undefined") {
		return undefined;
	}

	return window.localStorage;
}

function resolveDefaultCompanionIdentity(options: MountDefaultPetChatAppOptions) {
	const storage = resolveDefaultPetPreferencesStorage(options.petPreferencesStorage);

	if (!storage) {
		return undefined;
	}

	try {
		const preferences = loadPetPreferences(storage);
		const companionIdentity = resolveActiveSuiteCompanionIdentity(preferences);

		return {
			name: companionIdentity.name,
			avatarSrc: companionIdentity.avatarSrc,
			suiteId: companionIdentity.suiteId,
		};
	} catch {
		return undefined;
	}
}

function subscribeDefaultCompanionIdentity(
	options: MountDefaultPetChatAppOptions,
	controller: PetChatAppController,
): (() => void) | undefined {
	const storage = resolveDefaultPetPreferencesStorage(options.petPreferencesStorage);

	if (
		!storage
		|| typeof window === "undefined"
		|| options.petPreferencesStorage
	) {
		return undefined;
	}

	const handleStorage = (event: StorageEvent) => {
		if (event.key !== PREFERENCES_KEY) {
			return;
		}

		const companionIdentity = resolveDefaultCompanionIdentity(options);
		if (companionIdentity) {
			controller.setCompanionIdentity(companionIdentity);
		}
	};

	window.addEventListener("storage", handleStorage);

	return () => {
		window.removeEventListener("storage", handleStorage);
	};
}

function resolveDefaultCompanionStageSnapshot(options: MountDefaultPetChatAppOptions): PetChatCompanionStageSnapshot | undefined {
	if (options.companionStageSnapshot) {
		return options.companionStageSnapshot;
	}

	return undefined;
}

function resolveDefaultRouteCapability(options: MountDefaultPetChatAppOptions): PetChatRouteCapability {
	if (options.routeCapability) {
		return options.routeCapability;
	}

	if (options.aiSettingsStore) {
		const aiSettings = resolveDefaultAiSettingsSnapshot(options);
		const activeConfiguration = options.aiSettingsStore
			.getConfigurations()
			.find((configuration) => configuration.id === options.aiSettingsStore?.getActiveConfigurationId());
		const route = resolveAiModelRoute({
			providerId: aiSettings.providerId,
			modelId: aiSettings.modelId,
			apiFormat: aiSettings.apiFormat,
			model: activeConfiguration?.models.find((model) => model.id === aiSettings.modelId) ?? null,
		});

		return route.toolCalls ? "pet-actions" : "text-only";
	}

	if (options.createResponder) {
		return "pet-actions";
	}

	const aiSettings = resolveDefaultAiSettingsSnapshot(options);
	const route = resolveAiModelRoute(aiSettings.providerId, aiSettings.modelId, aiSettings.apiFormat);

	return route.toolCalls ? "pet-actions" : "text-only";
}

export async function mountDefaultPetChatApp(
	root: HTMLElement,
	options: MountDefaultPetChatAppOptions = {},
): Promise<MountDefaultPetChatAppResult> {
	const createResponder =
		options.createResponder ?? createLazyDefaultPetChatAiResponder;
	const fallbackChatHistoryStore = options.chatHistoryStore ?? createDefaultChatHistoryStore();
	const fallbackChatHistoryStorage = typeof window === "undefined" ? undefined : window.localStorage;
	const conversationStore =
		options.conversationStore
		?? await createDefaultConversationStore(fallbackChatHistoryStorage)
		?? createFallbackConversationStore(fallbackChatHistoryStore);
	const attachmentStorage = options.attachmentStorage ?? createDefaultChatAttachmentStorage();
	const aiSettingsStore = await resolveDefaultAiSettingsStore(options);
	const titleGenerator = options.titleGenerator ?? await createLazyDefaultConversationTitleGenerator(aiSettingsStore);
	const aiSettings = aiSettingsStore?.getSnapshot() ?? resolveDefaultAiSettingsSnapshot(options);
	const activeConfiguration = aiSettingsStore
		?.getConfigurations()
		.find((configuration) => configuration.id === aiSettingsStore.getActiveConfigurationId());
	const routeCapability = resolveDefaultRouteCapability(options);
	const companionIdentity = resolveDefaultCompanionIdentity(options);
	const companionStageSnapshot = resolveDefaultCompanionStageSnapshot(options);

	try {
		const respond = await createResponder({
			...aiSettings,
			models: activeConfiguration?.models,
		});
		const dynamicCreateResponder: PetChatResponderFactory | undefined = aiSettingsStore
			? (nextAiSettings) => {
					const nextConfiguration = aiSettingsStore
						.getConfigurations()
						.find((configuration) => configuration.id === aiSettingsStore.getActiveConfigurationId());
					return createResponder({
						...nextAiSettings,
						models: nextConfiguration?.models,
					});
				}
			: undefined;

		const controller = mountPetChatApp(root, {
			respond: dynamicCreateResponder ? undefined : respond,
			createResponder: dynamicCreateResponder,
			aiSettingsStore,
			routeCapability,
			modelLabel: aiSettings.modelId,
			companionIdentity,
			onPetEmotionSuggested: options.onPetEmotionSuggested,
			onPetActionSuggested: options.onPetActionSuggested,
			onPresenceFeedback: options.onPresenceFeedback,
			conversationStore,
			titleGenerator,
			attachmentStorage,
			companionStageSnapshot,
		});
		subscribeDefaultCompanionIdentity(options, controller);

		return { mode: "ai" };
	} catch {
		const controller = mountPetChatApp(root, {
			routeCapability: "text-only",
			companionIdentity,
			onPetEmotionSuggested: options.onPetEmotionSuggested,
			onPetActionSuggested: options.onPetActionSuggested,
			onPresenceFeedback: options.onPresenceFeedback,
			conversationStore,
			titleGenerator,
			attachmentStorage,
			companionStageSnapshot,
		});
		subscribeDefaultCompanionIdentity(options, controller);

		return { mode: "mock" };
	}
}
