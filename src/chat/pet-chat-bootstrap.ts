import { readAiCredentialStatus, type AiCredentialStatusReader } from '../ai/ai-chat-readiness';
import type { AiPetActionSuggestedEvent, AiPetEmotionSuggestedEvent } from "../ai/ai-chat-events";
import { resolveAiModelRoute } from "../ai/ai-model-routing";
import {
	getActiveAiSettings,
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

export type PetChatBootstrapMode = "ai";

export type DefaultPetChatResponderFactory = (aiSettings?: AiSettingsSnapshot) => Promise<PetChatResponder>;

export interface MountDefaultPetChatAppOptions {
	createResponder?: DefaultPetChatResponderFactory;
	readCredentialStatus?: AiCredentialStatusReader;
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

async function createLazyDefaultPetChatAiResponder(aiSettingsStore: AiSettingsStore | undefined): Promise<PetChatResponder> {
	const { createDefaultPetChatAiResponder } = await import(
		"./pet-chat-ai-responder"
	);

	return createDefaultPetChatAiResponder({ aiSettingsStore });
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

export async function mountDefaultPetChatApp(
	root: HTMLElement,
	options: MountDefaultPetChatAppOptions = {},
): Promise<MountDefaultPetChatAppResult> {
  if (import.meta.env.DEV && typeof window !== 'undefined' && new URL(window.location.href).searchParams.get('assistantFixture') === 'approval') {
    const { mountAssistantFixture } = await import('./pet-chat-assistant-fixture');
    mountAssistantFixture(root, options.companionStageSnapshot);
    return { mode: 'ai' };
  }
	const fallbackChatHistoryStore = options.chatHistoryStore ?? createDefaultChatHistoryStore();
	const fallbackChatHistoryStorage = typeof window === "undefined" ? undefined : window.localStorage;
	const conversationStore =
		options.conversationStore
		?? await createDefaultConversationStore(fallbackChatHistoryStorage)
		?? createFallbackConversationStore(fallbackChatHistoryStore);
	const attachmentStorage = options.attachmentStorage ?? createDefaultChatAttachmentStorage();
	const aiSettingsStore = await resolveDefaultAiSettingsStore(options);
	const titleGenerator = options.titleGenerator ?? await createLazyDefaultConversationTitleGenerator(aiSettingsStore);
	const aiSettings = getActiveAiSettings(aiSettingsStore);
	const routeCapability = options.routeCapability ?? (aiSettings && resolveAiModelRoute({
		providerId: aiSettings.providerId,
		modelId: aiSettings.modelId,
		apiFormat: aiSettings.apiFormat,
		model: aiSettings.models.find((model) => model.id === aiSettings.modelId),
	}).toolCalls ? "pet-actions" : "text-only");
	const dynamicCreateResponder: PetChatResponderFactory = async (settings) => {
		// Creation is lazy: an unconfigured chat window must not initialize an AI request.
		return options.createResponder
			? options.createResponder(settings)
			: createLazyDefaultPetChatAiResponder(aiSettingsStore);
	};
	const controller = mountPetChatApp(root, {
		createStoryResponder: async () => {
			const { createPetStoryResponder } = await import('../story/pet-story-responder');
			return createPetStoryResponder({ aiSettingsStore });
		},
		createResponder: dynamicCreateResponder,
		aiSettingsStore,
		requireAiConfiguration: true,
		readCredentialStatus: options.readCredentialStatus ?? readAiCredentialStatus,
		routeCapability,
		companionIdentity: resolveDefaultCompanionIdentity(options),
		onPetEmotionSuggested: options.onPetEmotionSuggested,
		onPetActionSuggested: options.onPetActionSuggested,
		onPresenceFeedback: options.onPresenceFeedback,
		conversationStore,
		titleGenerator,
		attachmentStorage,
		companionStageSnapshot: resolveDefaultCompanionStageSnapshot(options),
	});
	subscribeDefaultCompanionIdentity(options, controller);
	return { mode: "ai" };
}
