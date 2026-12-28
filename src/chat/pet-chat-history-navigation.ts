import type { ConversationSessionStore, SessionSummary } from './conversation-store';
import type { CompanionTarget, HostedChatClient } from './hosted-chat';
import type { PetChatLocateTarget } from './pet-chat-app';
import { firstVisibleMessage, prependPage, restoreVisibleMessage } from './pet-chat-companion-timeline';
import type { SuiteHistoryIdentity } from './pet-chat-hosted-snapshot';
import type { PetChatPersistenceController } from './pet-chat-persistence-controller';
import { hasSessionContent, hydrateConversationSessionSummary, type PetChatHistoryLoadStatus, type PetChatSession } from './pet-chat-session-state';

export type ChatOperationIdentity = Readonly<{ suiteId?: string; sessionId: string; generation: number }>;

interface HistoryNavigationOptions {
	root: HTMLElement;
	dual: boolean;
	hostedChat: HostedChatClient | undefined;
	conversationStore: ConversationSessionStore | undefined;
	persistence: Pick<PetChatPersistenceController, 'persistActiveSession'>;
	captureSuiteHistoryIdentity: () => SuiteHistoryIdentity;
	isCurrentSuiteHistoryIdentity: (identity: SuiteHistoryIdentity) => boolean;
	captureChatOperationIdentity: () => ChatOperationIdentity;
	isCurrentChatOperation: (identity: ChatOperationIdentity) => boolean;
	getActiveSession: () => PetChatSession;
	getSessionById: (id: string) => PetChatSession | undefined;
	getHistoryLoadStatus: () => PetChatHistoryLoadStatus;
	canRestoreSavedView: () => boolean;
	isDisposed: () => boolean;
	isNavigationBlocked: () => boolean;
	getCompanionTarget: () => CompanionTarget | undefined;
	setCompanionTarget: (target: CompanionTarget) => void;
	createSession: () => PetChatSession;
	getSessions: () => readonly PetChatSession[];
	registerSession: (session: PetChatSession) => void;
	replaceSession: (session: PetChatSession) => void;
	loadSessionSummaries: (identity: SuiteHistoryIdentity) => Promise<SessionSummary[] | undefined>;
	loadConversationSession: (id: string, beforeSequence?: number) => Promise<PetChatSession | undefined>;
	waitForHistory: () => Promise<void>;
	getSearchSequence: (id: string, messageId: string) => number | undefined;
	setHistoryNotice: (notice: string) => void;
	applyHydratedHistory: (rows: PetChatSession[], current: PetChatSession) => void;
	activateNavigationTarget: (session: PetChatSession) => void;
	pruneEmptyCompanionRows: (activeId: string) => void;
	addIfMissing: (session: PetChatSession) => void;
	onBeforeRenderNavigation: () => void;
	startHostedTitleTask: (id: string) => void;
	findRenderedMessage: (id: string) => HTMLElement | undefined;
	scrollMessagesToLatest: () => void;
	openModelMenu: () => void;
	syncHostedUnread: () => void;
	render: (options?: { preserveMessageScroll: boolean }) => void;
}

export function createPetChatHistoryNavigation({
	root, dual, hostedChat, conversationStore, persistence, captureSuiteHistoryIdentity, isCurrentSuiteHistoryIdentity,
	captureChatOperationIdentity, isCurrentChatOperation, getActiveSession, getSessionById, getHistoryLoadStatus,
	canRestoreSavedView, isDisposed, isNavigationBlocked, getCompanionTarget, setCompanionTarget, createSession, getSessions,
	registerSession, replaceSession, loadSessionSummaries, loadConversationSession, waitForHistory, getSearchSequence,
	setHistoryNotice, applyHydratedHistory, activateNavigationTarget, pruneEmptyCompanionRows, addIfMissing, onBeforeRenderNavigation,
	startHostedTitleTask, findRenderedMessage, scrollMessagesToLatest, openModelMenu, syncHostedUnread, render,
}: HistoryNavigationOptions) {
	let navigationRevision = 0;
	let lastWorkId: string | undefined;
	let loadingEarlier = false;
	const readingPositions = new Map<string, number>();

	function isReadingHistory(): boolean {
		const el = root.querySelector<HTMLElement>('[data-chat-messages]');
		return Boolean(el && el.scrollHeight - el.scrollTop - el.clientHeight > 48);
	}

	/** The main chat the host has bound, when it has records to show. */
	function mainChatId(): string | undefined {
		const target = getCompanionTarget();
		return target?.exists ? target.conversationId
			: getSessions().find((row) => row.companionDay && hasSessionContent(row))?.id;
	}

	function rememberView(): void {
		const { suiteId } = captureSuiteHistoryIdentity();
		if (!dual || getHistoryLoadStatus() !== 'ready' || !suiteId) return;
		try {
			root.ownerDocument.defaultView?.sessionStorage.setItem(`zpet.chat.view:${suiteId}`,
				JSON.stringify({ sessionId: getActiveSession().id, anchor: isReadingHistory() ? firstVisibleMessage(root)?.id : undefined }));
		} catch { /* A disabled session store only loses the reload position. */ }
	}

	function savedView(suiteId: string): { sessionId?: string; anchor?: string } {
		if (!canRestoreSavedView()) return {};
		try {
			const view = JSON.parse(root.ownerDocument.defaultView?.sessionStorage.getItem(`zpet.chat.view:${suiteId}`) ?? '{}');
			return typeof view.sessionId === 'string'
				? { sessionId: view.sessionId, anchor: typeof view.anchor === 'string' ? view.anchor : undefined }
				: {};
		} catch { return {}; }
	}

	function emptyMainChat(target: CompanionTarget): PetChatSession {
		return { ...createSession(), id: target.conversationId, companionDay: target.companionDay };
	}

	async function hydrateDualHistory(identity: SuiteHistoryIdentity): Promise<void> {
		const { suiteId } = identity;
		if (!suiteId || !conversationStore || !hostedChat?.resolveCompanion) throw new Error('missing-suite');
		const view = savedView(suiteId);
		const [target, work, selected] = await Promise.all([
			hostedChat.resolveCompanion(suiteId), loadSessionSummaries(identity), conversationStore.getActiveSessionId(suiteId),
		]);
		if (!isCurrentSuiteHistoryIdentity(identity) || !work) return;
		if (target.suiteId !== suiteId) throw new Error('active-suite-mismatch');
		// One main chat per suite: only the row the host bound counts as it.
		const rows = work.filter((row) => row.suiteId === suiteId && (!row.companionDay || row.id === target.conversationId))
			.map(hydrateConversationSessionSummary);
		lastWorkId = (rows.find((row) => !row.companionDay && row.id === selected) ?? rows.find((row) => !row.companionDay))?.id;
		// The remembered conversation wins; otherwise the main chat opens.
		const initialId = rows.find((row) => row.id === view.sessionId)?.id ?? (target.exists ? target.conversationId : undefined);
		const initial = initialId ? await loadConversationSession(initialId) : undefined;
		if (!isCurrentSuiteHistoryIdentity(identity)) return;
		if (initialId && !initial) throw new Error('missing-session');
		const current = initial ?? emptyMainChat(target);
		setCompanionTarget(target);
		applyHydratedHistory(rows, current);
		render();
		if (view.anchor) findRenderedMessage(view.anchor)?.scrollIntoView?.({ block: 'start' });
		startHostedTitleTask(current.id);
	}

	async function navigate(input: {
		focus?: boolean; selectModel?: boolean; latest?: boolean; locate?: PetChatLocateTarget; select?: string;
	} = {}): Promise<void> {
		const revision = ++navigationRevision;
		const scope = captureSuiteHistoryIdentity();
		const current = () => revision === navigationRevision && isCurrentSuiteHistoryIdentity(scope);
		if (input.focus && !getActiveSession().companionDay) root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.blur();
		await waitForHistory();
		if (!current() || !scope.suiteId || !hostedChat?.resolveCompanion) return;
		if (isNavigationBlocked()) {
			root.querySelector<HTMLElement>('[data-chat-input]')?.blur();
			setHistoryNotice('请先完成当前操作，再切换聊天。');
			render({ preserveMessageScroll: true });
			return;
		}
		const { locate } = input;
		try {
			if (locate?.suiteId && locate.suiteId !== scope.suiteId) throw new Error('wrong-suite');
			const target = await hostedChat.resolveCompanion(scope.suiteId);
			if (!current()) return;
			if (!target || target.suiteId !== scope.suiteId) throw new Error('wrong-suite');
			const selectMain = input.select && input.select === getCompanionTarget()?.conversationId;
			if (target.modelVersion >= (getCompanionTarget()?.modelVersion ?? 0)) setCompanionTarget(target);
			// Selecting the fixed row can open a blank main chat. Explicit message
			// targets must always resolve to their original persisted conversation.
			const id = locate?.sessionId ?? (input.latest || selectMain ? (target.exists ? target.conversationId : undefined) : input.select);
			const cached = id ? getSessionById(id) : undefined;
			let next = cached;
			const restorePage = input.select && id && cached?.isHydrated && readingPositions.has(id);
			if (id && !restorePage && (!cached?.isHydrated || hasSessionContent(cached) || !input.select || selectMain)) {
				next = await loadConversationSession(id);
				if (!current()) return;
				if (!next || (next.suiteId && next.suiteId !== scope.suiteId)) {
					throw new Error('missing-session');
				} else if (locate?.messageId && !next.messages.some((message) => message.id === locate.messageId)) {
					const sequence = getSearchSequence(id, locate.messageId);
					let cursor = sequence !== undefined ? sequence + 12 : next.messages[0]?.sequence;
					while (next.companionDay && cursor && cursor > 0) {
						const page = await loadConversationSession(id, cursor);
						if (!current()) return;
						if (!page?.messages.length) break;
						if (page.messages.some((message) => message.id === locate.messageId)) { next = page; break; }
						const first = page.messages[0]?.sequence;
						if (first === undefined || first >= cursor || sequence !== undefined) break;
						cursor = first;
					}
					if (!next.messages.some((message) => message.id === locate.messageId)) throw new Error('missing-message');
				}
				if (next) replaceSession(next);
			}
			if (!next) {
				next = emptyMainChat(target);
				registerSession(next);
				addIfMissing(next);
			}
			if (!current()) return;
			activateNavigationTarget(next);
			if (next.companionDay) pruneEmptyCompanionRows(next.id);
			if (!next.companionDay && next.suiteId === scope.suiteId) persistence.persistActiveSession(next.id);
			onBeforeRenderNavigation();
			render();
			const position = readingPositions.get(next.id);
			const scroller = root.querySelector<HTMLElement>('[data-chat-messages]');
			if (locate?.messageId) {
				const message = findRenderedMessage(locate.messageId);
				if (message) {
					message.scrollIntoView?.({ block: 'center', behavior: 'instant' });
					message.setAttribute('data-chat-located', '');
					message.tabIndex = -1;
					message.focus({ preventScroll: true });
				}
			} else if (scroller && position !== undefined && input.select) scroller.scrollTop = position;
			else scrollMessagesToLatest();
			if (input.selectModel) openModelMenu();
			else if (input.focus) root.querySelector<HTMLElement>('[data-chat-input]')?.focus({ preventScroll: true });
			syncReadingState();
		} catch {
			if (!current()) return;
			setHistoryNotice(locate ? '这条消息已不可用，可能已删除或切换了桌宠。' : '暂时无法切换聊天，请稍后再试。');
			root.querySelector<HTMLElement>('[data-chat-input]')?.blur();
			render({ preserveMessageScroll: true });
		}
	}

	async function openCompanion(input?: { focus?: boolean; selectModel?: boolean }): Promise<void> {
		if (dual) return navigate({ ...input, latest: true });
		if (input?.focus) root.querySelector<HTMLElement>('[data-chat-input]')?.focus();
	}

	/** The main chat loads one page at a time; this opens the page above the reader. */
	async function showEarlier(): Promise<void> {
		if (loadingEarlier) return;
		const active = getActiveSession();
		const cursor = active.messages[0]?.sequence;
		if (!active.companionDay || cursor === undefined || cursor <= 0) return;
		loadingEarlier = true;
		const revision = navigationRevision;
		const operation = captureChatOperationIdentity();
		const current = () => revision === navigationRevision && isCurrentChatOperation(operation);
		try {
			const anchor = firstVisibleMessage(root);
			const prefix = await loadConversationSession(active.id, cursor);
			if (!current()) return;
			if (prefix) replaceSession(prependPage(prefix, getSessionById(active.id) ?? active));
			render({ preserveMessageScroll: true });
			restoreVisibleMessage(root, anchor);
		} catch {
			if (!current()) return;
			setHistoryNotice('更早的聊天记录加载失败，请重试。');
			render({ preserveMessageScroll: true });
		} finally { loadingEarlier = false; }
	}

	function hasEarlierPages(active: PetChatSession): boolean {
		return Boolean(active.companionDay) && (active.messages[0]?.sequence ?? 0) > 0;
	}

	function renderEarlier(active: PetChatSession): string {
		return hasEarlierPages(active) ? '<button type="button" class="pet-ui-pill-action pet-chat-earlier" data-chat-earlier>查看更早的消息</button>' : '';
	}

	function syncReadingState() {
		if (!dual || isDisposed()) return;
		const latest = root.querySelector<HTMLButtonElement>('[data-chat-latest]');
		const current = getActiveSession();
		if (latest) latest.hidden = !isReadingHistory() && (current.id === mainChatId() || !mainChatId())
			&& (!current.currentMessageId || current.currentMessageId === current.messages[current.messages.length - 1]?.id);
		syncHostedUnread();
		rememberView();
	}


	function capturePosition(sessionId: string): void {
		const messages = root.querySelector<HTMLElement>('[data-chat-messages]');
		if (dual && messages?.dataset.conversationId === sessionId) {
		  if (messages.scrollHeight - messages.scrollTop - messages.clientHeight > 48) readingPositions.set(sessionId, messages.scrollTop);
		  else readingPositions.delete(sessionId);
		}
	}

	return {
		navigate,
		openCompanion,
		hydrateDualHistory,
		showEarlier,
		hasEarlierPages,
		renderEarlier,
		emptyMainChat,
		mainChatId,
		rememberView,
		isReadingHistory,
		syncReadingState,
		capturePosition,
		getLastWorkId: () => lastWorkId,
		noteActivatedSession(session: PetChatSession | undefined) {
			if (session && !session.companionDay) lastWorkId = session.id;
		},
		removeSession(sessionId: string) { readingPositions.delete(sessionId); },
		invalidate() { navigationRevision += 1; },
		resetForSuiteSwitch() {
			navigationRevision += 1;
			lastWorkId = undefined;
			readingPositions.clear();
		},
	};
}
