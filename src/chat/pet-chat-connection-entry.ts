import type { AiModelSelection, AiSettingsStore } from '../ai/ai-settings-store';
import type { ConversationSessionStore } from './conversation-store';
import { escapeHtml } from './chat-html';
import { getChatModelKey, getModelSwitchOptions } from './pet-chat-ai-routing-state';
import {
	createPetChatConnectionIntent,
	type PetChatConnectionIntent,
	type PetChatConnectionIntentResult,
	type PetChatConnectionSelection,
} from './pet-chat-connection-intent';
import type { PetChatDraftState } from './pet-chat-draft-state';
import type { PetChatPersistenceController } from './pet-chat-persistence-controller';
import { hasSessionContent, type PetChatSession } from './pet-chat-session-state';

const connectionIntentStoreOwners = new WeakMap<ConversationSessionStore, object>();

interface PetChatConnectionEntryOptions {
	root: HTMLElement;
	aiSettingsStore: AiSettingsStore | undefined;
	conversationStore: ConversationSessionStore | undefined;
	persistence: Pick<PetChatPersistenceController, 'hasPendingWrites' | 'flush' | 'ensureSessionPersisted'>;
	initialIntent?: PetChatConnectionIntent;
	initialResult?: PetChatConnectionIntentResult;
	onResult?: (result: PetChatConnectionIntentResult, intent: PetChatConnectionIntent) => void;
	onRetry?: (intent: PetChatConnectionIntent) => void;
	getHistoryLoadStatus: () => 'idle' | 'loading' | 'ready' | 'failed';
	waitForHistory: () => Promise<void>;
	isConfigurationUnavailable: boolean;
	isDisposed: () => boolean;
	isChatBusy: () => boolean;
	getDraft: () => Pick<PetChatDraftState, 'text' | 'attachments'>;
	isEditing: () => boolean;
	getActiveSession: () => PetChatSession;
	getLastWorkId: () => string | undefined;
	getSuiteId: () => string | undefined;
	usesDualHistory: boolean;
	createSession: () => PetChatSession;
	onCommitted: (session: PetChatSession) => void;
	setModelMenuOpen: (open: boolean) => void;
	refreshStore: () => Promise<void>;
	refreshReadiness: () => Promise<void>;
	render: (options: { preserveMessageScroll: boolean }) => void;
}

export function createPetChatConnectionEntry({
	root, aiSettingsStore, conversationStore, persistence, initialIntent, initialResult, onResult, onRetry,
	getHistoryLoadStatus, waitForHistory, isConfigurationUnavailable, isDisposed, isChatBusy, getDraft,
	isEditing, getActiveSession, getLastWorkId, getSuiteId, usesDualHistory, createSession, onCommitted,
	setModelMenuOpen, refreshStore, refreshReadiness, render,
}: PetChatConnectionEntryOptions) {
	const connectionIntentStoreOwner = {};
	if (conversationStore) connectionIntentStoreOwners.set(conversationStore, connectionIntentStoreOwner);
	let pendingConnectionIntent: {
		intent: PetChatConnectionIntent;
		phase: 'preparing' | 'selecting' | 'committing';
	} | undefined;
	let connectionIntentRevision = 0;
	const connectionIntentResults = new Map<string, PetChatConnectionIntentResult>();
	let initialConnectionIntentApplied = Boolean(initialResult && initialResult.status !== 'needs-model');
	let connectionIntentFailure = initialResult?.status === 'unavailable' ? initialResult : undefined;
	let connectionIntentNotice = initialResult?.status === 'busy' ? initialResult : undefined;
	const connectionIntentPromises = new Map<string, Promise<PetChatConnectionIntentResult>>();
	const connectionIntentInputs = new Map<string, PetChatConnectionIntent>();
	if (initialIntent) {
		connectionIntentInputs.set(initialIntent.intentId, initialIntent);
		if (initialConnectionIntentApplied && initialResult) connectionIntentResults.set(initialIntent.intentId, initialResult);
	}
	function isConnectionIntentPending(): boolean {
		return Boolean(pendingConnectionIntent) || Boolean(initialIntent && !initialConnectionIntentApplied);
	}

	function recordConnectionIntentResult(result: PetChatConnectionIntentResult): PetChatConnectionIntentResult {
		const previous = connectionIntentResults.get(result.intentId);
		const explicitRecovery = result.status === 'cancelled' && (previous?.status === 'busy' || previous?.status === 'unavailable');
		if (previous && previous.status !== 'needs-model' && !explicitRecovery) return previous;
		connectionIntentResults.set(result.intentId, result);
		const intent = connectionIntentInputs.get(result.intentId);
		if (intent) onResult?.(result, intent);
		return result;
	}

	function getConnectionIntentBusyMessage(includePersistenceWrites = true): string | undefined {
		if (isChatBusy() || (includePersistenceWrites && persistence.hasPendingWrites)) {
			return '当前对话正在生成、检查或保存，请完成后重新点击连接入口；本次切换未执行。';
		}
		if ((root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value ?? getDraft().text).length > 0 || getDraft().attachments.length > 0 || isEditing()) {
			return '原对话有未发送内容或正在编辑的消息，请先处理后重试；输入和对话已保留。';
		}
		return undefined;
	}

	function revealConnectionIntentNotice(): void {
		const notices = [...root.querySelectorAll<HTMLElement>('[data-chat-connection-intent-notice]')];
		const messages = root.querySelector<HTMLElement>('[data-chat-messages]');
		const previousBehavior = messages?.style.scrollBehavior;
		if (messages) messages.style.scrollBehavior = 'auto';
		notices[notices.length - 1]?.scrollIntoView?.({ block: 'nearest', behavior: 'auto' });
		if (messages) {
			if (previousBehavior) messages.style.scrollBehavior = previousBehavior;
			else messages.style.removeProperty('scroll-behavior');
		}
	}

	function finishConnectionIntent(
		intent: PetChatConnectionIntent,
		result: Omit<PetChatConnectionIntentResult, 'intentId'>,
	): PetChatConnectionIntentResult {
		const completed = recordConnectionIntentResult({ intentId: intent.intentId, ...result });
		if (pendingConnectionIntent?.intent.intentId === intent.intentId) {
			pendingConnectionIntent = undefined;
			setModelMenuOpen(false);
			if (result.status === 'busy') connectionIntentNotice = completed;
			else if (connectionIntentNotice?.intentId === intent.intentId) connectionIntentNotice = undefined;
			connectionIntentFailure = result.status === 'unavailable' ? completed : undefined;
			render({ preserveMessageScroll: true });
			revealConnectionIntentNotice();
			root.querySelector<HTMLTextAreaElement>(isEditing() ? '[data-chat-edit-input]' : '[data-chat-input]')?.focus({ preventScroll: true });
		}
		return completed;
	}

	function cancelConnectionIntent(): void {
		const result = connectionIntentFailure ?? connectionIntentNotice;
		const intent = pendingConnectionIntent?.intent ?? (result && connectionIntentInputs.get(result.intentId));
		if (pendingConnectionIntent?.phase === 'committing') return;
		connectionIntentRevision += 1;
		if (intent) recordConnectionIntentResult({ intentId: intent.intentId, status: 'cancelled' });
		pendingConnectionIntent = undefined;
		connectionIntentFailure = undefined;
		connectionIntentNotice = undefined;
		setModelMenuOpen(false);
		render({ preserveMessageScroll: true });
		root.querySelector<HTMLButtonElement>('[data-chat-model-switch]')?.focus({ preventScroll: true });
	}

	function getConnectionModelOptions(configurationId: string) {
		return aiSettingsStore ? getModelSwitchOptions(aiSettingsStore).filter((option) => option.configurationId === configurationId) : [];
	}

	function requestConnectionIntentRetry(): boolean {
		const result = connectionIntentFailure ?? connectionIntentNotice;
		const intent = result && connectionIntentInputs.get(result.intentId);
		if (!intent) return false;
		const retry = createPetChatConnectionIntent(intent.configurationId, undefined, intent.modelId);
		if (onRetry) onRetry(retry);
		else void applyConnectionIntent(retry);
		return true;
	}

	async function commitConnectionIntent(
		intent: PetChatConnectionIntent,
		selection: PetChatConnectionSelection,
		revision: number,
	): Promise<PetChatConnectionIntentResult> {
		selection = { configurationId: selection.configurationId, modelId: selection.modelId };
		const isCurrent = () => !isDisposed() && revision === connectionIntentRevision && pendingConnectionIntent?.intent.intentId === intent.intentId;
		if (!isCurrent()) return recordConnectionIntentResult({ intentId: intent.intentId, status: 'superseded' });
		const busyMessage = getConnectionIntentBusyMessage();
		if (busyMessage) return finishConnectionIntent(intent, { status: 'busy', message: busyMessage });
		if (selection.configurationId !== intent.configurationId
			|| (intent.modelId !== undefined && selection.modelId !== intent.modelId)
			|| !getConnectionModelOptions(intent.configurationId).some((option) => option.modelId === selection.modelId)) {
			return finishConnectionIntent(intent, { status: 'unavailable', message: '此连接或模型已不可用，请管理模型后重新点击连接入口。' });
		}
		const currentSession = getActiveSession();
		const previousSessionId = currentSession.id;
		const previousWorkId = currentSession.companionDay ? getLastWorkId() : previousSessionId;
		const previousLastUsedModel = aiSettingsStore?.getLastUsedModel() ?? null;
		const canReuse = !currentSession.companionDay && currentSession.suiteId === getSuiteId()
			&& currentSession.isHydrated !== false && !hasSessionContent(currentSession)
			&& currentSession.modelSelection?.configurationId === selection.configurationId
			&& currentSession.modelSelection.modelId === selection.modelId;
		const nextSession = canReuse ? currentSession : createSession();
		nextSession.modelSelection = { ...selection };
		pendingConnectionIntent!.phase = 'committing';
		render({ preserveMessageScroll: true });
		let lastUsedChanged = false;
		let activeChanged = false;
		try {
			await persistence.flush();
			if (!isCurrent()) throw new Error('Connection intent superseded');
			await persistence.ensureSessionPersisted(nextSession);
			if (!isCurrent()) throw new Error('Connection intent superseded');
			if (getConnectionIntentBusyMessage(false)) throw new Error('Conversation changed during intent');
			if (!getConnectionModelOptions(intent.configurationId).some((option) => option.modelId === selection.modelId)) throw new Error('Connection model became unavailable');
			aiSettingsStore!.setLastUsedModel(selection);
			lastUsedChanged = true;
			await aiSettingsStore?.flush?.();
			if (!isCurrent()) throw new Error('Connection intent superseded');
			if (getConnectionIntentBusyMessage(false)) throw new Error('Conversation changed during intent');
			if (!getConnectionModelOptions(intent.configurationId).some((option) => option.modelId === selection.modelId)) throw new Error('Connection model became unavailable');
			await conversationStore?.setActiveSession({ sessionId: nextSession.id });
			activeChanged = true;
			if (!isCurrent()) throw new Error('Connection intent superseded');
			onCommitted(nextSession);
			const result = finishConnectionIntent(intent, { status: 'applied', selection: { ...selection } });
			void refreshReadiness();
			return result;
		} catch {
			let canonicalActiveSessionId: string | undefined;
			try { canonicalActiveSessionId = await conversationStore?.getActiveSessionId(usesDualHistory ? getSuiteId() : undefined); } catch { /* Do not overwrite a selection whose ownership cannot be confirmed. */ }
			// A remount can adopt the store while an older request is still settling.
			const isStoreOwner = !conversationStore || connectionIntentStoreOwners.get(conversationStore) === connectionIntentStoreOwner;
			const ownsCanonicalSelection = isStoreOwner && (!conversationStore || canonicalActiveSessionId === nextSession.id || (!activeChanged && canonicalActiveSessionId === previousWorkId));
			if (lastUsedChanged && ownsCanonicalSelection && getChatModelKey(aiSettingsStore!.getLastUsedModel() ?? { configurationId: '', modelId: '' }) === getChatModelKey(selection)) {
				try { aiSettingsStore?.setLastUsedModel(previousLastUsedModel); await aiSettingsStore?.flush?.(); } catch { /* Keep the explicit entry blocked until retry. */ }
			}
			if (activeChanged && getActiveSession().id === previousSessionId && ownsCanonicalSelection) {
				try { await conversationStore?.setActiveSession({ sessionId: previousWorkId, ...(usesDualHistory ? { suiteId: getSuiteId() } : {}) }); } catch { /* The current window still retains its original conversation. */ }
			}
			if (!canReuse && (canonicalActiveSessionId !== nextSession.id || isStoreOwner)) {
				try { await conversationStore?.deleteSession({ sessionId: nextSession.id }); } catch { /* An unsent empty session may remain, but is never activated here. */ }
			}
			return isCurrent()
				? finishConnectionIntent(intent, { status: 'unavailable', message: '此连接的会话未能保存，发送已暂停；原对话已保留，请重试或返回原对话。' })
				: recordConnectionIntentResult({ intentId: intent.intentId, status: 'superseded' });
		}
	}

	function applyConnectionIntent(intent: PetChatConnectionIntent): Promise<PetChatConnectionIntentResult> {
		const prior = connectionIntentResults.get(intent.intentId);
		if (prior) return Promise.resolve(prior);
		const existingPromise = connectionIntentPromises.get(intent.intentId);
		if (existingPromise) return existingPromise;
		connectionIntentInputs.set(intent.intentId, { ...intent });
		const waitingForHistory = getHistoryLoadStatus() === 'loading';
		const busyMessage = getConnectionIntentBusyMessage(!waitingForHistory);
		if (busyMessage || pendingConnectionIntent?.phase === 'committing') {
			const result = recordConnectionIntentResult({ intentId: intent.intentId, status: 'busy', message: busyMessage ?? '连接会话正在保存，请完成后重新点击；本次切换未执行。' });
			connectionIntentNotice = result;
			render({ preserveMessageScroll: true });
			revealConnectionIntentNotice();
			root.querySelector<HTMLTextAreaElement>(isEditing() ? '[data-chat-edit-input]' : '[data-chat-input]')?.focus({ preventScroll: true });
			return Promise.resolve(result);
		}
		if (pendingConnectionIntent) recordConnectionIntentResult({ intentId: pendingConnectionIntent.intent.intentId, status: 'superseded' });
		const revision = ++connectionIntentRevision;
		pendingConnectionIntent = { intent: { ...intent }, phase: 'preparing' };
		connectionIntentFailure = undefined;
		connectionIntentNotice = undefined;
		setModelMenuOpen(false);
		render({ preserveMessageScroll: true });
		revealConnectionIntentNotice();
		const run = async (): Promise<PetChatConnectionIntentResult> => {
			await waitForHistory();
			const isCurrent = () => !isDisposed() && revision === connectionIntentRevision && pendingConnectionIntent?.intent.intentId === intent.intentId;
			if (!isCurrent()) return recordConnectionIntentResult({ intentId: intent.intentId, status: 'superseded' });
			if (waitingForHistory) {
				try { await persistence.flush(); }
				catch { return finishConnectionIntent(intent, { status: 'unavailable', message: '聊天记录尚未保存，无法切换此连接；请恢复存储后重试。' }); }
				if (!isCurrent()) return recordConnectionIntentResult({ intentId: intent.intentId, status: 'superseded' });
			}
			if (!aiSettingsStore || isConfigurationUnavailable || getHistoryLoadStatus() === 'failed') {
				return finishConnectionIntent(intent, { status: 'unavailable', message: '配置或聊天记录存储暂不可用，无法应用此连接；请恢复存储后重试。' });
			}
			try { await refreshStore(); }
			catch { return isCurrent() ? finishConnectionIntent(intent, { status: 'unavailable', message: '暂时无法读取此连接的 AI 配置，请重试或返回原对话。' }) : recordConnectionIntentResult({ intentId: intent.intentId, status: 'superseded' }); }
			if (!isCurrent()) return recordConnectionIntentResult({ intentId: intent.intentId, status: 'superseded' });
			const busy = getConnectionIntentBusyMessage();
			if (busy) return finishConnectionIntent(intent, { status: 'busy', message: busy });
			const modelOptions = getConnectionModelOptions(intent.configurationId);
			if (intent.modelId !== undefined) {
				const model = modelOptions.find((option) => option.modelId === intent.modelId);
				return model
					? commitConnectionIntent(intent, model, revision)
					: finishConnectionIntent(intent, { status: 'unavailable', message: '指定模型已删除或未启用，请管理模型后重试或返回原对话。' });
			}
			if (modelOptions.length === 0) return finishConnectionIntent(intent, { status: 'unavailable', message: '此连接已删除或没有启用的模型，请管理模型后重新点击连接入口。' });
			if (modelOptions.length === 1) return commitConnectionIntent(intent, modelOptions[0], revision);
			pendingConnectionIntent!.phase = 'selecting';
			setModelMenuOpen(true);
			render({ preserveMessageScroll: true });
			revealConnectionIntentNotice();
			root.querySelector<HTMLInputElement>('[data-chat-model-search]')?.focus({ preventScroll: true });
			return recordConnectionIntentResult({ intentId: intent.intentId, status: 'needs-model', message: '请选择此连接的聊天模型。' });
		};
		const promise = run().finally(() => connectionIntentPromises.delete(intent.intentId));
		connectionIntentPromises.set(intent.intentId, promise);
		return promise;
	}


	function selectModel(option: AiModelSelection | undefined): boolean {
		if (!option) {
			if (pendingConnectionIntent?.phase === 'selecting') finishConnectionIntent(pendingConnectionIntent.intent, { status: 'unavailable', message: '此连接或模型已不可用，请管理模型后重新点击连接入口。' });
			return true;
		}
		if (pendingConnectionIntent) {
			if (pendingConnectionIntent.phase !== 'selecting' || option.configurationId !== pendingConnectionIntent.intent.configurationId) return true;
			const { intent } = pendingConnectionIntent;
			const revision = connectionIntentRevision;
			pendingConnectionIntent.phase = 'preparing';
			setModelMenuOpen(false);
			render({ preserveMessageScroll: true });
			revealConnectionIntentNotice();
			void (async () => {
				try { await refreshStore(); }
				catch {
					if (revision === connectionIntentRevision && !isDisposed()) finishConnectionIntent(intent, { status: 'unavailable', message: '暂时无法读取此连接的 AI 配置，请重试或返回原对话。' });
					return;
				}
				if (revision !== connectionIntentRevision || isDisposed()) return;
				await commitConnectionIntent(intent, option, revision);
			})();
			return true;
		}
		if (connectionIntentFailure || connectionIntentNotice) cancelConnectionIntent();
		return false;
	}

	function renderNotices(): string[] {
		const notices: string[] = [];
		if (pendingConnectionIntent) {
			const message = pendingConnectionIntent.phase === 'selecting' ? '请选择此连接的聊天模型，或取消返回原对话。' : '正在准备此连接的聊天会话…';
			notices.push(`<div class="pet-chat-history-notice" data-chat-connection-intent-notice role="status">${escapeHtml(message)}${pendingConnectionIntent.phase !== 'committing' ? '<div class="pet-chat-history-notice__actions"><button class="pet-ui-pill-action" data-chat-connection-intent-cancel type="button">返回原对话</button></div>' : ''}</div>`);
		}
		for (const result of [connectionIntentFailure, connectionIntentNotice]) {
			if (!result?.message) continue;
			notices.push(`<div class="pet-chat-history-notice" data-chat-connection-intent-notice role="status">${escapeHtml(result.message)}${!pendingConnectionIntent ? '<div class="pet-chat-history-notice__actions"><button class="pet-ui-pill-action" data-chat-connection-intent-retry type="button">重试连接入口</button><button class="pet-ui-pill-action" data-chat-connection-intent-cancel type="button">返回原对话</button></div>' : ''}</div>`);
		}
		return notices;
	}

	function startInitial(): boolean {
		if (connectionIntentFailure || connectionIntentNotice) void waitForHistory().then(revealConnectionIntentNotice);
		if (initialIntent && !initialConnectionIntentApplied) {
			initialConnectionIntentApplied = true;
			void applyConnectionIntent(initialIntent);
			return true;
		}
		return false;
	}

	return {
		apply: applyConnectionIntent,
		cancel: cancelConnectionIntent,
		retry: requestConnectionIntentRetry,
		isPending: isConnectionIntentPending,
		isBusy: () => Boolean(getConnectionIntentBusyMessage()) || pendingConnectionIntent?.phase === 'committing',
		get pending() { return pendingConnectionIntent; },
		get failure() { return connectionIntentFailure; },
		get notice() { return connectionIntentNotice; },
		selectModel,
		renderNotices,
		startInitial,
		revealNotice: revealConnectionIntentNotice,
		configurationChanged() {
			if (pendingConnectionIntent?.phase === 'selecting' && getConnectionModelOptions(pendingConnectionIntent.intent.configurationId).length === 0) {
				finishConnectionIntent(pendingConnectionIntent.intent, { status: 'unavailable', message: '此连接已删除或没有启用的模型，请管理模型后重新点击连接入口。' });
			}
		},
		invalidate() { connectionIntentRevision += 1; },
		resetForSuiteSwitch() {
			if (pendingConnectionIntent) recordConnectionIntentResult({ intentId: pendingConnectionIntent.intent.intentId, status: 'superseded' });
			connectionIntentRevision += 1;
			pendingConnectionIntent = undefined;
			connectionIntentFailure = undefined;
			connectionIntentNotice = undefined;
		},
	};
}
