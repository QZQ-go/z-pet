import { resolveAiChatReadiness, type AiCredentialStatusReader } from "../ai/ai-chat-readiness";
import { resolveAiFirstRunSetupDecision } from "../ai/ai-first-run-setup";
import { createDefaultAiFirstRunSetupRecordStore, type AiFirstRunSetupRecordStore } from "../ai/ai-first-run-setup-persistence";
import {
	getDefaultAiPersistenceBootstrap,
	type AiPersistenceBootstrapHandle,
	type AiPersistenceOutcome,
} from "../ai/ai-persistence-bootstrap";
import type { AiImageAnalysisRouteSnapshot } from "../ai/ai-gateway";
import { readCompanionMemoryForTurn, type CompanionMemorySnapshot } from "../assistant/companion-memory";
import type { AiSettingsStore } from "../ai/ai-settings-store";
import { createTauriAssistantClient, isAssistantDesktopAvailable, isAssistantTaskActive, type AssistantClient } from "../assistant/assistant-client";
import { emitPetChatActionSuggested, emitPetChatPresenceFeedback } from "../chat/pet-chat-action-events";
import { emitPetQuickTurnSettled } from "../chat/pet-quick-turn-events";
import {
	getHostedChatClient,
	isHostedTurnActive,
	prepareHostedChatTurn,
	type HostedChatClient,
	type HostedTurn,
} from "../chat/hosted-chat";
import {
	createCompanionTurnCoordinator,
	type CompanionTurnDescriptor,
	type CompanionTurnSettledEvent,
	type CompanionTurnSubmission,
} from "../chat/companion-turn-coordinator";
import { createConversationTauriSqliteDriver, createConversationTauriSqliteStore } from "../chat/conversation-tauri-sqlite-store";
import type { ConversationStore } from "../chat/conversation-store";
import type { PetChatResponderFactory, PetChatResponderTurnContext } from "../chat/pet-chat-reply-controller";
import { getInitialChatModelSelection, resolveCurrentAiSettings, resolveImageUnderstandingRoute } from "../chat/pet-chat-ai-routing-state";
import { deriveFallbackSessionTitleFromFirstUserMessage } from "../chat/pet-chat-session-state";
import type { AiChatPresenceFeedbackSignal } from "../chat/pet-chat-presence-feedback-router";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { openPetConsoleWindow } from "../shell/pet-console-window";
import { openPetChatWindow, type PetChatFocusTarget } from "../shell/pet-chat-window";
import { hidePetQuickInputWindow, PET_QUICK_INPUT_WINDOW_LABEL } from "../shell/pet-quick-input-window";
import { createDefaultPetBootstrapContext } from "./default-pet-context";
import { mountPetTheme } from "../pet-theme";
import { bootstrapPetPreferences } from "../state/pet-preferences-bootstrap";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import { resolveActiveSuiteCompanionIdentity } from "../state/pet-suite-companion-identity";
import { DEFAULT_PET_SUITE_ID, type PetPreferences } from "../state/pet-preferences-types";

const EMPTY_PLACEHOLDER = "聊点什么，或是交给我一件小事…";
const BUSY_MESSAGE = "当前正在处理上一件事";
const BLOCKED_MESSAGE = "暂时无法发送，请稍后再试";
const QUICK_INPUT_TURN_LOCK_NAME = "z-pet-quick-input-turn";

interface QuickInputBackgroundLock {
	ready: Promise<void>;
	release: () => void;
}

function createQuickInputBackgroundLock(locks: LockManager | undefined): QuickInputBackgroundLock | undefined {
	if (!locks) return undefined;

	const abortController = new AbortController();
	let releaseHold!: () => void;
	let markReady!: () => void;
	let released = false;
	const hold = new Promise<void>((resolve) => { releaseHold = resolve; });
	const ready = new Promise<void>((resolve) => { markReady = resolve; });

	try {
		void locks.request(
			QUICK_INPUT_TURN_LOCK_NAME,
			{ mode: "shared", signal: abortController.signal },
			async () => {
				markReady();
				await hold;
			},
		).then(markReady, markReady);
	} catch {
		markReady();
	}

	return {
		ready,
		release() {
			if (released) return;
			released = true;
			abortController.abort();
			releaseHold();
			markReady();
		},
	};
}

export interface MountQuickInputViewOptions {
	conversationStore?: ConversationStore;
	createResponder?: PetChatResponderFactory;
	aiSettingsStore?: AiSettingsStore;
	/** 测试 / 宿主注入的 AI 持久化 bootstrap；缺省复用窗口级共享实例。 */
	aiPersistenceBootstrap?: AiPersistenceBootstrapHandle;
	readCredentialStatus?: AiCredentialStatusReader;
	suiteId?: string;
	preferencesService?: PetPreferencesRepositoryService;
	installedAssetRegistry?: InstalledAssetRegistry;
	assistantClient?: AssistantClient;
	hostedChat?: HostedChatClient | null;
	getNavigatorLocks?: () => LockManager | undefined;
	onSubmitted?: (turn: CompanionTurnDescriptor) => void;
	onTurnSettled?: (event: CompanionTurnSettledEvent) => void;
	onPresenceSignal?: (signal: AiChatPresenceFeedbackSignal) => void | Promise<void>;
	onOpenChat?: (target?: PetChatFocusTarget) => void;
	/** ZP-2026-0086：演示模式入口（缺省以 demo 参数打开聊天窗口；测试注入）。 */
	onOpenDemoChat?: () => void;
	/** ZP-2026-0086：首启向导记录 store（测试注入；缺省按运行环境解析）。 */
	firstRunSetupRecordStore?: AiFirstRunSetupRecordStore;
	hideWindow?: () => void;
}

export interface QuickInputViewController {
	submitCurrentDraft(): Promise<void>;
	hide(): void;
	dispose(): void;
	getInput(): HTMLTextAreaElement | null;
	getStatusText(): string;
}

async function createDefaultConversationStore(): Promise<ConversationStore | undefined> {
	if (typeof window === "undefined" || !('__TAURI_INTERNALS__' in window)) {
		return undefined;
	}

	try {
		const driver = createConversationTauriSqliteDriver();
		await driver.initialize();
		return createConversationTauriSqliteStore(driver);
	} catch {
		return undefined;
	}
}

async function resolveDefaultAiPersistence(
	bootstrapOption?: AiPersistenceBootstrapHandle,
): Promise<{ bootstrap: AiPersistenceBootstrapHandle; aiSettingsStore?: AiSettingsStore }> {
	if (typeof window === "undefined") {
		return { bootstrap: bootstrapOption ?? getDefaultAiPersistenceBootstrap() };
	}

	// ZP-2026-0084：窗口级共享 bootstrap；degraded 时快速输入保持“未就绪”，
	// 不回退 WebView localStorage 事实源。
	const bootstrap = bootstrapOption ?? getDefaultAiPersistenceBootstrap();
	const outcome = await bootstrap.whenSettled();
	return outcome.status === "ready"
		? { bootstrap, aiSettingsStore: outcome.aiSettingsStore }
		: { bootstrap };
}

interface QuickInputSuiteIdentity {
	suiteId?: string;
	companionName?: string;
	avatarSrc?: string;
	aiPersona?: ReturnType<typeof resolveActiveSuiteCompanionIdentity>["aiPersona"];
	knowledgeSkill?: ReturnType<typeof resolveActiveSuiteCompanionIdentity>["knowledgeSkill"];
	petPreferencesSnapshot?: PetPreferences;
}

interface QuickInputPreferencesState {
	service?: PetPreferencesRepositoryService;
	installedAssetRegistry: InstalledAssetRegistry;
	ownedService: boolean;
}

async function resolveDefaultPreferencesState(): Promise<QuickInputPreferencesState> {
	try {
		const context = await createDefaultPetBootstrapContext();
		const bootstrap = await bootstrapPetPreferences({
			installedAssetRegistry: context.installedAssetRegistry,
		});
		if (bootstrap.status !== "ready") {
			return {
				installedAssetRegistry: context.installedAssetRegistry,
				ownedService: false,
			};
		}
		return {
			service: bootstrap.service,
			installedAssetRegistry: context.installedAssetRegistry,
			ownedService: true,
		};
	} catch {
		return { installedAssetRegistry: {}, ownedService: false };
	}
}

function resolveSuiteIdentity(
	preferences: PetPreferences | null | undefined,
	installedAssetRegistry: InstalledAssetRegistry,
): QuickInputSuiteIdentity {
	if (!preferences) {
		return { companionName: "当前桌宠" };
	}
	const identity = resolveActiveSuiteCompanionIdentity(preferences, installedAssetRegistry);
	return {
		suiteId: identity.suiteId,
		companionName: identity.name,
		avatarSrc: identity.avatarSrc,
		aiPersona: identity.aiPersona,
		knowledgeSkill: identity.knowledgeSkill,
		petPreferencesSnapshot: JSON.parse(JSON.stringify(preferences)) as PetPreferences,
	};
}

function cloneInstalledAssetRegistry(registry: InstalledAssetRegistry): InstalledAssetRegistry {
	return Object.fromEntries(
		Object.entries(registry).map(([assetId, entry]) => [assetId, { ...entry }]),
	);
}

interface QuickInputResponderTurnContext extends PetChatResponderTurnContext {
	/** Submit-time identity snapshot (suite / persona / knowledge / preferences); never ambient state. */
	identity: QuickInputSuiteIdentity;
	installedAssetRegistry: InstalledAssetRegistry;
	imageAnalysisRoute: AiImageAnalysisRouteSnapshot | null;
	memory: Promise<CompanionMemorySnapshot | undefined>;
}

/**
 * ZP-2026-0076 Wave 2: quick companion input surface.
 *
 * The quick companion surface submits through the shared headless coordinator.
 * Submitting hides the window immediately without cancelling the running turn;
 * closing the surface never cancels a submitted task.
 */
export async function mountQuickInputView(
	root: HTMLElement,
	options: MountQuickInputViewOptions = {},
): Promise<QuickInputViewController> {
	const conversationStore = options.conversationStore ?? await createDefaultConversationStore();
	const hostedChat = options.hostedChat === undefined ? await getHostedChatClient() : options.hostedChat;
	const aiPersistence = options.aiSettingsStore
		? { bootstrap: undefined, aiSettingsStore: options.aiSettingsStore }
		: await resolveDefaultAiPersistence(options.aiPersistenceBootstrap);
	let aiSettingsStore = aiPersistence.aiSettingsStore;
	const initialAiPersistenceOutcome = aiPersistence.bootstrap?.getOutcome();
	let aiPersistenceFailure: Extract<AiPersistenceOutcome, { status: "degraded" }> | undefined =
		aiSettingsStore ? undefined : {
			status: "degraded",
			origin: "app-local-data",
			reason: (initialAiPersistenceOutcome?.status === "degraded"
				? initialAiPersistenceOutcome.reason
				: "load-failed"),
		};
	const defaultPreferencesState = options.preferencesService
		? {
			service: options.preferencesService,
			installedAssetRegistry: options.installedAssetRegistry ?? {},
			ownedService: false,
		}
		: await resolveDefaultPreferencesState();
	const preferencesService = defaultPreferencesState.service;
	const installedAssetRegistry = defaultPreferencesState.installedAssetRegistry;
	// ZP-2026-0097.4：suiteOverride 只约束身份订阅，不限制主题与 focus/visible reload。
	const unmountPetTheme = preferencesService ? mountPetTheme(preferencesService) : undefined;
	let currentIdentity: QuickInputSuiteIdentity = options.suiteId === undefined
		? resolveSuiteIdentity(preferencesService?.getSnapshot(), installedAssetRegistry)
		: { suiteId: options.suiteId };
	const suiteIdOverride = options.suiteId;
	const assistantClient = options.assistantClient
		?? (isAssistantDesktopAvailable() ? createTauriAssistantClient() : undefined);

	let lazyCreateResponder: PetChatResponderFactory | undefined = options.createResponder;
	function createDefaultResponderFactory(): void {
		if (lazyCreateResponder || !aiSettingsStore) return;
		lazyCreateResponder = async (settings, turnContext) => {
			const { createDefaultPetChatAiResponder } = await import("../chat/pet-chat-ai-responder");
			// ZP-2026-0151 A2：responder 只消费提交时随回合传递的不可变上下文；
			// 上下文缺失显式失败，绝不回退 ambient 当前身份。
			const context = turnContext as QuickInputResponderTurnContext | undefined;
			if (!context) {
				throw new Error("Quick input turn identity context is missing");
			}
			const identity = context.identity;
			return createDefaultPetChatAiResponder({
				aiSettings: settings,
				suiteId: identity.suiteId,
				aiPersona: identity.aiPersona,
				knowledgeSkill: identity.knowledgeSkill,
				petPreferencesSnapshot: identity.petPreferencesSnapshot,
				installedAssetRegistry: context.installedAssetRegistry,
				imageAnalysisRoute: context.imageAnalysisRoute,
				memorySnapshot: await context.memory,
				memoryClient: null,
			});
		};
	}
	createDefaultResponderFactory();

	const hideWindow = options.hideWindow ?? (() => { void hidePetQuickInputWindow(); });
	const onOpenChat = options.onOpenChat ?? ((focusTarget) => { void openPetChatWindow({ focusTarget }); });
	const onOpenDemoChat = options.onOpenDemoChat ?? (() => { void openPetChatWindow({ demoMode: true }); });
	// ZP-2026-0086：首启向导记录 store。记录读取失败按"从未交互"处理
	// （fail-open），不影响发送链路；决策在使用时按当前 settings store 实时计算。
	const firstRunSetupRecordStore = options.firstRunSetupRecordStore
		?? await createDefaultAiFirstRunSetupRecordStore().catch(() => undefined);

	function defaultOnTurnSettled(event: CompanionTurnSettledEvent): void {
		// The desktop reply bubble consumes this low-sensitivity projection;
		// delivery is best effort and never duplicates the chat record.
		try {
			void emitPetQuickTurnSettled(
				{
					sessionId: event.turn.sessionId,
					userMessageId: event.turn.userMessageId,
					assistantMessageId: event.assistantMessageId,
					outcome: event.outcome,
					suiteId: event.turn.suiteId,
					summaryText: event.assistantText,
					settledAt: event.settledAt,
				},
				{ sourceWindow: PET_QUICK_INPUT_WINDOW_LABEL },
			).catch(() => {
				// Bubble delivery failure keeps the result in chat history.
			});
		} catch {
			// A missing Tauri runtime (tests, browser fallback) must not break the turn.
		}
	}

	let coordinator: ReturnType<typeof createCompanionTurnCoordinator> | undefined;
	let pendingTurnLock: QuickInputBackgroundLock | undefined;
	const activeTurnLocks = new Map<string, QuickInputBackgroundLock>();

	function releaseTurnLock(turnId: string): void {
		const lock = activeTurnLocks.get(turnId);
		if (!lock) return;
		activeTurnLocks.delete(turnId);
		lock.release();
	}

	function releaseBackgroundLocks(): void {
		pendingTurnLock?.release();
		pendingTurnLock = undefined;
		for (const lock of activeTurnLocks.values()) lock.release();
		activeTurnLocks.clear();
	}

	function createBackgroundLock(): QuickInputBackgroundLock | undefined {
		try {
			const locks = options.getNavigatorLocks
				? options.getNavigatorLocks()
				: isAssistantDesktopAvailable() && typeof navigator !== "undefined" ? navigator.locks : undefined;
			return createQuickInputBackgroundLock(locks);
		} catch {
			return undefined;
		}
	}

	function createCoordinator(): void {
		if (hostedChat || coordinator || !conversationStore || !lazyCreateResponder) return;
		coordinator = createCompanionTurnCoordinator({
			conversationStore,
			getSuiteId: () => currentIdentity.suiteId,
			getNewSessionModelSelection: () => getInitialChatModelSelection(aiSettingsStore),
			createResponder: lazyCreateResponder,
			getAiSettings: (session) => resolveCurrentAiSettings(aiSettingsStore, session?.modelSelection),
			isActiveWorkTask: assistantClient
				? async () => {
						const activeSuiteId = currentIdentity.suiteId;
						if (!activeSuiteId) return false;
						try {
							const snapshot = await assistantClient.snapshot(activeSuiteId);
							return snapshot.tasks.some(isAssistantTaskActive);
						} catch {
							return false;
						}
					}
				: undefined,
			onPresenceSignal: options.onPresenceSignal ?? (async (signal) => {
				await emitPetChatPresenceFeedback(signal, { sourceWindow: PET_QUICK_INPUT_WINDOW_LABEL });
			}),
			async onPetActionSuggested(event) {
				await emitPetChatActionSuggested(event, { sourceWindow: PET_QUICK_INPUT_WINDOW_LABEL });
			},
			onTurnStarted(turn) {
				if (!pendingTurnLock) return;
				activeTurnLocks.set(turn.turnId, pendingTurnLock);
				pendingTurnLock = undefined;
			},
			onTurnSettled(event) {
				try {
					(options.onTurnSettled ?? defaultOnTurnSettled)(event);
				} finally {
					releaseTurnLock(event.turn.turnId);
				}
			},
		});
	}
	createCoordinator();

	root.innerHTML = `
		<div class="quick-input-surface" data-quick-input-surface>
			<div class="quick-input-surface__composer" data-tauri-drag-region>
				<textarea id="quick-input-text" class="pet-ui-borderless-textarea quick-input-surface__textarea" data-quick-input-text
					rows="2" placeholder="${EMPTY_PLACEHOLDER}"></textarea>
				<div class="quick-input-surface__portrait" data-tauri-drag-region="deep">
					<span data-quick-input-initial aria-hidden="true"></span>
					<img data-quick-input-avatar alt="" draggable="false" hidden>
				</div>
				<button class="pet-ui-icon-button quick-input-surface__close" type="button" data-quick-input-close aria-label="收起快速输入" title="收起 (Esc)">×</button>
			</div>
			<div class="quick-input-surface__status" data-quick-input-status role="status" aria-live="polite"></div>
			<div class="quick-input-surface__footer" data-tauri-drag-region>
				<span class="quick-input-surface__hint">Shift+Enter 换行</span>
				<div class="quick-input-surface__actions">
					<button class="pet-ui-button pet-ui-button--ghost quick-input-surface__new" type="button" data-quick-input-new title="在新聊天中发送这条消息">新建会话发送</button>
					<button class="pet-ui-button pet-ui-button--primary quick-input-surface__submit" type="button" data-quick-input-submit title="发送 (Enter)">发送<span class="quick-input-surface__return" aria-hidden="true">↵</span></button>
				</div>
			</div>
		</div>
	`;
	const input = root.querySelector<HTMLTextAreaElement>("[data-quick-input-text]")!;
	const statusElement = root.querySelector<HTMLElement>("[data-quick-input-status]")!;
	const avatar = root.querySelector<HTMLImageElement>("[data-quick-input-avatar]")!;
	const initial = root.querySelector<HTMLElement>("[data-quick-input-initial]")!;
	const submitButton = root.querySelector<HTMLButtonElement>("[data-quick-input-submit]")!;
	const newChatButton = root.querySelector<HTMLButtonElement>("[data-quick-input-new]")!;
	const closeButton = root.querySelector<HTMLButtonElement>("[data-quick-input-close]")!;

	function renderCompanion(): void {
		const name = currentIdentity.companionName ?? "当前桌宠";
		input.setAttribute("aria-label", `给${name}发消息`);
		avatar.parentElement!.title = name;
		initial.textContent = currentIdentity.companionName && currentIdentity.companionName !== "当前桌宠"
			? Array.from(currentIdentity.companionName)[0]
			: "伴";
		const src = currentIdentity.avatarSrc || null;
		if (avatar.getAttribute("src") === src) return;
		avatar.hidden = true;
		if (src) avatar.src = src;
		else avatar.removeAttribute("src");
	}

	avatar.addEventListener("load", () => { avatar.hidden = !avatar.naturalWidth; });
	avatar.addEventListener("error", () => { avatar.hidden = true; });
	renderCompanion();

	function applyPreferencesSnapshot(preferences: PetPreferences): void {
		if (suiteIdOverride !== undefined) {
			return;
		}
		const previousSuiteId = currentIdentity.suiteId;
		currentIdentity = resolveSuiteIdentity(preferences, installedAssetRegistry);
		renderCompanion();
		if (previousSuiteId !== currentIdentity.suiteId) subscribeToHostedTurns();
	}

	let disposed = false;
	let submitting = false;
	let unsubscribeHostedTurns: (() => void) | undefined;
	let hostedStatusKey: string | undefined;
	let hostedTurns: readonly HostedTurn[] = [];
	let selectedHostedSessionId: string | undefined;
	const stoppingAttempts = new Set<string>();
	const stopErrors = new Set<string>();

	const unsubscribePreferences = suiteIdOverride === undefined
		? preferencesService?.subscribe(applyPreferencesSnapshot)
		: undefined;

	function setStatus(
		message: string,
		action?: { label: string; run: () => void },
		state: "idle" | "info" | "busy" | "blocked" = message ? "info" : "idle",
		secondaryAction?: { label: string; run: () => void },
	): void {
		hostedStatusKey = undefined;
		statusElement.dataset.state = state;
		statusElement.replaceChildren();
		if (message) {
			const copy = document.createElement("span");
			copy.textContent = message;
			statusElement.append(copy);
		}
		for (const entry of [action, secondaryAction]) {
			if (!entry) {
				continue;
			}
			const button = document.createElement("button");
			button.type = "button";
			button.className = "pet-ui-button pet-ui-button--ghost";
			button.dataset.quickInputAction = "true";
			button.textContent = entry.label;
			button.addEventListener("click", entry.run);
			statusElement.append(button);
		}
	}

	function renderHostedTurn(turn: HostedTurn | undefined): void {
		if (!turn) {
			if (hostedStatusKey) setStatus("");
			return;
		}
		const { target, state } = turn;
		const stopping = state === "stopping" || stoppingAttempts.has(target.attemptId);
		const stopFailed = state === "stop-failed" || stopErrors.has(target.attemptId);
		const waiting = state === "awaiting-approval" || Boolean(turn.hostRequestId);
		const key = JSON.stringify([target.attemptId, stopping, stopFailed, waiting]);
		if (key === hostedStatusKey) return;
		const openTurn = () => {
			hideWindow();
			onOpenChat({ sessionId: target.conversationId, messageId: target.attemptId });
		};
		setStatus(
			stopping ? "正在停止当前任务"
				: stopFailed ? "尚未停止，可以重试"
				: waiting ? "请在聊天中处理这项请求"
				: BUSY_MESSAGE,
			{ label: waiting ? "前往处理" : "查看详情", run: openTurn },
			"busy",
			stopping ? undefined : {
				label: stopFailed ? "重试停止" : "停止",
				async run() {
					stoppingAttempts.add(target.attemptId);
					stopErrors.delete(target.attemptId);
					renderHostedTurn(turn);
					try {
						await hostedChat?.stop(target);
					} catch {
						if (target.suiteId === currentIdentity.suiteId) stopErrors.add(target.attemptId);
					} finally {
						stoppingAttempts.delete(target.attemptId);
						if (!disposed && currentIdentity.suiteId === target.suiteId) void refreshHostedSelection();
					}
				},
			},
		);
		hostedStatusKey = key;
	}

	function renderHostedSelection(): void {
		const active = hostedTurns.filter(isHostedTurnActive);
		for (const attemptId of stopErrors) {
			if (!active.some(turn => turn.target.attemptId === attemptId)) stopErrors.delete(attemptId);
		}
		renderHostedTurn(active.find(turn => turn.target.conversationId === selectedHostedSessionId) ?? active[active.length - 1]);
	}

	async function refreshHostedSelection(): Promise<void> {
		if (!hostedChat || !conversationStore) return;
		const suiteId = currentIdentity.suiteId;
		const sessionId = await conversationStore.getActiveSessionId().catch(() => undefined);
		if (disposed || suiteId !== currentIdentity.suiteId) return;
		selectedHostedSessionId = sessionId;
		renderHostedSelection();
	}

	function subscribeToHostedTurns(): void {
		unsubscribeHostedTurns?.();
		hostedTurns = [];
		selectedHostedSessionId = undefined;
		stopErrors.clear();
		renderHostedSelection();
		const suiteId = currentIdentity.suiteId;
		if (!hostedChat || !suiteId) return;
		unsubscribeHostedTurns = hostedChat.subscribe(suiteId, (snapshot) => {
			if (disposed || snapshot.suiteId !== currentIdentity.suiteId) return;
			hostedTurns = snapshot.turns;
			renderHostedSelection();
		});
		void refreshHostedSelection();
	}
	subscribeToHostedTurns();

	const unsubscribeAiPersistence = aiPersistence.bootstrap?.subscribe((outcome) => {
		if (disposed) return;
		if (outcome.status === "ready") {
			aiSettingsStore = outcome.aiSettingsStore;
			aiPersistenceFailure = undefined;
			createDefaultResponderFactory();
			createCoordinator();
			if (statusElement.dataset.state === "blocked") setStatus("");
			return;
		}

		aiSettingsStore = undefined;
		aiPersistenceFailure = outcome;
		setStatus(
			outcome.reason === "timeout"
				? "AI 配置存储加载超时，请稍后重试。"
				: "AI 配置存储暂不可用，请重试。",
			{
				label: "重试加载",
				run: () => aiPersistence.bootstrap?.retry(),
			},
			"blocked",
		);
	});

	function focusInput(): void {
		input.focus({ preventScroll: true });
		input.setSelectionRange(input.value.length, input.value.length);
	}

	/** ZP-2026-0086：无配置（零连接）用户的向导 + 演示入口；返回是否已渲染。 */
	function renderFirstRunSetupStatus(): boolean {
		// aiSettingsStore 随持久化恢复 / 降级变化，决策按当前状态实时解析。
		if (!aiSettingsStore) {
			return false;
		}
		const decision = resolveAiFirstRunSetupDecision({
			aiSettingsStore,
			record: firstRunSetupRecordStore?.getRecord(),
		});
		if (decision.kind === "configured") {
			return false;
		}
		setStatus(
			decision.kind === "offer"
				? "还没有配置 AI；可以先完成配置向导，或先体验离线演示"
				: "AI 配置向导还没完成，随时可以继续",
			{ label: "开始配置", run: () => { void openPetConsoleWindow({ section: "ai", aiSetup: "first-run" }); } },
			"blocked",
			{ label: "试试演示模式", run: () => { hideWindow(); onOpenDemoChat(); } },
		);
		return true;
	}

	function checkReadiness(): boolean {
		if (aiPersistenceFailure) {
			setStatus(
				aiPersistenceFailure.reason === "timeout"
					? "AI 配置存储加载超时，请稍后重试。"
					: "AI 配置存储暂不可用，请重试。",
				{
					label: "重试加载",
					run: () => aiPersistence.bootstrap?.retry(),
				},
				"blocked",
			);
			return false;
		}
		if (!conversationStore || (!hostedChat && (!coordinator || !lazyCreateResponder))) {
			if (!renderFirstRunSetupStatus()) {
				setStatus("还没有可用的聊天配置", { label: "打开 AI 设置", run: () => { void openPetConsoleWindow({ section: "ai" }); } }, "blocked");
			}
			return false;
		}
		if (aiSettingsStore) {
			const settings = resolveCurrentAiSettings(aiSettingsStore, undefined);
			const readiness = resolveAiChatReadiness(settings, "available");
			if (readiness.status !== "ready") {
				// 有连接但不可用（缺 Key / 缺地址 / 模型停用）→ 保持原设置入口；
				// 零连接首启用户 → 向导 + 演示路径。
				if (!renderFirstRunSetupStatus()) {
					setStatus(readiness.message || "先完成 AI 连接配置", { label: "打开 AI 设置", run: () => { void openPetConsoleWindow({ section: "ai" }); } }, "blocked");
				}
				return false;
			}
		}
		return true;
	}

	async function submitHostedDraft(
		client: HostedChatClient,
		text: string,
		newSession: boolean,
		context: QuickInputResponderTurnContext,
	): Promise<CompanionTurnSubmission> {
		const store = conversationStore!;
		const suiteId = context.suiteId;
		if (!suiteId) return { status: "blocked", reason: "identity-mismatch" };
		const settingsStore = aiSettingsStore;
		const modelSelection = getInitialChatModelSelection(settingsStore);
		const activeId = await store.getActiveSessionId();
		const activeSession = !newSession && activeId ? await store.getSession({ sessionId: activeId }) : undefined;
		const useActive = activeSession?.suiteId === suiteId && (
			activeSession.messages.length === 0 || (await client.list(suiteId, activeSession.id)).turns.length > 0
		);
		const conversationId = useActive ? activeSession.id : `session-${crypto.randomUUID()}`;
		const selection = useActive ? activeSession.modelSelection : modelSelection;
		const settings = resolveCurrentAiSettings(settingsStore, selection);
		if (!settings) return { status: "blocked", reason: "no-responder" };
		const submissionId = `quick-${crypto.randomUUID()}`;
		const request = await prepareHostedChatTurn({
			aiSettings: structuredClone(settings),
			suiteId,
			aiPersona: context.identity.aiPersona,
			knowledgeSkill: context.identity.knowledgeSkill,
			petPreferencesSnapshot: context.identity.petPreferencesSnapshot,
			installedAssetRegistry: context.installedAssetRegistry,
			imageAnalysisRoute: context.imageAnalysisRoute,
			memorySnapshot: await context.memory,
			memoryClient: null,
		}, { messages: [{ role: "user", content: text }], conversationId, messageId: submissionId }, text);
		if (disposed || suiteId !== currentIdentity.suiteId) {
			return { status: "blocked", reason: "identity-mismatch" };
		}
		if (!useActive) {
			await store.createSession({ id: conversationId, suiteId, titleSource: "default", modelSelection: selection });
		}
		const admission = await client.submit({ suiteId, conversationId, submissionId, message: text }, request);
		const { turn } = admission;
		if (admission.status === "busy") {
			renderHostedTurn(turn);
			return { status: "busy", source: "coordinator-turn" };
		}
		const descriptor: CompanionTurnDescriptor = {
			turnId: turn.target.attemptId,
			suiteId,
			sessionId: conversationId,
			userMessageId: turn.messageId,
			entryPoint: "quick-input",
			startedAt: Date.parse(turn.createdAt),
		};
		const mayActivate = !useActive && suiteId === currentIdentity.suiteId
			&& await store.getActiveSessionId().catch(() => undefined) === activeId;
		await Promise.allSettled([
			...(mayActivate ? [store.setActiveSession({ sessionId: conversationId })] : []),
			store.updateSessionTitle({
				sessionId: conversationId,
				title: deriveFallbackSessionTitleFromFirstUserMessage({
					id: turn.messageId, role: "user", text, includeInAiHistory: true, createdAt: descriptor.startedAt,
				}),
				titleSource: "first-user-message",
				expectedTitleSources: ["default"],
			}),
		]);
		return { status: "submitted", turn: descriptor };
	}

	async function submitCurrentDraft(newSession = false): Promise<void> {
		if (disposed || submitting) {
			return;
		}
		const text = input.value;
		if (!text.trim()) {
			if (hostedChat) renderHostedSelection();
			else setStatus("");
			return;
		}
		submitting = true;
		submitButton.disabled = true;
		newChatButton.disabled = true;
		input.setAttribute("aria-busy", "true");
		let submission: CompanionTurnSubmission | undefined;
		let turnLock: QuickInputBackgroundLock | undefined;
		try {
			if (suiteIdOverride === undefined) {
				const latestPreferences = preferencesService?.getSnapshot();
				if (latestPreferences) {
					applyPreferencesSnapshot(latestPreferences);
				}
			}
			const identity = currentIdentity;

			// The settings window can save a model after this WebView has already loaded.
			if (aiSettingsStore?.refresh) {
				try {
					await aiSettingsStore.refresh();
				} catch {
					if (!disposed) setStatus("暂时无法读取 AI 配置，请重试。", undefined, "blocked");
					return;
				}
			}
			if (disposed || identity.suiteId !== currentIdentity.suiteId || !checkReadiness()) return;

			// ZP-2026-0151 A2：提交边界绑定不可变回合上下文，随 turn 显式传递到
			// responder 工厂；持久化 / 动态 import 等待期间的套组切换不会改写它。
			const memory = options.createResponder ? Promise.resolve(undefined)
				: readCompanionMemoryForTurn(identity.suiteId ?? DEFAULT_PET_SUITE_ID);
			void memory.catch(() => {});
			const responderTurnContext: QuickInputResponderTurnContext = {
				suiteId: identity.suiteId,
				identity,
				installedAssetRegistry: cloneInstalledAssetRegistry(installedAssetRegistry),
				imageAnalysisRoute: resolveImageUnderstandingRoute(aiSettingsStore) ?? null,
				memory,
			};

			if (hostedChat) {
				submission = await submitHostedDraft(hostedChat, text.trim(), newSession, responderTurnContext);
			} else {
				turnLock = createBackgroundLock();
				pendingTurnLock = turnLock;
				await turnLock?.ready;
				if (disposed) return;
				submission = await coordinator!.submit({ text, newSession, entryPoint: "quick-input", responderContext: responderTurnContext });
			}
		} catch {
			submission = { status: "blocked", reason: "store-unavailable" };
		} finally {
			if (pendingTurnLock === turnLock) {
				pendingTurnLock = undefined;
				if (submission?.status === "submitted" && turnLock) {
					activeTurnLocks.set(submission.turn.turnId, turnLock);
				} else {
					turnLock?.release();
				}
			}
			submitting = false;
			submitButton.disabled = false;
			newChatButton.disabled = false;
			input.removeAttribute("aria-busy");
		}
		if (!submission || disposed) return;

		if (submission.status === "submitted") {
			if (hostedChat && submission.turn.suiteId !== currentIdentity.suiteId) return;
			if (input.value === text) input.value = "";
			setStatus("");
			options.onSubmitted?.(submission.turn);
			hideWindow();
			return;
		}

		if (submission.status === "busy") {
			if (!hostedChat || !hostedStatusKey) {
				setStatus(BUSY_MESSAGE, { label: "查看详情", run: () => { hideWindow(); onOpenChat(); } }, "busy");
			}
			return;
		}

		setStatus(BLOCKED_MESSAGE, undefined, "blocked");
	}

	function hide(): void {
		hideWindow();
	}

	function onKeyDown(event: KeyboardEvent): void {
		if (event.key === "Escape") {
			event.preventDefault();
			hide();
			return;
		}
		if (event.target !== input || event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) {
			return;
		}
		event.preventDefault();
		void submitCurrentDraft();
	}

	root.addEventListener("keydown", onKeyDown);
	newChatButton.addEventListener("click", () => { void submitCurrentDraft(true); });
	submitButton.addEventListener("click", () => { void submitCurrentDraft(); });
	closeButton.addEventListener("click", hide);
	// ZP-2026-0097.4：preferences reload 由 mountPetTheme 统一承接（含 suiteOverride）。
	const refreshOnReveal = () => {
		focusInput();
		void refreshHostedSelection();
	};
	const focusListener = refreshOnReveal;
	const visibilityListener = () => {
		if (document.visibilityState === "visible") {
			refreshOnReveal();
		}
	};
	window.addEventListener("focus", focusListener);
	document.addEventListener("visibilitychange", visibilityListener);

	focusInput();
	if (new URL(window.location.href).searchParams.get('memoryQuickE2e') === '1') {
		const { observeCompanionMemoryQuickInput } = await import('./e2e-companion-memory-quick');
		void observeCompanionMemoryQuickInput(root);
	}

	return {
		submitCurrentDraft,
		hide,
		dispose() {
			disposed = true;
			releaseBackgroundLocks();
			root.removeEventListener("keydown", onKeyDown);
			window.removeEventListener("focus", focusListener);
			document.removeEventListener("visibilitychange", visibilityListener);
			unsubscribePreferences?.();
			unsubscribeAiPersistence?.();
			unsubscribeHostedTurns?.();
			unmountPetTheme?.();
			if (defaultPreferencesState.ownedService) {
				preferencesService?.unmount();
			}
			// The coordinator owns any in-flight run and its submit-bound turn
			// context; disposing it cancels the run and drops the context.
			coordinator?.dispose();
		},
		getInput: () => input,
		getStatusText: () => statusElement.textContent ?? "",
	};
}
