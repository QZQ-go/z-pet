import { readAiCredentialStatus, type AiCredentialStatusReader } from '../ai/ai-chat-readiness';
import type { AiPetActionSuggestedEvent, AiPetEmotionSuggestedEvent } from "../ai/ai-chat-events";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import {
	getDefaultAiPersistenceBootstrap,
	type AiPersistenceBootstrapHandle,
	type AiPersistenceOutcome,
} from "../ai/ai-persistence-bootstrap";
import type {
	AiSettingsSnapshot,
	AiSettingsStore,
} from "../ai/ai-settings-store";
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
	/** 测试 / 宿主注入的 AI 持久化 bootstrap；缺省走 bootstrapAiPersistence（ZP-2026-0084）。 */
	aiPersistenceBootstrap?: AiPersistenceBootstrapHandle;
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
		credentialStore?: AiCredentialStore,
	): Promise<PetChatResponder> {
		const { createDefaultPetChatAiResponder } = await import(
			"./pet-chat-ai-responder"
		);
		const petPreferencesSnapshot = preferencesService?.getSnapshot() ?? undefined;
		const suiteId = petPreferencesSnapshot?.suiteLibrary.activeSuiteId;

		return createDefaultPetChatAiResponder({
			aiSettings,
			credentialStore,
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
	aiCredentialStore: AiCredentialStore | undefined,
): Promise<ConversationTitleGenerator | undefined> {
	// ZP-2026-0084：标题生成复用 bootstrap 已解析的同一 credential store，
	// 不再另行创建第二份 Tauri 凭据持久化（避免双窗口读到不同事实）。
	if (!aiSettingsStore || !aiCredentialStore) {
		return undefined;
	}

	const [{ createAiConversationTitleGenerator }, { createTauriAiTextStreamRunner }] =
		await Promise.all([
			import("./conversation-title-generator"),
			import("../ai/ai-tauri-text-chat-runner"),
		]);

	return createAiConversationTitleGenerator({
		aiSettingsStore,
		credentialStore: aiCredentialStore,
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

/**
 * ZP-2026-0084：聊天窗口 AI 持久化解析。
 * - 注入 aiSettingsStore（测试）→ 直接使用（凭据缺省为 undefined，由调用方控制）；
 * - 生产 → 统一 bootstrapAiPersistence：Tauri canonical ready/degraded、
 *   浏览器 demo 显式 browser-local。degraded 时不再回退 WebView localStorage。
 */
async function resolveDefaultAiPersistence(options: MountDefaultPetChatAppOptions): Promise<{
	bootstrap?: AiPersistenceBootstrapHandle;
	aiSettingsStore?: AiSettingsStore;
	aiCredentialStore?: AiCredentialStore;
	aiPersistenceFailure?: { reason: "timeout" | "load-failed" };
}> {
	if (options.aiSettingsStore) {
		return { aiSettingsStore: options.aiSettingsStore };
	}

	if (typeof window === "undefined") {
		return {};
	}

	const bootstrap = options.aiPersistenceBootstrap ?? getDefaultAiPersistenceBootstrap();
	const outcome = await bootstrap.whenSettled();

	if (outcome.status === "ready") {
		return {
			bootstrap,
			aiSettingsStore: outcome.aiSettingsStore,
			aiCredentialStore: outcome.aiCredentialStore,
		};
	}

	return {
		bootstrap,
		aiPersistenceFailure: { reason: outcome.reason },
	};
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
	const aiPersistence = await resolveDefaultAiPersistence(options);
	let aiSettingsStore = aiPersistence.aiSettingsStore;
	let aiCredentialStore = aiPersistence.aiCredentialStore;
	let titleGenerator = options.titleGenerator
		?? await createLazyDefaultConversationTitleGenerator(aiSettingsStore, aiCredentialStore);
	const preferencesContext = await resolveDefaultPreferencesContext(options);
	const preferencesService = preferencesContext?.service;
	const dynamicCreateResponder: PetChatResponderFactory = async (settings) => {
		// Creation is lazy: an unconfigured chat window must not initialize an AI request.
		return options.createResponder
			? options.createResponder(settings)
			: createLazyDefaultPetChatAiResponder(
					settings,
					preferencesService,
					options.installedAssetRegistry,
					aiCredentialStore,
				);
	};

	function mountChatInstance(): PetChatAppController {
		return mountPetChatApp(root, {
			createResponder: dynamicCreateResponder,
			aiSettingsStore,
			requireAiConfiguration: true,
			...(aiPersistence.bootstrap
				? {
						aiPersistenceFailure: resolveAiPersistenceFailureInput(aiPersistence.bootstrap, aiSettingsStore),
					}
				: {}),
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
	}

	function resolveAiPersistenceFailureInput(
		bootstrap: AiPersistenceBootstrapHandle,
		currentSettingsStore: AiSettingsStore | undefined,
	): { reason: "timeout" | "load-failed"; retry: () => void } | undefined {
		if (currentSettingsStore) {
			return undefined;
		}
		const outcome = bootstrap.getOutcome();
		const reason = outcome?.status === "degraded" ? outcome.reason : "load-failed";
		return {
			reason,
			retry: () => {
				bootstrap.retry();
			},
		};
	}

	let activeController: PetChatAppController | undefined = mountChatInstance();
	let disposed = false;
	if (preferencesService) {
		subscribeDefaultCompanionIdentity(preferencesService, activeController, options.installedAssetRegistry);
	}

	// ZP-2026-0084：晚到的成功结果或重试成功后重建聊天实例，恢复完整 AI 能力；
	// 期间聊天 UI 以 blocked readiness 显示存储不可用，不回退 localStorage。
	aiPersistence.bootstrap?.subscribe((outcome: AiPersistenceOutcome) => {
		if (disposed) {
			return;
		}
		if (outcome.status === "ready" && !aiSettingsStore) {
			aiSettingsStore = outcome.aiSettingsStore;
			aiCredentialStore = outcome.aiCredentialStore;
			void createLazyDefaultConversationTitleGenerator(aiSettingsStore, aiCredentialStore)
				.then((generator) => {
					titleGenerator = options.titleGenerator ?? generator;
					remountActiveController();
				});
			return;
		}
		if (outcome.status === "degraded" && aiSettingsStore) {
			// 重试后仍失败：回到只读 blocked 状态。
			aiSettingsStore = undefined;
			aiCredentialStore = undefined;
			titleGenerator = options.titleGenerator ?? undefined;
			remountActiveController();
		}
	});

	function remountActiveController(): void {
		const previous = activeController;
		activeController = mountChatInstance();
		if (preferencesService) {
			subscribeDefaultCompanionIdentity(preferencesService, activeController, options.installedAssetRegistry);
		}
		previous?.dispose();
	}

	const stableController: PetChatAppController = {
		setCompanionStagePreferences(preferences) {
			activeController?.setCompanionStagePreferences(preferences);
		},
		setCompanionIdentity(companionIdentity) {
			activeController?.setCompanionIdentity(companionIdentity);
		},
		cancelReply() {
			activeController?.cancelReply();
		},
		locateMessage(target) {
			return activeController?.locateMessage(target) ?? Promise.resolve();
		},
		dispose() {
			disposed = true;
			activeController?.dispose();
			activeController = undefined;
		},
	};
	return { mode: "ai", controller: stableController };
}
