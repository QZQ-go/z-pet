// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AiChatEvent } from '../ai/ai-chat-events';
import { bootstrapAiPersistence, resetDefaultAiPersistenceBootstrapForTests } from '../ai/ai-persistence-bootstrap';
import type { AiSettingsSnapshot } from '../ai/ai-settings-store';
import { AI_SETTINGS_KEY, createMemoryAiSettingsStore } from '../ai/ai-settings-store';
import { createMemoryAiCredentialStore } from '../ai/ai-credential-store';
import { seedSandboxPreferences } from '../pet-app/test-helpers';
import { createFakePreferencesRepository } from '../state/pet-preferences-repository-fake';
import { createPetPreferencesRepositoryService } from '../state/pet-preferences-repository-service';
import { DEFAULT_PET_SUITE_ID } from '../state/pet-preferences-types';
import { createMemoryConversationStore } from './conversation-memory-store';
import { mountQuickInputView } from '../bootstrap/quick-input-view';
import { defaultLocalDiagnosticStore } from '../diagnostics/local-diagnostics';
import type {
  ActiveSessionInput,
  CreateSessionInput,
  DeleteSessionInput,
  GetSessionInput,
  ListSessionsInput,
  RenameSessionInput,
  SearchMessagesInput,
  SetCurrentMessageInput,
  SetSessionModelInput,
  UpdateSessionTitleInput,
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

// The desktop chat path is the host's: these are the commands the window uses
// to hand a turn over, layered on the chat database mock.
function enableHostedChat(
  defaults: (command: string, args?: unknown) => Promise<unknown>,
  readMemory = () => ({ content: '', revision: 0 }),
  initialTurns: unknown[] = [],
  binding?: { conversationId: string; modelSelection: { id: string; modelId: string } },
) {
  const database = invokeMock.getMockImplementation()!;
  const submissions: unknown[] = [];
  invokeMock.mockImplementation(async (command, args) => {
    if (command === 'chat_turn_enabled') return true;
    if (command === 'chat_companion_target') return {
      suiteId: DEFAULT_PET_SUITE_ID, companionDay: '2026-12-25', conversationId: binding?.conversationId ?? 'today',
      exists: Boolean(binding), activeTarget: null, modelVersion: binding ? 1 : 0,
      modelSelection: binding ? { configurationId: binding.modelSelection.id, modelId: binding.modelSelection.modelId } : null,
    };
    if (command === 'chat_turn_list') return { version: 1, turns: initialTurns, forkCreationEnabled: true };
    if (command === 'assistant_memory_read') {
      return { suiteId: (args as { suiteId: string }).suiteId, ...readMemory(), lastChangeId: null, used: 0, limit: 4000, canUndo: false, initialized: false };
    }
    if (command === 'chat_turn_submit') {
      submissions.push(args);
      return { status: 'accepted', turn: {
        target: { conversationId: args.input.conversationId, suiteId: args.input.suiteId, attemptId: 'attempt' },
        submissionId: 'submission', messageId: 'message', message: args.input.message,
        createdAt: '2026-12-05T00:00:00.000Z', state: 'running', taskId: null, projectionPending: false,
      } };
    }
    try {
      return await database(command, args);
    } catch (error) {
      if (String(error).startsWith('Error: Unexpected command:')) return defaults(command, args);
      throw error;
    }
  });
  return submissions;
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
                personality: "安静陪伴",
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
          type: 'chat-text-delta',
          conversationId: input.conversationId ?? 'missing-conversation',
          messageId: input.messageId ?? 'missing-message',
          delta: '收到，做个动作。',
        },
        {
          type: 'pet-action-suggested',
          conversationId: input.conversationId ?? 'missing-conversation',
          messageId: input.messageId ?? 'missing-message',
          intent: {
            schemaVersion: 1,
            conversationId: input.conversationId ?? 'missing-conversation',
            suiteId: 'default-suite',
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
      expect(onPetActionSuggested).toHaveBeenCalledWith(expect.objectContaining({
        type: 'pet-action-suggested',
        conversationId: root.querySelector<HTMLElement>('[data-chat-session-row][aria-current="page"]')?.dataset.chatSessionId,
        messageId: root.querySelector<HTMLElement>('[data-chat-message="user"]')?.dataset.chatMessageId,
        intent: {
          schemaVersion: 1,
          conversationId: root.querySelector<HTMLElement>('[data-chat-session-row][aria-current="page"]')?.dataset.chatSessionId,
          suiteId: 'default-suite',
          source: 'classifier',
          reason: 'assistant-reply',
          actionToken: 'feedback-shy',
          emotion: 'shy',
          intensity: 'low',
          fallbackEmotion: 'shy',
          confidence: 0.7,
        },
      }));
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
          suiteId: 'default-suite',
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
      expect(onPresenceFeedback).toHaveBeenCalledWith(expect.objectContaining({
        type: 'presence-started',
        slot: 'thinking',
        conversationId: root.querySelector<HTMLElement>('[data-chat-session-row][aria-current="page"]')?.dataset.chatSessionId,
        messageId: root.querySelector<HTMLElement>('[data-chat-message="user"]')?.dataset.chatMessageId,
      }));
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

  it('assembles the hosted turn from the settings the window captured at send time', async () => {
    // The desktop path is the host's: no responder is created, and the request
    // handed to chat_turn_submit already carries the route and the delegated
    // image route resolved when the message was sent.
    const responderModule = await import('./pet-chat-ai-responder');
    const createDefaultResponder = vi.spyOn(responderModule, 'createDefaultPetChatAiResponder');
    const aiSettingsStore = createMemoryAiSettingsStore({ providerId: 'openai', modelId: 'gpt-4o-mini' });
    const chat = aiSettingsStore.getConfigurations()[0];
    const vision = aiSettingsStore.saveConfiguration({
      providerId: 'openai',
      serviceName: 'Vision',
      modelId: 'gpt-4o-mini-vision',
      models: [{ id: 'gpt-4o-mini-vision', enabled: true, source: 'manual', supportsVision: true }],
    });
    aiSettingsStore.setImageUnderstandingModel({ configurationId: vision.id, modelId: 'gpt-4o-mini-vision' });
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
    // The chat database mock refuses every other command; keep the default answers.
    const defaults = invokeMock.getMockImplementation()!;
    installMemoryTauriChatDatabase();
    const submissions = enableHostedChat(defaults);
    // A mounted preferences service gives the turn its suite identity.
    const preferences = createPetPreferencesRepositoryService({ repository: createFakePreferencesRepository() });
    await preferences.mount();
    const root = document.createElement('div');
    let controller: { dispose: () => void } | undefined;

    try {
      const mounted = await mountDefaultPetChatApp(root, {
        aiSettingsStore,
        conversationStore: createMemoryConversationStore(),
        petPreferencesRepositoryService: preferences,
      });
      controller = mounted.controller;
      await vi.waitFor(() => expect(root.textContent).not.toContain('正在加载历史…'));
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
      input.value = '请读取图片';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();

      await new Promise((resolve) => setTimeout(resolve, 800));
            await vi.waitFor(() => expect(submissions).toHaveLength(1));
      expect(submissions[0]).toMatchObject({
        input: { suiteId: DEFAULT_PET_SUITE_ID, message: '请读取图片' },
        route: { modelId: 'gpt-4o-mini', credentialRef: chat.credentialRef },
        context: { imageAnalysis: { modelId: 'gpt-4o-mini-vision', credentialRef: vision.credentialRef } },
      });
      expect(createDefaultResponder).not.toHaveBeenCalled();
      expect(invokeMock.mock.calls.some(([command]) => command === 'ai_stream_text_chat')).toBe(false);
    } finally {
      controller?.dispose();
      createDefaultResponder.mockRestore();
    }
  });

  it('makes an open unselected chat ready when a sole model is added back to a retained service', async () => {
    const aiSettingsStore = createMemoryAiSettingsStore({ providerId: 'openai', modelId: 'gpt-4o-mini' });
    const original = aiSettingsStore.getConfigurations()[0];
    const service = aiSettingsStore.saveConfiguration({ ...original, models: [] });
    const defaults = invokeMock.getMockImplementation()!;
    installMemoryTauriChatDatabase();
    const submissions = enableHostedChat(defaults);
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
    const conversationStore = createMemoryConversationStore();
    const preferences = createPetPreferencesRepositoryService({ repository: createFakePreferencesRepository() });
    await preferences.mount();
    const root = document.createElement('div');
    const mounted = await mountDefaultPetChatApp(root, {
      aiSettingsStore, conversationStore, petPreferencesRepositoryService: preferences,
    });

    try {
      await vi.waitFor(() => expect(root.textContent).not.toContain('正在加载历史…'));
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
      input.value = '保留的草稿可以直接发送';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(true);

      const replacement = aiSettingsStore.saveConfiguration({ ...service, modelId: 'gpt-4.1-mini', models: [
        { id: 'gpt-4.1-mini', added: true, enabled: true, source: 'manual' },
      ] });
      await vi.waitFor(() => {
        expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain(replacement.modelId);
        expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(false);
      });
      expect(root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value).toBe('保留的草稿可以直接发送');
      root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
      await vi.waitFor(() => expect(submissions).toHaveLength(1));
      expect(await conversationStore.getActiveSessionId()).toBeUndefined();
      // ZP-2026-0225：主聊天跨日延续，提交不再携带按日分片的 `day`。
      expect(submissions[0]).toMatchObject({
        input: {
          conversationId: 'today', message: '保留的草稿可以直接发送',
          companion: { modelVersion: 0, modelSelection: { configurationId: original.id, modelId: replacement.modelId } },
        },
        route: { modelId: replacement.modelId, credentialRef: original.credentialRef },
      });
      expect((submissions[0] as { input: { companion: Record<string, unknown> } }).input.companion).not.toHaveProperty('day');
      expect(aiSettingsStore.getLastUsedModel()).toBeNull();
    } finally {
      mounted.controller?.dispose();
      preferences.unmount();
    }
  });

  it('supplies a visible interrupted request to the next hosted turn without restoring tool history', async () => {
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
    const defaults = invokeMock.getMockImplementation()!;
    installMemoryTauriChatDatabase();
    const interrupted = {
      target: { suiteId: DEFAULT_PET_SUITE_ID, conversationId: 'interrupted-chat', attemptId: 'interrupted-attempt' },
      submissionId: 'first-submission', messageId: 'first-user', message: '帮我检查 yoga 的 D 盘部署目录',
      createdAt: '2026-12-06T02:49:39.956Z', state: 'interrupted', detail: 'host-exited',
      projectionPending: false, worked: true, liveReply: '已经连上 yoga，读取 Skill 时中断。',
    };
    const submissions = enableHostedChat(defaults, undefined, [interrupted]);
    const settings = createMemoryAiSettingsStore({ providerId: 'openai', modelId: 'gpt-4o-mini' });
    const conversationStore = createMemoryConversationStore();
    const existing = await conversationStore.createSession({
      id: 'interrupted-chat', suiteId: DEFAULT_PET_SUITE_ID,
      modelSelection: { configurationId: settings.getConfigurations()[0].id, modelId: 'gpt-4o-mini' },
    });
    await conversationStore.setActiveSession({ sessionId: existing.id });
    const preferences = createPetPreferencesRepositoryService({ repository: createFakePreferencesRepository() });
    await preferences.mount();
    const root = document.createElement('div');
    const mounted = await mountDefaultPetChatApp(root, {
      aiSettingsStore: settings,
      // ZP-2026-0225：不再有日常 / 工作模式；挂载后定位到这条独立对话。
      initialFocusTarget: { suiteId: DEFAULT_PET_SUITE_ID, sessionId: 'interrupted-chat' },
      conversationStore,
      petPreferencesRepositoryService: preferences,
    });

    try {
      await vi.waitFor(() => expect(root.textContent).not.toContain('正在加载历史…'));
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
      input.value = '继续吧';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
      await vi.waitFor(() => expect(submissions).toHaveLength(1));

      const prompt = (submissions[0] as { context: { systemBlocks: string[] } }).context.systemBlocks.join('\n');
      expect(prompt).toContain(JSON.stringify(interrupted.message));
      expect(prompt).toContain(JSON.stringify(interrupted.liveReply));
      expect(prompt).toContain('工具调用和结果没有提供');
      expect(prompt).not.toContain('zpet-history:/');
    } finally {
      mounted.controller?.dispose();
      preferences.unmount();
    }
  });

  it('uses the same live memory, Skill discovery and route for chat and quick input in an existing conversation', async () => {
    let externalDiscovery = true;
    let capability = true;
    let memoryRevision = 0;
    let skillReads = 0;
    function skill(skillId: string, name: string) {
      return { skillId, name, description: `Workflow for ${name}`, fingerprint: 'a'.repeat(64) };
    }

    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
    installMemoryTauriChatDatabase();
    const settings = createMemoryAiSettingsStore({ providerId: 'openai', modelId: 'gpt-4o-mini' });
    const conversationModel = settings.getConfigurations()[0];
    const submissions = enableHostedChat(async (command, args) => {
      if (command === 'ai_has_chat_credential') return true;
      if (command === 'ai_assistant_capability') return { available: capability, reason: null };
      if (command === 'skills_chat_snapshot') {
        expect(args).toEqual({ suiteId: DEFAULT_PET_SUITE_ID });
        return {
          format: 'z-pet-skills-chat-snapshot',
          version: 1,
          snapshotId: `snapshot-${++skillReads}`,
          skills: [
            skill('builtin/zpet-conversation-history', 'zpet-conversation-history'),
            ...(externalDiscovery ? [skill('global:agents/test-device', 'test-device')] : []),
          ],
        };
      }
      return undefined;
    }, () => ({ content: `test memory ${memoryRevision}`, revision: memoryRevision }), [],
      { conversationId: 'existing', modelSelection: conversationModel });
    const defaultModel = settings.saveConfiguration({ providerId: 'openai', modelId: 'gpt-4.1-mini', serviceName: 'Another connection' });
    settings.setDefaultChatModel({ configurationId: defaultModel.id, modelId: defaultModel.modelId });
    const existing = {
      id: 'existing', suiteId: DEFAULT_PET_SUITE_ID, companionDay: '2026-12-25', title: '2026-12-25',
      titleSource: 'default' as const, createdAt: '2026-12-25', updatedAt: '2026-12-25', messages: [],
      modelSelection: { configurationId: conversationModel.id, modelId: conversationModel.modelId },
    };
    const store = createMemoryConversationStore({ sessions: [existing] });
    const preferences = createPetPreferencesRepositoryService({ repository: createFakePreferencesRepository() });
    await preferences.mount();
    const chatRoot = document.createElement('div');
    const quickRoot = document.createElement('div');
    const { controller: chat } = await mountDefaultPetChatApp(chatRoot, {
      aiSettingsStore: settings, conversationStore: store, petPreferencesRepositoryService: preferences,
    });
    const quick = await mountQuickInputView(quickRoot, {
      aiSettingsStore: settings, preferencesService: preferences, hideWindow: vi.fn(),
    });

    async function sendChat(expectedCount: number) {
      const input = chatRoot.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
      input.value = '这台设备上部署了什么';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      chatRoot.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
      await vi.waitFor(() => {
        expect(submissions).toHaveLength(expectedCount);
        expect(chatRoot.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value).toBe('');
      });
    }

    async function sendQuick() {
      quick.getInput()!.value = '这台设备上部署了什么';
      await quick.submitCurrentDraft();
      expect(quick.getInput()?.value).toBe('');
    }

    try {
      await vi.waitFor(() => expect(chatRoot.textContent).not.toContain('正在加载历史…'));
      for (const [index, visible] of [true, false, true].entries()) {
        externalDiscovery = visible;
        memoryRevision = index + 1;
        await sendQuick();
        await sendChat((index + 1) * 2);
      }
      capability = false;
      await sendChat(7);
      await sendQuick();

      const turns = submissions as Array<{ input: { conversationId: string }; route: unknown; context: {
        skillsSnapshotId?: string; systemBlocks: string[];
      } }>;
      expect(turns.every((turn) => turn.input.conversationId === existing.id)).toBe(true);
      expect(turns.map((turn) => turn.context.skillsSnapshotId)).toEqual([
        'snapshot-1', 'snapshot-2', 'snapshot-3', 'snapshot-4', 'snapshot-5', 'snapshot-6', undefined, undefined,
      ]);
      // The last pair reverses window order. Only the current quick send
      // carries the speech guidance, even after switching back and forth.
      const speech = (block: string) => block.includes('想停一停再补一句时，空一行');
      expect(turns.map((turn) => turn.context.systemBlocks.filter(speech).length)).toEqual([1, 0, 1, 0, 1, 0, 0, 1]);
      expect(turns[0].context.systemBlocks.find(speech)).toContain('没做成的部分和影响判断的限制');
      for (let index = 0; index < turns.length; index += 2) {
        const [first, second] = turns.slice(index, index + 2);
        expect(first.route).toMatchObject({ modelId: conversationModel.modelId, credentialRef: conversationModel.credentialRef });
        expect(first.route).toEqual(second.route);
        expect(first.context.systemBlocks.filter(block => !speech(block)))
          .toEqual(second.context.systemBlocks.filter(block => !speech(block)));
        expect(first.context.systemBlocks.join('\n')).toContain(`test memory ${Math.min(index / 2 + 1, 3)}`);
      }
      const prompts = turns.map((turn) => turn.context.systemBlocks.join('\n'));
      expect(prompts.map((prompt) => prompt.includes('global:agents/test-device'))).toEqual([true, true, false, false, true, true, false, false]);
      expect(prompts.map((prompt) => prompt.includes('skills_load'))).toEqual([true, true, true, true, true, true, false, false]);
    } finally {
      quick.dispose();
      chat?.dispose();
      preferences.unmount();
    }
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
    expect(root.querySelector('[data-chat-readiness]')?.textContent).toContain('添加模型');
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

  it('restores host-written SQLite sessions across bootstrap reloads without importing localStorage', async () => {
    // ZP-2026-0195.7：桌面消息正文只由宿主轮次写入，窗口不再有写历史的命令；
    // 这里由数据库造数模拟宿主投影，验证两次挂载都从 SQLite 恢复同一会话。
    const root = document.createElement('div');
    const store = installMemoryTauriChatDatabase();
    await store.createSession({ id: 'current', title: 'New conversation', suiteId: DEFAULT_PET_SUITE_ID });
    await store.appendMessage({ id: 'message', sessionId: 'current', role: 'user', content: 'New SQLite message' });
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
    enableHostedChat(invokeMock.getMockImplementation()!);
    const preferences = createPetPreferencesRepositoryService({ repository: createFakePreferencesRepository() });
    await preferences.mount();
    const aiSettingsStore = createMemoryAiSettingsStore();
    aiSettingsStore.saveConfiguration({ providerId: 'openai', serviceName: 'Test', modelId: 'model', modelIds: ['model'] });
    // ZP-2026-0225：默认打开主聊天；两次挂载都定位到这条宿主写入的独立对话。
    const mountOptions = { initialFocusTarget: { sessionId: 'current' }, aiSettingsStore, petPreferencesRepositoryService: preferences, readCredentialStatus: async () => 'available' as const };
    const first = await mountDefaultPetChatApp(root, mountOptions);
    await vi.waitFor(() => expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('New SQLite message'));
    first.controller?.dispose();
    const second = await mountDefaultPetChatApp(root, mountOptions);
    await vi.waitFor(() => expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('New SQLite message'));
    second.controller?.dispose();
    expect(invokeMock.mock.calls.some(([command]) => /local_storage_v1|chat_append_message|chat_update_message_content|chat_replace_tail|chat_fork_session/.test(command))).toBe(false);
  });

  it('keeps desktop chat paused when the hosted turn service is unavailable', async () => {
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
    const root = document.createElement('div');
    const createResponder = vi.fn(async () => () => streamEvents([]));
    const store = createMemoryConversationStore();
    const mounted = await mountDefaultPetChatApp(root, {
      aiSettingsStore: createMemoryAiSettingsStore({ providerId: 'openai', modelId: 'gpt-4o-mini' }),
      conversationStore: store,
      createResponder,
      readCredentialStatus: async () => 'available',
    });

    try {
      await vi.waitFor(() => expect(root.querySelector('[data-chat-readiness]')?.textContent).toContain('聊天服务暂不可用'));
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
      input.value = '本机服务恢复后发送';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(true);
      input.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      expect(createResponder).not.toHaveBeenCalled();
      expect(invokeMock.mock.calls.some(([command]) => command === 'chat_turn_submit')).toBe(false);
      expect(mounted.controller?.getDraftText()).toBe('本机服务恢复后发送');
    } finally {
      mounted.controller?.dispose();
    }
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

  describe('connection entry bootstrap', () => {
    it('consumes the newest buffered target at mount after asynchronous persistence bootstrap', async () => {
      const root = document.createElement('div');
      const settings = createMemoryAiSettingsStore({ configurations: [
        { id: 'initial-a', credentialRef: 'ai-connection:initial-a', providerId: 'ollama', modelId: 'shared', modelIds: ['shared'] },
        { id: 'newest-b', credentialRef: 'ai-connection:newest-b', providerId: 'ollama', modelId: 'shared', modelIds: ['shared', 'other'] },
      ] });
      let resolveSettings!: (value: typeof settings) => void;
      const bootstrap = bootstrapAiPersistence({
        isTauri: () => true,
        createCanonicalStores: () => ({
          settings: new Promise<typeof settings>(resolve => { resolveSettings = resolve; }),
          credentials: Promise.resolve(createMemoryAiCredentialStore()),
        }),
        timeoutMs: 60_000,
      });
      const store = createMemoryConversationStore();
      let pending: { intentId: string; configurationId: string; modelId?: string } | undefined;
      const mounting = mountDefaultPetChatApp(root, {
        aiPersistenceBootstrap: bootstrap, conversationStore: store,
        initialConnectionIntent: { intentId: 'old-entry', configurationId: 'initial-a' },
        readPendingConnectionIntent: () => pending,
        readCredentialStatus: async () => 'available',
      });
      pending = { intentId: 'newest-entry', configurationId: 'newest-b', modelId: 'other' };
      resolveSettings(settings);
      const mounted = await mounting;
      expect(await mounted.controller!.applyConnectionIntent(pending)).toMatchObject({
        status: 'applied', selection: { configurationId: 'newest-b', modelId: 'other' },
      });
      expect((await store.listSessions()).some(session => session.modelSelection?.configurationId === 'initial-a')).toBe(false);
      mounted.controller?.dispose();
    });

    it('applies the initial target after history hydration and retains it on ordinary reopen', async () => {
      const root = document.createElement('div');
      const settings = createMemoryAiSettingsStore({ configurations: [
        { id: 'account-a', credentialRef: 'ai-connection:account-a', providerId: 'openai-compatible', serviceName: 'A', modelId: 'shared-model', modelIds: ['shared-model'], baseURL: 'https://a.example/v1' },
        { id: 'account-b', credentialRef: 'ai-connection:account-b', providerId: 'openai-compatible', serviceName: 'B', modelId: 'shared-model', modelIds: ['shared-model'], baseURL: 'https://b.example/v1' },
      ] });
      const selectionA = { configurationId: 'account-a', modelId: 'shared-model' };
      const selectionB = { configurationId: 'account-b', modelId: 'shared-model' };
      settings.setDefaultChatModel(selectionA);
      settings.setLastUsedModel(selectionA);
      const store = createMemoryConversationStore();
      await store.createSession({ id: 'old-a', title: 'A history', modelSelection: selectionA });
      await store.appendMessage({ sessionId: 'old-a', role: 'user', content: '留在 A 的历史' });
      await store.setActiveSession({ sessionId: 'old-a' });
      const createResponder = vi.fn(async (_settings?: AiSettingsSnapshot) => (input: Parameters<PetChatResponder>[0]) => streamEvents([
        { type: 'chat-text-delta', conversationId: input.conversationId!, messageId: input.messageId!, delta: 'B reply' },
        { type: 'chat-completed', conversationId: input.conversationId!, messageId: input.messageId! },
      ]));
      const intent = { intentId: 'initial-b', configurationId: 'account-b' };
      const options = { aiSettingsStore: settings, conversationStore: store, createResponder, readCredentialStatus: async () => 'available' as const };
      const mounted = await mountDefaultPetChatApp(root, { ...options, initialConnectionIntent: intent });

      expect(await mounted.controller!.applyConnectionIntent(intent)).toEqual({ intentId: 'initial-b', status: 'applied', selection: selectionB });
      const targetId = await store.getActiveSessionId();
      expect(targetId).not.toBe('old-a');
      expect((await store.getSession({ sessionId: targetId! }))?.modelSelection).toEqual(selectionB);
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
      input.value = '从 B 发送';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
      await vi.waitFor(() => expect(createResponder).toHaveBeenCalledWith(expect.objectContaining({
        baseURL: 'https://b.example/v1', modelId: 'shared-model', credentialRef: settings.getConfigurations()[1].credentialRef,
      })));
      await vi.waitFor(async () => expect((await store.getSession({ sessionId: targetId! }))?.messages).toHaveLength(2));
      expect((await store.getSession({ sessionId: 'old-a' }))?.messages.map(message => message.content)).toEqual(['留在 A 的历史']);
      expect(settings.getDefaultChatModel()).toEqual(selectionA);
      expect(await mounted.controller!.applyConnectionIntent(intent)).toMatchObject({ status: 'applied' });
      expect(await store.listSessions()).toHaveLength(2);
      mounted.controller?.dispose();

      const reopened = await mountDefaultPetChatApp(root, options);
      await vi.waitFor(() => expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('从 B 发送'));
      expect(await store.getActiveSessionId()).toBe(targetId);
      expect((await store.getSession({ sessionId: targetId! }))?.modelSelection).toEqual(selectionB);
      reopened.controller?.dispose();
    });

    it('keeps a failed initial intent blocked when AI persistence recovers until a new retry', async () => {
      const root = document.createElement('div');
      const settings = createMemoryAiSettingsStore({ configurations: [{
        id: 'target-b', credentialRef: 'ai-connection:target-b', providerId: 'openai', modelId: 'shared-model', modelIds: ['shared-model', 'other-model'],
      }] });
      const credentials = createMemoryAiCredentialStore();
      const createCanonicalStores = vi.fn(() => ({
        settings: Promise.reject<typeof settings>(new Error('Unavailable')),
        credentials: Promise.reject<typeof credentials>(new Error('Unavailable')),
      }));
      const bootstrap = bootstrapAiPersistence({ isTauri: () => true, createCanonicalStores, timeoutMs: 60_000 });
      await bootstrap.whenSettled();
      const store = createMemoryConversationStore();
      const intent = { intentId: 'failed-b', configurationId: 'target-b', modelId: 'other-model' };
      const mounted = await mountDefaultPetChatApp(root, {
        aiPersistenceBootstrap: bootstrap, conversationStore: store, initialConnectionIntent: intent,
        readCredentialStatus: async () => 'available',
      });
      expect(await mounted.controller!.applyConnectionIntent(intent)).toMatchObject({ status: 'unavailable' });
      createCanonicalStores.mockReturnValue({ settings: Promise.resolve(settings), credentials: Promise.resolve(credentials) });
      bootstrap.retry();
      await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>('[data-chat-model-switch]')?.disabled).toBe(false));
      expect(root.querySelector('[data-chat-connection-intent-notice]')?.textContent).toContain('重试');
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
      input.value = '恢复后仍不允许发送旧目标';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(true);
      expect(await mounted.controller!.applyConnectionIntent(intent)).toMatchObject({ status: 'unavailable' });
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      root.querySelector<HTMLButtonElement>('[data-chat-connection-intent-retry]')!.click();
      await vi.waitFor(async () => expect((await store.getSession({ sessionId: (await store.getActiveSessionId())! }))?.modelSelection).toEqual({ configurationId: 'target-b', modelId: 'other-model' }));
      expect(root.querySelector('[data-chat-model-switch]')?.getAttribute('aria-expanded')).toBe('false');
      mounted.controller?.dispose();
    });
  });

  describe('offline demo mode (ZP-2026-0086)', () => {
    it('routes a demo busy notice retry through the stable controller into real chat', async () => {
      const root = document.createElement('div');
      const mounted = await mountDefaultPetChatApp(root, {
        aiSettingsStore: createMemoryAiSettingsStore(),
        conversationStore: createMemoryConversationStore(),
        requestDemoMode: true,
      });
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
      input.value = '先保留演示输入';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(await mounted.controller!.applyConnectionIntent({ intentId: 'demo-retry', configurationId: 'target' })).toMatchObject({ status: 'busy' });
      const retryInput = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
      retryInput.value = '';
      retryInput.dispatchEvent(new Event('input', { bubbles: true }));
      root.querySelector<HTMLButtonElement>('[data-chat-connection-intent-retry]')!.click();
      await vi.waitFor(() => expect(mounted.demoModeActive).toBe(false));
      await vi.waitFor(() => expect(root.querySelector('[data-chat-connection-intent-notice]')?.textContent).toContain('此连接已删除'));
      expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(true);
      mounted.controller?.dispose();
    });

    it('rejects a connection entry while the demo has a draft without remounting it', async () => {
      const root = document.createElement('div');
      const conversationStore = createMemoryConversationStore();
      const settings = createMemoryAiSettingsStore();
      const result = await mountDefaultPetChatApp(root, {
        aiSettingsStore: settings,
        conversationStore,
        requestDemoMode: true,
      });
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
      input.value = '保留演示草稿';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const intent = { intentId: 'demo-busy', configurationId: 'target' };

      expect(await result.controller!.applyConnectionIntent(intent)).toMatchObject({ status: 'busy' });
      expect(result.demoModeActive).toBe(true);
      expect(root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value).toBe('保留演示草稿');
      expect(root.querySelector('[data-chat-connection-intent-notice]')?.textContent).toContain('输入和对话已保留');
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(await result.controller!.applyConnectionIntent(intent)).toMatchObject({ status: 'busy' });
      expect(await conversationStore.listSessions()).toEqual([]);
      root.querySelector<HTMLButtonElement>('[data-chat-connection-intent-cancel]')!.click();
      // The cancellation result must reach the stable controller even in demo mode.
      expect(await result.controller!.applyConnectionIntent(intent)).toMatchObject({ status: 'cancelled' });
      settings.saveConfiguration({ providerId: 'ollama', serviceName: 'First local model', modelId: 'shared' });
      await vi.waitFor(() => expect(result.demoModeActive).toBe(false));
      expect(root.querySelector('[data-chat-connection-intent-notice]')).toBeNull();
      result.controller?.dispose();
    });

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
      expect(root.querySelector('[data-chat-preview-mode]')).toBeNull();
      expect(root.querySelector('[data-chat-readiness]')).toBeNull();
      expect(root.querySelector('[data-chat-model-label]')?.textContent).toBe('演示模式 · 本地离线');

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
      await vi.waitFor(() => expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain('gpt-4o-mini'));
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

    it('preserves an active turn across bootstrap controller remounts (ZP-2026-0193)', async () => {
      const root = document.createElement('div');
      document.body.append(root);
      const settingsStore = createMemoryAiSettingsStore({
        providerId: 'openai',
        modelId: 'gpt-4o-mini',
        models: [{ id: 'gpt-4o-mini', enabled: true, source: 'recommended' }],
      });
      const credentialStore = createMemoryAiCredentialStore({ openai: 'sk-test-1234' });

      let attempt = 0;
      const createCanonicalStores = vi.fn(() => {
        attempt += 1;
        if (attempt === 2) {
          return {
            settings: Promise.reject(new Error('transient degraded')),
            credentials: Promise.reject(new Error('transient degraded')),
          };
        }
        return {
          settings: Promise.resolve(settingsStore),
          credentials: Promise.resolve(credentialStore),
        };
      });
      const handle = bootstrapAiPersistence({ isTauri: () => true, createCanonicalStores, timeoutMs: 60_000 });
      await handle.whenSettled();

      let releaseReply!: () => void;
      const aborted = vi.fn();
      const conversationStore = createMemoryConversationStore();
      const responder: PetChatResponder = (input) => ({
        async *[Symbol.asyncIterator]() {
          const conversationId = input.conversationId ?? 'missing';
          const messageId = input.messageId ?? 'missing';
          input.signal?.addEventListener('abort', aborted, { once: true });
          yield { type: 'chat-started', conversationId, messageId, suiteId: 'default-pet', providerId: 'openai', modelId: 'gpt-4o-mini' };
          yield { type: 'chat-text-delta', conversationId, messageId, delta: '重建前内容' };
          await new Promise<void>((resolve) => {
            releaseReply = resolve;
          });
          if (input.signal?.aborted) return;
          yield { type: 'chat-text-delta', conversationId, messageId, delta: '+重建后继续完成' };
          yield { type: 'chat-completed', conversationId, messageId };
        },
      });
      const result = await mountDefaultPetChatApp(root, {
        aiPersistenceBootstrap: handle,
        conversationStore,
        readCredentialStatus: vi.fn(async () => 'available' as const),
        createResponder: vi.fn(async () => responder),
      });

      await vi.waitFor(() => expect(root.textContent).not.toContain('正在加载历史…'));
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
      input.value = '重建时不要中断';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(false));
      root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
      await vi.waitFor(() => expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('重建前内容'));

      // Trigger a bootstrap remount (ready -> degraded -> ready) while the turn is running.
      handle.retry();
      await handle.whenSettled();
      expect(aborted).not.toHaveBeenCalled();

      handle.retry();
      await handle.whenSettled();
      expect(aborted).not.toHaveBeenCalled();
      expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('重建前内容');
      expect(root.querySelector('[data-chat-stop]')).not.toBeNull();

      releaseReply();
      await vi.waitFor(() => {
        expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('重建前内容+重建后继续完成');
      });
      result.controller?.dispose();
    });
  });
});
