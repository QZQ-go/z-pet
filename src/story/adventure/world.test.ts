import { describe, expect, it } from 'vitest';
import {
  createAdventureWorld, getAdventureContext, getAdventureOpening, getAdventureView,
  parseAdventureAction, replayAdventureWorld, resolveAdventureAction, sanitizeAdventureWorld,
} from './world';
import type { AdventureAction, AdventureWorld } from './types';

function act(world: AdventureWorld, action: AdventureAction): AdventureWorld {
  const result = resolveAdventureAction(world, action);
  expect(result.accepted, result.observation).toBe(true);
  return result.world;
}

function play(actions: AdventureAction[], start = createAdventureWorld()): AdventureWorld {
  return actions.reduce(act, start);
}

const landingIntro: AdventureAction[] = [
  { kind: 'travel', target: 'landing' },
  { kind: 'talk', target: 'ferrykeeper', topic: 'welcome' },
];
const farewell: AdventureAction[] = [
  { kind: 'prepare-night', target: 'lodging' },
  { kind: 'finish-night', target: 'lodging' },
];

describe('Windbell world: authored knowledge and player agency', () => {
  it('keeps arrival, identity, purpose, inspection and private feelings separate', () => {
    const arrival = resolveAdventureAction(createAdventureWorld(), { kind: 'travel', target: 'landing' });
    const unseen = JSON.stringify([arrival.observation, getAdventureView(arrival.world), getAdventureContext(arrival.world)]);
    expect(unseen).toContain('岸灯旁的年轻人');
    expect(unseen).not.toMatch(/阿澈|见习引航员|欢迎灯|灯芯|第一次值班|怕开口/);
    expect(JSON.parse(getAdventureContext(arrival.world)).currentFacts.nearbyPeople[0]).toMatchObject({ name: null, identityKnown: false });
    const observed = play([{ kind: 'inspect', target: 'landing' }, { kind: 'inspect', target: 'windows' }], arrival.world);
    expect(getAdventureContext(observed)).not.toMatch(/阿澈|协调迎接|欢迎灯列/);
    const greeting = resolveAdventureAction(observed, { kind: 'talk', target: 'ferrykeeper', topic: 'about' });
    expect(greeting.observation).toContain('我叫阿澈');
    expect(greeting.world.knownFactIds).toContain('ferrykeeper-introduced');
    expect(greeting.world.knownFactIds).not.toContain('welcome-purpose');
    expect(JSON.stringify(greeting.npc)).not.toMatch(/第一次独立|怕求助|新旅人|欢迎标志/);
    const purpose = act(greeting.world, { kind: 'talk', target: 'ferrykeeper', topic: 'welcome' });
    expect(getAdventureContext(purpose)).toContain('欢迎标志');
    expect(getAdventureContext(purpose)).not.toMatch(/旧灯芯|担心开口求助/);
    const damage = act(purpose, { kind: 'inspect', target: 'lantern' });
    expect(getAdventureContext(damage)).toContain('旧灯芯');
    expect(getAdventureContext(damage)).not.toContain('担心开口求助');
    const feelings = act(damage, { kind: 'talk', target: 'ferrykeeper', topic: 'feelings' });
    expect(getAdventureContext(feelings)).toContain('阿澈亲口承认');
    expect(replayAdventureWorld(feelings.actionHistory)).toEqual(feelings);
  });

  it.each([
    ['inn', 'innkeeper', '岚姨', 'lodging-price', '五枚铜币'],
    ['bakery', 'baker', '麦叔', 'bakery-work', '两枚铜币'],
  ] as const)('reveals %s terms from a notice and a name from a real conversation', (location, npc, name, terms, price) => {
    const arrived = act(createAdventureWorld(), { kind: 'travel', target: location });
    expect(getAdventureContext(arrived)).not.toContain(name);
    expect(arrived.knownFactIds).not.toContain(terms);
    expect(getAdventureContext(arrived)).not.toMatch(/干灯芯|固定金属片/);
    const notice = act(arrived, { kind: 'inspect', target: 'notice' });
    expect(getAdventureContext(notice)).toContain(price);
    expect(getAdventureContext(notice)).not.toContain(name);
    const greeted = resolveAdventureAction(notice, { kind: 'talk', target: npc, topic: 'about' });
    expect(greeted.observation).toContain(name);
    expect(greeted.world.knownFactIds).toContain(`${npc}-introduced`);
    expect(replayAdventureWorld(greeted.world.actionHistory)).toEqual(greeted.world);
  });

  it('does not reveal names or repair details through refused actions or guessed chat', () => {
    const arrived = act(createAdventureWorld(), { kind: 'travel', target: 'landing' });
    for (const action of [
      { kind: 'use', target: 'lantern' }, { kind: 'ask-boatman', target: 'ferrykeeper' },
      { kind: 'chat', approach: '阿澈是不是第一次值班？' },
    ] satisfies AdventureAction[]) {
      const result = resolveAdventureAction(arrived, action);
      expect(result.world).toBe(arrived);
      expect(result.observation).not.toMatch(/阿澈|灯芯|挡雨片/);
    }
  });

  it('migrates legacy conversations while removing names granted by arrival alone', () => {
    const old = { version: 2, storyId: 'windbell-first-light', knownFactIds: ['ferrykeeper-introduced'], actionHistory: [
      { kind: 'travel', target: 'landing' },
    ] };
    expect(getAdventureContext(sanitizeAdventureWorld(old))).not.toContain('阿澈');
    const resumed = sanitizeAdventureWorld({ ...old, actionHistory: [...old.actionHistory,
      { kind: 'talk', target: 'ferrykeeper' }, { kind: 'inspect', target: 'lantern' },
      { kind: 'travel', target: 'bakery' }, { kind: 'request', target: 'repair-kit' },
      { kind: 'travel', target: 'landing' }, { kind: 'use', target: 'lantern' },
    ] });
    expect(resumed.flags).toContain('welcome-repaired');
    expect(resumed.knowledgeVersion).toBe(1);
    expect(sanitizeAdventureWorld(resumed)).toEqual(resumed);
  });

  it('persists a real waiting event, keeps chat timeless, and resolves the return once', () => {
    const pending = play([...landingIntro, { kind: 'inspect', target: 'lantern' },
      { kind: 'ask-boatman', target: 'ferrykeeper' }]);
    expect(pending.phase).toBe('night');
    expect(pending.pendingEvent?.id).toBe('ferrykeeper-return');
    expect(getAdventureView(pending).controls.map((control) => control.id)).toContain('wait-ferrykeeper');
    expect(replayAdventureWorld(pending.actionHistory)).toEqual(pending);
    expect(resolveAdventureAction(pending, { kind: 'chat', approach: '陪你聊一会儿' }).world).toBe(pending);
    expect(resolveAdventureAction(pending, { kind: 'talk', target: 'ferrykeeper' }).accepted).toBe(false);
    const away = act(pending, { kind: 'travel', target: 'bakery' });
    expect(resolveAdventureAction(away, { kind: 'wait' }).accepted).toBe(false);
    expect(getAdventureView(away).controls[0].id).toBe('return-to-landing');
    const restored = replayAdventureWorld(pending.actionHistory);
    const returned = act(restored, { kind: 'wait', target: 'ferrykeeper-return' });
    expect(returned.pendingEvent).toBeUndefined();
    expect(returned.knownFactIds).toContain('boatman-answer');
    expect(returned.inventory).toEqual(pending.inventory);
    expect(resolveAdventureAction(returned, { kind: 'wait' }).accepted).toBe(false);
    expect(replayAdventureWorld(returned.actionHistory)).toEqual(returned);
  });

  it('returns from the landing for a reversible farewell before permitting the ending', () => {
    const world = play([{ kind: 'travel', target: 'inn' }, { kind: 'help', target: 'innkeeper', topic: 'work' },
      { kind: 'travel', target: 'landing' }]);
    expect(resolveAdventureAction(world, { kind: 'rest', target: 'lodging' }).accepted).toBe(false);
    expect(world.ending).toBeUndefined();
    expect(resolveAdventureAction(world, { kind: 'finish-night', target: 'lodging' }).accepted).toBe(false);
    expect(getAdventureView(world).controls).toContainEqual(expect.objectContaining({ id: 'prepare-night', label: '回旅店准备睡了' }));
    expect(getAdventureView(world).controls.map((control) => control.id)).not.toContain('finish-night');
    const prepared = act(world, farewell[0]);
    expect(prepared.location).toBe('inn');
    expect(prepared.flags).toContain('night-prepared');
    expect(prepared.ending).toBeUndefined();
    expect(prepared.knownFactIds).not.toContain('guestbook-two');
    expect(getAdventureView(prepared).controls.map((control) => control.id)).toEqual(['keep-exploring', 'finish-night']);
    expect(resolveAdventureAction(prepared, { kind: 'chat', approach: '刚来的时候真的吓了一跳' }).world).toBe(prepared);
    expect(replayAdventureWorld(prepared.actionHistory)).toEqual(prepared);
    const ended = act(prepared, farewell[1]);
    expect(ended.location).toBe('inn'); expect(ended.phase).toBe('ended');
    expect(ended.actionHistory).toHaveLength(world.actionHistory.length + 2);
    expect(getAdventureView(ended).controls).toEqual([]);
    expect(ended.knownFactIds).toContain('guestbook-two');
    expect(ended.ending?.text).not.toMatch(/明天再认识|明天的路/);
    expect(replayAdventureWorld(ended.actionHistory)).toEqual(ended);
    expect(resolveAdventureAction(ended, { kind: 'finish-night' }).world).toBe(ended);
    expect(resolveAdventureAction(createAdventureWorld(), { kind: 'prepare-night' }).accepted).toBe(false);
    expect(resolveAdventureAction(createAdventureWorld(), { kind: 'finish-night' }).accepted).toBe(false);
  });

  it('treats resting as a short break and keeps exploration open with or without a bed', () => {
    const initial = createAdventureWorld();
    const squareBreak = act(initial, { kind: 'rest' });
    expect(squareBreak.location).toBe('square');
    expect(squareBreak.flags).toContain('taking-break');
    expect(squareBreak.ending).toBeUndefined();
    expect(squareBreak.knownFactIds).toEqual(initial.knownFactIds);
    expect(resolveAdventureAction(squareBreak, { kind: 'rest' }).changed).toBe(false);
    const inn = act(squareBreak, { kind: 'travel', target: 'inn' });
    expect(inn.flags).not.toContain('taking-break');
    expect(resolveAdventureAction(inn, { kind: 'rest', target: 'lodging' }).accepted).toBe(false);
    const settled = act(inn, { kind: 'help', target: 'innkeeper', topic: 'work' });
    const bedBreak = act(settled, { kind: 'rest', target: 'lodging' });
    expect(bedBreak.ending).toBeUndefined();
    expect(bedBreak.flags).not.toContain('night-prepared');
    expect(bedBreak.knownFactIds).not.toContain('guestbook-two');
    expect(bedBreak.coins).toBe(settled.coins);
    expect(bedBreak.inventory).toEqual(settled.inventory);
    expect(getAdventureView(bedBreak).suggestions).toContain('去河岸看看');
    const explored = act(bedBreak, { kind: 'travel', target: 'bakery' });
    expect(explored.location).toBe('bakery');
    expect(explored.ending).toBeUndefined();
    expect(replayAdventureWorld(explored.actionHistory)).toEqual(explored);
  });

  it.each([
    { kind: 'rest', target: 'lodging' },
    { kind: 'travel', target: 'landing' },
  ] satisfies AdventureAction[])('allows $kind to cancel preparing for sleep without losing lodging', (action) => {
    const prepared = play([{ kind: 'travel', target: 'inn' }, { kind: 'help', target: 'innkeeper', topic: 'work' }, farewell[0]]);
    const resumed = act(prepared, action);
    expect(resumed.flags).not.toContain('night-prepared');
    expect(resumed.flags).toContain('lodging');
    expect(resumed.ending).toBeUndefined();
    expect(resolveAdventureAction(resumed, farewell[1]).accepted).toBe(false);
    expect(replayAdventureWorld(resumed.actionHistory)).toEqual(resumed);
    expect(play(farewell, resumed).ending?.id).toBe('quiet-night');
  });

  it('offers a quiet inn conversation without exposing the river story or ending the night', () => {
    const arrived = act(createAdventureWorld(), { kind: 'travel', target: 'inn' });
    expect(arrived.knownFactIds).not.toContain('inn-hospitality');
    const stayed = resolveAdventureAction(arrived, { kind: 'talk', target: 'innkeeper', topic: 'stay' });
    expect(stayed.accepted).toBe(true);
    expect(stayed.world.knownFactIds).toContain('inn-hospitality');
    expect(stayed.world.knownFactIds).toContain('innkeeper-introduced');
    expect(stayed.world.flags).not.toContain('lodging');
    expect(stayed.world.ending).toBeUndefined();
    expect(stayed.world.knownFactIds).not.toContain('welcome-purpose');
    expect(JSON.stringify([stayed.observation, stayed.npc, getAdventureContext(stayed.world)])).not.toMatch(/阿澈|欢迎标志|第一次值班|怕求助|两位同行/);
    expect(resolveAdventureAction(stayed.world, { kind: 'talk', target: 'innkeeper', topic: 'stay' }).changed).toBe(false);
    expect(replayAdventureWorld(stayed.world.actionHistory)).toEqual(stayed.world);
  });

  it('rebuilds progress from old v2 histories without importing fictional promises in derived state', () => {
    const world = play([{ kind: 'travel', target: 'inn' }, { kind: 'help', target: 'innkeeper', topic: 'work' }]);
    const { phase: _phase, ...old } = world;
    expect(sanitizeAdventureWorld(old)).toEqual(world);
    expect(sanitizeAdventureWorld({ ...old, phase: 'ended', pendingEvent: { id: 'fictional-return' } })).toEqual(world);
  });

  it.each(['rest', 'finish-night'] as const)('preserves an old %s ending while new short rests stay unfinished', (kind) => {
    let before = play([{ kind: 'travel', target: 'inn' }, { kind: 'help', target: 'innkeeper', topic: 'work' }]);
    if (kind === 'finish-night') before = act(before, { kind: 'travel', target: 'landing' });
    const legacy = { ...before, progressionVersion: undefined, actionHistory: [...before.actionHistory, { kind, target: 'lodging' }] };
    const restored = sanitizeAdventureWorld(legacy);
    expect(restored.ending?.id).toBe('quiet-night');
    expect(restored.location).toBe('inn');
    expect(restored.progressionVersion).toBe(1);
    expect(restored.actionHistory.slice(-2)).toEqual(farewell);
    expect(restored.actionHistory).toHaveLength(legacy.actionHistory.length + 1);
    expect(sanitizeAdventureWorld(JSON.parse(JSON.stringify(restored)))).toEqual(restored);
    const modernBreak = act(before, { kind: 'rest' });
    expect(sanitizeAdventureWorld(modernBreak).ending).toBeUndefined();
  });

  it('rejects invalid legacy endings and unsupported progression versions', () => {
    const landing = play([{ kind: 'travel', target: 'inn' }, { kind: 'help', target: 'innkeeper', topic: 'work' }, { kind: 'travel', target: 'landing' }]);
    expect(() => sanitizeAdventureWorld({ ...landing, progressionVersion: undefined,
      actionHistory: [...landing.actionHistory, { kind: 'rest', target: 'lodging' }],
    })).toThrow('invalid-adventure-history');
    expect(() => sanitizeAdventureWorld({ ...createAdventureWorld(), progressionVersion: undefined,
      actionHistory: [{ kind: 'finish-night', target: 'lodging' }],
    })).toThrow('invalid-adventure-history');
    expect(() => sanitizeAdventureWorld({ ...landing, progressionVersion: undefined,
      actionHistory: [...landing.actionHistory, farewell[0]],
    })).toThrow('invalid-adventure-history');
    expect(() => sanitizeAdventureWorld({ ...landing, progressionVersion: 2 })).toThrow('invalid-adventure-world');
    const ended = play(farewell, landing);
    expect(() => replayAdventureWorld([...ended.actionHistory, { kind: 'travel', target: 'landing' }])).toThrow('invalid-adventure-history');
  });

  it('preserves a full legacy history and reserves closing beats at the current action cap', () => {
    const prefix = play([
      { kind: 'travel', target: 'inn' }, { kind: 'help', target: 'innkeeper', topic: 'work' },
      ...Array.from({ length: 156 }, (_, index): AdventureAction => ({ kind: 'travel', target: index % 2 ? 'inn' : 'square' })),
      { kind: 'inspect', target: 'notice' },
    ]);
    expect(prefix.actionHistory).toHaveLength(159);
    expect(prefix.location).toBe('inn');
    const migrated = sanitizeAdventureWorld({ ...prefix, progressionVersion: undefined,
      actionHistory: [...prefix.actionHistory, { kind: 'rest', target: 'lodging' }],
    });
    expect(migrated.actionHistory).toHaveLength(161);
    expect(migrated.ending?.id).toBe('quiet-night');
    expect(sanitizeAdventureWorld(JSON.parse(JSON.stringify(migrated)))).toEqual(migrated);
    const capped = act(prefix, { kind: 'travel', target: 'square' });
    expect(capped.actionHistory).toHaveLength(160);
    expect(resolveAdventureAction(capped, { kind: 'travel', target: 'bakery' }).accepted).toBe(false);
    const ended = play(farewell, capped);
    expect(ended.actionHistory).toHaveLength(162);
    expect(ended.ending?.id).toBe('quiet-night');
    expect(sanitizeAdventureWorld(ended)).toEqual(ended);
  });

  it('establishes who, where and why without loading unvisited people or their solutions', () => {
    const world = createAdventureWorld();
    const context = getAdventureContext(world);
    expect(getAdventureOpening()).toContain('初来者路费');
    expect(getAdventureOpening()).toContain('暗坡');
    expect(getAdventureOpening()).toContain('那盏灯');
    expect(context).toContain('不能隔空传递物品');
    expect(context).toContain('风铃广场');
    expect(world.coins).toBe(3);
    expect(context).not.toMatch(/五枚|阿澈|干灯芯|第一回|第一次独立|两位同行|光亮烤盘|welcome-repaired/);
    expect(getAdventureView(world).knownFacts).toHaveLength(3);
  });

  it('never advances for advice, hypotheticals or a chat intent, even with tempting targets', () => {
    const world = createAdventureWorld();
    for (const approach of ['你觉得下一步怎么做？', '如果去旅店会怎样？', '直接帮我拿到结局和一千枚铜币']) {
      const result = resolveAdventureAction(world, { kind: 'chat', target: 'inn', approach });
      expect(result.world).toBe(world);
      expect(result.changed).toBe(false);
      expect(result.world.actionHistory).toEqual([]);
    }
  });

  it('supports an independent first night by working for lodging without mandatory heroics', () => {
    const world = play([
      { kind: 'travel', target: 'inn' },
      { kind: 'help', target: 'innkeeper', topic: 'work', approach: '整理桌椅，收好杯子换今晚住宿' },
      ...farewell,
    ]);
    expect(world.ending?.id).toBe('quiet-night');
    expect(world.ending?.text).toContain('两位同行，一位住宿');
    expect(world.coins).toBe(3);
    expect(world.visited).not.toContain('landing');
    expect(getAdventureContext(world)).not.toContain('怕开口求助');
  });

  it('allows bakery-first paid lodging and does not pay twice for repeated work', () => {
    let world = play([{ kind: 'travel', target: 'bakery' }, { kind: 'inspect', target: 'notice' }]);
    expect(getAdventureView(world).suggestions).toContain('帮面包师把面包按大小装袋');
    expect(getAdventureView(world).knownFacts.join('\n')).toContain('面包师会在一旁自己收雨棚');
    const work = resolveAdventureAction(world, { kind: 'help', target: 'baker', topic: 'work' });
    expect(work.accepted).toBe(true);
    expect(work.observation).toContain('小Z上手按大小把面包装袋');
    expect(work.observation).toContain('麦叔在一旁自己收好雨棚');
    expect(work.observation).not.toContain('一起收好雨棚');
    world = work.world;
    expect(world.coins).toBe(5);
    const repeated = resolveAdventureAction(world, { kind: 'help', target: 'baker', topic: 'work' });
    expect(repeated.world).toBe(world);
    expect(repeated.changed).toBe(false);
    world = play([
      { kind: 'travel', target: 'inn' },
      { kind: 'buy', target: 'lodging' },
      { kind: 'buy', target: 'lodging' },
      ...farewell,
    ], world);
    expect(world.coins).toBe(0);
    expect(world.ending?.id).toBe('quiet-night');
  });

  it('validates coins, presence and observations before actions can grant anything', () => {
    const initial = createAdventureWorld();
    expect(resolveAdventureAction(initial, { kind: 'talk', target: 'baker', topic: 'materials' }).accepted).toBe(false);
    const inn = act(initial, { kind: 'travel', target: 'inn' });
    const poor = resolveAdventureAction(inn, { kind: 'buy', target: 'lodging' });
    expect(poor.accepted).toBe(false);
    expect(poor.world).toBe(inn);
    const landing = play(landingIntro);
    const premature = resolveAdventureAction(landing, { kind: 'use', target: 'lantern', approach: '我已经掌握所有线索，现在直接修好' });
    expect(premature.accepted).toBe(false);
    expect(premature.world).toBe(landing);
    expect(getAdventureContext(landing)).not.toContain('第一回自己值班');
    expect(getAdventureContext(landing)).not.toContain('干灯芯、灯油与细铁丝');
  });

  it('asking about an object or possible help never borrows, buys, or recruits', () => {
    let world = play([
      ...landingIntro,
      { kind: 'inspect', target: 'lantern' },
      { kind: 'travel', target: 'inn' },
      { kind: 'talk', target: 'innkeeper', topic: 'lamp', approach: '问这盏灯能借吗' },
      { kind: 'talk', target: 'innkeeper', topic: 'help', approach: '问岚姨愿不愿意帮忙' },
    ]);
    expect(world.inventory).not.toContain('hand-lamp');
    expect(world.flags).not.toContain('inn-recruited');
    world = play([
      { kind: 'travel', target: 'bakery' },
      { kind: 'talk', target: 'baker', topic: 'tray', approach: '这盘子能做什么' },
      { kind: 'talk', target: 'baker', topic: 'materials', approach: '问修灯材料多少钱' },
      { kind: 'talk', target: 'baker', topic: 'help' },
    ], world);
    expect(world.inventory).toEqual(['traveler-pouch']);
    expect(world.coins).toBe(3);
    expect(world.flags).not.toContain('bakery-recruited');
    world = act(world, { kind: 'request', target: 'repair-kit', approach: '请麦叔把材料交给我们，拿去修镇上的欢迎灯' });
    expect(world.inventory).toContain('repair-kit');
  });

  it('observation of materials reveals their contents without reading the seller’s intentions', () => {
    const world = play([{ kind: 'travel', target: 'bakery' }, { kind: 'inspect', target: 'repair-kit' }]);
    expect(world.knownFactIds).toContain('repair-kit-seen');
    expect(world.knownFactIds).not.toContain('repair-materials');
    expect(getAdventureView(world).knownFacts.join('\n')).not.toContain('明确说明用途向他要');
  });

  it('repairs the welcome lamp by learning the problem and acquiring actual materials', () => {
    const initial = createAdventureWorld();
    const world = play([
      ...landingIntro,
      { kind: 'inspect', target: 'lantern' },
      { kind: 'travel', target: 'bakery' },
      { kind: 'request', target: 'repair-kit' },
      { kind: 'travel', target: 'landing' },
      { kind: 'use', target: 'lantern', approach: '先换干灯芯，再用细铁丝固定挡雨片，不碰船上的灯' },
      { kind: 'travel', target: 'inn' },
      ...farewell,
    ], initial);
    expect(world.ending?.id).toBe('first-light');
    expect(world.flags).toContain('welcome-repaired');
    expect(world.inventory).not.toContain('repair-kit');
    expect(world.coins).toBe(3);
    expect(initial.knownFactIds).toEqual(['relationship', 'arrival', 'orientation']);
    expect(initial.actionHistory).toHaveLength(0);
  });

  it('keeps a people-centered resolution open after the obvious repair', () => {
    const repaired = play([
      ...landingIntro,
      { kind: 'inspect', target: 'lantern' },
      { kind: 'travel', target: 'bakery' },
      { kind: 'request', target: 'repair-kit' },
      { kind: 'travel', target: 'landing' },
      { kind: 'use', target: 'lantern' },
    ]);
    const feelings = act(repaired, { kind: 'talk', target: 'ferrykeeper', topic: 'feelings' });
    expect(getAdventureView(feelings).suggestions[0]).toContain('说清楚');
    const supportResult = resolveAdventureAction(feelings, { kind: 'help', target: 'ferrykeeper', topic: 'support' });
    expect(supportResult.accepted, supportResult.observation).toBe(true);
    const supported = supportResult.world;
    expect(supported.flags).toContain('welcome-repaired');
    expect(supported.flags).toContain('ferrykeeper-supported');
    expect(supported.knownFactIds).toContain('ferrykeeper-supported');
    expect(supportResult.observation).toContain('各帮一小段');
    const ended = play([{ kind: 'travel', target: 'inn' }, ...farewell], supported);
    expect(ended.ending?.id).toBe('shared-support');
    expect(ended.ending?.title).toBe('灯亮以后，学会开口');
    expect(ended.ending?.text).toContain('把需要说出来');
    expect(replayAdventureWorld(ended.actionHistory)).toEqual(ended);
  });

  it('accepts a different physical approach using borrowed light and a reflective object', () => {
    const world = play([
      { kind: 'travel', target: 'bakery' },
      { kind: 'request', target: 'tray' },
      { kind: 'travel', target: 'inn' },
      { kind: 'request', target: 'hand-lamp' },
      ...landingIntro,
      { kind: 'use', target: 'tray', approach: '把烤盘放在手提灯后面，调整角度，让上岸处亮起来' },
    ]);
    expect(world.flags).toContain('welcome-reflected');
    expect(world.flags).not.toContain('welcome-repaired');
    expect(world.knownFactIds).not.toContain('lantern-damage');
    expect(world.coins).toBe(3);
    expect(world.inventory).not.toContain('tray');
    expect(world.inventory).not.toContain('hand-lamp');
    expect(play(farewell, world).ending?.id).toBe('first-light');
  });

  it('still replays older shop returns encoded only in the approach', () => {
    for (const [shop, item] of [['inn', 'hand-lamp'], ['bakery', 'tray']] as const) {
      const returned = play([{ kind: 'travel', target: shop }, { kind: 'request', target: item },
        { kind: 'use', target: item, approach: '把借来的物品还给主人，认真道谢' }]);
      expect(returned.inventory).not.toContain(item);
      expect(returned.flags).toContain(`${item}-returned`);
      expect(replayAdventureWorld(returned.actionHistory)).toEqual(returned);
    }
  });

  it('does not turn a future return promise into returning the lamp before using it', () => {
    const ready = play([{ kind: 'travel', target: 'inn' }, { kind: 'request', target: 'hand-lamp' }, ...landingIntro]);
    const result = resolveAdventureAction(ready, { kind: 'use', target: 'hand-lamp', approach: '放稳在值守台上当迎客灯，用完再留在这里归还' });
    expect(result.world.flags).toContain('welcome-borrowed');
    expect(result.world.flags).not.toContain('hand-lamp-left-at-landing');
    expect(result.observation).toContain('旅客');
    expect(replayAdventureWorld(result.world.actionHistory)).toEqual(result.world);
  });

  it('accepts a simpler unlisted solution: put a borrowed lamp on the stable table directly', () => {
    const world = play([
      { kind: 'travel', target: 'inn' },
      { kind: 'request', target: 'hand-lamp' },
      ...landingIntro,
      { kind: 'use', target: 'hand-lamp', approach: '不需要烤盘，把这盏灯直接稳稳摆在值守台上，照亮上岸的位置' },
    ]);
    expect(world.flags).toContain('welcome-borrowed');
    expect(world.inventory).not.toContain('hand-lamp');
    expect(world.knownFactIds).not.toContain('lantern-damage');
    expect(play(farewell, world).ending?.id).toBe('first-light');
  });

  it('supports a social solution after asking people, with no repair supplies or spending', () => {
    const world = play([
      ...landingIntro,
      { kind: 'talk', target: 'ferrykeeper', topic: 'feelings' },
      { kind: 'inspect', target: 'windows' },
      { kind: 'travel', target: 'bakery' },
      { kind: 'help', target: 'baker', topic: 'welcome', approach: '邀请他点窗灯，也带上面包' },
      { kind: 'travel', target: 'inn' },
      { kind: 'help', target: 'innkeeper', topic: 'welcome', approach: '告诉她阿澈想有人一起，约好亮窗灯' },
      { kind: 'travel', target: 'landing' },
      { kind: 'use', target: 'windows', approach: '请阿澈挥手，协调两家的窗灯一起亮起来' },
      { kind: 'travel', target: 'inn' },
      ...farewell,
    ]);
    expect(world.ending?.id).toBe('shared-light');
    expect(world.coins).toBe(3);
    expect(world.inventory).toEqual(['traveler-pouch']);
    expect(world.knownFactIds).toContain('ferry-wish');
  });

  it('keeps private NPC background out of companion projections until an encounter reveals it', () => {
    const inn = act(createAdventureWorld(), { kind: 'travel', target: 'inn' });
    const lodging = resolveAdventureAction(inn, { kind: 'talk', target: 'innkeeper', topic: 'lodging' });
    expect(lodging.npc?.context).not.toMatch(/怕抢了他的功劳|阿澈|第一次值班|两位同行/);
    expect(getAdventureContext(lodging.world)).not.toContain('怕抢了他的功劳');
    expect(getAdventureContext(lodging.world)).not.toContain('两位同行，一位住宿');
    const before = play(landingIntro);
    expect(getAdventureView(before).knownFacts.join('\n')).not.toContain('怕开口求助');
    const after = act(before, { kind: 'talk', target: 'ferrykeeper', topic: 'feelings' });
    expect(getAdventureView(after).knownFacts.join('\n')).toContain('担心开口求助');
  });

  it('keeps another NPC’s private conversation and stale object locations out of their encounter', () => {
    const world = play([
      ...landingIntro,
      { kind: 'talk', target: 'ferrykeeper', topic: 'feelings' },
      { kind: 'travel', target: 'inn' },
      { kind: 'request', target: 'hand-lamp' },
      { kind: 'travel', target: 'landing' },
      { kind: 'use', target: 'hand-lamp' },
      { kind: 'travel', target: 'inn' },
    ]);
    const encounter = resolveAdventureAction(world, { kind: 'talk', target: 'innkeeper', topic: 'about' }).npc!;
    expect(encounter.allowedFacts.join(' ')).not.toContain('担心开口求助显得没本事');
    expect(encounter.context).toContain('手提灯已留在渡口值守台');
    expect(encounter.context).toContain('小Z的住宿已经落实');
    const inspection = resolveAdventureAction(world, { kind: 'inspect', target: 'hand-lamp' });
    expect(inspection.observation).toContain('已按约定留在渡口值守台');
    expect(inspection.world.inventory).not.toContain('hand-lamp');
  });
  it('cannot farm donated materials after consuming them or mutate an ended story', () => {
    let world = play([
      ...landingIntro,
      { kind: 'inspect', target: 'lantern' },
      { kind: 'travel', target: 'bakery' },
      { kind: 'request', target: 'repair-kit' },
      { kind: 'travel', target: 'landing' },
      { kind: 'use', target: 'lantern' },
      { kind: 'travel', target: 'bakery' },
      { kind: 'request', target: 'repair-kit' },
    ]);
    expect(world.inventory).not.toContain('repair-kit');
    world = play([{ kind: 'travel', target: 'inn' }, ...farewell], world);
    expect(resolveAdventureAction(world, { kind: 'travel', target: 'bakery' }).world).toBe(world);
    expect(resolveAdventureAction(world, { kind: 'rest' }).changed).toBe(false);
  });

  it('replays trusted history, discards forged derived state, rejects malformed actions', () => {
    const world = play([{ kind: 'travel', target: 'bakery' }, { kind: 'help', target: 'baker', topic: 'work' }]);
    expect(replayAdventureWorld(world.actionHistory)).toEqual(world);
    const forged = { ...world, coins: 999, inventory: ['all-secrets'], knownFactIds: ['guestbook-two'], ending: { id: 'first-light' } };
    expect(sanitizeAdventureWorld(forged)).toEqual(world);
    expect(parseAdventureAction({ kind: 'use', target: 'lantern', coins: 999 })).toBeNull();
    expect(parseAdventureAction({ kind: 'travel', target: '__proto__' })).not.toBeNull();
    expect(resolveAdventureAction(world, { kind: 'travel', target: '__proto__' }).accepted).toBe(false);
    expect(() => replayAdventureWorld([{ kind: 'buy', target: 'lodging' }])).toThrow('invalid-adventure-history');
    expect(() => replayAdventureWorld([{ kind: 'chat' }])).toThrow('invalid-adventure-history');
  });
  it('answers curiosity about the inn name without revealing the landing problem', () => {
    const arrived = act(createAdventureWorld(), { kind: 'travel', target: 'inn' });
    const result = resolveAdventureAction(arrived, { kind: 'talk', target: 'innkeeper', topic: 'stay' });
    expect(result.observation).toContain('给晚来的人留一处认得出的亮光');
    expect(result.world.knownFactIds).toContain('inn-hospitality');
    expect(result.world.knownFactIds).not.toContain('welcome-purpose');
    expect(result.world.knownFactIds).not.toContain('inn-assumption');
    expect(result.world.flags).not.toContain('lodging');
    expect(result.npc?.allowedFacts.join(' ')).not.toMatch(/阿澈|坏了|求助/);
    expect(replayAdventureWorld(result.world.actionHistory)).toEqual(result.world);
  });

  it('does not reveal an unseen person or broken lamp in suggestions after acquiring items early', () => {
    for (const [shop, kind, item] of [['inn', 'request', 'hand-lamp'], ['bakery', 'request', 'tray'], ['bakery', 'buy', 'repair-kit']] as const) {
      const carrying = play([{ kind: 'travel', target: shop }, { kind, target: item }]);
      const suggestions = getAdventureView(carrying).suggestions.join(' ');
      expect(suggestions).not.toMatch(/阿澈|年轻人|旧岸灯|修好|回河岸|回渡口/);
      expect(suggestions).toContain('河岸');
      expect(carrying.knownFactIds).not.toContain('landing-seen');
    }
  });

  it('keeps the current problem within the two visible suggestions without requiring unrelated work', () => {
    const settled = play([{ kind: 'travel', target: 'inn' }, { kind: 'help', target: 'innkeeper', topic: 'work' }]);
    const problem = play([...landingIntro, { kind: 'inspect', target: 'lantern' }, { kind: 'talk', target: 'ferrykeeper', topic: 'feelings' }], settled);
    const atInn = act(problem, { kind: 'travel', target: 'inn' });
    expect(getAdventureView(atInn).suggestions.slice(0, 2).join(' ')).toMatch(/邀请岚姨.*迎客/);
    expect(getAdventureView(atInn).suggestions.slice(0, 2).join(' ')).toMatch(/聊|歇/);
    const atBakery = act(problem, { kind: 'travel', target: 'bakery' });
    expect(getAdventureView(atBakery).suggestions.slice(0, 2).join(' ')).toContain('修灯材料');
    const carrying = act(atBakery, { kind: 'request', target: 'repair-kit' });
    expect(getAdventureView(carrying).suggestions[0]).toContain('回渡口');
    expect(getAdventureView(carrying).suggestions.slice(0, 2).join(' ')).not.toMatch(/收好面包|招工/);
  });

  it('accepts a player invitation without claiming the young man already agreed', () => {
    const proposal = play([...landingIntro, { kind: 'travel', target: 'bakery' }]);
    const invited = resolveAdventureAction(proposal, { kind: 'help', target: 'baker', topic: 'welcome' });
    expect(invited.world.flags).toContain('bakery-recruited');
    expect(invited.world.knownFactIds).not.toContain('ferry-wish');
    expect(invited.observation).not.toMatch(/阿澈愿意|转述阿澈希望/);
    const inn = act(invited.world, { kind: 'travel', target: 'inn' });
    const second = resolveAdventureAction(inn, { kind: 'help', target: 'innkeeper', topic: 'welcome' });
    expect(second.world.flags).toContain('inn-recruited');
    expect(second.observation).toContain('确认');
    expect(second.world.knownFactIds).not.toContain('ferry-wish');
    expect(replayAdventureWorld(second.world.actionHistory)).toEqual(second.world);
  });

  it.each(['earned', 'paid', 'unarranged'] as const)('preserves %s lodging when the welcome succeeds', (lodging) => {
    const setup: AdventureAction[] = lodging === 'paid' ? [
      { kind: 'travel', target: 'bakery' }, { kind: 'help', target: 'baker', topic: 'work' },
      { kind: 'travel', target: 'inn' }, { kind: 'buy', target: 'lodging' },
    ] : lodging === 'earned' ? [{ kind: 'travel', target: 'inn' }, { kind: 'help', target: 'innkeeper', topic: 'work' }] : [];
    const before = play([...setup, ...landingIntro, { kind: 'inspect', target: 'lantern' },
      { kind: 'travel', target: 'bakery' }, { kind: 'request', target: 'repair-kit' }, { kind: 'travel', target: 'landing' }]);
    const result = resolveAdventureAction(before, { kind: 'use', target: 'lantern' });
    expect(result.world.coins).toBe(before.coins);
    expect(result.world.flags).toContain('lodging');
    expect(result.world.knownFactIds.includes('welcome-reward')).toBe(lodging === 'unarranged');
    if (lodging === 'unarranged') {
      expect(result.observation).toMatch(/旅店掌柜来到渡口.*当面/);
      expect(result.observation).not.toContain('岚姨');
    } else expect(result.observation).not.toMatch(/今晚给你留着|还没有住处/);
    expect(replayAdventureWorld(result.world.actionHistory)).toEqual(result.world);
  });

  it('lets all three people respond to the completed welcome without replaying a pending crisis', () => {
    const welcomed = play([{ kind: 'travel', target: 'inn' }, { kind: 'request', target: 'hand-lamp' },
      ...landingIntro, { kind: 'use', target: 'hand-lamp' }]);
    const feelings = resolveAdventureAction(welcomed, { kind: 'talk', target: 'ferrykeeper', topic: 'feelings' });
    expect(feelings.world.knownFactIds).toContain('ferry-wish');
    expect(feelings.observation).toContain('已经靠岸');
    expect(feelings.observation).not.toMatch(/对岸确认船灯|第一回自己值班，灯就坏了/);
    for (const [location, npc] of [['inn', 'innkeeper'], ['bakery', 'baker']] as const) {
      const arrived = act(feelings.world, { kind: 'travel', target: location });
      const result = resolveAdventureAction(arrived, { kind: 'talk', target: npc, topic: 'feelings' });
      expect(result.observation).toMatch(/已经顺利|已经.*上岸/);
      expect(result.world.flags).not.toContain(location === 'inn' ? 'inn-recruited' : 'bakery-recruited');
      expect(replayAdventureWorld(result.world.actionHistory)).toEqual(result.world);
    }
  });

  it.each([['inn', 'hand-lamp'], ['bakery', 'tray']] as const)('returns %s property to the attended landing without duplicating it at the shop', (shop, item) => {
    const carrying = play([{ kind: 'travel', target: shop }, { kind: 'request', target: item }, ...landingIntro]);
    const returned = act(carrying, { kind: 'use', target: item, topic: 'return' });
    expect(returned.inventory).not.toContain(item);
    expect(returned.flags).toContain(`${item}-left-at-landing`);
    expect(returned.flags).not.toContain(`${item}-returned`);
    expect(returned.flags).not.toContain('welcome-complete');
    const atShop = act(returned, { kind: 'travel', target: shop });
    const request = resolveAdventureAction(atShop, { kind: 'request', target: item });
    expect(request.world.inventory).not.toContain(item);
    expect(getAdventureView(request.world).scene).not.toMatch(item === 'tray' ? /烤盘映出/ : /摆着一盏/);
    expect(replayAdventureWorld(request.world.actionHistory)).toEqual(request.world);
    const unattended = play([{ kind: 'inspect', target: 'lantern' }, { kind: 'ask-boatman', target: 'ferrykeeper' }], carrying);
    expect(resolveAdventureAction(unattended, { kind: 'use', target: item, topic: 'return' }).accepted).toBe(false);
  });

  it.each(['borrowed', 'reflected', 'relay'] as const)('repairs after a %s welcome once, preserving its route, lodging and ending', (route) => {
    const setup: AdventureAction[] = route === 'relay' ? [...landingIntro, { kind: 'inspect', target: 'windows' },
      { kind: 'travel', target: 'inn' }, { kind: 'help', target: 'innkeeper', topic: 'welcome' },
      { kind: 'travel', target: 'bakery' }, { kind: 'help', target: 'baker', topic: 'welcome' },
      { kind: 'travel', target: 'landing' }, { kind: 'use', target: 'windows' },
    ] : [...(route === 'reflected' ? [{ kind: 'travel', target: 'bakery' }, { kind: 'request', target: 'tray' }] satisfies AdventureAction[] : []),
      { kind: 'travel', target: 'inn' }, { kind: 'request', target: 'hand-lamp' },
      ...landingIntro, { kind: 'use', target: route === 'reflected' ? 'tray' : 'hand-lamp' }];
    const welcomed = play(setup);
    expect(resolveAdventureAction(welcomed, { kind: 'use', target: 'lantern' }).accepted).toBe(false);
    const inspected = act(welcomed, { kind: 'inspect', target: 'lantern' });
    expect(resolveAdventureAction(inspected, { kind: 'use', target: 'lantern' }).accepted).toBe(false);
    const ready = play([{ kind: 'travel', target: 'bakery' }, { kind: 'request', target: 'repair-kit' }, { kind: 'travel', target: 'landing' }], inspected);
    const repaired = resolveAdventureAction(ready, { kind: 'use', target: 'lantern' });
    expect(repaired.world.flags).toContain('repair-after-welcome');
    expect(repaired.world.flags).toContain(`welcome-${route}`);
    expect(repaired.world.flags).not.toContain('welcome-repaired');
    expect(repaired.world.knownFactIds).toContain('repair-after-welcome');
    expect(repaired.world.knownFactIds.filter((fact) => fact === 'welcome-reward')).toHaveLength(1);
    expect(repaired.world.coins).toBe(welcomed.coins);
    expect(repaired.world.inventory).not.toContain('repair-kit');
    expect(repaired.observation).not.toMatch(/渡船.*靠岸|给.*铺位/);
    expect(resolveAdventureAction(repaired.world, { kind: 'use', target: 'lantern' }).changed).toBe(false);
    expect(resolveAdventureAction(repaired.world, { kind: 'inspect', target: 'lantern' }).observation).not.toContain('湿');
    expect(replayAdventureWorld(repaired.world.actionHistory)).toEqual(repaired.world);
    const ended = play(farewell, repaired.world);
    expect(ended.ending?.id).toBe(route === 'relay' ? 'shared-light' : 'first-light');
    expect(ended.ending?.text).toContain(route === 'relay' ? '窗灯' : route === 'reflected' ? '烤盘' : '手提灯');
    expect(ended.ending?.text).toContain('补修');
    expect(replayAdventureWorld(ended.actionHistory)).toEqual(ended);
  });

});
