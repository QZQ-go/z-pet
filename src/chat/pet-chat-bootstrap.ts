import { readAiCredentialStatus, type AiCredentialStatusReader } from '../ai/ai-chat-readiness';
import { hasEnabledAiChatModel } from '../ai/ai-first-run-setup';
import type { AiPetActionSuggestedEvent, AiPetEmotionSuggestedEvent } from "../ai/ai-chat-events";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import { readCompanionMemoryForTurn } from '../assistant/companion-memory';
import { resolveImageUnderstandingRoute } from './pet-chat-ai-routing-state';
import { resolveAiModelRoute } from "../ai/ai-model-routing";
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
	createPetChatExecutionOwner,
	mountPetChatApp,
	type PetChatAppController,
	type PetChatExecutionOwner,
	type PetChatLocateTarget,
	type PetChatResponder,
	type PetChatResponderFactory,
	type PetChatRouteCapability,
} from "./pet-chat-app";
import type { PetChatResponderTurnContext } from './pet-chat-reply-controller';
import type { PetChatCompanionStageSnapshot } from "./pet-chat-companion-stage";
import { resolveConversationPersistence, type ConversationPersistenceResolution, type ConversationPersistenceState } from './conversation-persistence-bootstrap';
import type { ConversationStore } from "./conversation-store";
import type { ConversationTitleGenerator } from "./conversation-title-generator";
import { createTauriChatAttachmentStorageDriver, type ChatAttachmentStorageDriver } from "./chat-attachment-storage";
import {
	type PetChatHistoryStore,
} from "./pet-chat-history-store";
import { resolveActiveSuiteCompanionIdentity } from "../state/pet-suite-companion-identity";
import { mountPetTheme } from "../pet-theme";
import { bootstrapPetPreferences } from "../state/pet-preferences-bootstrap";
import { createBrowserSandboxPreferencesRepository } from "../state/pet-preferences-browser-sandbox-repository";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import type { PetPreferences } from "../state/pet-preferences";
import { DEFAULT_PET_SUITE_ID } from "../state/pet-preferences-types";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import type { AiChatPresenceFeedbackSignal } from "./pet-chat-presence-feedback-router";
import type { PetChatSkillsSnapshot } from "../skills/pet-skill-contract";
import { createPetChatDemoResponder } from "./pet-chat-demo-responder";
import type { PetChatConnectionIntent, PetChatConnectionIntentResult } from "./pet-chat-connection-intent";
import type { PetChatTurnSettledPayload } from "./pet-quick-turn-events";
import { getHostedChatClient, prepareHostedChatTurn } from './hosted-chat';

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
	/** ZP-2026-0194: 提交给宿主转发到桌面的已完成轮次（仅窗口收起且正文已落盘时触发）。 */
	onTurnSettled?: (payload: PetChatTurnSettledPayload) => void | Promise<void>;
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
	/**
	 * ZP-2026-0086：请求离线演示模式（无配置体验路径）。
	 * 仅当持久化 ready 且没有任何已启用聊天模型时生效；已配置用户忽略。
	 */
	requestDemoMode?: boolean;
	/** Explicit connection entry intent from the AI settings surface. */
	initialConnectionIntent?: PetChatConnectionIntent;
	/** Latest event buffered by the view while asynchronous bootstrap is pending. */
	readPendingConnectionIntent?: () => PetChatConnectionIntent | undefined;
}

export interface MountDefaultPetChatAppResult {
	mode: PetChatBootstrapMode;
	controller?: PetChatAppController;
	/** ZP-2026-0086：演示模式是否生效（明确标记的离线确定性回复，非真实 AI）。 */
	demoModeActive: boolean;
	/** Demo history is window memory; normal desktop history always uses SQLite. */
	conversationPersistence?: ConversationPersistenceState;
}

function captureDefaultResponderContext(
	aiSettings: AiSettingsSnapshot,
	aiSettingsStore: AiSettingsStore | undefined,
	preferences: PetPreferences | null | undefined,
	installedAssetRegistry: InstalledAssetRegistry | undefined,
	credentialStore: AiCredentialStore | undefined,
	turnSuiteId: string | undefined,
	query: string,
): PetChatResponderTurnContext {
	const suiteId = turnSuiteId ?? preferences?.suiteLibrary.activeSuiteId ?? DEFAULT_PET_SUITE_ID;
	const settings = structuredClone(aiSettings);
	const identity = preferences?.suiteLibrary.activeSuiteId === suiteId
		? resolveActiveSuiteCompanionIdentity(preferences, installedAssetRegistry)
		: undefined;
	const imageAnalysisRoute = resolveImageUnderstandingRoute(aiSettingsStore);
	const model = settings.models?.find((candidate) => candidate.id === settings.modelId);
	const responderInput = (async () => {
		if (preferences && !identity) throw new Error('桌宠已切换，请重新发送。');
		const [memorySnapshot, skillsSnapshot] = await Promise.all([
			readCompanionMemoryForTurn(suiteId),
			resolveDefaultSkillsSnapshot(suiteId, query),
		]);
		return {
			aiSettings: settings,
			aiSettingsStore,
			credentialStore,
			suiteId,
			aiPersona: identity?.aiPersona,
			knowledgeSkill: identity?.knowledgeSkill,
			memorySnapshot,
			memoryClient: null,
			imageAnalysisRoute: imageAnalysisRoute ?? null,
			skillsSnapshot,
			supportsSkillReadTools: skillsSnapshot?.selectedSkillId ? await resolveSkillReadTools(settings) : undefined,
		};
	})();
	const responder = Promise.all([import('./pet-chat-ai-responder'), responderInput])
		.then(([{ createDefaultPetChatAiResponder }, input]) => createDefaultPetChatAiResponder(input));
	// Persistence can reject the submission before the reply controller awaits this capture.
	void responder.catch(() => {});
	return {
		suiteId,
		aiSettings: settings,
		attachmentProjection: !model?.supportsVision && imageAnalysisRoute ? 'reference' : 'pixels',
		responder,
		prepareHosted: async (input, text) => prepareHostedChatTurn(await responderInput, input, text),
	};
}

async function resolveDefaultSkillsSnapshot(
	suiteId: string,
	query: string,
): Promise<PetChatSkillsSnapshot | undefined> {
	if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window || '__TAURI__' in window)) {
		return undefined;
	}
	try {
		const { createTauriSkillRegistryClient } = await import('../skills/pet-skill-registry-client');
		return await createTauriSkillRegistryClient().chatSnapshot(suiteId, query);
	} catch {
		return undefined;
	}
}

async function resolveSkillReadTools(settings: AiSettingsSnapshot): Promise<boolean | undefined> {
	try {
		const { createTauriAssistantClient } = await import('../assistant/assistant-client');
		const model = settings.models?.find((candidate) => candidate.id === settings.modelId);
		const route = resolveAiModelRoute({ ...settings, model });
		const capability = await createTauriAssistantClient().capability?.({
			providerId: route.providerId,
			modelId: route.modelId,
			apiFormat: route.apiFormat,
			baseURL: settings.baseURL,
		});
		return capability?.available;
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
 * - 生产 → bootstrapPetPreferences（Tauri=用户 profile 的 canonical 数据，浏览器=sandbox）。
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
  if (import.meta.env.DEV && typeof window !== 'undefined' && ['approval', 'command-approval', 'search-approval', 'fetch-approval', 'image-import-approval', 'skill-approval', 'generation-approval', 'space', 'completed', 'records', 'running', 'failed', 'workflow', 'history', 'operation-details', 'status-notices', 'multi-session'].includes(new URL(window.location.href).searchParams.get('assistantFixture') ?? '')) {
    const { mountAssistantFixture } = await import('./pet-chat-assistant-fixture');
    await mountAssistantFixture(root, options.companionStageSnapshot);
    return { mode: 'ai', demoModeActive: false };
  }
	// 主题先于 AI 持久化解析挂载（正式聊天此时尚未输出 markup）；注入的 service 复用。
	const preferencesContext = await resolveDefaultPreferencesContext(options);
	const preferencesService = preferencesContext?.service;
	const unmountPetTheme = preferencesService ? mountPetTheme(preferencesService) : undefined;
	const aiPersistence = await resolveDefaultAiPersistence(options);
	let aiSettingsStore = aiPersistence.aiSettingsStore;
	let aiCredentialStore = aiPersistence.aiCredentialStore;
	let latestConnectionIntent = options.initialConnectionIntent;
	const connectionIntentResults = new Map<string, PetChatConnectionIntentResult>();
	let instanceGeneration = 0;
	// ZP-2026-0086：演示模式只为"持久化 ready 且零启用模型"的用户生效；
	// 持久化 degraded 时保持 ZP-2026-0084 的 blocked 语义，不进入演示。
	let demoModeActive = options.requestDemoMode === true
		&& !latestConnectionIntent
		&& Boolean(aiSettingsStore)
		&& !hasEnabledAiChatModel(aiSettingsStore);
	let conversationPersistence: ConversationPersistenceResolution | undefined = demoModeActive
		? undefined
		: await resolveConversationPersistence(options);
	let attachmentStorage = demoModeActive
		? undefined
		: options.attachmentStorage ?? createDefaultChatAttachmentStorage();
	let titleGenerator = demoModeActive
		? undefined
		: options.titleGenerator
			?? await createLazyDefaultConversationTitleGenerator(aiSettingsStore, aiCredentialStore);
	const hostedChat = options.createResponder ? null : await getHostedChatClient();
	const dynamicCreateResponder: PetChatResponderFactory = async (settings, turnContext) => {
		if (options.createResponder) return options.createResponder(settings);
		if (!turnContext?.responder) throw new Error('Chat turn context is missing');
		return turnContext.responder;
	};

	let realExecutionOwner: PetChatExecutionOwner | undefined;
	function ensureRealExecutionOwner(): PetChatExecutionOwner {
		if (!realExecutionOwner || realExecutionOwner.isDisposed()) {
			realExecutionOwner = createPetChatExecutionOwner({
				hostedChat: hostedChat ?? undefined,
				aiSettingsStore,
				companionIdentity: resolveCompanionIdentityFromSnapshot(
					preferencesService?.getSnapshot() ?? null,
					options.installedAssetRegistry,
				),
				onPetEmotionSuggested: options.onPetEmotionSuggested,
				onPetActionSuggested: options.onPetActionSuggested,
				onPresenceFeedback: options.onPresenceFeedback,
				onTurnSettled: options.onTurnSettled,
				conversationStore: conversationPersistence?.store,
				titleGenerator,
				attachmentStorage,
				petPreferencesOperations: options.petPreferencesOperations ?? preferencesContext?.operations,
				petPreferencesRepositoryService: preferencesService ?? undefined,
				installedAssetRegistry: options.installedAssetRegistry,
			});
		} else {
			realExecutionOwner.updateDependencies({
				conversationStore: conversationPersistence?.store,
				attachmentStorage,
				titleGenerator,
				aiSettingsStore,
			});
		}
		return realExecutionOwner;
	}

	function mountChatInstance(initialDraftState?: ReturnType<PetChatAppController['getDraftState']>): PetChatAppController {
		latestConnectionIntent = options.readPendingConnectionIntent?.() ?? latestConnectionIntent;
		const generation = ++instanceGeneration;
		const executionOwner = ensureRealExecutionOwner();
		return mountPetChatApp(root, {
			executionOwner,
			hostedChat: hostedChat ?? undefined,
			createResponder: dynamicCreateResponder,
			captureResponderContext: options.createResponder ? undefined : (suiteId, settings, query) =>
				captureDefaultResponderContext(settings, aiSettingsStore, preferencesService?.getSnapshot(),
					options.installedAssetRegistry, aiCredentialStore, suiteId, query),
			aiSettingsStore,
			requireAiConfiguration: true,
			...(initialDraftState ? { initialDraftState } : {}),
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
			conversationStore: conversationPersistence?.store,
			conversationPersistenceFailure: conversationPersistence?.state.status === 'unavailable'
				? { retry: () => { void retryConversationPersistence(); } }
				: undefined,
			titleGenerator,
			attachmentStorage,
			companionStageSnapshot: resolveDefaultCompanionStageSnapshot(options),
			petPreferencesOperations: options.petPreferencesOperations ?? preferencesContext?.operations,
			petPreferencesRepositoryService: preferencesService ?? undefined,
			installedAssetRegistry: options.installedAssetRegistry,
			initialFocusTarget: options.initialFocusTarget,
			initialConnectionIntent: latestConnectionIntent,
			initialConnectionIntentResult: latestConnectionIntent
				? connectionIntentResults.get(latestConnectionIntent.intentId)
				: undefined,
			onConnectionIntentResult(result) {
				if (generation !== instanceGeneration) return;
				connectionIntentResults.set(result.intentId, result);
			},
			onRetryConnectionIntent(intent) {
				void stableController.applyConnectionIntent(intent);
			},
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

	/**
	 * ZP-2026-0086：离线演示实例。确定性本地回复 + 桌宠动作建议，
	 * 明确标记"演示模式"；不接 conversationStore / attachmentStorage /
	 * titleGenerator，演示历史绝不混入真实会话存储。
	 */
	function mountDemoChatInstance(initialDraftState?: ReturnType<PetChatAppController['getDraftState']>): PetChatAppController {
		const generation = ++instanceGeneration;
		const demoCompanionIdentity = resolveCompanionIdentityFromSnapshot(
			preferencesService?.getSnapshot() ?? null,
			options.installedAssetRegistry,
		);
		// respond（而非 createResponder）：演示 responder 不依赖任何 AI 设置解析，
		// 从构造上杜绝"演示模式偷偷发起真实请求"。
		return mountPetChatApp(root, {
			respond: createPetChatDemoResponder({ suiteId: demoCompanionIdentity?.suiteId }),
			requireAiConfiguration: false,
			demoMode: true,
			routeCapability: 'pet-actions',
			companionIdentity: demoCompanionIdentity,
			onPetEmotionSuggested: options.onPetEmotionSuggested,
			onPetActionSuggested: options.onPetActionSuggested,
			onPresenceFeedback: options.onPresenceFeedback,
			companionStageSnapshot: resolveDefaultCompanionStageSnapshot(options),
			petPreferencesOperations: options.petPreferencesOperations ?? preferencesContext?.operations,
			petPreferencesRepositoryService: preferencesService ?? undefined,
			installedAssetRegistry: options.installedAssetRegistry,
			initialFocusTarget: options.initialFocusTarget,
			onConnectionIntentResult(result) {
				if (generation === instanceGeneration) connectionIntentResults.set(result.intentId, result);
			},
			onRetryConnectionIntent(intent) {
				void stableController.applyConnectionIntent(intent);
			},
			...(initialDraftState ? { initialDraftState } : {}),
		});
	}

	latestConnectionIntent = options.readPendingConnectionIntent?.() ?? latestConnectionIntent;
	if (demoModeActive && latestConnectionIntent) {
		demoModeActive = false;
		conversationPersistence = await resolveConversationPersistence(options);
		attachmentStorage = options.attachmentStorage ?? createDefaultChatAttachmentStorage();
		titleGenerator = options.titleGenerator
			?? await createLazyDefaultConversationTitleGenerator(aiSettingsStore, aiCredentialStore);
	}
	let activeControllerIsDemo = demoModeActive;
	let activeController: PetChatAppController | undefined = demoModeActive
		? mountDemoChatInstance()
		: mountChatInstance();
	let disposed = false;
	let windowHidden = false;
	let unsubscribeCompanionIdentity = preferencesService
		? subscribeDefaultCompanionIdentity(preferencesService, activeController, options.installedAssetRegistry)
		: undefined;

	// ZP-2026-0086：演示模式下保存了首个可用连接（含控制台向导完成）→
	// 自动回到真实聊天实例，保留输入草稿；演示历史留在内存中不迁移。
	const unsubscribeDemoSettings = demoModeActive
		? aiSettingsStore?.subscribe?.(() => {
				if (disposed || !demoModeActive) {
					return;
				}
				if (hasEnabledAiChatModel(aiSettingsStore)) {
					void exitDemoModeAfterConfiguration();
				}
			})
		: undefined;

	let exitDemoPromise: Promise<void> | undefined;
	let retryingConversationPersistence = false;
	async function retryConversationPersistence(): Promise<void> {
		if (retryingConversationPersistence || disposed) return;
		retryingConversationPersistence = true;
		try {
			const resolution = await resolveConversationPersistence(options);
			if (disposed) return;
			conversationPersistence = resolution;
			remountActiveController();
		} finally {
			retryingConversationPersistence = false;
		}
	}

	function exitDemoModeAfterConfiguration(): Promise<void> {
		exitDemoPromise ??= (async () => {
			conversationPersistence ??= await resolveConversationPersistence(options);
			attachmentStorage ??= options.attachmentStorage ?? createDefaultChatAttachmentStorage();
			titleGenerator ??= options.titleGenerator
				?? await createLazyDefaultConversationTitleGenerator(aiSettingsStore, aiCredentialStore);
			if (disposed) return;
			demoModeActive = false;
			remountActiveController();
		})();
		return exitDemoPromise;
	}

	// ZP-2026-0084：晚到的成功结果或重试成功后重建聊天实例，恢复完整 AI 能力；
	// 期间聊天 UI 以 blocked readiness 显示存储不可用，不回退 localStorage。
	const unsubscribeAiPersistence = aiPersistence.bootstrap?.subscribe((outcome: AiPersistenceOutcome) => {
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
		if (disposed) return;
		const previous = activeController;
		const preserveExecution = !activeControllerIsDemo && !demoModeActive;
		const preservedDraft = previous?.getDraftState();
		unsubscribeCompanionIdentity?.();
		instanceGeneration += 1;
		previous?.dispose({ preserveExecution });
		activeControllerIsDemo = demoModeActive;
		activeController = demoModeActive
			? mountDemoChatInstance(preservedDraft)
			: mountChatInstance(preservedDraft);
		activeController.setWindowHidden(windowHidden);
		unsubscribeCompanionIdentity = preferencesService
			? subscribeDefaultCompanionIdentity(preferencesService, activeController, options.installedAssetRegistry)
			: undefined;
	}

	const stableController: PetChatAppController = {
		setWindowHidden(hidden) {
			windowHidden = hidden;
			activeController?.setWindowHidden(hidden);
		},
		refreshQuickInputHistory(change) {
			activeController?.refreshQuickInputHistory(change);
		},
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
		async applyConnectionIntent(intent) {
			const previousResult = connectionIntentResults.get(intent.intentId);
			if (previousResult && previousResult.status !== 'needs-model') return previousResult;
			latestConnectionIntent = intent;
			if (demoModeActive && activeController?.isConnectionIntentBusy()) {
				const result = await activeController.applyConnectionIntent(intent);
				connectionIntentResults.set(intent.intentId, result);
				return result;
			}
			if (demoModeActive) await exitDemoModeAfterConfiguration();
			if (disposed || !activeController || latestConnectionIntent.intentId !== intent.intentId) {
				return { intentId: intent.intentId, status: 'superseded' };
			}
			const generation = instanceGeneration;
			const result = await activeController.applyConnectionIntent(intent);
			if (generation === instanceGeneration) connectionIntentResults.set(intent.intentId, result);
			return result;
		},
		isConnectionIntentBusy() {
			return activeController?.isConnectionIntentBusy() ?? true;
		},
		getDraftText() {
			return activeController?.getDraftText() ?? "";
		},
		getDraftState() {
			return activeController?.getDraftState() ?? { sessionId: '', text: '', attachments: [] };
		},
		dispose() {
			disposed = true;
			unsubscribeDemoSettings?.();
			unsubscribeAiPersistence?.();
			unsubscribeCompanionIdentity?.();
			unmountPetTheme?.();
			activeController?.dispose();
			activeController = undefined;
			realExecutionOwner?.dispose();
			realExecutionOwner = undefined;
		},
	};
	// 演示模式退出（配置完成自动恢复真实聊天）后保持结果可观察。
	return {
		mode: 'ai', controller: stableController,
		get demoModeActive() { return demoModeActive; },
		get conversationPersistence() { return conversationPersistence?.state; },
	};
}
