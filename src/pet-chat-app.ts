import type { AiChatErrorKind, AiChatEvent, AiPetActionSuggestedEvent, AiPetEmotionSuggestedEvent } from './ai/ai-chat-events';
import type { AiTextOnlyChatMessage } from './ai/ai-gateway';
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

function renderSessionRow(session: PetChatSession, activeSessionId: string): string {
  const title = getSessionTitle(session, activeSessionId);
  const isActive = session.id === activeSessionId;

  return `
    <button class="pet-chat-history__row" data-chat-session-row data-chat-session-id="${session.id}" type="button"${isActive ? ' aria-current="page"' : ''}>
      <span class="pet-chat-history__row-copy">
        <strong>${escapeHtml(title)}</strong>
        <small>${escapeHtml(getSessionPreview(session))}</small>
      </span>
      <span class="pet-chat-history__row-meta">${session.messages.length} 条消息</span>
    </button>
  `.trim();
}

export function mountPetChatApp(root: HTMLElement, options: MountPetChatAppOptions = {}): void {
  let nextMessageId = 1;
  let nextSessionId = 1;
  let thinkingSessionId: string | undefined;
  let activeSessionId = '';
  let draftText = '';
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

  function getOrderedSessions(): PetChatSession[] {
    return [...sessions].sort((left, right) => right.updatedAt - left.updatedAt);
  }

  function render(): void {
    const activeSession = getActiveSession();
    const isThinking = thinkingSessionId === activeSession.id;

    root.innerHTML = `
      <main class="pet-chat-shell">
        <aside class="pet-chat-history" data-chat-history-panel aria-label="聊天记录">
          <div class="pet-chat-history__header">
            <p class="pet-chat-history__eyebrow">CONVERSATIONS</p>
            <h2 class="pet-chat-history__title">聊天记录</h2>
          </div>
          <button class="pet-chat-history__new" data-chat-new-session type="button"${thinkingSessionId ? ' disabled' : ''}>新建会话</button>
          <nav class="pet-chat-history__list" data-chat-session-list aria-label="最近会话">
            ${getOrderedSessions().map((session) => renderSessionRow(session, activeSessionId)).join('')}
          </nav>
          <button class="pet-chat-history__load-more" data-chat-load-more type="button" disabled>加载更多</button>
        </aside>
        <section class="pet-chat-workspace" data-chat-workspace>
          <header class="pet-chat-header">
            <div class="pet-chat-header__identity">
              <div class="pet-chat-header__avatar" aria-hidden="true">宠</div>
              <div>
                <p class="pet-chat-eyebrow">AI PET CHAT</p>
                <h1 class="pet-chat-title">和当前桌宠聊天</h1>
              </div>
            </div>
            <span class="pet-chat-status" data-chat-status data-chat-status-state="${respond ? 'connected' : 'mock'}"><span class="pet-chat-status__dot" aria-hidden="true"></span>${respond ? 'AI 连接' : '本地模拟'}</span>
          </header>
          <section class="pet-chat-intro" data-chat-empty-note>
            <div class="pet-chat-intro__copy">
              <strong>和当前桌宠聊点什么。</strong>
              <span>${respond ? '已连接 AI Gateway；这里会展示模型的流式回复和可恢复错误。' : '当前还没有连接模型；这里先展示前端交互、思考状态和模板回复。'}</span>
            </div>
          </section>
          <section class="pet-chat-messages" data-chat-messages role="log" aria-label="聊天消息" aria-live="polite">
            ${activeSession.messages.map(renderMessage).join('')}
            ${isThinking ? '<article class="pet-chat-message pet-chat-message--pet" data-chat-typing><div class="pet-chat-message__avatar" aria-hidden="true">宠</div><div class="pet-chat-message__bubble pet-chat-message__bubble--typing">正在想怎么回答…</div></article>' : ''}
          </section>
          <form class="pet-chat-composer" data-chat-composer data-chat-composer-busy="${isThinking ? 'true' : 'false'}">
            <label class="pet-chat-composer__label" for="pet-chat-input">输入消息</label>
            <div class="pet-chat-composer__dock">
              <textarea id="pet-chat-input" class="pet-chat-input" data-chat-input rows="2" placeholder="和桌宠说点什么…">${escapeHtml(draftText)}</textarea>
              <button class="pet-chat-send" data-chat-send type="submit" disabled>${isThinking ? '思考中' : '发送'}</button>
            </div>
            <p class="pet-chat-composer__hint">${respond ? '通过 AI Gateway 发送；按 Enter 发送，Shift+Enter 换行。' : '前端模拟，不会发送到模型。按 Enter 发送，Shift+Enter 换行。'}</p>
          </form>
        </section>
      </main>
    `.trim();

    bindHistory();
    bindComposer();
    scrollMessagesToLatest();
  }

  function bindHistory(): void {
    const newSessionButton = root.querySelector<HTMLButtonElement>('[data-chat-new-session]');
    newSessionButton?.addEventListener('click', () => {
      if (thinkingSessionId) {
        return;
      }

      const session = createSession();
      sessions.push(session);
      activeSessionId = session.id;
      draftText = '';
      persistSessions();
      render();
    });

    root.querySelectorAll<HTMLButtonElement>('[data-chat-session-row]').forEach((row) => {
      row.addEventListener('click', () => {
        const sessionId = row.dataset.chatSessionId;
        if (!sessionId || sessionId === activeSessionId) {
          return;
        }

        activeSessionId = sessionId;
        draftText = '';
        persistSessions();
        render();
      });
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
