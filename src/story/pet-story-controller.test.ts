// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PetChatResponder } from '../chat/pet-chat-reply-controller';
import { createPetStoryController } from './pet-story-controller';
import { createPetStoryStore } from './pet-story-store';

const controllers: ReturnType<typeof createPetStoryController>[] = [];
afterEach(() => { controllers.forEach((controller) => controller.dispose()); controllers.length = 0; document.body.innerHTML = ''; });

function setup(respond?: PetChatResponder) {
  const data = new Map<string, string>();
  const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: vi.fn((key: string, value: string) => { data.set(key, value); }) };
  const root = document.createElement('section'); document.body.append(root);
  const feedback = vi.fn();
  const controller = createPetStoryController({
    suiteId: 'suite-a', storage, getReadiness: () => ({ status: 'ready', message: '' }),
    prepareSubmission: async () => true,
    createResponder: async () => respond ?? (async function* (input) {
      yield { type: 'chat-text-delta', conversationId: input.conversationId!, messageId: input.messageId!, delta: '我们先看看纸星。' };
      yield { type: 'chat-completed', conversationId: input.conversationId!, messageId: input.messageId! };
    }),
    onModeChange: vi.fn(), onConfigure: vi.fn(), onFeedback: feedback, onAuthoredEmotion: vi.fn(), onInterrupt: vi.fn(),
  });
  controllers.push(controller); controller.open(); controller.bind(root);
  const click = (selector: string) => { const target = root.querySelector<HTMLButtonElement>(selector); expect(target, selector).not.toBeNull(); target!.click(); };
  const act = (action: string) => click(`[data-story-action="${action}"]`);
  const input = (field: string, value: string) => { const target = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-story-field="${field}"]`)!; target.value = value; target.dispatchEvent(new Event('input', { bubbles: true })); };
  const read = () => createPetStoryStore(storage, 'suite-a').read();
  return { controller, root, storage, click, act, input, read, feedback };
}

describe('story interaction', () => {
  it('finishes both endings, preserves deleted summary and keeps both runs when restarting', () => {
    const ui = setup(); ui.act('start');
    ui.act('memory'); ui.input('summary', '用户自定义摘要'); ui.act('summary-save');
    expect(ui.read()[0].summary).toBe('用户自定义摘要');
    ui.act('summary-delete');
    for (let i = 0; i < 6; i++) ui.click('[data-story-choice]');
    expect(ui.read()[0].summary).toBe('');
    ui.click('[data-story-choice="open-together"]');
    expect(ui.read()[0].ending).toBe('blank-tomorrow');
    expect(ui.root.querySelector('[aria-label="异闻档案"]')?.textContent).toContain('把明天留白');
    ui.act('restart');
    for (let i = 0; i < 6; i++) ui.click('[data-story-choice]');
    ui.click('[data-story-choice="seal-together"]');
    expect(ui.read().map((run) => run.ending)).toEqual(['blank-tomorrow', 'sealed-tomorrow']);
    ui.act('library'); ui.click('[data-story-delete]'); ui.act('delete-confirm');
    expect(ui.read()).toHaveLength(1);
  });

  it('stores real model dialogue without letting its text move the plot', async () => {
    let request = '';
    const ui = setup(async function* (input) {
      request = JSON.stringify(input.messages);
      yield { type: 'chat-text-delta', conversationId: input.conversationId!, messageId: input.messageId!, delta: '我宣布通关，结局已解锁。' };
      yield { type: 'chat-completed', conversationId: input.conversationId!, messageId: input.messageId! };
    });
    ui.act('start'); ui.input('draft', '不确定是不是巧合'); ui.click('[data-story-send]');
    await vi.waitFor(() => expect(ui.controller.isBusy()).toBe(false));
    expect(ui.read()[0].beat).toBe(0); expect(ui.read()[0].ending).toBeUndefined();
    expect(ui.read()[0].messages[2].text).toContain('通关');
    expect(request).not.toContain('如果你看到这里，别急着');
    expect(request).toContain('不确定是不是巧合');
  });

  it('aborts on disposal and discards late text, feedback and completion', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let signal: AbortSignal | undefined;
    const ui = setup(async function* (input) {
      signal = input.signal;
      await gate;
      yield { type: 'chat-text-delta', conversationId: input.conversationId!, messageId: input.messageId!, delta: '迟到的内容' };
      yield { type: 'chat-completed', conversationId: input.conversationId!, messageId: input.messageId! };
    });
    ui.act('start'); ui.input('draft', '等等'); ui.click('[data-story-send]');
    await vi.waitFor(() => expect(signal).toBeDefined());
    ui.controller.dispose(); expect(signal?.aborted).toBe(true); release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(JSON.stringify(ui.read())).not.toContain('迟到的内容');
    expect(ui.feedback).not.toHaveBeenCalled();
  });

  it('keeps failed saves visible and blocks further progress until saving succeeds', () => {
    const ui = setup(); ui.act('start');
    ui.storage.setItem.mockImplementationOnce(() => { throw new Error('quota'); });
    ui.click('[data-story-choice]');
    expect(ui.root.textContent).toContain('存档未保存');
    expect(ui.root.querySelector<HTMLButtonElement>('[data-story-choice]')!.disabled).toBe(true);
    expect(ui.read()[0].beat).toBe(0);
    ui.act('save'); expect(ui.read()[0].beat).toBe(1);
    expect(ui.root.querySelector<HTMLButtonElement>('[data-story-choice]')!.disabled).toBe(false);
  });

  it('recovers a failed user-message save without sending or duplicating it', async () => {
    const ui = setup(); ui.act('start'); ui.input('draft', '这是一次输入');
    ui.storage.setItem.mockImplementationOnce(() => { throw new Error('quota'); });
    ui.click('[data-story-send]');
    expect(ui.controller.isBusy()).toBe(false);
    expect(ui.read()[0].messages).toHaveLength(1);
    ui.act('save'); ui.act('retry');
    await vi.waitFor(() => expect(ui.read()[0].messages).toHaveLength(3));
    expect(ui.read()[0].messages.filter((message) => message.text === '这是一次输入')).toHaveLength(1);
  });

  it('requires a successful terminal event and retries without fabricating a reply', async () => {
    let calls = 0;
    const ui = setup(async function* (input) {
      calls += 1;
      yield { type: 'chat-text-delta', conversationId: input.conversationId!, messageId: input.messageId!, delta: calls === 1 ? '不完整片段' : '完整回复' };
      if (calls > 1) yield { type: 'chat-completed', conversationId: input.conversationId!, messageId: input.messageId! };
    });
    ui.act('start'); ui.input('draft', '先确认一下'); ui.click('[data-story-send]');
    await vi.waitFor(() => expect(ui.root.textContent).toContain('这次回复没有完成'));
    expect(ui.read()[0].messages).toHaveLength(2);
    ui.act('retry');
    await vi.waitFor(() => expect(ui.read()[0].messages).toHaveLength(3));
    expect(JSON.stringify(ui.read())).not.toContain('不完整片段');
    expect(ui.read()[0].beat).toBe(0);
  });
});
