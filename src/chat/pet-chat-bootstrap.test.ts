// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AiChatEvent } from '../ai/ai-chat-events';
import { bootstrapAiPersistence, resetDefaultAiPersistenceBootstrapForTests } from '../ai/ai-persistence-bootstrap';
import type { AiSettingsSnapshot } from '../ai/ai-settings-store';
import { AI_SETTINGS_KEY, createMemoryAiSettingsStore } from '../ai/ai-settings-store';
import { createMemoryAiCredentialStore } from '../ai/ai-credential-store';
import { seedSandboxPreferences } from '../pet-app/test-helpers';
import { createMemoryConversationStore } from './conversation-memory-store';
import { defaultLocalDiagnosticStore } from '../diagnostics/local-diagnostics';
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
  SetSessionModelInput,
  UpdateSessionTitleInput,
  UpdateMessageContentInput,
} from './conversation-store';
import { OBSOLETE_PET_CHAT_HISTORY_KEY, PET_CHAT_HISTORY_KEY } from './pet-chat-history-store';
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

function installMemoryTauriChatDatabase(options: { failOn?: string } = {}) {
  const store = createMemoryConversationStore();

  invokeMock.mockImplementation(async (command: string, args?: Record<string, unknown>) => {
    if (options.failOn === command) {
      throw new Error(`Forced command failure: ${command}`);
    }

    const input = args?.input;

    switch (command) {
      case 'initialize_chat_database':
        return {
          path: '/Users/example/Library/Application Support/com.qzq.zpet/chat/chat.sqlite',
          schemaVersion: 8,
        };
      case 'chat_list_sessions':
        return await store.listSessions(input as ListSessionsInput);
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
      case 'chat_set_session_model':
        await store.setSessionModel(input as SetSessionModelInput);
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
    resetDefaultAiPersistenceBootstrapForTests();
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

    await expect(mountDefaultPetChatApp(root, { createResponder })).resolves.toMatchObject({ mode: 'ai' });

    expect(createResponder).not.toHaveBeenCalled();
    expect(root.querySelector('[data-chat-header-summary], [data-chat-preview-mode]')).toBeNull();
    expect(root.querySelector('[data-chat-status]')).toBeNull();
    expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain('gpt-4o-mini');

    await vi.waitFor(() => expect(root.textContent).not.toContain('正在加载历史…'));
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
    await seedSandboxPreferences(storage, {
      petScale: 1,
      appearanceSources: {},
      dividerPercent: 50,
      suiteLibrary: {
        activeSuiteId: 'suite-a',
        suites: [
          {
            id: 'suite-a',
            name: '阿桃',
            appearanceSources: {},
            appearanceRefs: {},
            actionEditorActionGroupSettings: {},
            createdActionGroups: [],
            galleryItems: [],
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
    });
    const createResponder = vi.fn<() => Promise<PetChatResponder>>(async () => () => streamEvents([]));

    await expect(mountDefaultPetChatApp(root, {
      createResponder,
      petPreferencesStorage: storage,
    })).resolves.toMatchObject({ mode: 'ai' });

    expect(root.querySelector('[data-chat-companion-name]')?.textContent).toContain('阿桃');
    expect(root.querySelector('[data-chat-workspace]')?.getAttribute('aria-label')).toBe('与阿桃聊天');
    expect(root.querySelector('[data-chat-companion-avatar]')).toBeNull();
  });

  it('applies the document theme from the resolved preferences context and disposes it with the controller', async () => {
    const root = document.createElement('div');
    const storage = createStorageStub();
    await seedSandboxPreferences(storage, {
      petScale: 1,
      appearanceSources: {},
      dividerPercent: 50,
      themePreference: 'dark',
    });
    const createResponder = vi.fn<() => Promise<PetChatResponder>>(async () => () => streamEvents([]));

    const result = await mountDefaultPetChatApp(root, {
      createResponder,
      petPreferencesStorage: storage,
    });

    expect(document.documentElement.dataset.petTheme).toBe('dark');

    result.controller?.dispose();
    delete document.documentElement.dataset.petTheme;
  });

  it('falls back to the active suite name when a user suite has no explicit persona', async () => {
    const root = document.createElement('div');
    const storage = createStorageStub();
    await seedSandboxPreferences(storage, {
      petScale: 1,
      appearanceSources: {},
      dividerPercent: 50,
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
            appearanceRefs: {},
            actionEditorActionGroupSettings: {},
            createdActionGroups: [],
            galleryItems: [],
          },
        ],
      },
    });
    const createResponder = vi.fn<() => Promise<PetChatResponder>>(async () => () => streamEvents([]));

    await expect(mountDefaultPetChatApp(root, {
      createResponder,
      petPreferencesStorage: storage,
    })).resolves.toMatchObject({ mode: 'ai' });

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

    await expect(mountDefaultPetChatApp(root, { createResponder, onPetActionSuggested })).resolves.toMatchObject({ mode: 'ai' });

    await vi.waitFor(() => expect(root.textContent).not.toContain('正在加载历史…'));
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

    await expect(mountDefaultPetChatApp(root, { createResponder, onPresenceFeedback })).resolves.toMatchObject({ mode: 'ai' });

    await vi.waitFor(() => expect(root.textContent).not.toContain('正在加载历史…'));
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

    await expect(mountDefaultPetChatApp(root, { createResponder, routeCapability: 'text-only' })).resolves.toMatchObject({ mode: 'ai' });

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

    await expect(mountDefaultPetChatApp(root, { createResponder, aiSettingsStore })).resolves.toMatchObject({ mode: 'ai' });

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

    await expect(mountDefaultPetChatApp(root, { createResponder, aiSettingsStore })).resolves.toMatchObject({ mode: 'ai' });

    expect(root.querySelector('[data-chat-provider-switch]')).toBeNull();
    expect(root.querySelector('[data-chat-provider-option]')).toBeNull();

    await vi.waitFor(() => expect(root.textContent).not.toContain('正在加载历史…'));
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
    await expect(mountDefaultPetChatApp(root, { createResponder })).resolves.toMatchObject({ mode: 'ai' });
    await vi.waitFor(() => expect(root.textContent).not.toContain('正在加载历史…'));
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
    await vi.waitFor(() => expect(root.textContent).not.toContain('正在加载历史…'));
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


  it('starts SQLite without touching or importing browser history', async () => {
    const root = document.createElement('div');
    const storage = createStorageStub();
    vi.stubGlobal('localStorage', storage);
    const store = installMemoryTauriChatDatabase();
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
    storage.setItem(OBSOLETE_PET_CHAT_HISTORY_KEY, JSON.stringify({ schemaVersion: 1, sessions: [{ id: 'old', title: 'obsolete history', messages: [] }] }));
    const createResponder = vi.fn<() => Promise<PetChatResponder>>(async () => () => streamEvents([]));
    await expect(mountDefaultPetChatApp(root, { createResponder })).resolves.toMatchObject({ mode: 'ai' });
    await vi.waitFor(() => expect(invokeMock).toHaveBeenCalledWith('chat_list_sessions', { input: { limit: 100, offset: 0 } }));
    expect(storage.getItem(OBSOLETE_PET_CHAT_HISTORY_KEY)).not.toBeNull();
    expect((await store.listSessions()).every((session) => session.id !== 'old' && session.messageCount === 0)).toBe(true);
    expect(root.textContent).not.toContain('obsolete history');
    expect(invokeMock.mock.calls.some(([command]) => /local_storage_v1|linearize|archive/.test(command))).toBe(false);
  });

  it('preserves new SQLite sessions across bootstrap reloads without importing localStorage', async () => {
    const root = document.createElement('div');
    const store = installMemoryTauriChatDatabase();
    await store.createSession({ id: 'current', title: 'New conversation' });
    await store.appendMessage({ id: 'message', sessionId: 'current', role: 'user', content: 'New SQLite message' });
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
    const createResponder = vi.fn<() => Promise<PetChatResponder>>(async () => () => streamEvents([]));
    const aiSettingsStore = createMemoryAiSettingsStore();
    aiSettingsStore.saveConfiguration({ providerId: 'openai', serviceName: 'Test', modelId: 'model', modelIds: ['model'] });
    const mountOptions = { createResponder, aiSettingsStore, readCredentialStatus: async () => 'available' as const };
    const first = await mountDefaultPetChatApp(root, mountOptions);
    await vi.waitFor(() => expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('New SQLite message'));
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
    input.value = 'Persisted before closing';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
    await vi.waitFor(async () => {
      const sessions = await Promise.all((await store.listSessions()).map(session => store.getSession({ sessionId: session.id })));
      expect(sessions.some(session => session?.messages.some(message => message.content === 'Persisted before closing'))).toBe(true);
    });
    first.controller?.dispose();
    const second = await mountDefaultPetChatApp(root, mountOptions);
    await vi.waitFor(() => expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('Persisted before closing'));
    second.controller?.dispose();
    expect(invokeMock.mock.calls.some(([command]) => /local_storage_v1/.test(command))).toBe(false);
  });

  it('blocks native initialization failure and retries SQLite with the draft preserved', async () => {
    const root = document.createElement('div');
    const storage = createStorageStub();
    vi.stubGlobal('localStorage', storage);
    installMemoryTauriChatDatabase({ failOn: 'initialize_chat_database' });
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
    const message = { id: 'm1', role: 'user', content: 'Only new history', createdAt: '2026-09-19T10:00:00Z', includeInAiHistory: true };
    const current = { id: 'new', title: 'New conversation', createdAt: message.createdAt, updatedAt: message.createdAt, messages: [message] };
    storage.setItem(OBSOLETE_PET_CHAT_HISTORY_KEY, JSON.stringify({ schemaVersion: 1, sessions: [{ ...current, id: 'old', title: 'obsolete history' }] }));
    storage.setItem(PET_CHAT_HISTORY_KEY, JSON.stringify({ schemaVersion: 2, activeSessionId: 'new', sessions: [current] }));
    const read = vi.spyOn(storage, 'getItem');
    const write = vi.spyOn(storage, 'setItem');
    const remove = vi.spyOn(storage, 'removeItem');
    const createResponder = vi.fn<() => Promise<PetChatResponder>>(async () => () => streamEvents([]));
    const aiSettingsStore = createMemoryAiSettingsStore();
    aiSettingsStore.saveConfiguration({ providerId: 'openai', serviceName: 'Test', modelId: 'model', modelIds: ['model'] });
    const result = await mountDefaultPetChatApp(root, { createResponder, aiSettingsStore, readCredentialStatus: async () => 'available' });
    expect(result.conversationPersistence).toEqual({ status: 'unavailable', backend: 'sqlite' });
    await vi.waitFor(() => expect(root.querySelector('[data-chat-readiness]')?.textContent).toContain('聊天记录存储暂不可用'));
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
    input.value = '保留重试草稿';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')!.disabled).toBe(true);
    expect(root.querySelector('[data-chat-configure-ai]')).toBeNull();
    input.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(createResponder).not.toHaveBeenCalled();
    expect(root.textContent).not.toContain('Only new history');
    expect(root.textContent).not.toContain('obsolete history');
    const historyKeys = [OBSOLETE_PET_CHAT_HISTORY_KEY, PET_CHAT_HISTORY_KEY];
    expect([...read.mock.calls, ...write.mock.calls, ...remove.mock.calls].some(([key]) => historyKeys.includes(key))).toBe(false);
    expect(defaultLocalDiagnosticStore.listRecent().some((event) => event.category === 'chat-persistence-initialize' && event.payload?.fallback === false)).toBe(true);
    const recovered = installMemoryTauriChatDatabase();
    await recovered.createSession({ id: 'canonical', title: 'Canonical' });
    await recovered.appendMessage({ sessionId: 'canonical', role: 'user', content: 'SQLite recovered' });
    root.querySelector<HTMLButtonElement>('[data-chat-recheck-ai]')!.click();
    await vi.waitFor(() => expect(result.conversationPersistence).toEqual({ status: 'ready', backend: 'sqlite' }));
    await vi.waitFor(() => expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('SQLite recovered'));
    expect(root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value).toBe('保留重试草稿');
    expect(root.textContent).not.toContain('Only new history');
    result.controller?.dispose();
  });

  describe('AI persistence bootstrap consistency (ZP-2026-0084)', () => {
    it('does not fall back to WebView localStorage when the canonical store fails in Tauri', async () => {
      const root = document.createElement('div');
      const storage = createStorageStub();
      vi.stubGlobal('localStorage', storage);
      // WebView localStorage 中存在旧 AI 设置；canonical 加载必须失败而不是回退读取它。
      storage.setItem(AI_SETTINGS_KEY, JSON.stringify({ providerId: 'openai', modelId: 'gpt-4o-mini' }));
      installMemoryTauriChatDatabase();
      Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
      const createResponder = vi.fn(async () => () => streamEvents([]));

      await mountDefaultPetChatApp(root, { createResponder });

      // 聊天 UI 正常挂载，但 readiness 显示存储级错误，不误报“尚未配置”。
      await vi.waitFor(() => expect(root.querySelector('[data-chat-readiness]')?.textContent).toContain('AI 配置存储'));
      expect(root.querySelector('[data-chat-model-label]')?.textContent ?? '').not.toContain('gpt-4o-mini');
      // 未回退 localStorage 事实源：旧设置未被消费、未被改写。
      expect(storage.getItem(AI_SETTINGS_KEY)).toBe(JSON.stringify({ providerId: 'openai', modelId: 'gpt-4o-mini' }));
      expect(createResponder).not.toHaveBeenCalled();
    });

    it('remounts with full AI capability after a degraded bootstrap recovers', async () => {
      const root = document.createElement('div');
      const settingsStore = createMemoryAiSettingsStore();
      settingsStore.saveConfiguration({
        providerId: 'openai',
        serviceName: 'Recovered',
        modelId: 'gpt-4o-mini',
        modelIds: ['gpt-4o-mini'],
      });
      settingsStore.setLastUsedModel({ configurationId: settingsStore.getConfigurations()[0].id, modelId: 'gpt-4o-mini' });

      const createCanonicalStores = vi.fn<() => {
        settings: Promise<typeof settingsStore>;
        credentials: Promise<ReturnType<typeof createMemoryAiCredentialStore>>;
      }>(() => ({
        settings: Promise.reject(new Error('canonical read failed')),
        credentials: Promise.reject(new Error('canonical read failed')),
      }));
      const handle = bootstrapAiPersistence({
        isTauri: () => true,
        createCanonicalStores,
        timeoutMs: 60_000,
      });
      await handle.whenSettled();
      expect(handle.getOutcome()).toMatchObject({ status: 'degraded', reason: 'load-failed' });

      const createResponder = vi.fn(async () => () => streamEvents([]));
      await mountDefaultPetChatApp(root, { createResponder, aiPersistenceBootstrap: handle });
      await vi.waitFor(() => expect(root.querySelector('[data-chat-readiness]')?.textContent).toContain('AI 配置存储'));

      // 晚到 / 重试成功：同一 handle 转为 ready，聊天实例重建并恢复模型选择。
      createCanonicalStores.mockReturnValue({
        settings: Promise.resolve(settingsStore),
        credentials: Promise.resolve(createMemoryAiCredentialStore({ openai: 'recovered-key' })),
      });
      handle.retry();
      await vi.waitFor(() => expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain('gpt-4o-mini'));
      expect(root.querySelector('[data-chat-readiness]')).toBeNull();
    });
  });

  describe('offline demo mode (ZP-2026-0086)', () => {
    it('mounts the clearly-marked demo route for an unconfigured user and keeps demo history out of real stores', async () => {
      const root = document.createElement('div');
      const conversationStore = createMemoryConversationStore();
      const realResponder = vi.fn(async () => () => streamEvents([]));
      const unconfigured = createMemoryAiSettingsStore();

      const result = await mountDefaultPetChatApp(root, {
        createResponder: realResponder,
        aiSettingsStore: unconfigured,
        conversationStore,
        requestDemoMode: true,
      });

      expect(result.demoModeActive).toBe(true);
      await vi.waitFor(() => expect(root.textContent).not.toContain('正在加载历史…'));
      expect(root.querySelector('[data-chat-preview-mode]')?.textContent).toContain('演示模式');
      expect(root.querySelector('[data-chat-readiness]')).toBeNull();
      expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain('演示模式');

      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
      const send = root.querySelector<HTMLButtonElement>('[data-chat-send]');
      if (!input || !send) {
        throw new Error('Expected chat composer controls to mount');
      }
      input.value = '没有 Key 也能说话吗？';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      send.click();

      await vi.waitFor(() => {
        expect(root.textContent).toContain('【演示回复】');
      });
      expect(realResponder).not.toHaveBeenCalled();
      expect((await conversationStore.listSessions()).every((session) => session.messageCount === 0)).toBe(true);
    });

    it('ignores the demo request for configured users', async () => {
      const root = document.createElement('div');
      const configured = createMemoryAiSettingsStore();
      configured.saveConfiguration({
        providerId: 'openai',
        serviceName: 'Primary',
        modelId: 'gpt-4o-mini',
        modelIds: ['gpt-4o-mini'],
        models: [{ id: 'gpt-4o-mini', enabled: true, source: 'recommended' }],
      });
      const createResponder = vi.fn(async () => () => streamEvents([]));

      const result = await mountDefaultPetChatApp(root, {
        createResponder,
        aiSettingsStore: configured,
        requestDemoMode: true,
      });

      expect(result.demoModeActive).toBe(false);
      expect(root.querySelector('[data-chat-preview-mode]')).toBeNull();
      expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain('gpt-4o-mini');
    });

    it('does not enter demo mode when persistence is degraded', async () => {
      const root = document.createElement('div');
      const createCanonicalStores = vi.fn(() => ({
        settings: Promise.reject(new Error('canonical read failed')),
        credentials: Promise.reject(new Error('canonical read failed')),
      }));
      const handle = bootstrapAiPersistence({ isTauri: () => true, createCanonicalStores, timeoutMs: 60_000 });
      await handle.whenSettled();

      const result = await mountDefaultPetChatApp(root, {
        createResponder: vi.fn(async () => () => streamEvents([])),
        aiPersistenceBootstrap: handle,
        requestDemoMode: true,
      });

      expect(result.demoModeActive).toBe(false);
      await vi.waitFor(() => expect(root.querySelector('[data-chat-readiness]')?.textContent).toContain('AI 配置存储'));
    });

    it('returns to real chat with the draft preserved once a configuration is saved', async () => {
      const root = document.createElement('div');
      const unconfigured = createMemoryAiSettingsStore();
      const realResponder = vi.fn(async () => (input: { conversationId?: string; messageId?: string }) =>
        streamEvents([
          {
            type: 'chat-text-delta',
            conversationId: input.conversationId ?? 'missing-conversation',
            messageId: input.messageId ?? 'missing-message',
            delta: '真实模型已接上。',
          },
          {
            type: 'chat-completed',
            conversationId: input.conversationId ?? 'missing-conversation',
            messageId: input.messageId ?? 'missing-message',
          },
        ]));

      const result = await mountDefaultPetChatApp(root, {
        createResponder: realResponder,
        aiSettingsStore: unconfigured,
        requestDemoMode: true,
      });
      expect(result.demoModeActive).toBe(true);
      await vi.waitFor(() => expect(root.textContent).not.toContain('正在加载历史…'));

      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
      if (!input) {
        throw new Error('Expected chat composer input to mount');
      }
      input.value = '配置完成后还想继续这句话';
      input.dispatchEvent(new Event('input', { bubbles: true }));

      // 控制台保存首个连接 → 演示模式自动让位，草稿保留在原入口。
      unconfigured.saveConfiguration({
        providerId: 'openai',
        serviceName: 'Primary',
        modelId: 'gpt-4o-mini',
        modelIds: ['gpt-4o-mini'],
        models: [{ id: 'gpt-4o-mini', enabled: true, source: 'recommended' }],
      });

      await vi.waitFor(() => expect(result.demoModeActive).toBe(false));
      await vi.waitFor(() => expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain('gpt-4o-mini'));
      expect(root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value).toBe('配置完成后还想继续这句话');
      expect(root.querySelector('[data-chat-preview-mode]')).toBeNull();
      expect(root.querySelector('[data-chat-readiness]')).toBeNull();
    });
  });
});
