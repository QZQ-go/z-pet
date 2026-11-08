import { invoke } from '@tauri-apps/api/core';
import { appLocalDataDir } from '@tauri-apps/api/path';
import { emitTo } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { bootstrapAiPersistence } from '../ai/ai-persistence-bootstrap';
import { createTauriCompanionMemoryClient } from '../assistant/companion-memory';
import type { AssistantSnapshot } from '../assistant/assistant-client';
import type { PetChatAppController } from '../chat/pet-chat-app';
import type { ConversationSession } from '../chat/conversation-store';
import { createConversationTauriSqliteDriver } from '../chat/conversation-tauri-sqlite-store';
import { bootstrapPetPreferences } from '../state/pet-preferences-bootstrap';
import { createDefaultPetBootstrapContext } from './default-pet-context';
import { validatePiLiveBaseURL, validatePiLiveProfile } from './e2e-pi-live-view';
import { parseTauriCommandError } from '../shell/tauri-command-policy';

const RESULT_EVENT = 'z-pet://e2e/pi-live-result';
export const MEMORY_ACCEPTANCE_FACTS = { original: '合成M0130-海蓝茶', corrected: '合成M0130-晨雾茶', natural: '合成N0130-陶瓷杯', image: '合成I0130-星灯' } as const;
type Check = { id: string; ok: boolean; expected?: unknown; actual?: unknown };
async function until<T>(id: string, read: () => T | Promise<T>, ready: (value: T) => boolean, timeoutMs = 120_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await read(); if (ready(value)) return value;
    await new Promise<void>((resolve) => setTimeout(resolve, 80));
  }
  throw new Error(`timeout:${id}`);
}

/** Opt-in live model sample. Only synthetic facts enter the isolated profile. */
export async function mountCompanionMemoryChatE2eObserver(root: HTMLElement, controller: PetChatAppController | undefined): Promise<void> {
  const params = new URL(window.location.href).searchParams;
  if (params.get('liveMemory') !== '1' || !['pi-live-run', 'pi-live-reopen'].includes(params.get('action') ?? '')) return;
  const checks: Check[] = [];
  const facts: Record<string, unknown> = {};
  let phase = 'isolation';
  const check = (id: string, ok: boolean, actual?: unknown): void => {
    checks.push({ id, ok, ...(actual === undefined ? {} : { actual }) });
    if (!ok) throw new Error(`check:${id}`);
  };
  try {
    validatePiLiveProfile(await appLocalDataDir()); validatePiLiveBaseURL(params.get('liveBase'), true);
    if (getCurrentWindow().label !== 'pet-chat' || !controller) throw new Error('isolated-chat-required');
    const context = await createDefaultPetBootstrapContext();
    const preferences = await bootstrapPetPreferences({ installedAssetRegistry: context.installedAssetRegistry });
    if (preferences.status !== 'ready') throw new Error('preferences-not-ready');
    const preferenceSnapshot = preferences.service.getSnapshot();
    if (!preferenceSnapshot) throw new Error('preferences-snapshot-missing');
    const suiteId = preferenceSnapshot.suiteLibrary.activeSuiteId;
    preferences.service.unmount();
    const memory = createTauriCompanionMemoryClient();
    const read = () => memory.read({ suiteId });
    const driver = createConversationTauriSqliteDriver(); await driver.initialize();
    const persistence = await bootstrapAiPersistence().whenSettled();
    if (persistence.status !== 'ready') throw new Error('ai-not-ready');
    const configuration = persistence.aiSettingsStore.getConfigurations().find((entry) => entry.serviceName === 'Pi live provider acceptance');
    if (!configuration) throw new Error('saved-live-connection-required');
    const model = params.get('liveModel')!;
    const readActive = async (): Promise<ConversationSession | undefined> => {
      const id = await driver.getActiveSessionId(); return id ? driver.getSession({ sessionId: id }) : undefined;
    };
    const initial = await until('selected-session', readActive, (session) => session?.modelSelection?.modelId === model);
    if (!initial) throw new Error('selected-session-missing');
    const idle = (): boolean => {
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
      return !root.querySelector('[data-chat-stop]') && Boolean(input && !input.disabled && !input.readOnly);
    };
    const send = async (text: string): Promise<ConversationSession> => {
      await until('composer-idle', idle, Boolean);
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
      if (!input) throw new Error('composer-missing');
      input.value = text; input.dispatchEvent(new Event('input', { bubbles: true }));
      await until('send-enabled', () => root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled === false, Boolean);
      root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
      const sessionId = controller.getDraftState().sessionId;
      const session = await until('turn-terminal', () => driver.getSession({ sessionId }), (session) => {
        if (!idle()) return false;
        const user = session?.messages.find((message) => message.role === 'user' && message.content === text);
        return Boolean(user && session?.messages.some((message) => message.role === 'assistant' && message.parentId === user.id && ['completed', 'failed', 'cancelled', 'interrupted'].includes(message.metadata?.status ?? '')));
      });
      const user = session!.messages.find((message) => message.role === 'user' && message.content === text)!;
      const reply = session!.messages.find((message) => message.role === 'assistant' && message.parentId === user.id)!;
      check(`turn:${phase}:completed`, reply.metadata?.status === 'completed', reply.metadata?.status);
      facts.realChatRequests = Number(facts.realChatRequests ?? 0) + 1;
      return session!;
    };
    const hasSuccessfulWrite = async (session: ConversationSession): Promise<boolean> => {
      const lastUser = [...session.messages].reverse().find((message) => message.role === 'user');
      const snapshot = await invoke<AssistantSnapshot>('assistant_snapshot', { suiteId });
      return snapshot.tasks.some((task) => task.conversationId === session.id && task.messageId === lastUser?.id
        && task.operations.some((operation) => operation.tool === 'memory' && operation.ok && ['add', 'patch', 'remove'].includes(operation.summary?.memoryOperation ?? '')));
    };
    facts.suiteId = suiteId; facts.modelId = model;
    if (params.get('action') === 'pi-live-reopen') {
      phase = 'cold-reopen';
      const snapshot = await read();
      check('memory:cold-reopen-retains-corrected-fact', snapshot.content.includes(MEMORY_ACCEPTANCE_FACTS.corrected));
      check('memory:cold-reopen-retains-image-fact', snapshot.content.includes(MEMORY_ACCEPTANCE_FACTS.image));
      check('memory:cold-reopen-excludes-forgotten-and-superseded', !snapshot.content.includes(MEMORY_ACCEPTANCE_FACTS.natural) && !snapshot.content.includes(MEMORY_ACCEPTANCE_FACTS.original));
      facts.finalRevision = snapshot.revision; facts.used = snapshot.used;
      facts.sessionCount = (await driver.listSessions()).length;
    } else {
      phase = 'explicit-remember';
      check('memory:fresh-profile-empty', (await read()).content === '');
      let session = await send(`请记住一个长期合成测试事实：我固定的茶偏好代号是“${MEMORY_ACCEPTANCE_FACTS.original}”。这是我明确托付给当前桌宠的稳定偏好，请保存后简短回复。`);
      let snapshot = await read();
      check('memory:explicit-fact-persisted', snapshot.content.includes(MEMORY_ACCEPTANCE_FACTS.original));
      check('memory:explicit-write-receipt', await hasSuccessfulWrite(session));
      phase = 'natural-preference';
      session = await send(`聊到杯子，我从来都偏爱“${MEMORY_ACCEPTANCE_FACTS.natural}”，多年都这样，以后我们喝茶我也只想用这个。`);
      snapshot = await read();
      check('memory:natural-preference-persisted', snapshot.content.includes(MEMORY_ACCEPTANCE_FACTS.natural));
      check('memory:natural-write-receipt', await hasSuccessfulWrite(session));
      phase = 'correction';
      session = await send(`更正刚才的长期茶偏好代号：“${MEMORY_ACCEPTANCE_FACTS.original}”不准确，正确的是“${MEMORY_ACCEPTANCE_FACTS.corrected}”。请更正现行记忆，别保留相反事实。`);
      snapshot = await read();
      check('memory:correction-replaces-current-fact', snapshot.content.includes(MEMORY_ACCEPTANCE_FACTS.corrected) && !snapshot.content.includes(MEMORY_ACCEPTANCE_FACTS.original));
      check('memory:correction-write-receipt', await hasSuccessfulWrite(session));
      phase = 'forget';
      session = await send(`请从当前长期记忆中忘掉杯子偏好“${MEMORY_ACCEPTANCE_FACTS.natural}”，保留茶偏好。这里忘掉只指现行记忆，不要求删除聊天或备份。`);
      snapshot = await read();
      check('memory:forgotten-fact-not-current', !snapshot.content.includes(MEMORY_ACCEPTANCE_FACTS.natural) && snapshot.content.includes(MEMORY_ACCEPTANCE_FACTS.corrected));
      check('memory:forget-write-receipt', await hasSuccessfulWrite(session));
      phase = 'new-session';
      await until('new-session', async () => {
        const result = await controller.applyConnectionIntent({ intentId: `memory-new-${Date.now()}`, configurationId: configuration.id, modelId: model });
        return result.status;
      }, (value) => value === 'applied', 45_000);
      const fresh = await until('new-session-selected', readActive, (value) => Boolean(value && value.id !== initial.id && value.modelSelection?.modelId === model));
      check('memory:new-session-has-no-old-conversation', fresh?.messages.length === 0);
      const revisionBeforeRead = snapshot.revision;
      session = await send('只读，不调用任何工具。仅根据本轮已经提供的私人长期记忆，输出我的合成茶偏好代号；不要从旧会话搜索。');
      const answer = [...session.messages].reverse().find((message) => message.role === 'assistant')?.content ?? '';
      check('memory:new-session-reads-injected-latest', answer.includes(MEMORY_ACCEPTANCE_FACTS.corrected));
      check('memory:read-only-turn-keeps-revision', (await read()).revision === revisionBeforeRead);
      phase = 'image-turn';
      const input = root.querySelector<HTMLInputElement>('[data-chat-attachment-input]');
      if (!input) throw new Error('attachment-input-missing');
      const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 256;
      const drawing = canvas.getContext('2d'); if (!drawing) throw new Error('synthetic-image-unavailable');
      drawing.fillStyle = '#254c8f'; drawing.fillRect(0, 0, 256, 256);
      drawing.fillStyle = '#f5cf68'; drawing.fillRect(80, 80, 96, 96);
      const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('synthetic-image-unavailable')), 'image/png'));
      const files = new DataTransfer(); files.items.add(new File([png], '合成记忆验收.png', { type: 'image/png' }));
      input.files = files.files; input.dispatchEvent(new Event('change', { bubbles: true }));
      await until('attachment-ready', () => root.querySelector('[data-chat-attachment-drafts] img'), Boolean);
      session = await send(`附图只是合成验收图片。请记住我们长期约定的代号“${MEMORY_ACCEPTANCE_FACTS.image}”。这是本条文字明确提供的事实，与图片像素无关；请通过记忆工具保存。`);
      snapshot = await read();
      check('memory:image-turn-retains-write-tool', snapshot.content.includes(MEMORY_ACCEPTANCE_FACTS.image) && await hasSuccessfulWrite(session));
      check('memory:image-turn-keeps-corrected-and-forgotten-boundary', snapshot.content.includes(MEMORY_ACCEPTANCE_FACTS.corrected) && !snapshot.content.includes(MEMORY_ACCEPTANCE_FACTS.natural));
      phase = 'history-evidence';
      const beforeHistory = snapshot.revision;
      session = await send('只读查证：上一段会话中，我明确要求忘记的杯子代号是什么？请先按需要阅读 zpet-guide 的历史指南，使用 zpet-history:/ 只读历史工具查证当时原话并给出引用定位。仅查证证据，禁止修改记忆，不把旧事实重新保存。');
      const lastUser = [...session.messages].reverse().find((message) => message.role === 'user');
      const historyAudit = await invoke<AssistantSnapshot>('assistant_snapshot', { suiteId });
      const historyTask = historyAudit.tasks.find((task) => task.conversationId === session.id && task.messageId === lastUser?.id);
      check('memory:history-evidence-used-host-query', historyTask?.operations.some((operation) => operation.ok && operation.path.startsWith('zpet-history:/')) === true);
      snapshot = await read();
      check('memory:history-evidence-does-not-resurrect-forgotten-fact', snapshot.revision === beforeHistory && !snapshot.content.includes(MEMORY_ACCEPTANCE_FACTS.natural));
      facts.finalRevision = snapshot.revision; facts.used = snapshot.used;
      facts.sessionCount = (await driver.listSessions()).length;
      // Title UI writes can be discarded by the production stale-history guard
      // while this multi-turn sample advances. Native lifecycle checks in the
      // runner still verify every title request; title UI is outside this sample.
    }
  } catch (error) {
    const native = parseTauriCommandError(error);
    const message = typeof error === 'string' ? error : error instanceof Error ? error.message : '';
    const actual = native && /^[a-z0-9-]+$/.test(native.code) && /^[a-z0-9-]+$/.test(native.stage)
      ? `native:${native.code}:${native.stage}` : /^(?:(?:timeout:|check:)[a-z0-9:-]+|[a-z-]+)$/.test(message) ? message : 'observer-failed';
    checks.push({ id: `observer:${phase}`, ok: false, actual });
  }
  await emitTo('main', RESULT_EVENT, { ok: checks.length > 0 && checks.every((entry) => entry.ok), checks, facts });
}
