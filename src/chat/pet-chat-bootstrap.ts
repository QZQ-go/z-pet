import { readAiCredentialStatus, type AiCredentialStatusReader } from '../ai/ai-chat-readiness';
import type { AiPetActionSuggestedEvent, AiPetEmotionSuggestedEvent } from "../ai/ai-chat-events";
import {
	createStorageAiSettingsStore,
	type AiSettingsSnapshot,
	type AiSettingsStore,
} from "../ai/ai-settings-store";
import { createTauriAppScopedAiSettingsStore } from "../ai/ai-settings-persistence";
import {
	mountPetChatApp,
	type PetChatAppController,
	type PetChatLocateTarget,
	type PetChatResponder,
	type PetChatResponderFactory,
	type PetChatRouteCapability,
} from "./pet-chat-app";
import type { PetChatCompanionStageSnapshot } from "./pet-chat-companion-stage";
import { createConversationStoreFromPetChatHistoryStore } from "./conversation-history-store-adapter";
import { createConversationTauriSqliteDriver, createConversationTauriSqliteStore } from "./conversation-tauri-sqlite-store";
import type { ConversationStore } from "./conversation-store";
import type { ConversationTitleGenerator } from "./conversation-title-generator";
import { createTauriChatAttachmentStorageDriver, type ChatAttachmentStorageDriver } from "./chat-attachment-storage";
import {
	createStoragePetChatHistoryStore,
	type PetChatHistoryStore,
} from "./pet-chat-history-store";
import { resolveActiveSuiteCompanionIdentity } from "../state/pet-suite-companion-identity";
import { bootstrapPetPreferences } from "../state/pet-preferences-bootstrap";
import { createBrowserSandboxPreferencesRepository } from "../state/pet-preferences-browser-sandbox-repository";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import type { PetPreferences } from "../state/pet-preferences";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import type { AiChatPresenceFeedbackSignal } from "./pet-chat-presence-feedback-router";
import type { PetChatSkillsSnapshot } from "../skills/pet-skill-contract";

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
	/** 注入的 preferences 读取上下文（测试用）；缺省走 bootstrapPetPreferences。 */
	petPreferencesStorage?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
	petPreferencesRepositoryService?: PetPreferencesRepositoryService;
	/** 完整 operations 才启用聊天窗口的宿主应用工具（ZP-2026-0073）。 */
	petPreferencesOperations?: PetPreferencesOperations;
	/** Installed user assets used to resolve suite-owned avatar refs. */
	installedAssetRegistry?: InstalledAssetRegistry;
	companionStageSnapshot?: PetChatCompanionStageSnapshot;
	/** Locate this session / message after mount (quick input bubble entry). */
	initialFocusTarget?: PetChatLocateTarget;
}

export interface MountDefaultPetChatAppResult {
	mode: PetChatBootstrapMode;
	controller?: PetChatAppController;
}

	async function createLazyDefaultPetChatAiResponder(
		aiSettings: AiSettingsSnapshot,
		preferencesService?: PetPreferencesRepositoryService,
		installedAssetRegistry?: InstalledAssetRegistry,
	): Promise<PetChatResponder> {
		const { createDefaultPetChatAiResponder } = await import(
			"./pet-chat-ai-responder"
		);
		const petPreferencesSnapshot = preferencesService?.getSnapshot() ?? undefined;
		const suiteId = petPreferencesSnapshot?.suiteLibrary.activeSuiteId;

		return createDefaultPetChatAiResponder({
			aiSettings,
			petPreferencesSnapshot,
			installedAssetRegistry,
			// Send boundary: capture the enabled-skill snapshot once per turn.
			// Failures never block the chat — the turn simply runs without
			// skills, mirroring the knowledge-skill degradation path.
			skillsSnapshot: await resolveDefaultSkillsSnapshot(suiteId),
		});
	}

	async function resolveDefaultSkillsSnapshot(
		suiteId: string | undefined,
	): Promise<PetChatSkillsSnapshot | undefined> {
		if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window || "__TAURI__" in window)) {
			return undefined;
		}
		try {
			const { createTauriSkillRegistryClient } = await import("../skills/pet-skill-registry-client");
			return await createTauriSkillRegistryClient().chatSnapshot(suiteId);
		} catch {
			return undefined;
		}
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

async function createDefaultConversationStore(): Promise<ConversationStore | undefined> {
	if (typeof window === "undefined" || !('__TAURI_INTERNALS__' in window)) {
		return undefined;
	}

	try {
		const driver = createConversationTauriSqliteDriver();
		await driver.initialize();
		const store = createConversationTauriSqliteStore(driver);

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

/**
 * 解析聊天窗口的 preferences 读取上下文：
 * - 测试注入 storage → browser sandbox repository；
 * - 生产 → bootstrapPetPreferences（Tauri=AppLocalData canonical，浏览器=sandbox）。
 * 初始化失败返回 undefined：聊天按无 companion 身份继续（只影响名字/头像展示）。
 */
async function resolveDefaultPreferencesContext(
	options: MountDefaultPetChatAppOptions,
): Promise<{ service: PetPreferencesRepositoryService; operations?: PetPreferencesOperations } | undefined> {
	if (options.petPreferencesRepositoryService) {
		return { service: options.petPreferencesRepositoryService, operations: options.petPreferencesOperations };
	}

	try {
		const bootstrap = options.petPreferencesStorage
			? await bootstrapPetPreferences({
					repository: createBrowserSandboxPreferencesRepository({
						storage: options.petPreferencesStorage,
						eventTarget: null,
					}),
				})
			: await bootstrapPetPreferences();

		return bootstrap.status === "ready" ? { service: bootstrap.service, operations: bootstrap.operations } : undefined;
	} catch {
		return undefined;
	}
}

function resolveCompanionIdentityFromSnapshot(
	preferences: PetPreferences | null,
	installedAssetRegistry: InstalledAssetRegistry = {},
) {
	if (!preferences) {
		return undefined;
	}

	try {
		const companionIdentity = resolveActiveSuiteCompanionIdentity(preferences, installedAssetRegistry);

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
	preferencesService: PetPreferencesRepositoryService,
	controller: PetChatAppController,
	installedAssetRegistry: InstalledAssetRegistry = {},
): () => void {
	return preferencesService.subscribe((nextPreferences) => {
		controller.setCompanionStagePreferences(nextPreferences);
		const companionIdentity = resolveCompanionIdentityFromSnapshot(nextPreferences, installedAssetRegistry);

		if (companionIdentity) {
			controller.setCompanionIdentity(companionIdentity);
		}
	});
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
  if (import.meta.env.DEV && typeof window !== 'undefined' && ['approval', 'command-approval', 'search-approval', 'space', 'completed', 'records', 'running', 'failed', 'workflow', 'history'].includes(new URL(window.location.href).searchParams.get('assistantFixture') ?? '')) {
    const { mountAssistantFixture } = await import('./pet-chat-assistant-fixture');
    mountAssistantFixture(root, options.companionStageSnapshot);
    return { mode: 'ai' };
  }
	const fallbackChatHistoryStore = options.chatHistoryStore ?? createDefaultChatHistoryStore();
	const conversationStore =
		options.conversationStore
		?? await createDefaultConversationStore()
		?? createFallbackConversationStore(fallbackChatHistoryStore);
	const attachmentStorage = options.attachmentStorage ?? createDefaultChatAttachmentStorage();
	const aiSettingsStore = await resolveDefaultAiSettingsStore(options);
	const titleGenerator = options.titleGenerator ?? await createLazyDefaultConversationTitleGenerator(aiSettingsStore);
	const preferencesContext = await resolveDefaultPreferencesContext(options);
	const preferencesService = preferencesContext?.service;
	const dynamicCreateResponder: PetChatResponderFactory = async (settings) => {
		// Creation is lazy: an unconfigured chat window must not initialize an AI request.
		return options.createResponder
			? options.createResponder(settings)
			: createLazyDefaultPetChatAiResponder(settings, preferencesService, options.installedAssetRegistry);
	};
	const controller = mountPetChatApp(root, {
		createResponder: dynamicCreateResponder,
		aiSettingsStore,
		requireAiConfiguration: true,
		readCredentialStatus: options.readCredentialStatus ?? readAiCredentialStatus,
		routeCapability: options.routeCapability,
		companionIdentity: resolveCompanionIdentityFromSnapshot(
			preferencesService?.getSnapshot() ?? null,
			options.installedAssetRegistry,
		),
		onPetEmotionSuggested: options.onPetEmotionSuggested,
		onPetActionSuggested: options.onPetActionSuggested,
		onPresenceFeedback: options.onPresenceFeedback,
		conversationStore,
		titleGenerator,
		attachmentStorage,
		companionStageSnapshot: resolveDefaultCompanionStageSnapshot(options),
		petPreferencesOperations: options.petPreferencesOperations ?? preferencesContext?.operations,
		petPreferencesRepositoryService: preferencesService ?? undefined,
		installedAssetRegistry: options.installedAssetRegistry,
		initialFocusTarget: options.initialFocusTarget,
	});
	if (preferencesService) {
		subscribeDefaultCompanionIdentity(preferencesService, controller, options.installedAssetRegistry);
	}
	return { mode: "ai", controller };
}
