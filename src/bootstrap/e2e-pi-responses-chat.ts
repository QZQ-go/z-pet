import { appLocalDataDir } from '@tauri-apps/api/path';
import { emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWindow, LogicalSize } from '@tauri-apps/api/window';
import { bootstrapAiPersistence } from '../ai/ai-persistence-bootstrap';
import type { PetChatAppController } from '../chat/pet-chat-app';
import type { ConversationSession } from '../chat/conversation-store';
import { createConversationTauriSqliteDriver } from '../chat/conversation-tauri-sqlite-store';
import { defaultAiChatTraceStore, type AiChatTraceEvent } from '../chat/pet-chat-observability';
import { parseTauriCommandError } from '../shell/tauri-command-policy';

const READY_EVENT = 'z-pet://e2e/pi-responses-ready';
const RESULT_EVENT = 'z-pet://e2e/pi-responses-result';
const SUITE_SWITCH_READY_EVENT = 'z-pet://e2e/pi-responses-suite-switch-ready';
const SUITE_SWITCH_REQUEST_EVENT = 'z-pet://e2e/pi-responses-suite-switch-request';
const SUITE_SWITCH_RESULT_EVENT = 'z-pet://e2e/pi-responses-suite-switch-result';
const MODEL = 'pi-responses-model';
const HELLO = 'Pi Responses WebView hello';
const CANCEL = 'Pi Responses WebView cancel';
const FAILURE = 'Pi Responses WebView failure';
const REPLY = '链路已接通 😊';
const TITLE = 'Responses 链路验收';
const PARTIAL = '取消前的部分回复';
type Check = { id: string; ok: boolean; expected?: unknown; actual?: unknown };
type StageSample = { sessionId: string; mode: string; actionId: string | null };
type SuiteSwitchRequest = { requestId: string; suiteId: string; expectedName: string; previousSessionId: string };

export interface PiResponsesSuiteSwitchObservation {
  suiteId: string | null;
  companionName: string | null;
  sessionId: string | null;
  activeSessionId: string | null;
  sessionSuiteId: string | null;
  conversationId: string | null;
}

export function isPiResponsesSuiteSwitchObservationValid(
  observation: PiResponsesSuiteSwitchObservation,
  expected: Pick<SuiteSwitchRequest, 'suiteId' | 'expectedName' | 'previousSessionId'>,
): boolean {
  return observation.suiteId === expected.suiteId
    && observation.sessionSuiteId === expected.suiteId
    && observation.companionName === expected.expectedName
    && Boolean(observation.sessionId)
    && observation.sessionId !== expected.previousSessionId
    && observation.activeSessionId === observation.sessionId
    && observation.conversationId === observation.sessionId;
}

async function until<T>(id: string, read: () => T | Promise<T>, ready: (value: T) => boolean, timeoutMs = 25_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await read();
    if (ready(value)) return value;
    await new Promise<void>(resolve => setTimeout(resolve, 60));
  }
  throw new Error(`timeout:${id}`);
}

function control(root: HTMLElement, selector: string): HTMLButtonElement {
  const button = root.querySelector<HTMLButtonElement>(selector);
  if (!button || button.disabled) throw new Error(`missing-control:${selector}`);
  return button;
}

/** Only the isolated Pi/Responses action may drive this already-mounted production chat. */
export async function mountPiResponsesChatE2eObserver(root: HTMLElement, controller: PetChatAppController | undefined): Promise<void> {
  const url = new URL(window.location.href);
  const action = url.searchParams.get('action');
  if (!['pi-responses-run', 'pi-responses-reopen'].includes(action ?? '') || !url.searchParams.has('fixture')) return;
  const checks: Check[] = [];
  const facts: Record<string, unknown> = {};
  const traces = new Map<string, AiChatTraceEvent>();
  const stageSamples: StageSample[] = [];
  let phase = 'isolated-profile';
  let timer: ReturnType<typeof setInterval> | undefined;
  let mutations: MutationObserver | undefined;
  let unlistenSuiteSwitchRequest: (() => void) | undefined;
  let resolveSuiteSwitchRequest: ((request: SuiteSwitchRequest) => void) | undefined;
  let suiteSwitchRequestTimer: ReturnType<typeof setTimeout> | undefined;
  const queuedSuiteSwitchRequests: SuiteSwitchRequest[] = [];
  const check = (id: string, ok: boolean, expected?: unknown, actual?: unknown): void => {
    checks.push({ id, ok, ...(expected === undefined ? {} : { expected }), ...(actual === undefined ? {} : { actual }) });
  };
  try {
    const profile = (await appLocalDataDir()).replace(/\\/g, '/');
    if (!/com\.qzq\.zpet\.pi-responses-[A-Za-z0-9-]+\/?$/.test(profile) || getCurrentWindow().label !== 'pet-chat') {
      throw new Error('isolated-profile-required');
    }
    const fixture = new URL(url.searchParams.get('fixture')!);
    if (fixture.protocol !== 'http:' || fixture.hostname !== '127.0.0.1' || !fixture.port
      || fixture.username || fixture.password || fixture.search || fixture.hash || !['', '/', '/v1'].includes(fixture.pathname)) {
      throw new Error('loopback-fixture-required');
    }
    if (!controller) throw new Error('production-chat-controller-missing');
    check('chat:isolated-profile-and-loopback-only', true);
    if (action === 'pi-responses-run') {
      unlistenSuiteSwitchRequest = await listen<SuiteSwitchRequest>(SUITE_SWITCH_REQUEST_EVENT, event => {
        const request = event.payload;
        if (!request || typeof request.requestId !== 'string' || typeof request.suiteId !== 'string'
          || typeof request.expectedName !== 'string' || typeof request.previousSessionId !== 'string') return;
        clearTimeout(suiteSwitchRequestTimer);
        suiteSwitchRequestTimer = undefined;
        const resolve = resolveSuiteSwitchRequest;
        resolveSuiteSwitchRequest = undefined;
        if (resolve) resolve(request);
        else queuedSuiteSwitchRequests.push(request);
      });
    }
    phase = 'production-persistence';
    const driver = createConversationTauriSqliteDriver();
    await driver.initialize();
    const persistence = await bootstrapAiPersistence().whenSettled();
    if (persistence.status !== 'ready') throw new Error('ai-persistence-not-ready');
    const settings = persistence.aiSettingsStore;
    const readSession = async (): Promise<ConversationSession | undefined> => {
      const sessionId = await driver.getActiveSessionId();
      return sessionId ? driver.getSession({ sessionId }) : undefined;
    };
    const readSuiteSwitchObservation = async (): Promise<PiResponsesSuiteSwitchObservation> => {
      const activeSessionId = await driver.getActiveSessionId();
      const activeSession = activeSessionId ? await driver.getSession({ sessionId: activeSessionId }) : undefined;
      return {
        suiteId: activeSession?.suiteId ?? null,
        companionName: root.querySelector<HTMLElement>('[data-chat-companion-name]')?.textContent?.trim() || null,
        sessionId: controller.getDraftState().sessionId || null,
        activeSessionId: activeSessionId ?? null,
        sessionSuiteId: activeSession?.suiteId ?? null,
        conversationId: root.querySelector<HTMLElement>('[data-chat-messages]')?.dataset.conversationId ?? null,
      };
    };
    const waitForSuiteSwitchRequest = (): Promise<SuiteSwitchRequest> => {
      const queued = queuedSuiteSwitchRequests.shift();
      if (queued) return Promise.resolve(queued);
      return new Promise((resolve, reject) => {
        resolveSuiteSwitchRequest = resolve;
        suiteSwitchRequestTimer = setTimeout(() => {
          resolveSuiteSwitchRequest = undefined;
          reject(new Error('timeout:suite-switch-request'));
        }, 30_000);
      });
    };
    const initial = await until('initial-model-selection', readSession, session => session?.modelSelection?.modelId === MODEL);
    if (!initial?.modelSelection) throw new Error('selected-session-missing');
    const configuration = settings.getConfigurations().find(entry => entry.id === initial.modelSelection!.configurationId);
    if (!configuration?.baseURL || configuration.providerId !== 'openai-compatible'
      || configuration.servicePresetId !== 'custom-openai-compatible' || configuration.apiFormat !== 'openai-responses') {
      throw new Error('saved-responses-connection-required');
    }
    const endpoint = new URL(configuration.baseURL);
    if (endpoint.origin !== fixture.origin || !/^\/v1\/?$/.test(endpoint.pathname) || endpoint.search || endpoint.hash || endpoint.username || endpoint.password) {
      throw new Error('saved-connection-is-not-loopback-fixture');
    }
    const titleModel = settings.getTitleTaskModel();
    check('chat:saved-responses-selection', true);
    check('title:configured-same-responses-connection', titleModel?.configurationId === configuration.id && titleModel.modelId === MODEL);
    if (!checks.every(entry => entry.ok)) throw new Error('title-model-not-configured');
    facts.modelId = MODEL;
    facts.configurationId = configuration.id;
    // Connection handoff also treats a restored unsent draft as busy. A stopped
    // turn legitimately restores its draft; measure generation/composer state.
    const idle = (): boolean => {
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
      return !root.querySelector('[data-chat-stop]') && Boolean(input && !input.disabled && !input.readOnly);
    };
    if (action === 'pi-responses-reopen') {
      phase = 'reopen-persistence';
      const sessions = (await Promise.all((await driver.listSessions()).map(summary => driver.getSession({ sessionId: summary.id }))))
        .filter((session): session is ConversationSession => Boolean(session));
      const initialMessageCount = sessions.flatMap(session => session.messages).length;
      const find = (text: string): ConversationSession | undefined => sessions.find(session => session.messages.some(message => message.role === 'user' && message.content === text));
      const success = find(HELLO);
      const cancelled = find(CANCEL);
      const failed = find(FAILURE);
      check('reopen:ai-title-source', success?.titleSource === 'ai-generated', 'ai-generated', success?.titleSource);
      check('reopen:ai-title-text', success?.title === TITLE, TITLE, success?.title);
      check('reopen:ai-title-model', success?.titleGenerationModelId === MODEL, MODEL, success?.titleGenerationModelId);
      check('reopen:successful-text', success?.messages.some(message => message.role === 'assistant' && message.content === REPLY && message.metadata?.status === 'completed') === true);
      check('reopen:cancel-partial-preserved', cancelled?.messages.some(message => message.role === 'assistant' && message.content === PARTIAL
        && message.metadata?.status === 'cancelled' && message.metadata.interruptionReason === 'user-stop' && !message.includeInAiHistory) === true);
      check('reopen:cancel-no-ai-title', Boolean(cancelled && cancelled.titleSource === 'first-user-message' && !cancelled.titleGeneratedAt));
      check('reopen:failure-preserved', failed?.messages.some(message => message.role === 'assistant' && message.metadata?.status === 'failed' && !message.includeInAiHistory) === true);
      check('reopen:failure-no-ai-title', Boolean(failed && failed.titleSource === 'first-user-message' && !failed.titleGeneratedAt));
      check('reopen:three-user-turns-only', sessions.flatMap(session => session.messages).filter(message => message.role === 'user').length === 3, 3, sessions.flatMap(session => session.messages).filter(message => message.role === 'user').length);
      check('reopen:five-sessions-including-suite-switches', sessions.length === 5, 5, sessions.length);
      check('reopen:six-messages-only', sessions.flatMap(session => session.messages).length === 6, 6, sessions.flatMap(session => session.messages).length);
      check('reopen:two-empty-suite-switch-sessions', sessions.filter(session => session.messages.length === 0).length === 2, 2,
        sessions.filter(session => session.messages.length === 0).length);
      if (!success || !cancelled || !failed) throw new Error('reopen-saved-session-missing');
      check('reopen:saved-active-failure-restored', initial.id === failed.id, failed.id, initial.id);
      check('reopen:all-saved-model-selections', sessions.every(session => session.modelSelection?.configurationId === configuration.id && session.modelSelection.modelId === MODEL));
      await until('reopen-initial-hydration', () => controller.getDraftState().sessionId === initial.id
        && root.querySelector<HTMLElement>('[data-chat-messages]')?.dataset.conversationId === initial.id && idle(), Boolean);
      await emitTo('main', READY_EVENT, { ready: true });
      for (const [label, session] of [['hello', success], ['cancel', cancelled], ['failure', failed]] as const) {
        phase = `reopen-${label}-dom`;
        const assistant = session.messages.find(message => message.role === 'assistant');
        if (!assistant) throw new Error('reopen-assistant-message-missing');
        await controller.locateMessage({ sessionId: session.id, messageId: assistant.id });
        const message = await until(`reopen-${label}-message`, () => {
          if (root.querySelector<HTMLElement>('[data-chat-messages]')?.dataset.conversationId !== session.id || !idle()) return undefined;
          return [...root.querySelectorAll<HTMLElement>('article[data-chat-message-id]')].find(node => node.dataset.chatMessageId === assistant.id);
        }, Boolean);
        if (label === 'hello') {
          check('reopen:hello-reply-and-title-visible', message?.textContent?.includes(REPLY) === true && root.textContent?.includes(TITLE) === true);
        } else if (label === 'cancel') {
          check('reopen:cancel-partial-and-stopped-visible', message?.textContent?.includes(PARTIAL) === true && message.textContent.includes('已停止'));
        } else {
          check('reopen:failure-error-visible', message?.hasAttribute('data-chat-message-error') === true && message.textContent?.includes('本轮失败') === true);
        }
        check(`reopen:${label}-composer-idle`, idle());
      }
      phase = 'reopen-settled-state';
      await new Promise<void>(resolve => setTimeout(resolve, 1_500));
      // The trace store also restores earlier runs from localStorage. Count only
      // this WebView lifetime, including events before the observer was mounted.
      const generationTraces = defaultAiChatTraceStore.listRecent().filter(trace => Date.parse(trace.createdAt) >= Math.floor(performance.timeOrigin)
        && (trace.step === 'runner-dispatch' || (trace.step === 'chat-lifecycle' && trace.payloadSummary?.eventType === 'chat-started')));
      check('reopen:no-generation-started', generationTraces.length === 0, 0, generationTraces.length);
      const after = await Promise.all((await driver.listSessions()).map(summary => driver.getSession({ sessionId: summary.id })));
      check('reopen:no-new-session-or-message', after.length === sessions.length
        && after.flatMap(session => session?.messages ?? []).length === initialMessageCount);
      facts.helloSessionId = success.id;
      facts.cancelSessionId = cancelled.id;
      facts.failureSessionId = failed.id;
      facts.sessionCount = after.length;
      facts.cancelStatus = cancelled.messages.find(message => message.role === 'assistant')?.metadata?.status;
      facts.failureStatus = failed.messages.find(message => message.role === 'assistant')?.metadata?.status;
      facts.titleSource = success.titleSource;
      facts.titleGenerationModelId = success.titleGenerationModelId;
      return;
    }
    facts.helloSessionId = initial.id;
    const collect = (): void => {
      for (const trace of defaultAiChatTraceStore.listRecent()) traces.set(trace.id, trace);
      const stage = root.querySelector<HTMLElement>('[data-embedded-pet-stage]');
      const mode = stage ? [...stage.classList].find(value => value.startsWith('pet--'))?.slice(5) : undefined;
      if (!mode) return;
      const sessionId = controller.getDraftState().sessionId;
      const actionId = stage!.getAttribute('data-pet-applied-action-id');
      const previous = stageSamples[stageSamples.length - 1];
      if (!previous || previous.sessionId !== sessionId || previous.mode !== mode || previous.actionId !== actionId) {
        stageSamples.push({ sessionId, mode, actionId });
      }
    };
    collect();
    timer = setInterval(collect, 40);
    mutations = new MutationObserver(collect);
    mutations.observe(root, { subtree: true, attributes: true, attributeFilter: ['class', 'data-pet-applied-action-id'] });
    const eventsFor = (sessionId: string): AiChatTraceEvent[] => { collect(); return [...traces.values()].filter(trace => trace.conversationId === sessionId); };
    const terminalCount = (sessionId: string, eventType: string): number => eventsFor(sessionId).filter(trace => trace.step === 'chat-lifecycle' && trace.payloadSummary?.eventType === eventType).length;
    const send = async (text: string): Promise<void> => {
      await until('composer-idle', idle, Boolean);
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
      if (!input) throw new Error('production-composer-missing');
      input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await until('composer-send-enabled', () => root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled === false, Boolean);
      control(root, '[data-chat-send]').click();
    };
    const newSession = async (previous: string): Promise<ConversationSession> => {
      await until('before-new-session-idle', idle, Boolean);
      control(root, '[data-chat-new-session]').click();
      const next = await until('new-session', readSession, session => Boolean(session && session.id !== previous
        && session.modelSelection?.configurationId === configuration.id && session.modelSelection.modelId === MODEL
        && controller.getDraftState().sessionId === session.id));
      if (!next) throw new Error('new-session-missing');
      return next;
    };
    const waitStageIdle = async (): Promise<void> => {
      await until('stage-restored-to-idle', () => root.querySelector('[data-embedded-pet-stage]')?.classList.contains('pet--idle') === true, Boolean);
    };
    await emitTo('main', READY_EVENT, { ready: true });
    phase = 'hello-and-automatic-title';
    await send(HELLO);
    const hello = await until('hello-and-title-persisted', () => driver.getSession({ sessionId: initial.id }), session => Boolean(session
      && session.messages.some(message => message.role === 'assistant' && message.content === REPLY && message.metadata?.status === 'completed')
      && session.titleSource === 'ai-generated' && session.title === TITLE && idle()));
    check('chat:real-composer-reply-persisted', hello?.messages.length === 2, 2, hello?.messages.length);
    check('chat:reply-visible-in-dom', root.querySelector('[data-chat-messages]')?.textContent?.includes(REPLY) === true);
    check('title:automatic-title-persisted', hello?.titleSource === 'ai-generated' && hello.title === TITLE && hello.titleGenerationModelId === MODEL);
    check('title:automatic-title-visible', root.textContent?.includes(TITLE) === true);
    await until('emoji-reaches-real-runtime', () => eventsFor(initial.id).some(trace => trace.step === 'runtime-command' && trace.result === 'ok'
      && trace.payloadSummary?.actionToken === 'expression-happy' && trace.payloadSummary.targetWindow === 'pet-chat'), Boolean);
    await until('emoji-rendered-on-stage', () => stageSamples.some(sample => sample.sessionId === initial.id && sample.mode === 'expression-happy'), Boolean);
    const actionEvents = await driver.listActionEvents({ sessionId: initial.id });
    check('feedback:one-emoji-suggestion-persisted', actionEvents.filter(event => event.eventKind === 'pet-action-suggested' && event.actionToken === 'expression-happy').length === 1);
    check('feedback:real-stage-dispatch-accepted', eventsFor(initial.id).filter(trace => trace.step === 'adapter-dispatch' && trace.payloadSummary?.eventType === 'pet-action-suggested' && trace.result === 'ok').length === 1);
    check('feedback:expression-rendered-on-stage', stageSamples.some(sample => sample.sessionId === initial.id && sample.mode === 'expression-happy'));
    await waitStageIdle();
    check('feedback:stage-restored-after-expression', true);
    check('chat:one-success-terminal', terminalCount(initial.id, 'chat-completed') === 1, 1, terminalCount(initial.id, 'chat-completed'));

    phase = 'cancel';
    const cancelSession = await newSession(initial.id);
    facts.cancelSessionId = cancelSession.id;
    await send(CANCEL);
    await until('partial-visible-before-stop', () => root.querySelector('[data-chat-messages]')?.textContent?.includes(PARTIAL) === true && Boolean(root.querySelector('[data-chat-stop]')), Boolean);
    const stop = control(root, '[data-chat-stop]');
    stop.click();
    stop.click();
    const cancelled = await until('cancelled-persisted', () => driver.getSession({ sessionId: cancelSession.id }), session => Boolean(session && idle()
      && session.messages.some(message => message.role === 'assistant' && message.content === PARTIAL && message.metadata?.status === 'cancelled')));
    check('cancel:partial-retained-and-user-stop-recorded', cancelled?.messages.length === 2 && cancelled.messages[1].metadata?.interruptionReason === 'user-stop' && !cancelled.messages[1].includeInAiHistory);
    check('cancel:stopped-status-visible-and-composer-idle', idle() && root.querySelector('[data-chat-messages]')?.textContent?.includes('已停止') === true);
    check('cancel:submitted-draft-restored', root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value === CANCEL);
    check('cancel:one-terminal-after-double-stop', terminalCount(cancelSession.id, 'chat-cancelled') === 1, 1, terminalCount(cancelSession.id, 'chat-cancelled'));
    check('cancel:no-completed-terminal-or-generated-title', terminalCount(cancelSession.id, 'chat-completed') === 0 && cancelled?.titleSource === 'first-user-message' && !cancelled.titleGeneratedAt);
    await waitStageIdle();
    check('cancel:stage-restored-and-no-expression', (await driver.listActionEvents({ sessionId: cancelSession.id })).length === 0
      && !eventsFor(cancelSession.id).some(trace => trace.step === 'adapter-dispatch' && trace.payloadSummary?.eventType === 'pet-action-suggested'));

    phase = 'failure';
    const failureSession = await newSession(cancelSession.id);
    facts.failureSessionId = failureSession.id;
    await send(FAILURE);
    const failed = await until('failure-persisted', () => driver.getSession({ sessionId: failureSession.id }), session => Boolean(session && idle()
      && session.messages.some(message => message.role === 'assistant' && message.metadata?.status === 'failed')));
    check('failure:failed-reply-excluded-from-history', failed?.messages.length === 2 && !failed.messages[1].includeInAiHistory);
    check('failure:visible-error-and-composer-idle', idle() && root.querySelector('[data-chat-message-error]') !== null
      && root.querySelector('[data-chat-messages]')?.textContent?.includes('本轮失败') === true);
    check('failure:submitted-draft-restored', root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value === FAILURE);
    check('failure:one-failed-terminal', terminalCount(failureSession.id, 'chat-failed') === 1, 1, terminalCount(failureSession.id, 'chat-failed'));
    check('failure:no-completed-terminal-or-generated-title', terminalCount(failureSession.id, 'chat-completed') === 0 && failed?.titleSource === 'first-user-message' && !failed.titleGeneratedAt);
    await waitStageIdle();
    check('failure:stage-restored-and-no-expression', (await driver.listActionEvents({ sessionId: failureSession.id })).length === 0
      && !eventsFor(failureSession.id).some(trace => trace.step === 'adapter-dispatch' && trace.payloadSummary?.eventType === 'pet-action-suggested'));

    if (action === 'pi-responses-run') {
      phase = 'suite-switch-ready';
      const baseline = await until('suite-switch-source-state', readSuiteSwitchObservation, observation => Boolean(observation.sessionId
        && observation.sessionId === observation.activeSessionId && observation.conversationId === observation.sessionId
        && observation.sessionSuiteId === initial.suiteId && Boolean(observation.companionName)));
      facts.suiteSwitchSource = baseline;
      await emitTo('main', SUITE_SWITCH_READY_EVENT, baseline);
      const suiteSwitches: Record<string, unknown>[] = [];
      let previousSessionId = baseline.sessionId!;
      for (let index = 0; index < 2; index += 1) {
        phase = index === 0 ? 'suite-switch-to-target' : 'suite-switch-back-to-source';
        const request = await waitForSuiteSwitchRequest();
        if (request.previousSessionId !== previousSessionId) {
          throw new Error('suite-switch-previous-session-mismatch');
        }
        const observation = await until(`suite-switch-observed-${index}`, readSuiteSwitchObservation,
          state => isPiResponsesSuiteSwitchObservationValid(state, request));
        const ok = isPiResponsesSuiteSwitchObservationValid(observation, request);
        check(`suite-switch:${request.requestId}:chat-identity-session`, ok, request.suiteId, observation.sessionSuiteId);
        suiteSwitches.push({ requestId: request.requestId, ...observation });
        previousSessionId = observation.sessionId!;
        await emitTo('main', SUITE_SWITCH_RESULT_EVENT, { requestId: request.requestId, ...observation, ok });
      }
      const failureAssistant = failed?.messages.find(message => message.role === 'assistant');
      if (!failureAssistant) throw new Error('suite-switch-failure-session-missing');
      await until('suite-switch-source-history-restored', () => [...root.querySelectorAll<HTMLElement>('[data-chat-session-id]')]
        .some(row => row.dataset.chatSessionId === failureSession.id), Boolean);
      await controller.locateMessage({ sessionId: failureSession.id, messageId: failureAssistant.id });
      await until('suite-switch-restore-failure-active', async () => ({
        activeSessionId: await driver.getActiveSessionId(),
        controllerSessionId: controller.getDraftState().sessionId,
        conversationId: root.querySelector<HTMLElement>('[data-chat-messages]')?.dataset.conversationId,
      }), state => state.activeSessionId === failureSession.id && state.controllerSessionId === failureSession.id
        && state.conversationId === failureSession.id && idle());
      facts.suiteSwitches = suiteSwitches;
      check('suite-switch:two-idle-switches-completed', suiteSwitches.length === 2, 2, suiteSwitches.length);
    }

    phase = 'window-sizes-and-settled-state';
    const chatWindow = getCurrentWindow();
    await chatWindow.setMinSize(new LogicalSize(320, 240));
    await chatWindow.setMaxSize(undefined);
    const dimensions: Record<string, unknown>[] = [];
    for (const [width, height] of [[1100, 760], [820, 620], [560, 420]]) {
      await chatWindow.setSize(new LogicalSize(width, height));
      await until(`viewport-${width}-${height}`, () => Math.abs(window.innerWidth - width) <= 2 && Math.abs(window.innerHeight - height) <= 2, Boolean, 5_000);
      await new Promise<void>(resolve => setTimeout(resolve, 150));
      const input = root.querySelector<HTMLElement>('[data-chat-input]')!.getBoundingClientRect();
      const sendButton = root.querySelector<HTMLElement>('[data-chat-send]')!.getBoundingClientRect();
      const overflowX = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth;
      const inViewport = (rect: DOMRect): boolean => rect.width > 0 && rect.height > 0 && rect.left >= -2 && rect.top >= -2 && rect.right <= window.innerWidth + 2 && rect.bottom <= window.innerHeight + 2;
      check(`layout:${width}x${height}-composer-and-send-visible`, inViewport(input) && inViewport(sendButton));
      check(`layout:${width}x${height}-no-horizontal-overflow`, overflowX <= 2, '<=2', overflowX);
      dimensions.push({ requested: [width, height], viewport: [window.innerWidth, window.innerHeight], dpr: window.devicePixelRatio, overflowX });
    }
    await chatWindow.setSize(new LogicalSize(1100, 760));
    // Allow ordinary retry timers, if accidentally introduced, to become observable.
    await new Promise<void>(resolve => setTimeout(resolve, 1_500));
    for (const [label, sessionId] of [['hello', initial.id], ['cancel', cancelSession.id], ['failure', failureSession.id]]) {
      // The UI emits a local thinking anchor before the gateway starts the same turn.
      const starts = eventsFor(sessionId).filter(trace => trace.step === 'chat-lifecycle'
        && trace.payloadSummary?.eventType === 'chat-started' && trace.payloadSummary.providerId !== 'local');
      const turns = new Set(starts.map(trace => trace.payloadSummary?.turnId));
      check(`${label}:one-production-chat-start-without-automatic-retry`, starts.length === 1 && turns.size === 1
        && starts[0]?.payloadSummary?.modelId === MODEL, 1, starts.length);
      const routed = eventsFor(sessionId).filter(trace => trace.step === 'presence-routed' && trace.result === 'ok');
      check(`${label}:thinking-presence-routed-and-ended`, routed.some(trace => trace.payloadSummary?.signalType === 'presence-started' && trace.payloadSummary.slot === 'thinking')
        && routed.some(trace => trace.payloadSummary?.signalType === 'presence-ended' && trace.payloadSummary.slot === 'thinking'));
    }
    facts.dimensions = dimensions;
    facts.stageModes = stageSamples.map(({ sessionId, mode }) => ({ sessionId, mode }));
    facts.sessionCount = (await driver.listSessions()).length;
    facts.cancelStatus = cancelled?.messages[1].metadata?.status;
    facts.failureStatus = failed?.messages[1].metadata?.status;
    facts.titleSource = hello?.titleSource;
    facts.titleGenerationModelId = hello?.titleGenerationModelId;
    const expectedSessionCount = action === 'pi-responses-run' ? 5 : 3;
    check('chat:acceptance-sessions-including-suite-switches', facts.sessionCount === expectedSessionCount, expectedSessionCount, facts.sessionCount);
  } catch (error) {
    const native = parseTauriCommandError(error);
    const safeField = (value: string): string => value.replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 80);
    check(`observer:${phase}`, false, 'completed', native ? `native:${safeField(native.code)}:${safeField(native.stage)}`
      : error instanceof Error && /^(?:timeout:|missing-control:|[a-z-]+$)/.test(error.message) ? error.message : 'observer-failed');
  } finally {
    if (timer !== undefined) clearInterval(timer);
    clearTimeout(suiteSwitchRequestTimer);
    unlistenSuiteSwitchRequest?.();
    mutations?.disconnect();
    await emitTo('main', RESULT_EVENT, { ok: checks.length > 0 && checks.every(entry => entry.ok), checks, facts });
  }
}
