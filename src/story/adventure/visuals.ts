import { ITEM_LABELS, LOCATION_LABELS } from './content';
import { adventureNpcLabel } from './knowledge';
import type { AdventureLocation, AdventureNpcId, AdventureWorld } from './types';

export type AdventureArtKey =
  | 'square-dusk' | 'square-night' | 'inn-dusk' | 'inn-night'
  | 'bakery-dusk' | 'bakery-night' | 'landing-dusk' | 'landing-night'
  | 'inn-relay' | 'bakery-relay'
  | 'landing-repaired' | 'landing-reflected' | 'landing-borrowed' | 'landing-relay'
  | AdventureNpcId | 'traveler-pouch' | 'bread' | 'repair-kit' | 'hand-lamp' | 'tray' | 'lantern-damage'
  | 'arrival' | 'inn-work' | 'bakery-work' | 'quiet-night' | 'guestbook';

export type AdventureVisual = { key: AdventureArtKey; src: string; title: string; description: string };
export type AdventureVisuals = {
  scene: AdventureVisual;
  presentNpc?: AdventureVisual;
  characters: AdventureVisual[];
  items: AdventureVisual[];
  discoveries: AdventureVisual[];
  memories: AdventureVisual[];
  moment?: AdventureVisual;
};

// Vite owns these URLs in both desktop builds and browser previews. The artwork
// is presentation only: saves continue to persist the verified world/history.
const art = import.meta.glob<string>('../../assets/story/windbell/*.webp', { eager: true, query: '?url', import: 'default' });
const visual = (key: AdventureArtKey, title: string, description: string): AdventureVisual => ({
  key, title, description, src: art[`../../assets/story/windbell/${key}.webp`] ?? '',
});
// Only opening facts are used on the book cover, before a journey is created.
export const ADVENTURE_COVER = visual('square-dusk', '风铃镇', '雨后的风铃广场，旅店与面包房亮着暖光。');
export const ADVENTURE_ARRIVAL = visual('arrival', '最初的接通', '小Z站在陌生的广场，扶着仍然接通的浮窗。');
const npcLocations: Record<AdventureNpcId, AdventureLocation> = { innkeeper: 'inn', baker: 'bakery', ferrykeeper: 'landing' };
const npcDescriptions: Record<AdventureNpcId, string> = {
  innkeeper: '留灯旅店里见到的掌柜。', baker: '在麦穗面包房里忙碌的面包师。', ferrykeeper: '河岸渡口见到的年轻人。',
};
const itemDescriptions: Record<string, string> = {
  'traveler-pouch': '初到广场时领到的帆布钱袋。里面的铜币数量记在手记中。',
  bread: '从面包房买来的圆面包。', 'repair-kit': '干灯芯、灯油与细铁丝。',
  'hand-lamp': '借来的一盏带玻璃罩的手提灯。', tray: '借来的烤盘，金属表面能反射光线。',
};
const routes = ['repaired', 'reflected', 'borrowed', 'relay'] as const;
const routeCaptions = {
  repaired: ['重新亮起的岸灯', '那一晚，我们换好灯芯、固定挡雨片，让欢迎灯重新亮起。'],
  reflected: ['烤盘接住的灯光', '那一晚，借来的手提灯和烤盘在值守台上接住暖光；旧岸灯仍未修好。'],
  borrowed: ['借来的一盏暖光', '那一晚，借来的手提灯放上值守台，迎接了新旅客；旧岸灯仍未修好。'],
  relay: ['临河窗里的灯', '那一晚，旅店与面包房亮起临河窗灯，一起迎接新旅客；旧岸灯仍未修好。'],
} as const;

/** Accept only canonical world projections. Generated dialogue, notes and NPC
 * guesses are deliberately absent from this API and cannot reveal artwork. */
export function getAdventureVisuals(world: AdventureWorld): AdventureVisuals {
  const knows = (fact: string) => world.knownFactIds.includes(fact);
  const has = (flag: string) => world.flags.includes(flag);
  const night = world.phase !== 'dusk';
  const route = has('welcome-complete') ? routes.find((candidate) => has(`welcome-${candidate}`) && knows(`welcome-${candidate}`)) : undefined;
  const repairedAfterWelcome = has('repair-after-welcome') && knows('repair-after-welcome');
  const repairMemory = repairedAfterWelcome ? visual('landing-repaired', '迎客之后补修的岸灯', '先前的办法已经迎来了旅客，之后我们才换好灯芯、固定挡雨片，补修旧岸灯。') : undefined;
  const scene = world.location === 'landing' && repairMemory ? repairMemory
    : world.location === 'landing' && route
    ? visual(`landing-${route}`, routeCaptions[route][0], routeCaptions[route][1])
    : route === 'relay' && (world.location === 'inn' || world.location === 'bakery')
      ? visual(`${world.location}-relay`, `${LOCATION_LABELS[world.location]} · 临河窗灯`, '迎接结束后，临河窗边的灯仍然亮着。')
    : visual(`${world.location}-${night ? 'night' : 'dusk'}`, `${LOCATION_LABELS[world.location]} · ${night ? '夜间' : '雨后傍晚'}`, `${night ? '夜色里' : '雨后傍晚'}的${LOCATION_LABELS[world.location]}。`);
  const characters = (Object.keys(npcLocations) as AdventureNpcId[])
    .filter((id) => knows(`${npcLocations[id]}-seen`))
    .map((id) => visual(id, adventureNpcLabel(world, id), npcDescriptions[id]));
  const presentNpc = characters.find((entry) => npcLocations[entry.key as AdventureNpcId] === world.location
    && !(entry.key === 'ferrykeeper' && has('ferrykeeper-boatman-away') && !has('ferrykeeper-boatman-returned')));
  const items = world.inventory.filter((id) => id in itemDescriptions)
    .map((id) => visual(id as AdventureArtKey, ITEM_LABELS[id], itemDescriptions[id]));
  const discoveries: AdventureVisual[] = [];
  if (knows('lantern-damage')) discoveries.push(visual('lantern-damage', '检查时的岸灯', '当时近看才发现：旧灯芯被雨浸湿，侧面挡雨片松脱。'));
  if ((knows('repair-kit-seen') || knows('repair-materials')) && !world.inventory.includes('repair-kit')) {
    discoveries.push(visual('repair-kit', '见过的修灯材料', '干灯芯、灯油和细铁丝。曾经了解过的物件，不表示现在持有。'));
  }
  const memories: AdventureVisual[] = [];
  if (knows('arrival')) memories.push(visual('arrival', '最初的接通', '刚到风铃广场时，我们隔着通话窗口重新听见了彼此。'));
  if (has('inn-work-done') && knows('lodging-earned')) memories.push(visual('inn-work', '整理好餐厅的那一刻', '我们整理了餐桌、椅子和杯子，换来今晚安心的住处。'));
  if (has('bakery-work-done') && knows('bakery-helped')) memories.push(visual('bakery-work', '面包房里的一次帮忙', '我们帮忙按大小装好面包，麦叔自己收好雨棚，挣到了两枚铜币。'));
  if (route) memories.push(visual(`landing-${route}`, routeCaptions[route][0], repairedAfterWelcome ? routeCaptions[route][1].replace('旧岸灯仍未修好', '迎接时旧岸灯还未修好') : routeCaptions[route][1]));
  if (repairMemory) memories.push(repairMemory);
  if (has('night-prepared') || world.ending?.id === 'quiet-night') memories.push(visual('quiet-night', '炉边夜话', '铺好软被，把通话窗口挪近，慢慢聊起一起走过的这一夜。'));
  if (world.ending && knows('guestbook-two')) memories.push(visual('guestbook', '客簿上的同行者', '道过晚安以后，客簿留下了“两位同行，一位住宿”。'));
  const lastAction = world.actionHistory[world.actionHistory.length - 1];
  const workAction = lastAction?.kind === 'help' && !(['welcome', 'help'].includes(lastAction.topic ?? '') && knows('welcome-purpose'));
  const momentKey = world.ending ? 'guestbook' : has('night-prepared') ? 'quiet-night'
    : workAction && lastAction.target === 'innkeeper' && world.location === 'inn' && has('inn-work-done') ? 'inn-work'
    : workAction && lastAction.target === 'baker' && world.location === 'bakery' && has('bakery-work-done') ? 'bakery-work'
    : repairMemory && lastAction && ['use', 'help', 'inspect'].includes(lastAction.kind) && ['lantern', 'repair-kit'].includes(lastAction.target ?? '') ? 'landing-repaired'
    : lastAction?.kind === 'inspect' && lastAction.target === 'lantern' && knows('lantern-damage') && !has('welcome-repaired') ? 'lantern-damage'
    : lastAction && ['request', 'buy', 'inspect'].includes(lastAction.kind) ? lastAction.target : undefined;
  return { scene, presentNpc, characters, items, discoveries, memories,
    moment: [...memories, ...discoveries, ...items].find((entry) => entry.key === momentKey) };
}
