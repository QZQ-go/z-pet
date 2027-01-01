import { WebviewWindow, getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { invoke } from '@tauri-apps/api/core';
import { LogicalSize } from '@tauri-apps/api/dpi';
import { emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getDefaultAiPersistenceBootstrap } from '/src/ai/ai-persistence-bootstrap';
import { imageBase64 } from '../hosted-chat-fork-webview-e2e/fixtures.mjs';
import { openPetChatWindow, PET_CHAT_FOCUS_COMPOSER_EVENT } from '/src/shell/pet-chat-window';
import { openPetQuickInputSurface } from '/src/shell/pet-quick-input-window';
import { getHostedChatClient } from '/src/chat/hosted-chat';
import { readPetSpeechAnchor } from '/src/pet-app/pet-speech-anchor';
import { defaultAiChatTraceStore } from '/src/chat/pet-chat-observability';
import { bootstrapPetPreferences } from '/src/state/pet-preferences-bootstrap';
import { externalFileLinks, forceQuit, scriptConversation, plainSpeech, sparrow, suiteSwitch, trip } from './conversation-fixture.mjs';
import { asset, freeActivity, observeSpeech } from './speech';
import { capabilityFixture } from './capabilities-fixture.mjs';

const label = getCurrentWebviewWindow().label;
const target = document.querySelector('#app')!;

const suite = 'default-suite';
let origin;
const retiredControls = '[data-assistant-approve], [data-assistant-permission], [data-assistant-host], [data-chat-session-status-badge="waiting-confirmation"]';
const composer = '[data-chat-input]';
const messages = '[data-chat-messages]';
const modelLabel = '[data-chat-model-label]';
const demoLabel = '演示模式 · 本地离线';
const chatSessionId = () => button(messages)?.dataset.conversationId;
function report(id, data = {}) {
  return fetch('/hosted-qa/report', { method: 'POST', mode: 'no-cors', body: JSON.stringify({ id, label, ...data }) });
}
async function until(fn, msg, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await fn();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error(msg);
}
const button = (selector) => document.querySelector(selector);
const desktopBubble = '[data-pet-reply-bubble-host]';
const activitySelector = desktopBubble + '[data-pet-activity]';
function visibleBubble(selector) {
  const host = document.querySelector<HTMLElement>(selector);
  return host && !host.hidden && host.dataset.petReplyBubbleSide && host.offsetWidth
    && getComputedStyle(host).visibility === 'visible' ? host : undefined;
}
async function click(selector, predicate = () => true) {
  const el = await until(() => {
    const btn = button(selector);
    return btn && !btn.disabled && predicate(btn) && btn;
  }, 'button ' + selector);
  el.click();
}
async function attachImage() {
  const input = await until(() => button('[data-chat-attachment-input]'), 'image picker');
  const files = new DataTransfer();
  files.items.add(new File([Uint8Array.from(atob(imageBase64), c => c.charCodeAt(0))], 'day.png', { type: 'image/png' }));
  input.files = files.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await until(() => button('[data-chat-attachment-drafts] img'), 'draft image ready');
}

async function type(selector, value) {
  const element = await until(() => target.querySelector(selector), 'input ' + selector);
  element.value = value;
  element.dispatchEvent(new Event('input', { bubbles: true }));
}
function tell(target, action, text) { return emitTo(target, 'hosted-e2e', { action, text }); }
async function openQuick() {
  const w = new WebviewWindow('pet-quick-input', {
    url: '/?view=quick-input', width: 480, height: 200, resizable: false,
    decorations: false, transparent: true, shadow: false, alwaysOnTop: true, skipTaskbar: true,
  });
  await new Promise((resolve, reject) => {
    void w.once('tauri://created', resolve);
    void w.once('tauri://error', reject);
  });
  return w;
}
async function turn(client, condition, message, conversationId, suiteId = suite) {
  // Only the active suite can be listed, and only the chat windows may narrow to a conversation.
  return until(async () => (await client.list(suiteId, conversationId)).turns.find(condition), message);
}
const release = (id) => fetch('/hosted-qa/release?turn=' + id, { mode: 'no-cors' });
const appWin = (name) => WebviewWindow.getByLabel(name);
// Rejected application commands are reported with their error so a failed step can be
// traced to the native refusal instead of the UI state it produced.
function traceRejectedCommands() {
  const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (...args: unknown[]) => Promise<unknown> } }).__TAURI_INTERNALS__;
  const original = internals.invoke;
  if (original.name === 'tracedInvoke') return;
  const tracedInvoke = async function (this: unknown, ...args: unknown[]) {
    try { return await original.apply(this, args); }
    catch (error) {
      void fetch('/hosted-qa/report', { method: 'POST', mode: 'no-cors', body: JSON.stringify({
        id: 'invoke-error', label, command: args[0],
        error: typeof error === 'string' ? error.slice(0, 300) : JSON.stringify(error)?.slice(0, 300),
      }) });
      throw error;
    }
  };
  const descriptor = Object.getOwnPropertyDescriptor(internals, 'invoke');
  try {
    if (descriptor?.writable) internals.invoke = tracedInvoke;
    else if (descriptor?.configurable) Object.defineProperty(internals, 'invoke', { ...descriptor, value: tracedInvoke });
    else void report('trace', { step: 'commands-untraced', writable: descriptor?.writable, configurable: descriptor?.configurable });
  } catch (error) {
    void report('trace', { step: 'commands-untraced', error: String(error) });
  }
}

async function run(fixtureOrigin, phase = 1, shortcutToken = '', revealLabel = '') {
  if (!('__TAURI_INTERNALS__' in window)) return;
  traceRejectedCommands();
  origin = fixtureOrigin;
  let draftKept = false;
  let workIsolated = false;
  let quickMounted = false;
  let chatMounts = 0;
  let newSessionId;
  let setupOffered = false;
  let demoSession;
  let demoExited = false;
  let chatInSuite;
  let activeDeleted = false;
  let chatChecked = false;
  let lastTurnState;
  let streamingVisible;
  let probe;
  let observed;
  let directCompleted = false;
  let quickFilesCompleted = false;
  let measuredQuestion = false;
  let skillPolicy;
  let handoffVerified;
  let bubbleOpenVerified = false;
  await listen('hosted-e2e', async ({ payload: data }) => {
    try {
      if (data.action === 'quick-mounted') {
        quickMounted = true;
      } else if (data.action === 'chat-mounted') {
        chatMounts++;
      } else if (data.action === 'new-session') {
        newSessionId = data.text;
      } else if (data.action === 'chat-reply-observed') {
        observed = data.text;
      } else if (data.action === 'direct-completed') {
        directCompleted = true;
      } else if (data.action === 'quick-files-completed') {
        quickFilesCompleted = true;
      } else if (data.action === 'viewport-done') {
        measuredQuestion = true;
      } else if (data.action === 'skill-policy-updated') {
        skillPolicy = data.text;
      } else if (data.action === 'set-skill-policy') {
        const ack = await invoke('skills_set_external_discovery', { enabled: data.text });
        if (!ack?.ok || ack.externalDiscovery !== data.text) throw new Error('External Skill policy was not saved');
        await tell('main', 'skill-policy-updated', ack.externalDiscovery);
      } else if (data.action === 'check-visible-shortcut') {
        const previous = chatSessionId();
        const draft = '未发出的工作草稿';
        await type(composer, draft);
        await attachImage();
        if (shortcutToken) {
          const res = await fetch('/hosted-qa/open-quick-shortcut', {
            method: 'POST', headers: { 'X-Zpet-E2e-Shortcut': shortcutToken, 'X-Zpet-E2e-Surface': 'visible' },
          });
          if (!res.ok) throw new Error('Visible shortcut failed');
        } else {
          await getCurrentWebviewWindow().emit(PET_CHAT_FOCUS_COMPOSER_EVENT, null);
        }
        await until(() => chatSessionId() === data.text && document.activeElement === button(composer), 'shortcut focuses companion');
        if (button(composer).value || button('[data-chat-attachment-drafts] img') || await appWin('pet-quick-input')) {
          throw new Error('Work draft, file or extra quick window exposed on shortcut');
        }
        if (button('[data-chat-sidebar-collapsed="true"]')) await click('[data-chat-sidebar-toggle]');
        if (button('[data-chat-rail-stage-view="stage"]')) await click('#pet-chat-rail-tab-history');
        await click(`[data-chat-session-list] [data-chat-session-row][data-chat-session-id="${previous}"]`,
          row => row.getClientRects().length > 0);
        await until(() => chatSessionId() === previous && button(composer).value === draft
          && button('[data-chat-attachment-drafts] img'), 'work draft restored');
        await report('work-draft-kept', { native: Boolean(shortcutToken) });
        await tell('main', 'draft-kept');
      } else if (data.action === 'draft-kept') {
        draftKept = true;
      } else if (data.action === 'quick-submit') {
        await type('[data-quick-input-text]', data.text.request);
        await click('[data-quick-input-submit]');
      } else if (data.action === 'quick-open-handoff') {
        const selected = await until(() => {
          const destination = button('[data-quick-input-recipient]');
          return destination?.textContent && !button('[data-quick-input-new]') && destination;
        }, 'quick input shows only the current companion');
        const status = await until(() => {
          const element = button('[data-quick-input-status]');
          return element?.textContent.includes('请在聊天窗口继续') && element;
        }, 'quick input exposes the waiting application request');
        const action = Array.from(status.querySelectorAll('[data-quick-input-action]'))
          .find(element => element.textContent === '查看详情');
        if (!action) throw new Error('Quick input has no action to open the pending conversation');
        action.focus();
        const bounds = action.getBoundingClientRect();
        const title = selected.getBoundingClientRect();
        await report('quick-handoff-viewport', {
          width: innerWidth, height: innerHeight, dpr: devicePixelRatio, scrollWidth: document.documentElement.scrollWidth,
          focused: document.activeElement === action,
          contained: bounds.left >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight,
          destinationVisible: title.width > 0 && title.left >= 0 && title.bottom <= innerHeight
            && title.right <= button('[data-quick-input-submit]').getBoundingClientRect().left,
        });
        action.click();
      } else if (data.action === 'handoff-verified') {
        handoffVerified = data.text;
      } else if (data.action === 'verify-handoff-task') {
        const { taskId, attemptId, conversationId } = data.text;
        const task = await until(async () => (await invoke('assistant_snapshot', { suiteId: suite })).tasks
          .find(task => task.id === taskId && task.status === 'completed'), 'completed quick-origin task visible from chat');
        const operations = task.operations.filter(operation => operation.tool === 'ai_connection_list');
        if (task.attemptId !== attemptId || task.conversationId !== conversationId || task.hostRequest
          || operations.length !== 1 || !operations[0].ok) {
          throw new Error('Quick handoff receipt was not unique to the original attempt');
        }
        await tell('main', 'handoff-verified', { operations: operations.length });
      } else if (data.action === 'probe-result') {
        probe = data.text;
      } else if (data.action === 'probe') {
        const input = button(composer);
        await tell('main', 'probe-result', {
          session: chatSessionId(), inputReadOnly: input?.readOnly, inputDisabled: input?.disabled,
          sendDisabled: button('[data-chat-send]')?.disabled, stop: Boolean(button('[data-chat-stop]')),
          notice: target.querySelector('.pet-chat-history-notice')?.textContent ?? null,
          alert: target.querySelector('[role="alert"]')?.textContent?.slice(0, 160) ?? null,
          transcriptTail: (button(messages)?.textContent ?? '').slice(-120),
        });
      } else if (data.action === 'chat-in-suite') {
        chatInSuite = data.text;
      } else if (data.action === 'active-session-deleted') {
        activeDeleted = true;
      } else if (data.action === 'reopened-checked') {
        chatChecked = true;
      } else if (data.action === 'bubble-open-verified') {
        bubbleOpenVerified = true;
      } else if (data.action === 'turn-reported') {
        lastTurnState = data.text;
      } else if (data.action === 'streaming-visible') {
        streamingVisible = data.text;
      } else if (data.action === 'await-suite') {
        await report('trace', { step: 'await-suite', session: chatSessionId() });
        try {
          await until(async () => {
            const id = chatSessionId();
            const session = id ? await invoke('chat_get_session', { input: { sessionId: id } }) : undefined;
            if (session) return session.suiteId === data.text && id;
            const target = await invoke('chat_companion_target', { suiteId: data.text }).catch(() => undefined);
            return id && target?.conversationId === id && id;
          }, 'chat window follows suite ' + data.text);
        } catch (error) {
          const id = chatSessionId();
          const session = id ? await invoke('chat_get_session', { input: { sessionId: id } }).catch(() => undefined) : undefined;
          await report('trace', { step: 'await-suite-failed', session: id, suite: session?.suiteId, wanted: data.text, error: String(error) });
          throw error;
        }
        await tell('main', 'chat-in-suite', chatSessionId());
      } else if (data.action === 'submit-streaming') {
        await type(composer, data.text);
        await click('[data-chat-send]');
        await until(() => button(composer)?.value === ''
          && button(messages)?.textContent.includes('begin ' + data.text), 'submission accepted and streaming fragment rendered: ' + data.text);
        await tell('main', 'streaming-visible', data.text);
      } else if (data.action === 'await-streaming') {
        await until(() => button(messages)?.textContent.includes('begin ' + data.text), 'streaming fragment rendered: ' + data.text);
        await tell('main', 'streaming-visible', data.text);
      } else if (data.action === 'turn-state') {
        // The desktop window only receives active attempts and this process's recent outcomes;
        // the chat window reads a conversation's full turn list.
        const client = await getHostedChatClient();
        const matches = turn => data.text.attemptId ? turn.target.attemptId === data.text.attemptId : turn.message === data.text.message;
        const found = await until(async () => (await client.list(suite, data.text.conversationId)).turns.find(matches),
          'turn visible in the chat window: ' + JSON.stringify(data.text));
        await tell('main', 'turn-reported', {
          ...data.text, state: found.state, conversationId: found.target.conversationId, attemptId: found.target.attemptId,
          taskId: found.taskId, worked: found.worked, hostRequestId: found.hostRequestId,
        });
      } else if (data.action === 'delete-active') {
        const row = await until(() => button(`[data-chat-session-row][data-chat-session-id="${data.text}"]`), 'row of the active conversation');
        row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 140 }));
        await click('[data-chat-session-delete]');
        const confirm = await until(async () => {
          const el = button('[data-chat-delete-confirm]');
          return el && !el.disabled && el;
        }, 'stop-and-delete confirmation');
        if (confirm.textContent !== '停止并删除对话') throw new Error('Active conversation deletion did not offer stop and delete: ' + confirm.textContent);
        confirm.click();
        await until(() => !button('[data-chat-delete-dialog]') && chatSessionId() !== data.text, 'active conversation deleted');
        // Only the chat windows may read a conversation, so the removal is confirmed here.
        await until(async () => (await invoke('chat_get_session', { input: { sessionId: data.text } })) == null, 'deleted conversation is gone');
        await tell('main', 'active-session-deleted');
      } else if (data.action === 'reopen-check') {
        await until(() => chatSessionId() === data.text.sessionId, 'reopened conversation selected');
        await until(async () => button(messages)?.textContent.includes(data.text.partial) && button(messages)?.textContent.includes('本轮中断'),
          'interrupted partial reply restored');
        if (button('[data-chat-stop]')) throw new Error('Interrupted reply still offers stop');
        await tell('main', 'reopened-checked');
      } else if (data.action === 'verify-bubble-target') {
        const { sessionId, reply } = data.text;
        await until(() => chatSessionId() === sessionId, 'bubble opened the originating conversation');
        const session = await invoke('chat_get_session', { input: { sessionId } });
        const message = [...(session?.messages ?? [])].reverse()
          .find(item => item.role === 'assistant' && item.content.includes(reply));
        if (!message) throw new Error('The originating saved assistant message was not found');
        const rendered = await until(() => {
          const element = document.querySelector<HTMLElement>(`[data-chat-message-id="${message.id}"]`);
          return element?.textContent?.includes(reply) && element;
        }, 'the saved assistant message rendered after opening the bubble');
        const bounds = rendered.getBoundingClientRect();
        const log = button(messages).getBoundingClientRect();
        const replyVisible = bounds.bottom > log.top && bounds.top < log.bottom;
        await report('bubble-open-target', {
          sessionSelected: chatSessionId() === sessionId,
          messageRendered: true,
          replyVisible,
        });
        await tell('main', 'bubble-open-verified');
      } else if (data.action === 'setup-offered') {
        setupOffered = true;
      } else if (data.action === 'open-demo') {
        await click('[data-quick-input-status] [data-quick-input-action]:last-child',
          element => element.textContent === '试试演示模式');
      } else if (data.action === 'exercise-demo') {
        const { request, draft } = data.text;
        await until(() => button(modelLabel)?.textContent === demoLabel, 'offline demo identity');
        await type(composer, request);
        await click('[data-chat-send]');
        const sessionId = await until(() => {
          const log = button(messages);
          return log?.textContent.includes(request) && log.textContent.includes('【演示回复】')
            && !button('[data-chat-stop]') && chatSessionId();
        }, 'complete offline demo reply');
        const feedback = await until(() => defaultAiChatTraceStore.listRecent().find(trace =>
          trace.conversationId === sessionId && trace.step === 'adapter-dispatch'
          && trace.payloadSummary?.targetWindow === 'pet-chat'
          && trace.payloadSummary?.eventType === 'pet-action-suggested' && trace.result === 'ok'),
        'demo feedback reached the chat companion stage');
        if (await invoke('chat_get_session', { input: { sessionId } }) != null) {
          throw new Error('The offline demo conversation was stored in SQLite');
        }
        await type(composer, draft);
        await tell('main', 'demo-exercised', { sessionId, feedback: feedback.result });
      } else if (data.action === 'demo-exercised') {
        demoSession = data.text;
      } else if (data.action === 'check-demo-exit') {
        const { modelId, draft, sessionId } = data.text;
        await until(() => button(modelLabel)?.textContent.includes(modelId) && chatSessionId() !== sessionId
          && button('[data-chat-send]')?.disabled === false, 'first model enables real chat');
        if (button(composer)?.value !== draft) throw new Error('Enabling the first model lost the demo draft');
        if (button('[data-chat-message]') || await invoke('chat_get_session', { input: { sessionId } }) != null) {
          throw new Error('The demo transcript leaked into real chat');
        }
        await tell('main', 'demo-exited');
      } else if (data.action === 'demo-exited') {
        demoExited = true;
      } else if (data.action === 'try-before-setup') {
        await type('[data-quick-input-text]', data.text);
        await click('[data-quick-input-submit]');
        await until(() => button('[data-quick-input-status]')?.textContent.includes('还没有配置 AI'), 'quick input offers setup');
        await tell('main', 'setup-offered');
      } else if (data.action === 'retry-draft') {
        if (button('[data-quick-input-text]')?.value !== data.text) throw new Error('quick input lost the blocked draft');
        await until(() => document.visibilityState === 'visible' && button('[data-quick-input-recipient]')?.textContent,
          'quick input reopened on the current companion');
        await click('[data-quick-input-submit]');
      } else if (data.action === 'submit') {
        await type(composer, data.text);
        await click('[data-chat-send]');
      } else if (data.action === 'direct-files' || data.action === 'quick-files') {
        const quick = data.action === 'quick-files';
        const request = quick ? 'direct-quick-tools' : 'direct-file-tools';
        let sawApproval = false;
        const check = () => { sawApproval ||= Boolean(button(retiredControls)); };
        const observer = new MutationObserver(check);
        observer.observe(target, { childList: true, subtree: true, attributes: true });
        try {
          check();
          await type(quick ? '[data-quick-input-text]' : composer, request);
          await click(quick ? '[data-quick-input-submit]' : '[data-chat-send]');
          const task = await until(async () => {
            const snapshot = await invoke('assistant_snapshot', { suiteId: suite });
            return snapshot.tasks.find(task => task.title === request && task.status === 'completed');
          }, 'direct file task completed');
          if (!quick) await until(() => target.textContent.includes('end direct-file-tools'), 'direct file reply rendered');
          check();
          if (sawApproval || task.approval || task.hostRequest) throw new Error('Routine file work requested approval');
          const rename = task.operations.find(operation => operation.tool === 'bash');
          if (rename?.exitCode !== 0) throw new Error('Rename exit code is missing from the task');
          await report(request, { routineRequests: 0, exitCode: rename.exitCode });
          await tell('main', quick ? 'quick-files-completed' : 'direct-completed');
        } finally {
          observer.disconnect();
        }
      } else if (data.action === 'check-work-isolation') {
        const target = await invoke('chat_companion_target', { suiteId: suite });
        const turns = (await invoke('chat_turn_list', { suiteId: suite })).turns;
        if (target.activeTarget || turns.some(t => !t.companionDay) || button('[data-quick-input-status] [data-quick-input-action]')) {
          throw new Error('Work appeared as a stoppable companion turn');
        }
        await tell('main', 'work-isolated');
      } else if (data.action === 'work-isolated') {
        workIsolated = true;
      } else if (data.action === 'stop-work') {
        await until(() => chatSessionId() === data.text, 'work session selected');
        await click('[data-chat-stop]');
      } else if (data.action === 'viewport') {
        const win = getCurrentWindow();
        const input = await until(() => button(composer), 'chat composer must be visible');
        input.focus();
        await win.setMinSize(new LogicalSize(500, 400));
        await win.setMaxSize(new LogicalSize(1200, 900));
        for (const [width, height] of [[1100, 760], [820, 620], [560, 420]]) {
          await win.setSize(new LogicalSize(width, height));
          await new Promise(resolve => setTimeout(resolve, 300));
          const current = button(composer);
          const bounds = current?.getBoundingClientRect();
          const log = button(messages);
          await report('viewport', {
            width: innerWidth, height: innerHeight, dpr: devicePixelRatio,
            scrollWidth: document.documentElement.scrollWidth,
            messagesClientWidth: log.clientWidth, messagesScrollWidth: log.scrollWidth,
            questionVisible: log.textContent.includes(scriptConversation.question),
            composerWithinWindow: Boolean(bounds && bounds.left >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight),
            composerFocused: document.activeElement === current,
          });
        }
        await tell('main', 'viewport-done');
      } else if (data.action === 'stop') {
        const assistantReply = () => button(messages)?.querySelector('[data-chat-message="pet"]')?.textContent;
        await until(() => chatSessionId() === data.text.sessionId && assistantReply()?.includes('begin cross-stop'),
          'existing streaming transcript in rebuilt window');
        const advance = await fetch('/hosted-qa/advance-cross-stop');
        if (!advance.ok) throw new Error('Could not advance the original stream');
        await until(() => assistantReply()?.includes('begin cross-stop continued cross-stop'), 'new stream fragment in rebuilt window');
        await report('cross-stream-continued');
        await click('[data-chat-stop]');
      } else if (data.action === 'external-file-links') {
        const reply = Array.from(target.querySelectorAll('[data-chat-message="pet"]'))
          .find(message => message.textContent.includes(externalFileLinks.allowed));
        const links = Array.from(reply?.querySelectorAll('a[data-chat-file-link]') ?? []);
        const allowed = links.find(link => link.textContent === externalFileLinks.allowed);
        const denied = links.find(link => link.textContent === externalFileLinks.denied);
        const petPackage = links.find(link => link.textContent === externalFileLinks.petPackage);
        if (!allowed || !denied || !petPackage) throw new Error('All fixture file links must appear in one chat reply');
        const openRevealMenu = async (link) => {
          const { left, top } = link.getBoundingClientRect();
          link.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: left, clientY: top }));
          const menu = await until(() => button('.pet-chat-file-link-menu'), 'file link context menu');
          const { left: menuLeft, top: menuTop, right, bottom } = menu.getBoundingClientRect();
          const item = menu.querySelector('[data-chat-file-reveal]');
          if (item?.textContent !== revealLabel) throw new Error('Unexpected file reveal label: ' + item?.textContent);
          const revealWidth = item.clientWidth;
          const revealScrollWidth = item.scrollWidth;
          if (menuLeft < 0 || menuTop < 0 || right > innerWidth || bottom > innerHeight
            || !revealWidth || revealScrollWidth > revealWidth) {
            throw new Error('File link menu is clipped in the chat window');
          }
          return { item, menuRight: right, menuBottom: bottom, revealWidth, revealScrollWidth };
        };
        const reveal = async (link) => {
          const { item } = await openRevealMenu(link);
          item.click();
        };
        const win = getCurrentWindow();
        await win.setMinSize(new LogicalSize(500, 400));
        await win.setMaxSize(new LogicalSize(1200, 900));
        const viewports = [];
        for (const [width, height] of [[1100, 760], [820, 620], [560, 420]]) {
          await win.setSize(new LogicalSize(width, height));
          await until(() => innerWidth === width && innerHeight === height, `chat window at ${width} × ${height}`);
          const { item, ...menuBounds } = await openRevealMenu(petPackage);
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
          if (document.activeElement !== item) throw new Error('Keyboard did not focus the file reveal menu item');
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          if (document.activeElement !== petPackage) throw new Error('Closing the menu did not restore link focus');
          viewports.push({ width, height, dpr: devicePixelRatio, ...menuBounds });
        }
        await report('file-link-menu-viewports', { url: location.pathname + location.search, viewports });
        const notice = () => button('.pet-chat-assistant__error span')?.textContent;
        const protectedNotice = '此文件路径受保护，无法打开或定位。';
        denied.click();
        await until(() => notice() === protectedNotice, 'private file open refusal');
        await reveal(denied);
        await until(() => notice() === protectedNotice, 'private file reveal refusal');
        await report('private-file-refused', { actions: 2 });
        allowed.click();
        const opened = await fetch('/hosted-qa/observe-file-open', { method: 'POST' });
        const openNotice = notice();
        await reveal(allowed);
        const revealed = await fetch('/hosted-qa/observe-file-reveal', { method: 'POST' });
        if (!opened.ok || !revealed.ok) {
          throw new Error(JSON.stringify({ opened: opened.ok, revealed: revealed.ok, openNotice, revealNotice: notice() }));
        }
        petPackage.click();
        await until(() => notice()?.includes('右键') && notice()?.includes(revealLabel), 'pet package direct-open fallback');
        await report('pet-package-open-fallback', { revealLabel });
        await reveal(petPackage);
        const petPackageRevealed = await fetch('/hosted-qa/observe-pet-package-reveal', { method: 'POST' });
        if (!petPackageRevealed.ok) throw new Error('Pet package was not selected in the file manager: ' + notice());
        await report('complete');
      } else if (data.action === 'locate-trip') {
        const notices = document.querySelectorAll('[data-chat-context-budget-kind="summarized"]');
        if (notices.length) throw new Error('Ordinary follow-up repeated the compaction notice');
        if (button('[data-chat-sidebar-collapsed="true"]')) await click('[data-chat-sidebar-toggle]');
        await click('[data-chat-search-toggle]');
        const speechIds = [];
        for (const query of ['面包屑', '带了个朋友']) {
          await type('[data-chat-session-search]', query);
          const hit = await until(() => {
            const matches = [...document.querySelectorAll<HTMLElement>('[data-chat-search-message-id]')];
            return matches.length === 1 && matches[0].dataset.chatSessionId === data.text
              && matches[0].textContent.includes(query) && matches[0].dataset.chatSearchMessageId;
          }, 'one saved quick speech hit for ' + query);
          speechIds.push(hit);
        }
        if (speechIds[0] !== speechIds[1]) throw new Error('Speech segments became separate history entries');
        await report('quick-speech-search', { sameMessage: true });
        await type('[data-chat-session-search]', '青岚归档');
        const rows = await until(() => {
          const hits = [...document.querySelectorAll<HTMLElement>('[data-chat-search-message-id]')];
          return hits.some(hit => hit.dataset.chatSessionId !== data.text)
            && hits.filter(hit => hit.dataset.chatSessionId === data.text).length >= 2 && hits;
        }, 'dated search hits in the main and separate chats');
        const match = rows.find(row => row.dataset.chatSessionId === data.text && row.textContent.includes('杭州'));
        if (!match || rows.some(row => !row.querySelector('time[datetime]'))) throw new Error('Missing dated original');
        match.click();
        await until(() => {
          const original = button(`article[data-chat-message-id="${match.dataset.chatSearchMessageId}"]`);
          const bounds = button(messages).getBoundingClientRect();
          const rect = original?.getBoundingClientRect();
          return !button('[data-chat-session-search-dialog]') && original?.textContent.includes(trip.decision)
            && rect.top >= bounds.top && rect.bottom <= bounds.bottom
            && !original.querySelector('[data-chat-edit-message]');
        }, 'search opens the exact earlier, read-only message after compaction');
        await report('trip-located', { hits: rows.length, repeatedNotices: notices.length });
        await report('complete');
      } else if (data.action === 'chat-reply') {
        if (data.text.sessionId) {
          await until(() => chatSessionId() === data.text.sessionId, 'expected chat session: ' + data.text.sessionId);
        }
        if (data.text.user) {
          await type(composer, data.text.user);
          if (data.text.user === 'image-followup') await attachImage();
          if (data.text.keyboard) {
            await until(() => button('[data-chat-send]')?.disabled === false, 'chat composer ready for Enter');
            button(composer).dispatchEvent(new KeyboardEvent('keydown', {
              key: 'Enter', bubbles: true, cancelable: true,
            }));
          } else {
            await click('[data-chat-send]');
          }
        }
        const includesMessage = (role, text) => Array.from(button(messages)?.querySelectorAll('[data-chat-message="' + role + '"]') ?? [])
          .some(message => message.textContent.includes(text));
        const sessionId = await until(async () => {
          if (button('[data-chat-stop]') || !includesMessage('pet', data.text.reply)
            || (data.text.user && !includesMessage('user', data.text.user))) return;
          const current = chatSessionId();
          if (!current) return;
          const stored = await invoke('chat_get_session', { input: { sessionId: current } });
          if (stored?.companionDay || (stored && current === await invoke('chat_get_active_session_id', { suiteId: stored.suiteId }))) return current;
        },
          'expected complete assistant reply: ' + data.text.reply);
        if (button(retiredControls)) throw new Error('Retired controls or waiting status are visible');
        if (data.text.reply === trip.reply) {
          await until(() => document.querySelectorAll('[data-chat-context-budget-kind="summarized"]').length === 1,
            'single main chat compaction notice');
        }
        if (data.text.user === 'app-tool') {
          const client = await getHostedChatClient();
          const app = await turn(client, t => t.message === data.text.user && t.state === 'succeeded' && t.worked && !t.projectionPending,
            'app tool settled', sessionId);
          const task = await until(async () => (await invoke('assistant_snapshot', { suiteId: suite })).tasks
            .find(task => task.id === app.taskId && task.attemptId === app.target.attemptId && task.status === 'completed'),
          'completed app tool task');
          const operations = task.operations.filter(operation => operation.tool === 'ai_connection_list');
          if (operations.length !== 1 || !operations[0].ok || task.hostRequest || app.hostRequestId || app.hostRequest) {
            throw new Error('Expected one completed application tool receipt on the original attempt');
          }
          await report('app-tool-receipt', { operations: operations.length });
        }
        await tell('main', 'chat-reply-observed', { sessionId, reply: data.text.reply });
      } else if (data.action === 'new') {
        const previous = chatSessionId();
        await click(button('[data-chat-sidebar-collapsed="true"]') ? '[data-chat-titlebar-new-session]' : '[data-chat-new-session]');
        const next = await until(() => {
          const id = chatSessionId();
          return id && (!data.text || id !== previous) && !button('[data-chat-message="user"]') && id;
        }, 'new empty chat session');
        await tell('main', 'new-session', next);
      }
    } catch (error) { report('error', { message: String(error) }); }
  }, { target: { kind: 'WebviewWindow', label } });
  if (label !== 'main') {
    if (label === 'pet-quick-input') {
      await getDefaultAiPersistenceBootstrap().whenSettled();
      await until(() => button('[data-quick-input-text]') && button('[data-quick-input-submit]'), 'quick input surface mounted');
      await tell('main', 'quick-mounted');
    }
    if (label === 'pet-chat') await tell('main', 'chat-mounted');
    return;
  }
  try {
    const client = await getHostedChatClient();
    if (!client) throw new Error('Hosted chat is not enabled for the fixture');
    const openChat = async (options) => {
      const previousMounts = chatMounts;
      await openPetChatWindow(options);
      await until(() => chatMounts > previousMounts, 'new chat WebView listening');
    };
    const newSession = async ({ requireSwitch = false } = {}) => {
      newSessionId = undefined;
      await tell('pet-chat', 'new', requireSwitch);
      return until(() => newSessionId, 'chat switched to an empty conversation');
    };
    const chatReply = async (reply, user, { keyboard = false, sessionId } = {}) => {
      observed = undefined;
      await tell('pet-chat', 'chat-reply', { reply, user, keyboard, sessionId });
      return until(() => observed?.reply === reply && observed, 'chat reply: ' + reply);
    };
    const chatTurnState = async (text) => {
      lastTurnState = undefined;
      await tell('pet-chat', 'turn-state', text);
      return until(() => lastTurnState, 'turn state reported by the chat window: ' + JSON.stringify(text));
    };
    const destroyWindow = async (label) => {
      await (await appWin(label))?.destroy();
      await until(async () => !(await appWin(label)), label + ' destroyed');
    };
    const setSkillPolicy = async (enabled) => {
      skillPolicy = undefined;
      await tell('pet-chat', 'set-skill-policy', enabled);
      await until(() => skillPolicy === enabled, 'external Skill policy updated');
    };
    const openQuickWindow = async (useShortcut = false) => {
      quickMounted = false;
      if (useShortcut) {
        const request = await fetch('/hosted-qa/open-quick-shortcut', {
          method: 'POST', headers: { 'X-Zpet-E2e-Shortcut': shortcutToken, 'X-Zpet-E2e-Surface': 'hidden' },
        });
        if (!request.ok) throw new Error('Native quick input shortcut failed');
      } else {
        await openQuick();
      }
      const window = await until(async () => quickMounted && await appWin('pet-quick-input'), 'quick input listening');
      if (useShortcut) await report('native-shortcut-opened');
      return window;
    };
    const startQuickTurn = async (request, useShortcut = false) => {
      const window = await openQuickWindow(useShortcut);
      await tell('pet-quick-input', 'quick-submit', { request });
      await until(async () => !(await window.isVisible()), 'quick input hid after sending');
    };
    const readQuickReply = async (request, reply, sessionId) => {
      const settled = await turn(client, t => t.origin === 'pet-quick-input' && t.reply?.includes(reply)
        && t.state === 'succeeded' && !t.projectionPending, 'quick turn saved: ' + request);
      if (sessionId && settled.target.conversationId !== sessionId) throw new Error('Quick input switched conversations');
      await destroyWindow('pet-quick-input');
      const mounts = chatMounts;
      await click('[data-pet-reply-bubble-open]', element => element.textContent.includes(reply));
      await until(() => chatMounts > mounts, 'reply bubble opened chat');
      const observed = await chatReply(reply, undefined, { sessionId: settled.target.conversationId });
      return observed.sessionId;
    };
    if (phase === 2) {
      // 强退后重开：宿主在启动时把留下的尝试结算为中断，半稿保留，原会话可以继续。
      const state = await (await fetch('/hosted-qa/force-quit-state')).json();
      if (!state?.sessionId || !state?.attemptId) throw new Error('forced exit state is missing');
      await openChat({ focusTarget: { sessionId: state.sessionId } });
      const settled = await chatTurnState({ conversationId: state.sessionId, attemptId: state.attemptId });
      if (settled.state !== 'interrupted') throw new Error('Attempt after the forced exit is ' + settled.state);
      chatChecked = false;
      await tell('pet-chat', 'reopen-check', { sessionId: state.sessionId, partial: 'begin ' + forceQuit.ask });
      await until(() => chatChecked, 'reopened conversation keeps the interrupted partial reply');
      await chatReply(forceQuit.reply, forceQuit.followUp, { sessionId: state.sessionId });
      const followed = await chatTurnState({ conversationId: state.sessionId, message: forceQuit.followUp });
      if (followed.state !== 'succeeded') throw new Error('Follow-up after the forced exit is ' + followed.state);
      await report('force-quit-reopened', {
        interruptedSettled: true,
        partialKept: chatChecked,
        followUpInSameConversation: followed.conversationId === state.sessionId,
      });
      await openPetChatWindow();
      const mainChat = { sessionId: state.companionId };
      await chatReply('Image accepted on the same day.', undefined, mainChat);
      if (params.get('changeDay')) {
        // One main chat per suite (ZP-2026-0225): the new local day continues the same conversation.
        const fresh = await chatReply('New day accepted.', 'new-day-followup');
        if (!fresh.sessionId || fresh.sessionId !== state.companionId) throw new Error('Main chat did not continue after relaunch');
        await report('new-day');
      }
      await chatReply(trip.accepted, trip.decision, mainChat);
      await chatReply(trip.recent, trip.notes, mainChat);
      await chatReply(trip.reply, trip.question, mainChat);
      await destroyWindow('pet-chat');
      await openChat();
      await chatReply(trip.reply, undefined, mainChat);
      await chatReply(trip.quote, trip.lookup, mainChat);
      await tell('pet-chat', 'locate-trip', state.companionId);
      return;
    }
    const p = await getDefaultAiPersistenceBootstrap().whenSettled();
    if (p.status !== 'ready') throw new Error('settings unavailable');
    const modelId = 'hosted-fixture';
    const configureModel = async () => {
      const c = p.aiSettingsStore.saveConfiguration({
        providerId: 'openai-compatible', servicePresetId: 'custom-openai-compatible', serviceName: 'Hosted QA',
        modelId, apiFormat: 'openai-chat-completions', baseURL: origin + '/v1', authPolicy: 'required',
        modelIds: [modelId], models: [{ id: modelId, added: true, enabled: true, source: 'manual', supportsToolCalls: true, supportsVision: true }],
      });
      await p.aiCredentialStore.setCredential(c.credentialRef, 'zpet-local-only-fixture-key');
      p.aiSettingsStore.setDefaultChatModel({ configurationId: c.id, modelId });
      p.aiSettingsStore.setTitleTaskModel(null);
      await p.aiSettingsStore.flush();
    };
    if (revealLabel) {
      await configureModel();
      await openChat();
      await chatReply(externalFileLinks.allowed, externalFileLinks.request);
      await tell('pet-chat', 'external-file-links');
      return;
    }
    // Exercise the desktop pet's first native window creation, including WebView2 on Windows.
    await openPetQuickInputSurface();
    const quick = await until(async () => quickMounted && await appWin('pet-quick-input'), 'quick input listening');
    await tell('pet-quick-input', 'try-before-setup', 'cross-stop');
    await until(() => setupOffered, 'quick input blocked before the first model is saved');
    const mountsBeforeDemo = chatMounts;
    await tell('pet-quick-input', 'open-demo');
    await until(() => chatMounts > mountsBeforeDemo, 'quick input opened demo chat');
    await until(async () => !(await quick.isVisible()), 'quick input hid after opening demo chat');
    const demoDraft = '启用首个模型后保留这段草稿';
    await tell('pet-chat', 'exercise-demo', { request: '离线演示你好', draft: demoDraft });
    const demo = await until(() => demoSession, 'offline demo reply and companion feedback');
    await configureModel();
    await tell('pet-chat', 'check-demo-exit', { modelId, draft: demoDraft, sessionId: demo.sessionId });
    await until(() => demoExited, 'demo returned to real chat with the draft');
    if ((await client.list(suite)).turns.length !== 0) throw new Error('The demo created a hosted turn');
    await report('offline-demo', { feedback: demo.feedback, memoryOnly: true, draftPreserved: true });
    await destroyWindow('pet-chat');
    await report('configured');
    await quick.show();
    await quick.setFocus();
    await tell('pet-quick-input', 'retry-draft', 'cross-stop');
    const cross = await turn(client, t => t.origin === 'pet-quick-input' && t.state === 'running', 'quick submission');
    await report('quick-retried-after-setup');
    await quick.destroy();
    await until(async () => !(await appWin('pet-quick-input')), 'quick was destroyed');
    const desktopRestored = () => until(async () => {
      const p = await invoke('read_pet_presence_snapshot');
      return p.mainWindowVisible && !p.chatWindowOpen;
    }, 'desktop restored');
    await desktopRestored();
    // Watch a held ordinary reply for longer than the initial activity delay.
    const plainHost = await until(() => button(desktopBubble), 'desktop bubble host');
    let quiet = !button(activitySelector);
    const observer = new MutationObserver(() => { quiet = false; });
    observer.observe(plainHost, { attributeFilter: ['data-pet-activity'] });
    await new Promise(resolve => setTimeout(resolve, 1000));
    observer.disconnect();
    await report('plain-desktop', { quiet: quiet && !cross.worked && !cross.desktopPhase && !button(activitySelector) });
    await openChat({ focusTarget: { sessionId: cross.target.conversationId } });
    await tell('pet-chat', 'stop', { sessionId: cross.target.conversationId });
    await turn(client, t => t.target.attemptId === cross.target.attemptId && t.state === 'cancelled', 'cross stop');
    await report('cross-window-stop');
    await (await appWin('pet-chat')).destroy();
    await until(async () => !(await appWin('pet-chat')), 'chat destroyed');
    await openChat();
    await tell('pet-chat', 'direct-files');
    await until(() => directCompleted, 'direct file work settled');
    quickMounted = false;
    const quickFiles = await openQuick();
    await until(() => quickMounted, 'quick file work window listening');
    await tell('pet-quick-input', 'quick-files');
    await until(() => quickFilesCompleted, 'quick file work settled');
    await quickFiles.destroy();
    await until(async () => !(await appWin('pet-quick-input')), 'quick files window destroyed');
    await newSession({ requireSwitch: true });
    const skillExecutions = async () => (await (await fetch('/hosted-qa/skill-executions')).json()).count;
    const original = await chatReply(scriptConversation.question, scriptConversation.ask);
    const before = await skillExecutions();
    if (before !== 0) throw new Error('Unclear request executed the script');
    const questionAttempt = await turn(client, t => t.target.conversationId === original.sessionId
      && t.state === 'succeeded' && !t.projectionPending, 'question was saved');
    if (questionAttempt.worked || questionAttempt.hostRequestId || questionAttempt.hostRequest
      || !questionAttempt.reply?.includes(scriptConversation.question)) {
      throw new Error('Clarification did not complete as a plain chat turn');
    }
    const otherSessionId = await newSession({ requireSwitch: true });
    if (otherSessionId === original.sessionId) throw new Error('Chat did not leave the original conversation');
    const waitingWindow = await appWin('pet-chat');
    await waitingWindow.destroy();
    await until(async () => !(await appWin('pet-chat')), 'hosted chat destroyed');
    await openChat({ focusTarget: { sessionId: original.sessionId } });
    await chatReply(scriptConversation.question, undefined, { sessionId: original.sessionId });
    await tell('pet-chat', 'viewport');
    await until(() => measuredQuestion, 'measured chat question');
    const continued = await chatReply(scriptConversation.finished, scriptConversation.scope, { keyboard: true, sessionId: original.sessionId });
    if (continued.sessionId !== original.sessionId) throw new Error('Reply went to another conversation');
    await turn(client, t => t.target.conversationId === original.sessionId && t.target.attemptId !== questionAttempt.target.attemptId
      && t.state === 'succeeded' && t.worked && !t.projectionPending
      && t.reply?.includes(scriptConversation.finished), 'new attempt saved in the original conversation');
    if (await skillExecutions() !== 1) throw new Error('Scoped script did not execute exactly once');
    await report('script-question-reopened', { before, sameConversation: true, rebuiltWindow: true, newAttempt: true });

    await chatReply(scriptConversation.changedQuestion, scriptConversation.change);
    if (await skillExecutions() !== 1) throw new Error('Changed scope executed before the answer');
    await chatReply(scriptConversation.declined, scriptConversation.decline);
    await report('script-scope-changed-and-declined', { after: await skillExecutions() });
    await chatReply(scriptConversation.specificFinished, scriptConversation.specific);
    await report('script-specific-direct', { after: await skillExecutions() });
    const appSession = await newSession({ requireSwitch: true });
    await chatReply('Application tool returned the fixture connection.', 'app-tool', { sessionId: appSession });
    const fixture = capabilityFixture;
    await setSkillPolicy(true);
    const saved = await newSession({ requireSwitch: true });
    await chatReply(fixture.stored, fixture.historyFact, { sessionId: saved });
    await tell('pet-chat', 'check-visible-shortcut', cross.target.conversationId);
    await until(() => draftKept, 'visible shortcut left work draft intact', 30000);
    await destroyWindow('pet-chat');
    await desktopRestored();
    await startQuickTurn(sparrow.ask);
    await destroyWindow('pet-quick-input');
    const spoken = await turn(client, t => t.origin === 'pet-quick-input' && !t.projectionPending
      && t.reply?.includes(sparrow.lines[0]), 'quick speech saved');
    const narrator = 'bundled/xiaoz-feedback-narrating';
    await report('quick-speech', await observeSpeech(until, sparrow.lines,
      [narrator, narrator, 'default-pet/expression-happy'], spoken));
    const [quickFirst, chatFirst] = fixture.directions;
    await startQuickTurn(quickFirst.first, Boolean(shortcutToken));
    const quickSession = await readQuickReply(quickFirst.first, fixture.installed);
    if (quickSession === saved) throw new Error('Quick companion chat overwrote the saved history fixture');
    await chatReply(fixture.location, quickFirst.next, { sessionId: quickSession });
    await chatReply('Image accepted on the same day.', 'image-followup', { sessionId: quickSession });

    const chatSession = quickSession;
    await chatReply(fixture.installed, chatFirst.first, { sessionId: chatSession });
    await destroyWindow('pet-chat');
    await startQuickTurn(chatFirst.next);
    await readQuickReply(chatFirst.next, fixture.location, chatSession);
    for (let i = 0; i < fixture.discovery.length; i += 2) {
      const [chat, quick] = fixture.discovery.slice(i, i + 2);
      await setSkillPolicy(chat.enabled);
      await chatReply(chat.reply, chat.request, { sessionId: chatSession });
      await destroyWindow('pet-chat');
      await startQuickTurn(quick.request);
      await readQuickReply(quick.request, quick.reply, chatSession);
    }
    const [quickHistory, chatHistory] = fixture.history;
    await destroyWindow('pet-chat');
    await startQuickTurn(quickHistory.request);
    await readQuickReply(quickHistory.request, quickHistory.reply, chatSession);
    await chatReply(chatHistory.reply, chatHistory.request, { sessionId: chatSession });
    await report('shared-chat-capabilities');

    await destroyWindow('pet-chat');
    await startQuickTurn(fixture.handoff);
    const pending = await turn(client, t => t.origin === 'pet-quick-input' && t.state === 'running',
      'quick turn waiting for the chat renderer');
    await destroyWindow('pet-quick-input');
    await openQuickWindow();
    const quickMounts = chatMounts;
    await tell('pet-quick-input', 'quick-open-handoff');
    await until(() => chatMounts > quickMounts, 'quick input opened the original chat');
    const originalTarget = pending.target;
    const receipt = await chatReply(fixture.handoffReply, undefined, { sessionId: originalTarget.conversationId });
    const completed = await chatTurnState({
      conversationId: originalTarget.conversationId, attemptId: originalTarget.attemptId,
    });
    if (completed.state !== 'succeeded' || !completed.worked || completed.hostRequestId || !completed.taskId) {
      throw new Error('The original quick attempt did not settle with its tool result');
    }
    const verifyHandoff = async () => {
      handoffVerified = undefined;
      await tell('pet-chat', 'verify-handoff-task', {
        taskId: completed.taskId, attemptId: originalTarget.attemptId, conversationId: originalTarget.conversationId,
      });
      return until(() => handoffVerified, 'checked the original window tool receipt');
    };
    const counted = await verifyHandoff();
    await destroyWindow('pet-chat');
    await destroyWindow('pet-quick-input');
    await openChat({ focusTarget: { sessionId: originalTarget.conversationId } });
    await chatReply(fixture.handoffReply, undefined, { sessionId: originalTarget.conversationId });
    await verifyHandoff();
    await report('quick-app-tool-handoff', {
      ...counted,
      sameAttempt: completed.attemptId === originalTarget.attemptId && receipt.sessionId === originalTarget.conversationId,
      reopened: true,
    });
    const aSession = await newSession({ requireSwitch: true });
    streamingVisible = undefined;
    await tell('pet-chat', 'submit-streaming', 'background-a');
    const a = await turn(client, t => t.target.conversationId === aSession && t.origin === 'pet-chat' && t.state === 'running',
      'A active');
    await until(() => streamingVisible === 'background-a', 'A submission completed in the chat window');
    const bSession = await newSession({ requireSwitch: true });
    await tell('pet-chat', 'submit', 'work-b');
    const b = await turn(client, t => t.target.conversationId === bSession && t.origin === 'pet-chat' && t.worked && t.state === 'running',
      'B working');
    await (await appWin('pet-chat')).destroy();
    await until(async () => !(await appWin('pet-chat')), 'chat destroyed before A release');
    await desktopRestored();
    const main = getCurrentWindow();
    await main.show();
    const focus = await main.isFocused();
    await until(() => button('.pet-card--working'), 'desktop enters working pose');
    const subjectPosition = async () => {
      const origin = await main.outerPosition();
      const frame = button('[data-pet-subject-frame]').getBoundingClientRect();
      return [origin.x / devicePixelRatio + frame.x, origin.y / devicePixelRatio + frame.y];
    };
    const pinned = await subjectPosition();
    const readActivity = async (phase, text) => {
      const host = await until(() => visibleBubble(desktopBubble + '[data-pet-activity="' + phase + '"]'),
        'B desktop phase: ' + phase);
      const current = (await client.list(suite)).turns.find(t => t.target.attemptId === b.target.attemptId);
      const rect = host.getBoundingClientRect();
      const frame = button('[data-pet-subject-frame]').getBoundingClientRect();
      return {
        phase,
        matches: current?.desktopPhase === phase && current.state === 'running' && host.textContent.trim() === text,
        passive: getComputedStyle(host).pointerEvents === 'none' && !host.querySelector('button, [tabindex]'),
        withinWindow: rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight,
        geometry: [rect.x - frame.x, rect.y - frame.y, rect.width, rect.height],
        subjectPinned: (await subjectPosition()).every((v, i) => Math.abs(v - pinned[i]) <= 1),
        focusUnchanged: focus === await main.isFocused(),
      };
    };
    const first = await readActivity('organizing', '正在整理结果');
    await fetch('/hosted-qa/start-command');
    const command = await readActivity('command', '正在运行命令');
    const phases = [first, command, await readActivity('organizing', '正在整理结果')];
    await report('desktop-activity', {
      phases, viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
      stable: phases.every(p => p.subjectPinned && p.geometry.every((value, i) => Math.abs(first.geometry[i] - value) <= 1)),
      focusUnchanged: phases.every(p => p.focusUnchanged),
      labelsMatch: phases.every(p => p.matches),
      passive: phases.every(p => p.passive),
      withinWindow: phases.every(p => p.withinWindow),
    });
    await release('background-a');
    const settledA = await turn(client, t => t.target.attemptId === a.target.attemptId && t.state === 'succeeded' && !t.projectionPending,
      'A complete');
    if (!settledA.desktopVisibleAtCompletion || !settledA.reply?.includes('end background-a')) {
      throw new Error('Background A did not save its final reply while the desktop was visible');
    }
    const bubble = await until(() => button('[data-pet-reply-bubble-open]')?.textContent?.includes('background-a'), 'A desktop bubble');
    const bubbleHost = await until(() => visibleBubble(desktopBubble + '[data-pet-reply-bubble-outcome="completed"]'),
      'reply bubble positioned by the pet');
    const more = await until(() => {
      const el = bubbleHost.querySelector('[data-pet-reply-bubble-open] [data-pet-reply-bubble-more]');
      return el && el.getBoundingClientRect().width && el;
    }, 'full reply entry in the desktop bubble');
    const bubbleText = bubbleHost?.querySelector<HTMLElement>('.pet-reply-bubble__text');
    const subjectFrame = document.querySelector<HTMLElement>('[data-pet-subject-frame]');
    if (!bubbleHost || !bubbleText || !subjectFrame) throw new Error('Reply bubble layout elements are missing');
    const bubbleRect = bubbleHost.getBoundingClientRect();
    const moreRect = more.getBoundingClientRect();
    const subjectRect = subjectFrame.getBoundingClientRect();
    const textRect = bubbleText.getBoundingClientRect();
    const lineHeight = Number.parseFloat(getComputedStyle(bubbleText).lineHeight);
    const side = bubbleHost.dataset.petReplyBubbleSide;
    // The working sprite has transparent side margins inside its frame.
    // Measure the gap to the cheek and ensure the frame itself stayed pinned.
    const face = readPetSpeechAnchor(target);
    if (!face) throw new Error('Working portrait was not ready when the reply appeared');
    const petGap = side === 'right' ? bubbleRect.left - face.right : face.left - bubbleRect.right;
    const bubbleLayout = {
      url: location.href,
      viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
      lineClamp: getComputedStyle(bubbleText).webkitLineClamp,
      visibleLines: Math.round(textRect.height / lineHeight),
      fullReplyVisible: more.textContent.includes('查看完整回复') && moreRect.top >= textRect.bottom - 1
        && moreRect.bottom <= bubbleRect.bottom && moreRect.left >= bubbleRect.left && moreRect.right <= bubbleRect.right,
      activityAbsent: !button(activitySelector),
      withinWindow: bubbleRect.left >= 0 && bubbleRect.top >= 0
        && bubbleRect.right <= window.innerWidth && bubbleRect.bottom <= window.innerHeight,
      positionedBesidePet: ['left', 'right'].includes(side ?? '') && Math.abs(petGap - 18) < 4
        && face.y > bubbleRect.top && face.y < bubbleRect.bottom
        && (await subjectPosition()).every((v, i) => Math.abs(v - pinned[i]) <= 1),
      side,
      petGap,
      bubble: { x: bubbleRect.x, y: bubbleRect.y, width: bubbleRect.width, height: bubbleRect.height },
      subject: { x: subjectRect.x, y: subjectRect.y, width: subjectRect.width, height: subjectRect.height },
    };
    const latestB = (await client.list(suite)).turns.find(t => t.target.attemptId === b.target.attemptId);
    await report('overlapping-poses-and-bubble', {
      bubble,
      bubbleLayout,
      worked: latestB?.worked,
      b: latestB?.state,
      focusUnchanged: focus === await main.isFocused(),
      workingPose: Boolean(button('.pet-card--working')),
    });
    const chatBeforeBubbleOpen = chatMounts;
    await click('[data-pet-reply-bubble-open]', element => element.textContent.includes('background-a'));
    await until(() => chatMounts > chatBeforeBubbleOpen, 'long reply bubble opened its chat window');
    const bubbleHostAfterOpen = document.querySelector<HTMLElement>('[data-pet-reply-bubble-host]');
    await until(() => bubbleHostAfterOpen?.hidden, 'desktop bubble collapsed after opening chat');
    await report('bubble-dismissed-on-open', { collapsed: true });
    bubbleOpenVerified = false;
    await tell('pet-chat', 'verify-bubble-target', { sessionId: aSession, reply: '这轮整理已完成。' });
    await until(() => bubbleOpenVerified, 'long reply bubble selected its saved answer');
    await destroyWindow('pet-chat');
    await desktopRestored();
    await until(() => visibleBubble(desktopBubble + '[data-pet-activity="organizing"]'), 'B activity restored after A closes');
    quickMounted = false;
    const reverse = await openQuick();
    await until(() => quickMounted, 'rebuilt quick input listening');
    await tell('pet-quick-input', 'check-work-isolation');
    await until(() => workIsolated, 'quick input excludes running work');
    await reverse.destroy();
    await openChat({ focusTarget: { sessionId: bSession } });
    await tell('pet-chat', 'stop-work', bSession);
    await turn(client, t => t.target.attemptId === b.target.attemptId && t.state === 'cancelled', 'B stopped in work chat');
    await destroyWindow('pet-chat');
    await desktopRestored();
    await until(() => !button('.pet-card--working'), 'desktop released B working pose');
    await report('work-stop-isolation', { workingPoseReleased: true, isolated: workIsolated });
    await openChat({ focusTarget: { sessionId: original.sessionId } });

    // 切宠：新建第二只桌宠并切换，聊天窗进入新套组；切回后原套组的历史仍在。
    const preferences = await bootstrapPetPreferences();
    if (preferences.status !== 'ready') throw new Error('preferences unavailable');
    const firstSuiteTurns = (await client.list(suite)).turns.length;
    const created = await preferences.operations.createSuite('Hosted QA Second Pet');
    // Only the active suite can be listed; the first suite is checked after switching back.
    if (created.status !== 'committed') throw new Error('second suite was not created: ' + created.status);
    const secondSuite = created.snapshot.suiteLibrary.activeSuiteId;
    if (!secondSuite || secondSuite === suite) throw new Error('second suite did not become active');
    chatInSuite = undefined;
    await tell('pet-chat', 'await-suite', secondSuite);
    const secondSession = await until(() => chatInSuite, 'chat window entered the second suite');
    await chatReply(suiteSwitch.reply, suiteSwitch.ask, { sessionId: secondSession });
    const secondTurn = await turn(client, t => t.target.conversationId === secondSession && t.state === 'succeeded' && !t.projectionPending,
      'turn in the second suite', undefined, secondSuite);
    const secondSuiteTurns = (await client.list(secondSuite)).turns.length;
    // The blank user suite has no speaking pool. Give it distinct idle and
    // free-activity artwork, then interrupt an actual automatic activity.
    await destroyWindow('pet-chat');
    await desktopRestored();
    const ops = preferences.operations;
    const originalPreferences = preferences.service.getSnapshot();
    const idle = 'default-pet/feedback-shy';
    const configure = async result => {
      const { status } = await result;
      if (!['committed', 'unchanged'].includes(status)) throw new Error('Speech fixture setup: ' + status);
    };
    await configure(ops.setAppearanceSource('idle', asset(idle)));
    await configure(ops.setAppearanceSource('free-activity', asset('default-pet/rest-phone')));
    await configure(ops.setRestConfig({ ...originalPreferences.restConfig, idleRestDelayMs: 10000, idleRestDelayJitterMs: 0 }));
    await configure(ops.setFreeActivityIntervalSeconds(10));
    await configure(ops.setReplyBubbleDurationSeconds(15));
    await until(freeActivity, 'second suite entered free activity', 30000);
    await startQuickTurn(plainSpeech.ask);
    await destroyWindow('pet-quick-input');
    const plain = await turn(client, t => t.origin === 'pet-quick-input' && !t.projectionPending
      && t.reply?.includes(plainSpeech.lines[0]), 'plain speech saved', undefined, secondSuite);
    const observation = await observeSpeech(until, plainSpeech.lines, plainSpeech.lines.map(() => idle), plain);
    const dismissed = performance.now();
    await until(freeActivity, 'free activity resumed after speech', 30000);
    await report('plain-speech', { ...observation, resumedAfter: Math.round(performance.now() - dismissed) });
    await configure(ops.setReplyBubbleDurationSeconds(originalPreferences.replyBubbleDurationSeconds));
    await configure(ops.setFreeActivityIntervalSeconds(originalPreferences.freeActivityIntervalSeconds));
    await openChat({ focusTarget: { sessionId: secondSession } });
    const restored = await preferences.operations.setActiveSuiteId(suite);
    if (!['committed', 'unchanged'].includes(restored.status)) throw new Error('switch back failed: ' + restored.status);
    chatInSuite = undefined;
    await tell('pet-chat', 'await-suite', suite);
    await until(() => chatInSuite, 'chat window returned to the first suite');
    await openPetChatWindow({ focusTarget: { sessionId: original.sessionId } });
    await chatReply(scriptConversation.question, undefined, { sessionId: original.sessionId });
    const firstSuiteKept = (await client.list(suite)).turns.length === firstSuiteTurns;
    await report('pet-switch', {
      chatFollowedSuite: secondTurn.target.suiteId === secondSuite,
      turnInNewSuite: secondTurn.target.suiteId === secondSuite && secondSuiteTurns === 1,
      oldSuiteIntact: firstSuiteKept,
      switchedBack: true,
    });

    // 活动会话删除：对话里的确认是「停止并删除」，被删会话的轮次不再运行，桌宠姿态释放。
    const doomed = await newSession({ requireSwitch: true });
    await tell('pet-chat', 'submit-streaming', 'active-delete');
    await turn(client, t => t.target.conversationId === doomed && t.origin === 'pet-chat' && t.worked && t.state === 'running',
      'tool turn running in the conversation to delete');
    // The conversation is deleted while its reply streams; a tool round trip is slower on Windows.
    streamingVisible = undefined;
    await tell('pet-chat', 'await-streaming', 'active-delete');
    await until(() => streamingVisible === 'active-delete', 'streaming reply of the conversation to delete');
    await until(() => Boolean(button('.pet-card--working')), 'desktop working pose for the conversation to delete');
    activeDeleted = false;
    await tell('pet-chat', 'delete-active', doomed);
    await until(() => activeDeleted, 'active conversation deleted from the chat window');
    await until(async () => !(await client.list(suite)).turns.some(item => item.target.conversationId === doomed && item.state === 'running'),
      'no attempt still runs in the deleted conversation');
    await until(() => !button('.pet-card--working'), 'desktop released the deleted conversation pose');
    await report('active-delete', { noActiveAttempt: true, conversationGone: true, poseReleased: true });

    // 强退后重开：流式回复进行中结束应用进程，由运行器结束并以同一 profile 重开。
    const quitSession = await newSession({ requireSwitch: true });
    streamingVisible = undefined;
    await tell('pet-chat', 'submit-streaming', forceQuit.ask);
    await until(() => streamingVisible === forceQuit.ask, 'streaming fragment rendered before the forced exit');
    const quitTurn = await turn(client, t => t.target.conversationId === quitSession && t.state === 'running', 'turn running before the forced exit');
    await report('force-quit', { sessionId: quitSession, companionId: quickSession, attemptId: quitTurn.target.attemptId });
    await new Promise(() => {});
  } catch (error) {
    // A failure carries the chat window's composer state so a stuck step can be told apart
    // from a rejected turn. Only fixture text and control states are reported.
    probe = undefined;
    const labels = await WebviewWindow.getAll().then(list => list.map(item => item.label)).catch(() => ['unavailable']);
    await tell('pet-chat', 'probe').catch(() => {});
    const state = await until(() => probe, 'chat probe', 10000).catch(() => ({ unreachable: true }));
    report('error', { message: (error instanceof Error ? error.message : String(error)) + '\nchat=' + JSON.stringify(state)
      + '\nwindows=' + JSON.stringify(labels) });
  }
}

const params = new URL(import.meta.url).searchParams;
void run(params.get('origin'), Number(params.get('phase') ?? 1), params.get('shortcutToken') ?? '', params.get('revealLabel') ?? '');
