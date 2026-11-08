import { invoke } from '@tauri-apps/api/core';
import { appLocalDataDir } from '@tauri-apps/api/path';
import { emit, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { mountPetChatApp, type PetChatAppController, type PetChatResponder } from '../chat/pet-chat-app';
import { createConversationTauriSqliteDriver, createConversationTauriSqliteStore } from '../chat/conversation-tauri-sqlite-store';
import { createMemoryConversationStore } from '../chat/conversation-memory-store';
import type { ConversationStore } from '../chat/conversation-store';
import { createDefaultPetBootstrapContext } from './default-pet-context';
import { bootstrapPetPreferences } from '../state/pet-preferences-bootstrap';
import type { PetChatCompanionStageSnapshot } from '../chat/pet-chat-companion-stage';

const EVENT = 'z-pet://e2e/chat-recovery-result';
const SESSION = 'recovery-partial';
const EMPTY = 'recovery-empty';
const PARTIAL = '已经保存的前半段回复。';
const COMPLETE = '重试后的完整回复。';
type Receipt = { operation: 'chat-recovery'; phase: string; ok: boolean; checks: string[]; error?: string };

async function until(check: () => boolean | Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('recovery acceptance timed out');
}
function button(root: HTMLElement, selector: string): HTMLButtonElement {
  const result = root.querySelector<HTMLButtonElement>(selector);
  if (!result || result.disabled) throw new Error(`recovery control unavailable: ${selector}`);
  return result;
}

async function stageSnapshot(): Promise<PetChatCompanionStageSnapshot | undefined> {
  const context = await createDefaultPetBootstrapContext();
  const preferences = await bootstrapPetPreferences({ installedAssetRegistry: context.installedAssetRegistry });
  if (preferences.status !== 'ready') return;
  const snapshot = preferences.service.getSnapshot();
  if (snapshot) return { appearance: context.appearance, preferences: snapshot, installedAssetRegistry: context.installedAssetRegistry };
}

async function runScenario(root: HTMLElement, store: ConversationStore, phase: 'seed' | 'reopen', stage?: PetChatCompanionStageSnapshot): Promise<string[]> {
  const checks: string[] = [];
  const calls: { turnId?: string; messageId?: string; messages: unknown }[] = [];
  const respond: PetChatResponder = async function* (input) {
    calls.push({ turnId: input.turnId, messageId: input.messageId, messages: input.messages });
    yield { type: 'chat-text-delta', conversationId: input.conversationId!, messageId: input.messageId!, turnId: input.turnId,
      delta: phase === 'seed' ? PARTIAL : calls.length === 1 ? '重试仍失败的部分回复。' : COMPLETE };
    if (phase === 'seed') {
      await new Promise<void>(resolve => input.signal!.addEventListener('abort', () => resolve(), { once: true }));
      yield { type: 'chat-text-delta', conversationId: input.conversationId!, messageId: input.messageId!, delta: '迟到内容' };
    } else {
      yield calls.length === 1
        ? { type: 'chat-failed', conversationId: input.conversationId!, messageId: input.messageId!, error: 'provider-unavailable', recoverable: true }
        : { type: 'chat-completed', conversationId: input.conversationId!, messageId: input.messageId! };
    }
  };
  let app: PetChatAppController | undefined;
  try {
    if (phase === 'seed') {
      await store.createSession({ id: SESSION, title: '中断恢复验收', suiteId: stage?.preferences.suiteLibrary.activeSuiteId ?? 'default-suite' });
      await store.setActiveSession({ sessionId: SESSION });
    }
    app = mountPetChatApp(root, { conversationStore: store, respond, companionStageSnapshot: stage,
      companionIdentity: { suiteId: stage?.preferences.suiteLibrary.activeSuiteId ?? 'default-suite' } });
    await until(() => root.querySelector('.pet-chat-shell')?.getAttribute('data-chat-history-load-status') === 'ready');
    if (phase === 'seed') {
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
      input.value = '请继续这段对话。'; input.dispatchEvent(new Event('input', { bubbles: true }));
      button(root, '[data-chat-send]').click();
      await until(async () => (await store.getSession({ sessionId: SESSION }))?.messages[1]?.content === PARTIAL);
      checks.push('visible-partial-saved-as-streaming');
      app.dispose();
      await until(async () => (await store.getSession({ sessionId: SESSION }))?.messages[1]?.metadata?.status === 'interrupted');
      checks.push('window-dispose-preserves-partial-and-interrupted');
      await store.createSession({ id: EMPTY, title: '空流恢复验收', suiteId: stage?.preferences.suiteLibrary.activeSuiteId ?? 'default-suite' });
      await store.appendMessage({ id: 'empty-user', sessionId: EMPTY, role: 'user', content: '还没收到文本的问题。' });
      await store.appendMessage({ id: 'empty-reply', sessionId: EMPTY, parentId: 'empty-user', role: 'assistant', content: '', includeInAiHistory: false, metadata: { status: 'streaming' } });
      await store.setActiveSession({ sessionId: SESSION });
      checks.push('unknown-terminal-empty-placeholder-saved');
    } else {
      const partialVisible = root.textContent?.includes(PARTIAL) === true;
      const interruptedVisible = root.textContent?.includes('本轮中断') === true;
      const stopVisible = Boolean(root.querySelector('[data-chat-stop]'));
      if (!partialVisible || !interruptedVisible || stopVisible) throw new Error(`saved interrupted reply did not recover: partial=${partialVisible}, interrupted=${interruptedVisible}, thinking=${stopVisible}`);
      checks.push('process-reopen-preserves-partial-without-thinking');
      const retry = button(root, '[data-chat-retry-message]'); retry.click(); retry.click();
      await until(() => calls.length === 1 && !root.querySelector('[data-chat-stop]'));
      if (!root.textContent?.includes(PARTIAL) || !root.textContent.includes('本轮失败')) throw new Error('failed retry lost the original partial');
      checks.push('duplicate-retry-blocked-and-failure-retained');
      button(root, '[data-chat-retry-message]').click();
      await until(async () => (await store.getSession({ sessionId: SESSION }))?.messages[3]?.metadata?.status === 'completed');
      const session = (await store.getSession({ sessionId: SESSION }))!;
      if (session.messages.length !== 4 || session.messages.filter(message => message.role === 'user').length !== 1
        || session.messages[3].content !== COMPLETE || new Set(calls.map(call => call.turnId)).size !== 2
        || calls[0].messageId !== calls[1].messageId || JSON.stringify(calls[0].messages) !== JSON.stringify(calls[1].messages)) throw new Error('retry identities or history differ');
      checks.push('success-appended-distinct-turns-single-user-identical-context');
      await app.locateMessage({ sessionId: EMPTY });
      await until(() => root.textContent?.includes('本轮中断') === true);
      if (root.querySelector('[data-chat-stop]') || !root.querySelector('[data-chat-retry-message]')) throw new Error('empty interruption is not actionable');
      checks.push('unknown-empty-reply-recovers-as-actionable-interruption');
    }
    return checks;
  } finally { app?.dispose(); }
}

/** Synthetic QA reuses the production chat renderer and controller. */
export async function runBrowserChatRecovery(root: HTMLElement): Promise<string[]> {
  const store = createMemoryConversationStore();
  const stage = await stageSnapshot();
  const seeded = await runScenario(root, store, 'seed', stage);
  return [...seeded, ...await runScenario(root, store, 'reopen', stage)];
}

export async function runChatRecoveryE2e(root: HTMLElement, phase: 'seed' | 'reopen'): Promise<void> {
  const profile = (await appLocalDataDir()).replace(/\\/g, '/');
  if (!/com\.qzq\.zpet\.recovery-[^/]+\/?$/.test(profile)) throw new Error('recovery QA requires a unique isolated profile');
  if (getCurrentWindow().label === 'main') {
    let unlisten: (() => void) | undefined;
    let chat: WebviewWindow | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let receipt: Receipt;
    try {
      const result = new Promise<Receipt>((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('recovery WebView did not report')), 45_000);
        void listen<Receipt>(EVENT, event => resolve(event.payload)).then(stop => { unlisten = stop; });
      });
      // Install the listener before the new WebView can report.
      await until(() => Boolean(unlisten));
      chat = new WebviewWindow('pet-chat', { url: `index.html?view=e2e-ai-persistence&action=chat-recovery-${phase}`, title: 'Z-Pet recovery QA', width: 820, height: 620, visible: true });
      receipt = await result;
    } catch { receipt = { operation: 'chat-recovery', phase, ok: false, checks: [], error: 'webview-acceptance-failed' }; }
    finally { clearTimeout(timer); unlisten?.(); await chat?.close().catch(() => {}); }
    await invoke('e2e_report_result', { payload: JSON.stringify(receipt) });
    return;
  }
  let receipt: Receipt;
  try {
    const driver = createConversationTauriSqliteDriver(); await driver.initialize();
    const checks = await runScenario(root, createConversationTauriSqliteStore(driver), phase, await stageSnapshot());
    receipt = { operation: 'chat-recovery', phase, ok: true, checks };
  } catch (error) {
    receipt = { operation: 'chat-recovery', phase, ok: false, checks: [], error: error instanceof Error ? error.message : 'recovery-acceptance-failed' };
  }
  await emit(EVENT, receipt);
}
