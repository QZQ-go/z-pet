import { WebviewWindow, getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { invoke } from '@tauri-apps/api/core';
import { LogicalSize } from '@tauri-apps/api/dpi';
import { emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getDefaultAiPersistenceBootstrap } from '/src/ai/ai-persistence-bootstrap';
import { openPetChatWindow } from '/src/shell/pet-chat-window';
import { getHostedChatClient } from '/src/chat/hosted-chat';
import { scriptConversation } from './conversation-fixture.mjs';

const label = getCurrentWebviewWindow().label;
const target = document.querySelector('#app')!;

const suite = 'default-suite';
let origin;
const retiredControls = '[data-assistant-approve], [data-assistant-permission], [data-assistant-host], [data-chat-session-status-badge="waiting-confirmation"]';
const composer = '[data-chat-input]';
const messages = '[data-chat-messages]';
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
async function click(selector, predicate = () => true) {
  const el = await until(() => {
    const btn = button(selector);
    return btn && !btn.disabled && predicate(btn) && btn;
  }, 'button ' + selector);
  el.click();
}
async function type(selector, value) {
  const element = await until(() => target.querySelector(selector), 'input ' + selector);
  element.value = value;
  element.dispatchEvent(new Event('input', { bubbles: true }));
}
function tell(target, action, text) { return emitTo(target, 'hosted-e2e', { action, text }); }
async function openQuick() {
  const w = new WebviewWindow('pet-quick-input', { url: '/?view=quick-input', width: 540, height: 190 });
  await new Promise((resolve, reject) => {
    void w.once('tauri://created', resolve);
    void w.once('tauri://error', reject);
  });
  return w;
}
async function turn(client, condition, message, conversationId) {
  return until(async () => (await client.list(suite, conversationId)).turns.find(condition), message);
}
const release = (id) => fetch('/hosted-qa/release?turn=' + id, { mode: 'no-cors' });
const appWin = (name) => WebviewWindow.getByLabel(name);
async function run(fixtureOrigin, standard) {
  if (!('__TAURI_INTERNALS__' in window)) return;
  origin = fixtureOrigin;
  let quickMounted = false;
  let chatMounts = 0;
  let newSessionId;
  let setupOffered = false;
  let observed;
  let directCompleted = false;
  let quickFilesCompleted = false;
  let measuredQuestion = false;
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
      } else if (data.action === 'setup-offered') {
        setupOffered = true;
      } else if (data.action === 'try-before-setup') {
        await type('[data-quick-input-text]', data.text);
        await click('[data-quick-input-submit]');
        await until(() => button('[data-quick-input-status]')?.textContent.includes('还没有配置 AI'), 'quick input offers setup');
        await tell('main', 'setup-offered');
      } else if (data.action === 'retry-draft') {
        if (button('[data-quick-input-text]')?.value !== data.text) throw new Error('quick input lost the blocked draft');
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
          await click(quick ? '[data-quick-input-new]' : '[data-chat-send]');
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
      } else if (data.action === 'quick-stop') {
        await click('[data-quick-input-status] [data-quick-input-action]:last-child', el => el.textContent === '停止');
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
      } else if (data.action === 'chat-reply') {
        if (data.text.sessionId) {
          await until(() => chatSessionId() === data.text.sessionId, 'expected chat session: ' + data.text.sessionId);
        }
        if (data.text.user) {
          await type(composer, data.text.user);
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
          if (current && current === await invoke('chat_get_active_session_id')) return current;
        },
          'expected complete assistant reply: ' + data.text.reply);
        if (button(retiredControls)) throw new Error('Retired controls or waiting status are visible');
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
        await click('[data-chat-titlebar-new-session]');
        const next = await until(() => {
          const id = chatSessionId();
          return id && (!data.text || id !== previous) && !button('[data-chat-message="user"]') && id;
        }, 'new empty chat session');
        await tell('main', 'new-session', next);
      }
    } catch (error) { report('error', { message: String(error) }); }
  }, { target: { kind: 'WebviewWindow', label } });
  if (label !== 'main') {
    if (label === 'pet-quick-input') await tell('main', 'quick-mounted');
    if (label === 'pet-chat') await tell('main', 'chat-mounted');
    return;
  }
  try {
    const client = await getHostedChatClient();
    if (Boolean(client) === standard) throw new Error('Wrong chat path enabled for the fixture');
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
    const p = await getDefaultAiPersistenceBootstrap().whenSettled();
    if (p.status !== 'ready') throw new Error('settings unavailable');
    const quick = standard ? null : await openQuick();
    if (quick) {
      await until(() => quickMounted, 'quick input listening');
      await tell('pet-quick-input', 'try-before-setup', 'cross-stop');
      await until(() => setupOffered, 'quick input blocked before the first model is saved');
    }
    const modelId = 'hosted-fixture';
    const c = p.aiSettingsStore.saveConfiguration({
      providerId: 'openai-compatible', servicePresetId: 'custom-openai-compatible', serviceName: 'Hosted QA',
      modelId, apiFormat: 'openai-chat-completions', baseURL: origin + '/v1', authPolicy: 'required',
      modelIds: [modelId], models: [{ id: modelId, added: true, enabled: true, source: 'manual', supportsToolCalls: true, supportsVision: false }],
    });
    await p.aiCredentialStore.setCredential(c.credentialRef, 'zpet-local-only-fixture-key');
    p.aiSettingsStore.setDefaultChatModel({ configurationId: c.id, modelId });
    p.aiSettingsStore.setTitleTaskModel(null);
    await p.aiSettingsStore.flush();
    await report('configured');
    if (quick) {
      await tell('pet-quick-input', 'retry-draft', 'cross-stop');
      const cross = await turn(client, t => t.origin === 'pet-quick-input' && t.state === 'running', 'quick submission');
      await report('quick-retried-after-setup');
      await quick.destroy();
      await until(async () => !(await appWin('pet-quick-input')), 'quick was destroyed');
      await openChat({ focusTarget: { sessionId: cross.target.conversationId } });
      await tell('pet-chat', 'stop', { sessionId: cross.target.conversationId });
      await turn(client, t => t.target.attemptId === cross.target.attemptId && t.state === 'cancelled', 'cross stop');
      await report('cross-window-stop');
      await (await appWin('pet-chat')).destroy();
      await until(async () => !(await appWin('pet-chat')), 'chat destroyed');
    }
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
    const chatReply = async (reply, user, { keyboard = false, sessionId } = {}) => {
      observed = undefined;
      await tell('pet-chat', 'chat-reply', { reply, user, keyboard, sessionId });
      return until(() => observed?.reply === reply && observed, 'chat reply: ' + reply);
    };
    const skillExecutions = async () => (await (await fetch('/hosted-qa/skill-executions')).json()).count;
    const original = await chatReply(scriptConversation.question, scriptConversation.ask);
    const before = await skillExecutions();
    if (before !== 0) throw new Error('Unclear request executed the script');
    let questionAttempt;
    if (client) {
      questionAttempt = await turn(client, t => t.target.conversationId === original.sessionId
        && t.state === 'succeeded' && !t.projectionPending, 'question was saved');
      if (questionAttempt.worked || questionAttempt.hostRequestId || questionAttempt.hostRequest
        || !questionAttempt.reply?.includes(scriptConversation.question)) {
        throw new Error('Clarification did not complete as a plain chat turn');
      }
    }
    const otherSessionId = await newSession({ requireSwitch: true });
    if (otherSessionId === original.sessionId) throw new Error('Chat did not leave the original conversation');
    const waitingWindow = await appWin('pet-chat');
    if (standard) {
      await waitingWindow.close();
      await until(async () => !(await waitingWindow.isVisible()), 'standard chat window hidden');
      await openPetChatWindow({ focusTarget: { sessionId: original.sessionId } });
    } else {
      await waitingWindow.destroy();
      await until(async () => !(await appWin('pet-chat')), 'hosted chat destroyed');
      await openChat({ focusTarget: { sessionId: original.sessionId } });
    }
    await chatReply(scriptConversation.question, undefined, { sessionId: original.sessionId });
    await tell('pet-chat', 'viewport');
    await until(() => measuredQuestion, 'measured chat question');
    const continued = await chatReply(scriptConversation.finished, scriptConversation.scope, { keyboard: true, sessionId: original.sessionId });
    if (continued.sessionId !== original.sessionId) throw new Error('Reply went to another conversation');
    if (client) {
      await turn(client, t => t.target.conversationId === original.sessionId && t.target.attemptId !== questionAttempt.target.attemptId
        && t.state === 'succeeded' && t.worked && !t.projectionPending
        && t.reply?.includes(scriptConversation.finished), 'new attempt saved in the original conversation');
    }
    if (await skillExecutions() !== 1) throw new Error('Scoped script did not execute exactly once');
    await report('script-question-reopened', { before, sameConversation: true, rebuiltWindow: !standard, newAttempt: !standard });

    await chatReply(scriptConversation.changedQuestion, scriptConversation.change);
    if (await skillExecutions() !== 1) throw new Error('Changed scope executed before the answer');
    await chatReply(scriptConversation.declined, scriptConversation.decline);
    await report('script-scope-changed-and-declined', { after: await skillExecutions() });
    await chatReply(scriptConversation.specificFinished, scriptConversation.specific);
    await report('script-specific-direct', { after: await skillExecutions() });
    if (standard) {
      await report('complete');
      return;
    }
    const appSession = await newSession({ requireSwitch: true });
    await chatReply('Application tool returned the fixture connection.', 'app-tool', { sessionId: appSession });
    const aSession = await newSession({ requireSwitch: true });
    await tell('pet-chat', 'submit', 'background-a');
    const a = await turn(client, t => t.target.conversationId === aSession && t.origin === 'pet-chat' && t.state === 'running',
      'A active');
    const bSession = await newSession({ requireSwitch: true });
    await tell('pet-chat', 'submit', 'work-b');
    const b = await turn(client, t => t.target.conversationId === bSession && t.origin === 'pet-chat' && t.worked && t.state === 'running',
      'B working');
    await (await appWin('pet-chat')).destroy();
    await until(async () => !(await appWin('pet-chat')), 'chat destroyed before A release');
    await until(async () => { const p = await invoke('read_pet_presence_snapshot'); return p.mainWindowVisible && !p.chatWindowOpen; }, 'desktop restored');
    const main = getCurrentWindow();
    await main.show();
    const focus = await main.isFocused();
    await until(() => button('.pet-card--working'), 'desktop enters working pose');
    await release('background-a');
    const settledA = await turn(client, t => t.target.attemptId === a.target.attemptId && t.state === 'succeeded' && !t.projectionPending,
      'A complete');
    if (!settledA.desktopVisibleAtCompletion || !settledA.reply?.includes('end background-a')) {
      throw new Error('Background A did not save its final reply while the desktop was visible');
    }
    const bubble = await until(() => button('[data-pet-reply-bubble-open]')?.textContent?.includes('background-a'), 'A desktop bubble');
    const latestB = (await client.list(suite)).turns.find(t => t.target.attemptId === b.target.attemptId);
    await report('overlapping-poses-and-bubble', {
      bubble,
      worked: latestB?.worked,
      b: latestB?.state,
      focusUnchanged: focus === await main.isFocused(),
      workingPose: Boolean(button('.pet-card--working')),
    });
    await click('[data-pet-reply-bubble-close]');
    await new Promise(resolve => setTimeout(resolve, 1800));
    await report('dedup', { absent: !button('[data-pet-reply-bubble-open]') });
    quickMounted = false;
    const reverse = await openQuick();
    await until(() => quickMounted, 'rebuilt quick input listening');
    await tell('pet-quick-input', 'quick-stop');
    await turn(client, t => t.target.attemptId === b.target.attemptId && t.state === 'cancelled', 'B stopped from quick input');
    await until(() => !button('.pet-card--working'), 'desktop released B working pose');
    await report('reverse-cross-window-stop', { workingPoseReleased: true });
    await reverse.destroy();
    await report('complete');
  } catch (error) { report('error', { message: error instanceof Error ? error.message + '\n' + error.stack : String(error) }); }
}

const params = new URL(import.meta.url).searchParams;
void run(params.get('origin'), params.get('standard') === '1');
