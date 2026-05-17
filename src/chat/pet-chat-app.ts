import type { AiChatErrorKind, AiChatEvent, AiPetActionSuggestedEvent, AiPetEmotionSuggestedEvent } from '../ai/ai-chat-events';
import type { AiTextOnlyChatMessage } from '../ai/ai-gateway';
import type { PetChatHistorySession, PetChatHistoryStore } from './pet-chat-history-store';

type PetChatMessageRole = 'pet' | 'user';

interface PetChatMessage {
  id: string;
  role: PetChatMessageRole;
  text: string;
  includeInAiHistory: boolean;
  createdAt: number;
  parentId?: string;
}

interface PetChatSession {
	id: string;
	title?: string;
	messages: PetChatMessage[];
	createdAt: number;
	updatedAt: number;
}

export interface PetChatResponderInput {
  messages: readonly AiTextOnlyChatMessage[];
}

export type PetChatResponder = (input: PetChatResponderInput) => AsyncIterable<AiChatEvent>;

export interface MountPetChatAppOptions {
  respond?: PetChatResponder;
  onPetEmotionSuggested?: (event: AiPetEmotionSuggestedEvent) => void;
  onPetActionSuggested?: (event: AiPetActionSuggestedEvent) => void;
  chatHistoryStore?: PetChatHistoryStore;
}

const SIMULATED_REPLY_DELAY_MS = 650;
const SIMULATED_REPLY = '我听到啦。等接上模型后，我就能更认真地陪你聊天了。';

const ERROR_MESSAGES: Record<AiChatErrorKind, string> = {
  'missing-credential': '需要先补充本机 AI 连接设置，然后我就能继续陪你聊天。',
  'invalid-credential': '当前 AI 连接设置没有通过验证，请检查后再试。',
  'provider-unavailable': '现在暂时连不上 AI 服务，稍后再试一次吧。',
  'model-unavailable': '当前模型暂时不可用，可以换一个模型后再试。',
  'rate-limited': 'AI 服务现在有点忙，请稍等一会儿再发消息。',
  'request-timeout': '这次 AI 回复等太久了，请稍后再试。',
  'unsupported-capability': '当前模型还不支持这类聊天请求。',
  unknown: 'AI 聊天遇到未知问题，请稍后再试。',
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderMessage(message: PetChatMessage): string {
  return `
    <article class="pet-chat-message pet-chat-message--${message.role}" data-chat-message="${message.role}" data-chat-message-id="${message.id}">
      <div class="pet-chat-message__avatar" aria-hidden="true">${message.role === 'pet' ? '宠' : '你'}</div>
      <div class="pet-chat-message__bubble">${escapeHtml(message.text).replace(/\n/g, '<br />')}</div>
    </article>
  `.trim();
}

function createSequentialId(prefix: string, value: number): string {
  return `${prefix}-${value}`;
}

function readSequentialIdNumber(prefix: string, value: string): number | undefined {
  if (!value.startsWith(`${prefix}-`)) {
    return undefined;
  }

  const numericPart = Number(value.slice(prefix.length + 1));

  return Number.isInteger(numericPart) && numericPart > 0 ? numericPart : undefined;
}

function findNextSequentialId(prefix: string, values: readonly string[]): number {
  const highest = values.reduce((currentHighest, value) => {
    const numericPart = readSequentialIdNumber(prefix, value);

    return numericPart && numericPart > currentHighest ? numericPart : currentHighest;
  }, 0);

  return highest + 1;
}

function getPersistedSessionTitle(session: PetChatSession): string {
	const customTitle = session.title?.trim();
	if (customTitle) {
		return customTitle;
	}

	const firstUserMessage = session.messages.find((message) => message.role === 'user');

	if (!firstUserMessage) {
    return '未命名会话';
  }

  return firstUserMessage.text.length > 18 ? `${firstUserMessage.text.slice(0, 18)}…` : firstUserMessage.text;
}

function toPersistedDate(value: number): string {
  return new Date(value).toISOString();
}

function fromPersistedDate(value: string): number {
  const timestamp = Date.parse(value);

  return Number.isFinite(timestamp) ? timestamp : Date.now();
}

function hydrateSession(session: PetChatHistorySession): PetChatSession {
	return {
		id: session.id,
		title: session.title,
		createdAt: fromPersistedDate(session.createdAt),
		updatedAt: fromPersistedDate(session.updatedAt),
		messages: session.messages.map((message) => ({
      id: message.id,
      role: message.role === 'user' ? 'user' : 'pet',
      text: message.content,
      includeInAiHistory: message.includeInAiHistory,
      createdAt: fromPersistedDate(message.createdAt),
      parentId: message.parentId,
    })),
  };
}

function getSessionTitle(session: PetChatSession, activeSessionId: string): string {
	const customTitle = session.title?.trim();
	if (customTitle) {
		return customTitle;
	}

	const firstUserMessage = session.messages.find((message) => message.role === 'user');
	if (!firstUserMessage) {
		return session.id === activeSessionId ? '当前会话' : '未命名会话';
  }

  return firstUserMessage.text.length > 18 ? `${firstUserMessage.text.slice(0, 18)}…` : firstUserMessage.text;
}

function getSessionPreview(session: PetChatSession): string {
  const latestMessage = session.messages[session.messages.length - 1];
  if (!latestMessage) {
    return '还没有消息';
  }

  const speaker = latestMessage.role === 'user' ? '你' : '宠';
  const text = latestMessage.text.length > 24 ? `${latestMessage.text.slice(0, 24)}…` : latestMessage.text;
  return `${speaker}：${text}`;
}

function getSessionPreviewParts(session: PetChatSession): { speaker: string; text: string } {
  const latestMessage = session.messages[session.messages.length - 1];
  if (!latestMessage) {
    return { speaker: '新', text: '还没有消息' };
  }

  return {
    speaker: latestMessage.role === 'user' ? '你' : '宠',
    text: latestMessage.text.length > 28 ? `${latestMessage.text.slice(0, 28)}…` : latestMessage.text,
  };
}

function padTwoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

function isSameLocalDate(left: Date, right: Date): boolean {
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate();
}

function formatSessionUpdatedAt(updatedAt: number, nowTimestamp = Date.now()): string {
  const updatedDate = new Date(updatedAt);
  const now = new Date(nowTimestamp);

  if (isSameLocalDate(updatedDate, now)) {
    return `${padTwoDigits(updatedDate.getHours())}:${padTwoDigits(updatedDate.getMinutes())}`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);

  if (isSameLocalDate(updatedDate, yesterday)) {
    return '昨天';
  }

  if (updatedDate.getFullYear() === now.getFullYear()) {
    return `${updatedDate.getMonth() + 1}月${updatedDate.getDate()}日`;
  }

  return `${updatedDate.getFullYear()}/${updatedDate.getMonth() + 1}/${updatedDate.getDate()}`;
}

function normalizeSessionSearch(value: string): string {
	return value.trim().toLocaleLowerCase();
}

function getSessionSearchText(session: PetChatSession, activeSessionId: string): string {
	return [
		getSessionTitle(session, activeSessionId),
		getSessionPreview(session),
		...session.messages.map((message) => message.text),
	]
		.join('\n')
		.toLocaleLowerCase();
}

function renderSessionRow(
	session: PetChatSession,
	activeSessionId: string,
	openMenuSessionId: string | undefined,
	isManagementDisabled: boolean,
): string {
	const title = getSessionTitle(session, activeSessionId);
	const isActive = session.id === activeSessionId;
	const isMenuOpen = session.id === openMenuSessionId;
	const escapedSessionId = escapeHtml(session.id);
	const menuId = `pet-chat-session-menu-${escapedSessionId}`;
	const preview = getSessionPreviewParts(session);
	const updatedAtIso = escapeHtml(toPersistedDate(session.updatedAt));
	const updatedAtLabel = formatSessionUpdatedAt(session.updatedAt);

	return `
		<div class="pet-chat-history__item" data-chat-session-item data-chat-session-active="${isActive ? 'true' : 'false'}">
			<button class="pet-chat-history__row" data-chat-session-row data-chat-session-id="${escapedSessionId}" type="button"${isActive ? ' aria-current="page"' : ''}>
				<span class="pet-chat-history__row-copy">
					<span class="pet-chat-history__row-heading">
						<strong>${escapeHtml(title)}</strong>
						<span class="pet-chat-history__row-side">
							<time datetime="${updatedAtIso}">${escapeHtml(updatedAtLabel)}</time>
						</span>
					</span>
					<span class="pet-chat-history__row-preview">
						<span class="pet-chat-history__row-speaker">${escapeHtml(preview.speaker)}</span>
						<small>${escapeHtml(preview.text)}</small>
					</span>
				</span>
			</button>
			<div class="pet-chat-history__menu-wrap">
				<button class="pet-chat-history__menu-trigger" data-chat-session-menu-trigger data-chat-session-id="${escapedSessionId}" type="button" aria-label="管理 ${escapeHtml(title)}" aria-haspopup="menu" aria-expanded="${isMenuOpen ? 'true' : 'false'}" aria-controls="${menuId}"${isManagementDisabled ? ' disabled' : ''}>⋯</button>
				<div id="${menuId}" class="pet-chat-history__menu pet-context-menu" role="menu"${isMenuOpen ? '' : ' hidden'}>
					<div class="pet-context-menu__group">
						<button class="pet-context-menu__action" data-chat-session-rename data-chat-session-id="${escapedSessionId}" type="button" role="menuitem">重命名</button>
						<div class="pet-context-menu__separator" role="separator"></div>
						<button class="pet-context-menu__action" data-chat-session-delete data-chat-session-id="${escapedSessionId}" data-destructive="true" type="button" role="menuitem">删除</button>
					</div>
				</div>
			</div>
		</div>
  `.trim();
}

function renderRenameDialog(session: PetChatSession | undefined, activeSessionId: string, renameDraft: string): string {
	if (!session) {
		return '';
	}

	const title = renameDraft || getSessionTitle(session, activeSessionId);

	return `
		<div class="pet-chat-dialog" data-chat-rename-dialog>
			<div class="pet-chat-dialog__scrim" data-chat-rename-cancel></div>
			<form class="pet-chat-dialog__panel" data-chat-rename-form role="dialog" aria-modal="true" aria-labelledby="pet-chat-rename-title">
				<div class="pet-chat-dialog__copy">
					<p class="pet-chat-dialog__eyebrow">RENAME</p>
					<h3 id="pet-chat-rename-title">重命名对话</h3>
					<p>给这段陪伴记录起一个更好找的名字，不会改动已有聊天消息。</p>
				</div>
				<label class="pet-chat-dialog__field">
					<span>对话名称</span>
					<input class="pet-chat-dialog__input" data-chat-rename-input name="title" value="${escapeHtml(title)}" maxlength="60" autocomplete="off" />
				</label>
				<div class="pet-chat-dialog__actions">
					<button class="pet-chat-dialog__button" data-chat-rename-cancel type="button">取消</button>
					<button class="pet-chat-dialog__button pet-chat-dialog__button--primary" data-chat-rename-save type="submit">保存</button>
				</div>
			</form>
		</div>
	`.trim();
}

function renderDeleteDialog(session: PetChatSession | undefined, activeSessionId: string): string {
	if (!session) {
		return '';
	}

	return `
		<div class="pet-chat-dialog" data-chat-delete-dialog>
			<div class="pet-chat-dialog__scrim" data-chat-delete-cancel></div>
			<section class="pet-chat-dialog__panel" role="dialog" aria-modal="true" aria-labelledby="pet-chat-delete-title" tabindex="-1">
				<div class="pet-chat-dialog__copy">
					<p class="pet-chat-dialog__eyebrow">DELETE</p>
					<h3 id="pet-chat-delete-title">删除“${escapeHtml(getSessionTitle(session, activeSessionId))}”？</h3>
					<p>这会永久删除该对话的本地聊天记录。删除后会自动切换到最近一段对话；如果没有剩余对话，会创建一段新的空白对话。</p>
				</div>
				<div class="pet-chat-dialog__actions">
					<button class="pet-chat-dialog__button" data-chat-delete-cancel type="button">取消</button>
					<button class="pet-chat-dialog__button pet-chat-dialog__button--danger" data-chat-delete-confirm type="button">删除对话</button>
				</div>
			</section>
		</div>
	`.trim();
}

export function mountPetChatApp(root: HTMLElement, options: MountPetChatAppOptions = {}): void {
  let nextMessageId = 1;
  let nextSessionId = 1;
	let thinkingSessionId: string | undefined;
	let openMenuSessionId: string | undefined;
	let renameSessionId: string | undefined;
	let renameDraft = '';
	let deleteSessionId: string | undefined;
	let activeSessionId = '';
	let draftText = '';
	let sessionSearchQuery = '';
  const respond = options.respond;
  const chatHistoryStore = options.chatHistoryStore;
  const persistedSnapshot = chatHistoryStore?.getSnapshot();
  const sessions: PetChatSession[] = persistedSnapshot
    ? persistedSnapshot.sessions.map(hydrateSession)
    : [];

  function syncNextIdsFromSessions(): void {
    nextSessionId = findNextSequentialId('session', sessions.map((session) => session.id));
    nextMessageId = findNextSequentialId('message', sessions.flatMap((session) => session.messages.map((message) => message.id)));
  }

  function createMessageId(): string {
    const id = createSequentialId('message', nextMessageId);

    nextMessageId += 1;
    return id;
  }

  function createSessionId(): string {
    const id = createSequentialId('session', nextSessionId);

    nextSessionId += 1;
    return id;
  }

  function persistSessions(): void {
    chatHistoryStore?.setSnapshot({
      schemaVersion: 1,
      activeSessionId,
      sessions: sessions.map((session) => ({
        id: session.id,
        title: getPersistedSessionTitle(session),
        createdAt: toPersistedDate(session.createdAt),
        updatedAt: toPersistedDate(session.updatedAt),
        currentMessageId: session.messages[session.messages.length - 1]?.id,
        messages: session.messages.map((message) => ({
          id: message.id,
          role: message.role === 'user' ? 'user' : 'assistant',
          content: message.text,
          createdAt: toPersistedDate(message.createdAt),
          parentId: message.parentId,
          includeInAiHistory: message.includeInAiHistory,
        })),
      })),
    });
  }

  function createInitialPetMessage(): PetChatMessage {
    const now = Date.now();
    const message: PetChatMessage = {
      id: createMessageId(),
      role: 'pet',
      text: '你好呀，我在这里。现在还是前端预览模式，但我已经准备好陪你聊天了。',
      includeInAiHistory: false,
      createdAt: now,
    };

    return message;
  }

  function createSession(): PetChatSession {
    const now = Date.now();
    const session: PetChatSession = {
      id: createSessionId(),
      messages: [createInitialPetMessage()],
      createdAt: now,
      updatedAt: now,
    };

    return session;
  }

  syncNextIdsFromSessions();

  const persistedActiveSession = persistedSnapshot?.activeSessionId
    ? sessions.find((session) => session.id === persistedSnapshot.activeSessionId)
    : undefined;
  const initialSession = persistedActiveSession ?? sessions[0] ?? createSession();
  if (sessions.length === 0) {
    sessions.push(initialSession);
  }
  activeSessionId = initialSession.id;

	function getActiveSession(): PetChatSession {
    const session = sessions.find((candidate) => candidate.id === activeSessionId);
    if (!session) {
      throw new Error('Expected active chat session to exist');
    }

    return session;
  }

	function getSessionById(sessionId: string | undefined): PetChatSession | undefined {
		return sessionId ? sessions.find((candidate) => candidate.id === sessionId) : undefined;
	}

  function getOrderedSessions(): PetChatSession[] {
    return [...sessions].sort((left, right) => right.updatedAt - left.updatedAt);
  }

	function getVisibleOrderedSessions(): PetChatSession[] {
		const query = normalizeSessionSearch(sessionSearchQuery);
		const orderedSessions = getOrderedSessions();

		if (!query) {
			return orderedSessions;
		}

		return orderedSessions.filter((session) => getSessionSearchText(session, activeSessionId).includes(query));
	}

	function render(): void {
		const activeSession = getActiveSession();
		const isThinking = thinkingSessionId === activeSession.id;
		const renameSession = getSessionById(renameSessionId);
		const deleteSession = getSessionById(deleteSessionId);
		const orderedSessions = getOrderedSessions();
		const visibleSessions = getVisibleOrderedSessions();
		const routeCapability = respond ? '文本 + AI 动作' : '文本聊天';
		const connectionSummary = respond ? 'AI Gateway 已连接 · 支持 AI 动作' : '本地模拟 · 文本聊天';
		const statusText = isThinking ? '正在思考' : respond ? 'AI 连接' : '本地模拟';
		const shouldShowIntro = activeSession.messages.length === 0;

		root.innerHTML = `
      <main class="pet-chat-shell">
        <aside class="pet-chat-history" data-chat-history-panel aria-label="聊天记录">
          <div class="pet-chat-history__header">
            <div>
              <p class="pet-chat-history__eyebrow">CONVERSATIONS</p>
              <h2 class="pet-chat-history__title">聊天记录</h2>
            </div>
            <button class="pet-chat-history__new" data-chat-new-session type="button"${thinkingSessionId ? ' disabled' : ''} aria-label="新建会话">＋</button>
          </div>
          <label class="pet-chat-history__search">
            <span>搜索会话</span>
            <input data-chat-session-search type="search" value="${escapeHtml(sessionSearchQuery)}" placeholder="搜索标题或消息" autocomplete="off" />
          </label>
			<nav class="pet-chat-history__list" data-chat-session-list aria-label="最近会话">
				${visibleSessions.length > 0 ? visibleSessions.map((session) => renderSessionRow(session, activeSessionId, openMenuSessionId, Boolean(thinkingSessionId))).join('') : `<p class="pet-chat-history__empty" data-chat-session-empty>${sessionSearchQuery ? '没有找到匹配的会话。' : '还没有更多会话。'}</p>`}
			</nav>
          <p class="pet-chat-history__summary" data-chat-history-summary>${visibleSessions.length} / ${orderedSessions.length} 段对话</p>
        </aside>
        <section class="pet-chat-workspace" data-chat-workspace>
          <header class="pet-chat-header">
            <div class="pet-chat-header__identity">
              <div class="pet-chat-header__avatar" aria-hidden="true">宠</div>
              <div>
                <h1 class="pet-chat-title">当前桌宠</h1>
                <p class="pet-chat-header__summary" data-chat-header-summary>${connectionSummary}</p>
              </div>
            </div>
            <div class="pet-chat-header__meta">
              <span class="pet-chat-status" data-chat-status data-chat-status-state="${isThinking ? 'thinking' : respond ? 'connected' : 'mock'}"><span class="pet-chat-status__dot" aria-hidden="true"></span><span data-chat-companion-state>${statusText}</span></span>
            </div>
          </header>
          ${shouldShowIntro ? `<section class="pet-chat-intro" data-chat-empty-note>
            <strong>和当前桌宠聊点什么。</strong>
            <span>${respond ? '已连接 AI Gateway；这里会展示模型的流式回复和可恢复错误。' : '当前还没有连接模型；这里先展示前端交互、思考状态和模板回复。'}</span>
          </section>` : ''}
          <section class="pet-chat-messages" data-chat-messages role="log" aria-label="聊天消息" aria-live="polite">
            ${activeSession.messages.map(renderMessage).join('')}
            ${isThinking ? '<article class="pet-chat-message pet-chat-message--pet" data-chat-typing><div class="pet-chat-message__avatar" aria-hidden="true">宠</div><div class="pet-chat-message__bubble pet-chat-message__bubble--typing">正在想怎么回答…</div></article>' : ''}
          </section>
          <form class="pet-chat-composer" data-chat-composer data-chat-composer-busy="${isThinking ? 'true' : 'false'}">
            <div class="pet-chat-composer__topline">
              <label class="pet-chat-composer__label" for="pet-chat-input">输入消息</label>
              <span data-chat-composer-capability>${respond ? '当前模型可建议桌宠动作' : `当前连接仅支持${routeCapability}`}</span>
            </div>
            <div class="pet-chat-composer__dock">
              <textarea id="pet-chat-input" class="pet-chat-input" data-chat-input rows="2" placeholder="和桌宠说点什么…">${escapeHtml(draftText)}</textarea>
              <button class="pet-chat-send" data-chat-send type="submit" disabled>${isThinking ? '思考中' : '发送'}</button>
            </div>
            <p class="pet-chat-composer__hint">${respond ? '通过 AI Gateway 发送；按 Enter 发送，Shift+Enter 换行。' : '前端模拟，不会发送到模型。按 Enter 发送，Shift+Enter 换行。'}</p>
          </form>
        </section>
		</main>
		${renderRenameDialog(renameSession, activeSessionId, renameDraft)}
		${renderDeleteDialog(deleteSession, activeSessionId)}
		`.trim();

		bindHistory();
		bindDialogs();
		bindComposer();
		scrollMessagesToLatest();
	}

	function closeConversationManagement(): void {
		openMenuSessionId = undefined;
		renameSessionId = undefined;
		renameDraft = '';
		deleteSessionId = undefined;
	}

	function openRenameDialog(sessionId: string): void {
		const session = getSessionById(sessionId);
		if (!session || thinkingSessionId) {
			return;
		}

		openMenuSessionId = undefined;
		renameSessionId = session.id;
		renameDraft = getSessionTitle(session, activeSessionId);
		deleteSessionId = undefined;
		render();
		const input = root.querySelector<HTMLInputElement>('[data-chat-rename-input]');
		input?.focus();
		input?.select();
	}

	function openDeleteDialog(sessionId: string): void {
		const session = getSessionById(sessionId);
		if (!session || thinkingSessionId) {
			return;
		}

		openMenuSessionId = undefined;
		renameSessionId = undefined;
		renameDraft = '';
		deleteSessionId = session.id;
		render();
		root.querySelector<HTMLElement>('[data-chat-delete-dialog] [role="dialog"]')?.focus();
	}

	function saveRenamedSession(input: HTMLInputElement): void {
		const session = getSessionById(renameSessionId);
		const title = input.value.trim();
		if (!session || !title) {
			input.focus();
			return;
		}

		session.title = title;
		closeConversationManagement();
		persistSessions();
		render();
	}

	function deletePendingSession(): void {
		const session = getSessionById(deleteSessionId);
		if (!session) {
			closeConversationManagement();
			render();
			return;
		}

		const wasActiveSession = session.id === activeSessionId;
		const remainingSessions = sessions.filter((candidate) => candidate.id !== session.id);
		sessions.splice(0, sessions.length, ...remainingSessions);

		if (wasActiveSession) {
			if (sessions.length === 0) {
				const nextSession = createSession();
				sessions.push(nextSession);
				activeSessionId = nextSession.id;
			} else {
				activeSessionId = getOrderedSessions()[0]?.id ?? sessions[0]?.id ?? '';
			}
		}

		if (wasActiveSession) {
			draftText = '';
		}
		closeConversationManagement();
		persistSessions();
		render();
	}

	function bindHistory(): void {
		const searchInput = root.querySelector<HTMLInputElement>('[data-chat-session-search]');
		searchInput?.addEventListener('input', () => {
			sessionSearchQuery = searchInput.value;
			render();
			const nextSearchInput = root.querySelector<HTMLInputElement>('[data-chat-session-search]');
			nextSearchInput?.focus();
			const cursorPosition = nextSearchInput?.value.length ?? 0;
			nextSearchInput?.setSelectionRange(cursorPosition, cursorPosition);
		});

		const newSessionButton = root.querySelector<HTMLButtonElement>('[data-chat-new-session]');
    newSessionButton?.addEventListener('click', () => {
      if (thinkingSessionId) {
        return;
      }

      const session = createSession();
      sessions.push(session);
      activeSessionId = session.id;
			draftText = '';
			sessionSearchQuery = '';
			openMenuSessionId = undefined;
			persistSessions();
			render();
		});

		root.querySelectorAll<HTMLButtonElement>('[data-chat-session-menu-trigger]').forEach((trigger) => {
			trigger.addEventListener('click', () => {
				const sessionId = trigger.dataset.chatSessionId;
				if (!sessionId || thinkingSessionId) {
					return;
				}

				openMenuSessionId = openMenuSessionId === sessionId ? undefined : sessionId;
				renameSessionId = undefined;
				deleteSessionId = undefined;
				render();
			});
		});

		root.querySelectorAll<HTMLButtonElement>('[data-chat-session-rename]').forEach((button) => {
			button.addEventListener('click', () => {
				const sessionId = button.dataset.chatSessionId;
				if (sessionId) {
					openRenameDialog(sessionId);
				}
			});
		});

		root.querySelectorAll<HTMLButtonElement>('[data-chat-session-delete]').forEach((button) => {
			button.addEventListener('click', () => {
				const sessionId = button.dataset.chatSessionId;
				if (sessionId) {
					openDeleteDialog(sessionId);
				}
			});
		});

		root.querySelectorAll<HTMLButtonElement>('[data-chat-session-row]').forEach((row) => {
			row.addEventListener('click', () => {
        const sessionId = row.dataset.chatSessionId;
        if (!sessionId || sessionId === activeSessionId) {
          return;
        }

			activeSessionId = sessionId;
			draftText = '';
			openMenuSessionId = undefined;
			persistSessions();
			render();
		});
	});
	}

	function bindDialogs(): void {
		root.querySelectorAll<HTMLElement>('[data-chat-rename-cancel], [data-chat-delete-cancel]').forEach((control) => {
			control.addEventListener('click', () => {
				closeConversationManagement();
				render();
			});
		});

		const renameForm = root.querySelector<HTMLFormElement>('[data-chat-rename-form]');
		renameForm?.addEventListener('submit', (event) => {
			event.preventDefault();
			const input = root.querySelector<HTMLInputElement>('[data-chat-rename-input]');
			if (input) {
				saveRenamedSession(input);
			}
		});
		renameForm?.addEventListener('keydown', (event) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				closeConversationManagement();
				render();
			}
		});

		root.querySelector<HTMLButtonElement>('[data-chat-delete-confirm]')?.addEventListener('click', () => {
			deletePendingSession();
		});

		root.querySelector<HTMLElement>('[data-chat-delete-dialog] [role="dialog"]')?.addEventListener('keydown', (event) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				closeConversationManagement();
				render();
			}
		});
	}

  function scrollMessagesToLatest(): void {
    const messagesElement = root.querySelector<HTMLElement>('[data-chat-messages]');
    if (!messagesElement) {
      return;
    }

    messagesElement.scrollTop = messagesElement.scrollHeight;
  }

  function queueSimulatedReply(sessionId: string): void {
    window.setTimeout(() => {
      const session = sessions.find((candidate) => candidate.id === sessionId);
      if (!session) {
        return;
      }

      thinkingSessionId = undefined;
      session.messages.push({
        id: createMessageId(),
        role: 'pet',
        text: SIMULATED_REPLY,
        includeInAiHistory: true,
        createdAt: Date.now(),
        parentId: session.messages[session.messages.length - 1]?.id,
      });
      session.updatedAt = Date.now();
      persistSessions();
      render();
    }, SIMULATED_REPLY_DELAY_MS);
  }

  function toAiMessages(session: PetChatSession): AiTextOnlyChatMessage[] {
    return session.messages
      .filter((message) => message.includeInAiHistory)
      .map((message) => ({
        role: message.role === 'user' ? 'user' : 'assistant',
        content: message.text,
      }));
  }

  function pushAssistantMessage(session: PetChatSession, text: string, includeInAiHistory = true): PetChatMessage {
    const message: PetChatMessage = {
      id: createMessageId(),
      role: 'pet',
      text,
      includeInAiHistory,
      createdAt: Date.now(),
      parentId: session.messages[session.messages.length - 1]?.id,
    };

    session.messages.push(message);
    session.updatedAt = Date.now();
    return message;
  }

  async function queueAiReply(sessionId: string): Promise<void> {
    if (!respond) {
      return;
    }

    const session = sessions.find((candidate) => candidate.id === sessionId);
    if (!session) {
      return;
    }

    let assistantMessage: PetChatMessage | undefined;

    try {
      for await (const event of respond({ messages: toAiMessages(session) })) {
        if (event.type === 'chat-text-delta') {
          assistantMessage ??= pushAssistantMessage(session, '');
          assistantMessage.text += event.delta;
          session.updatedAt = Date.now();
          persistSessions();
          render();
          continue;
        }

        if (event.type === 'chat-failed') {
          thinkingSessionId = undefined;
          pushAssistantMessage(session, ERROR_MESSAGES[event.error], false);
          persistSessions();
          render();
          return;
        }

        if (event.type === 'pet-emotion-suggested') {
          options.onPetEmotionSuggested?.(event);
          continue;
        }

        if (event.type === 'pet-action-suggested') {
          options.onPetActionSuggested?.(event);
          continue;
        }

        if (event.type === 'chat-completed') {
          thinkingSessionId = undefined;
          render();
          return;
        }
      }
    } catch {
      pushAssistantMessage(session, ERROR_MESSAGES['provider-unavailable'], false);
      persistSessions();
    }

    thinkingSessionId = undefined;
    persistSessions();
    render();
  }

  function submitMessage(input: HTMLTextAreaElement): void {
    const text = input.value.trim();
    if (!text || thinkingSessionId) {
      return;
    }

    const session = getActiveSession();
    session.messages.push({
      id: createMessageId(),
      role: 'user',
      text,
      includeInAiHistory: true,
      createdAt: Date.now(),
      parentId: session.messages[session.messages.length - 1]?.id,
    });
    session.updatedAt = Date.now();
    thinkingSessionId = session.id;
    draftText = '';
    input.value = '';
    root.querySelector<HTMLButtonElement>('[data-chat-send]')?.setAttribute('disabled', '');
    persistSessions();
    render();

    if (respond) {
      void queueAiReply(session.id);
      return;
    }

    queueSimulatedReply(session.id);
  }

  function bindComposer(): void {
    const form = root.querySelector<HTMLFormElement>('[data-chat-composer]');
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
    const send = root.querySelector<HTMLButtonElement>('[data-chat-send]');

    if (!form || !input || !send) {
      return;
    }

    const composerInput = input;
    const composerSend = send;

    function syncSendState(): void {
      draftText = composerInput.value;
      composerSend.disabled = composerInput.value.trim().length === 0 || Boolean(thinkingSessionId);
    }

    input.addEventListener('input', syncSendState);
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.shiftKey) {
        return;
      }

      event.preventDefault();
      submitMessage(composerInput);
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      submitMessage(composerInput);
    });
    send.addEventListener('click', () => {
      submitMessage(composerInput);
    });
    syncSendState();
  }

  render();
}
