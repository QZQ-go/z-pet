import { appLocalDataDir } from '@tauri-apps/api/path';
import { emitTo } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { invoke } from '@tauri-apps/api/core';
import { bootstrapAiPersistence } from '../ai/ai-persistence-bootstrap';
import type { PetChatAppController } from '../chat/pet-chat-app';
import type { ConversationSession } from '../chat/conversation-store';
import { createConversationTauriSqliteDriver } from '../chat/conversation-tauri-sqlite-store';
import { defaultAiChatTraceStore } from '../chat/pet-chat-observability';
import { bootstrapPetPreferences } from '../state/pet-preferences-bootstrap';
import { createDefaultPetBootstrapContext } from './default-pet-context';

const READY_EVENT = 'z-pet://e2e/pi-images-ready';
const RESULT_EVENT = 'z-pet://e2e/pi-images-result';
const DIRECT = 'Pi image WebView direct';
const DELEGATE = 'Pi image WebView delegate';
const ALLOW = 'Pi image WebView allow';
const DENY = 'Pi image WebView deny';
const ATTACHMENT = 'Pi image WebView attachment';
const CANCEL = 'Pi image WebView cancel';
const DIRECT_REPLY = '图片内容已读取。';
const DELEGATE_REPLY = '委托模型已完成图片分析。';
const ALLOW_REPLY = '已获授权并完成图片分析。';
const DENY_REPLY = '图片访问被拒绝，任务已停止。';
const ATTACHMENT_REPLY = '附件图片分析已完成。';
const IMAGE_FILE = '验收 样本.png';
const TEXT_MODEL = 'pi-image-main';
const VISION_MODEL = 'pi-image-vision';

/** Compare the same local fixture when Rust returns a Windows extended path. */
function normalizePiImageFixturePath(path: string): string {
  return path.replace(/^\\\\\?\\([A-Za-z]:\\)/, '$1').replace(/\\/g, '/');
}

type Check = { id: string; ok: boolean; expected?: unknown; actual?: unknown };
type AssistantOperation = { tool: string; path: string; code: string; ok: boolean; bytes?: number; hash?: string };
type AssistantTask = { id: string; status: string; conversationId?: string; messageId?: string; operations: AssistantOperation[]; approval?: unknown };
type AssistantSnapshot = { suiteId: string; workspacePath: string; permission: string; tasks: AssistantTask[]; files?: Array<{ name: string; bytes: number }> };

function addCheck(checks: Check[], id: string, ok: boolean, expected?: unknown, actual?: unknown): void {
  checks.push({ id, ok, ...(expected === undefined ? {} : { expected }), ...(actual === undefined ? {} : { actual }) });
}

async function until<T>(id: string, read: () => T | Promise<T>, ready: (value: T) => boolean, timeoutMs = 45_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await read();
    if (ready(value)) return value;
    await new Promise<void>((resolve) => setTimeout(resolve, 60));
  }
  throw new Error(`timeout:${id}`);
}

function button(root: HTMLElement, selector: string): HTMLButtonElement {
  const element = root.querySelector<HTMLButtonElement>(selector);
  if (!element || element.disabled) throw new Error(`missing-control:${selector}`);
  return element;
}

async function getSuiteId(): Promise<string> {
  const context = await createDefaultPetBootstrapContext();
  const preferences = await bootstrapPetPreferences({ installedAssetRegistry: context.installedAssetRegistry });
  if (preferences.status !== 'ready') throw new Error('pet-preferences-not-ready');
  try {
    const snapshot = preferences.service.getSnapshot();
    if (!snapshot) throw new Error('pet-preferences-snapshot-missing');
    return snapshot.suiteLibrary.activeSuiteId;
  } finally {
    preferences.service.unmount();
  }
}

/** Drives image tool calls against the mounted production chat in an isolated Pi profile. */
export async function mountPiImagesChatE2eObserver(root: HTMLElement, controller: PetChatAppController | undefined): Promise<void> {
  const url = new URL(window.location.href);
  const action = url.searchParams.get('action');
  if (!['pi-responses-images-run', 'pi-responses-images-reopen'].includes(action ?? '') || !url.searchParams.has('fixture')) return;
  const checks: Check[] = [];
  const facts: Record<string, unknown> = {};
  let phase = 'isolation';
  try {
    const profile = (await appLocalDataDir()).replace(/\\/g, '/');
    if (!/com\.qzq\.zpet\.pi-responses-images-[A-Za-z0-9-]+\/?$/.test(profile) || getCurrentWindow().label !== 'pet-chat') {
      throw new Error('isolated-profile-required');
    }
    const fixture = new URL(url.searchParams.get('fixture')!);
    if (fixture.protocol !== 'http:' || fixture.hostname !== '127.0.0.1' || !fixture.port || fixture.pathname !== '/' || fixture.search || fixture.hash || fixture.username || fixture.password) {
      throw new Error('loopback-fixture-required');
    }
    if (!controller) throw new Error('production-chat-controller-missing');
    const suiteId = await getSuiteId();
    const initialSnapshot = await invoke<AssistantSnapshot>('assistant_snapshot', { suiteId });
    if (initialSnapshot.suiteId !== suiteId || !initialSnapshot.workspacePath || initialSnapshot.permission !== 'approval') throw new Error('assistant-workspace-contract');
    const externalResponse = await fetch(new URL('/e2e-control/external-path', fixture));
    if (!externalResponse.ok) throw new Error('external-fixture-path-unavailable');
    const externalPayload = await externalResponse.json() as { path?: unknown; workspacePath?: unknown };
    const externalPath = typeof externalPayload.path === 'string' ? externalPayload.path : '';
    if (!externalPath || externalPath.includes('\0') || externalPath.startsWith(initialSnapshot.workspacePath)) throw new Error('external-fixture-path-invalid');
    if (typeof externalPayload.workspacePath !== 'string'
      || normalizePiImageFixturePath(externalPayload.workspacePath) !== normalizePiImageFixturePath(initialSnapshot.workspacePath)) throw new Error('seeded-workspace-mismatch');
    const persistence = await bootstrapAiPersistence().whenSettled();
    if (persistence.status !== 'ready') throw new Error('ai-persistence-not-ready');
    const configuration = persistence.aiSettingsStore.getConfigurations().find((entry) => entry.serviceName === 'Pi Images WebView acceptance');
    if (!configuration || configuration.apiFormat !== 'openai-chat-completions' || configuration.baseURL !== fixture.origin + '/v1') throw new Error('saved-loopback-connection-required');
    const sessionDriver = createConversationTauriSqliteDriver();
    await sessionDriver.initialize();
    const readActive = async (): Promise<ConversationSession | undefined> => {
      const sessionId = await sessionDriver.getActiveSessionId();
      return sessionId ? sessionDriver.getSession({ sessionId }) : undefined;
    };
    const initialModel = action === 'pi-responses-images-reopen' ? TEXT_MODEL : VISION_MODEL;
    const initial = await until('initial-model', readActive, (session) => session?.modelSelection?.modelId === initialModel);
    if (!initial) throw new Error('initial-session-missing');
    const idle = (): boolean => {
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
      return !root.querySelector('[data-chat-stop]') && Boolean(input && !input.disabled && !input.readOnly);
    };
    const send = async (text: string, terminal = 'completed'): Promise<ConversationSession> => {
      await until('composer-idle', idle, Boolean);
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
      if (!input) throw new Error('production-composer-missing');
      input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await until('send-enabled', () => root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled === false, Boolean);
      button(root, '[data-chat-send]').click();
      const sessionId = controller!.getDraftState().sessionId;
      const ended = await until('turn-terminal', () => sessionDriver.getSession({ sessionId }), (session) => {
        if (!session || !idle()) return false;
        const user = session.messages.find((message) => message.role === 'user' && message.content === text);
        return Boolean(user && session.messages.some((message) => message.role === 'assistant'
          && message.parentId === user.id
          && ['completed', 'failed', 'cancelled', 'interrupted'].includes(message.metadata?.status ?? '')));
      });
      const user = ended?.messages.find((message) => message.role === 'user' && message.content === text);
      const reply = user && ended?.messages.find((message) => message.role === 'assistant' && message.parentId === user.id);
      const actualTerminal = reply?.metadata?.status;
      if (actualTerminal !== terminal) throw new Error(`turn-ended:${actualTerminal ?? 'missing'}`);
      return ended!;
    };
    const newSession = async (previousId: string, modelId: string): Promise<ConversationSession> => {
      const deadline = Date.now() + 45_000;
      let switched = false;
      for (let attempt = 0; Date.now() < deadline; attempt += 1) {
        await until('before-new-session-idle', idle, Boolean, Math.max(1, deadline - Date.now()));
        const result = await controller!.applyConnectionIntent({
          intentId: `pi-images-new-session-${Date.now()}-${attempt}`,
          configurationId: configuration.id,
          modelId,
        });
        if (result.status === 'applied') {
          switched = true;
          break;
        }
        if (result.status !== 'busy') throw new Error(`new-session-model-switch-${result.status}`);
        const draft = controller!.getDraftState();
        const busyReason = result.message?.startsWith('当前对话正在生成')
          ? 'conversation-busy'
          : result.message?.startsWith('原对话有未发送')
            ? 'draft-pending'
            : 'unknown';
        facts.newSessionBusyState = {
          reason: busyReason,
          composerTextLength: root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value.length ?? null,
          draftTextLength: draft.text.length,
          draftAttachmentCount: draft.attachments.length,
          stopControlPresent: Boolean(root.querySelector('[data-chat-stop]')),
        };
        await new Promise<void>((resolve) => setTimeout(resolve, 150));
      }
      if (!switched) throw new Error('new-session-model-switch-busy');
      const routed = await until('new-session-model', readActive, (session) => Boolean(session && session.id !== previousId
        && controller!.getDraftState().sessionId === session.id
        && session.modelSelection?.configurationId === configuration.id && session.modelSelection.modelId === modelId));
      if (!routed) throw new Error('new-session-model-missing');
      return routed;
    };
    const currentTask = async (session: ConversationSession, userText: string): Promise<AssistantTask> => {
      const user = session.messages.find((message) => message.role === 'user' && message.content === userText);
      if (!user) throw new Error(`user-message-missing:${userText}`);
      const task = await until(`assistant-task:${userText}`, async () => (await invoke<AssistantSnapshot>('assistant_snapshot', { suiteId })).tasks
        .find((entry) => entry.conversationId === session.id && entry.messageId === user.id), (entry) => Boolean(entry && !['running', 'waiting-approval', 'waiting-host'].includes(entry.status)));
      if (!task) throw new Error(`assistant-task-missing:${userText}`);
      return task;
    };
    const sendWithOptionalApproval = async (sessionId: string, userText: string, permission: 'allow' | 'deny' | null): Promise<ConversationSession> => {
      const sending = send(userText);
      if (permission) {
        await until(`approval-card:${permission}`, () => root.querySelector('[data-assistant-approval]'), Boolean);
        button(root, permission === 'allow' ? '[data-assistant-approve]' : '[data-assistant-deny]').click();
      }
      const session = await sending;
      if (session.id !== sessionId) throw new Error('approval-session-changed');
      return session;
    };
    const addSyntheticAttachment = async (): Promise<void> => {
      const input = root.querySelector<HTMLInputElement>('[data-chat-attachment-input]');
      if (!input) throw new Error('production-attachment-input-missing');
      // A synthetic fixture image enters the same File/change pipeline as the
      // production picker, without opening an interactive native dialog.
      const png = atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGO4o6z8HwAFIwIiBNSSngAAAABJRU5ErkJggg==');
      const data = Uint8Array.from(png, (character) => character.charCodeAt(0));
      const files = new DataTransfer();
      files.items.add(new File([data], '附件 验收.png', { type: 'image/png' }));
      input.files = files.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await until('attachment-draft-ready', () => root.querySelector('[data-chat-attachment-drafts] img'), Boolean);
    };

    addCheck(checks, 'chat:isolated-profile-loopback-and-production-controller', true);
    addCheck(checks, 'workspace:active-suite-fixture-present', initialSnapshot.workspacePath.includes('/assistant/') || initialSnapshot.workspacePath.includes('\\assistant\\'));
    addCheck(checks, 'workspace:chinese-space-image-present', initialSnapshot.files?.some((file) => file.name === IMAGE_FILE && file.bytes > 0) === true);
    addCheck(checks, 'workspace:external-image-outside-workspace', !externalPath.startsWith(initialSnapshot.workspacePath));
    facts.suiteId = suiteId;
    facts.workspaceImageName = IMAGE_FILE;
    if (action === 'pi-responses-images-reopen') {
      phase = 'reopen';
      const summaries = await sessionDriver.listSessions();
      const sessions = (await Promise.all(summaries.map((summary) => sessionDriver.getSession({ sessionId: summary.id }))))
        .filter((session): session is ConversationSession => Boolean(session));
      const sessionFor = (text: string) => sessions.find((session) => session.messages.some((message) => message.role === 'user' && message.content === text));
      const direct = sessionFor(DIRECT), delegated = sessionFor(DELEGATE), allowed = sessionFor(ALLOW), denied = sessionFor(DENY), attached = sessionFor(ATTACHMENT), cancelled = sessionFor(CANCEL);
      addCheck(checks, 'reopen:six-scenario-sessions', sessions.length === 6, 6, sessions.length);
      addCheck(checks, 'reopen:direct-reply-persisted', direct?.messages.some((message) => message.role === 'assistant' && message.content === DIRECT_REPLY && message.metadata?.status === 'completed') === true);
      addCheck(checks, 'reopen:delegated-reply-persisted', delegated?.messages.some((message) => message.role === 'assistant' && message.content === DELEGATE_REPLY && message.metadata?.status === 'completed') === true);
      addCheck(checks, 'reopen:external-grant-reply-persisted', allowed?.messages.some((message) => message.role === 'assistant' && message.content === ALLOW_REPLY && message.metadata?.status === 'completed') === true);
      addCheck(checks, 'reopen:external-denial-reply-persisted', denied?.messages.some((message) => message.role === 'assistant' && message.content === DENY_REPLY && message.metadata?.status === 'completed') === true);
      addCheck(checks, 'reopen:attachment-reply-and-reference-persisted', attached?.messages.some((message) => message.role === 'assistant' && message.content === ATTACHMENT_REPLY && message.metadata?.status === 'completed') === true
        && attached.messages.some((message) => message.role === 'user' && message.attachments?.length === 1 && message.attachments[0].storageRef.startsWith('chat/attachments/') && !message.attachments[0].dataUrl));
      addCheck(checks, 'reopen:cancelled-turn-retained', cancelled?.messages.some((message) => message.role === 'assistant' && message.metadata?.status === 'cancelled' && message.metadata.interruptionReason === 'user-stop' && !message.includeInAiHistory) === true);
      for (const [id, session, modelId] of [['direct', direct, VISION_MODEL], ['delegate', delegated, TEXT_MODEL], ['allow', allowed, TEXT_MODEL], ['deny', denied, TEXT_MODEL], ['attachment', attached, TEXT_MODEL], ['cancel', cancelled, TEXT_MODEL]] as const) {
        addCheck(checks, `reopen:${id}-model-selection`, session?.modelSelection?.configurationId === configuration.id && session.modelSelection.modelId === modelId);
      }
      const snapshot = await invoke<AssistantSnapshot>('assistant_snapshot', { suiteId });
      const taskFor = (session: ConversationSession | undefined, text: string) => {
        const user = session?.messages.find((message) => message.role === 'user' && message.content === text);
        return snapshot.tasks.find((task) => task.conversationId === session?.id && task.messageId === user?.id);
      };
      const directTask = taskFor(direct, DIRECT), delegatedTask = taskFor(delegated, DELEGATE);
      const allowedTask = taskFor(allowed, ALLOW), deniedTask = taskFor(denied, DENY), attachedTask = taskFor(attached, ATTACHMENT), cancelledTask = taskFor(cancelled, CANCEL);
      addCheck(checks, 'reopen:direct-native-view-image-operation', directTask?.status === 'completed' && directTask.operations.some((operation) => operation.tool === 'view_image' && operation.ok && operation.path.endsWith(IMAGE_FILE)));
      addCheck(checks, 'reopen:delegated-native-analysis-operation', delegatedTask?.status === 'completed' && delegatedTask.operations.some((operation) => operation.tool === 'analyze_image' && operation.ok));
      addCheck(checks, 'reopen:external-read-was-authorized', allowedTask?.status === 'completed' && allowedTask.operations.some((operation) => operation.tool === 'analyze_image' && operation.ok
        && normalizePiImageFixturePath(operation.path) === normalizePiImageFixturePath(externalPath)));
      addCheck(checks, 'reopen:external-read-denial-recorded', deniedTask?.status === 'completed' && deniedTask.operations.some((operation) => operation.tool === 'analyze_image' && !operation.ok && operation.code === 'permission-denied'
        && normalizePiImageFixturePath(operation.path) === normalizePiImageFixturePath(externalPath)));
      addCheck(checks, 'reopen:attachment-native-analysis-operation', attachedTask?.status === 'completed' && attachedTask.operations.some((operation) => operation.tool === 'analyze_image' && operation.ok && operation.path.startsWith('zpet-attachment:')));
      addCheck(checks, 'reopen:cancelled-native-task', cancelledTask?.status === 'cancelled');
      const generationTraces = defaultAiChatTraceStore.listRecent().filter((trace) => Date.parse(trace.createdAt) >= Math.floor(performance.timeOrigin)
        && (trace.step === 'runner-dispatch' || (trace.step === 'chat-lifecycle' && trace.payloadSummary?.eventType === 'chat-started')));
      addCheck(checks, 'reopen:no-new-generation', generationTraces.length === 0, 0, generationTraces.length);
      const after = await sessionDriver.listSessions();
      addCheck(checks, 'reopen:no-new-session-or-message', after.length === 6 && (await Promise.all(after.map((summary) => sessionDriver.getSession({ sessionId: summary.id })))).flatMap((session) => session?.messages ?? []).length === 12);
      facts.sessionCount = after.length;
      facts.directModel = direct?.modelSelection?.modelId ?? null;
      facts.delegatedModel = delegated?.modelSelection?.modelId ?? null;
      facts.cancelStatus = cancelledTask?.status ?? null;
      await emitTo('main', RESULT_EVENT, { ok: checks.every((entry) => entry.ok), checks, facts });
      return;
    }

    phase = 'direct-vision';
    await emitTo('main', READY_EVENT, { ready: true });
    const directSession = await send(DIRECT);
    const directTask = await currentTask(directSession, DIRECT);
    addCheck(checks, 'direct:vision-main-model-selected', directSession.modelSelection?.modelId === VISION_MODEL);
    addCheck(checks, 'direct:workspace-view-image-success', directTask.status === 'completed' && directTask.operations.some((operation) => operation.tool === 'view_image' && operation.ok && operation.path.endsWith(IMAGE_FILE)));
    addCheck(checks, 'direct:known-visual-answer-visible', directSession.messages.some((message) => message.role === 'assistant' && message.content === DIRECT_REPLY));

    phase = 'text-main-delegation';
    const switched = await controller.applyConnectionIntent({ intentId: `pi-images-text-${Date.now()}`, configurationId: configuration.id, modelId: TEXT_MODEL });
    if (switched.status !== 'applied') throw new Error('text-main-model-switch-failed');
    let session = await until('delegated-model-selected', readActive, (value) => value?.modelSelection?.configurationId === configuration.id && value.modelSelection.modelId === TEXT_MODEL);
    if (!session) throw new Error('delegated-session-missing');
    const delegatedSession = await send(DELEGATE);
    const delegatedTask = await currentTask(delegatedSession, DELEGATE);
    addCheck(checks, 'delegate:text-main-model-selected', delegatedSession.modelSelection?.modelId === TEXT_MODEL);
    addCheck(checks, 'delegate:native-analyze-image-success', delegatedTask.status === 'completed' && delegatedTask.operations.some((operation) => operation.tool === 'analyze_image' && operation.ok));
    addCheck(checks, 'delegate:vision-result-returned-to-main-model', delegatedSession.messages.some((message) => message.role === 'assistant' && message.content === DELEGATE_REPLY));

    phase = 'external-grant';
    session = await newSession(delegatedSession.id, TEXT_MODEL);
    const allowedSession = await sendWithOptionalApproval(session.id, ALLOW, 'allow');
    const allowedTask = await currentTask(allowedSession, ALLOW);
    addCheck(checks, 'approval:outside-workspace-read-granted', allowedTask.status === 'completed' && allowedTask.operations.some((operation) => operation.tool === 'analyze_image' && operation.ok
      && normalizePiImageFixturePath(operation.path) === normalizePiImageFixturePath(externalPath)));
    addCheck(checks, 'approval:granted-result-visible', allowedSession.messages.some((message) => message.role === 'assistant' && message.content === ALLOW_REPLY));

    phase = 'external-denial';
    session = await newSession(allowedSession.id, TEXT_MODEL);
    const deniedSession = await sendWithOptionalApproval(session.id, DENY, 'deny');
    const deniedTask = await currentTask(deniedSession, DENY);
    addCheck(checks, 'approval:outside-workspace-read-denied', deniedTask.status === 'completed' && deniedTask.operations.some((operation) => operation.tool === 'analyze_image' && !operation.ok && operation.code === 'permission-denied'
      && normalizePiImageFixturePath(operation.path) === normalizePiImageFixturePath(externalPath)));
    addCheck(checks, 'approval:denial-result-visible', deniedSession.messages.some((message) => message.role === 'assistant' && message.content === DENY_REPLY));

    phase = 'attachment-reference';
    session = await newSession(deniedSession.id, TEXT_MODEL);
    await addSyntheticAttachment();
    const attachedSession = await send(ATTACHMENT);
    const attachedTask = await currentTask(attachedSession, ATTACHMENT);
    const persistedAttachmentSession = await sessionDriver.getSession({ sessionId: attachedSession.id });
    const uiAttachmentMessage = attachedSession.messages.find((message) => message.role === 'user' && message.content === ATTACHMENT);
    const persistedAttachmentMessage = persistedAttachmentSession?.messages.find((message) => message.role === 'user' && message.content === ATTACHMENT);
    addCheck(checks, 'attachment:stored-reference-without-inline-pixels', Boolean(uiAttachmentMessage?.attachments?.length === 1
      && uiAttachmentMessage.attachments[0].storageRef.startsWith('chat/attachments/')
      && persistedAttachmentMessage?.attachments?.length === 1
      && persistedAttachmentMessage.attachments[0].storageRef.startsWith('chat/attachments/')
      && !persistedAttachmentMessage.attachments[0].dataUrl));
    addCheck(checks, 'attachment:native-analysis-from-controlled-reference', attachedTask.status === 'completed' && attachedTask.operations.some((operation) => operation.tool === 'analyze_image' && operation.ok && operation.path.startsWith('zpet-attachment:')));
    addCheck(checks, 'attachment:result-visible', attachedSession.messages.some((message) => message.role === 'assistant' && message.content === ATTACHMENT_REPLY));

    phase = 'stop-and-reopen';
    session = await newSession(attachedSession.id, TEXT_MODEL);
    const cancelSessionId = session.id;
    const cancelPromise = send(CANCEL, 'cancelled');
    void cancelPromise.catch(() => {});
    await until('cancel-subrequest-active', () => root.querySelector<HTMLButtonElement>('[data-chat-stop]'), Boolean, 60_000);
    await until('cancel-vision-fixture-active', async () => {
      const status = await fetch(new URL('/e2e-control/status', fixture));
      return status.ok ? status.json() : null;
    }, (status) => status?.cancelVisionStarted === true, 60_000);
    button(root, '[data-chat-stop]').click();
    const cancelledSession = await cancelPromise;
    const cancelledTask = await currentTask(cancelledSession!, CANCEL);
    await until('cancel-vision-fixture-aborted', async () => {
      const status = await fetch(new URL('/e2e-control/status', fixture));
      return status.ok ? status.json() : null;
    }, (status) => status?.cancelVisionAborted === true, 60_000);
    addCheck(checks, 'cancel:user-stop-recorded', cancelledSession?.messages.some((message) => message.role === 'assistant' && message.metadata?.status === 'cancelled' && message.metadata.interruptionReason === 'user-stop') === true);
    addCheck(checks, 'cancel:native-task-cancelled', cancelledTask.status === 'cancelled');
    addCheck(checks, 'cancel:provider-subrequest-aborted-before-exit', true);
    await emitTo('main', RESULT_EVENT, { ok: checks.every((entry) => entry.ok), checks, facts: { ...facts, sessionIds: [directSession.id, delegatedSession.id, allowedSession.id, deniedSession.id, attachedSession.id, cancelSessionId] } });
  } catch (error) {
    const safe = error instanceof Error ? error.message.replace(/[^a-zA-Z0-9_.:-]/g, '').slice(0, 160) : 'Pi Images chat acceptance failed';
    await emitTo('main', RESULT_EVENT, { ok: false, checks: [...checks, { id: `phase:${phase}`, ok: false }], facts, error: safe });
  }
}
