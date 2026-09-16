// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdventureController } from './controller';
import { runAdventureTurn } from './turn';
import { resolveAdventureAction } from './world';
import type { AdventureTurnInput, AdventureTurnResult } from './turn';

vi.mock('./turn', () => ({ runAdventureTurn: vi.fn() }));
const turn = vi.mocked(runAdventureTurn);
let controller: ReturnType<typeof createAdventureController>;
let root: HTMLElement;
let data: Map<string, string>;
let failSave = false;
let interrupts = 0;
const tick = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const click = (action: string) => root.querySelector<HTMLButtonElement>(`[data-adventure-action="${action}"]`)!.click();
const write = (text: string) => { const input = root.querySelector<HTMLTextAreaElement>('[data-adventure-field="draft"]')!; input.value = text; input.dispatchEvent(new Event('input', { bubbles: true })); };
const submit = () => root.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
function result(input: AdventureTurnInput): AdventureTurnResult {
  const action = { kind: 'travel' as const, target: 'inn' };
  return { world: resolveAdventureAction(input.world, action).world, action, messages: [{ id: crypto.randomUUID(), role: 'assistant', kind: 'dialogue', text: '旅店到了，我们先问问。' }] };
}
function saved() { return JSON.parse(data.get('z-pet.story.v2.test-suite')!).runs[0]; }

beforeEach(() => {
  data = new Map(); failSave = false; interrupts = 0; turn.mockReset();
  root = document.createElement('div'); document.body.append(root);
  controller = createAdventureController({ suiteId: 'test-suite',
    storage: { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => { if (failSave) throw new Error('quota'); data.set(key, value); } },
    createResponder: async () => async function* () {}, getReadiness: () => ({ status: 'ready', message: '就绪' }),
    prepareSubmission: async () => true, onConfigure() {}, onModeChange() {}, onFeedback() {}, onAuthoredEmotion() {},
    onInterrupt() { interrupts++; }, onLibrary() {},
  });
  controller.bind(root); controller.open(); click('start');
});
afterEach(() => { controller.dispose(); document.body.innerHTML = ''; });

describe('adventure controller atomic turns', () => {
  it('routes both a suggested action and advice through the model', async () => {
    turn.mockImplementation(async (input) => result(input));
    root.querySelector<HTMLButtonElement>('[data-adventure-suggestion]')!.click(); await tick();
    expect(turn).toHaveBeenCalledOnce(); expect(saved().world.location).toBe('inn');
    click('advice'); await tick();
    expect(turn.mock.calls[1][0].input).toContain('还不用行动');
  });
  it('keeps failures uncommitted and retries one user turn exactly once', async () => {
    turn.mockRejectedValueOnce(new Error('transport')).mockImplementationOnce(async (input) => result(input));
    write('去旅店看看'); submit(); await tick();
    expect(saved().world.location).toBe('square'); expect(saved().messages).toHaveLength(1);
    expect(root.textContent).toContain('这一轮没有完成');
    click('retry'); await tick();
    expect(saved().world.location).toBe('inn');
    expect(saved().messages.filter((message: { role: string }) => message.role === 'user')).toHaveLength(1);
  });
  it('ignores late model completion after stopping or leaving', async () => {
    let release!: (value: AdventureTurnResult) => void;
    let input!: AdventureTurnInput;
    turn.mockImplementation((value) => { input = value; return new Promise((resolve) => { release = resolve; }); });
    write('去旅店'); submit(); await tick(); click('stop');
    expect(input.signal.aborted).toBe(true);
    release(result(input)); await tick();
    expect(saved().world.location).toBe('square'); expect(controller.isBusy()).toBe(false);
    expect(interrupts).toBeGreaterThan(0);
    click('edit-pending'); expect(root.querySelector<HTMLTextAreaElement>('[data-adventure-field="draft"]')!.value).toBe('去旅店');
  });
  it('retries persistence without charging or requesting the model again', async () => {
    turn.mockImplementation(async (input) => result(input)); failSave = true;
    write('去旅店'); submit(); await tick();
    expect(root.textContent).toContain('还没有保存'); expect(saved().world.location).toBe('square');
    failSave = false; click('save');
    expect(saved().world.location).toBe('inn'); expect(turn).toHaveBeenCalledOnce();
  });
  it('requires explicit discard to reload a conflicting save without overwriting the other window', async () => {
    const other = saved(); other.notes = '另一窗口记录';
    data.set('z-pet.story.v2.test-suite', JSON.stringify({ version: 2, runs: [other] }));
    turn.mockImplementation(async (input) => result(input));
    write('去旅店'); submit(); await tick();
    expect(root.textContent).toContain('另一窗口更新');
    expect(saved().notes).toBe('另一窗口记录'); expect(saved().world.location).toBe('square');
    click('reload-ask'); click('reload-cancel');
    expect(root.textContent).toContain('留灯旅店');
    click('reload-ask'); click('reload-latest');
    expect(root.textContent).not.toContain('另一窗口更新');
    expect(root.querySelector('.pet-adventure__status')!.textContent).toContain('风铃广场');
    expect(turn).toHaveBeenCalledOnce(); expect(saved().notes).toBe('另一窗口记录');
  });
  it('keeps authored facts immutable when notes are changed and delete is cancelled', () => {
    click('diary'); const notes = root.querySelector<HTMLTextAreaElement>('[data-adventure-field="notes"]')!;
    notes.value = '我已经有999枚金币'; notes.dispatchEvent(new Event('input', { bubbles: true })); click('notes-save');
    expect(saved().notes).toContain('999'); expect(saved().world.coins).toBe(3);
    click('saves'); root.querySelector<HTMLButtonElement>('[data-adventure-delete]')!.click();
    expect(root.querySelector('[role="dialog"]')).not.toBeNull();
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(root.querySelector('[role="dialog"]')).toBeNull(); expect(saved().world.coins).toBe(3);
  });
});
