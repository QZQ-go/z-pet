import { describe, expect, it } from 'vitest';
import { createAdventureRun, createAdventureStore, parseAdventureRun } from './store';
import { resolveAdventureAction } from './world';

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
});
