import type {
  AdventureAction, AdventureActionKind, AdventureControl, AdventureEncounter, AdventureLocation,
  AdventureNpcId, AdventureResolution, AdventureView, AdventureWorld,
} from './types';
import { adventureNpcLabel, adventurePublicText, knowsAdventureNpc } from './knowledge';
import { ADVENTURE_OPENING, FACTS, ITEM_LABELS, LOCATION_LABELS, NPCS, SCENES } from './content';

export type { AdventureAction, AdventureWorld, AdventureResolution, AdventureView, AdventureEncounter } from './types';

export const ADVENTURE_ID = 'windbell-first-light';
export const ADVENTURE_TITLE = '风铃镇的第一盏灯';
export const ADVENTURE_ACTION_LIMIT = 160;

const ACTION_KINDS: readonly AdventureActionKind[] = ['chat', 'travel', 'inspect', 'talk', 'request', 'help', 'buy', 'use', 'rest', 'ask-boatman', 'wait', 'prepare-night', 'finish-night'];
const PHASE_LABELS = { dusk: '第一夜 · 傍晚', night: '第一夜 · 夜间', ended: '第一夜 · 本篇已完成' } as const;

/** Reject instructions posing as world patches. Only bounded intent data crosses this boundary. */
export function parseAdventureAction(value: unknown): AdventureAction | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const action = value as Record<string, unknown>;
  if (Object.keys(action).some((key) => !['kind', 'target', 'topic', 'approach'].includes(key))
    || !ACTION_KINDS.includes(action.kind as AdventureActionKind)) return null;
  const result: AdventureAction = { kind: action.kind as AdventureActionKind };
  for (const key of ['target', 'topic', 'approach'] as const) {
    const field = action[key];
    if (field === undefined) continue;
    if (typeof field !== 'string' || field.length > (key === 'approach' ? 600 : 120)) return null;
    if (field.trim()) result[key] = field.trim();
  }
  return result;
}

const LOCATIONS = LOCATION_LABELS;
const NPC_LOCATIONS: Record<AdventureNpcId, AdventureLocation> = {
  innkeeper: 'inn', baker: 'bakery', ferrykeeper: 'landing',
};

function isLocation(value: unknown): value is AdventureLocation {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(LOCATIONS, value);
}

function isNpc(value: unknown): value is AdventureNpcId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(NPC_LOCATIONS, value);
}

function has(world: AdventureWorld, flag: string): boolean { return world.flags.includes(flag); }
function knows(world: AdventureWorld, fact: string): boolean { return world.knownFactIds.includes(fact); }
function owns(world: AdventureWorld, item: string): boolean { return world.inventory.includes(item); }
function lampRepaired(world: AdventureWorld): boolean { return has(world, 'welcome-repaired') || has(world, 'repair-after-welcome'); }
function addUnique(items: string[], item: string): void { if (!items.includes(item)) items.push(item); }
function learn(world: AdventureWorld, ...facts: string[]): void { facts.forEach((fact) => addUnique(world.knownFactIds, fact)); }
function flag(world: AdventureWorld, value: string): void { addUnique(world.flags, value); }
function take(world: AdventureWorld, item: string): void { world.inventory = world.inventory.filter((entry) => entry !== item); }

function ferrykeeperAway(world: AdventureWorld): boolean {
  return has(world, 'ferrykeeper-boatman-away') && !has(world, 'ferrykeeper-boatman-returned');
}

function npcPresent(world: AdventureWorld, id: AdventureNpcId): boolean {
  return NPC_LOCATIONS[id] === world.location && !(id === 'ferrykeeper' && ferrykeeperAway(world));
}

/** These projections are persisted for inspection, but verified actions remain authoritative. */
function projectProgress(world: AdventureWorld): void {
  world.phase = world.ending ? 'ended'
    : has(world, 'lodging') || has(world, 'ferrykeeper-boatman-away') || has(world, 'welcome-complete') ? 'night' : 'dusk';
  if (!world.ending && ferrykeeperAway(world)) {
    world.pendingEvent = {
      id: 'ferrykeeper-return', label: '等阿澈回来', location: 'landing', npcId: 'ferrykeeper',
      description: '阿澈正在渡口外侧询问船工。点击“等阿澈回来”推进这段等待；聊天与现实时间不会自动让他返回。',
    };
  } else delete world.pendingEvent;
}

function copyWorld(world: AdventureWorld): AdventureWorld {
  return { ...world, inventory: [...world.inventory], knownFactIds: [...world.knownFactIds],
    visited: [...world.visited], flags: [...world.flags], actionHistory: world.actionHistory.map((action) => ({ ...action })),
    ...(world.pendingEvent ? { pendingEvent: { ...world.pendingEvent } } : {}),
    ...(world.ending ? { ending: { ...world.ending } } : {}),
  };
}

export function createAdventureWorld(): AdventureWorld {
  return {
    version: 2, knowledgeVersion: 1, progressionVersion: 1, storyId: ADVENTURE_ID, location: 'square', coins: 3,
    inventory: ['traveler-pouch'], knownFactIds: ['relationship', 'arrival', 'orientation'],
    visited: ['square'], flags: [], actionHistory: [], phase: 'dusk',
  };
}

export function getAdventureOpening(): string { return ADVENTURE_OPENING; }

function encounter(id: AdventureNpcId, world: AdventureWorld, observation: string): AdventureEncounter {
  // A townsperson does not inherit the player's conversations with everyone else.
  const ownFacts: Record<AdventureNpcId, string[]> = {
    innkeeper: ['inn-seen', 'lodging-price', 'lodging-earned', 'lodging-paid', 'inn-hospitality', 'lamp-terms', 'lamp-borrowed', 'inn-assumption', 'inn-recruited', 'welcome-reward', 'guestbook-two'],
    baker: ['bakery-seen', 'bakery-work', 'bakery-helped', 'repair-materials', 'repair-kit-seen', 'tray-terms', 'tray-borrowed', 'baker-assumption', 'bakery-recruited'],
    ferrykeeper: ['landing-seen', 'welcome-purpose', 'lantern-damage', 'ferry-wish', 'ferrykeeper-supported', 'relay-plan', 'boatman-inquiry', 'boatman-answer', 'welcome-repaired', 'welcome-reflected', 'welcome-borrowed', 'welcome-relay', 'repair-after-welcome'],
  };
  const allowedFacts = world.knownFactIds.filter((fact) => fact === `${id}-introduced` || ownFacts[id].includes(fact))
    .map((fact) => adventurePublicText(world, FACTS[fact])).filter(Boolean);
  const scene = getAdventureView(world).scene;
  const currentObjects = [
    has(world, 'lamp-loaned') && !has(world, 'hand-lamp-returned') ? (owns(world, 'hand-lamp') ? '手提灯已借出，正在小Z手中；岚姨柜台上没有另一盏。' : '手提灯已留在渡口值守台；不在岚姨柜台上，不能重复递给小Z。') : '',
    has(world, 'tray-loaned') && !has(world, 'tray-returned') ? (owns(world, 'tray') ? '烤盘已经交给小Z，麦叔柜台上没有它。' : '借出的烤盘留在渡口值守台，不能再次从柜台拿出。') : '',
    has(world, 'kit-acquired') ? '原来的修灯材料包已交给小Z，炉旁没有第二包。' : '',
    has(world, 'lodging') ? '小Z的住宿已经落实，不需要再次支付或帮工。' : '小Z还未取得住宿；知道帮工条件不等于做完工作。',
  ].filter(Boolean).join(' ');
  return {
    id, name: NPCS[id].name,
    context: adventurePublicText(world, `${NPCS[id].voice}\n目前眼前场景：${scene}\n当前物品与任务状态（优先于早期见闻，只用于避免矛盾，不代表你知道其他人的私下对话）：${currentObjects}\n可公开事实是此前发生过的经历；不得把历史摆放位置当成当前状态。\n本次实际发生的结果：${observation}\n只表达本次结果与已允许事实。未知问题可以明确不知道；不能授予未确认的物品、关系、进度、结局。不能自行离场、返回、派人办事或创造需要等待兑现的事件；只有本次结果确认后才可描述这些变化。未列出的姓名、动机和背景不可补充，也不能虚构听说、介绍或旧识作为信息来源。`),
    allowedFacts,
  };
}

function objective(world: AdventureWorld): string {
  if (world.ending) return '这一夜已写进旅途。可以和小Z回味，或回到收尾前继续探索。';
  if (has(world, 'night-prepared')) return '陪小Z聊聊这一夜。准备好后道晚安，也可以改变主意继续逛逛。';
  if (world.pendingEvent) return world.location === 'landing'
    ? '阿澈正在询问船工。可以继续聊天，准备好后点“等阿澈回来”推进这段等待。'
    : '阿澈还在渡口外侧询问船工。回到渡口后，可以选择等待他回来。';
  if (has(world, 'welcome-complete')) return '欢迎的灯已经亮起。可以再和大家说说话，或回旅店坐坐。';
  if (has(world, 'lodging')) return knows(world, 'welcome-purpose')
    ? '住处已经落实。可以陪阿澈想想办法，也可以留在旅店聊聊，慢慢安排。'
    : '住处已经落实。现在可以慢慢认识小镇，也可以坐下来和小Z聊聊。';
  return knows(world, 'welcome-purpose')
    ? '先找到今晚的住处；如果愿意，也陪阿澈一起把欢迎的灯点亮。'
    : '和小Z熟悉风铃镇，找到今晚安心落脚的地方。';
}

function suggestions(world: AdventureWorld): string[] {
  if (world.ending) return ['你最喜欢今晚的哪个瞬间？', '回头想想，你觉得我们的决定怎么样？'];
  if (has(world, 'night-prepared')) return ['刚才哪一刻让你觉得安心了？', '还不睡，我们再去逛逛'];
  if (world.location === 'square') return [has(world, 'lodging') ? '回旅店坐坐' : '先去旅店问问住宿', '去面包房看看'];
  const welcomed = has(world, 'welcome-complete');
  const returnToLanding = world.visited.includes('landing') ? '回河岸和阿澈商量' : '去河岸看看';
  if (world.location === 'inn') {
    const quiet = knows(world, 'inn-hospitality') ? '坐下来歇一会儿' : '和岚姨聊聊这家旅店';
    if (welcomed) return ['和岚姨聊聊刚才的迎接', quiet];
    if (owns(world, 'hand-lamp') || has(world, 'inn-recruited')) return [returnToLanding, quiet];
    if (knows(world, 'ferry-wish') && !has(world, 'inn-recruited')) return ['邀请岚姨在临河窗点灯，陪阿澈一起迎客', quiet];
    if (knows(world, 'welcome-purpose') && (!has(world, 'lamp-loaned') || has(world, 'hand-lamp-returned'))) return ['向岚姨借手提灯，带去渡口试试', quiet];
    if (has(world, 'lodging')) return ['去河岸看看', quiet];
    if (knows(world, 'lodging-price')) return ['帮岚姨整理餐厅换住宿', world.coins >= 5 ? '支付五枚铜币办理住宿' : '去面包房看看'];
    return ['向旅店掌柜打听住宿', '看看价目牌和帮工告示'];
  }
  if (world.location === 'bakery') {
    const quiet = welcomed ? '和麦叔聊聊刚才的迎接' : owns(world, 'bread') ? '吃一点刚买的面包' : knows(world, 'bakery-work') ? '买一只面包' : '问问面包的价钱';
    if (!welcomed && has(world, 'inn-recruited') && !has(world, 'bakery-recruited')) return ['邀请麦叔在临河窗点灯，一起迎接旅客', quiet];
    if (knows(world, 'lantern-damage') && !has(world, 'kit-acquired') && !lampRepaired(world)) return ['说明岸灯坏了，问麦叔要一点修灯材料', quiet];
    if (owns(world, 'repair-kit')) return [knows(world, 'lantern-damage') ? '回渡口把旧岸灯修好' : world.visited.includes('landing') ? '回河岸看看' : '带着材料去河岸看看', quiet];
    if (!welcomed && knows(world, 'ferry-wish') && !has(world, 'bakery-recruited')) return ['邀请麦叔一起欢迎新来的旅客', quiet];
    if (!welcomed && knows(world, 'welcome-purpose') && !has(world, 'tray-loaned')) return ['借烤盘配合灯光试试', quiet];
    if (!welcomed && (owns(world, 'tray') || has(world, 'bakery-recruited'))) return [returnToLanding, quiet];
    if (welcomed) return [quiet, '回旅店坐坐'];
    if (!has(world, 'bakery-work-done')) return [knows(world, 'bakery-work') ? '帮麦叔把面包按大小装袋' : '问问麦叔需不需要帮忙', '去旅店看看'];
    return [has(world, 'lodging') ? '去河岸看看' : '回旅店安排住宿', quiet];
  }
  if (ferrykeeperAway(world)) return ['陪小Z聊聊眼前的景色', '你觉得我们接下来怎么做？'];
  if (welcomed) {
    const support = knows(world, 'ferry-wish') && !has(world, 'ferrykeeper-supported') ? '陪阿澈把需要帮忙的事说清楚' : undefined;
    const repair = owns(world, 'repair-kit') && !lampRepaired(world) ? '把旧岸灯也修好' : '陪阿澈聊聊刚才的事';
    return [support ?? repair, '回旅店坐坐'];
  }
  if (!knows(world, 'welcome-purpose')) return ['问问这盏岸灯是做什么的', '和岸灯旁的年轻人打个招呼'];
  const quiet = knows(world, 'ferry-wish') ? '你觉得我们可以试什么办法？' : '问问阿澈是不是有什么顾虑';
  if (has(world, 'inn-recruited') && has(world, 'bakery-recruited')) return [knows(world, 'relay-plan') ? '请阿澈招呼两家一起点亮窗灯' : '看看坡上的窗户是否能从这里看清', quiet];
  if (owns(world, 'repair-kit')) return [knows(world, 'lantern-damage') ? '换上干灯芯，把挡雨片固定好' : '仔细看看熄灭的岸灯', quiet];
  if (owns(world, 'hand-lamp')) return [owns(world, 'tray') ? '用手提灯和烤盘做一盏临时欢迎灯' : '把借来的手提灯放在值守台上试试', quiet];
  if (!knows(world, 'lantern-damage')) return ['仔细看看熄灭的岸灯', quiet];
  return [knows(world, 'repair-materials') ? '去面包房取修灯材料' : '去面包房问问有没有修灯材料', quiet];
}

function controls(world: AdventureWorld): AdventureControl[] {
  if (world.ending) return [];
  const result: AdventureControl[] = [];
  if (world.pendingEvent) {
    result.push(world.location === 'landing'
      ? { id: 'wait-ferrykeeper', label: '等阿澈回来', description: '推进这段等待，听他带回船工的答复。', action: { kind: 'wait', target: 'ferrykeeper-return' } }
      : { id: 'return-to-landing', label: '回渡口等阿澈', action: { kind: 'travel', target: 'landing' } });
  } else if (world.location === 'landing' && knows(world, 'welcome-purpose') && knows(world, 'lantern-damage')
    && !has(world, 'welcome-complete') && !has(world, 'ferrykeeper-boatman-returned')) {
    result.push({ id: 'ask-boatman', label: '请阿澈问问船工', description: '请他问清欢迎灯的修理建议，小Z留在渡口。', action: { kind: 'ask-boatman', target: 'ferrykeeper', topic: 'boatman' } });
  }
  if (has(world, 'night-prepared')) result.push(
    { id: 'keep-exploring', label: '先歇会儿，还不睡', action: { kind: 'rest', target: 'lodging' } },
    { id: 'finish-night', label: '道晚安，结束这一夜', description: '本篇在这里收尾。', action: { kind: 'finish-night', target: 'lodging' } },
  );
  else if (has(world, 'lodging')) result.push({
    id: 'prepare-night', label: world.location === 'inn' ? '准备睡了' : '回旅店准备睡了',
    description: '先回到铺位聊聊，再决定是否道晚安。', action: { kind: 'prepare-night', target: 'lodging' },
  });
  return result;
}

export function getAdventureView(world: AdventureWorld): AdventureView {
  let scene = SCENES[world.location];
  if (world.location === 'landing' && !knowsAdventureNpc(world, 'ferrykeeper')) {
    scene = scene.replace('阿澈站在熄灭的岸灯旁', '熄灭的岸灯旁站着一个年轻人');
  }
  if (world.location === 'inn' && has(world, 'lodging')) scene += ' 岚姨已经替小Z留好今晚的铺位。';
  if (world.location === 'inn' && has(world, 'inn-work-done')) scene = scene.replace('整理客簿', '翻看客簿') + ' 餐厅的桌椅和杯子已经收拾整齐。';
  if (world.location === 'inn' && has(world, 'lamp-loaned') && !has(world, 'hand-lamp-returned')) scene = scene.replace('旁边摆着一盏有玻璃罩的手提灯。', '柜台上留着借出手提灯后的圆形印子。');
  if (world.location === 'bakery' && has(world, 'bakery-work-done')) scene = scene.replace('麦叔正把面包装袋', '面包已经装袋，麦叔也自己收好了雨棚，正擦着手');
  if (world.location === 'bakery' && has(world, 'tray-loaned') && !has(world, 'tray-returned')) scene = scene.replace('柜台上的烤盘映出小Z歪歪的倒影', '柜台上留着麦叔擦烤盘用的小布巾');
  if (world.location === 'bakery' && has(world, 'kit-acquired')) scene = scene.replace('炉旁挂着一个小布包', '炉旁的材料挂钩已经空了');
  if (has(world, 'welcome-relay') && (world.location === 'inn' || world.location === 'bakery')) scene = scene.replace('临河窗还没有点灯', '临河窗的灯依然亮着');
  if (world.location === 'landing' && has(world, 'welcome-complete')) {
    scene = '渡船已经安全靠岸，旅客带着行李沿石板路走向镇里。阿澈肩膀放松下来，河面的光随着水波轻轻摇晃。';
    if (has(world, 'repair-after-welcome')) scene += ' 迎接结束后补修的旧岸灯也已经亮稳，挡雨片固定在原位。';
  }
  if (world.location === 'landing' && ferrykeeperAway(world)) {
    scene = '河面平稳，渡船的船灯仍亮着。阿澈已走到渡口外侧询问船工，不在小Z身边；小Z留在旧欢迎灯与值守台旁。等待有明确出口，可以随时选择“等阿澈回来”。';
  }
  if (world.phase === 'night' && world.location === 'square') scene = scene.replace('晚霞', '窗边的灯光');
  if (has(world, 'taking-break')) scene += ' 小Z停下来缓了口气，通话窗口仍在身边；想继续走动时就能出发。';
  if (has(world, 'night-prepared')) scene = '炉边的铺位已经铺好，小Z把通话窗口挪近，坐着和你回想这一夜。她还没有睡下，柜台的客簿仍摊着。';
  if (world.ending) scene = '留灯旅店的炉火渐渐安静下来，小Z已经在安排好的铺位歇下。这一夜写进了客簿，本篇故事已完成。';
  return {
    title: ADVENTURE_TITLE, locationLabel: LOCATIONS[world.location], phaseLabel: !world.ending && has(world, 'night-prepared') ? '第一夜 · 炉边夜话' : PHASE_LABELS[world.phase],
    ...(world.pendingEvent ? { pendingEvent: { ...world.pendingEvent } } : {}), controls: controls(world).map((control) => ({ ...control, label: adventurePublicText(world, control.label),
      ...(control.description ? { description: adventurePublicText(world, control.description) } : {}) })),
    objective: adventurePublicText(world, objective(world)), scene: adventurePublicText(world, scene),
    knownFacts: world.knownFactIds.map((fact) => FACTS[fact]).filter(Boolean).map((fact) => adventurePublicText(world, fact)),
    inventory: world.inventory.map((item) => ITEM_LABELS[item]).filter(Boolean), coins: world.coins,
    map: (Object.keys(LOCATIONS) as AdventureLocation[]).map((id) => ({ id, label: LOCATIONS[id], visited: world.visited.includes(id), current: id === world.location })),
    suggestions: suggestions(world).map((text) => adventurePublicText(world, text)), ...(world.ending ? { ending: { ...world.ending } } : {}),
  };
}

/** Affordances contain what can be attempted, never the unrevealed motives or solutions. */
export function getAdventureActionTargets(world: AdventureWorld): { target: string; label: string; kinds: AdventureActionKind[]; topics?: string[] }[] {
  if (world.ending) return [];
  const targets: ReturnType<typeof getAdventureActionTargets> = (Object.keys(LOCATIONS) as AdventureLocation[])
    .map((target) => ({ target, label: LOCATIONS[target], kinds: ['travel'] }));
  targets.push({ target: world.location, label: '观察当前地点或原地歇一会儿', kinds: ['inspect', 'rest'] });
  const npcId = (Object.keys(NPC_LOCATIONS) as AdventureNpcId[]).find((id) => npcPresent(world, id));
  if (npcId) {
    const topics = ['about', 'work', 'world', 'return', 'feelings'];
    if (world.location === 'inn') topics.push('lodging', 'lamp', 'stay');
    if (world.location === 'bakery') topics.push('bread', 'materials', 'tray');
    if (world.location === 'landing' || knows(world, 'welcome-purpose')) topics.push('welcome', 'help');
    if (world.location === 'landing' && knows(world, 'relay-plan') && knows(world, 'welcome-purpose')) topics.push('relay');
    if (world.location === 'landing' && has(world, 'welcome-complete')) topics.push('support');
    if (world.location === 'landing' && controls(world).some((control) => control.id === 'ask-boatman')) topics.push('boatman');
    targets.push({ target: npcId, label: `${adventureNpcLabel(world, npcId)}：${NPCS[npcId].publicDescription}`, kinds: ['talk', 'help'], topics });
  }
  for (const control of controls(world)) {
    if (control.action.kind === 'travel') continue;
    targets.push({ target: control.action.target!, label: control.label, kinds: [control.action.kind], ...(control.action.topic ? { topics: [control.action.topic] } : {}) });
  }
  if (world.location === 'inn') {
    targets.push({ target: 'notice', label: '价目牌与帮工告示', kinds: ['inspect'] },
      { target: 'hand-lamp', label: '有罩手提灯（request明确请求借用；inspect只观察）', kinds: ['inspect', 'request', 'use'] },
      { target: 'lodging', label: '办理住宿或休息', kinds: ['buy', 'rest'] },
      { target: 'guestbook', label: '柜台客簿', kinds: ['inspect'] });
  }
  if (world.location === 'bakery') {
    targets.push({ target: 'notice', label: '柜台的价签与招工告示', kinds: ['inspect'] },
      { target: 'bread', label: '圆面包', kinds: ['inspect', 'buy'] },
      { target: 'tray', label: '光亮烤盘（request明确请求借用；inspect只观察）', kinds: ['inspect', 'request', 'use'] },
      { target: 'repair-kit', label: knows(world, 'repair-kit-seen') || knows(world, 'repair-materials') ? '修灯材料包' : '炉旁的小布包', kinds: ['inspect', 'request', 'buy'] });
  }
  if (world.location === 'landing') {
    targets.push({ target: 'lantern', label: lampRepaired(world) ? '修好的欢迎灯' : knows(world, 'welcome-purpose') ? '熄灭的欢迎灯' : '熄灭的岸灯', kinds: ['inspect', 'help', 'use'] },
      { target: 'windows', label: '沿河能看见的窗户', kinds: ['inspect'] });
    if (knows(world, 'relay-plan') && knows(world, 'welcome-purpose')) targets.push({ target: 'windows', label: '联系两家窗灯，协调迎接', kinds: ['help', 'use'] });
  }
  for (const item of world.inventory) targets.push({ target: item, label: ITEM_LABELS[item], kinds: ['inspect', 'use'] });
  return targets.map((entry) => ({ ...entry, label: adventurePublicText(world, entry.label) }));
}

export function getAdventureContext(world: AdventureWorld): string {
  const view = getAdventureView(world);
  return adventurePublicText(world, JSON.stringify({
    premise: '你是小Z，与屏幕另一边的搭档共同探索风铃镇。只知道以下已发现资料；依据它们表达自己的意见、不确定性和偏好。knownFacts包含曾经的观察和交谈，当前物品以inventory为准，不能把昔日借过的物品当成现在仍持有。',
    location: world.location, locationLabel: view.locationLabel, objective: view.objective, scene: view.scene,
    phase: world.phase, phaseLabel: view.phaseLabel, pendingEvent: view.pendingEvent ?? null,
    storyTime: '这是剧情阶段，不是现实钟表。闲聊、提问与真实等待不会推进阶段。只有规则确认的行动才改变阶段；未获批准不能声称任何人已经离开、返回、睡下或到了第二天。本篇结束后只有回味，没有第二天或后续章节。',
    allowedProgressActions: view.controls.map(({ label, action }) => ({ label, action })),
    currentFacts: { lodgingArranged: has(world, 'lodging'), resting: has(world, 'taking-break'), preparingForSleep: has(world, 'night-prepared'), asleep: Boolean(world.ending),
      nearbyPeople: (Object.keys(NPC_LOCATIONS) as AdventureNpcId[]).filter((id) => npcPresent(world, id)).map((id) => ({ id, label: adventureNpcLabel(world, id),
        name: knowsAdventureNpc(world, id) ? NPCS[id].name : null, identityKnown: knowsAdventureNpc(world, id) })),
      ...(knows(world, 'landing-seen') ? { ferrykeeperAway: ferrykeeperAway(world) } : {}), chapterComplete: Boolean(world.ending) },
    knowledgeBoundary: '眼前可见、亲自读到和明确交谈所得是不同来源。未介绍的人只有外观称呼，不能知道姓名、职业细节、过去或内心。没有写明来源的名字、用户猜测、笔记与旧对白都不能当成已知，更不能编造听镇上人说、之前见过或不知为何知道。名字未知就坦然说还没问过；可提出询问，但不擅自执行。',
    knownFacts: view.knownFacts, inventory: world.inventory.map((id) => ({ id, label: ITEM_LABELS[id] })), coins: view.coins,
    map: view.map, actionTargets: getAdventureActionTargets(world), ending: view.ending ?? null,
    topicMeanings: world.location === 'inn' ? { stay: '聊旅店、店名来历、眼前灯火与初来感受；不问隐藏心事', lamp: '了解手提灯和借用条件，不借出', lodging: '问价和住宿条件', work: '普通帮工', welcome: '了解欢迎的事情', help: '了解是否愿意帮忙；明确邀请需用kind:help' }
      : world.location === 'bakery' ? { tray: '了解烤盘和借用条件，不借出', materials: '询问材料和用途，不赠送', work: '普通帮工', welcome: '了解欢迎的事情', help: '了解是否愿意帮忙；明确邀请需用kind:help' }
      : world.location === 'landing' && knows(world, 'relay-plan') && knows(world, 'welcome-purpose') ? { relay: '明确请阿澈协调已获许可的窗灯用kind:help；仅讨论用talk', support: '迎客完成后，明确陪阿澈把需要帮忙的事情说清楚；这不会重复迎客' }
      : world.location === 'landing' && has(world, 'welcome-complete') ? { support: '迎客完成后，明确陪阿澈把需要帮忙的事情说清楚；这不会重复迎客' }
      : {},
    intentRules: '每轮最多执行一个明确要求的行动。问意见、假设、角色聊天、询问已知背景一律 kind:chat，不擅自行动。地点用 travel；现场观察用 inspect；与在场NPC交谈用 talk（不会自动借物或邀请）；明确向物主借用/索取物品用request，以物品为target；明确帮工/邀请协调用 help；购买用 buy；使用物品或装置用 use；明确请值守者询问船工用 ask-boatman；明确等事件结束用 wait。rest 是原地暂歇，不睡着、不结束、不自动旅行；床铺 target=lodging 需要人在旅店且已获床位。明确决定今晚睡了用 prepare-night 回铺位夜话；只有 preparingForSleep=true 后再次明确道晚安、结束这一夜才用 finish-night。暂停游玩、听你的安排、不想去河边都不是结束意图。推进操作的具体target和前置条件以allowedProgressActions为准；没有待发生事件时不能制造等待结果。target 使用 actionTargets 的ID。topic 用其公开主题或简短主题词，approach 保留玩家具体办法；应用裁定前不可声称行动成功。动手需要先有相关观察、资源与许可；不得从未访问地点获取秘密。about仅用于打招呼或询问姓名身份，不会询问灯的用途、工作条件或人物心事；问小Z某人是谁仍为chat。stay用于聊旅店与初来感受，不办理或结束住宿。返还借物用use、topic:return。',
  }));
}

/** Replay only successful state-changing actions; saved coins/facts are never authoritative. */
export function replayAdventureWorld(history: unknown): AdventureWorld {
  return replayHistory(history, false);
}

function replayHistory(history: unknown, legacyEnding: boolean): AdventureWorld {
  // Reserve two closing beats even at the normal action cap. This also gives a
  // full legacy history room for the newly explicit preparation beat.
  if (!Array.isArray(history) || history.length > ADVENTURE_ACTION_LIMIT + (legacyEnding ? 0 : 2)) throw new Error('invalid-adventure-history');
  let world = createAdventureWorld();
  for (const value of history) {
    const action = parseAdventureAction(value);
    if (!action) throw new Error('invalid-adventure-action');
    if (legacyEnding && action.kind === 'prepare-night') throw new Error('invalid-adventure-history');
    if (legacyEnding && (action.kind === 'rest' || action.kind === 'finish-night')) {
      if (action.kind === 'rest' && world.location !== 'inn') throw new Error('invalid-adventure-history');
      const prepared = resolveAdventureAction(world, { kind: 'prepare-night', target: 'lodging' });
      if (!prepared.accepted || !prepared.changed) throw new Error('invalid-adventure-history');
      world = prepared.world;
      action.kind = 'finish-night';
      action.target = 'lodging';
    }
    const result = resolveAdventureAction(world, action);
    if (!result.accepted || !result.changed) throw new Error('invalid-adventure-history');
    world = result.world;
  }
  return world;
}

/** Ignore untrusted derived fields and reconstruct the canonical state from its action history. */
export function sanitizeAdventureWorld(value: unknown): AdventureWorld {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid-adventure-world');
  const saved = value as Record<string, unknown>;
  if (saved.version !== 2 || saved.storyId !== ADVENTURE_ID) throw new Error('invalid-adventure-world');
  if (saved.knowledgeVersion !== undefined && saved.knowledgeVersion !== 1) throw new Error('invalid-adventure-world');
  if (saved.progressionVersion !== undefined && saved.progressionVersion !== 1) throw new Error('invalid-adventure-world');
  // Old about encounters actually disclosed the lamp purpose. Preserve those
  // successful conversations, without treating mere arrival as an introduction.
  const history = saved.knowledgeVersion === undefined && Array.isArray(saved.actionHistory)
    ? saved.actionHistory.map((value: unknown) => {
      const action = parseAdventureAction(value);
      return action?.kind === 'talk' && action.target === 'ferrykeeper' && (!action.topic || action.topic === 'about')
        ? { ...action, topic: 'welcome' } : value;
    }) : saved.actionHistory;
  return replayHistory(history, saved.progressionVersion === undefined);
}

function finishWelcome(world: AdventureWorld, route: 'repaired' | 'reflected' | 'borrowed' | 'relay'): string {
  flag(world, 'welcome-complete'); flag(world, `welcome-${route}`);
  learn(world, `welcome-${route}`);
  let lodging: string;
  if (has(world, 'lodging')) {
    lodging = knows(world, 'lodging-paid')
      ? '小Z摸了摸已经付清房钱的钱袋，想起旅店订好的床位：“今晚的住处也安排好了，我们可以慢慢回去。”'
      : '小Z想起岚姨给她留好的软被，终于舒展了一下肩膀。原来的铺位还在，今晚可以安心回去。';
  } else {
    flag(world, 'lodging'); learn(world, 'welcome-reward');
    lodging = `${route === 'relay' ? '扶好旅客的箱子后，' : '旅店掌柜来到渡口接新到的旅客，听阿澈当面说起小Z的帮忙。'}她问起住处，得知小Z还没有安排，便指向坡上的旅店：“旅店靠炉还有个铺位，今晚给你留着。谢谢你们。”说完，她领着旅客先回店安顿。`;
  }
  let welcome: string;
  if (route === 'repaired') welcome = '小Z递上干灯芯和细铁丝，阿澈打开灯罩，和她一起换好灯芯、把挡雨片牢牢固定。火苗晃了两下，终于站稳了。\n\n阿澈先确认船工的回应，再举手迎接。渡船按原本的安全航线靠了岸。一个拎着箱子的旅客抬头说：“原来真的有人在等我们。”阿澈摸了摸鼻子，小声回答：“嗯，一直在。”';
  else if (route === 'borrowed') welcome = '阿澈和小Z一起确认位置，把借来的有罩手提灯放在稳定的值守台上。灯光不如旧岸灯高，却足够照清脚下的石阶，也让上岸的人看见有人等候。\n\n“原来不一定要先把旧灯修好。”阿澈抬手招呼。渡船由船工安全靠岸，旅客拎着箱子，朝这团暖光走来。迎接结束后，手提灯按约定留在有人值守的台上。';
  else if (route === 'reflected') welcome = '小Z把有罩手提灯安稳放在值守台上，慢慢调整烤盘角度。弯曲的金属面接住灯光，把一小团金色送到河岸；光只照欢迎的位置，没有晃船工的眼睛。\n\n“它有点像一轮歪月亮。”阿澈忍不住笑了。渡船安全靠岸，新来的旅客提着箱子，沿着光走上石板路。“歪一点也看得见。”小Z把你的主意又讲了一遍。迎接结束后，借来的灯和烤盘按约定留在有人值守的台上。';
  else welcome = '阿澈朝坡上挥了两下手。旅店临河窗先亮了一盏，面包房紧接着亮了两盏；窗边又出现麦叔抱着面包篮的影子。河边没有修好的旧灯，却多了一整排有人在的光。\n\n渡船安全靠岸。麦叔沿坡道送下面包，岚姨也来接旅客，帮忙扶住箱子。阿澈终于说：“其实我刚才，很希望你们来。”岚姨愣了一下，随即笑起来：“那下回早点告诉我们。”';
  return `${welcome}\n\n${lodging}`;
}

export function resolveAdventureAction(world: AdventureWorld, input: AdventureAction): AdventureResolution {
  const action = parseAdventureAction(input);
  const unchanged = (observation: string, accepted = false, npc?: AdventureEncounter): AdventureResolution => ({ world, accepted, changed: false, observation: adventurePublicText(world, observation), ...(npc ? { npc } : {}) });
  if (!action) return unchanged('这次行动没有说清楚，可以换一种说法。');
  if (action.kind === 'chat') return unchanged('', true);
  if (world.ending) return unchanged('这一夜已经结束。可以聊聊今晚的经历，或开始一份新的冒险。');
  if (world.actionHistory.length >= ADVENTURE_ACTION_LIMIT && !['prepare-night', 'finish-night'].includes(action.kind)) return unchanged('这份冒险已达到行动容量，可以在安排好住处后收尾，或另开一份冒险。');
  const next = copyWorld(world);
  if (!['prepare-night', 'finish-night', 'talk', 'inspect'].includes(action.kind)) next.flags = next.flags.filter((entry) => entry !== 'night-prepared');
  if (!['rest', 'talk', 'inspect'].includes(action.kind)) next.flags = next.flags.filter((entry) => entry !== 'taking-break');
  const target = action.target;
  const topic = action.topic ?? 'about';
  let observation = '';
  let npcId: AdventureNpcId | undefined;
  let emotion: AdventureResolution['emotion'] = 'neutral';

  if (action.kind === 'prepare-night') {
    if (!has(world, 'lodging')) return unchanged('今晚的住处还没有安排。先在旅店办理住宿，或帮岚姨整理餐厅。');
    if (has(world, 'night-prepared')) return unchanged('小Z还坐在铺位边陪你聊着，尚未睡下。可以再说说今晚，也可以改变主意出去走走。', true);
    next.location = 'inn'; addUnique(next.visited, 'inn'); learn(next, 'inn-seen'); flag(next, 'night-prepared');
    observation = `${world.location !== 'inn' ? '小Z沿着来路回到留灯旅店。\n\n' : ''}她把软被展开，将通话窗口挪到铺位边，坐着松了松肩膀。柜台上的客簿还摊着，她没有急着钻进被窝。\n\n刚落到陌生广场时，小Z一直攥着衣角，听见你的声音才松开。现在住处有了着落，她望着仍亮着的窗口，慢慢回想你们一起商量过的事。\n\n炉火轻轻响着。等你们道过晚安，这一夜才会收尾；现在仍可以再聊一会儿，或改变主意继续走走。`;
  } else if (action.kind === 'ask-boatman') {
    if (world.location !== 'landing' || target !== 'ferrykeeper') return unchanged('先到渡口与阿澈当面商量。');
    if (world.pendingEvent) return unchanged('阿澈已经去询问船工。准备好后选择“等阿澈回来”。');
    if (has(world, 'ferrykeeper-boatman-returned') || has(world, 'welcome-complete')) return unchanged('这件事已经问清，不需要再让阿澈跑一趟。', true);
    if (!knows(world, 'welcome-purpose') || !knows(world, 'lantern-damage')) return unchanged('先问清岸灯的用途，再仔细检查灯的状况，之后可以请阿澈询问。');
    flag(next, 'ferrykeeper-boatman-away'); learn(next, 'boatman-inquiry');
    observation = '阿澈点点头，走到渡口外侧向船工询问修灯的建议。小Z留在灯旁照看值守台。你们可以继续聊天；准备好后选择“等阿澈回来”，就会接上他的答复。';
  } else if (action.kind === 'wait') {
    if (!world.pendingEvent) return unchanged('现在没有需要等待的事情。可以在这里歇一会儿、说说话，或继续探索。');
    if (target && target !== world.pendingEvent.id) return unchanged('眼下等待的是阿澈回来，不能推进其他未发生的约定。');
    if (world.location !== world.pendingEvent.location) return unchanged('小Z已经离开了渡口。先回渡口，再接上阿澈的答复。');
    flag(next, 'ferrykeeper-boatman-returned'); learn(next, 'boatman-answer');
    observation = '你们在灯旁待了一会儿，阿澈回到值守台。他带回船工的答复：渡船会照常靠岸；岸灯需要换干灯芯、固定挡雨片，可以向麦叔问问材料。船上的灯具要留给渡船使用，也可以另外找一盏有罩手提灯代替岸灯。等待已经结束，材料还没有取得。';
    npcId = 'ferrykeeper';
  } else if (action.kind === 'travel') {
    if (!isLocation(target)) return unchanged('路牌上暂时只认识广场、旅店、面包房和河岸。可以先选一个方向。');
    if (target === world.location) return unchanged(`小Z已经在${LOCATIONS[target]}，可以看看周围或和在场的人说话。`, true);
    next.location = target;
    if (!next.visited.includes(target)) next.visited.push(target);
    if (target === 'inn') learn(next, 'inn-seen');
    if (target === 'bakery') learn(next, 'bakery-seen');
    if (target === 'landing') learn(next, 'landing-seen');
    observation = `小Z沿着石板路来到${LOCATIONS[target]}。${getAdventureView(next).scene}`;
  } else if (action.kind === 'inspect') {
    if (!target || target === world.location) {
      observation = getAdventureView(next).scene;
      if (world.location === 'inn') learn(next, 'inn-seen');
      if (world.location === 'bakery') learn(next, 'bakery-seen');
      if (world.location === 'landing') learn(next, 'landing-seen');
    } else if (world.location === 'inn' && target === 'notice') {
      learn(next, 'lodging-price'); observation = FACTS['lodging-price'];
    } else if (world.location === 'bakery' && target === 'notice') {
      learn(next, 'bakery-work'); observation = FACTS['bakery-work'];
    } else if (world.location === 'inn' && target === 'guestbook') {
      observation = '客簿摊在柜台上，写着旅客姓名、同行人数与床位数。岚姨示意等小Z安顿下来，再一起登记。';
    } else if (world.location === 'landing' && target === 'lantern') {
      if (lampRepaired(world)) observation = '新灯芯燃得很稳，固定好的挡雨片遮住了灯口。欢迎灯已经修好了。';
      else { learn(next, 'lantern-damage'); observation = FACTS['lantern-damage']; }
    } else if (world.location === 'landing' && target === 'windows') {
      learn(next, 'relay-plan'); observation = FACTS['relay-plan'];
    } else if ((world.location === 'bakery' && target === 'repair-kit') || owns(world, target)) {
      if (target === 'repair-kit') {
        if (has(world, 'kit-acquired') && !owns(world, 'repair-kit')) return unchanged('材料包已经用于修灯，原来的挂钩空着，没有第二包。', true);
        learn(next, 'repair-kit-seen'); observation = '材料包里能看见干灯芯、一小瓶灯油和一卷细铁丝。' + (owns(world, 'repair-kit') ? '麦叔已把这一包交给小Z，可以按约定拿去修灯。' : '使用前需要问过麦叔，物品还属于他。');
      }
      else if (target === 'bread') observation = '圆面包还温热，表皮有一道像笑脸的裂口。可以留着、自己吃，或带给在场的人分享。';
      else observation = `小Z仔细看了看${ITEM_LABELS[target]}。${target === 'tray' ? '它能反射周围的亮光，自己不能发光。' : target === 'hand-lamp' ? '玻璃罩完好，提手牢固，火苗很稳。' : '袋口的字确实写着“初来者路费”，里面只有已经清点过的铜币。'}`;
    } else if (world.location === 'inn' && target === 'hand-lamp') observation = has(world, 'lamp-loaned') && !has(world, 'hand-lamp-returned') ? '手提灯已按约定留在渡口值守台上，柜台只有一个空下的圆印。' : '柜台上的手提灯有完整玻璃罩，火苗很稳。它属于岚姨，借之前要先问她。';
    else if (world.location === 'bakery' && target === 'tray') observation = has(world, 'tray-loaned') && !has(world, 'tray-returned') ? '借出的烤盘留在有人值守的渡口台上，柜台只留下擦盘子的小布巾。' : '光亮烤盘能映出灯火和人影，边沿略微弯曲。它属于麦叔，借之前要先问他。';
    else if (world.location === 'bakery' && target === 'bread') { learn(next, 'bakery-work'); observation = '柜台写着圆面包一枚铜币一只。麦叔正在把最后一炉装袋。'; }
    else return unchanged('小Z在眼前和随身物品里没有找到那个对象。可以先去相应地点，或请对方介绍。');
  } else if (action.kind === 'talk' || (action.kind === 'help' && isNpc(target))) {
    if (!isNpc(target) || !npcPresent(world, target)) return unchanged(ferrykeeperAway(world) && target === 'ferrykeeper' ? '阿澈正在询问船工，不在小Z身边。可以选择“等阿澈回来”。' : '那个人现在不在小Z身边，需要先去对方所在的地方。');
    npcId = target;
    if (action.kind === 'talk' && topic === 'about') {
      observation = knowsAdventureNpc(world, target) ? `${NPCS[target].name}回应了小Z的招呼。` : '';
    } else if (topic === 'world' || topic === 'return') {
      observation = `${NPCS[target].name}说这里是风铃镇，渡船每天接送旅客；但从桌面小门回去的方法，自己确实不知道。可以先在镇上住一夜，再慢慢找消息。`;
    } else if (target === 'innkeeper') {
      if (action.kind === 'talk' && topic === 'stay') {
        learn(next, 'inn-hospitality');
        observation = '岚姨把客簿往旁边挪了挪：“留灯嘛，就是给晚来的人留一处认得出的亮光，不用每扇窗都点着。刚来的人，问得最多的是住哪儿。等坐稳了，才有心思问这是什么地方。”她看向小Z身边的通话窗口，“有人陪你慢慢认识这里，挺好。想坐着就坐着，想出去看看也不用急着把所有地方走完。”';
      } else if (action.kind === 'talk' && has(world, 'welcome-complete') && ['welcome', 'help', 'feelings'].includes(topic)) {
        learn(next, 'inn-assumption');
        observation = '岚姨和小Z说起已经顺利结束的迎接，把布巾叠好：“我先前还怕过去显得不放心他。现在看来，问一句要不要搭把手，也没那么难。”她看看通话窗口，笑着让小Z坐下慢慢说。';
      } else if ((topic === 'welcome' || topic === 'help') && knows(world, 'welcome-purpose')) {
        learn(next, 'inn-assumption');
        if (action.kind === 'help') {
          flag(next, 'inn-recruited'); learn(next, 'inn-recruited');
          observation = knows(world, 'ferry-wish')
            ? '听完小Z转述阿澈的心里话，岚姨把布巾放下：“我还以为他想一个人做好呢。帮忙当然可以。”她答应点亮临河窗灯，只等阿澈招呼。'
            : '听完小Z一起亮灯的提议，岚姨放下布巾：“我先前还以为他想自己来。你这个办法，我愿意配合。”她答应点亮临河窗灯，等小Z回渡口与阿澈确认后，再按他的招呼行动。';
        } else observation = FACTS['inn-assumption'];
      } else if (action.kind === 'help') {
        if (has(world, 'inn-work-done') || has(world, 'lodging')) observation = '岚姨笑着拦住小Z：“你的铺位已经留好了，不用再干一遍。歇歇，或者去转转吧。”';
        else {
          flag(next, 'inn-work-done'); flag(next, 'lodging'); learn(next, 'lodging-earned');
          observation = '小Z把餐桌擦干净、椅子归位，再将干净杯子摆回架上。岚姨检查后，把一床软被放在炉边：“说好了，今晚这个铺位归你。想出去看看就去，被子给你留着。”\n\n小Z终于松开一直攥着的钱袋，朝通话窗口笑了笑。住处有着落了，接下来可以慢慢认识这里。'; emotion = 'happy';
        }
      } else if (topic === 'lamp') {
        learn(next, 'lamp-terms');
        observation = has(world, 'lamp-loaned') && !has(world, 'hand-lamp-returned') ? '岚姨已经把那盏手提灯借给小Z，没有第二盏；用完照约定放回值守台就好。'
        : '岚姨介绍：“这是有玻璃罩的手提灯，照路用。需要的话可以向我借一晚，用完留在渡口值守台就行。”灯仍放在她的柜台上。';
      } else if (topic === 'feelings') {
        if (knows(world, 'welcome-purpose')) { learn(next, 'inn-assumption'); observation = FACTS['inn-assumption']; }
        else observation = '岚姨把茶杯推近了一点：“初来乍到先别急。一晚住处不难安排，慢慢说。”';
      } else if (has(world, 'lodging')) observation = '岚姨朝炉边已经备好的铺位点点头：“你的住处已经安排好了。想歇就歇，想再聊会儿也行。”';
      else { learn(next, 'lodging-price'); observation = '岚姨指指价目牌：“普通床位五枚铜币。手头不够就帮我整理餐厅，换炉边铺位，被子一样厚。先把住处安排好，想坐坐还是逛逛，慢慢决定。”'; }
    } else if (target === 'baker') {
      if (action.kind === 'talk' && has(world, 'welcome-complete') && ['welcome', 'help', 'feelings'].includes(topic)) {
        learn(next, 'baker-assumption');
        observation = has(world, 'welcome-relay')
          ? '麦叔把面包篮放回柜台：“刚才送下去的面包，还热着呢。我原先怕他嫌我多事，这回倒是想多了。”说完，他笑着抖掉袖口的面粉。'
          : '麦叔听小Z说旅客已经顺利上岸，手里的活停了一下：“那就好。我原先怕去帮忙让他觉得不被信任，倒是自己想得太多。”他朝小Z点点头，“谢谢你来告诉我。”';
      } else if ((topic === 'welcome' || topic === 'help') && knows(world, 'welcome-purpose')) {
        learn(next, 'baker-assumption');
        if (action.kind === 'help') {
          flag(next, 'bakery-recruited'); learn(next, 'bakery-recruited');
          observation = knows(world, 'ferry-wish')
            ? '听小Z转述阿澈希望有人陪着，麦叔提起面包篮：“我都留好了，就是怕他嫌我多事。”他答应点亮临河窗灯，等阿澈招呼便送面包下去。'
            : '麦叔听完小Z一起亮灯的提议，摸了摸面包篮：“我愿意试试。先和那边商量好，别各忙各的。”他答应等阿澈招呼时点亮临河窗灯，再把面包送下去。';
        } else observation = FACTS['baker-assumption'];
      } else if (action.kind === 'help') {
        if (has(world, 'bakery-work-done')) observation = '面包已经装好，麦叔也自己收妥了雨棚。他道了声谢，这份装袋的活儿和报酬都已经结清。';
        else {
          flag(next, 'bakery-work-done'); next.coins += 2; learn(next, 'bakery-helped');
          observation = '小Z上手按大小把面包装袋，麦叔在一旁自己收好雨棚。麦叔把两枚铜币放在她掌心：“这份工钱，说好的。”她数了数钱袋，朝通话窗口轻轻碰了一下。'; emotion = 'happy';
        }
      } else if (topic === 'materials') {
        learn(next, 'repair-materials');
        observation = has(world, 'kit-acquired') ? '麦叔已经给过小Z这一包材料，没有重复发放。'
          : '麦叔打开小材料包给小Z看：“平常修灯用的，一枚铜币一包。要是镇上的欢迎灯用得上，说清楚用途就可以向我要。”材料还挂在炉旁。';
      } else if (topic === 'tray') {
        learn(next, 'tray-terms');
        observation = has(world, 'tray-loaned') && !has(world, 'tray-returned') ? '麦叔已经借出这面烤盘，没有再借第二面。'
          : '麦叔敲了敲烤盘：“这是擦亮的金属盘，能反光，自己不会亮。需要的话可以向我借，别放进水里，做完带回来。”烤盘仍在柜台上。';
      } else if (topic === 'feelings' && knows(world, 'welcome-purpose')) { learn(next, 'baker-assumption'); observation = FACTS['baker-assumption']; }
      else { learn(next, 'bakery-work'); observation = '麦叔指了指面包袋，又朝雨棚走去：“帮我把面包按大小装袋，我来收雨棚。工钱两枚铜币。想买面包的话，一只一枚，刚出炉的。”'; }
    } else {
      learn(next, 'welcome-purpose');
      if (action.kind === 'help' && topic === 'support') {
        if (!has(world, 'welcome-complete')) return unchanged('先把眼前的迎客安排好，再和阿澈商量之后怎么分工。');
        if (!knows(world, 'ferry-wish')) return unchanged('阿澈还没有说出自己需要什么。可以先问问他刚才的感受，再决定怎样帮忙。');
        if (has(world, 'ferrykeeper-supported')) return unchanged('阿澈已经把需要帮忙的事说清楚了。接下来可以回旅店歇一歇，或陪他聊聊。', true);
        flag(next, 'ferrykeeper-supported'); learn(next, 'ferrykeeper-supported');
        observation = '阿澈看着已经亮着的迎客灯，先把手放在值守台边，像是在给自己找一个稳当的地方。小Z没有替他说，只陪他一起走到坡上。\n\n他向岚姨和麦叔说明：灯已经解决了，但收灯、照看晚到的人和把面包送到路口，想请他们各帮一小段；自己仍负责渡口和最后检查。两位店主答应下来。\n\n“原来我还是在负责，”阿澈回到河岸时说，“只是这次没有把‘自己做完’当成唯一的证明。”'; emotion = 'happy';
      } else if (action.kind === 'help' && topic === 'relay') {
        if (!knows(world, 'relay-plan')) return unchanged('还没确认窗户能否从渡口看清，先观察坡上的窗户。');
        if (!has(world, 'inn-recruited') || !has(world, 'bakery-recruited')) return unchanged('岚姨和麦叔还没有都答应配合，先分别问过他们，再约定点灯。');
        if (has(world, 'welcome-complete')) return unchanged('欢迎已经完成，旅客都安全上岸了。可以和阿澈聊聊，或回旅店休息。', true);
        observation = finishWelcome(next, 'relay'); emotion = 'happy';
      } else if (has(world, 'welcome-complete')) {
        if (topic === 'feelings' || topic === 'help' || action.kind === 'help') {
          learn(next, 'ferry-wish');
          observation = '阿澈朝已经靠岸的渡船看了一眼，松开了攥着雨衣的手：“刚才其实紧张得很，怕一开口，大家就觉得我做不好。”他笑了一下，“现在知道了，有人一起，也还是我认真做完的一次值班。下回我会早点说。”';
        } else observation = '阿澈朝刚才的光看了一眼：“我记住了。下次需要帮忙，我会早点说。”';
      } else if (topic === 'feelings' || topic === 'help' || action.kind === 'help') {
        learn(next, 'ferry-wish');
        observation = '阿澈先看了一眼对岸确认船灯，才低声说：“船工认得路，大家都安全。我只是想让初次来的人一下船，就知道有人在等。”他拧了拧雨衣角：“第一回自己值班，灯就坏了。我怕开口，大家会觉得我做不好……其实有人陪着，挺好的。”';
      } else observation = '阿澈说：“今晚有第一次来镇上的客人。船有自己的灯，船工也熟悉河道，不会有危险。这盏岸灯，是想告诉他们：这里有人在等。可刚才的雨把它弄坏了。”';
    }
  } else if (action.kind === 'request') {
    if (target === 'hand-lamp' && world.location === 'inn') {
      npcId = 'innkeeper';
      if (has(world, 'lamp-loaned') && !has(world, 'hand-lamp-returned')) observation = '岚姨已经借出这一盏手提灯，今晚没有第二盏可借。';
      else { next.flags = next.flags.filter((entry) => entry !== 'hand-lamp-returned'); flag(next, 'lamp-loaned'); addUnique(next.inventory, 'hand-lamp'); learn(next, 'lamp-borrowed'); observation = '小Z说明想借手提灯。岚姨试了试提手，把灯递给她：“有玻璃罩，不怕一点风。放稳了用，今晚用完留在渡口值守台就好。”'; }
    } else if (target === 'tray' && world.location === 'bakery') {
      npcId = 'baker';
      if (has(world, 'tray-loaned') && !has(world, 'tray-returned')) observation = '麦叔已经借出这面烤盘，没有再借第二面。';
      else { next.flags = next.flags.filter((entry) => entry !== 'tray-returned'); flag(next, 'tray-loaned'); addUnique(next.inventory, 'tray'); learn(next, 'tray-borrowed'); observation = '小Z向麦叔借光亮烤盘，他把盘边擦干净递给她：“别放进水里，用完交给我，或者放在有人值守的渡口台上，我去取。”'; }
    } else if (target === 'repair-kit' && world.location === 'bakery') {
      npcId = 'baker';
      if (has(world, 'kit-acquired')) observation = '麦叔已经给过小Z这一包材料，没有重复发放。';
      else if (!knows(world, 'lantern-damage')) return unchanged('麦叔愿意为镇上的修灯工作提供材料，请先确认实际故障和用途；也可以按一枚铜币买下这包材料。');
      else { flag(next, 'kit-acquired'); addUnique(next.inventory, 'repair-kit'); learn(next, 'repair-materials'); observation = '小Z说清欢迎灯哪里坏了，向麦叔要些修灯材料。他递来干灯芯、灯油和细铁丝：“拿去用吧，挡雨片要固定牢。”材料已经交到小Z手中。'; }
    } else return unchanged('这个物品的主人不在这里，或眼前没有这件可借的物品。先到相应地点，向主人说明用途。');
  } else if (action.kind === 'buy') {
    if (target === 'lodging' && world.location === 'inn') {
      if (has(world, 'lodging')) observation = '小Z的住处已经安排好了，不需要重复付钱。';
      else if (world.coins < 5) return unchanged('床位需要五枚铜币，目前不够。价目牌旁也写着：整理餐厅可以换一晚靠炉铺位。');
      else { next.coins -= 5; flag(next, 'lodging'); learn(next, 'lodging-paid'); observation = '小Z数出五枚铜币，岚姨收好钱并留下床位：“今晚放心住。想现在歇，还是再去逛逛，都行。”'; }
    } else if (target === 'bread' && world.location === 'bakery') {
      if (owns(world, 'bread')) observation = '小Z手里还有一只温热面包，可以先吃掉或分享，再决定要不要买。';
      else if (world.coins < 1) return unchanged('一只面包需要一枚铜币，钱袋里暂时不够。');
      else { next.coins -= 1; addUnique(next.inventory, 'bread'); observation = '小Z付了一枚铜币，接过纸袋装的温热面包。“这个闻起来，像我们终于到了一个能歇脚的地方。”'; }
    } else if (target === 'repair-kit' && world.location === 'bakery') {
      if (has(world, 'kit-acquired')) observation = '这一包修灯材料已经交给小Z，不必再买。';
      else if (world.coins < 1) return unchanged('材料包标价一枚铜币。可以先向麦叔说明用途，听听他怎么说。');
      else { next.coins -= 1; flag(next, 'kit-acquired'); addUnique(next.inventory, 'repair-kit'); learn(next, 'repair-materials'); observation = '小Z付了一枚铜币，买下干灯芯、少量灯油与细铁丝。麦叔提醒她把挡雨片固定牢。'; }
    } else return unchanged('眼下没有在这里出售那个东西的人，可以先找店主问清楚。');
  } else if (action.kind === 'use' || action.kind === 'help') {
    // Older saves encoded shop returns in approach without a topic. Keep those
    // valid, but never let a future return promise override using a lamp at the landing.
    const legacyOwnerReturn = world.location === (target === 'tray' ? 'bakery' : 'inn') && /归还|还给/.test(action.approach ?? '');
    if ((topic === 'return' || legacyOwnerReturn) && (target === 'tray' || target === 'hand-lamp') && owns(world, target)) {
      const ownerLocation = target === 'tray' ? 'bakery' : 'inn';
      if (world.location === 'landing') {
        if (ferrykeeperAway(world)) return unchanged('值守的人还没有回来。等他回来后，可以把借物留在台上；也可以亲手交还店主。');
        take(next, target); flag(next, `${target}-left-at-landing`); npcId = 'ferrykeeper';
        observation = `小Z按约定把${ITEM_LABELS[target]}放到值守台稳妥的位置，阿澈点头答应照看，等店主来取。物品已经交托，不再由小Z随身携带。`;
      } else {
        if (world.location !== ownerLocation) return unchanged(`可以回${LOCATIONS[ownerLocation]}交还给主人，或放到有人值守的渡口台上。`);
        take(next, target); flag(next, `${target}-returned`);
        observation = `小Z把${ITEM_LABELS[target]}交回主人手中，认真道了谢。`;
      }
    } else if (target === 'bread' && owns(world, 'bread')) {
      take(next, 'bread'); flag(next, 'bread-enjoyed');
      const nearby = (Object.keys(NPC_LOCATIONS) as AdventureNpcId[]).find((id) => npcPresent(world, id));
      const sharing = /分享|分给|一起|share/.test(action.approach ?? '');
      observation = sharing && nearby ? `小Z把温热面包掰开，和${NPCS[nearby].name}分了一半。她把另一半举到通话窗口：“这块算你的。等找到办法，真请你吃。”` : '小Z咬了一口面包，肩膀终于放松下来：“嗯，先把肚子照顾好也很重要。”';
      emotion = 'happy';
    } else if (world.location === 'inn' && target === 'hand-lamp' && !owns(world, 'hand-lamp')) return unchanged('手提灯属于岚姨，先向她借用比较好。');
    else if (world.location === 'bakery' && target === 'tray' && !owns(world, 'tray')) return unchanged('烤盘属于麦叔，先向他说明想法并借用。');
    else if (world.location === 'landing' && ['lantern', 'repair-kit', 'hand-lamp', 'tray', 'windows'].includes(target ?? '')) {
      if (ferrykeeperAway(world)) return unchanged('阿澈还没回来。先等他带回答复，再一起确认迎客灯的位置和操作。');
      if (has(world, 'welcome-complete')) {
        const repair = (target === 'lantern' || target === 'repair-kit') && !['relay', 'reflect', 'light'].includes(topic);
        if (!repair) return unchanged('旅客已经上岸，不必重新迎接。旧岸灯若还没修好，也可以继续检查和修理。', true);
        if (lampRepaired(world)) return unchanged('旧岸灯已经修好，火苗很稳，不需要再换一套材料。', true);
        if (!knows(world, 'lantern-damage')) return unchanged('先看看旧岸灯哪里坏了，再决定怎么修。');
        if (!owns(world, 'repair-kit')) return unchanged('补修还需要干灯芯和固定材料，可以先向面包房的店主问问。');
        take(next, 'repair-kit'); flag(next, 'repair-after-welcome'); learn(next, 'repair-after-welcome');
        observation = '旅客已经往镇里去了。小Z递上干灯芯和细铁丝，阿澈打开旧岸灯的灯罩；两人换好灯芯、固定挡雨片，又试了一次。火苗稳稳亮起来，值守台旁多了一团暖光。“刚才那个办法帮上忙了，”阿澈说，“现在这盏也修好了。”';
        emotion = 'happy';
      } else {
        if (!knows(world, 'welcome-purpose')) return unchanged('阿澈就在旁边，先问清这盏灯的用途和现场安排，再动手比较稳妥。');
        // Structured objects express the intended method. Never execute a route
        // just because its name appears inside a negated natural-language idea.
        const wantsRelay = target === 'windows' || topic === 'relay';
        const wantsReflect = target === 'tray' || topic === 'reflect';
        const wantsBorrowed = target === 'hand-lamp' || topic === 'light';
        if (wantsRelay) {
          if (!knows(world, 'relay-plan')) return unchanged('小Z还没确认沿河窗户能否从这里看见，可以先观察坡上的窗户。');
          if (!has(world, 'inn-recruited') || !has(world, 'bakery-recruited')) return unchanged('一起亮灯需要先征得旅店和面包房两位店主同意；可以把现场的需要告诉他们。');
          observation = finishWelcome(next, 'relay');
        } else if (wantsReflect) {
          if (!owns(world, 'hand-lamp') || !owns(world, 'tray')) return unchanged('这个反光办法需要一盏有罩手提灯和一面光亮烤盘，目前还没有借齐。');
          take(next, 'hand-lamp'); take(next, 'tray'); observation = finishWelcome(next, 'reflected');
        } else if (wantsBorrowed) {
          if (!owns(world, 'hand-lamp')) return unchanged('手上还没有能放稳的有罩手提灯，需要先向灯的主人说明用途并借用。');
          take(next, 'hand-lamp'); observation = finishWelcome(next, 'borrowed');
        } else {
          if (!knows(world, 'lantern-damage')) return unchanged('还没仔细检查灯哪里坏了，可以先观察灯芯和挡雨片。');
          if (!owns(world, 'repair-kit')) return unchanged('旧灯芯湿透，挡雨片也需要固定。手上还没有干灯芯、灯油和固定材料，可以找店主问问。');
          take(next, 'repair-kit'); observation = finishWelcome(next, 'repaired');
        }
        emotion = 'happy';
      }
    } else return unchanged('小Z认真试着理解这个办法，但眼下的物品和场地还不足以实施。可以换个对象、找人商量，或先补充观察。');
  } else if (action.kind === 'rest') {
    if (target && target !== 'lodging' && target !== world.location) return unchanged('可以就在眼前的地方歇一会儿；去别处需要先动身。');
    if (target === 'lodging' && (world.location !== 'inn' || !has(world, 'lodging'))) return unchanged('床铺还不在眼前。可以先原地缓一缓，安排好住宿后再去铺位歇着。');
    flag(next, 'taking-break');
    if (world.location === 'inn') {
      observation = has(world, 'lodging')
        ? '小Z坐到自己的铺位边，往软被上靠了靠，终于松开肩膀。她把通话窗口扶稳：“让我缓一缓，刚才一直绷着呢。”\n\n炉火在一旁轻轻响着。她只是歇一会儿，还没有睡下；今晚的住处已经留好，之后想出门仍可以继续探索。'
        : '小Z在炉边停下来缓了口气，扶稳通话窗口。柜台与门口都还在眼前，等缓过来就能继续商量去向。';
    } else observation = `小Z在${LOCATIONS[world.location]}停下脚步，伸了伸肩膀，朝通话窗口轻轻笑了一下：“先让我缓口气。”\n\n她仍在原地，没有睡下，也没有错过任何约定。歇过以后随时可以继续走。`;
  } else if (action.kind === 'finish-night') {
    if (world.location !== 'inn') return unchanged('可以先回留灯旅店，确认住处后再安心休息。');
    if (!has(world, 'lodging')) return unchanged('还没有安排今晚的铺位。可以先看看价目牌，或向旅店掌柜问问。');
    if (!has(world, 'night-prepared')) return unchanged('小Z还没有准备睡下。可以先回铺位聊聊这一夜，准备好以后再道晚安。');
    learn(next, 'guestbook-two');
    const shared = has(world, 'welcome-relay');
    const supported = has(world, 'ferrykeeper-supported');
    const welcomed = has(world, 'welcome-complete');
    const title = welcomed ? supported ? '灯亮以后，学会开口' : shared ? '一条街的灯' : '第一盏灯，两个名字' : '先把今晚过好';
    observation = welcomed
      ? '炉边已经铺好了软被。岚姨翻开客簿：“一位？”\n\n小Z下意识看向悬浮窗口。还没开口，岚姨就把笔停住，朝你点了一下头，在纸上写下：\n\n“两位同行，一位住宿。”\n\n小Z把那行字念了两遍，尾音越来越轻。窗外的河风吹过风铃，她把窗口挪到枕边：“今天我们没找到回去的门，但也不是只有我一个人来到这里。”\n\n“这一夜，我会好好记着。晚安。”'
      : '岚姨铺好炉边的软被，翻开客簿：“一位？”小Z看了看通话窗口，说：“住的是一位，不过……我们是一起走过来的。”\n\n岚姨笑着写下：“两位同行，一位住宿。”\n\n小Z把窗口挪到枕边，把那张“先歇一歇”的纸签展平。刚拿到它的时候，她还站在陌生的广场；现在，纸签有了能放好的地方。\n\n“我想记住的就是这个。”她轻轻碰了碰窗口，“刚来时是你接住了我的声音，现在有人给我们留了名字。晚安。”';
    if (welcomed) {
      const recall = supported ? '小Z想起阿澈站在已经亮着的灯旁，把请求说给两家店主听。她轻轻碰了碰窗口：“灯亮以后，也可以把需要说出来。”'
        : shared ? '小Z想起临河的窗灯，轻轻数着：“一盏，两盏……原来我们最后借到的是一条街。”'
        : has(world, 'welcome-reflected') ? '小Z想起烤盘接住的那团光，手上又比画了一次：“他家的烤盘，今晚当了一次月亮。”'
        : has(world, 'welcome-borrowed') ? '小Z想起值守台上的手提灯：“有时候，先借一盏能亮的就够了。”'
        : '小Z回想着试灯的那一刻：换过的灯芯稳稳亮着，挡雨片也固定好了。';
      const followup = has(world, 'repair-after-welcome') ? '后来，你们又把旧岸灯补修好。迎接旅客的那一团光没有被忘掉，镇上也多留住了一盏灯。' : '';
      observation = `${recall}${followup ? `\n\n${followup}` : ''}\n\n${observation}`;
    }
    next.ending = { id: welcomed ? supported ? 'shared-support' : shared ? 'shared-light' : 'first-light' : 'quiet-night', title, text: observation };
    next.flags = next.flags.filter((entry) => entry !== 'night-prepared' && entry !== 'taking-break');
    emotion = 'shy';
  }

  // Greeting is incidental to a successful face-to-face exchange, never to
  // arriving, inspecting a person/object, or a rejected attempt.
  const speakingNpc = npcId ?? (action.kind === 'buy' ? world.location === 'inn' ? 'innkeeper'
    : world.location === 'bakery' ? 'baker' : undefined : action.kind === 'finish-night' ? 'innkeeper' : undefined);
  if (speakingNpc && !knowsAdventureNpc(world, speakingNpc)) {
    learn(next, `${speakingNpc}-introduced`);
    observation = `${FACTS[`${speakingNpc}-introduced`]}${observation ? `\n\n${observation}` : ''}`;
  }
  observation = adventurePublicText(next, observation);

  // Repeated observation and conversations are allowed, but never manufacture resources or history.
  const changed = next.location !== world.location || next.coins !== world.coins || Boolean(next.ending)
    || next.inventory.join('|') !== world.inventory.join('|') || next.knownFactIds.join('|') !== world.knownFactIds.join('|')
    || next.flags.join('|') !== world.flags.join('|');
  if (changed) next.actionHistory.push({ ...action });
  if (changed) projectProgress(next);
  const resultWorld = changed ? next : world;
  return { world: resultWorld, accepted: true, changed, observation, emotion,
    ...(npcId ? { npc: encounter(npcId, resultWorld, observation) } : {}),
  };
}
