// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AiChatEvent } from '../ai/ai-chat-events';
import type { AiSettingsSnapshot } from '../ai/ai-settings-store';
import { AI_SETTINGS_KEY, createMemoryAiSettingsStore } from '../ai/ai-settings-store';
import { PREFERENCES_KEY } from '../state/pet-preferences';
import { createMemoryConversationStore } from './conversation-memory-store';
import type {
  ActiveSessionInput,
  AppendMessageInput,
  CreateSessionInput,
  DeleteSessionInput,
  GetSessionInput,
  ListSessionsInput,
  RenameSessionInput,
  SearchMessagesInput,
  SetCurrentMessageInput,
  UpdateSessionTitleInput,
  UpdateMessageContentInput,
} from './conversation-store';
import { PET_CHAT_HISTORY_KEY } from './pet-chat-history-store';
import type { PetChatResponder } from './pet-chat-app';

const { invokeMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: invokeMock,
}));

import { mountDefaultPetChatApp } from './pet-chat-bootstrap';

function createStorageStub(): Storage {
  const map = new Map<string, string>();

  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

async function* streamEvents(events: readonly AiChatEvent[]): AsyncIterable<AiChatEvent> {
  for (const event of events) {
    yield event;
  }
}

function installMemoryTauriChatDatabase(options: { importedAt?: string; failOn?: string } = {}) {
  const store = createMemoryConversationStore();
  let importedAt = options.importedAt;

  invokeMock.mockImplementation(async (command: string, args?: Record<string, unknown>) => {
    if (options.failOn === command) {
      throw new Error(`Forced command failure: ${command}`);
    }

    const input = args?.input;

    switch (command) {
      case 'initialize_chat_database':
        return {
          path: '/Users/example/Library/Application Support/com.qzq.zpet/chat/chat.sqlite',
          schemaVersion: 1,
        };
      case 'chat_get_local_storage_v1_imported_at':
        return importedAt;
      case 'chat_mark_local_storage_v1_imported':
        importedAt = '2026-05-25T08:00:00.000Z';
        return importedAt;
      case 'chat_list_sessions':
        return await store.listSessions(input as ListSessionsInput);
      case 'chat_linearize_session':
        return await store.linearizeSession(input as GetSessionInput);
      case 'chat_get_session':
        return await store.getSession(input as GetSessionInput);
      case 'chat_create_session':
        return await store.createSession(input as CreateSessionInput);
      case 'chat_rename_session':
        await store.renameSession(input as RenameSessionInput);
        return undefined;
      case 'chat_update_session_title':
        return await store.updateSessionTitle(input as UpdateSessionTitleInput);
      case 'chat_delete_session':
        await store.deleteSession(input as DeleteSessionInput);
        return undefined;
      case 'chat_append_message':
        return await store.appendMessage(input as AppendMessageInput);
      case 'chat_update_message_content':
        return await store.updateMessageContent(input as UpdateMessageContentInput);
      case 'chat_set_current_message':
        await store.setCurrentMessage(input as SetCurrentMessageInput);
        return undefined;
      case 'chat_get_active_session_id':
        return await store.getActiveSessionId();
      case 'chat_set_active_session':
        await store.setActiveSession(input as ActiveSessionInput);
        return undefined;
      case 'chat_search_messages':
        return await store.searchMessages(input as SearchMessagesInput);
      default:
        throw new Error(`Unexpected command: ${command}`);
    }
  });

  return store;
}

describe('pet chat bootstrap', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('localStorage', createStorageStub());
    window.localStorage.setItem(AI_SETTINGS_KEY, JSON.stringify({ providerId: 'openai', modelId: 'gpt-4o-mini' }));
    invokeMock.mockImplementation(async (command) => command === 'ai_has_chat_credential' ? true : undefined);
  });

  afterEach(() => {
    Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('mounts the chat app with the default AI responder when responder creation succeeds', async () => {
    const root = document.createElement('div');
    const submittedMessages: unknown[] = [];
    const createResponder = vi.fn<() => Promise<PetChatResponder>>(async () => (input) => {
      submittedMessages.push(input.messages);

      return streamEvents([
        {
          type: 'chat-text-delta',
          conversationId: input.conversationId ?? 'missing-conversation',
          messageId: input.messageId ?? 'missing-message',
          delta: '第一版真实 AI 接入已连通。',
        },
        {
          type: 'chat-completed',
          conversationId: input.conversationId ?? 'missing-conversation',
          messageId: input.messageId ?? 'missing-message',
        },
      ]);
    });

    await expect(mountDefaultPetChatApp(root, { createResponder })).resolves.toEqual({ mode: 'ai' });

    expect(createResponder).not.toHaveBeenCalled();
    expect(root.querySelector('[data-chat-header-summary], [data-chat-preview-mode]')).toBeNull();
    expect(root.querySelector('[data-chat-status]')).toBeNull();
    expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain('gpt-4o-mini');

    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
    const send = root.querySelector<HTMLButtonElement>('[data-chat-send]');

    if (!input || !send) {
      throw new Error('Expected chat composer controls to mount');
    }

    input.value = '现在能走真实链路了吗？';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    send.click();

    await vi.waitFor(() => {
      expect(root.textContent).toContain('第一版真实 AI 接入已连通。');
    });
    expect(submittedMessages).toEqual([
      [{ role: 'user', content: '现在能走真实链路了吗？' }],
    ]);
  });

  it('hydrates the chat companion identity from active suite preferences', async () => {
    const root = document.createElement('div');
    const storage = createStorageStub();
    const avatarSrc = 'data:image/png;base64,AVATAR';
    storage.setItem(PREFERENCES_KEY, JSON.stringify({
      suiteLibrary: {
        activeSuiteId: 'suite-a',
        suites: [
          {
            id: 'suite-a',
            name: '阿桃',
            aiPersona: {
              schemaVersion: 1,
              identity: {
                name: '阿桃',
                avatarSrc,
              },
              soul: {
                coreTraits: ['安静陪伴'],
              },
              speechStyle: {
                tone: '',
              },
            },
          },
        ],
      },
    }));
    const createResponder = vi.fn<() => Promise<PetChatResponder>>(async () => () => streamEvents([]));

    await expect(mountDefaultPetChatApp(root, {
      createResponder,
      petPreferencesStorage: storage,
    })).resolves.toEqual({ mode: 'ai' });

    expect(root.querySelector('[data-chat-companion-name]')?.textContent).toContain('阿桃');
    expect(root.querySelector('[data-chat-workspace]')?.getAttribute('aria-label')).toBe('与阿桃聊天');
    expect(root.querySelector('[data-chat-companion-avatar]')).toBeNull();
  });

  it('falls back to the active suite name when a user suite has no explicit persona', async () => {
    const root = document.createElement('div');
    const storage = createStorageStub();
    storage.setItem(PREFERENCES_KEY, JSON.stringify({
      suiteLibrary: {
        activeSuiteId: 'firefly-suite',
        suites: [
          {
            id: 'firefly-suite',
            name: 'Q版流萤',
            provenance: { type: 'user' },
            appearanceSources: {
              idle: '/uploads/firefly-idle.webp',
            },
          },
        ],
      },
    }));
    const createResponder = vi.fn<() => Promise<PetChatResponder>>(async () => () => streamEvents([]));

    await expect(mountDefaultPetChatApp(root, {
      createResponder,
      petPreferencesStorage: storage,
    })).resolves.toEqual({ mode: 'ai' });

    expect(root.querySelector('[data-chat-companion-name]')?.textContent).toContain('Q版流萤');
    expect(root.querySelector('[data-chat-workspace]')?.getAttribute('aria-label')).toBe('与Q版流萤聊天');
    expect(root.textContent).not.toContain('猫娘小Z');
  });

  it('threads pet action suggestions from the mounted chat app to the host callback', async () => {
    const root = document.createElement('div');
    const onPetActionSuggested = vi.fn();
    const createResponder = vi.fn<() => Promise<PetChatResponder>>(async () => (input) =>
      streamEvents([
        {
          type: 'pet-action-suggested',
          conversationId: input.conversationId ?? 'missing-conversation',
          messageId: input.messageId ?? 'missing-message',
          intent: {
            schemaVersion: 1,
            conversationId: input.conversationId ?? 'missing-conversation',
            suiteId: 'current-suite',
            source: 'classifier',
            reason: 'assistant-reply',
            actionToken: 'feedback-shy',
            emotion: 'shy',
            intensity: 'low',
            fallbackEmotion: 'shy',
            confidence: 0.7,
          },
        },
        {
          type: 'chat-completed',
          conversationId: input.conversationId ?? 'missing-conversation',
          messageId: input.messageId ?? 'missing-message',
        },
      ]),
    );

    await expect(mountDefaultPetChatApp(root, { createResponder, onPetActionSuggested })).resolves.toEqual({ mode: 'ai' });

    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
    const send = root.querySelector<HTMLButtonElement>('[data-chat-send]');

    if (!input || !send) {
      throw new Error('Expected chat composer controls to mount');
    }

    input.value = '做个动作';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    send.click();

    await vi.waitFor(() => {
      expect(onPetActionSuggested).toHaveBeenCalledWith({
        type: 'pet-action-suggested',
        conversationId: root.querySelector<HTMLElement>('[data-chat-session-row][aria-current="page"]')?.dataset.chatSessionId,
        messageId: root.querySelector<HTMLElement>('[data-chat-message="user"]')?.dataset.chatMessageId,
        intent: {
          schemaVersion: 1,
          conversationId: root.querySelector<HTMLElement>('[data-chat-session-row][aria-current="page"]')?.dataset.chatSessionId,
          suiteId: 'current-suite',
          source: 'classifier',
          reason: 'assistant-reply',
          actionToken: 'feedback-shy',
          emotion: 'shy',
          intensity: 'low',
          fallbackEmotion: 'shy',
          confidence: 0.7,
        },
      });
    });
  });

  it('threads chat presence feedback from the mounted chat app to the host callback', async () => {
    const root = document.createElement('div');
    const onPresenceFeedback = vi.fn();
    const createResponder = vi.fn<() => Promise<PetChatResponder>>(async () => (input) =>
      streamEvents([
        {
          type: 'chat-started',
          conversationId: input.conversationId ?? 'missing-conversation',
          messageId: input.messageId ?? 'missing-message',
          suiteId: 'current-suite',
          providerId: 'openai',
          modelId: 'gpt-4o-mini',
        },
        {
          type: 'chat-completed',
          conversationId: input.conversationId ?? 'missing-conversation',
          messageId: input.messageId ?? 'missing-message',
        },
      ]),
    );

    await expect(mountDefaultPetChatApp(root, { createResponder, onPresenceFeedback })).resolves.toEqual({ mode: 'ai' });

    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
    const send = root.querySelector<HTMLButtonElement>('[data-chat-send]');

    if (!input || !send) {
      throw new Error('Expected chat composer controls to mount');
    }

    input.value = '先想一下';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    send.click();

    await vi.waitFor(() => {
      expect(onPresenceFeedback).toHaveBeenCalledWith({
        type: 'presence-started',
        slot: 'thinking',
        conversationId: root.querySelector<HTMLElement>('[data-chat-session-row][aria-current="page"]')?.dataset.chatSessionId,
        messageId: root.querySelector<HTMLElement>('[data-chat-message="user"]')?.dataset.chatMessageId,
      });
    });
  });

  it('mounts configured text-only chat without persistent connection summaries', async () => {
    const root = document.createElement('div');
    const createResponder = vi.fn<() => Promise<PetChatResponder>>(async () => () => streamEvents([]));

    await expect(mountDefaultPetChatApp(root, { createResponder, routeCapability: 'text-only' })).resolves.toEqual({ mode: 'ai' });

    expect(root.querySelector('[data-chat-header-summary], [data-chat-preview-mode]')).toBeNull();
    expect(root.querySelector('[data-chat-composer-capability]')).toBeNull();
    expect(root.querySelector('[data-chat-status]')).toBeNull();
  });

  it('keeps the active text-only model available in the composer', async () => {
    const root = document.createElement('div');
    const createResponder = vi.fn<() => Promise<PetChatResponder>>(async () => () => streamEvents([]));
    const aiSettingsStore = createMemoryAiSettingsStore({
      providerId: 'anthropic',
      modelId: 'claude-sonnet-4-5',
      apiFormat: 'ai-sdk-adapter-fallback',
    });

    await expect(mountDefaultPetChatApp(root, { createResponder, aiSettingsStore })).resolves.toEqual({ mode: 'ai' });

    expect(root.querySelector('[data-chat-header-summary], [data-chat-preview-mode]')).toBeNull();
    expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain('claude-sonnet-4-5');
    expect(root.querySelector('[data-chat-status]')).toBeNull();
  });

  it('passes current AI settings to the responder factory without exposing provider switching in chat', async () => {
    const root = document.createElement('div');
    const requestedSettings: AiSettingsSnapshot[] = [];
    const aiSettingsStore = createMemoryAiSettingsStore({
      activeConfigurationId: 'openai__gpt-4o-mini__',
      configurations: [
        {
          id: 'openai__gpt-4o-mini__',
          providerId: 'openai',
          modelId: 'gpt-4o-mini',
        },
        {
          id: 'openrouter__openai%2Fgpt-4o-mini__',
          providerId: 'openrouter',
          modelId: 'openai/gpt-4o-mini',
        },
      ],
    });
    const createResponder = vi.fn<(aiSettings?: AiSettingsSnapshot) => Promise<PetChatResponder>>(async (aiSettings) => {
      if (aiSettings) {
        requestedSettings.push(aiSettings);
      }

      return (input) => streamEvents([
        {
          type: 'chat-text-delta',
          conversationId: input.conversationId ?? 'missing-conversation',
          messageId: input.messageId ?? 'missing-message',
          delta: aiSettings ? `${aiSettings.providerId}/${aiSettings.modelId}` : 'missing-settings',
        },
        {
          type: 'chat-completed',
          conversationId: input.conversationId ?? 'missing-conversation',
          messageId: input.messageId ?? 'missing-message',
        },
      ]);
    });

    await expect(mountDefaultPetChatApp(root, { createResponder, aiSettingsStore })).resolves.toEqual({ mode: 'ai' });

    expect(root.querySelector('[data-chat-provider-switch]')).toBeNull();
    expect(root.querySelector('[data-chat-provider-option]')).toBeNull();

    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
    const send = root.querySelector<HTMLButtonElement>('[data-chat-send]');

    if (!input || !send) {
      throw new Error('Expected chat composer controls to mount');
    }

    input.value = '使用当前 provider 发送';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    send.click();

    await vi.waitFor(() => {
      expect(root.querySelector('[data-chat-message] .pet-chat-message__bubble')?.textContent || '').not.toBe('');
      expect(requestedSettings.length).toBeGreaterThan(0);
    });
    expect(requestedSettings[requestedSettings.length - 1]).toEqual(expect.objectContaining({
      providerId: 'openai',
      modelId: 'gpt-4o-mini',
    }));
  });

  it('keeps responder initialization failures in real chat without simulated replies', async () => {
    const root = document.createElement('div');
    const createResponder = vi.fn(async () => { throw new Error('Unavailable'); });
    await expect(mountDefaultPetChatApp(root, { createResponder })).resolves.toEqual({ mode: 'ai' });
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
    input.value = 'hello';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
    await vi.waitFor(() => expect(createResponder).toHaveBeenCalledTimes(1));
    expect(root.textContent).not.toContain('本地模拟');
    expect(root.textContent).not.toContain('我听到啦');
  });

  it('mounts unconfigured with no selectable models or responder initialization', async () => {
    const root = document.createElement('div');
    const createResponder = vi.fn(async () => () => streamEvents([]));
    await mountDefaultPetChatApp(root, { createResponder, aiSettingsStore: createMemoryAiSettingsStore() });
    expect(root.querySelector('[data-chat-readiness]')?.textContent).toContain('尚未配置');
    expect(root.querySelectorAll('[data-chat-model-option]')).toHaveLength(0);
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
    input.value = '保留草稿';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector('[data-chat-composer]')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await Promise.resolve();
    expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(true);
    expect(root.querySelectorAll('[data-chat-message]')).toHaveLength(0);
    expect(createResponder).not.toHaveBeenCalled();
    expect(input.value).toBe('保留草稿');
  });

  it('migrates legacy localStorage history into the default SQLite conversation store', async () => {
    const root = document.createElement('div');
    const storage = createStorageStub();
    vi.stubGlobal('localStorage', storage);
    installMemoryTauriChatDatabase();
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      configurable: true,
      value: {},
    });
    storage.setItem(PET_CHAT_HISTORY_KEY, JSON.stringify({
      schemaVersion: 1,
      activeSessionId: 'session-legacy',
      sessions: [
        {
          id: 'session-legacy',
          title: '旧历史',
          createdAt: '2026-05-25T01:00:00.000Z',
          updatedAt: '2026-05-25T01:01:00.000Z',
          currentMessageId: 'message-legacy',
          messages: [
            {
              id: 'message-legacy',
              role: 'user',
              content: '这是 localStorage 里的旧对话。',
              createdAt: '2026-05-25T01:01:00.000Z',
              includeInAiHistory: true,
            },
          ],
        },
      ],
    }));
    const createResponder = vi.fn<() => Promise<PetChatResponder>>(async () => () => streamEvents([]));

    await expect(mountDefaultPetChatApp(root, { createResponder })).resolves.toEqual({ mode: 'ai' });

    await vi.waitFor(() => {
      expect(root.querySelector('[data-chat-history-panel]')?.textContent).toContain('旧历史');
      expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('这是 localStorage 里的旧对话。');
    });
    expect(invokeMock).toHaveBeenCalledWith('chat_mark_local_storage_v1_imported');
    expect(invokeMock).toHaveBeenCalledWith('chat_list_sessions', { input: {includeArchived: true, limit: 100, offset: 0} });
  });

  it('does not duplicate legacy import after the SQLite migration marker exists', async () => {
    const root = document.createElement('div');
    const storage = createStorageStub();
    vi.stubGlobal('localStorage', storage);
    const store = installMemoryTauriChatDatabase({ importedAt: '2026-05-25T08:00:00.000Z' });
    await store.createSession({
      id: 'session-sqlite',
      title: 'SQLite 已导入历史',
      createdAt: '2026-05-25T01:00:00.000Z',
    });
    await store.appendMessage({
      id: 'message-sqlite',
      sessionId: 'session-sqlite',
      role: 'user',
      content: '这条来自 SQLite。',
      createdAt: '2026-05-25T01:01:00.000Z',
    });
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      configurable: true,
      value: {},
    });
    storage.setItem(PET_CHAT_HISTORY_KEY, JSON.stringify({
      schemaVersion: 1,
      sessions: [
        {
          id: 'session-legacy',
          title: '不应重复导入',
          createdAt: '2026-05-25T02:00:00.000Z',
          updatedAt: '2026-05-25T02:01:00.000Z',
          messages: [
            {
              id: 'message-legacy',
              role: 'user',
              content: '这条不应该出现。',
              createdAt: '2026-05-25T02:01:00.000Z',
              includeInAiHistory: true,
            },
          ],
        },
      ],
    }));
    const createResponder = vi.fn<() => Promise<PetChatResponder>>(async () => () => streamEvents([]));

    await expect(mountDefaultPetChatApp(root, { createResponder })).resolves.toEqual({ mode: 'ai' });

    await vi.waitFor(() => {
      expect(root.querySelector('[data-chat-history-panel]')?.textContent).toContain('SQLite 已导入历史');
      expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('这条来自 SQLite。');
    });
    expect(root.textContent).not.toContain('这条不应该出现。');
    expect(invokeMock).not.toHaveBeenCalledWith('chat_mark_local_storage_v1_imported');
  });

  it('falls back to legacy localStorage history when SQLite import fails', async () => {
    const root = document.createElement('div');
    const storage = createStorageStub();
    vi.stubGlobal('localStorage', storage);
    installMemoryTauriChatDatabase({ failOn: 'chat_append_message' });
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      configurable: true,
      value: {},
    });
    storage.setItem(PET_CHAT_HISTORY_KEY, JSON.stringify({
      schemaVersion: 1,
      activeSessionId: 'session-legacy',
      sessions: [
        {
          id: 'session-legacy',
          title: '旧历史 fallback',
          createdAt: '2026-05-25T01:00:00.000Z',
          updatedAt: '2026-05-25T01:01:00.000Z',
          currentMessageId: 'message-legacy',
          messages: [
            {
              id: 'message-legacy',
              role: 'user',
              content: 'SQLite 失败时仍要能看到旧历史。',
              createdAt: '2026-05-25T01:01:00.000Z',
              includeInAiHistory: true,
            },
          ],
        },
      ],
    }));
    const createResponder = vi.fn<() => Promise<PetChatResponder>>(async () => () => streamEvents([]));

    await expect(mountDefaultPetChatApp(root, { createResponder })).resolves.toEqual({ mode: 'ai' });

    await vi.waitFor(() => {
      expect(root.querySelector('[data-chat-history-panel]')?.textContent).toContain('旧历史 fallback');
      expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('SQLite 失败时仍要能看到旧历史。');
    });
    expect(invokeMock).not.toHaveBeenCalledWith('chat_mark_local_storage_v1_imported');
  });
});
