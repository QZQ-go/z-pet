import { invoke } from '@tauri-apps/api/core';
import { appLocalDataDir } from '@tauri-apps/api/path';
import { emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { createTauriCompanionMemoryClient } from '../assistant/companion-memory';
import type { AssistantSnapshot } from '../assistant/assistant-client';
import { createConversationTauriSqliteDriver } from '../chat/conversation-tauri-sqlite-store';
import { bootstrapPetPreferences } from '../state/pet-preferences-bootstrap';
import { createDefaultPetBootstrapContext } from './default-pet-context';
import { MEMORY_ACCEPTANCE_FACTS } from './e2e-companion-memory-chat';
import { validatePiLiveProfile } from './e2e-pi-live-view';

const EVENT = 'z-pet://e2e/companion-memory-quick';
type Receipt = { ok: boolean; checks: { id: string; ok: boolean }[]; facts?: Record<string, unknown>; error?: string };

/** Verifies that a production quick-input turn can read and write companion memory. */
export async function observeCompanionMemoryQuickInput(root: HTMLElement): Promise<void> {
  const checks: Receipt['checks'] = [];
  let receipt: Receipt = { ok: false, checks };
  let unmount: (() => void) | undefined;
  const check = (id: string, ok: boolean) => { checks.push({ id, ok }); if (!ok) throw new Error(id); };
  try {
    validatePiLiveProfile(await appLocalDataDir());
    if (getCurrentWindow().label !== 'pet-quick-input') throw new Error('quick-input-window-required');
    const context = await createDefaultPetBootstrapContext();
    const preferences = await bootstrapPetPreferences({ installedAssetRegistry: context.installedAssetRegistry });
    if (preferences.status !== 'ready') throw new Error('quick-input-preferences-unavailable');
    unmount = () => preferences.service.unmount();
    const suiteId = preferences.service.getSnapshot()?.suiteLibrary.activeSuiteId;
    if (!suiteId) throw new Error('quick-input-suite-unavailable');
    const memory = createTauriCompanionMemoryClient();
    const before = await memory.read({ suiteId });
    const newFact = `合成Q0130-风铃-${before.revision}`;
    const text = `先根据本轮提供的私人记忆，输出我的合成茶偏好代号。再用记忆工具添加一个新的长期代号“${newFact}”，并保留已有的茶偏好。完成后简短回复。`;
    const input = root.querySelector<HTMLTextAreaElement>('[data-quick-input-text]');
    const submit = root.querySelector<HTMLButtonElement>('[data-quick-input-submit]');
    if (!input || !submit) throw new Error('quick-input-composer-unavailable');
    input.value = text; input.dispatchEvent(new Event('input', { bubbles: true }));
    const composerDeadline = Date.now() + 15_000;
    while (submit.disabled && Date.now() < composerDeadline) await new Promise<void>((resolve) => setTimeout(resolve, 80));
    if (submit.disabled) throw new Error('quick-input-composer-unavailable');
    submit.click();
    const driver = createConversationTauriSqliteDriver(); await driver.initialize();
    const deadline = Date.now() + 150_000;
    let found: { sessionId: string; userId: string; status?: string; answer: string } | undefined;
    while (Date.now() < deadline) {
      const activeId = await driver.getActiveSessionId();
      const session = activeId ? await driver.getSession({ sessionId: activeId }) : undefined;
      const user = session?.messages.find((message) => message.role === 'user' && message.content === text);
      const reply = user && session?.messages.find((message) => message.role === 'assistant' && message.parentId === user.id);
      if (session && user && reply && ['completed', 'failed', 'cancelled', 'interrupted'].includes(reply.metadata?.status ?? '')) {
        found = { sessionId: session.id, userId: user.id, status: reply.metadata?.status, answer: reply.content };
        break;
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 80));
    }
    check('memory:quick-input-real-turn-completed', found?.status === 'completed');
    check('memory:quick-input-reads-injected-current-fact', found?.answer.includes(MEMORY_ACCEPTANCE_FACTS.corrected) === true);
    const after = await memory.read({ suiteId });
    check('memory:quick-input-persists-new-fact', after.revision > before.revision && after.content.includes(newFact)
      && after.content.includes(MEMORY_ACCEPTANCE_FACTS.corrected));
    const audit = await invoke<AssistantSnapshot>('assistant_snapshot', { suiteId });
    const task = audit.tasks.find((entry) => entry.conversationId === found?.sessionId && entry.messageId === found?.userId);
    check('memory:quick-input-has-native-task', Boolean(task));
    check('memory:quick-input-has-successful-write-receipt', task?.operations.some((operation) => operation.tool === 'memory'
      && operation.ok && ['add', 'patch'].includes(operation.summary?.memoryOperation ?? '')) === true);
    receipt = { ok: true, checks, facts: { realQuickRequests: 1, quickInputMemoryRevision: after.revision } };
  } catch (error) {
    receipt.error = error instanceof Error && /^[a-z0-9:-]+$/.test(error.message) ? error.message : 'quick-input-observer-failed';
  } finally { unmount?.(); await emitTo('main', EVENT, receipt); }
}

/** Keep the quick-input receipt separate so a successful seven-turn chat can be reused. */
export async function verifyCompanionMemoryQuickInput(): Promise<Receipt> {
  let quick: WebviewWindow | undefined;
  let unlisten: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    let accept: (receipt: Receipt) => void = () => undefined;
    const result = new Promise<Receipt>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Pi live quick input receipt timed out')), 180_000);
      accept = resolve;
    });
    unlisten = await listen<Receipt>(EVENT, (event) => accept(event.payload));
    quick = new WebviewWindow('pet-quick-input', { url: 'index.html?view=quick-input&memoryQuickE2e=1',
      title: 'Z-Pet memory quick input acceptance', width: 540, height: 210, visible: true });
    return await result;
  } finally { clearTimeout(timer); unlisten?.(); await quick?.close().catch(() => undefined); }
}
