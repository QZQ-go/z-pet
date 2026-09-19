import { describe, expect, it } from 'vitest';
import { createAdventureRun, createAdventureStore, parseAdventureRun, reopenAdventureRun } from './store';
import { resolveAdventureAction } from './world';
import type { AdventureAction } from './types';

const memory = () => {
  const data = new Map<string, string>();
  return { data, getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
};

describe('adventure saves', () => {
  it('restores real world state from verified actions and keeps first chapter separate', () => {
    const storage = memory(); storage.setItem('z-pet.story.v1.suite', 'untouched');
    const store = createAdventureStore(storage, 'suite'); expect(store.read()).toEqual([]);
    const run = createAdventureRun('suite', '同伴', 'run-1');
    run.world = resolveAdventureAction(run.world, { kind: 'travel', target: 'inn' }).world;
    run.notes = '下次问问房价'; store.write([run]);
    const restored = createAdventureStore(storage, 'suite').read()[0];
    expect(restored.world.location).toBe('inn'); expect(restored.notes).toBe(run.notes);
    expect(storage.getItem('z-pet.story.v1.suite')).toBe('untouched');
    expect(createAdventureStore(storage, 'other-suite').read()).toEqual([]);
  });
  it('rejects fabricated rewards and foreign suite saves', () => {
    const run = createAdventureRun('suite', '搭档', 'run-1');
    expect(parseAdventureRun({ ...run, world: { ...run.world, coins: 999 } }, 'suite').world.coins).toBe(3);
    expect(() => parseAdventureRun(run, 'other-suite')).toThrow();
    // Authored prose can be polished without invalidating already-saved journeys.
    expect(parseAdventureRun({ ...run, messages: [{ ...run.messages[0], text: '旧版本的开场' }] }, 'suite').messages[0].text).toBe('旧版本的开场');
    expect(() => parseAdventureRun({ ...run, messages: [{ ...run.messages[0], kind: 'dialogue' }] }, 'suite')).toThrow();
  });
  it('preserves corrupt and future saves instead of replacing them', () => {
    const storage = memory(); const raw = '{"version":99,"runs":[]}'; storage.setItem('z-pet.story.v2.suite', raw);
    const store = createAdventureStore(storage, 'suite');
    expect(() => store.read()).toThrow(); expect(() => store.write([])).toThrow();
    expect(storage.getItem('z-pet.story.v2.suite')).toBe(raw);
  });
  it('refuses overwriting another window and can retry a transient write failure', () => {
    const storage = memory(); const a = createAdventureStore(storage, 'suite'); const b = createAdventureStore(storage, 'suite');
    a.read(); b.read(); a.write([createAdventureRun('suite', '搭档', 'a')]);
    expect(() => b.write([])).toThrow('adventure-store-conflict');
    let fail = true;
    const flaky = createAdventureStore({ getItem: storage.getItem, setItem(key, value) { if (fail) throw new Error('quota'); storage.setItem(key, value); } }, 'suite');
    const runs = flaky.read(); expect(() => flaky.write(runs)).toThrow('quota');
    fail = false; flaky.write(runs); expect(flaky.read()).toHaveLength(1);
  });

  it('reopens a separate pre-farewell journey and preserves the complete original', () => {
    const source = createAdventureRun('suite', '同伴', 'finished');
    const act = (action: AdventureAction) => {
      const result = resolveAdventureAction(source.world, action);
      expect(result.accepted).toBe(true);
      source.world = result.world;
    };
    act({ kind: 'travel', target: 'inn' });
    act({ kind: 'help', target: 'innkeeper', topic: 'work' });
    act({ kind: 'rest', target: 'lodging' });
    act({ kind: 'travel', target: 'landing' });
    const beforeFarewell = structuredClone(source.world);
    act({ kind: 'prepare-night', target: 'lodging' });
    act({ kind: 'finish-night', target: 'lodging' });
    source.notes = '想再去看看面包房';
    source.messages.push(
      { id: 'before-chat', role: 'user', kind: 'dialogue', text: '今晚就睡了' },
      { id: 'ending-prose', role: 'assistant', kind: 'observation', text: source.world.ending!.text },
      { id: 'after-chat', role: 'assistant', kind: 'dialogue', text: '两位同行，一位住宿，刚才的结局真好。' },
    );
    const original = structuredClone(source);
    const reopened = reopenAdventureRun(source, 'continued');
    expect(source).toEqual(original);
    expect(reopened.id).toBe('continued');
    expect(reopened.world).toEqual(beforeFarewell);
    expect(reopened.world.ending).toBeUndefined();
    expect(reopened.world.knownFactIds).not.toContain('guestbook-two');
    expect(reopened.address).toBe('同伴');
    expect(reopened.notes).toBe(source.notes);
    expect(reopened.messages).toHaveLength(2);
    expect(reopened.messages[0]).toEqual({ ...source.messages[0], id: 'continued:opening' });
    expect(reopened.messages[1].text).toContain('河岸渡口');
    expect(reopened.messages[1].text).toContain('原旅途的结局和完整对话已保留');
    expect(reopened.messages.some((message) => message.text.includes('两位同行，一位住宿'))).toBe(false);
    const storage = memory(); const store = createAdventureStore(storage, 'suite'); store.read();
    store.write([source, reopened]);
    expect(store.read()).toEqual([source, reopened]);
  });

  it.each(['rest', 'finish-night'] as const)('reopens a legacy %s ending through verified action migration', (kind) => {
    const source = createAdventureRun('suite', '搭档', `legacy-${kind}`);
    source.world = resolveAdventureAction(source.world, { kind: 'travel', target: 'inn' }).world;
    source.world = resolveAdventureAction(source.world, { kind: 'help', target: 'innkeeper', topic: 'work' }).world;
    const beforeFarewell = structuredClone(source.world);
    delete source.world.progressionVersion;
    source.world.actionHistory.push({ kind, target: 'lodging' });
    // The legacy derived snapshot is not authoritative, even when tampered with.
    source.world.coins = 999;
    source.world.flags.push('invented-reward');
    const original = structuredClone(source);
    const reopened = reopenAdventureRun(source, `continued-${kind}`);
    expect(source).toEqual(original);
    expect(reopened.world).toEqual(beforeFarewell);
    expect(reopened.world.ending).toBeUndefined();
    expect(reopened.world.flags).not.toContain('invented-reward');
    expect(reopened.world.coins).toBe(beforeFarewell.coins);
  });

  it('reopens before the latest farewell after an earlier change of plans', () => {
    const source = createAdventureRun('suite', '搭档', 'changed-plans');
    for (const action of [
      { kind: 'travel', target: 'inn' }, { kind: 'help', target: 'innkeeper', topic: 'work' },
      { kind: 'prepare-night', target: 'lodging' }, { kind: 'travel', target: 'bakery' },
    ] as const) source.world = resolveAdventureAction(source.world, action).world;
    const beforeFarewell = structuredClone(source.world);
    for (const action of [{ kind: 'prepare-night', target: 'lodging' }, { kind: 'finish-night', target: 'lodging' }] as const) {
      source.world = resolveAdventureAction(source.world, action).world;
    }
    const reopened = reopenAdventureRun(source, 'continued');
    expect(reopened.world).toEqual(beforeFarewell);
    expect(reopened.world.location).toBe('bakery');
  });

  it('rejects reopening unfinished or merely fabricated endings and reusing the original id', () => {
    const source = createAdventureRun('suite', '搭档', 'run');
    expect(() => reopenAdventureRun(source)).toThrow('adventure-cannot-reopen');
    source.world.ending = { id: 'quiet-night', title: '伪造的结局', text: '尚未发生' };
    expect(() => reopenAdventureRun(source)).toThrow('adventure-cannot-reopen');
    source.world = resolveAdventureAction(createAdventureRun('suite', '搭档').world, { kind: 'travel', target: 'inn' }).world;
    for (const action of [{ kind: 'help', target: 'innkeeper', topic: 'work' }, { kind: 'prepare-night', target: 'lodging' }, { kind: 'finish-night', target: 'lodging' }] as const) {
      source.world = resolveAdventureAction(source.world, action).world;
    }
    expect(() => reopenAdventureRun(source, source.id)).toThrow('adventure-cannot-reopen');
  });
});
