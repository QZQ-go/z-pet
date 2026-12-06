// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryAiSettingsStore, type AiSettingsSnapshot } from '../ai/ai-settings-store';
import { createMemoryConversationStore } from './conversation-memory-store';
import { mountPetChatApp, type MountPetChatAppOptions, type PetChatAppController, type PetChatResponder } from './pet-chat-app';
import { getChatModelKey } from './pet-chat-ai-routing-state';
import * as attachmentDrafts from './chat-attachment-draft';

const controllers: PetChatAppController[] = [];
afterEach(() => {
  controllers.splice(0).forEach((controller) => controller.dispose());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

async function setup(options: { multiModel?: boolean; history?: boolean } = {}) {
  const settings = createMemoryAiSettingsStore();
  const personal = settings.saveConfiguration({ providerId: 'openai-compatible', serviceName: 'Personal', baseURL: 'https://personal.example/v1', modelId: 'shared', apiFormat: 'openai-chat-completions' });
  const work = settings.saveConfiguration({ providerId: 'openai-compatible', serviceName: 'Work', baseURL: 'https://work.example/v1', modelId: options.multiModel ? 'disabled-test' : 'shared', apiFormat: 'openai-chat-completions', models: options.multiModel ? [
    { id: 'shared', enabled: true, source: 'manual' },
    { id: 'other', enabled: true, source: 'manual' },
    { id: 'disabled-test', enabled: false, source: 'manual' },
  ] : undefined });
  settings.setDefaultChatModel({ configurationId: personal.id, modelId: 'shared' });
  settings.setLastUsedModel({ configurationId: personal.id, modelId: 'shared' });
  const history = createMemoryConversationStore();
  const original = await history.createSession({ id: 'original-a', title: 'Original A', suiteId: 'pet', modelSelection: { configurationId: personal.id, modelId: 'shared' } });
  if (options.history !== false) {
    await history.appendMessage({ id: 'old-user', sessionId: original.id, role: 'user', content: 'A history' });
    await history.appendMessage({ id: 'old-assistant', sessionId: original.id, parentId: 'old-user', role: 'assistant', content: 'A answer', expectedHistoryRevision: 0 });
  }
  const receivedInputs: unknown[] = [];
  const createResponder = vi.fn(async (_settings: AiSettingsSnapshot): Promise<PetChatResponder> => async function* (input) {
    receivedInputs.push(input.messages);
    yield { type: 'chat-text-delta', conversationId: input.conversationId!, messageId: input.messageId!, delta: 'Received' };
    yield { type: 'chat-completed', conversationId: input.conversationId!, messageId: input.messageId! };
  });
  const mount = (overrides: MountPetChatAppOptions = {}) => {
    const root = document.createElement('div'); document.body.append(root);
    const controller = mountPetChatApp(root, { aiSettingsStore: settings, conversationStore: history, createResponder, companionIdentity: { suiteId: 'pet' }, ...overrides });
    controllers.push(controller);
    return { root, controller };
  };
  return { settings, personal, work, history, original, createResponder, receivedInputs, mount };
}

async function ready(root: HTMLElement) {
  await vi.waitFor(() => expect(root.querySelector('.pet-chat-shell')?.getAttribute('data-chat-history-load-status')).toBe('ready'));
}
function input(root: HTMLElement) { return root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!; }
function draft(root: HTMLElement, text: string) {
  input(root).value = text; input(root).dispatchEvent(new Event('input', { bubbles: true }));
}
function send(root: HTMLElement, text = 'B message') {
  draft(root, text); root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
}
function choose(root: HTMLElement, configurationId: string, modelId: string) {
  const key = getChatModelKey({ configurationId, modelId });
  Array.from(root.querySelectorAll<HTMLButtonElement>('[data-chat-model-option]')).find((button) => button.dataset.chatModelOption === key)!.click();
}

describe('explicit connection chat entry', () => {
  it('creates B without sending A history, persists the exact account selection and leaves defaults unchanged', async () => {
    const { personal, work, settings, original, history, createResponder, receivedInputs, mount } = await setup();
    const { root, controller } = mount(); await ready(root);
    const result = await controller.applyConnectionIntent({ intentId: 'entry-b', configurationId: work.id });
    expect(result).toEqual({ intentId: 'entry-b', status: 'applied', selection: { configurationId: work.id, modelId: 'shared' } });
    const currentId = await history.getActiveSessionId();
    expect(currentId).not.toBe(original.id);
    expect((await history.getSession({ sessionId: currentId! }))?.modelSelection).toEqual(result.selection);
    expect((await history.getSession({ sessionId: original.id }))?.modelSelection).toEqual({ configurationId: personal.id, modelId: 'shared' });
    expect((await history.getSession({ sessionId: original.id }))?.messages).toHaveLength(2);
    expect(settings.getDefaultChatModel()).toEqual({ configurationId: personal.id, modelId: 'shared' });
    expect(settings.getLastUsedModel()).toEqual(result.selection);
    expect(root.querySelectorAll('[data-chat-message]')).toHaveLength(0);
    send(root);
    await vi.waitFor(() => expect(createResponder).toHaveBeenCalledOnce());
    expect(createResponder.mock.calls[0][0]).toMatchObject({ modelId: 'shared', baseURL: work.baseURL, credentialRef: work.credentialRef });
    expect(receivedInputs).toEqual([[{ role: 'user', content: 'B message' }]]);
  });

  it('deduplicates an applied intent and reuses only the current matching safe empty session', async () => {
    const { work, history, mount } = await setup(); const { root, controller } = mount(); await ready(root);
    const intent = { intentId: 'entry-b', configurationId: work.id };
    const first = await controller.applyConnectionIntent(intent);
    const selectedId = await history.getActiveSessionId();
    expect(await controller.applyConnectionIntent(intent)).toEqual(first);
    expect(await controller.applyConnectionIntent({ ...intent, intentId: 'entry-b-again' })).toMatchObject({ status: 'applied' });
    expect(await history.getActiveSessionId()).toBe(selectedId);
    expect(await history.listSessions()).toHaveLength(2);
  });

  it('limits multiple models to B and Escape cancels without mutating A or last used', async () => {
    const { work, personal, settings, history, mount } = await setup({ multiModel: true });
    const onConnectionIntentResult = vi.fn();
    const { root, controller } = mount({ onConnectionIntentResult }); await ready(root);
    const intent = { intentId: 'multi-b', configurationId: work.id };
    expect(await controller.applyConnectionIntent(intent)).toMatchObject({ status: 'needs-model' });
    const keys = [...root.querySelectorAll<HTMLButtonElement>('[data-chat-model-option]')].map((button) => JSON.parse(button.dataset.chatModelOption!));
    expect(keys).toEqual([[work.id, 'shared'], [work.id, 'other']]);
    expect(document.activeElement).toBe(root.querySelector('[data-chat-model-search]'));
    expect(input(root).readOnly).toBe(true);
    expect(root.querySelector<HTMLButtonElement>('[data-chat-attach]')?.disabled).toBe(true);
    input(root).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(await controller.applyConnectionIntent(intent)).toMatchObject({ status: 'cancelled' });
    expect(await history.getActiveSessionId()).toBe('original-a');
    expect(await history.listSessions()).toHaveLength(1);
    expect(settings.getLastUsedModel()).toEqual({ configurationId: personal.id, modelId: 'shared' });
    expect(input(root).readOnly).toBe(false);
    expect(onConnectionIntentResult.mock.calls.map(([result]) => result.status)).toEqual(['needs-model', 'cancelled']);
  });

  it('requires an explicit multi-model choice and persists it before reporting applied', async () => {
    const { work, history, createResponder, mount } = await setup({ multiModel: true });
    const onConnectionIntentResult = vi.fn();
    const { root, controller } = mount({ onConnectionIntentResult }); await ready(root);
    await controller.applyConnectionIntent({ intentId: 'multi-b', configurationId: work.id });
    choose(root, work.id, 'other');
    await vi.waitFor(() => expect(onConnectionIntentResult).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'applied', selection: { configurationId: work.id, modelId: 'other' } }), { intentId: 'multi-b', configurationId: work.id }));
    expect((await history.getSession({ sessionId: (await history.getActiveSessionId())! }))?.modelSelection).toEqual({ configurationId: work.id, modelId: 'other' });
    send(root);
    await vi.waitFor(() => expect(createResponder).toHaveBeenCalledOnce());
    expect(createResponder.mock.calls[0][0]).toMatchObject({ modelId: 'other', credentialRef: work.credentialRef });
  });

  it('starts the explicit non-test model without a picker and sends through its exact connection', async () => {
    const { work, personal, settings, history, createResponder, receivedInputs, mount } = await setup({ multiModel: true });
    settings.saveConfiguration({ ...work, modelId: 'shared' });
    const { root, controller } = mount(); await ready(root);
    const intent = { intentId: 'exact-b-other', configurationId: work.id, modelId: 'other' };
    const result = await controller.applyConnectionIntent(intent);
    expect(result).toEqual({ intentId: intent.intentId, status: 'applied', selection: { configurationId: work.id, modelId: 'other' } });
    expect(root.querySelector('[data-chat-model-switch]')?.getAttribute('aria-expanded')).toBe('false');
    expect(settings.getConfigurations().find((configuration) => configuration.id === work.id)?.modelId).toBe('shared');
    expect(settings.getDefaultChatModel()).toEqual({ configurationId: personal.id, modelId: 'shared' });
    expect(settings.getLastUsedModel()).toEqual(result.selection);
    expect(await controller.applyConnectionIntent(intent)).toEqual(result);
    expect(await history.listSessions()).toHaveLength(2);
    send(root);
    await vi.waitFor(() => expect(createResponder).toHaveBeenCalledOnce());
    expect(createResponder.mock.calls[0][0]).toMatchObject({ modelId: 'other', baseURL: work.baseURL, credentialRef: work.credentialRef });
    expect(receivedInputs).toEqual([[{ role: 'user', content: 'B message' }]]);
  });

  it.each(['disabled-test', 'missing-model', 'personal-only'] as const)('blocks invalid explicit %s without a picker or fallback to another enabled model', async (modelId) => {
    const { work, personal, settings, history, createResponder, mount } = await setup({ multiModel: true });
    settings.saveConfiguration({ ...personal, models: [...personal.models, { id: 'personal-only', enabled: true, source: 'manual' }] });
    const { root, controller } = mount(); await ready(root);
    expect(await controller.applyConnectionIntent({ intentId: `invalid-${modelId}`, configurationId: work.id, modelId })).toMatchObject({ status: 'unavailable' });
    expect(root.querySelector('[data-chat-model-switch]')?.getAttribute('aria-expanded')).toBe('false');
    expect(root.querySelector('[data-chat-connection-intent-retry]')).not.toBeNull();
    expect(await history.getActiveSessionId()).toBe('original-a');
    expect(await history.listSessions()).toHaveLength(1);
    expect(settings.getLastUsedModel()).toEqual({ configurationId: personal.id, modelId: 'shared' });
    send(root, 'Do not send to a fallback');
    expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(true);
    expect(createResponder).not.toHaveBeenCalled();
  });

  it('preserves the explicit target across a failed refresh and local retry', async () => {
    const { work, settings, history, mount } = await setup({ multiModel: true });
    settings.refresh = vi.fn().mockRejectedValueOnce(new Error('read unavailable')).mockResolvedValue(undefined);
    const onConnectionIntentResult = vi.fn();
    const { root, controller } = mount({ onConnectionIntentResult }); await ready(root);
    const intent = { intentId: 'retry-b-other', configurationId: work.id, modelId: 'other' };
    expect(await controller.applyConnectionIntent(intent)).toMatchObject({ status: 'unavailable' });
    root.querySelector<HTMLButtonElement>('[data-chat-connection-intent-retry]')!.click();
    await vi.waitFor(() => expect(onConnectionIntentResult).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'applied', selection: { configurationId: work.id, modelId: 'other' } }),
      expect.objectContaining({ configurationId: work.id, modelId: 'other' }),
    ));
    expect(onConnectionIntentResult.mock.calls[1][1].intentId).not.toBe(intent.intentId);
    expect(root.querySelector('[data-chat-model-switch]')?.getAttribute('aria-expanded')).toBe('false');
    expect((await history.getSession({ sessionId: (await history.getActiveSessionId())! }))?.modelSelection?.modelId).toBe('other');
  });

  it('rejects an explicit model disabled while configuration refresh is pending', async () => {
    const { work, settings, history, mount } = await setup({ multiModel: true });
    const { root, controller } = mount(); await ready(root);
    const refreshing = deferred(); settings.refresh = vi.fn(() => refreshing.promise);
    const pending = controller.applyConnectionIntent({ intentId: 'refresh-race-b-other', configurationId: work.id, modelId: 'other' });
    await vi.waitFor(() => expect(settings.refresh).toHaveBeenCalledOnce());
    settings.saveConfiguration({ ...work, models: work.models.map((model) => model.id === 'other' ? { ...model, enabled: false } : model) });
    refreshing.resolve();
    expect(await pending).toMatchObject({ status: 'unavailable' });
    expect(await history.getActiveSessionId()).toBe('original-a');
    expect(await history.listSessions()).toHaveLength(1);
  });

  it('keeps the latest explicit model when rapid clicks share one connection', async () => {
    const { work, settings, history, mount } = await setup({ multiModel: true });
    const { root, controller } = mount(); await ready(root);
    const refreshing = deferred(); settings.refresh = vi.fn().mockReturnValueOnce(refreshing.promise).mockResolvedValue(undefined);
    const older = controller.applyConnectionIntent({ intentId: 'rapid-b-shared', configurationId: work.id, modelId: 'shared' });
    await vi.waitFor(() => expect(settings.refresh).toHaveBeenCalledOnce());
    const newer = await controller.applyConnectionIntent({ intentId: 'rapid-b-other', configurationId: work.id, modelId: 'other' });
    refreshing.resolve();
    expect(await older).toMatchObject({ status: 'superseded' });
    expect(newer).toMatchObject({ status: 'applied', selection: { configurationId: work.id, modelId: 'other' } });
    expect(await history.listSessions()).toHaveLength(2);
    expect((await history.getSession({ sessionId: (await history.getActiveSessionId())! }))?.modelSelection?.modelId).toBe('other');
  });

  it('retains an unsent draft, rejects without queuing and permits a new click after the draft is handled', async () => {
    const { work, history, mount } = await setup({ multiModel: true }); const { root, controller } = mount(); await ready(root);
    draft(root, 'Keep original draft');
    const intent = { intentId: 'draft-b', configurationId: work.id, modelId: 'other' };
    expect(await controller.applyConnectionIntent(intent)).toMatchObject({ status: 'busy' });
    expect(input(root).value).toBe('Keep original draft');
    expect(document.activeElement).toBe(input(root));
    expect(root.querySelector('[data-chat-connection-intent-notice]')?.textContent).toContain('输入和对话已保留');
    draft(root, '');
    expect(await controller.applyConnectionIntent(intent)).toMatchObject({ status: 'busy' });
    expect(await history.getActiveSessionId()).toBe('original-a');
    expect(await controller.applyConnectionIntent({ ...intent, intentId: 'draft-b-retry' })).toMatchObject({ status: 'applied', selection: { configurationId: work.id, modelId: 'other' } });
  });

  it('rejects message editing while preserving the editor content and original model', async () => {
    const { work, history, mount } = await setup(); const { root, controller } = mount(); await ready(root);
    root.querySelector<HTMLButtonElement>('[data-chat-edit-message]')!.click();
    const editor = root.querySelector<HTMLTextAreaElement>('[data-chat-edit-input]')!;
    editor.value = 'Keep edited A'; editor.dispatchEvent(new Event('input', { bubbles: true }));
    expect(await controller.applyConnectionIntent({ intentId: 'edit-b', configurationId: work.id })).toMatchObject({ status: 'busy' });
    expect(root.querySelector<HTMLTextAreaElement>('[data-chat-edit-input]')?.value).toBe('Keep edited A');
    expect(await history.getActiveSessionId()).toBe('original-a');
  });

  it('blocks sends on unavailable B until the user explicitly returns to A', async () => {
    const { work, settings, history, createResponder, mount } = await setup(); const { root, controller } = mount(); await ready(root);
    settings.deleteConfiguration(work.id);
    expect(await controller.applyConnectionIntent({ intentId: 'deleted-b', configurationId: work.id })).toMatchObject({ status: 'unavailable' });
    draft(root, 'Do not send to A');
    expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(true);
    root.querySelector<HTMLFormElement>('[data-chat-composer]')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(createResponder).not.toHaveBeenCalled();
    expect(await history.getActiveSessionId()).toBe('original-a');
    root.querySelector<HTMLButtonElement>('[data-chat-connection-intent-cancel]')!.click();
    expect(input(root).value).toBe('Do not send to A');
    expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(false);
  });

  it('revalidates a model disabled while picker commit refresh is pending', async () => {
    const { work, settings, history, mount } = await setup({ multiModel: true }); const { root, controller } = mount(); await ready(root);
    await controller.applyConnectionIntent({ intentId: 'race-b', configurationId: work.id });
    const refresh = deferred(); settings.refresh = vi.fn(() => refresh.promise);
    choose(root, work.id, 'other');
    settings.saveConfiguration({ ...work, models: work.models.map((model) => model.id === 'other' ? { ...model, enabled: false } : model) });
    refresh.resolve();
    await vi.waitFor(() => expect(root.querySelector('[data-chat-connection-intent-notice]')?.textContent).toContain('已不可用'));
    expect(await history.getActiveSessionId()).toBe('original-a');
    expect(await history.listSessions()).toHaveLength(1);
    draft(root, 'blocked');
    expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(true);
  });

  it('drops an older connection refresh callback when a newer click is applied', async () => {
    const { work, personal, settings, history, mount } = await setup(); const { root, controller } = mount(); await ready(root);
    const slow = deferred(); settings.refresh = vi.fn().mockImplementationOnce(() => slow.promise).mockResolvedValue(undefined);
    const older = controller.applyConnectionIntent({ intentId: 'slow-b', configurationId: work.id });
    await vi.waitFor(() => expect(settings.refresh).toHaveBeenCalledOnce());
    const newer = await controller.applyConnectionIntent({ intentId: 'new-a', configurationId: personal.id });
    expect(newer).toMatchObject({ status: 'applied', selection: { configurationId: personal.id, modelId: 'shared' } });
    const activeId = await history.getActiveSessionId();
    slow.resolve();
    expect(await older).toMatchObject({ status: 'superseded' });
    expect(await history.getActiveSessionId()).toBe(activeId);
    expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain('Personal');
  });

  it('waits for late history before initial B and deduplicates events while hydration is pending', async () => {
    const { work, history, mount } = await setup();
    const active = deferred<string | undefined>(); vi.spyOn(history, 'getActiveSessionId').mockReturnValueOnce(active.promise);
    const intent = { intentId: 'cold-b', configurationId: work.id };
    const { root, controller } = mount({ initialConnectionIntent: intent });
    const event = controller.applyConnectionIntent(intent);
    expect(input(root).readOnly).toBe(true);
    active.resolve('original-a');
    expect(await event).toMatchObject({ status: 'applied', selection: { configurationId: work.id, modelId: 'shared' } });
    expect(await history.listSessions()).toHaveLength(2);
    expect((await history.getSession({ sessionId: 'original-a' }))?.messages).toHaveLength(2);
    expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain('Work');
  });

  it.each(['createSession', 'setActiveSession'] as const)('fails closed and preserves A when %s cannot persist B', async (method) => {
    const { work, personal, settings, history, mount } = await setup(); const { root, controller } = mount(); await ready(root);
    vi.spyOn(history, method).mockRejectedValueOnce(new Error('write failed'));
    expect(await controller.applyConnectionIntent({ intentId: `storage-${method}`, configurationId: work.id })).toMatchObject({ status: 'unavailable' });
    expect(await history.getActiveSessionId()).toBe('original-a');
    expect(settings.getLastUsedModel()).toEqual({ configurationId: personal.id, modelId: 'shared' });
    expect(await history.listSessions()).toHaveLength(1);
    draft(root, 'blocked'); expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(true);
  });

  it('restores a failed intent across remount without retrying or sending through A', async () => {
    const { work, settings, mount } = await setup();
    const refresh = vi.fn().mockRejectedValue(new Error('unavailable')); settings.refresh = refresh;
    const intent = { intentId: 'failure-b', configurationId: work.id };
    const first = mount(); await ready(first.root);
    const result = await first.controller.applyConnectionIntent(intent);
    first.controller.dispose(); first.root.remove();
    const resumed = mount({ initialConnectionIntent: intent, initialConnectionIntentResult: result }); await ready(resumed.root);
    expect(refresh).toHaveBeenCalledOnce();
    draft(resumed.root, 'blocked'); expect(resumed.root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(true);
    expect(resumed.root.querySelector('[data-chat-connection-intent-retry]')).not.toBeNull();
  });

  it('does not cancel streaming A or execute a rejected B click after the round completes', async () => {
    const { work, personal, history, mount } = await setup();
    const completion = deferred();
    let roundSignal: AbortSignal | undefined;
    const createResponder = vi.fn(async (): Promise<PetChatResponder> => async function* (request) {
      roundSignal = request.signal;
      await completion.promise;
      yield { type: 'chat-text-delta', conversationId: request.conversationId!, messageId: request.messageId!, delta: 'A finished' };
      yield { type: 'chat-completed', conversationId: request.conversationId!, messageId: request.messageId! };
    });
    const { root, controller } = mount({ createResponder }); await ready(root);
    send(root, 'Continue A');
    await vi.waitFor(() => expect(createResponder).toHaveBeenCalledOnce());
    const intent = { intentId: 'stream-b', configurationId: work.id, modelId: 'shared' };
    expect(await controller.applyConnectionIntent(intent)).toMatchObject({ status: 'busy' });
    expect(roundSignal?.aborted).toBe(false);
    completion.resolve();
    await vi.waitFor(() => expect(root.textContent).toContain('A finished'));
    expect(await history.getActiveSessionId()).toBe('original-a');
    expect((await history.getSession({ sessionId: 'original-a' }))?.modelSelection).toEqual({ configurationId: personal.id, modelId: 'shared' });
    expect(await controller.applyConnectionIntent(intent)).toMatchObject({ status: 'busy' });
  });

  it('preserves a submitted draft during preflight and rejects B without taking over that turn', async () => {
    const { work, personal, settings, history, createResponder, mount } = await setup();
    const preflight = deferred(); settings.refresh = vi.fn(() => preflight.promise);
    const { root, controller } = mount(); await ready(root);
    send(root, 'A preflight');
    expect(settings.refresh).toHaveBeenCalledOnce();
    expect(await controller.applyConnectionIntent({ intentId: 'preflight-b', configurationId: work.id })).toMatchObject({ status: 'busy' });
    expect(input(root).value).toBe('A preflight');
    preflight.resolve();
    await vi.waitFor(() => expect(createResponder).toHaveBeenCalledOnce());
    expect(createResponder.mock.calls[0][0]).toMatchObject({ credentialRef: personal.credentialRef, baseURL: personal.baseURL });
    expect(await history.getActiveSessionId()).toBe('original-a');
  });

  it('protects an attachment while it is still being read and while it is being saved for A', async () => {
    const { work, personal, settings, history, createResponder, mount } = await setup();
    settings.saveConfiguration({ ...personal, models: personal.models.map((model) => ({ ...model, supportsVision: true })) });
    const reading = deferred<attachmentDrafts.ChatImageAttachmentDraftResult>();
    vi.spyOn(attachmentDrafts, 'appendChatImageAttachmentDrafts').mockReturnValue(reading.promise);
    const saving = deferred<{ storageRef: string }>();
    const writeImageAttachment = vi.fn(() => saving.promise);
    const { root, controller } = mount({ attachmentStorage: { writeImageAttachment, resolveAttachmentSrc: vi.fn(), deleteSessionAttachments: vi.fn() } }); await ready(root);
    const picker = root.querySelector<HTMLInputElement>('[data-chat-attachment-input]')!;
    Object.defineProperty(picker, 'files', { value: [new File(['image'], 'keep.png', { type: 'image/png' })] });
    picker.dispatchEvent(new Event('change', { bubbles: true }));
    expect(await controller.applyConnectionIntent({ intentId: 'read-attachment-b', configurationId: work.id })).toMatchObject({ status: 'busy' });
    reading.resolve({ attachments: [{ id: 'draft-image', name: 'keep.png', mediaType: 'image/png', sizeBytes: 5, dataUrl: 'data:image/png;base64,AAAA' }], errors: [] });
    await vi.waitFor(() => expect(root.querySelector('[data-chat-attachment-drafts]')).not.toBeNull());
    expect(await controller.applyConnectionIntent({ intentId: 'attachment-b', configurationId: work.id })).toMatchObject({ status: 'busy' });
    root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
    await vi.waitFor(() => expect(writeImageAttachment).toHaveBeenCalledOnce());
    expect(await controller.applyConnectionIntent({ intentId: 'save-attachment-b', configurationId: work.id })).toMatchObject({ status: 'busy' });
    saving.resolve({ storageRef: 'a/keep.png' });
    await vi.waitFor(() => expect(createResponder).toHaveBeenCalledOnce());
    expect(createResponder.mock.calls[0][0]).toMatchObject({ credentialRef: personal.credentialRef });
    expect(await history.getActiveSessionId()).toBe('original-a');
  });

  it('rejects while an ordinary selection write is queued and never retries the rejected intent', async () => {
    const { work, personal, history, mount } = await setup(); const { root, controller } = mount(); await ready(root);
    const saving = deferred();
    const originalSetModel = history.setSessionModel;
    const save = vi.spyOn(history, 'setSessionModel').mockImplementationOnce(async (value) => { await saving.promise; await originalSetModel(value); });
    root.querySelector<HTMLButtonElement>('[data-chat-model-switch]')!.click();
    choose(root, personal.id, 'shared');
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    const intent = { intentId: 'queued-write-b', configurationId: work.id };
    expect(await controller.applyConnectionIntent(intent)).toMatchObject({ status: 'busy' });
    saving.resolve();
    await vi.waitFor(async () => expect((await history.getSession({ sessionId: 'original-a' }))?.modelSelection?.configurationId).toBe(personal.id));
    expect(await controller.applyConnectionIntent(intent)).toMatchObject({ status: 'busy' });
    expect(await history.listSessions()).toHaveLength(1);
  });

  it('rolls back B activation and last used when saving AI settings fails', async () => {
    const { work, personal, settings, history, mount } = await setup(); const { root, controller } = mount(); await ready(root);
    settings.flush = vi.fn().mockRejectedValueOnce(new Error('AI save failed')).mockResolvedValue(undefined);
    expect(await controller.applyConnectionIntent({ intentId: 'last-used-failure', configurationId: work.id })).toMatchObject({ status: 'unavailable' });
    expect(await history.getActiveSessionId()).toBe('original-a');
    expect(settings.getLastUsedModel()).toEqual({ configurationId: personal.id, modelId: 'shared' });
    expect(await history.listSessions()).toHaveLength(1);
  });

  it('cleans up a late session create after disposal without applying B', async () => {
    const { work, personal, settings, history, mount } = await setup(); const { root, controller } = mount(); await ready(root);
    const creating = deferred(); const originalCreate = history.createSession;
    const create = vi.spyOn(history, 'createSession').mockImplementationOnce(async (value) => { await creating.promise; return originalCreate(value); });
    const pending = controller.applyConnectionIntent({ intentId: 'disposed-b', configurationId: work.id });
    await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
    controller.dispose(); creating.resolve();
    expect(await pending).toMatchObject({ status: 'superseded' });
    expect(await history.getActiveSessionId()).toBe('original-a');
    expect(settings.getLastUsedModel()).toEqual({ configurationId: personal.id, modelId: 'shared' });
    expect(await history.listSessions()).toHaveLength(1);
  });

  it('does not replay an applied intent after the user has deliberately reopened A', async () => {
    const { work, history, mount } = await setup(); const first = mount(); await ready(first.root);
    const intent = { intentId: 'once-b', configurationId: work.id };
    const result = await first.controller.applyConnectionIntent(intent);
    first.root.querySelector<HTMLButtonElement>('[data-chat-session-row][data-chat-session-id="original-a"]')!.click();
    await vi.waitFor(async () => expect(await history.getActiveSessionId()).toBe('original-a'));
    first.controller.dispose(); first.root.remove();
    const resumed = mount({ initialConnectionIntent: intent, initialConnectionIntentResult: result }); await ready(resumed.root);
    expect(await history.getActiveSessionId()).toBe('original-a');
    expect(resumed.root.querySelector('[data-chat-model-label]')?.textContent).toContain('Personal');
    expect(await history.listSessions()).toHaveLength(2);
  });

  it('records explicit recovery from a failed intent so remount restores usable A', async () => {
    const { work, settings, mount } = await setup(); settings.deleteConfiguration(work.id);
    const onConnectionIntentResult = vi.fn();
    const first = mount({ onConnectionIntentResult }); await ready(first.root);
    const intent = { intentId: 'recover-b', configurationId: work.id };
    await first.controller.applyConnectionIntent(intent);
    first.root.querySelector<HTMLButtonElement>('[data-chat-connection-intent-cancel]')!.click();
    expect(onConnectionIntentResult).toHaveBeenLastCalledWith({ intentId: 'recover-b', status: 'cancelled' }, intent);
    first.controller.dispose(); first.root.remove();
    const resumed = mount({ initialConnectionIntent: intent, initialConnectionIntentResult: onConnectionIntentResult.mock.calls[1][0] }); await ready(resumed.root);
    draft(resumed.root, 'Continue A'); expect(resumed.root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(false);
  });

  it('applies cold B after hydration initialization writes instead of treating them as busy', async () => {
    const { work, history, mount } = await setup();
    await history.createSession({ id: 'original-a', suiteId: 'pet' });
    const onConnectionIntentResult = vi.fn();
    const { root } = mount({ initialConnectionIntent: { intentId: 'unassigned-cold-b', configurationId: work.id }, onConnectionIntentResult });
    await vi.waitFor(() => expect(onConnectionIntentResult).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'applied' }), expect.anything()));
    expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain('Work');
  });

  it('creates a suite-owned B session instead of reusing another suite\'s matching empty session', async () => {
    const { work, history, mount } = await setup();
    await history.createSession({ id: 'original-a', suiteId: 'other-pet', modelSelection: { configurationId: work.id, modelId: 'shared' } });
    const { root, controller } = mount(); await ready(root);
    expect(await controller.applyConnectionIntent({ intentId: 'suite-b', configurationId: work.id })).toMatchObject({ status: 'applied' });
    const activeId = (await history.getActiveSessionId())!;
    expect(activeId).not.toBe('original-a');
    expect((await history.getSession({ sessionId: activeId }))?.suiteId).toBe('pet');
    expect((await history.getSession({ sessionId: 'original-a' }))?.suiteId).toBe('other-pet');
  });

  it('keeps a newer busy rejection visible while the first connection commits and after it succeeds', async () => {
    const { work, personal, settings, mount } = await setup(); const { root, controller } = mount(); await ready(root);
    const saving = deferred(); settings.flush = vi.fn().mockReturnValueOnce(saving.promise).mockResolvedValue(undefined);
    const first = controller.applyConnectionIntent({ intentId: 'committing-b', configurationId: work.id });
    await vi.waitFor(() => expect(settings.flush).toHaveBeenCalledOnce());
    expect(await controller.applyConnectionIntent({ intentId: 'rejected-a', configurationId: personal.id })).toMatchObject({ status: 'busy' });
    expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('本次切换未执行');
    saving.resolve();
    expect(await first).toMatchObject({ status: 'applied' });
    expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('本次切换未执行');
    expect(root.querySelector('[data-chat-connection-intent-retry]')).not.toBeNull();
  });

  it.each(['different', 'same'] as const)('does not let an old flush rollback overwrite a newer %s selection after remount', async (target) => {
    const { work, personal, settings, history, mount } = await setup(); const first = mount(); await ready(first.root);
    const saving = deferred(); settings.flush = vi.fn().mockReturnValueOnce(saving.promise).mockResolvedValue(undefined);
    const pending = first.controller.applyConnectionIntent({ intentId: 'old-b', configurationId: work.id });
    await vi.waitFor(() => expect(settings.flush).toHaveBeenCalledOnce());
    first.controller.dispose(); first.root.remove();
    const newer = mount(); await ready(newer.root);
    const targetConfiguration = target === 'same' ? work : personal;
    expect(await newer.controller.applyConnectionIntent({ intentId: 'new-selection', configurationId: targetConfiguration.id })).toMatchObject({ status: 'applied' });
    const newestActiveId = await history.getActiveSessionId();
    saving.reject(new Error('old save settled late'));
    expect(await pending).toMatchObject({ status: 'superseded' });
    expect(await history.getActiveSessionId()).toBe(newestActiveId);
    expect(settings.getLastUsedModel()).toEqual({ configurationId: targetConfiguration.id, modelId: 'shared' });
  });

  it('keeps a matching session adopted by a newer mount when old activation returns a late failure', async () => {
    const { work, settings, history, mount } = await setup(); const first = mount(); await ready(first.root);
    const activation = deferred(); const originalActivate = history.setActiveSession;
    const activate = vi.spyOn(history, 'setActiveSession').mockImplementationOnce(async (value) => { await originalActivate(value); await activation.promise; });
    const pending = first.controller.applyConnectionIntent({ intentId: 'old-adopted-b', configurationId: work.id });
    await vi.waitFor(() => expect(activate).toHaveBeenCalledOnce());
    const provisionalId = await history.getActiveSessionId();
    first.controller.dispose(); first.root.remove();
    const newer = mount(); await ready(newer.root);
    expect(await newer.controller.applyConnectionIntent({ intentId: 'adopt-b', configurationId: work.id })).toMatchObject({ status: 'applied' });
    expect(await history.getActiveSessionId()).toBe(provisionalId);
    activation.reject(new Error('old activation settled late'));
    expect(await pending).toMatchObject({ status: 'superseded' });
    expect(await history.getActiveSessionId()).toBe(provisionalId);
    expect(await history.getSession({ sessionId: provisionalId! })).toBeDefined();
    expect(settings.getLastUsedModel()).toEqual({ configurationId: work.id, modelId: 'shared' });
  });

  it('routes a local retry through its bootstrap handler with a fresh identity', async () => {
    const { work, settings, mount } = await setup();
    const refresh = vi.fn().mockRejectedValue(new Error('unavailable')); settings.refresh = refresh;
    const onRetryConnectionIntent = vi.fn();
    const { root, controller } = mount({ onRetryConnectionIntent }); await ready(root);
    await controller.applyConnectionIntent({ intentId: 'retry-through-bootstrap', configurationId: work.id, modelId: 'shared' });
    root.querySelector<HTMLButtonElement>('[data-chat-connection-intent-retry]')!.click();
    expect(onRetryConnectionIntent).toHaveBeenCalledOnce();
    expect(onRetryConnectionIntent.mock.calls[0][0]).toMatchObject({ configurationId: work.id, modelId: 'shared' });
    expect(onRetryConnectionIntent.mock.calls[0][0].intentId).not.toBe('retry-through-bootstrap');
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('turns a disappearing picker target into visible unavailability and reveals feedback without changing focus or draft', async () => {
    const { work, settings, mount } = await setup({ multiModel: true });
    const scrollIntoView = vi.fn();
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    try {
      const { root, controller } = mount(); await ready(root);
      await controller.applyConnectionIntent({ intentId: 'disappearing-picker', configurationId: work.id });
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', behavior: 'auto' });
      settings.deleteConfiguration(work.id);
      expect(await controller.applyConnectionIntent({ intentId: 'disappearing-picker', configurationId: work.id })).toMatchObject({ status: 'unavailable' });
      draft(root, 'Preserved after failure');
      input(root).focus();
      await controller.applyConnectionIntent({ intentId: 'draft-busy', configurationId: work.id });
      expect(document.activeElement).toBe(input(root));
      expect(input(root).value).toBe('Preserved after failure');
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', behavior: 'auto' });
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    }
  });

  it('fails closed when B has no enabled models', async () => {
    const { work, settings, history, mount } = await setup();
    settings.saveConfiguration({ ...work, models: work.models.map((model) => ({ ...model, enabled: false })) });
    const { root, controller } = mount(); await ready(root);
    expect(await controller.applyConnectionIntent({ intentId: 'disabled-b', configurationId: work.id })).toMatchObject({ status: 'unavailable' });
    expect(await history.getActiveSessionId()).toBe('original-a');
    expect(root.querySelector('[data-chat-connection-intent-notice]')?.textContent).toContain('没有启用的模型');
  });

  it('applies B with a missing key and lets existing readiness request the credential without falling back to A', async () => {
    const { work, createResponder, mount } = await setup();
    const { root, controller } = mount({ readCredentialStatus: async (settings) => settings.credentialRef === work.credentialRef ? 'missing' : 'available' }); await ready(root);
    expect(await controller.applyConnectionIntent({ intentId: 'missing-key-b', configurationId: work.id })).toMatchObject({ status: 'applied', selection: { configurationId: work.id, modelId: 'shared' } });
    await vi.waitFor(() => expect(root.querySelector('[data-chat-readiness]')?.textContent).toContain('API Key'));
    send(root, 'Blocked on B');
    expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(true);
    expect(createResponder).not.toHaveBeenCalled();
    expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain('Work');
  });

  it('still sends through B when its last connection test failed', async () => {
    const { work, settings, createResponder, mount } = await setup();
    expect(settings.recordConnectionTest(work.id, { modelId: 'shared', testedAt: new Date().toISOString(), ok: false }, work.testRevision)).toBe(true);
    const { root, controller } = mount(); await ready(root);
    expect(await controller.applyConnectionIntent({ intentId: 'failed-test-b', configurationId: work.id })).toMatchObject({ status: 'applied' });
    send(root);
    await vi.waitFor(() => expect(createResponder).toHaveBeenCalledOnce());
    expect(createResponder.mock.calls[0][0]).toMatchObject({ modelId: 'shared', credentialRef: work.credentialRef, baseURL: work.baseURL });
  });
});
