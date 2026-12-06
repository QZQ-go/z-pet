import { invoke } from '@tauri-apps/api/core';
import { appLocalDataDir } from '@tauri-apps/api/path';
import { emitTo } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { bootstrapAiPersistence } from '../ai/ai-persistence-bootstrap';
import type { AssistantSnapshot, AssistantTask } from '../assistant/assistant-client';
import { AUTHORING_READINESS_VERSION } from '../assistant/authoring-readiness';
import type { PetChatAppController } from '../chat/pet-chat-app';
import type { ConversationSession } from '../chat/conversation-store';
import { createConversationTauriSqliteDriver } from '../chat/conversation-tauri-sqlite-store';
import { renderPetChatMessageContent } from '../chat/pet-chat-message-rendering';
import { parseTauriCommandError } from '../shell/tauri-command-policy';
import { validatePiLiveBaseURL, validatePiLiveProfile } from './e2e-pi-live-view';

const RESULT_EVENT = 'z-pet://e2e/pi-live-result';
const STATE_KEY = 'zpet-authoring-live-acceptance-v1';
export const AUTHORING_LIVE_MESSAGE = '这是 ZP0158 的一次真实图片与工具联合验收。请直接读取附图，按从左到右描述两种几何图形的颜色与形状，识别底部四位数字（连续输出）。随后只调用一次 authoring_check，不生图、不构包、不安装、不修改文件。收到真实工具结果后，再用中文简短回复图片数字、两种图形、readinessVersion 和 image-provider 阶段的原始英文 status。数字只能来自图片，看不清请如实说明。';
type Check = { id: string; ok: boolean; actual?: unknown };
type State = { sessionId: string; nonce: string; imageSha256: string };
type EvidenceTask = Pick<AssistantTask, 'id' | 'conversationId' | 'messageId' | 'status' | 'operations'>;

/** Compare the selected reply's rendered text using the production Markdown rules. */
export function authoringLiveReplyDomMatches(root: HTMLElement, messageId: string, markdown: string): boolean {
  const expected = document.createElement('div');
  expected.innerHTML = renderPetChatMessageContent(markdown);
  const message = [...root.querySelectorAll<HTMLElement>('article[data-chat-message="pet"][data-chat-message-id]')]
    .find((element) => element.dataset.chatMessageId === messageId);
  const actual = message?.querySelector('.pet-chat-message__content');
  const normalized = (text: string): string => text.replace(/\s/g, '');
  const expectedText = normalized(expected.textContent ?? '');
  return Boolean(actual && expectedText && normalized(actual.textContent ?? '') === expectedText);
}

/** Exact turn association prevents an older successful task from passing this sample. */
export function authoringLiveEvidenceChecks(session: ConversationSession, tasks: EvidenceTask[], nonce: string): Check[] {
  const users = session.messages.filter((message) => message.role === 'user');
  const user = users.find((message) => message.content === AUTHORING_LIVE_MESSAGE);
  const replies = session.messages.filter((message) => message.role === 'assistant' && message.parentId === user?.id);
  const reply = replies[0];
  const task = tasks.filter((entry) => entry.conversationId === session.id && entry.messageId === user?.id);
  const operations = task.flatMap((entry) => entry.operations.filter((operation) => operation.tool === 'authoring_check'));
  const text = reply?.content ?? '';
  return [
    { id: 'authoring:one-user-turn', ok: users.length === 1 && Boolean(user) },
    { id: 'authoring:image-persisted-on-same-user-message', ok: user?.attachments?.length === 1 && user.attachments[0].kind === 'image'
      && user.attachments[0].mediaType === 'image/png' && user.attachments[0].sizeBytes > 0
      && user.attachments[0].sessionId === session.id && user.attachments[0].messageId === user.id
      && user.attachments[0].storageRef.startsWith('chat/attachments/') },
    { id: 'authoring:one-completed-nonempty-reply', ok: replies.length === 1 && reply?.metadata?.status === 'completed'
      && reply.includeInAiHistory === true && text.trim().length > 0, actual: reply?.metadata?.status ?? 'missing' },
    { id: 'authoring:nonce-read-from-pixels', ok: /^[1-9][0-9]{3}$/.test(nonce) && !AUTHORING_LIVE_MESSAGE.includes(nonce)
      && text.replace(/\s/g, '').includes(nonce) },
    { id: 'authoring:colors-and-shapes-read-from-pixels', ok: /红(?:色)?(?:的)?圆|red\s+circle/i.test(text)
      && /蓝(?:色)?(?:的)?(?:正)?方|blue\s+square/i.test(text) },
    { id: 'authoring:exact-turn-native-tool-completed', ok: task.length === 1 && task[0].status === 'completed'
      && operations.length === 1 && operations[0].ok === true, actual: task.map((entry) => ({ id: entry.id, status: entry.status })) },
    { id: 'authoring:tool-result-reported-in-final-reply', ok: new RegExp(`readinessVersion[^0-9]{0,20}${AUTHORING_READINESS_VERSION}(?:\\D|$)`, 'i').test(text)
      && text.includes('image-provider') && text.includes('not-configured') },
  ];
}

async function until<T>(id: string, read: () => T | Promise<T>, ready: (value: T) => boolean, timeoutMs = 180_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await read();
    if (ready(value)) return value;
    await new Promise<void>((resolve) => setTimeout(resolve, 80));
  }
  throw new Error(`timeout:${id}`);
}

function readState(): State | undefined {
  const raw = localStorage.getItem(STATE_KEY);
  if (!raw) return undefined;
  const value = JSON.parse(raw) as Partial<State>;
  if (typeof value.sessionId !== 'string' || !value.sessionId || !/^[1-9][0-9]{3}$/.test(value.nonce ?? '')
    || !/^[a-f0-9]{64}$/.test(value.imageSha256 ?? '')) throw new Error('invalid-acceptance-state');
  return value as State;
}

async function syntheticImage(nonce: string): Promise<Blob> {
  const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('synthetic-image-unavailable');
  context.fillStyle = '#ffffff'; context.fillRect(0, 0, 640, 360);
  context.fillStyle = '#e02020'; context.beginPath(); context.arc(160, 110, 65, 0, Math.PI * 2); context.fill();
  context.fillStyle = '#2055dd'; context.fillRect(410, 45, 130, 130);
  context.fillStyle = '#111111'; context.font = 'bold 100px monospace'; context.textAlign = 'center';
  context.fillText(nonce, 320, 300);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('synthetic-image-unavailable')), 'image/png'));
}

/** One real image turn, one read-only application tool; reopening never sends another request. */
export async function mountAuthoringLiveChatE2eObserver(root: HTMLElement, controller: PetChatAppController | undefined): Promise<void> {
  const params = new URL(window.location.href).searchParams;
  const action = params.get('action');
  if (params.get('liveAuthoring') !== '1' || !['pi-live-run', 'pi-live-reopen'].includes(action ?? '')) return;
  const checks: Check[] = [];
  const facts: Record<string, unknown> = {};
  let phase = 'isolation';
  const check = (id: string, ok: boolean, actual?: unknown): void => {
    checks.push({ id, ok, ...(actual === undefined ? {} : { actual }) });
    if (!ok) throw new Error(`check:${id}`);
  };
  try {
    validatePiLiveProfile(await appLocalDataDir());
    const baseURL = validatePiLiveBaseURL(params.get('liveBase'), true);
    if (getCurrentWindow().label !== 'pet-chat' || !controller || params.get('liveMemory') === '1') throw new Error('isolated-chat-required');
    const driver = createConversationTauriSqliteDriver(); await driver.initialize();
    const persistence = await bootstrapAiPersistence().whenSettled();
    if (persistence.status !== 'ready') throw new Error('ai-not-ready');
    const model = params.get('liveModel');
    const configuration = persistence.aiSettingsStore.getConfigurations().find((entry) => entry.serviceName === 'Pi live provider acceptance');
    check('authoring:explicit-live-vision-route', configuration?.baseURL === baseURL && configuration.providerId === 'openai-compatible'
      && configuration.apiFormat === 'openai-chat-completions' && configuration.models.some((entry) => entry.id === model && entry.supportsVision === true));
    check('authoring:automatic-title-disabled', persistence.aiSettingsStore.getTitleTaskModel() === null);
    const readActive = async (): Promise<ConversationSession | undefined> => {
      const sessionId = await driver.getActiveSessionId(); return sessionId ? driver.getSession({ sessionId }) : undefined;
    };
    let state = readState();
    let session: ConversationSession | undefined;
    const idle = (): boolean => {
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
      return !root.querySelector('[data-chat-stop]') && Boolean(input && !input.disabled && !input.readOnly);
    };
    if (action === 'pi-live-run') {
      phase = 'synthetic-attachment';
      check('authoring:no-replay-of-existing-sample', !state);
      const initial = await until('selected-session', readActive, (value) => value?.modelSelection?.modelId === model
        && value.modelSelection.configurationId === configuration?.id && controller.getDraftState().sessionId === value.id
        && !controller.isConnectionIntentBusy());
      if (!initial || initial.messages.length) throw new Error('fresh-session-required');
      // The composer refuses attachments while a connection intent is pending; the busy flag alone
      // does not cover its preparing phases, which can still be running on a slower machine.
      await until('connection-intent-settled', () => root.querySelector('[data-chat-connection-intent-notice]'), (notice) => notice === null, 30_000);
      const random = crypto.getRandomValues(new Uint32Array(1))[0];
      const nonce = String(1000 + random % 9000);
      const image = await syntheticImage(nonce);
      const digest = await crypto.subtle.digest('SHA-256', await image.arrayBuffer());
      state = { sessionId: initial.id, nonce, imageSha256: [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('') };
      // This verification state never enters the prompt, filename or native workspace.
      localStorage.setItem(STATE_KEY, JSON.stringify(state));
      const picker = root.querySelector<HTMLInputElement>('[data-chat-attachment-input]');
      if (!picker) throw new Error('attachment-input-missing');
      const files = new DataTransfer(); files.items.add(new File([image], '合成图片验收.png', { type: 'image/png' }));
      picker.files = files.files; picker.dispatchEvent(new Event('change', { bubbles: true }));
      await until('attachment-ready', () => root.querySelector('[data-chat-attachment-drafts] img'), Boolean, 30_000);
      phase = 'real-image-and-tool-turn';
      await until('composer-idle', idle, Boolean, 30_000);
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
      if (!input) throw new Error('composer-missing');
      input.value = AUTHORING_LIVE_MESSAGE; input.dispatchEvent(new Event('input', { bubbles: true }));
      const send = await until('send-enabled', () => root.querySelector<HTMLButtonElement>('[data-chat-send]'), (button) => Boolean(button && !button.disabled), 30_000);
      send!.click();
      facts.realChatRequests = 1;
      session = await until('turn-terminal', () => driver.getSession({ sessionId: initial.id }), (value) => Boolean(value && idle()
        && value.messages.some((message) => message.role === 'assistant' && ['completed', 'failed', 'cancelled', 'interrupted'].includes(message.metadata?.status ?? ''))));
    } else {
      phase = 'cold-reopen';
      if (!state) throw new Error('acceptance-state-missing');
      await until('connection-entry-settled', () => controller.isConnectionIntentBusy(), (busy) => !busy, 30_000);
      await controller.locateMessage({ sessionId: state.sessionId });
      session = await driver.getSession({ sessionId: state.sessionId });
      facts.realChatRequests = 0;
    }
    if (!state || !session) throw new Error('acceptance-session-missing');
    const suiteId = session.suiteId ?? 'default-suite';
    const user = session.messages.find((message) => message.role === 'user' && message.content === AUTHORING_LIVE_MESSAGE);
    const snapshot = await until('same-turn-tool-terminal', () => invoke<AssistantSnapshot>('assistant_snapshot', { suiteId }),
      (value) => value.tasks.some((task) => task.conversationId === session!.id && task.messageId === user?.id
        && ['completed', 'failed', 'cancelled', 'interrupted'].includes(task.status)), 15_000);
    checks.push(...authoringLiveEvidenceChecks(session, snapshot.tasks, state.nonce));
    const reply = session.messages.find((message) => message.role === 'assistant' && message.parentId === user?.id);
    const task = snapshot.tasks.find((entry) => entry.conversationId === session!.id && entry.messageId === user?.id);
    Object.assign(facts, { sessionId: session.id, suiteId, userMessageId: user?.id, assistantMessageId: reply?.id,
      taskId: task?.id, imageSha256: state.imageSha256, imageNonce: state.nonce, imageWidth: 640, imageHeight: 360,
      attachmentId: user?.attachments?.[0]?.id, replyChars: reply?.content.length ?? 0, reply: reply?.content,
      nativeOperations: task?.operations.map(({ tool, ok, code }) => ({ tool, ok, code })) });
    const rendered = await until('reply-visible', () => Boolean(reply && authoringLiveReplyDomMatches(root, reply.id, reply.content)),
      Boolean, 10_000).catch(() => false);
    check('authoring:final-reply-visible-in-production-dom', rendered);
  } catch (error) {
    const native = parseTauriCommandError(error);
    const message = error instanceof Error ? error.message : '';
    const actual = native && /^[a-z0-9-]+$/.test(native.code) && /^[a-z0-9-]+$/.test(native.stage)
      ? `native:${native.code}:${native.stage}` : /^(?:(?:timeout:|check:)[a-z0-9:-]+|[a-z-]+)$/.test(message) ? message : 'observer-failed';
    checks.push({ id: `observer:${phase}`, ok: false, actual });
  }
  await emitTo('main', RESULT_EVENT, { ok: checks.length > 0 && checks.every((entry) => entry.ok), checks, facts });
}
