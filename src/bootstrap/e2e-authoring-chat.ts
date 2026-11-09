import { appLocalDataDir } from '@tauri-apps/api/path';
import { emitTo } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import type { PetChatAppController } from '../chat/pet-chat-app';
import { createConversationTauriSqliteDriver } from '../chat/conversation-tauri-sqlite-store';
import type { ConversationSession } from '../chat/conversation-store';

type Check = { id: string; ok: boolean; expected?: unknown; actual?: unknown };
type Snapshot = { suiteId: string; workspacePath: string; tasks: Array<{ status: string; approval?: { operation: string }; operations: Array<{ tool: string; ok: boolean; code: string }> }> };
const MESSAGE = 'ZP0158 authoring acceptance';
const REPLY = '制作与安装已完成，原桌宠继续工作。';
const NEW_MESSAGE = 'ZP0158 new pet external authoring';
const NEW_REPLY = '新桌宠已用授权外部图片制作并安装独立套组。';
const GENERATED_MESSAGE = 'ZP0158 generated package install';
const GENERATED_REPLY = '真实生成的新版本已安装，等待单独激活。';
const RESULT = 'z-pet://e2e/pi-images-result';

async function until<T>(label: string, read: () => T | Promise<T>, ready: (value: T) => boolean): Promise<T> {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const value = await read();
    if (ready(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
  throw new Error(`timeout:${label}`);
}

/** Production chat DOM, native tool broker and real main-window installer. */
export async function mountAuthoringChatE2eObserver(root: HTMLElement, controller: PetChatAppController | undefined): Promise<void> {
  const checks: Check[] = [];
  const add = (id: string, ok: boolean) => checks.push({ id, ok });
  let readSession: (() => Promise<ConversationSession | undefined>) | undefined;
  let diagnosticSuite: string | undefined;
  try {
    if (!controller || !/com\.qzq\.zpet\.pi-responses-images-[A-Za-z0-9-]+\/?$/.test((await appLocalDataDir()).replace(/\\/g, '/'))) throw new Error('isolated-profile-required');
    const driver = createConversationTauriSqliteDriver(); await driver.initialize();
    const read = async (): Promise<ConversationSession | undefined> => {
      const id = await driver.getActiveSessionId(); return id ? driver.getSession({ sessionId: id }) : undefined;
    };
    readSession = read;
    let session = await until('session', read, (value) => Boolean(value?.modelSelection));
    if (!session) throw new Error('session-missing');
    const suiteId = session.suiteId ?? 'default-suite';
    const action = new URL(window.location.href).searchParams.get('action');
    const newPet = action?.endsWith('-new-pet') === true;
    if (action?.endsWith('-generated')) {
      const next = root.querySelector<HTMLButtonElement>('[data-chat-titlebar-new-session], [data-chat-new-session]');
      if (!next) throw new Error('generated-new-session-control-missing');
      const prior = session.id;
      next.click();
      session = await until('generated-session', read, (value) => Boolean(value?.modelSelection && value.id !== prior));
      if (!session) throw new Error('generated-session-missing');
    }
    if (newPet) {
      // Switching suites may already open that suite's fresh empty session.
      // Reuse it; the production new-session action also reuses empty drafts.
      const currentIsNewPet = session.suiteId && session.suiteId !== 'default-suite';
      if (!currentIsNewPet) {
      const next = root.querySelector<HTMLButtonElement>('[data-chat-titlebar-new-session], [data-chat-new-session]');
      if (!next) throw new Error('new-session-control-missing');
      const prior = session.id; next.click();
      session = await until('new-pet-session', read, (value) => Boolean(value?.modelSelection && value.id !== prior && value.suiteId && value.suiteId !== 'default-suite'));
      if (!session) throw new Error('new-pet-session-missing');
      }
    }
    const authorSuite = session.suiteId ?? suiteId;
    diagnosticSuite = authorSuite;
    if (newPet) {
      const snapshot = await invoke<Snapshot>('assistant_snapshot', { suiteId: authorSuite });
      const fixture = new URL(window.location.href).searchParams.get('fixture');
      if (!fixture || !(await fetch(new URL('/e2e-control/new-pet-workspace', fixture), { method: 'POST', body: JSON.stringify({ workspacePath: snapshot.workspacePath }) })).ok) throw new Error('new-pet-workspace-registration-failed');
    }
    if (action === 'pi-responses-images-authoring-reopen') {
      add('reopen:reply-persisted', session.messages.some((message) => message.role === 'assistant' && message.content === REPLY && message.metadata?.status === 'completed'));
      const snapshot = await invoke<Snapshot>('assistant_snapshot', { suiteId });
      add('reopen:completed-task-persisted', snapshot.tasks.some((task) => task.status === 'completed' && task.operations.some((operation) => operation.tool === 'suite_package_status' && operation.ok)));
    } else if (action?.endsWith('-generated')) {
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
      if (!input) throw new Error('composer-missing');
      input.value = GENERATED_MESSAGE; input.dispatchEvent(new Event('input', { bubbles: true }));
      const send = await until('send', () => root.querySelector<HTMLButtonElement>('[data-chat-send]'), (value) => Boolean(value && !value.disabled)); send!.click();
      const deliver = await until('generated-inbox-confirmation', () => root.querySelector<HTMLButtonElement>('[data-assistant-host-deliver]'), Boolean); deliver!.click();
      await until('generated-completed-reply', read, (value) => Boolean(value?.messages.some((message) => message.role === 'assistant' && message.content === GENERATED_REPLY && message.metadata?.status === 'completed')));
      const snapshot = await invoke<Snapshot>('assistant_snapshot', { suiteId: authorSuite });
      const task = snapshot.tasks.find((entry) => entry.status === 'completed' && entry.operations.some((operation) => operation.tool === 'suite_package_status' && operation.ok) && !entry.operations.some((operation) => operation.tool === 'skill_run'));
      add('generated:actual-install-task-completed', Boolean(task));
      for (const tool of ['suite_package_select', 'suite_package_inspect', 'suite_package_install', 'suite_package_status']) add(`generated:native-${tool}`, task?.operations.some((operation) => operation.tool === tool && operation.ok) === true);
    } else {
      if (!newPet) {
      const picker = await until('attachment-picker', () => root.querySelector<HTMLInputElement>('[data-chat-attachment-input]'), Boolean);
      if (!picker) throw new Error('attachment-picker-missing');
      const fixture = new URL(window.location.href).searchParams.get('fixture');
      if (!fixture) throw new Error('fixture-missing');
      const response = await fetch(new URL('/e2e-control/source.webp', fixture));
      if (!response.ok) throw new Error('source-image-missing');
      const bytes = new Uint8Array(await response.arrayBuffer());
      const transfer = new DataTransfer(); transfer.items.add(new File([bytes], '授权 透明图.webp', { type: 'image/webp' }));
      picker.files = transfer.files; picker.dispatchEvent(new Event('change', { bubbles: true }));
      await until('attachment-ready', () => root.querySelector('[data-chat-attachment-drafts] img'), Boolean);
      }
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
      if (!input) throw new Error('composer-missing');
      input.value = newPet ? NEW_MESSAGE : MESSAGE; input.dispatchEvent(new Event('input', { bubbles: true }));
      const send = await until('send', () => root.querySelector<HTMLButtonElement>('[data-chat-send]'), (value) => Boolean(value && !value.disabled)); send!.click();
      if (newPet) {
        const approval = await until('external-file-read-approval', () => root.querySelector<HTMLButtonElement>('[data-assistant-approve]'), Boolean);
        const before = await invoke<Snapshot>('assistant_snapshot', { suiteId: authorSuite });
        add('new-pet:external-read-requires-approval', before.tasks.some((task) => task.approval?.operation === 'read') && !before.tasks.some((task) => task.operations.some((operation) => operation.tool === 'authoring_attach_image' && operation.ok)));
        approval!.click();
      }
      const confirm = await until('skill-confirmation', () => root.querySelector<HTMLButtonElement>('[data-assistant-host-confirm-skill-run]'), Boolean);
      add('skill:confirmation-card-visible', Boolean(confirm?.closest('[data-assistant-host]')?.textContent?.includes('scripts/assemble.py')));
      const before = await invoke<Snapshot>('assistant_snapshot', { suiteId: authorSuite });
      add('skill:requires-confirmation-before-execution', !before.tasks.some((task) => task.operations.some((operation) => operation.tool === 'skill_run' && operation.ok)));
      confirm!.click();
      const deliver = await until('inbox-confirmation', () => root.querySelector<HTMLButtonElement>('[data-assistant-host-deliver]'), Boolean); deliver!.click();
      const completed = await until('completed-reply', read, (value) => Boolean(value?.messages.some((message) => message.role === 'assistant' && message.content === (newPet ? NEW_REPLY : REPLY) && message.metadata?.status === 'completed')));
      add('chat:success-from-committed-tool-result', Boolean(completed));
      const snapshot = await invoke<Snapshot>('assistant_snapshot', { suiteId: authorSuite });
      const task = snapshot.tasks.find((entry) => entry.operations.some((operation) => operation.tool === 'skill_run'));
      add('task:completed', task?.status === 'completed');
      for (const tool of ['authoring_check', 'authoring_attach_image', 'skill_run', 'suite_package_select', 'suite_package_inspect', 'suite_package_install', 'suite_package_status']) {
        add(`native:${tool}-successful`, task?.operations.some((operation) => operation.tool === tool && operation.ok) === true);
      }
    }
    await emitTo('main', RESULT, { ok: checks.every((check) => check.ok), checks, facts: { suiteId: authorSuite } });
  } catch (error) {
    const session = await readSession?.().catch(() => undefined);
    const snapshot = diagnosticSuite ? await invoke<Snapshot>('assistant_snapshot', { suiteId: diagnosticSuite }).catch(() => undefined) : undefined;
    await emitTo('main', RESULT, { ok: false, checks, error: error instanceof Error ? error.message.replace(/[^a-zA-Z0-9_.:-]/g, '').slice(0, 200) : 'authoring-failed',
      facts: { diagnostic: { sessionId: session?.id, suiteId: session?.suiteId,
        messages: session?.messages.slice(-6).map((message) => ({ role: message.role, content: message.content.slice(-512), status: message.metadata?.status })),
        tasks: snapshot?.tasks.slice(-4).map((task) => ({ status: task.status, operations: task.operations.map(({ tool, ok, code }) => ({ tool, ok, code })) })) } } });
  }
}
