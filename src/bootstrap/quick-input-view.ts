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
	RECEIPT_PENDING,
	createVisibleInterruptedTurnContext,
	type HostedChatClient,
	type HostedTurn,
} from "../chat/hosted-chat";
import { captureHostedChatTurnContext } from "../chat/pet-chat-hosted-turn-context";
import { companionSubmission, resolveCompanionForSend } from "../chat/companion-chat";
import type { CompanionTarget } from "../chat/hosted-chat";
import { resolveCurrentAiSettings } from "../chat/pet-chat-ai-routing-state";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { openPetConsoleWindow } from "../shell/pet-console-window";
import { openPetChatWindow, type PetChatFocusTarget } from "../shell/pet-chat-window";
import { hidePetQuickInputWindow, quickInputHost, type QuickInputHost, type QuickInputIntent, type FirstMeetingResult } from "../shell/pet-quick-input-window";
import { isTauriRuntime } from "../shell/runtime-environment";
import { createFirstMeetingInput } from "./quick-input-first-meeting";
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
	aiSettingsStore?: AiSettingsStore;
	/** 测试 / 宿主注入的 AI 持久化 bootstrap；缺省复用窗口级共享实例。 */
	aiPersistenceBootstrap?: AiPersistenceBootstrapHandle;
	readCredentialStatus?: AiCredentialStatusReader;
	suiteId?: string;
	preferencesService?: PetPreferencesRepositoryService;
	installedAssetRegistry?: InstalledAssetRegistry;
	hostedChat?: HostedChatClient | null;
	onOpenChat?: (target: PetChatFocusTarget) => void;
	onSelectCompanionModel?: () => void;
	/** ZP-2026-0086：演示模式入口（缺省以 demo 参数打开聊天窗口；测试注入）。 */
	onOpenDemoChat?: () => void;
	/** ZP-2026-0086：首启向导记录 store（测试注入；缺省按运行环境解析）。 */
	firstRunSetupRecordStore?: AiFirstRunSetupRecordStore;
	hideWindow?: () => void;
	quickInputHost?: QuickInputHost;
}

export interface QuickInputViewController {
	submitCurrentDraft(): Promise<void>;
	hide(): void;
	dispose(): void;
	getInput(): HTMLTextAreaElement | null;
	getStatusText(): string;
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

/**
 * The quick input submits to the host. Hiding or disposing the window after
 * admission leaves the host running the turn.
 */
export async function mountQuickInputView(
	root: HTMLElement,
	options: MountQuickInputViewOptions = {},
): Promise<QuickInputViewController> {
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

	const host = options.quickInputHost ?? (isTauriRuntime() && !options.hideWindow ? quickInputHost : undefined);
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
					rows="2" placeholder="${EMPTY_PLACEHOLDER}" aria-describedby="quick-input-recipient quick-input-hint"></textarea>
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
					<span id="quick-input-recipient" data-quick-input-recipient aria-live="polite"></span>
				</div>
				<div class="quick-input-surface__actions">
					<span class="quick-input-surface__hint" id="quick-input-hint">Shift+Enter 换行</span>
					<button class="pet-ui-button pet-ui-button--primary quick-input-surface__submit" type="button" data-quick-input-submit aria-describedby="quick-input-recipient" title="Enter 发送，Shift+Enter 换行">发送<span class="quick-input-surface__return" aria-hidden="true">↵</span></button>
				</div>
			</div>
		</div>
	`;
	const surface = root.querySelector<HTMLElement>("[data-quick-input-surface]")!;
	const composer = Array.from(surface.children);
	const input = root.querySelector<HTMLTextAreaElement>("[data-quick-input-text]")!;
	const recipientElement = root.querySelector<HTMLElement>("[data-quick-input-recipient]")!;
	const statusElement = root.querySelector<HTMLElement>("[data-quick-input-status]")!;
	const avatar = root.querySelector<HTMLImageElement>("[data-quick-input-avatar]")!;
	const initial = root.querySelector<HTMLElement>("[data-quick-input-initial]")!;
	const submitButton = root.querySelector<HTMLButtonElement>("[data-quick-input-submit]")!;
	const closeButton = root.querySelector<HTMLButtonElement>("[data-quick-input-close]")!;
	let intent: QuickInputIntent = { revision: 0, closed: false, request: null };
	let intentReady = !host;
	let intentRead = 0;
	let closing = false;
	let meeting: ReturnType<typeof createFirstMeetingInput> | undefined;
	let unsubscribeIntent: (() => void) | undefined;
	input.disabled = submitButton.disabled = !intentReady;

	function renderCompanion(): void {
		const name = currentIdentity.companionName ?? "当前桌宠";
		input.setAttribute("aria-label", `给${name}发消息`);
		avatar.parentElement!.title = name;
		recipientElement.textContent = name;
		recipientElement.title = name;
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
		if (previousSuiteId !== currentIdentity.suiteId) {
			if (previousSuiteId) drafts.set(previousSuiteId, input.value);
			input.value = drafts.get(currentIdentity.suiteId ?? "") ?? "";
			setStatus("");
			subscribeToHostedTurns();
			if (intent.request && intent.request.suiteId !== currentIdentity.suiteId) hide();
		}
	}

	let disposed = false;
	let submitting = false;
	let unsubscribeHostedTurns: (() => void) | undefined;
	let hostedStatusKey: string | undefined;
	let hostedTurns: readonly HostedTurn[] = [];
	const drafts = new Map<string, string>();
	let preview: CompanionTarget | undefined;
	let selectionRevision = 0;
	let suiteRevision = 0;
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
			onOpenChat({ suiteId: target.suiteId, sessionId: target.conversationId, messageId: target.attemptId });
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
		const active = hostedTurns.filter(turn => turn.companionDay && isHostedTurnActive(turn));
		for (const attemptId of stopErrors) {
			if (!active.some(turn => turn.target.attemptId === attemptId)) stopErrors.delete(attemptId);
		}
		renderHostedTurn(active[0]);
	}

	async function refreshHostedSelection(): Promise<void> {
		const revision = ++selectionRevision;
		const suiteId = currentIdentity.suiteId;
		if (!hostedChat?.resolveCompanion || !suiteId) return;
		const target = await hostedChat.resolveCompanion(suiteId).catch(() => undefined);
		if (disposed || revision !== selectionRevision || suiteId !== currentIdentity.suiteId) return;
		if (!input.value || !preview) preview = target;
		renderHostedSelection();
	}

	function subscribeToHostedTurns(): void {
		const revision = ++suiteRevision;
		unsubscribeHostedTurns?.();
		hostedTurns = [];
		const suiteId = currentIdentity.suiteId;
		preview = undefined;
		stopErrors.clear();
		renderHostedSelection();
		if (!hostedChat || !suiteId) return;
		unsubscribeHostedTurns = hostedChat.subscribe(suiteId, (snapshot) => {
			if (disposed || revision !== suiteRevision || snapshot.suiteId !== currentIdentity.suiteId) return;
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
		if (!intentReady || intent.closed || closing) return;
		if (meeting) {
			meeting.focus();
			return;
		}
		input.focus({ preventScroll: true });
		input.setSelectionRange(input.value.length, input.value.length);
	}

	function updateControls(): void {
		const blocked = !intentReady || intent.closed || closing;
		input.disabled = blocked || !!intent.request;
		submitButton.disabled = input.disabled || submitting;
		meeting?.setPending(blocked || intent.request?.suiteId !== currentIdentity.suiteId);
	}

	async function syncIntent(): Promise<void> {
		if (!host || disposed) return;
		const read = ++intentRead;
		intentReady = false;
		updateControls();
		try {
			unsubscribeIntent ??= await host.listen(() => { void syncIntent(); });
			const next = await host.read();
			if (disposed || read !== intentRead) return;
			if (next.revision !== intent.revision || (next.request && !meeting)) {
				meeting?.dispose();
				intent = next;
				closing = false;
				// Each opening gets fresh handlers. Late button clicks must never
				// fall through to the real composer after a shortcut takeover.
				meeting = next.request ? createFirstMeetingInput(next.request,
					() => { if (intent === next) void submitCurrentDraft(); },
					() => { if (intent === next) hide(); },
				) : undefined;
				if (meeting) surface.replaceChildren(meeting.panel);
				else surface.replaceChildren(...composer);
			}
			intentReady = true;
			updateControls();
			if (intent.request && intent.request.suiteId !== currentIdentity.suiteId) hide();
			else focusInput();
		} catch {
			if (disposed || read !== intentRead) return;
			if (meeting) meeting.showError("未能确认输入方式，请重新打开。");
			else setStatus("未能确认输入方式", { label: "重试", run: () => { void syncIntent(); } }, "blocked");
		}
	}

	async function closeIntent(choice: FirstMeetingResult["choice"]): Promise<void> {
		if (disposed || closing || intent.closed) return;
		if (!host) {
			if (options.hideWindow) options.hideWindow();
			else await hidePetQuickInputWindow();
			return;
		}
		const current = intent;
		closing = true;
		updateControls();
		try {
			const hidden = await host.close(current.revision, choice);
			if (disposed || current !== intent) return;
			if (hidden) {
				current.closed = true;
				meeting?.dispose();
			} else await syncIntent();
		} catch {
			if (disposed || current !== intent) return;
			if (meeting) meeting.showError("暂时无法收起，请重试或按 Esc 退出。");
			else setStatus("暂时无法收起，请重试。", undefined, "blocked");
		} finally {
			if (!disposed && current === intent) {
				closing = false;
				updateControls();
				focusInput();
			}
		}
	}

	function hideWindow(): void {
		if (!intent.request && intentReady) void closeIntent(null);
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

	function showModelBlocked(readiness: Pick<AiChatReadiness, "message" | "reason" | "configurationId" | "retryable">): void {
		if (renderFirstRunSetupStatus()) return;
		if (readiness.retryable) {
			setStatus(readiness.message, { label: "重试", run: () => { void submitCurrentDraft(); } }, "blocked");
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

	function showCompanionModelPicker(message: string): void {
		setStatus(message, {
			label: "重新选模", run() {
				// Re-read the explicit choice on return even with a retained draft.
				++selectionRevision;
				preview = undefined;
				setStatus("");
				hideWindow();
				if (options.onSelectCompanionModel) options.onSelectCompanionModel();
				else void openPetChatWindow({ selectCompanionModel: true });
			},
		}, "blocked");
	}

	async function submitHostedDraft(
		client: HostedChatClient,
		text: string,
		suiteId: string,
		preferences: PetPreferences | null | undefined,
		expected: CompanionTarget | undefined,
	): Promise<QuickInputSubmission | undefined> {
		const revision = suiteRevision;
		const opening = intent;
		const target = expected ?? await client.resolveCompanion?.(suiteId);
		if (!target || target.suiteId !== suiteId || disposed || suiteId !== currentIdentity.suiteId) return "blocked";
		const settingsStore = aiSettingsStore;
		const pinnedSelection = target.modelSelection;
		const readCredential = options.readCredentialStatus ?? (isAssistantDesktopAvailable() ? readAiCredentialStatus : undefined);
		const settingsVersion = () => pinnedSelection
			? JSON.stringify(resolveCurrentAiSettings(settingsStore, pinnedSelection))
			: JSON.stringify(resolveAiModelPoolCandidates(settingsStore));
		const initialVersion = settingsVersion();
		const isCurrent = () => !disposed && opening === intent && intentReady && !intent.closed && !closing
			&& revision === suiteRevision && suiteId === currentIdentity.suiteId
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
				showCompanionModelPicker(settings ? readiness.message : "陪伴模型已不可用，请重新选择");
			} else showModelBlocked(readiness);
			return undefined;
		}
		const selection = { configurationId: settings.id, modelId: settings.modelId };
		const submissionId = `quick-${crypto.randomUUID()}`;
		// ZP-2026-0225：主聊天按套组绑定，在同一会话里跨日延续。`companionDay` 只是
		// 「这是本宠主聊天」的标记（值为主聊天首次打开的本地日期），不是日期筛选；
		// 目标会话里上一轮若未完成，其可见文本随本次请求一并交给宿主。
		const current = await resolveCompanionForSend(client, target, selection);
		if (!isCurrent()) return "blocked";
		if (current.activeTarget) {
			const active = current.activeTarget;
			const turn = hostedTurns.find(t => t.target.attemptId === active.attemptId)
				?? (await client.list(suiteId, active.conversationId)).turns.find(t => t.target.attemptId === active.attemptId);
			if (isCurrent() && turn?.companionDay && isHostedTurnActive(turn)) renderHostedTurn(turn);
			return "busy";
		}
		const { conversationId } = current;
		const turns = current.exists ? (await client.list(suiteId, conversationId)).turns : [];
		const previous = turns[turns.length - 1];
		if (!isCurrent()) return "blocked";
		const context = captureHostedChatTurnContext({
			origin: "pet-quick-input",
			aiSettings: settings, aiSettingsStore: settingsStore, suiteId, preferences, installedAssetRegistry,
		});
		const request = await context.prepareHosted(
			{ messages: [{ role: "user", content: text }], conversationId, messageId: submissionId }, text,
			previous && previous.target.conversationId === conversationId ? createVisibleInterruptedTurnContext(previous) : undefined,
		);
		if (!isCurrent()) return "blocked";
		const admission = await client.submit({
			...companionSubmission(current, selection), submissionId, message: text,
		}, request);
		if (admission.status !== "busy") return "submitted";
		if (isCurrent() && admission.turn.companionDay) renderHostedTurn(admission.turn);
		return "busy";
	}

	async function submitCurrentDraft(): Promise<void> {
		if (disposed || !intentReady || intent.closed || closing) return;
		if (intent.request) {
			if (meeting?.choice && intent.request.suiteId === currentIdentity.suiteId) await closeIntent(meeting.choice);
			return;
		}
		if (submitting) return;
		const opening = intent;
		const text = input.value;
		if (!text.trim()) {
			if (hostedChat) renderHostedSelection();
			else setStatus("");
			return;
		}
		submitting = true;
		submitButton.disabled = true;
		input.setAttribute("aria-busy", "true");
		let submission: QuickInputSubmission | undefined;
		let suiteId: string | undefined;
		const expectedTarget = preview;
		const originalSuite = currentIdentity.suiteId;
		const originalRevision = suiteRevision;
		try {
			if (host && (await host.read()).revision !== opening.revision) {
				await syncIntent();
				return;
			}
			if (disposed || opening !== intent || closing || intent.closed || !intentReady) return;
			const preferences = suiteIdOverride === undefined ? preferencesService?.getSnapshot() : undefined;
			if (preferences) applyPreferencesSnapshot(preferences);
			suiteId = currentIdentity.suiteId;
			if (suiteId !== originalSuite) return;

			// The settings window can save a model after this WebView has already loaded.
			if (aiSettingsStore?.refresh) {
				try {
					await aiSettingsStore.refresh();
				} catch {
					if (!disposed) setStatus("暂时无法读取 AI 配置，请重试。", undefined, "blocked");
					return;
				}
			}
			if (disposed || opening !== intent || !intentReady || intent.closed || closing || originalRevision !== suiteRevision || !checkReadiness()) return;

			if (!hostedChat?.resolveCompanion) {
				showModelBlocked({ message: "还没有可用的聊天配置" });
				return;
			}
			submission = suiteId
				? await submitHostedDraft(hostedChat, text.trim(), suiteId, preferences, expectedTarget)
				: "blocked";
		} catch (error) {
			if (disposed || suiteId !== currentIdentity.suiteId) return;
			if (error instanceof Error && error.message === RECEIPT_PENDING) {
				setStatus(RECEIPT_PENDING, undefined, "blocked");
				return;
			}
			if (/companion-target-changed|hosted-model-selection-changed/.test(String(error))) {
				preview = undefined;
				void refreshHostedSelection();
				showCompanionModelPicker("陪伴记录或模型已变更，请确认后再发送");
				return;
			}
			submission = "blocked";
		} finally {
			submitting = false;
			updateControls();
			input.removeAttribute("aria-busy");
		}
		if (!submission || disposed) return;
		if (suiteId !== currentIdentity.suiteId) {
			if (submission === "submitted" && suiteId && drafts.get(suiteId) === text) drafts.delete(suiteId);
			return;
		}

		if (submission === "submitted") {
			if (input.value === text) input.value = "";
			++selectionRevision;
			preview = undefined;
			setStatus("");
			if (opening === intent) hideWindow();
			return;
		}

		if (submission === "busy") {
			if (!hostedStatusKey) {
				setStatus(BUSY_MESSAGE, undefined, "busy");
			}
			return;
		}

		setStatus(BLOCKED_MESSAGE, undefined, "blocked");
	}

	function hide(): void {
		void closeIntent(null);
	}

	function onKeyDown(event: KeyboardEvent): void {
		if (event.key === "Escape") {
			if (event.defaultPrevented || !root.isConnected) return;
			if (event.target !== document.body && !root.contains(event.target as Node)) return;
			event.preventDefault();
			hide();
			return;
		}
		if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) {
			return;
		}
		if (event.repeat && (root.contains(event.target as Node) || event.target === document.body)) {
			event.preventDefault();
			return;
		}
		if (meeting) {
			if (event.target !== document.body && !meeting.panel.contains(event.target as Node)) return;
			event.preventDefault();
			if (event.target instanceof HTMLButtonElement) event.target.click();
			else void submitCurrentDraft();
			return;
		}
		if (event.target !== input) return;
		event.preventDefault();
		void submitCurrentDraft();
	}

	// In WKWebView a mouse click on Send can leave the document body focused.
	document.addEventListener("keydown", onKeyDown);
	submitButton.addEventListener("click", () => { if (!intent.request) void submitCurrentDraft(); });
	closeButton.addEventListener("click", hideWindow);
	if (host) await syncIntent();
	// ZP-2026-0097.4：preferences reload 由 mountPetTheme 统一承接（含 suiteOverride）。
	const refreshOnReveal = () => {
		if (host) void syncIntent();
		else focusInput();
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
			document.removeEventListener("keydown", onKeyDown);
			window.removeEventListener("focus", focusListener);
			document.removeEventListener("visibilitychange", visibilityListener);
			unsubscribePreferences?.();
			unsubscribeAiPersistence?.();
			unsubscribeHostedTurns?.();
			unsubscribeIntent?.();
			meeting?.dispose();
			unmountPetTheme?.();
			if (defaultPreferencesState.ownedService) {
				preferencesService?.unmount();
			}
		},
		getInput: () => input,
		getStatusText: () => statusElement.textContent ?? "",
	};
}
