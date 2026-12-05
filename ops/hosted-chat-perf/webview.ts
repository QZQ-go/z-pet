/**
 * Injected driver for the hosted-chat performance harness
 * (`ops/hosted-chat-perf/run.mjs`). The runner serves this file through the
 * Vite dev server of the measured tree via a `/@fs/` URL, so the `/src/*`
 * imports below always resolve against the tree under measurement. The driver
 * only uses modules, DOM attributes and Tauri APIs that exist in both the
 * hosted-turn tree and the pre-switch window-path tree.
 *
 * Layers:
 * - UI-level timings run here (performance.now() from send click to the first
 *   non-empty assistant text in the transcript).
 * - Process-level samples (RSS, worker exit) are requested from the runner via
 *   the `/perf/cmd` ticket endpoints; the runner owns `ps`/`Get-CimInstance`.
 */
import { WebviewWindow, getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { emitTo, listen } from '@tauri-apps/api/event';
import { getDefaultAiPersistenceBootstrap } from '/src/ai/ai-persistence-bootstrap';
import { openPetChatWindow } from '/src/shell/pet-chat-window';

const label = getCurrentWebviewWindow().label;
const targetElement = (document.querySelector('#app') as Element | null) ?? document.body;

const suite = 'default-suite';
const composerSelector = '[data-chat-input]';
const sendSelector = '[data-chat-send]';
const stopSelector = '[data-chat-stop]';
const messagesSelector = '[data-chat-messages]';
const petMessageSelector = '[data-chat-message="pet"]';
const newConversationSelector = '[data-chat-titlebar-new-session]';
const historyTabSelector = '#pet-chat-rail-tab-history';
const sessionRowSelector = (id: string) => `[data-chat-session-row][data-chat-session-id="${id}"]`;

const button = (selector: string) => document.querySelector(selector) as HTMLElement | null;
const chatSessionId = () => button(messagesSelector)?.dataset.conversationId;
const sendEnabled = () => {
  const send = document.querySelector<HTMLButtonElement>(sendSelector);
  return Boolean(send && !send.disabled);
};
/** The composer exists and accepts text; the send button only enables after typing. */
const composerUsable = () => {
  const input = document.querySelector<HTMLTextAreaElement>(composerSelector);
  return Boolean(input && !input.readOnly && !input.disabled);
};
const petTexts = () => Array.from(document.querySelectorAll(petMessageSelector))
  .map((element) => element.textContent ?? '');
const lastPetText = () => {
  const elements = document.querySelectorAll(petMessageSelector);
  return elements.length ? elements[elements.length - 1].textContent ?? '' : '';
};
const transcriptText = () => button(messagesSelector)?.textContent ?? '';

function report(id: string, data: Record<string, unknown> = {}) {
  return fetch('/perf/report', { method: 'POST', mode: 'no-cors', body: JSON.stringify({ id, label, ...data }) });
}

async function command(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const started = await fetch('/perf/cmd', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
  });
  if (!started.ok) throw new Error('cmd endpoint rejected: ' + started.status);
  const { ticket } = (await started.json()) as { ticket: string };
  for (;;) {
    await sleep(250);
    const state = await (await fetch('/perf/cmd/status?ticket=' + encodeURIComponent(ticket))).json() as {
      done: boolean; error?: string; result?: Record<string, unknown>;
    };
    if (!state.done) continue;
    if (state.error) throw new Error('cmd failed: ' + state.error);
    return state.result ?? {};
  }
}

function sleep(ms: number) { return new Promise((resolve) => setTimeout(resolve, ms)); }

async function until<T>(fn: () => T | undefined | null, message: string, ms = 30000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > end) throw new Error('timeout: ' + message);
    await sleep(20);
  }
}

async function click(selector: string, predicate: (element: HTMLElement) => boolean = () => true) {
  const element = await until(() => {
    const el = button(selector);
    const disabled = el instanceof HTMLButtonElement || el instanceof HTMLInputElement
      ? Boolean(el.disabled) : Boolean((el as HTMLTextAreaElement | null)?.readOnly);
    return el && !disabled && predicate(el) && el;
  }, 'clickable ' + selector);
  element.click();
  return element;
}

async function typeInto(selector: string, value: string) {
  const element = await until(() => targetElement.querySelector<HTMLTextAreaElement>(selector), 'input ' + selector);
  element.value = value;
  element.dispatchEvent(new Event('input', { bubbles: true }));
  return element;
}

/** The fixture reply markers for one driver turn (mirror of lib.mjs fixtureReplyPlan). */
function replyMarkers(turn: string) {
  return { first: `【${turn}·1】`, done: `【${turn}·完】` };
}

/** Resolves with performance.now() − clickTs once an assistant message shows `marker`. */
function waitForAssistantText(marker: string, clickTs: number, timeoutMs = 30000): Promise<number> {
  const hit = () => petTexts().some((text) => text.includes(marker));
  if (hit()) return Promise.resolve(performance.now() - clickTs);
  return new Promise((resolve, reject) => {
    const observer = new MutationObserver(() => {
      if (!hit()) return;
      observer.disconnect();
      clearTimeout(timer);
      resolve(performance.now() - clickTs);
    });
    const timer = setTimeout(() => {
      observer.disconnect();
      reject(new Error('assistant text timeout: ' + marker + ' tail=' + lastPetText().slice(-80)));
    }, timeoutMs);
    observer.observe(document, { childList: true, subtree: true, characterData: true });
  });
}

/** Both chat paths mark the shell while stored conversations are still being read. The window-path composer
 *  drops a send that arrives before the read settles, so nothing is sent until then; the wait lies outside
 *  the timed region, which starts at the send click. */
async function historySettled(): Promise<void> {
  await until(() => (document.querySelector('.pet-chat-shell')?.getAttribute('data-chat-history-load-status') === 'loading'
    ? undefined : true), 'stored conversations were not read', 60000);
}

async function sendText(text: string): Promise<number> {
  await historySettled();
  await typeInto(composerSelector, text);
  await until(() => (sendEnabled() ? true : undefined), 'send enabled for ' + text, 30000);
  const clickTs = performance.now();
  await click(sendSelector);
  return clickTs;
}

/** One paced fixture turn: send, first streamed text latency, settle to completion. */
async function chatTurn(turn: string, { completionTimeoutMs = 90000 } = {}) {
  const clickTs = await sendText(turn);
  const markers = replyMarkers(turn);
  const ttft = await waitForAssistantText(markers.first, clickTs);
  await until(() => (!button(stopSelector) && transcriptText().includes(markers.done) ? true : undefined),
    'turn complete: ' + turn, completionTimeoutMs);
  return { ttft };
}

async function newConversation(): Promise<string> {
  const previous = chatSessionId();
  await click(newConversationSelector);
  return until(() => {
    const id = chatSessionId();
    const empty = id && id !== previous && !button(stopSelector)
      && document.querySelector(petMessageSelector) === null
      && document.querySelector('[data-chat-message="user"]') === null;
    return empty ? id : undefined;
  }, 'new empty conversation', 30000) as Promise<string>;
}

async function switchConversation(id: string) {
  const visible = () => {
    const row = document.querySelector<HTMLButtonElement>(sessionRowSelector(id));
    return Boolean(row && row.offsetParent !== null);
  };
  if (!visible()) {
    const tab = button(historyTabSelector);
    if (tab) tab.click();
    await until(visible, 'session row visible after history tab: ' + id, 15000);
  }
  const row = await until(() => document.querySelector<HTMLButtonElement>(sessionRowSelector(id)) ?? undefined,
    'session row: ' + id, 15000);
  row.click();
  await until(() => (chatSessionId() === id ? true : undefined), 'active conversation ' + id, 30000);
}

let chatMounts = 0;
let phase1Started = false;

async function runChatWindow(params: URLSearchParams) {
  const actions = async (data: { action: string; [key: string]: unknown }) => {
    try {
      if (data.action === 'chat-mounted') {
        chatMounts += 1;
        return;
      }
      if (data.action === 'long-built') {
        // The runner exposes this to the main window's orchestrator polling.
        await report('long-built', { sessionId: data.sessionId, doneMarker: data.doneMarker });
        return;
      }
      if (data.action === 'run-first-turn-latency') {
        if (phase1Started) return;
        phase1Started = true;
        const samples = Number(data.samples ?? 5);
        // 1a: the very first turn of the brand-new conversation right after app start.
        await until(() => (composerUsable() && !button(stopSelector) ? true : undefined), 'composer usable after open', 60000);
        const cold = await chatTurn('t0a');
        await report('measure', { scenario: 'ttft-cold-first-turn', round: 0, ms: cold.ttft, conversationId: chatSessionId() });
        const warm0 = await chatTurn('t0b');
        await report('measure', { scenario: 'ttft-warm-second-turn', round: 0, ms: warm0.ttft, conversationId: chatSessionId() });
        for (let round = 1; round < samples; round += 1) {
          const freshId = await newConversation();
          const fresh = await chatTurn(`t${round}a`);
          await report('measure', { scenario: 'ttft-new-conversation', round, ms: fresh.ttft, conversationId: freshId });
          const warm = await chatTurn(`t${round}b`);
          await report('measure', { scenario: 'ttft-warm-second-turn', round, ms: warm.ttft, conversationId: freshId });
        }
        await report('phase-done', { phase: 'first-turn-latency' });
        await tell('main', { action: 'phase-done', phase: 'first-turn-latency' });
      } else if (data.action === 'run-long-conversation') {
        const turns = Number(data.turns ?? 40);
        const sessionId = await newConversation();
        const ttfts: number[] = [];
        let lastTurn = '';
        let t0 = 0;
        for (let index = 1; index <= turns; index += 1) {
          lastTurn = `L${index}`;
          const result = await chatTurn(lastTurn);
          ttfts.push(Math.round(result.ttft * 100) / 100);
        }
        t0 = Date.now();
        await report('last-turn-complete', { sessionId, turn: lastTurn, t0 });
        await report('long-ttfts', { sessionId, ttfts });
        // Metric 3: the runner watches this turn's worker exit; the watch began
        // fixture-side when the stream completed, so the result is race-free.
        const exit = await command({ cmd: 'poll-worker-exit', turn: lastTurn, sinceEpochMs: t0 });
        await report('worker-exit', { sessionId, turn: lastTurn, ...exit });
        await tell('main', { action: 'long-built', sessionId, doneMarker: replyMarkers(lastTurn).done });
      } else if (data.action === 'reopen-ready') {
        const sessionId = String(data.sessionId);
        const marker = String(data.marker);
        const tOpen = Number(data.tOpen);
        await until(() => (chatSessionId() === sessionId ? true : undefined), 'reopened conversation active', 60000);
        await until(() => (!button(stopSelector) && lastPetText().includes(marker) && composerUsable() ? true : undefined),
          'reopened transcript ready: last assistant text visible and composer usable', 120000);
        const readyMs = Date.now() - tOpen;
        await report('measure', {
          scenario: 'reopen-transcript-ready', ms: readyMs, note: 'Date.now() across windows; open call to ready',
        });
        const follow = await chatTurn('LF');
        await report('measure', { scenario: 'ttft-after-reopen', ms: follow.ttft });
        await report('phase-done', { phase: 'reopen' });
        await tell('main', { action: 'phase-done', phase: 'reopen' });
      } else if (data.action === 'run-memory-levels') {
        const count = Number(data.count ?? 4);
        await until(() => (!button(stopSelector) && composerUsable() ? true : undefined), 'idle composer before memory levels', 60000);
        await command({ cmd: 'sample-memory', point: 'mem-idle' });
        const held: string[] = [];
        for (let index = 1; index <= count; index += 1) {
          await newConversation();
          const turn = `hold-${index}`;
          await sendText(turn);
          held.push(turn);
          const markers = replyMarkers(turn);
          await until(() => ((button(stopSelector) !== null || transcriptText().includes(markers.first)) ? true : undefined),
            'held turn started: ' + turn, 90000);
          await command({ cmd: 'sample-memory', point: `mem-${index}-streaming`, wantHolds: index, wantWorkers: index });
          await report('held-level', { level: index });
        }
        for (const turn of held) void fetch('/perf/release?turn=' + encodeURIComponent(turn), { mode: 'no-cors' });
        const reclaim = await command({ cmd: 'sample-memory', point: 'mem-after-reclaim', wantHolds: 0, wantWorkers: 0 });
        await report('memory-done', { points: reclaim.points ?? 0 });
        await report('phase-done', { phase: 'memory' });
        await tell('main', { action: 'phase-done', phase: 'memory' });
      } else if (data.action === 'ping') {
        await report('ping', { note: 'chat window responsive' });
      }
    } catch (error) {
      const probe = {
        session: chatSessionId(),
        composerUsable: composerUsable(),
        sendDisabled: (document.querySelector<HTMLButtonElement>(sendSelector))?.disabled ?? null,
        historyLoadStatus: document.querySelector('.pet-chat-shell')?.getAttribute('data-chat-history-load-status') ?? null,
        draftLength: document.querySelector<HTMLTextAreaElement>(composerSelector)?.value.length ?? null,
        stopVisible: Boolean(button(stopSelector)),
        notice: document.querySelector('.pet-chat-history-notice')?.textContent ?? null,
        alert: document.querySelector('[role="alert"]')?.textContent?.slice(0, 160) ?? null,
        transcriptTail: transcriptText().slice(-120),
        windows: label,
      };
      await report('error', { where: 'chat-action:' + data.action, message: String(error), probe: JSON.stringify(probe) });
    }
  };
  await listen('zpet-perf', async ({ payload }) => { await actions(payload as { action: string } & Record<string, unknown>); },
    { target: { kind: 'WebviewWindow', label } });
  if (label !== 'main') {
    await report('window-ready', {});
    if (label === 'pet-chat') void tell('main', { action: 'chat-mounted' });
    return;
  }
  await runMainWindow(params);
}

function tell(targetWindow: string, payload: Record<string, unknown>) {
  return emitTo(targetWindow, 'zpet-perf', payload as unknown as Record<string, unknown>);
}

const windowByLabel = (name: string) => WebviewWindow.getByLabel(name);

async function destroyChatWindow() {
  const chat = await until(async () => await windowByLabel('pet-chat'), 'chat window handle', 10000) as WebviewWindow;
  await chat.destroy();
  await until(async () => (!(await windowByLabel('pet-chat')) ? true : undefined), 'chat window destroyed', 20000);
}

async function runMainWindow(params: URLSearchParams) {
  try {
    const bootstrap = getDefaultAiPersistenceBootstrap();
    const settled = await bootstrap.whenSettled();
    if (settled.status !== 'ready') throw new Error('settings unavailable: ' + String(settled.status));
    const modelId = 'perf-fixture';
    const configuration = settled.aiSettingsStore.saveConfiguration({
      providerId: 'openai-compatible', servicePresetId: 'custom-openai-compatible', serviceName: 'Perf Fixture',
      modelId, apiFormat: 'openai-chat-completions', baseURL: `${String(params.get('origin'))}/v1`, authPolicy: 'required',
      modelIds: [modelId], models: [{ id: modelId, added: true, enabled: true, source: 'manual', supportsToolCalls: true, supportsVision: false }],
    } as Parameters<typeof settled.aiSettingsStore.saveConfiguration>[0]);
    await settled.aiCredentialStore.setCredential(configuration.credentialRef, 'zpet-local-only-perf-key');
    settled.aiSettingsStore.setDefaultChatModel({ configurationId: configuration.id, modelId });
    settled.aiSettingsStore.setTitleTaskModel(null);
    await settled.aiSettingsStore.flush();
    await report('configured', {});

    const openChat = async (options: Parameters<typeof openPetChatWindow>[0] = {}) => {
      const previousMounts = chatMounts;
      await openPetChatWindow(options);
      await until(() => (chatMounts > previousMounts ? true : undefined), 'new chat WebView mounted', 60000);
    };
    await openChat();
    await report('chat-open', {});

    await tell('pet-chat', { action: 'run-first-turn-latency', samples: Number(params.get('samples') ?? 5) });
    await until(async () => {
      // Phase completion is observed through the runner receipts; poll the
      // runner for the phase flag so the main window stays the orchestrator.
      const state = await (await fetch('/perf/phase?name=first-turn-latency')).json() as { done: boolean };
      return state.done ? true : undefined;
    }, 'first-turn-latency phase done', 600000);

    // Long conversation: build, watch worker exit, destroy and reopen.
    await tell('pet-chat', { action: 'run-long-conversation', turns: Number(params.get('turns') ?? 40) });
    const longState = await until(async () => {
      const state = await (await fetch('/perf/long-state')).json() as { sessionId?: string; doneMarker?: string };
      return state.sessionId ? state : undefined;
    }, 'long conversation built', 1200000);
    await destroyChatWindow();
    const workerState = await command({ cmd: 'worker-state' });
    await report('worker-state-after-destroy', workerState);
    const tOpen = Date.now();
    await openChat({ focusTarget: { sessionId: longState.sessionId } });
    await tell('pet-chat', { action: 'reopen-ready', sessionId: longState.sessionId, marker: longState.doneMarker, tOpen });
    await until(async () => ((await (await fetch('/perf/phase?name=reopen')).json()) as { done: boolean }).done
      ? true : undefined, 'reopen phase done', 300000);

    await tell('pet-chat', { action: 'run-memory-levels', count: Number(params.get('levels') ?? 4) });
    await until(async () => ((await (await fetch('/perf/phase?name=memory')).json()) as { done: boolean }).done
      ? true : undefined, 'memory phase done', 600000);
    await report('complete', {});
  } catch (error) {
    await report('error', { where: 'main', message: String(error) });
  }
}

const params = new URL(import.meta.url).searchParams;
void runChatWindow(params).catch(async (error) => {
  await report('error', { where: 'driver', message: String(error) });
});
