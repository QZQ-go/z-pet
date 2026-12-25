import { invoke } from '@tauri-apps/api/core';
import { appLocalDataDir } from '@tauri-apps/api/path';
import { listen } from '@tauri-apps/api/event';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import type { AiSettingsStore } from '../ai/ai-settings-store';
import { bootstrapAiPersistence } from '../ai/ai-persistence-bootstrap';
import type { AssistantSnapshot } from '../assistant/assistant-client';
import type { PetChatAppController } from '../chat/pet-chat-app';
import type { ConversationSession } from '../chat/conversation-store';
import { createConversationTauriSqliteDriver } from '../chat/conversation-tauri-sqlite-store';
import { openPetChatWindow } from '../shell/pet-chat-window';
import { parseTauriCommandError } from '../shell/tauri-command-policy';
import { createTauriSkillRegistryClient } from '../skills/pet-skill-registry-client';
import { bootstrapPetPreferences } from '../state/pet-preferences-bootstrap';

const RESULT_EVENT = 'z-pet://e2e/chat-history-result';
const FIRST_SESSION = 'history-e2e-session-1';
const LAST_SESSION = 'history-e2e-session-5';
const FACT = '周三 15:00 在青竹书店和林舟确认展架方案，代号青禾 4821。';
const QUESTION = '今天第一次聊天时，我说的计划是什么？';
const WAIT_MS = 180_000;

type Check = { id: string; ok: boolean };
type Result = {
  status: 'chat-history-ok' | 'chat-history-failed' | 'chat-history-error';
  operation: 'chat-history';
  checks: Check[];
  facts?: { modelId: string; suiteId: string; sessionCount: number; tools: string[]; historyQueries: number; replyCharacters: number };
  error?: string;
};

async function isolatedHistoryProfile(): Promise<void> {
  const root = (await appLocalDataDir()).replace(/\\/g, '/');
  if (!/com\.qzq\.zpet\.history[-.][^/]+\/?$/.test(root)) {
    throw new Error('chat-history acceptance requires a unique history-* isolated identifier');
  }
}

async function until<T>(read: () => Promise<T>, ready: (value: T) => boolean, timeout = WAIT_MS): Promise<T> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await read();
    if (ready(value)) return value;
    await new Promise<void>((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('chat-history acceptance did not settle');
}

function selectedConnection(): Record<string, unknown> {
  const raw = new URL(window.location.href).searchParams.get('historyConnection');
  if (!raw || raw.length > 32_768) throw new Error('low-sensitive saved connection metadata is required');
  const candidate: unknown = JSON.parse(raw);
  const fields = new Set(['id', 'providerId', 'servicePresetId', 'serviceName', 'modelId', 'apiFormat', 'baseURL', 'authPolicy', 'credentialRef', 'modelIds', 'models']);
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)
    || Object.keys(candidate).some((key) => !fields.has(key))) throw new Error('unsupported connection metadata');
  const connection = candidate as Record<string, unknown>;
  if (!['openai', 'openrouter', 'openai-compatible'].includes(String(connection.providerId))
    || connection.apiFormat !== 'openai-chat-completions'
    || typeof connection.modelId !== 'string' || !connection.modelId
    || typeof connection.id !== 'string' || !connection.id
    || typeof connection.credentialRef !== 'string' || !connection.credentialRef.startsWith('ai-connection:')) {
    throw new Error('chat-history acceptance requires a saved supported Chat Completions connection');
  }
  return connection;
}

function failure(stage: string, cause: unknown): string {
  const native = parseTauriCommandError(cause);
  if (native) return `${stage}: ${native.code} (${native.stage})`;
  return `${stage}: ${cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : 'native-operation-failed'}`;
}

/** Explicit isolated main-window E2E action. Never reads credentials or production history. */
export async function runChatHistoryE2eAction(root: HTMLElement, settings: AiSettingsStore): Promise<void> {
  const checks: Check[] = [];
  let chat: WebviewWindow | null = null;
  let unlisten: (() => void) | undefined;
  let observerTimer: ReturnType<typeof setTimeout> | undefined;
  let stage = 'isolated-profile';
  let result: Result;
  try {
    await isolatedHistoryProfile();
    stage = 'connection-metadata';
    const metadata = selectedConnection();
    const configuration = settings.saveConfiguration(metadata);
    if (configuration.credentialRef !== metadata.credentialRef) throw new Error('saved connection identity changed');
    stage = 'credential-presence';
    if (configuration.authPolicy !== 'none') {
      const present = await invoke<boolean>('ai_has_chat_credential', { providerId: configuration.providerId, credentialRef: configuration.credentialRef });
      if (!present) throw new Error('saved connection credential is unavailable to the normal runtime');
    }
    settings.setDefaultChatModel({ configurationId: configuration.id, modelId: configuration.modelId });
    settings.setLastUsedModel({ configurationId: configuration.id, modelId: configuration.modelId });
    settings.setTitleTaskModel(null);
    stage = 'connection-persistence';
    await settings.flush?.();
    let acceptResult: (result: Result) => void = () => {};
    const promise = new Promise<Result>((resolve, reject) => {
      acceptResult = resolve;
      observerTimer = setTimeout(() => reject(new Error('chat-history WebView result timed out')), WAIT_MS + 10_000);
    });
    unlisten = await listen<Result>(RESULT_EVENT, (event) => { clearTimeout(observerTimer); acceptResult(event.payload); });
    stage = 'production-chat-open';
    await openPetChatWindow({ focusTarget: { sessionId: LAST_SESSION } });
    chat = await WebviewWindow.getByLabel('pet-chat');
    if (!chat) throw new Error('production pet-chat WebView is unavailable');
    stage = 'production-chat-result';
    const observed = await promise;
    result = { ...observed, checks: [...checks, ...observed.checks] };
    if (result.checks.some((check) => !check.ok)) result.status = 'chat-history-failed';
  } catch (error) {
    result = { status: 'chat-history-error', operation: 'chat-history', checks, error: failure(stage, error) };
  } finally {
    unlisten?.();
    clearTimeout(observerTimer);
    if (chat) {
      try { await invoke('prepare_tool_window_close', { label: chat.label }); } catch { /* Close still reclaims this isolated view. */ }
      try { await chat.destroy(); } catch { /* The host may already have destroyed it. */ }
    }
  }
  root.dataset.e2eAiPersistenceStatus = result.status;
  await invoke('e2e_report_result', { payload: JSON.stringify(result) });
}

/** Exercises the already-mounted production composer, native broker and persisted reply. */
export async function mountChatHistoryE2eObserver(root: HTMLElement, controller: PetChatAppController | undefined): Promise<void> {
  const checks: Check[] = [];
  let stage = 'chat-isolated-profile';
  let preferences: Awaited<ReturnType<typeof bootstrapPetPreferences>> | undefined;
  let result: Result;
  try {
    await isolatedHistoryProfile();
    if (!controller) throw new Error('production chat controller is unavailable');
    stage = 'chat-ai-persistence';
    const persistence = await bootstrapAiPersistence().whenSettled();
    if (persistence.status !== 'ready') throw new Error('chat persistence is unavailable');
    stage = 'chat-database-initialize';
    const driver = createConversationTauriSqliteDriver();
    await driver.initialize();
    const url = new URL(window.location.href);
    if (url.searchParams.get('historySeeded') !== '1') {
      stage = 'chat-empty-start';
      // The companion landing page deliberately creates no empty session.
      const initial = await driver.listSessions();
      if (initial.some((session) => session.messageCount > 0)) throw new Error('chat-history acceptance requires an empty isolated database');
      for (const summary of initial) {
        const session = await driver.getSession({ sessionId: summary.id });
        if (!session || session.messages.length) throw new Error('isolated initial session is not empty');
      }
      stage = 'chat-current-pet';
      preferences = await bootstrapPetPreferences();
      if (preferences.status !== 'ready') throw new Error('isolated preferences are unavailable');
      const suiteId = preferences.service.getSnapshot()?.suiteLibrary.activeSuiteId;
      const selection = persistence.aiSettingsStore.getDefaultChatModel();
      if (!suiteId || !selection) throw new Error('isolated current pet/model is unavailable');
      stage = 'chat-synthetic-seed';
      for (const summary of initial) await driver.deleteSession({ sessionId: summary.id });
      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const sessions = [];
      for (let index = 1; index <= 5; index++) {
        const sessionId = `history-e2e-session-${index}`;
        const createdAt = index === 5 ? now.toISOString() : new Date(midnight.getTime() + index * 60_000).toISOString();
        const messages = [];
        if (index < 5) {
          const userId = `history-e2e-user-${index}`;
          messages.push({ id: userId, sessionId, role: 'user', includeInAiHistory: true, createdAt,
            content: index === 1 ? `第一次的计划：${FACT}` : `第 ${index} 次聊的是另一件事，独立标记 UNSELECTED_SESSION_${index}_PRIVATE_BODY。` });
          messages.push({ id: `history-e2e-reply-${index}`, sessionId, parentId: userId, role: 'assistant', includeInAiHistory: true,
            content: '收到，记下这次聊天的安排。', createdAt: new Date(Date.parse(createdAt) + 1_000).toISOString() });
        }
        sessions.push({
          session: { id: sessionId, suiteId, title: '今天的计划', titleSource: 'user-renamed', createdAt, modelSelection: selection },
          messages,
        });
      }
      // ZP-2026-0195.7：窗口写历史的 IPC 已退役，合成历史改由运行器用
      // ZPET_E2E_HISTORY_SEED=1 开启的 E2E 造数命令一次写入。
      await invoke('e2e_seed_chat_history', { payload: JSON.stringify(sessions) });
      await driver.setActiveSession({ sessionId: LAST_SESSION });
      url.searchParams.set('historySeeded', '1');
      window.location.replace(url.toString());
      return;
    }
    stage = 'chat-seeded-history';
    checks.push({ id: 'synthetic:five-independent-sessions', ok: (await driver.listSessions()).length === 5 });
    const fifth = await driver.getSession({ sessionId: LAST_SESSION });
    const suiteId = fifth?.suiteId;
    if (!suiteId || fifth.messages.length || !fifth.modelSelection) throw new Error('empty fifth synthetic session is unavailable');
    const baseline: ConversationSession[] = [];
    for (let index = 1; index <= 4; index++) {
      const session = await driver.getSession({ sessionId: `history-e2e-session-${index}` });
      if (!session || session.suiteId !== suiteId) throw new Error('synthetic source history is unavailable');
      baseline.push(session);
    }
    const skills = await createTauriSkillRegistryClient().chatSnapshot(suiteId);
    checks.push({ id: 'skills:bundled-chat-history-captured', ok: skills?.skills.some((skill) => skill.name === 'zpet-guide' && skill.skillId === 'builtin/zpet-guide') ?? false });
    stage = 'chat-fifth-session-locate';
    await controller.locateMessage({ sessionId: LAST_SESSION });
    await until(async () => root.querySelector<HTMLElement>('[data-chat-messages]')?.dataset.conversationId === LAST_SESSION
      && Boolean(root.querySelector<HTMLTextAreaElement>('[data-chat-input]')), Boolean, 20_000);
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
    if (!input) throw new Error('production composer is unavailable');
    stage = 'chat-natural-request';
    input.value = QUESTION;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await until(async () => root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled === false, Boolean, 20_000);
    root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
    const final = await until(() => driver.getSession({ sessionId: LAST_SESSION }), (session) => Boolean(session?.messages.some((message) => message.role === 'assistant')
      && !root.querySelector('[data-chat-stop]')));
    const reply = final?.messages.find((message) => message.role === 'assistant');
    stage = 'chat-native-result';
    const snapshot = await invoke<AssistantSnapshot>('assistant_snapshot', { suiteId });
    const task = [...snapshot.tasks].reverse().find((entry) => entry.conversationId === LAST_SESSION);
    const history = task?.operations.filter((operation) => operation.path.startsWith('zpet-history:/')) ?? [];
    const tools = task?.operations.map((operation) => operation.tool) ?? [];
    const guideIndex = tools.indexOf('skills_load');
    const referenceIndex = tools.indexOf('skills_read_reference');
    const historyIndex = tools.findIndex((tool) => ['ls', 'grep', 'read'].includes(tool));
    checks.push({ id: 'chat:plain-natural-language-request', ok: final?.messages[0]?.content === QUESTION && !QUESTION.includes('$') });
    checks.push({ id: 'skills:successful-load-recorded', ok: task?.operations.some((operation) => operation.tool === 'skills_load' && operation.ok) ?? false });
    checks.push({ id: 'skills:successful-reference-recorded', ok: task?.operations.some((operation) => operation.tool === 'skills_read_reference' && operation.ok) ?? false });
    checks.push({ id: 'skills:references-before-history', ok: guideIndex >= 0 && referenceIndex > guideIndex && historyIndex > referenceIndex });
    checks.push({ id: 'history:actual-list-and-read', ok: history.some((operation) => operation.tool === 'ls' && operation.ok) && history.some((operation) => operation.tool === 'read' && operation.ok) });
    checks.push({ id: 'history:bounded-native-calls', ok: history.length > 0 && history.length <= 8 && history.every((operation) => operation.bytes === null || operation.bytes <= 16_384) });
    checks.push({ id: 'chat:first-session-fact-recalled', ok: !!reply?.content.includes('青禾') && !!reply?.content.includes('4821') && !!reply?.content.includes('青竹') });
    checks.push({ id: 'chat:actual-source-cited', ok: !!reply?.content.includes(FIRST_SESSION) || !!reply?.content.includes('history-e2e-user-1') || !!reply?.content.includes('00:01') });
    checks.push({ id: 'chat:completed-pi-task', ok: task?.status === 'completed' && !reply?.metadata?.errorCode });
    checks.push({ id: 'history:active-session-stayed-fifth', ok: await driver.getActiveSessionId(suiteId) === LAST_SESSION });
    for (const session of baseline) {
      checks.push({ id: `history:source-${session.id}-unchanged`, ok: JSON.stringify(session) === JSON.stringify(await driver.getSession({ sessionId: session.id })) });
    }
    checks.push({ id: 'history:no-unselected-body-in-reply', ok: !reply?.content.includes('UNSELECTED_SESSION_') });
    result = { status: checks.every((check) => check.ok) ? 'chat-history-ok' : 'chat-history-failed', operation: 'chat-history', checks,
      facts: { modelId: fifth.modelSelection.modelId, suiteId, sessionCount: (await driver.listSessions()).length, tools, historyQueries: history.length, replyCharacters: [...(reply?.content ?? '')].length } };
  } catch (error) {
    result = { status: 'chat-history-error', operation: 'chat-history', checks, error: failure(stage, error) };
  } finally {
    preferences?.status === 'ready' && preferences.service.unmount();
  }
  const main = await WebviewWindow.getByLabel('main');
  if (!main) throw new Error('isolated main window is unavailable');
  await main.emit(RESULT_EVENT, result);
}
