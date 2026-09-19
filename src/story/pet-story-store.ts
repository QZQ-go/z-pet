import { advanceStory, createStoryRun, type StoryState } from './pet-story-model';

export const STORY_RUN_LIMIT = 20;
export const STORY_MESSAGE_LIMIT = 160;
const MAX_STORE_LENGTH = 2_000_000;

function text(value: unknown, max: number, allowEmpty = false): value is string {
  return typeof value === 'string' && value.length <= max && (allowEmpty || Boolean(value.trim()));
}

/** Validate persisted progress by replaying the authored choices, never by
 * accepting a saved beat, clue or ending as an independent source of truth. */
export function parseStoryRun(value: unknown, suiteId: string): StoryState {
  if (!value || typeof value !== 'object') throw new Error('invalid-story-save');
  const run = value as StoryState;
  if (run.version !== 1 || run.suiteId !== suiteId || !text(run.runId, 128)
    || !text(run.address, 24) || !text(run.summary, 2000, true) || typeof run.summaryEdited !== 'boolean'
    || !text(run.createdAt, 40) || !Number.isFinite(Date.parse(run.createdAt))
    || !text(run.updatedAt, 40) || !Number.isFinite(Date.parse(run.updatedAt))
    || !Array.isArray(run.advances) || run.advances.length > 7
    || !Array.isArray(run.messages) || run.messages.length > STORY_MESSAGE_LIMIT) throw new Error('invalid-story-save');
  let replay = createStoryRun(suiteId, run.address, run.runId, run.createdAt);
  for (const entry of run.advances) {
    if (!entry || entry.beat !== replay.beat || !text(entry.choiceId, 80)) throw new Error('invalid-story-save');
    const next = advanceStory(replay, entry.choiceId, run.updatedAt);
    if (next === replay) throw new Error('invalid-story-save');
    replay = next;
  }
  if (run.storyId !== replay.storyId || run.beat !== replay.beat || run.ending !== replay.ending
    || JSON.stringify(run.clues) !== JSON.stringify(replay.clues)) throw new Error('invalid-story-save');
  const ids = new Set<string>();
  const messages = run.messages.map((message) => {
    if (!message || !text(message.id, 128) || ids.has(message.id) || !text(message.text, 6000)
      || !['user', 'assistant'].includes(message.role) || !['authored', 'choice', 'dialogue'].includes(message.kind)) throw new Error('invalid-story-save');
    ids.add(message.id);
    return { id: message.id, role: message.role, text: message.text, kind: message.kind };
  });
  // Authored plot messages are reproducible; a damaged save cannot substitute
  // private text into the published plot or invent completed investigation.
  const authored = messages.filter((message) => message.kind !== 'dialogue').map(({ role, text: content, kind }) => ({ role, text: content, kind }));
  const expected = replay.messages.filter((message) => message.kind !== 'dialogue').map(({ role, text: content, kind }) => ({ role, text: content, kind }));
  if (JSON.stringify(authored) !== JSON.stringify(expected)) throw new Error('invalid-story-save');
  return { ...replay, messages, summary: run.summary, summaryEdited: run.summaryEdited, updatedAt: run.updatedAt };
}

export function createPetStoryStore(storage: Pick<Storage, 'getItem' | 'setItem'>, suiteId: string) {
  const key = `z-pet.story.v1.${encodeURIComponent(suiteId)}`;
  let lastRead: string | null | undefined;
  return {
    read(): StoryState[] {
      const raw = storage.getItem(key);
      if (raw === null) { lastRead = null; return []; }
      if (raw.length > MAX_STORE_LENGTH) throw new Error('story-store-too-large');
      const value = JSON.parse(raw);
      if (value?.version !== 1 || !Array.isArray(value.runs) || value.runs.length > STORY_RUN_LIMIT) throw new Error('invalid-story-store');
      const runs = value.runs.map((run: unknown) => parseStoryRun(run, suiteId)) as StoryState[];
      if (new Set(runs.map((run) => run.runId)).size !== runs.length) throw new Error('duplicate-story-run');
      lastRead = raw;
      return runs;
    },
    write(runs: readonly StoryState[]): void {
      if (lastRead === undefined || storage.getItem(key) !== lastRead) throw new Error('story-store-conflict');
      if (runs.length > STORY_RUN_LIMIT) throw new Error('story-run-limit');
      const safeRuns = runs.map((run) => parseStoryRun(run, suiteId));
      const raw = JSON.stringify({ version: 1, runs: safeRuns });
      if (raw.length > MAX_STORE_LENGTH) throw new Error('story-store-too-large');
      storage.setItem(key, raw);
      lastRead = raw;
    },
  };
}
