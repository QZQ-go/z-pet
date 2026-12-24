import { readAiCredentialStatus, resolveAiChatReadiness, resolveAiModelPoolReadiness, type AiChatReadiness, type AiCredentialStatusReader } from "../ai/ai-chat-readiness";
import { resolveAiFirstRunSetupDecision } from "../ai/ai-first-run-setup";
import { createDefaultAiFirstRunSetupRecordStore, type AiFirstRunSetupRecordStore } from "../ai/ai-first-run-setup-persistence";
import {
	getDefaultAiPersistenceBootstrap,
	type AiPersistenceBootstrapHandle,
	type AiPersistenceOutcome,
} from "../ai/ai-persistence-bootstrap";
import { resolveAiModelPoolCandidates, type AiSettingsStore } from "../ai/ai-settings-store";
import { isAssistantDesktopAvailable } from "../assistant/assistant-client";
import {
	getHostedChatClient,
	isHostedTurnActive,
	createVisibleInterruptedTurnContext,
	type HostedChatClient,
	type HostedTurn,
} from "../chat/hosted-chat";
import { captureHostedChatTurnContext } from "../chat/pet-chat-hosted-turn-context";
import { createConversationTauriSqliteDriver, createConversationTauriSqliteStore } from "../chat/conversation-tauri-sqlite-store";
import type { ConversationSession, ConversationSessionStore } from "../chat/conversation-store";
import { resolveCurrentAiSettings } from "../chat/pet-chat-ai-routing-state";
import { deriveFallbackSessionTitleFromFirstUserMessage } from "../chat/pet-chat-session-state";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { openPetConsoleWindow } from "../shell/pet-console-window";
import { openPetChatWindow, type PetChatFocusTarget } from "../shell/pet-chat-window";
import { hidePetQuickInputWindow } from "../shell/pet-quick-input-window";
import { createDefaultPetBootstrapContext } from "./default-pet-context";
import { mountPetTheme } from "../pet-theme";
import { bootstrapPetPreferences } from "../state/pet-preferences-bootstrap";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import { resolveActiveSuiteCompanionIdentity } from "../state/pet-suite-companion-identity";
import type { PetPreferences } from "../state/pet-preferences-types";

const EMPTY_PLACEHOLDER = "聊点什么，或是交给我一件小事…";
const BUSY_MESSAGE = "当前正在处理上一件事";
const BLOCKED_MESSAGE = "暂时无法发送，请稍后再试";
type QuickInputSubmission = "submitted" | "busy" | "blocked";

export interface MountQuickInputViewOptions {
	conversationStore?: ConversationSessionStore;
	aiSettingsStore?: AiSettingsStore;
	/** 测试 / 宿主注入的 AI 持久化 bootstrap；缺省复用窗口级共享实例。 */
	aiPersistenceBootstrap?: AiPersistenceBootstrapHandle;
	readCredentialStatus?: AiCredentialStatusReader;
	suiteId?: string;
	preferencesService?: PetPreferencesRepositoryService;
	installedAssetRegistry?: InstalledAssetRegistry;
	hostedChat?: HostedChatClient | null;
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

async function createDefaultConversationStore(): Promise<ConversationSessionStore | undefined> {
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
	};
}

// Preview and submission must agree about legacy history and other companions.
async function readQuickInputTarget(
	store: ConversationSessionStore,
	client: HostedChatClient,
	suiteId: string,
	newSession = false,
) {
	const activeId = await store.getActiveSessionId();
	const session = !newSession && activeId ? await store.getSession({ sessionId: activeId }) : undefined;
	const snapshot = session?.suiteId === suiteId ? await client.list(suiteId, session.id) : undefined;
	const resumable = session?.suiteId === suiteId && (!session.messages.length || (snapshot?.turns.length ?? 0) > 0);
	return { activeId, session: resumable ? session : undefined, turns: snapshot?.turns };
}

/**
 * The quick input submits to the host. Hiding or disposing the window after
 * admission leaves the host running the turn.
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

	const hideWindow = options.hideWindow ?? (() => { void hidePetQuickInputWindow(); });
	const onOpenChat = options.onOpenChat ?? ((focusTarget) => { void openPetChatWindow({ focusTarget }); });
	const onOpenDemoChat = options.onOpenDemoChat ?? (() => { void openPetChatWindow({ demoMode: true }); });
	// ZP-2026-0086：首启向导记录 store。记录读取失败按"从未交互"处理
	// （fail-open），不影响发送链路；决策在使用时按当前 settings store 实时计算。
	const firstRunSetupRecordStore = options.firstRunSetupRecordStore
		?? await createDefaultAiFirstRunSetupRecordStore().catch(() => undefined);

	root.innerHTML = `
		<div class="quick-input-surface" data-quick-input-surface>
			<div class="quick-input-surface__composer" data-tauri-drag-region>
				<textarea id="quick-input-text" class="pet-ui-borderless-textarea quick-input-surface__textarea" data-quick-input-text
					rows="2" placeholder="${EMPTY_PLACEHOLDER}" aria-describedby="quick-input-target quick-input-hint"></textarea>
				<div class="quick-input-surface__portrait" data-tauri-drag-region="deep">
					<span data-quick-input-initial aria-hidden="true"></span>
					<img data-quick-input-avatar alt="" draggable="false" hidden>
				</div>
				<button class="pet-ui-icon-button quick-input-surface__close" type="button" data-quick-input-close aria-label="收起快速输入" title="收起 (Esc)">×</button>
			</div>
			<div class="quick-input-surface__status" data-quick-input-status role="status" aria-live="polite"></div>
			<div class="quick-input-surface__footer" data-tauri-drag-region>
				<div class="quick-input-surface__target" data-tauri-drag-region="deep">
					<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">
						<path d="M20.5 11.5c0 4.5-3.8 8-8.5 8-1.4 0-2.8-.3-4-.9l-4.5 1.8 1.3-4.5a7.6 7.6 0 0 1-1.3-4.4c0-4.5 3.8-8 8.5-8s8.5 3.5 8.5 8Z"/>
					</svg>
					<span id="quick-input-target" data-quick-input-target aria-live="polite"></span>
				</div>
				<div class="quick-input-surface__actions">
					<span class="quick-input-surface__hint" id="quick-input-hint">Shift+Enter 换行</span>
					<button class="pet-ui-button pet-ui-button--ghost quick-input-surface__new" type="button" data-quick-input-new hidden>在新对话发送</button>
					<button class="pet-ui-button pet-ui-button--primary quick-input-surface__submit" type="button" data-quick-input-submit aria-describedby="quick-input-target" title="Enter 发送，Shift+Enter 换行">发送<span class="quick-input-surface__return" aria-hidden="true">↵</span></button>
				</div>
			</div>
		</div>
	`;
	const input = root.querySelector<HTMLTextAreaElement>("[data-quick-input-text]")!;
	const targetElement = root.querySelector<HTMLElement>("[data-quick-input-target]")!;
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
	// null means a fresh conversation, undefined means the target isn't known yet.
	let selectedHostedSessionId: string | null | undefined;
	let selectionRevision = 0;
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
		const requiresChatWindow = turn.requiresChatWindow === true;
		const key = JSON.stringify([target.attemptId, stopping, stopFailed, requiresChatWindow]);
		if (key === hostedStatusKey) return;
		const openTurn = () => {
			hideWindow();
			onOpenChat({ sessionId: target.conversationId, messageId: target.attemptId });
		};
		setStatus(
			stopping ? "正在停止当前任务"
				: stopFailed ? "尚未停止，可以重试"
				: requiresChatWindow ? "请在聊天窗口继续"
				: BUSY_MESSAGE,
			{ label: "查看详情", run: openTurn },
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

	function renderTarget(session?: ConversationSession, pending?: string): void {
		selectedHostedSessionId = pending ? undefined : session?.id ?? null;
		const label = pending ?? (session?.title.trim() || "新对话");
		if (targetElement.textContent !== label) targetElement.textContent = label;
		targetElement.title = label;
		newChatButton.hidden = !session;
	}

	async function refreshHostedSelection(): Promise<void> {
		const revision = ++selectionRevision;
		const suiteId = currentIdentity.suiteId;
		if (!hostedChat || !conversationStore || !suiteId) return;
		const target = await readQuickInputTarget(conversationStore, hostedChat, suiteId).catch(() => undefined);
		if (disposed || revision !== selectionRevision || suiteId !== currentIdentity.suiteId) return;
		renderTarget(target?.session, target ? undefined : "暂时无法读取对话");
		renderHostedSelection();
	}

	function subscribeToHostedTurns(): void {
		unsubscribeHostedTurns?.();
		hostedTurns = [];
		const suiteId = currentIdentity.suiteId;
		renderTarget(undefined, hostedChat && conversationStore && suiteId ? "正在读取对话…" : undefined);
		stopErrors.clear();
		renderHostedSelection();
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
		return true;
	}

	function showModelBlocked(readiness: Pick<AiChatReadiness, "message" | "reason" | "configurationId" | "retryable">, newSession = false): void {
		if (renderFirstRunSetupStatus()) return;
		if (readiness.retryable) {
			setStatus(readiness.message, { label: "重试", run: () => { void submitCurrentDraft(newSession); } }, "blocked");
			return;
		}
		const editService = readiness.reason === "missing-key" || readiness.reason === "missing-address";
		const addModel = readiness.reason === "empty-pool";
		setStatus(readiness.message, {
			label: editService ? "编辑服务商" : addModel ? "添加模型" : readiness.reason === "disabled" ? "启用模型" : "打开 AI 设置",
			run: () => { void openPetConsoleWindow({ section: "ai",
				aiSetup: editService ? "edit-service" : addModel ? "add-model" : undefined,
				aiConfigurationId: editService ? readiness.configurationId : undefined,
			}); },
		}, "blocked");
	}

	async function submitHostedDraft(
		store: ConversationSessionStore,
		client: HostedChatClient,
		text: string,
		newSession: boolean,
		suiteId: string,
		preferences: PetPreferences | null | undefined,
		expectedTarget: string | null | undefined,
	): Promise<QuickInputSubmission | undefined> {
		const { activeId, session, turns } = await readQuickInputTarget(store, client, suiteId, newSession);
		if (disposed || suiteId !== currentIdentity.suiteId) {
			return "blocked";
		}
		if (!newSession) {
			// A reveal can finish while settings are loading. Respect the title the
			// user saw, and invalidate any preview that is still in flight.
			const shownTarget = expectedTarget === undefined ? selectedHostedSessionId : expectedTarget;
			++selectionRevision;
			renderTarget(session);
			if (shownTarget !== undefined && selectedHostedSessionId !== shownTarget) {
				setStatus("发送目标已变更，请确认后再发送。");
				return undefined;
			}
		}
		const conversationId = session?.id ?? `session-${crypto.randomUUID()}`;
		const settingsStore = aiSettingsStore;
		const pinnedSelection = session?.modelSelection;
		const readCredential = options.readCredentialStatus ?? (isAssistantDesktopAvailable() ? readAiCredentialStatus : undefined);
		const settingsVersion = () => pinnedSelection
			? JSON.stringify(resolveCurrentAiSettings(settingsStore, pinnedSelection))
			: JSON.stringify(resolveAiModelPoolCandidates(settingsStore));
		const initialVersion = settingsVersion();
		const isCurrent = () => !disposed && suiteId === currentIdentity.suiteId
			&& settingsStore === aiSettingsStore && initialVersion === settingsVersion();
		let settings;
		let readiness: AiChatReadiness;
		if (pinnedSelection) {
			settings = resolveCurrentAiSettings(settingsStore, pinnedSelection);
			readiness = resolveAiChatReadiness(settings, readCredential ? "checking" : "available");
			if (settings && readCredential && readiness.status === "checking") {
				try {
					readiness = resolveAiChatReadiness(settings, await readCredential(settings));
				} catch {
					readiness = resolveAiChatReadiness(settings, "unavailable");
				}
			}
		} else {
			const poolDefault = await resolveAiModelPoolReadiness(settingsStore, readCredential, isCurrent);
			if (!poolDefault) return "blocked";
			({ configuration: settings, readiness } = poolDefault);
		}
		if (!isCurrent()) return "blocked";
		if (!settings || readiness.status !== "ready") {
			if (pinnedSelection && !readiness.retryable) {
				setStatus(settings ? readiness.message : "此会话的模型已不可用，请在聊天窗口重新选择", {
					label: "打开对话选模", run: () => onOpenChat({ sessionId: conversationId }),
				}, "blocked");
			} else showModelBlocked(readiness, newSession);
			return undefined;
		}
		const firstModelSelection = pinnedSelection ? undefined : { configurationId: settings.id, modelId: settings.modelId };
		const context = captureHostedChatTurnContext({
			aiSettings: settings, aiSettingsStore: settingsStore, suiteId, preferences, installedAssetRegistry,
		});
		const submissionId = `quick-${crypto.randomUUID()}`;
		const previousTurn = session && turns?.length ? turns[turns.length - 1] : undefined;
		const continuationContext = createVisibleInterruptedTurnContext(previousTurn);
		const request = await context.prepareHosted(
			{ messages: [{ role: "user", content: text }], conversationId, messageId: submissionId }, text,
			continuationContext,
		);
		if (!isCurrent()) return "blocked";
		if (!session) await store.createSession({ id: conversationId, suiteId, titleSource: "default" });
		if (!isCurrent()) return "blocked";
		const admission = await client.submit({ suiteId, conversationId, submissionId, message: text,
			...(firstModelSelection ? { firstModelSelection } : {}),
		}, request);
		const { turn } = admission;
		if (admission.status === "busy") {
			renderHostedTurn(turn);
			return "busy";
		}
		const mayActivate = !session && suiteId === currentIdentity.suiteId
			&& await store.getActiveSessionId().catch(() => undefined) === activeId;
		await Promise.allSettled([
			...(mayActivate ? [store.setActiveSession({ sessionId: conversationId })] : []),
			store.updateSessionTitle({
				sessionId: conversationId,
				title: deriveFallbackSessionTitleFromFirstUserMessage({
					id: turn.messageId, role: "user", text, includeInAiHistory: true, createdAt: Date.parse(turn.createdAt),
				}),
				titleSource: "first-user-message",
				expectedTitleSources: ["default"],
			}),
		]);
		return "submitted";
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
		let submission: QuickInputSubmission | undefined;
		let suiteId: string | undefined;
		const expectedTarget = selectedHostedSessionId;
		try {
			const preferences = suiteIdOverride === undefined ? preferencesService?.getSnapshot() : undefined;
			if (preferences) applyPreferencesSnapshot(preferences);
			suiteId = currentIdentity.suiteId;

			// The settings window can save a model after this WebView has already loaded.
			if (aiSettingsStore?.refresh) {
				try {
					await aiSettingsStore.refresh();
				} catch {
					if (!disposed) setStatus("暂时无法读取 AI 配置，请重试。", undefined, "blocked");
					return;
				}
			}
			if (disposed || suiteId !== currentIdentity.suiteId || !checkReadiness()) return;

			if (!conversationStore || !hostedChat) {
				showModelBlocked({ message: "还没有可用的聊天配置" });
				return;
			}
			submission = suiteId
				? await submitHostedDraft(conversationStore, hostedChat, text.trim(), newSession, suiteId, preferences, expectedTarget)
				: "blocked";
		} catch {
			submission = "blocked";
		} finally {
			submitting = false;
			submitButton.disabled = false;
			newChatButton.disabled = false;
			input.removeAttribute("aria-busy");
		}
		if (!submission || disposed) return;

		if (submission === "submitted") {
			if (suiteId !== currentIdentity.suiteId) return;
			if (input.value === text) input.value = "";
			++selectionRevision;
			renderTarget(undefined, "正在读取对话…");
			setStatus("");
			hideWindow();
			return;
		}

		if (submission === "busy") {
			if (!hostedStatusKey) {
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
		},
		getInput: () => input,
		getStatusText: () => statusElement.textContent ?? "",
	};
}
