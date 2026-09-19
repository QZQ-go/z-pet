// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdventureController } from './controller';
import { runAdventureTurn } from './turn';
import { resolveAdventureAction } from './world';
import type { AdventureTurnInput, AdventureTurnResult } from './turn';

vi.mock('./turn', () => ({ runAdventureTurn: vi.fn() }));
// UI behavior stays testable while the independently produced art suite is
// absent; asset completeness is checked against the actual production build.
vi.mock('./visuals', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./visuals')>();
  const withSource = (item: import('./visuals').AdventureVisual) => ({ ...item, src: item.src || `/test-art/${item.key}.webp` });
  return { ...actual, getAdventureVisuals(world: import('./types').AdventureWorld) {
    const view = actual.getAdventureVisuals(world);
    return { ...view, scene: withSource(view.scene), presentNpc: view.presentNpc && withSource(view.presentNpc),
      characters: view.characters.map(withSource), items: view.items.map(withSource), discoveries: view.discoveries.map(withSource),
      memories: view.memories.map(withSource), moment: view.moment && withSource(view.moment) };
  } };
});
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
  it('switches reading views without losing drafts, independent scroll positions or focus', () => {
    write('等会儿再出发');
    const scene = root.querySelector<HTMLElement>('[data-adventure-scroll="scene"]')!;
    const chat = root.querySelector<HTMLElement>('[data-adventure-scroll="chat"]')!;
    Object.defineProperties(scene, { clientHeight: { value: 180 }, scrollHeight: { value: 700 } });
    Object.defineProperties(chat, { clientHeight: { value: 180 }, scrollHeight: { value: 700 } });
    scene.scrollTop = 110; chat.scrollTop = 90;
    root.querySelector<HTMLButtonElement>('[data-adventure-action="diary"]')!.focus();
    click('diary');
    const notes = root.querySelector<HTMLTextAreaElement>('[data-adventure-field="notes"]')!;
    notes.value = '想去看看河岸'; notes.dispatchEvent(new Event('input', { bubbles: true }));
    click('scene');
    expect(root.querySelector<HTMLElement>('[data-adventure-scroll="scene"]')!.scrollTop).toBe(110);
    expect(root.querySelector<HTMLElement>('[data-adventure-scroll="chat"]')!.scrollTop).toBe(90);
    click('panel-chat'); click('panel-scene'); click('diary');
    expect(root.querySelector<HTMLTextAreaElement>('[data-adventure-field="notes"]')!.value).toBe('想去看看河岸');
    expect(root.querySelector<HTMLTextAreaElement>('[data-adventure-field="draft"]')!.value).toBe('等会儿再出发');
    expect(root.querySelector('[data-adventure-action="diary"]')!.getAttribute('aria-pressed')).toBe('true');
    expect((document.activeElement as HTMLElement).dataset.adventureAction).toBe('diary');
  });

  it('lists recently updated journeys first and returns delete cancellation focus to the same save', () => {
    const first = saved();
    click('saves'); click('start');
    controller.dispose();
    const payload = JSON.parse(data.get('z-pet.story.v2.test-suite')!);
    payload.runs[0].updatedAt = '2026-09-17T12:00:00Z';
    payload.runs[1].updatedAt = '2026-09-16T12:00:00Z';
    data.set('z-pet.story.v2.test-suite', JSON.stringify(payload));
    controller = createAdventureController({ suiteId: 'test-suite', storage: { getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); } },
      createResponder: async () => async function* () {}, getReadiness: () => ({ status: 'ready', message: '就绪' }),
      prepareSubmission: async () => true, onConfigure() {}, onModeChange() {}, onFeedback() {}, onAuthoredEmotion() {}, onInterrupt() {}, onLibrary() {},
    });
    controller.bind(root); controller.open();
    expect(root.querySelector('.pet-adventure__landing')!.firstElementChild?.classList.contains('pet-adventure__saves')).toBe(true);
    expect(root.querySelector<HTMLElement>('[data-adventure-resume]')!.dataset.adventureResume).toBe(first.id);
    root.querySelector<HTMLButtonElement>('[data-adventure-delete]')!.click();
    expect((document.activeElement as HTMLElement).dataset.adventureAction).toBe('delete-cancel');
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(root.querySelector('[role="dialog"]')).toBeNull();
    expect((document.activeElement as HTMLElement).dataset.adventureDelete).toBe(first.id);
    expect(JSON.parse(data.get('z-pet.story.v2.test-suite')!).runs).toHaveLength(2);
  });

  it('opens art as a modal, traps focus, blocks background actions and restores the trigger and draft', () => {
    write('等会儿一起去旅店');
    const scene = root.querySelector<HTMLElement>('[data-adventure-scroll="scene"]')!;
    Object.defineProperty(scene, 'clientHeight', { value: 200 });
    scene.scrollTop = 86;
    const trigger = root.querySelector<HTMLButtonElement>('[data-adventure-art="square-dusk"]')!;
    trigger.focus(); trigger.click();
    expect(root.querySelector<HTMLDialogElement>('[data-adventure-art-dialog]')!.open).toBe(true);
    expect(root.querySelector<HTMLElement>('.pet-adventure')!.inert).toBe(true);
    expect((document.activeElement as HTMLElement).dataset.adventureAction).toBe('art-close');
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    expect((document.activeElement as HTMLElement).dataset.adventureAction).toBe('art-close');
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
    expect((document.activeElement as HTMLElement).dataset.adventureAction).toBe('art-close');
    click('diary');
    expect(root.querySelector('.pet-adventure__diary')).toBeNull();
    controller.bind(root);
    expect(root.querySelector<HTMLDialogElement>('[data-adventure-art-dialog]')!.open).toBe(true);
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(root.querySelector('[data-adventure-art-dialog]')).toBeNull();
    expect(root.querySelector<HTMLElement>('.pet-adventure')!.inert).toBe(false);
    expect((document.activeElement as HTMLElement).dataset.adventureArt).toBe('square-dusk');
    expect(root.querySelector<HTMLTextAreaElement>('[data-adventure-field="draft"]')!.value).toBe('等会儿一起去旅店');
    expect(root.querySelector<HTMLElement>('[data-adventure-scroll="scene"]')!.scrollTop).toBe(86);
    root.querySelector<HTMLButtonElement>('[data-adventure-art="square-dusk"]')!.click();
    root.querySelector<HTMLDialogElement>('[data-adventure-art-dialog]')!.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(root.querySelector('[data-adventure-art-dialog]')).toBeNull();
    expect((document.activeElement as HTMLElement).dataset.adventureArt).toBe('square-dusk');
  });

  it('keeps image-button focus through a render and hides a failed image without losing the story', () => {
    const trigger = root.querySelector<HTMLButtonElement>('[data-adventure-art="square-dusk"]')!;
    trigger.focus(); controller.bind(root);
    expect((document.activeElement as HTMLElement).dataset.adventureArt).toBe('square-dusk');
    const image = root.querySelector<HTMLImageElement>('[data-adventure-art-image="square-dusk"]')!;
    image.dispatchEvent(new Event('error'));
    expect(image.closest<HTMLElement>('figure')!.hidden).toBe(true);
    controller.bind(root);
    expect(root.querySelector('[data-adventure-art="square-dusk"]')).toBeNull();
    expect(root.textContent).toContain('眼前的景象');
    write('继续往前走');
    expect(root.querySelector<HTMLButtonElement>('[data-adventure-send]')!.disabled).toBe(false);
  });

  it('keeps generated claims and notes from revealing characters, supplies, or endings', async () => {
    turn.mockImplementationOnce(async (input) => ({ ...result(input), world: input.world,
      messages: [{ id: 'claim', role: 'assistant', kind: 'dialogue', text: '阿澈把修灯材料给了你，大家已经写进客簿。' }],
    }));
    write('我们已经修完灯了吗'); submit(); await tick();
    click('diary');
    const keys = [...root.querySelectorAll<HTMLElement>('[data-adventure-art]')].map((item) => item.dataset.adventureArt);
    expect(keys).toEqual(['traveler-pouch', 'arrival']);
    expect(root.querySelector('[aria-label="遇见的人"]')).toBeNull();
  });

  it('removes an absent NPC from the current scene while retaining the encountered portrait in the journal', async () => {
    turn.mockImplementationOnce(async (input) => {
      let world = input.world;
      for (const action of [{ kind: 'travel' as const, target: 'landing' }, { kind: 'talk' as const, target: 'ferrykeeper', topic: 'welcome' },
        { kind: 'inspect' as const, target: 'lantern' }, { kind: 'ask-boatman' as const, target: 'ferrykeeper' }]) {
        world = resolveAdventureAction(world, action).world;
      }
      return { ...result(input), world };
    });
    write('请岸灯旁的年轻人问问船工'); submit(); await tick();
    expect(root.querySelector('[data-adventure-art="landing-night"]')).not.toBeNull();
    expect(root.querySelector('[aria-label="此刻在场的人"]')).toBeNull();
    expect(root.querySelector('[data-adventure-art="ferrykeeper"]')).toBeNull();
    click('diary');
    expect(root.querySelector('[data-adventure-art="ferrykeeper"]')?.getAttribute('aria-label')).toBe('阿澈，放大查看');
  });

  it('keeps NPCs and observations outside chat, with history available in the journal', async () => {
    turn.mockImplementation(async (input) => ({ ...result(input), messages: [
      { id: 'seen', role: 'assistant', kind: 'observation', text: '旅店里的炉火亮着。' },
      { id: 'npc', role: 'assistant', kind: 'npc', speaker: '岚姨', text: '欢迎来风铃镇。' },
      { id: 'pet', role: 'assistant', kind: 'dialogue', speaker: '小Z', text: '终于找到暖和的地方了。' },
    ] }));
    write('去旅店'); submit(); await tick();
    expect(root.querySelector('[role="log"]')!.textContent).not.toContain('欢迎来风铃镇');
    expect(root.querySelector('.pet-adventure__scene-panel')!.textContent).toContain('欢迎来风铃镇');
    const diary = root.querySelector<HTMLButtonElement>('[data-adventure-action="diary"]')!;
    diary.focus(); diary.click();
    expect((document.activeElement as HTMLElement).dataset.adventureAction).toBe('diary');
    const event = root.querySelector<HTMLDetailsElement>('[data-adventure-event="npc"]')!;
    event.open = true;
    controller.bind(root);
    expect(root.querySelector<HTMLDetailsElement>('[data-adventure-event="npc"]')!.open).toBe(true);
    expect(root.querySelector('[role="log"]')!.textContent).toContain('终于找到暖和的地方');
  });

  it('surfaces new observations before artwork and marks unseen results without changing the reading panel', async () => {
    turn.mockImplementation(async (input) => ({ ...result(input), messages: [
      { id: 'result', role: 'assistant', kind: 'observation', speaker: '见闻', text: '掌柜说五枚铜币住一晚，也可以帮工换宿。' },
      { id: 'reply', role: 'assistant', kind: 'dialogue', speaker: '小Z', text: '我们可以选帮工。' },
    ] }));
    click('panel-chat');
    write('去问问住宿'); submit(); await tick();
    expect(root.querySelector('.pet-adventure')!.getAttribute('data-panel')).toBe('chat');
    expect(root.querySelector('[data-adventure-action="panel-scene"]')!.textContent).toContain('新见闻');
    const latest = root.querySelector('[aria-label="最近发生的事"]')!;
    const art = root.querySelector('[data-adventure-scroll="scene"] .pet-adventure__art')!;
    expect(latest.compareDocumentPosition(art) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    click('diary');
    const notes = root.querySelector<HTMLTextAreaElement>('[data-adventure-field="notes"]')!;
    notes.value = '先比较两种安排'; notes.dispatchEvent(new Event('input', { bubbles: true }));
    expect(root.querySelector('[data-adventure-action="scene"]')!.textContent).toContain('新见闻');
    click('scene');
    expect(root.querySelector('[data-adventure-action="panel-scene"]')!.textContent).not.toContain('新见闻');
    click('diary');
    expect(root.querySelector<HTMLTextAreaElement>('[data-adventure-field="notes"]')!.value).toBe('先比较两种安排');
  });

  it('retains a typed end-night action on retry and saves the ending only once', async () => {
    turn.mockImplementationOnce(async (input) => ({ ...result(input),
      world: resolveAdventureAction(result(input).world, { kind: 'help', target: 'innkeeper', topic: 'work' }).world,
    }));
    write('安排住处'); submit(); await tick();
    expect(root.querySelector('[data-adventure-control="finish-night"]')).toBeNull();
    expect([...root.querySelectorAll('[data-adventure-suggestion]')].map((element) => element.textContent)).toEqual(['去河岸看看', '和岚姨聊聊这家旅店']);
    turn.mockImplementationOnce(async (input) => ({
      action: input.action!, world: resolveAdventureAction(input.world, input.action!).world,
      messages: [{ id: 'preparing', role: 'assistant', kind: 'dialogue', text: '先坐着聊聊今晚吧。' }],
    }));
    root.querySelector<HTMLButtonElement>('[data-adventure-control="prepare-night"]')!.click(); await tick();
    expect(saved().world.ending).toBeUndefined();
    const historyLength = saved().world.actionHistory.length;
    turn.mockRejectedValueOnce(new Error('offline')).mockImplementationOnce(async (input) => ({
      action: input.action!, world: resolveAdventureAction(input.world, input.action!).world,
      messages: [{ id: 'ended', role: 'assistant', kind: 'dialogue', text: '晚安，搭档。' }],
    }));
    root.querySelector<HTMLButtonElement>('[data-adventure-control="finish-night"]')!.click(); await tick();
    expect(saved().world.ending).toBeUndefined();
    click('retry'); await tick();
    expect(turn.mock.calls[3][0].action).toEqual({ kind: 'finish-night', target: 'lodging' });
    expect(saved().world.phase).toBe('ended');
    expect(root.querySelector('[data-adventure-art="guestbook"]')).not.toBeNull();
    expect(saved().world.actionHistory).toHaveLength(historyLength + 1);
    expect(root.querySelector('.pet-adventure')!.getAttribute('data-panel')).toBe('scene');
    expect(root.querySelector('[data-adventure-control]')).toBeNull();
    const original = saved();
    click('reopen');
    const runs = JSON.parse(data.get('z-pet.story.v2.test-suite')!).runs;
    expect(runs).toHaveLength(2);
    expect(runs[0]).toEqual(original);
    expect(runs[1].world.ending).toBeUndefined();
    expect(runs[1].world.flags).toContain('lodging');
    expect(runs[1].world.flags).not.toContain('night-prepared');
    expect(runs[1].messages.some((message: { text: string }) => message.text === '晚安，搭档。')).toBe(false);
    expect(root.querySelector('[data-adventure-control="prepare-night"]')).not.toBeNull();
    expect(root.querySelector('[data-adventure-art="guestbook"]')).toBeNull();
    expect(root.querySelector('[data-adventure-art="quiet-night"]')).toBeNull();
  });

  it('keeps a failed recovery save in memory and retries without adding another branch', async () => {
    turn.mockImplementationOnce(async (input) => {
      let world = result(input).world;
      for (const action of [{ kind: 'help' as const, target: 'innkeeper' }, { kind: 'prepare-night' as const }, { kind: 'finish-night' as const }]) {
        world = resolveAdventureAction(world, action).world;
      }
      return { ...result(input), world };
    });
    write('完成一段旅途'); submit(); await tick();
    const original = saved();
    failSave = true;
    click('reopen');
    expect(controller.hasUnsavedChanges()).toBe(true);
    expect(JSON.parse(data.get('z-pet.story.v2.test-suite')!).runs).toEqual([original]);
    expect(root.querySelector<HTMLButtonElement>('[data-adventure-control="prepare-night"]')!.disabled).toBe(true);
    failSave = false;
    click('save');
    expect(JSON.parse(data.get('z-pet.story.v2.test-suite')!).runs).toHaveLength(2);
    expect(saved()).toEqual(original);
    expect(turn).toHaveBeenCalledOnce();
  });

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
    expect(controller.hasUnsavedChanges()).toBe(true);
    controller.close(); expect(controller.isOpen()).toBe(true);
    failSave = false; click('save');
    expect(saved().world.location).toBe('inn'); expect(turn).toHaveBeenCalledOnce();
    expect(controller.hasUnsavedChanges()).toBe(false);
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
