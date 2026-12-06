/**
 * Upgrade / rollback / re-switch drill driver.
 *
 * Injected into every WebView of the tree under test. The main window
 * instance orchestrates the phase and reports receipts to the drill runner
 * over HTTP; the `pet-chat` window instance performs DOM actions on request.
 *
 * The driver must run unchanged against the OLD tree (desktop chat through
 * the WebView window path) and the NEW tree (hosted turns), so it may only
 * import modules and use DOM attributes that exist in both trees:
 * - /src/ai/ai-persistence-bootstrap (getDefaultAiPersistenceBootstrap)
 * - /src/shell/pet-chat-window (openPetChatWindow)
 * - chat selectors: [data-chat-input], [data-chat-messages] (dataset.conversationId),
 *   [data-chat-send], [data-chat-stop], [data-chat-titlebar-new-session],
 *   [data-chat-session-row|item|menu], [data-chat-session-rename],
 *   [data-chat-rename-input], [data-chat-rename-save],
 *   article[data-chat-message="<role>"], .pet-chat-history-notice,
 *   [data-chat-legacy-conversation] (NEW tree only; reported when present),
 *   [data-chat-edit|retry|regenerate|fork-message] (disabled state is reported).
 */

import { getCurrentWebviewWindow, WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { emitTo, listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import { getDefaultAiPersistenceBootstrap } from '/src/ai/ai-persistence-bootstrap';
import { openPetChatWindow } from '/src/shell/pet-chat-window';
import { getHostedChatClient } from '/src/chat/hosted-chat';

const label = getCurrentWebviewWindow().label;
const target = document.querySelector('#app') as HTMLElement | null;
const EVENT = 'upgrade-drill';

const composerSelector = '[data-chat-input]';
const messagesSelector = '[data-chat-messages]';
const legacyNoticeSelector = '[data-chat-legacy-conversation]';
const alertSelector = '[role="alert"]';
const configureAiSelector = '[data-chat-configure-ai]';
const mutationButtonSelector = '[data-chat-edit-message], [data-chat-retry-message], [data-chat-regenerate-message], [data-chat-fork-message]';

const root = () => document;
const conversationId = () => root().querySelector(messagesSelector)?.getAttribute('data-conversation-id') ?? null;
const chatWindowPresent = () => Boolean(root().querySelector(messagesSelector));

type TranscriptEntry = { role: string; text: string };

/** Same-origin through the vite proxy; awaited by the scenario so receipts
 * reach the runner in order before the phase-completion receipt. The receipt
 * envelope fields are reserved: payload fields cannot override them. */
function report(id: string, data: Record<string, unknown> = {}): Promise<void> {
  return fetch('/drill/report', {
    method: 'POST',
    body: JSON.stringify({ ...data, id, label, at: Date.now() }),
  }).then(() => undefined, () => undefined);
}

async function until<T>(fn: () => T | null | undefined | false, message: string, ms = 30000): Promise<T> {
  const end = Date.now() + ms;
  let lastError: unknown;
  while (Date.now() < end) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise(resolve => setTimeout(resolve, 60));
  }
  throw new Error(`${message}${lastError ? ` (last error: ${String(lastError)})` : ''}`);
}

/**
 * One entry per message article. `text` is the message bubble content only
 * (action button labels rendered next to the bubble are excluded so baseline
 * comparisons do not depend on which controls a tree renders).
 */
function transcript(): TranscriptEntry[] {
  return Array.from(document.querySelectorAll<HTMLElement>('article[data-chat-message]')).map(article => ({
    role: article.getAttribute('data-chat-message') ?? '',
    text: (article.querySelector('.pet-chat-message__content')?.textContent ?? article.textContent ?? '').trim(),
  }));
}

function transcriptTexts(): string[] {
  return transcript().map(entry => entry.text);
}

function sidebarRows(): Array<{ id: string; title: string; active: boolean }> {
  return Array.from(document.querySelectorAll<HTMLElement>('[data-chat-session-row]')).map(row => ({
    id: row.getAttribute('data-chat-session-id') ?? '',
    title: (row.querySelector('strong')?.textContent ?? '').trim(),
    active: row.getAttribute('aria-current') === 'page',
  }));
}

function observation() {
  const input = document.querySelector<HTMLTextAreaElement>(composerSelector);
  return {
    conversationId: conversationId(),
    chatWindowPresent: chatWindowPresent(),
    inputReadOnly: input?.readOnly ?? null,
    inputDisabled: input?.disabled ?? null,
    sendDisabled: document.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled ?? null,
    stopPresent: Boolean(document.querySelector('[data-chat-stop]')),
    typingPresent: Boolean(document.querySelector('[data-chat-typing]')),
    configureAiPresent: Boolean(document.querySelector(configureAiSelector)),
    alertTexts: Array.from(document.querySelectorAll(alertSelector)).map(el => (el.textContent ?? '').trim().slice(0, 200)),
    legacyNoticeText: document.querySelector(legacyNoticeSelector)?.textContent?.trim() ?? null,
    notices: Array.from(document.querySelectorAll('.pet-chat-history-notice')).map(el => (el.textContent ?? '').trim().slice(0, 200)),
    transcript: transcript(),
    sidebar: sidebarRows(),
  };
}

function mutationControlState() {
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>(mutationButtonSelector));
  return {
    present: buttons.length,
    enabled: buttons.filter(button => !button.disabled).length,
    kinds: buttons.map(button => ({
      kind: ['data-chat-edit-message', 'data-chat-retry-message', 'data-chat-regenerate-message', 'data-chat-fork-message']
        .find(attr => button.hasAttribute(attr)) ?? 'unknown',
      disabled: button.disabled,
    })),
  };
}

async function type(selector: string, value: string): Promise<void> {
  const element = await until(() => document.querySelector<HTMLTextAreaElement>(selector), `input ${selector} appeared`);
  element.value = value;
  element.dispatchEvent(new Event('input', { bubbles: true }));
}

async function clickEnabled(selector: string, message: string, ms = 30000): Promise<void> {
  const element = await until(() => {
    const button = document.querySelector<HTMLButtonElement>(selector);
    return button && !button.disabled ? button : null;
  }, message, ms);
  element.click();
}

function rowSelector(id: string): string {
  return `[data-chat-session-row][data-chat-session-id="${id}"]`;
}

async function waitReply(reply: string, ms = 45000): Promise<void> {
  const expected = `${reply}`;
  await until(() => {
    if (document.querySelector('[data-chat-stop]')) return null;
    if (document.querySelector('[data-chat-typing]')) return null;
    const settled = transcriptTexts().some(text => text.includes(expected));
    return settled ? settled : null;
  }, `assistant reply settled: ${expected}`, ms);
}

// ---------------------------------------------------------------------------
// pet-chat window: performs DOM actions on command and answers with a result.
// ---------------------------------------------------------------------------

type AskPayload = { seq: number; action: string; [key: string]: unknown };

let mountedReported = false;

/** Both trees mark the shell while stored conversations are still being read; the conversation shown first is a
 *  placeholder that the stored list replaces, so nothing is created or sent before the read settles. */
async function historySettled(): Promise<void> {
  await until(() => document.querySelector('.pet-chat-shell')?.getAttribute('data-chat-history-load-status') === 'loading' ? null : true,
    'stored conversations were not read');
}

async function handleAction(data: AskPayload): Promise<Record<string, unknown>> {
  if (data.action !== 'probe' && data.action !== 'chat-mounted') await historySettled();
  switch (data.action) {
    case 'probe':
      return observation();
    case 'sidebar':
      return { sidebar: sidebarRows(), conversationId: conversationId() };
    case 'open': {
      const id = String(data.id);
      const expectTexts = Array.isArray(data.expectTexts) ? data.expectTexts.map(String) : [];
      const row = await until(() => document.querySelector(rowSelector(id)), `session row for ${id} appeared`);
      (row as HTMLElement).click();
      await until(() => {
        if (conversationId() !== id) return null;
        const texts = transcriptTexts();
        return expectTexts.every(expected => texts.some(text => text.includes(expected))) ? true : null;
      }, `conversation ${id} opened with its history`, 45000);
      return { ...observation(), mutation: mutationControlState() };
    }
    case 'send': {
      const text = String(data.text);
      const reply = String(data.reply ?? `${text}-reply`);
      const before = conversationId();
      const expectation = String(data.expect ?? 'stay');
      await type(composerSelector, text);
      await clickEnabled('[data-chat-send]', 'send button enabled');
      if (expectation === 'leave') {
        await until(() => conversationId() && conversationId() !== before, 'send moved to a new conversation', 45000);
      } else {
        await until(() => conversationId() === before, 'send stayed in the same conversation', 20000);
      }
      await waitReply(reply);
      return { before, ...observation(), mutation: mutationControlState() };
    }
    case 'new-session': {
      // The trees reuse an existing empty conversation when one exists, so
      // "new session" means: end up in an empty conversation, clicking the
      // button only when the current one already has content.
      const emptyConversation = () => {
        const current = conversationId();
        return current && transcriptTexts().length === 0 ? current : null;
      };
      if (!emptyConversation()) {
        await clickEnabled('[data-chat-titlebar-new-session]', 'new session button enabled');
        await until(() => emptyConversation(), 'new empty conversation selected');
      }
      return { id: conversationId(), ...observation() };
    }
    case 'rename': {
      const id = String(data.id);
      const title = String(data.title);
      const row = await until(() => document.querySelector(rowSelector(id)), `session row for ${id} appeared`);
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 140 }));
      await clickEnabled(`[data-chat-session-menu][data-chat-session-id="${id}"] [data-chat-session-rename]`, 'rename menu item appeared');
      await type('[data-chat-rename-input]', title);
      await clickEnabled('[data-chat-rename-save]', 'rename save button enabled');
      await until(() => {
        const current = document.querySelector(rowSelector(id))?.querySelector('strong')?.textContent?.trim();
        return current === title ? current : null;
      }, `row title became ${title}`);
      await until(() => !document.querySelector('[data-chat-rename-dialog]'), 'rename dialog closed');
      return { ...observation(), sidebar: sidebarRows() };
    }
    case 'hosted-probe': {
      // Diagnostic: the raw hosted turn list for the conversation on screen.
      // Works in both trees (the client returns null when hosted chat is off).
      const client = await getHostedChatClient();
      if (!client) return { enabled: false };
      const current = conversationId();
      if (!current) return { enabled: true, conversationId: null };
      const session = await invoke<{ suiteId?: string } | null>('chat_get_session', { input: { sessionId: current } }).catch(error => ({ error: String(error) }));
      const suiteId = (session as { suiteId?: string })?.suiteId ?? null;
      if (!suiteId) return { enabled: true, conversationId: current, suiteId: null, session };
      const listed = await client.list(suiteId, current);
      return {
        enabled: true,
        conversationId: current,
        suiteId,
        forkCreationEnabled: listed.forkCreationEnabled,
        revision: listed.revision,
        turns: listed.turns.map(turn => ({
          state: turn.state,
          attemptId: turn.target.attemptId,
          projectionPending: turn.projectionPending,
          submissionId: turn.submissionId,
          reply: turn.reply ?? null,
        })),
      };
    }
    default:
      throw new Error(`unknown action ${data.action}`);
  }
}

// ---------------------------------------------------------------------------
// main window: runs the phase scenario.
// ---------------------------------------------------------------------------

let askSeq = 0;
const pendingAsks = new Map<number, { resolve: (value: Record<string, unknown>) => void; reject: (error: Error) => void }>();

// Respond to a chat-window ask even while the scenario is already failing.
function settlePendingAsks(): void {
  for (const [seq, pending] of pendingAsks) {
    pending.reject(new Error(`scenario failed before action ${seq} was answered`));
    pendingAsks.delete(seq);
  }
}

function tellChat(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const seq = ++askSeq;
  return new Promise((resolve, reject) => {
    pendingAsks.set(seq, { resolve, reject });
    void emitTo('pet-chat', EVENT, { seq, ...payload }).catch(error => {
      pendingAsks.delete(seq);
      reject(error instanceof Error ? error : new Error(String(error)));
    });
    setTimeout(() => {
      if (pendingAsks.has(seq)) {
        pendingAsks.delete(seq);
        reject(new Error(`chat window did not answer action ${payload.action} in time`));
      }
    }, 120000);
  });
}

let chatMounts = 0;

async function openChat(): Promise<void> {
  // The main window has no chat DOM of its own; the pet-chat instance reports
  // `mounted` once its transcript container rendered.
  const previous = chatMounts;
  await openPetChatWindow();
  await until(() => (chatMounts > previous ? { mounts: chatMounts } : null), 'chat window mounted', 60000);
}

async function chatProbeSnapshot(): Promise<Record<string, unknown>> {
  try {
    return await tellChat({ action: 'probe' });
  } catch (error) {
    return { unreachable: String(error) };
  }
}

async function configureFixtureConnection(origin: string): Promise<Record<string, unknown>> {
  const persistence = await getDefaultAiPersistenceBootstrap().whenSettled();
  if (persistence.status !== 'ready') throw new Error(`settings unavailable: ${persistence.status}`);
  const modelId = 'drill-fixture';
  const saved = persistence.aiSettingsStore.saveConfiguration({
    providerId: 'openai-compatible',
    servicePresetId: 'custom-openai-compatible',
    serviceName: 'Upgrade Drill',
    modelId,
    apiFormat: 'openai-chat-completions',
    baseURL: `${origin}/v1`,
    authPolicy: 'required',
    modelIds: [modelId],
    models: [{ id: modelId, added: true, enabled: true, source: 'manual', supportsToolCalls: true, supportsVision: false }],
  });
  await persistence.aiCredentialStore.setCredential(saved.credentialRef, 'zpet-local-only-fixture-key');
  persistence.aiSettingsStore.setDefaultChatModel({ configurationId: saved.id, modelId });
  // Keep the title task off so the fixture only sees the scripted chat turns.
  persistence.aiSettingsStore.setTitleTaskModel(null);
  await persistence.aiSettingsStore.flush();
  return {
    configurationId: saved.id,
    credentialRef: saved.credentialRef,
    baseURL: `${origin}/v1`,
    defaultModel: modelId,
  };
}

function readExpectedConfiguration(): { configurationId: string; credentialRef: string; modelId: string } {
  return {
    configurationId: String(params.get('expectedConfigurationId')),
    credentialRef: String(params.get('expectedCredentialRef')),
    modelId: String(params.get('expectedModelId')),
  };
}

type BaselineConversation = { id: string; title: string; texts: string[] };

function readBaseline(): Record<string, BaselineConversation> {
  const raw = params.get('baseline');
  if (!raw) throw new Error('baseline query parameter is missing');
  return JSON.parse(raw) as Record<string, BaselineConversation>;
}

async function openConversation(id: string, conversation: BaselineConversation) {
  const result = await tellChat({ action: 'open', id, expectTexts: conversation.texts });
  return result;
}

async function runMode(mode: string, origin: string): Promise<void> {
  if (mode === 'seed') {
    const configured = await configureFixtureConnection(origin);
    await report('configured', { ...configured, settingsStatus: (await getDefaultAiPersistenceBootstrap().whenSettled()).status });
    await openChat();
    const turn = async (text: string) => tellChat({ action: 'send', text, expect: 'stay' });
    const newSession = async () => tellChat({ action: 'new-session' });
    const c1 = await newSession();
    await turn('seed-c1-1');
    await turn('seed-c1-2');
    await turn('seed-c1-3');
    const c2 = await newSession();
    await turn('seed-c2-1');
    await turn('seed-c2-2');
    await tellChat({ action: 'rename', id: String(c2.id), title: '演练-改名' });
    const c3 = await newSession();
    await turn('seed-c3-1');
    const sidebar = await tellChat({ action: 'sidebar' });
    const conversations: Record<string, unknown> = {};
    for (const [name, id] of [['c1', c1.id], ['c2', c2.id], ['c3', c3.id]] as const) {
      const opened = await tellChat({ action: 'open', id: String(id), expectTexts: [`seed-${name}-`] });
      conversations[name] = opened;
    }
    await report('seeded', {
      connection: configured,
      ids: { c1: c1.id, c2: c2.id, c3: c3.id },
      sidebar: sidebar.sidebar,
      conversations,
      final: observation(),
    });
    return;
  }

  if (mode === 'upgrade') {
    const persistence = await getDefaultAiPersistenceBootstrap().whenSettled();
    if (persistence.status !== 'ready') throw new Error(`settings unavailable: ${persistence.status}`);
    const expected = readExpectedConfiguration();
    const configurations = persistence.aiSettingsStore.getConfigurations();
    const found = configurations.find(item => item.id === expected.configurationId);
    const defaultChatModel = persistence.aiSettingsStore.getDefaultChatModel();
    await report('settings-checked', {
      status: persistence.status,
      configurationCount: configurations.length,
      found: Boolean(found),
      credentialRef: found?.credentialRef ?? null,
      defaultChatModel,
      expected,
    });
    await openChat();
    await report('chat-probe', await chatProbeSnapshot());
    const baseline = readBaseline();
    for (const key of ['c1', 'c2', 'c3'] as const) {
      const opened = await openConversation(baseline[key].id, baseline[key]);
      await report(`upgrade-conv-${key}`, { baseline: baseline[key], observed: opened });
    }
    // A send inside the legacy conversation C1 must land in a NEW conversation.
    const reopenedC1 = await openConversation(baseline.c1.id, baseline.c1);
    const forked = await tellChat({ action: 'send', text: 'after-upgrade-c1', expect: 'leave' });
    const forkedId = String(forked.conversationId);
    const c1After = await openConversation(baseline.c1.id, baseline.c1);
    await report('c1-fork', { from: baseline.c1.id, to: forkedId, reopened: reopenedC1, observed: forked, c1After });
    // A fresh conversation completes two hosted turns.
    const n1 = await tellChat({ action: 'new-session' });
    await tellChat({ action: 'send', text: 'hosted-n1-1', expect: 'stay' });
    const n1Second = await tellChat({ action: 'send', text: 'hosted-n1-2', expect: 'stay' });
    await report('n1-done', { conversationId: n1.id, second: n1Second });
    await report('upgrade-done', { s3: forkedId, n1: n1.id });
    return;
  }

  if (mode === 'migrated') {
    await openChat();
    await report('chat-probe', await chatProbeSnapshot());
    const baseline = readBaseline();
    for (const key of ['c1', 'c2', 'c3'] as const) {
      const opened = await openConversation(baseline[key].id, baseline[key]);
      const hostedProbe = await tellChat({ action: 'hosted-probe' });
      await new Promise(resolve => setTimeout(resolve, 3000));
      const settledProbe = await tellChat({ action: 'hosted-probe' });
      const settled = await tellChat({ action: 'probe' });
      await report(`migrated-conv-${key}`, {
        baseline: baseline[key],
        observed: opened,
        hostedProbe,
        settledProbe,
        settledNotice: settled.legacyNoticeText,
        settledMutation: settled.mutation ?? null,
      });
    }
    await openConversation(baseline.c2.id, baseline.c2);
    const followUp = await tellChat({ action: 'send', text: 'migrated-followup-c2', expect: 'stay' });
    await report('migrated-followup', { conversationId: baseline.c2.id, observed: followUp });
    await report('migrated-done', {});
    return;
  }

  if (mode === 'rollback') {
    await openChat();
    await report('chat-probe', await chatProbeSnapshot());
    const sidebar = await tellChat({ action: 'sidebar' });
    const baseline = readBaseline();
    const conversations: Record<string, unknown> = {};
    for (const key of ['c1', 'c2', 'c3'] as const) {
      const opened = await openConversation(baseline[key].id, baseline[key]);
      conversations[key] = opened;
    }
    await openConversation(baseline.c2.id, baseline.c2);
    const c2Turn = await tellChat({ action: 'send', text: 'rollback-c2-turn', expect: 'stay' });
    await report('rollback-done', {
      sidebar: sidebar.sidebar,
      conversations,
      c2Turn,
      ids: { c1: baseline.c1.id, c2: baseline.c2.id, c3: baseline.c3.id },
    });
    return;
  }

  if (mode === 'reswitch') {
    await openChat();
    await report('chat-probe', await chatProbeSnapshot());
    const sidebar = await tellChat({ action: 'sidebar' });
    const baseline = readBaseline();
    const conversations: Record<string, unknown> = {};
    for (const key of ['c1', 'c2', 'c3'] as const) {
      const opened = await openConversation(baseline[key].id, baseline[key]);
      conversations[key] = opened;
    }
    const expectedUpgrade = JSON.parse(params.get('upgradeState') ?? '{}') as { s3?: string; n1?: string; s3Texts?: string[]; n1Texts?: string[] };
    const hosted: Record<string, unknown> = {};
    if (expectedUpgrade.s3) {
      hosted.s3 = await tellChat({
        action: 'open',
        id: expectedUpgrade.s3,
        expectTexts: expectedUpgrade.s3Texts ?? ['after-upgrade-c1'],
      });
      hosted.s3Probe = await tellChat({ action: 'hosted-probe' });
    }
    if (expectedUpgrade.n1) {
      hosted.n1 = await tellChat({
        action: 'open',
        id: expectedUpgrade.n1,
        expectTexts: expectedUpgrade.n1Texts ?? ['hosted-n1-1', 'hosted-n1-2'],
      });
      hosted.n1Probe = await tellChat({ action: 'hosted-probe' });
      const n1Turn = await tellChat({ action: 'send', text: 'reswitch-n1-turn', expect: 'stay' });
      hosted.n1Turn = n1Turn;
    }
    await report('reswitch-done', { sidebar: sidebar.sidebar, conversations, hosted, ids: baseline });
    return;
  }

  throw new Error(`unknown mode ${mode}`);
}

const params = new URL(import.meta.url).searchParams;
const mode = params.get('mode') ?? '';
const origin = params.get('origin') ?? '';

void listen(EVENT, ({ payload }) => {
  const data = payload as AskPayload;
  if (label === 'pet-chat') {
    void handleAction(data)
      .then(result => emitTo('main', EVENT, { seq: data.seq, ok: true, result }))
      .catch(error => emitTo('main', EVENT, { seq: data.seq, ok: false, error: String(error) }));
    return;
  }
  if (label === 'main') {
    const pending = pendingAsks.get(data.seq);
    if (!pending) return;
    pendingAsks.delete(data.seq);
    if (data.ok) pending.resolve((data.result ?? {}) as Record<string, unknown>);
    else pending.reject(new Error(String(data.error)));
  }
}, { target: { kind: 'WebviewWindow', label } });

if (label === 'pet-chat') {
  void until(() => (chatWindowPresent() ? true : null), 'chat window rendered', 60000).then(() => {
    mountedReported = true;
    void emitTo('main', EVENT, { mounted: true });
  }).catch(error => {
    void emitTo('main', EVENT, { mounted: false, error: String(error) });
  });
}

if (label === 'main') {
  void listen(EVENT, ({ payload }) => {
    const data = payload as { mounted?: boolean; error?: string };
    if (data.mounted === true) chatMounts++;
    if (data.mounted === false) report('chat-mount-failed', { error: data.error ?? null });
  }, { target: { kind: 'WebviewWindow', label } });
  void runMode(mode, origin).catch(async error => {
    settlePendingAsks();
    const snapshot = await chatProbeSnapshot();
    report('error', { message: error instanceof Error ? error.message : String(error), mode, chat: snapshot });
  });
}

// Keep the window-scoped reference alive for the lifetime of the page.
void target;
