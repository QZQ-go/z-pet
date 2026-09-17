import type { AdventureMessage, AdventureWorld } from './types';
import { createAdventureWorld, getAdventureView, replayAdventureWorld, sanitizeAdventureWorld } from './world';
import { ADVENTURE_OPENING } from './content';

export const ADVENTURE_RUN_LIMIT = 20;
export const ADVENTURE_MESSAGE_LIMIT = 320;
const STORE_LIMIT = 4_000_000;
export type AdventureRun = {
  version: 2;
  id: string;
  suiteId: string;
  address: string;
  createdAt: string;
  updatedAt: string;
  world: AdventureWorld;
  messages: AdventureMessage[];
  notes: string;
};

export function createAdventureRun(suiteId: string, address: string, id: string = crypto.randomUUID()): AdventureRun {
  const now = new Date().toISOString();
  return {
    version: 2, id, suiteId, address: address.trim().slice(0, 24) || '搭档', createdAt: now, updatedAt: now,
    world: createAdventureWorld(), notes: '',
    messages: [{ id: `${id}:opening`, role: 'assistant', kind: 'opening', speaker: '小Z', text: ADVENTURE_OPENING.replace('搭档，接通了！', () => `${address.trim().slice(0, 24) || '搭档'}，接通了！`) }],
  };
}

function bounded(value: unknown, limit: number, empty = false): value is string {
  return typeof value === 'string' && value.length <= limit && (empty || Boolean(value.trim()));
}

export function parseAdventureRun(value: unknown, suiteId: string): AdventureRun {
  if (!value || typeof value !== 'object') throw new Error('invalid-adventure');
  const run = value as AdventureRun;
  if (run.version !== 2 || run.suiteId !== suiteId || !bounded(run.id, 128) || !bounded(run.address, 24)
    || !bounded(run.notes, 2000, true) || !bounded(run.createdAt, 40) || !Number.isFinite(Date.parse(run.createdAt))
    || !bounded(run.updatedAt, 40) || !Number.isFinite(Date.parse(run.updatedAt))
    || !Array.isArray(run.messages) || !run.messages.length || run.messages.length > ADVENTURE_MESSAGE_LIMIT) throw new Error('invalid-adventure');
  const world = sanitizeAdventureWorld(run.world);
  const ids = new Set<string>();
  const messages = run.messages.map((message): AdventureMessage => {
    if (!message || !bounded(message.id, 128) || ids.has(message.id) || !bounded(message.text, 8000)
      || !['user', 'assistant'].includes(message.role) || !['opening', 'dialogue', 'observation', 'npc'].includes(message.kind)
      || (message.speaker !== undefined && !bounded(message.speaker, 40))) throw new Error('invalid-adventure-message');
    ids.add(message.id);
    return { id: message.id, role: message.role, kind: message.kind, text: message.text, ...(message.speaker ? { speaker: message.speaker } : {}) };
  });
  if (messages[0].kind !== 'opening' || messages[0].role !== 'assistant'
    || messages.slice(1).some((message) => message.kind === 'opening')) throw new Error('invalid-adventure-opening');
  return { version: 2, id: run.id, suiteId, address: run.address, createdAt: run.createdAt, updatedAt: run.updatedAt, notes: run.notes, world, messages };
}

/** Start a separate journey before its final farewell without rewriting the original. */
export function reopenAdventureRun(run: AdventureRun, id: string = crypto.randomUUID()): AdventureRun {
  const source = parseAdventureRun(run, run.suiteId);
  if (!source.world.ending || id === source.id) throw new Error('adventure-cannot-reopen');
  const history = source.world.actionHistory;
  const prepareIndex = history.map((action) => action.kind).lastIndexOf('prepare-night');
  if (prepareIndex < 0 || history[history.length - 1]?.kind !== 'finish-night') throw new Error('adventure-cannot-reopen');
  const world = replayAdventureWorld(history.slice(0, prepareIndex));
  const view = getAdventureView(world);
  const reopened = createAdventureRun(source.suiteId, source.address, id);
  // Saved messages have no action/turn linkage. Guessing a cutoff from prose
  // would carry the ending or later conversation into an earlier world.
  reopened.world = world;
  reopened.notes = source.notes;
  reopened.messages = [
    { ...source.messages[0], id: `${id}:opening` },
    { id: `${id}:reopened`, role: 'assistant', kind: 'observation', speaker: '见闻', text:
      `原旅途的结局和完整对话已保留。这是一份从道晚安前继续的旅途，可以接着探索。\n\n${view.phaseLabel} · ${view.locationLabel}\n${view.scene}\n\n小Z随身有 ${view.coins} 枚铜币${view.inventory.length ? `，以及${view.inventory.join('、')}` : ''}。\n\n已确认的见闻：\n${view.knownFacts.join('\n')}` },
  ];
  return parseAdventureRun(reopened, source.suiteId);
}

export function createAdventureStore(storage: Pick<Storage, 'getItem' | 'setItem'>, suiteId: string) {
  const key = `z-pet.story.v2.${encodeURIComponent(suiteId)}`;
  let baseline: string | null | undefined;
  return {
    read(): AdventureRun[] {
      const raw = storage.getItem(key);
      if (raw === null) { baseline = null; return []; }
      if (raw.length > STORE_LIMIT) throw new Error('adventure-store-limit');
      const data = JSON.parse(raw);
      if (data?.version !== 2 || !Array.isArray(data.runs) || data.runs.length > ADVENTURE_RUN_LIMIT) throw new Error('invalid-adventure-store');
      const runs: AdventureRun[] = data.runs.map((run: unknown) => parseAdventureRun(run, suiteId));
      if (new Set(runs.map((run) => run.id)).size !== runs.length) throw new Error('duplicate-adventure-run');
      baseline = raw;
      return runs;
    },
    write(runs: readonly AdventureRun[]): void {
      if (baseline === undefined || storage.getItem(key) !== baseline) throw new Error('adventure-store-conflict');
      if (runs.length > ADVENTURE_RUN_LIMIT) throw new Error('adventure-run-limit');
      const safe = runs.map((run) => parseAdventureRun(run, suiteId));
      if (new Set(safe.map((run) => run.id)).size !== safe.length) throw new Error('duplicate-adventure-run');
      const raw = JSON.stringify({ version: 2, runs: safe });
      if (raw.length > STORE_LIMIT) throw new Error('adventure-store-limit');
      storage.setItem(key, raw);
      baseline = raw;
    },
  };
}
