import { WebviewWindow, getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { invoke } from '@tauri-apps/api/core';
import { LogicalSize } from '@tauri-apps/api/dpi';
import { emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getDefaultAiPersistenceBootstrap } from '/src/ai/ai-persistence-bootstrap';
import { openPetChatWindow } from '/src/shell/pet-chat-window';
import { getHostedChatClient } from '/src/chat/hosted-chat';

const label = getCurrentWebviewWindow().label;
const target = document.querySelector('#app')!;

const suite = 'default-suite';
let origin;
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
async function click(selector) {
  const el = await until(() => {
    const btn = button(selector);
    return btn && !btn.disabled && btn;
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
async function turn(client, condition, message) {
  return until(async () => (await client.list(suite)).turns.find(condition), message);
}
const release = (id) => fetch('/hosted-qa/release?turn=' + id, { mode: 'no-cors' });
const appWin = (name) => WebviewWindow.getByLabel(name);
async function run(fixtureOrigin) {
  if (!('__TAURI_INTERNALS__' in window)) return;
  origin = fixtureOrigin;
  let quickMounted = false;
  let setupOffered = false;
  await listen('hosted-e2e', async ({ payload: data }) => {
    try {
      if (data.action === 'quick-mounted') {
        quickMounted = true;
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
        const quick = label === 'pet-quick-input';
        await type(quick ? '[data-quick-input-text]' : '[data-chat-input]', data.text);
        await click(quick ? '[data-quick-input-new]' : '[data-chat-send]');
        await new Promise(resolve => setTimeout(resolve, 750));
        report('submitted', { text: data.text, status: button('[data-quick-input-status]')?.textContent });
      } else if (data.action === 'quick-stop') {
        await click('[data-quick-input-status] [data-quick-input-action]:last-child');
        report('quick-clicked-stop');
      } else if (data.action === 'viewport') {
        const win = getCurrentWindow();
        await win.setMinSize(new LogicalSize(500, 400));
        await win.setMaxSize(new LogicalSize(1200, 900));
        for (const [width, height] of [[1100, 760], [820, 620], [560, 420]]) {
          await win.setSize(new LogicalSize(width, height));
          await new Promise(resolve => setTimeout(resolve, 300));
          report('viewport', { width: innerWidth, height: innerHeight, dpr: devicePixelRatio, scrollWidth: document.documentElement.scrollWidth,
            messagesClientWidth: button('.pet-chat-messages')?.clientWidth, messagesScrollWidth: button('.pet-chat-messages')?.scrollWidth });
        }
      } else if (data.action === 'stop') {
        await until(() => target.textContent.includes(data.text), 'streaming transcript in rebuilt window');
        await click('[data-chat-stop]');
        report('clicked-stop');
      } else if (data.action === 'approve') {
        await click('[data-assistant-approve]');
        report('clicked-approve');
      } else if (data.action === 'new') {
        await click('[data-chat-titlebar-new-session]');
        report('clicked-new');
      }
    } catch (error) { report('error', { message: String(error) }); }
  }, { target: { kind: 'WebviewWindow', label } });
  if (label !== 'main') {
    report('real-window-mounted');
    if (label === 'pet-quick-input') await tell('main', 'quick-mounted');
    return;
  }
  try {
    const client = await getHostedChatClient();
    if (!client) throw new Error('hosted-disabled');
    const p = await getDefaultAiPersistenceBootstrap().whenSettled();
    if (p.status !== 'ready') throw new Error('settings unavailable');
    const quick = await openQuick();
    await until(() => quickMounted, 'quick input listening');
    await tell('pet-quick-input', 'try-before-setup', 'cross-stop');
    await until(() => setupOffered, 'quick input blocked before the first model is saved');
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
    await tell('pet-quick-input', 'retry-draft', 'cross-stop');
    const cross = await turn(client, t => t.origin === 'pet-quick-input' && t.state === 'running', 'quick submission');
    await report('quick-retried-after-setup');
    await quick.destroy();
    await until(async () => !(await appWin('pet-quick-input')), 'quick was destroyed');
    report('quick-destroyed', { active: cross.state });
    await openPetChatWindow({ focusTarget: { sessionId: cross.target.conversationId } });
    await new Promise(resolve => setTimeout(resolve, 1600));
    await tell('pet-chat', 'stop', 'begin cross-stop');
    await turn(client, t => t.target.attemptId === cross.target.attemptId && t.state === 'cancelled', 'cross stop');
    report('cross-window-stop');
    await (await appWin('pet-chat')).destroy();
    await until(async () => !(await appWin('pet-chat')), 'chat destroyed');
    await openPetChatWindow();
    await new Promise(resolve => setTimeout(resolve, 1600));
    await tell('pet-chat', 'submit', 'approval');
    const waiting = await turn(client, t => t.origin === 'pet-chat' && t.state === 'running', 'native approval running');
    await new Promise(resolve => setTimeout(resolve, 1500));
    await (await appWin('pet-chat')).destroy();
    await until(async () => !(await appWin('pet-chat')), 'approval chat destroyed');
    await openPetChatWindow({ focusTarget: { sessionId: waiting.target.conversationId } });
    await new Promise(resolve => setTimeout(resolve, 1600));
    await tell('pet-chat', 'approve');
    await turn(client, t => t.target.attemptId === waiting.target.attemptId && t.state === 'succeeded', 'approval finished');
    report('approval-recovered');
    await tell('pet-chat', 'viewport');
    await new Promise(resolve => setTimeout(resolve, 1400));
    await tell('pet-chat', 'new');
    await new Promise(resolve => setTimeout(resolve, 400));
    await tell('pet-chat', 'submit', 'app-tool');
    await turn(client, t => t.target.attemptId !== waiting.target.attemptId && t.state === 'succeeded' && t.worked, 'app tool settled');
    report('app-tool-receipt');
    await tell('pet-chat', 'new');
    await new Promise(resolve => setTimeout(resolve, 400));
    await tell('pet-chat', 'submit', 'background-a');
    const a = await turn(client, t => t.origin === 'pet-chat' && t.state === 'running', 'A active');
    await tell('pet-chat', 'new');
    await new Promise(resolve => setTimeout(resolve, 400));
    await tell('pet-chat', 'submit', 'work-b');
    const b = await turn(client, t => t.target.conversationId !== a.target.conversationId && t.worked && t.state === 'running', 'B working');
    await (await appWin('pet-chat')).destroy();
    await until(async () => !(await appWin('pet-chat')), 'chat destroyed before A release');
    await until(async () => { const p = await invoke('read_pet_presence_snapshot'); return p.mainWindowVisible && !p.chatWindowOpen; }, 'desktop restored');
    const main = getCurrentWindow();
    await main.show();
    const focus = await main.isFocused();
    await until(() => button('.pet-card--working'), 'desktop enters working pose');
    await release('background-a');
    const settledA = await turn(client, t => t.target.attemptId === a.target.attemptId && t.state === 'succeeded', 'A complete');
    report('a-settled', { desktopVisible: settledA.desktopVisibleAtCompletion, confirmedReply: Boolean(settledA.reply) });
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
    report('dedup', { absent: !button('[data-pet-reply-bubble-open]') });
    quickMounted = false;
    const reverse = await openQuick();
    await until(() => quickMounted, 'rebuilt quick input listening');
    await tell('pet-quick-input', 'quick-stop');
    await turn(client, t => t.target.attemptId === b.target.attemptId && t.state === 'cancelled', 'B stopped from quick input');
    report('reverse-cross-window-stop');
    await reverse.destroy();
    await report('complete');
  } catch (error) { report('error', { message: error instanceof Error ? error.message + '\n' + error.stack : String(error) }); }
}

void run(new URL(import.meta.url).searchParams.get('origin'));
