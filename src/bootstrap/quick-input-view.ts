import { resolveAiChatReadiness, type AiCredentialStatusReader } from "../ai/ai-chat-readiness";
import type { AiSettingsStore } from "../ai/ai-settings-store";
import { createTauriAppScopedAiSettingsStore } from "../ai/ai-settings-persistence";
import { createStorageAiSettingsStore } from "../ai/ai-settings-store";
import { createTauriAssistantClient, isAssistantDesktopAvailable, isAssistantTaskActive, type AssistantClient } from "../assistant/assistant-client";
import { emitPetChatPresenceFeedback } from "../chat/pet-chat-action-events";
import { emitPetQuickTurnSettled } from "../chat/pet-quick-turn-events";
import {
	createCompanionTurnCoordinator,
	type CompanionTurnDescriptor,
	type CompanionTurnSettledEvent,
	type CompanionTurnSubmission,
} from "../chat/companion-turn-coordinator";
import { createConversationTauriSqliteDriver, createConversationTauriSqliteStore } from "../chat/conversation-tauri-sqlite-store";
import type { ConversationStore } from "../chat/conversation-store";
import type { PetChatResponderFactory } from "../chat/pet-chat-reply-controller";
import { resolveCurrentAiSettings } from "../chat/pet-chat-ai-routing-state";
import type { AiChatPresenceFeedbackSignal } from "../chat/pet-chat-presence-feedback-router";
import { openPetConsoleWindow } from "../shell/pet-console-window";
import { openPetChatWindow } from "../shell/pet-chat-window";
import { hidePetQuickInputWindow, PET_QUICK_INPUT_WINDOW_LABEL } from "../shell/pet-quick-input-window";
import { bootstrapPetPreferences } from "../state/pet-preferences-bootstrap";
import { resolveActiveSuiteCompanionIdentity } from "../state/pet-suite-companion-identity";

const EMPTY_PLACEHOLDER = "想说什么，或者交给它一件小事…";
const BUSY_MESSAGE = "当前正在处理上一件事";
const BLOCKED_MESSAGE = "暂时无法发送，请稍后再试";

export interface MountQuickInputViewOptions {
	conversationStore?: ConversationStore;
	createResponder?: PetChatResponderFactory;
	aiSettingsStore?: AiSettingsStore;
	readCredentialStatus?: AiCredentialStatusReader;
	suiteId?: string;
	assistantClient?: AssistantClient;
	onSubmitted?: (turn: CompanionTurnDescriptor) => void;
	onTurnSettled?: (event: CompanionTurnSettledEvent) => void;
	onPresenceSignal?: (signal: AiChatPresenceFeedbackSignal, turn: CompanionTurnDescriptor) => void | Promise<void>;
	onOpenChat?: () => void;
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

async function resolveDefaultAiSettingsStore(): Promise<AiSettingsStore | undefined> {
	if (typeof window === "undefined") {
		return undefined;
	}

	if ("__TAURI_INTERNALS__" in window || "__TAURI__" in window) {
		try {
			return await createTauriAppScopedAiSettingsStore({ legacyStorage: window.localStorage });
		} catch {
			// Fall back to WebView-local settings below.
		}
	}

	return createStorageAiSettingsStore(window.localStorage);
}

async function resolveDefaultSuiteIdentity(): Promise<{ suiteId?: string; companionName?: string }> {
	try {
		const bootstrap = await bootstrapPetPreferences();
		if (bootstrap.status !== "ready") {
			return {};
		}
		const preferences = bootstrap.service.getSnapshot();
		if (!preferences) {
			return {};
		}
		const identity = resolveActiveSuiteCompanionIdentity(preferences, {});
		return { suiteId: identity.suiteId, companionName: identity.name };
	} catch {
		return {};
	}
}

/**
 * ZP-2026-0076 Wave 2: quick companion input surface.
 *
 * Functional MVP surface, deliberately free of visual design: a keyboard-first
 * composer that submits through the shared headless coordinator. Submitting
 * hides the window immediately without cancelling the running turn; closing
 * the surface never cancels a submitted task.
 */
export async function mountQuickInputView(
	root: HTMLElement,
	options: MountQuickInputViewOptions = {},
): Promise<QuickInputViewController> {
	const conversationStore = options.conversationStore ?? await createDefaultConversationStore();
	const aiSettingsStore = options.aiSettingsStore ?? await resolveDefaultAiSettingsStore();
	const defaultIdentity = options.suiteId === undefined ? await resolveDefaultSuiteIdentity() : {};
	const suiteId = options.suiteId ?? defaultIdentity.suiteId;
	const companionName = defaultIdentity.companionName ?? "当前桌宠";
	const assistantClient = options.assistantClient
		?? (isAssistantDesktopAvailable() ? createTauriAssistantClient() : undefined);

	const lazyCreateResponder: PetChatResponderFactory | undefined = options.createResponder
		?? (aiSettingsStore
			? async (settings) => {
					const { createDefaultPetChatAiResponder } = await import("../chat/pet-chat-ai-responder");
					return createDefaultPetChatAiResponder({ aiSettings: settings });
				}
			: undefined);

	const hideWindow = options.hideWindow ?? (() => { void hidePetQuickInputWindow(); });
	const onOpenChat = options.onOpenChat ?? (() => { void openPetChatWindow(); });

	function defaultOnPresenceSignal(signal: AiChatPresenceFeedbackSignal): void {
		try {
			void emitPetChatPresenceFeedback(signal, { sourceWindow: PET_QUICK_INPUT_WINDOW_LABEL }).catch(() => {
				// Presence delivery is best effort; the turn itself continues.
			});
		} catch {
			// A missing Tauri runtime (tests, browser fallback) must not break the turn.
		}
	}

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

	const coordinator = conversationStore
		? createCompanionTurnCoordinator({
				conversationStore,
				getSuiteId: () => suiteId,
				createResponder: lazyCreateResponder,
				getAiSettings: (session) => resolveCurrentAiSettings(aiSettingsStore, session?.modelSelection),
				isActiveWorkTask: assistantClient && suiteId
					? async () => {
							try {
								const snapshot = await assistantClient.snapshot(suiteId);
								return snapshot.tasks.some(isAssistantTaskActive);
							} catch {
								return false;
							}
						}
					: undefined,
				onPresenceSignal: options.onPresenceSignal ?? ((signal) => defaultOnPresenceSignal(signal)),
				onTurnSettled: options.onTurnSettled ?? defaultOnTurnSettled,
			})
		: undefined;

	root.innerHTML = `
		<div class="quick-input-surface" data-quick-input-surface>
			<label class="quick-input-surface__label" for="quick-input-text">${companionName}</label>
			<textarea id="quick-input-text" class="quick-input-surface__textarea" data-quick-input-text
				rows="3" placeholder="${EMPTY_PLACEHOLDER}"></textarea>
			<div class="quick-input-surface__footer">
				<span class="quick-input-surface__status" data-quick-input-status role="status" aria-live="polite"></span>
				<span class="quick-input-surface__hint">Enter 发送 · Shift+Enter 换行 · Esc 关闭</span>
			</div>
		</div>
	`;
	const input = root.querySelector<HTMLTextAreaElement>("[data-quick-input-text]")!;
	const statusElement = root.querySelector<HTMLElement>("[data-quick-input-status]")!;

	let disposed = false;
	let submitting = false;

	function setStatus(message: string, action?: { label: string; run: () => void }): void {
		statusElement.replaceChildren();
		if (message) {
			statusElement.append(document.createTextNode(message));
		}
		statusElement.querySelector("[data-quick-input-action]")?.remove();
		if (action) {
			const button = document.createElement("button");
			button.type = "button";
			button.dataset.quickInputAction = "true";
			button.textContent = action.label;
			button.addEventListener("click", action.run);
			statusElement.append(button);
		}
	}

	function focusInput(): void {
		input.focus({ preventScroll: true });
		input.setSelectionRange(input.value.length, input.value.length);
	}

	function checkReadiness(): boolean {
		if (!coordinator || !lazyCreateResponder) {
			setStatus("还没有可用的聊天配置", { label: "打开 AI 设置", run: () => { void openPetConsoleWindow({ section: "ai" }); } });
			return false;
		}
		if (aiSettingsStore) {
			const settings = resolveCurrentAiSettings(aiSettingsStore, undefined);
			const readiness = resolveAiChatReadiness(settings, "available");
			if (readiness.status !== "ready") {
				setStatus(readiness.message || "先完成 AI 连接配置", { label: "打开 AI 设置", run: () => { void openPetConsoleWindow({ section: "ai" }); } });
				return false;
			}
		}
		return true;
	}

	async function submitCurrentDraft(): Promise<void> {
		if (disposed || submitting) {
			return;
		}
		const text = input.value;
		if (!text.trim()) {
			setStatus("");
			return;
		}
		if (!checkReadiness()) {
			return;
		}

		submitting = true;
		let submission: CompanionTurnSubmission;
		try {
			submission = await coordinator!.submit({ text, entryPoint: "quick-input" });
		} catch {
			submission = { status: "blocked", reason: "store-unavailable" };
		} finally {
			submitting = false;
		}

		if (submission.status === "submitted") {
			input.value = "";
			setStatus("");
			options.onSubmitted?.(submission.turn);
			hideWindow();
			return;
		}

		if (submission.status === "busy") {
			setStatus(BUSY_MESSAGE, { label: "查看详情", run: onOpenChat });
			return;
		}

		setStatus(BLOCKED_MESSAGE);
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
		if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) {
			return;
		}
		event.preventDefault();
		void submitCurrentDraft();
	}

	input.addEventListener("keydown", onKeyDown);
	const focusListener = () => focusInput();
	window.addEventListener("focus", focusListener);
	document.addEventListener("visibilitychange", focusListener);

	focusInput();

	return {
		submitCurrentDraft,
		hide,
		dispose() {
			disposed = true;
			window.removeEventListener("focus", focusListener);
			document.removeEventListener("visibilitychange", focusListener);
			coordinator?.dispose();
		},
		getInput: () => input,
		getStatusText: () => statusElement.textContent ?? "",
	};
}
