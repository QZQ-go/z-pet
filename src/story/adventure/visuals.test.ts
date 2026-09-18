import { describe, expect, it } from 'vitest';
import { getAdventureVisuals } from './visuals';
import { createAdventureWorld, replayAdventureWorld, resolveAdventureAction } from './world';
import { createAdventureRun, reopenAdventureRun } from './store';
import type { AdventureAction, AdventureWorld } from './types';

function play(actions: AdventureAction[], world: AdventureWorld = createAdventureWorld()) {
  for (const action of actions) {
    const result = resolveAdventureAction(world, action);
    expect(result.accepted, result.observation).toBe(true);
    world = result.world;
  }
  return world;
}
const landing: AdventureAction[] = [{ kind: 'travel', target: 'landing' }, { kind: 'talk', target: 'ferrykeeper', topic: 'welcome' }];
const lodging: AdventureAction[] = [{ kind: 'travel', target: 'inn' }, { kind: 'help', target: 'innkeeper', topic: 'work' }];
const farewell: AdventureAction[] = [{ kind: 'prepare-night' }, { kind: 'finish-night' }];

describe('Windbell visual knowledge and continuity', () => {
  it('starts with only the known square, arrival and owned pouch', () => {
    const visuals = getAdventureVisuals(createAdventureWorld());
    expect(visuals.scene.key).toBe('square-dusk');
    expect(visuals.presentNpc).toBeUndefined();
    expect(visuals.characters).toEqual([]);
    expect(visuals.items.map((item) => item.key)).toEqual(['traveler-pouch']);
    expect(visuals.discoveries).toEqual([]);
    expect(visuals.memories.map((item) => item.key)).toEqual(['arrival']);
    expect(JSON.stringify(visuals)).not.toMatch(/阿澈|岚姨|麦叔|灯芯|客簿/);
  });

  it('reveals appearance on arrival and a name only after meeting, with no material contents', () => {
    const seen = play([{ kind: 'travel', target: 'bakery' }]);
    const visuals = getAdventureVisuals(seen);
    expect(visuals.presentNpc?.title).toBe('面包师');
    expect(visuals.characters.map((item) => item.title)).toEqual(['面包师']);
    expect(JSON.stringify(visuals)).not.toMatch(/麦叔|灯芯|铁丝|灯油/);
    const met = play([{ kind: 'talk', target: 'baker' }], seen);
    expect(getAdventureVisuals(met).presentNpc?.title).toBe('麦叔');
    const inspected = play([{ kind: 'inspect', target: 'repair-kit' }], seen);
    expect(getAdventureVisuals(inspected).discoveries.map((item) => item.key)).toEqual(['repair-kit']);
    expect(getAdventureVisuals(inspected).items.map((item) => item.key)).not.toContain('repair-kit');
  });

  it('keeps the shore-lamp fault unseen until inspection and hides the absent young man', () => {
    const met = play(landing);
    expect(getAdventureVisuals(met).discoveries).toEqual([]);
    const inspected = play([{ kind: 'inspect', target: 'lantern' }], met);
    expect(getAdventureVisuals(inspected).moment?.key).toBe('lantern-damage');
    const away = play([{ kind: 'ask-boatman', target: 'ferrykeeper' }], inspected);
    const visuals = getAdventureVisuals(away);
    expect(visuals.scene.key).toBe('landing-night');
    expect(visuals.presentNpc).toBeUndefined();
    expect(visuals.characters.map((item) => item.title)).toContain('阿澈');
    const returned = play([{ kind: 'wait', target: 'ferrykeeper-return' }], away);
    expect(getAdventureVisuals(returned).presentNpc?.key).toBe('ferrykeeper');
  });

  it.each([
    ['repaired', [...landing, { kind: 'inspect', target: 'lantern' }, { kind: 'travel', target: 'bakery' }, { kind: 'request', target: 'repair-kit' }, { kind: 'travel', target: 'landing' }, { kind: 'use', target: 'lantern' }]],
    ['borrowed', [{ kind: 'travel', target: 'inn' }, { kind: 'request', target: 'hand-lamp' }, ...landing, { kind: 'use', target: 'hand-lamp' }]],
    ['reflected', [{ kind: 'travel', target: 'bakery' }, { kind: 'request', target: 'tray' }, { kind: 'travel', target: 'inn' }, { kind: 'request', target: 'hand-lamp' }, ...landing, { kind: 'use', target: 'tray' }]],
    ['relay', [...landing, { kind: 'inspect', target: 'windows' }, { kind: 'travel', target: 'bakery' }, { kind: 'help', target: 'baker', topic: 'welcome' }, { kind: 'travel', target: 'inn' }, { kind: 'help', target: 'innkeeper', topic: 'welcome' }, { kind: 'travel', target: 'landing' }, { kind: 'use', target: 'windows' }]],
  ] as [string, AdventureAction[]][])('preserves the %s solution in current scenery, replay and memories', (route, actions) => {
    const world = play(actions);
    const visuals = getAdventureVisuals(world);
    expect(visuals.scene.key).toBe(`landing-${route}`);
    expect(visuals.memories.filter((item) => item.key.startsWith('landing-')).map((item) => item.key)).toEqual([`landing-${route}`]);
    if (route !== 'repaired') expect(visuals.scene.description).toContain('旧岸灯仍未修好');
    expect(visuals.items.map((item) => item.key)).toEqual(['traveler-pouch']);
    expect(visuals.memories.map((item) => item.key)).not.toContain('guestbook');
    expect(getAdventureVisuals(replayAdventureWorld(world.actionHistory))).toEqual(visuals);
    const revisited = play([{ kind: 'travel', target: 'square' }, { kind: 'travel', target: 'landing' }], world);
    expect(getAdventureVisuals(revisited).scene.key).toBe(`landing-${route}`);
    for (const location of ['inn', 'bakery']) {
      const indoors = play([{ kind: 'travel', target: location }], world);
      expect(getAdventureVisuals(indoors).scene.key).toBe(`${location}-${route === 'relay' ? 'relay' : 'night'}`);
    }
  });

  it('removes returned or eaten items from the pocket, and uses history captions for observed objects', () => {
    const carrying = play([{ kind: 'travel', target: 'inn' }, { kind: 'request', target: 'hand-lamp' }]);
    expect(getAdventureVisuals(carrying).items.map((item) => item.key)).toContain('hand-lamp');
    const returned = play([{ kind: 'use', target: 'hand-lamp', topic: 'return' }], carrying);
    expect(getAdventureVisuals(returned).items.map((item) => item.key)).not.toContain('hand-lamp');
    const bread = play([{ kind: 'travel', target: 'bakery' }, { kind: 'buy', target: 'bread' }], returned);
    expect(getAdventureVisuals(bread).items.map((item) => item.key)).toContain('bread');
    const eaten = play([{ kind: 'use', target: 'bread' }], bread);
    expect(getAdventureVisuals(eaten).items.map((item) => item.key)).not.toContain('bread');
  });

  it('credits bakery bagging to the pair without assigning the awning to them', () => {
    const world = play([{ kind: 'travel', target: 'bakery' }, { kind: 'help', target: 'baker', topic: 'work' }]);
    const memory = getAdventureVisuals(world).memories.find((item) => item.key === 'bakery-work');
    expect(memory?.description).toContain('我们帮忙按大小装好面包');
    expect(memory?.description).toContain('麦叔自己收好雨棚');
    expect(memory?.description).not.toContain('我们帮忙收好雨棚');
  });

  it('does not turn a short rest into a farewell and forgets farewell artwork when reopened', () => {
    const settled = play(lodging);
    expect(getAdventureVisuals(settled).moment?.key).toBe('inn-work');
    const rested = play([{ kind: 'rest', target: 'lodging' }], settled);
    expect(getAdventureVisuals(rested).memories.map((item) => item.key)).not.toContain('quiet-night');
    const prepared = play([farewell[0]], rested);
    expect(getAdventureVisuals(prepared).moment?.key).toBe('quiet-night');
    expect(getAdventureVisuals(prepared).memories.map((item) => item.key)).not.toContain('guestbook');
    const explored = play([{ kind: 'travel', target: 'square' }], prepared);
    expect(getAdventureVisuals(explored).memories.map((item) => item.key)).not.toContain('quiet-night');
    const ending = play(farewell, rested);
    expect(getAdventureVisuals(ending).moment?.key).toBe('guestbook');
    const reopened = reopenAdventureRun({ ...createAdventureRun('test', '搭档'), world: ending });
    const keys = getAdventureVisuals(reopened.world).memories.map((item) => item.key);
    expect(keys).toContain('inn-work');
    expect(keys).not.toContain('quiet-night');
    expect(keys).not.toContain('guestbook');
  });
  it('shows a later repair while preserving the original welcome picture and chronology', () => {
    const world = play([{ kind: 'travel', target: 'inn' }, { kind: 'request', target: 'hand-lamp' }, ...landing,
      { kind: 'use', target: 'hand-lamp' }, { kind: 'inspect', target: 'lantern' },
      { kind: 'travel', target: 'bakery' }, { kind: 'request', target: 'repair-kit' },
      { kind: 'travel', target: 'landing' }, { kind: 'use', target: 'lantern' }]);
    const visuals = getAdventureVisuals(world);
    expect(visuals.scene.key).toBe('landing-repaired');
    expect(visuals.moment?.key).toBe('landing-repaired');
    expect(visuals.memories.filter((item) => item.key.startsWith('landing-')).map((item) => item.key)).toEqual(['landing-borrowed', 'landing-repaired']);
    expect(visuals.memories.find((item) => item.key === 'landing-borrowed')?.description).toContain('迎接时');
    const inspected = play([{ kind: 'inspect', target: 'lantern' }], world);
    expect(getAdventureVisuals(inspected).moment?.key).toBe('landing-repaired');
    expect(getAdventureVisuals(replayAdventureWorld(world.actionHistory))).toEqual(visuals);
    const ended = play(farewell, world);
    expect(getAdventureVisuals(ended).memories.map((item) => item.key)).toEqual(expect.arrayContaining(['landing-borrowed', 'landing-repaired', 'guestbook']));
  });

});
