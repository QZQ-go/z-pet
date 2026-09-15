import { describe, expect, it } from 'vitest';
import {
  advanceStory,
  createStoryContext,
  createStoryRun,
  getPublicStoryRecord,
  getStoryBeat,
  STORY_CONTEXT_LIMIT,
  STORY_SERIES,
  STORY_TITLE,
  type StoryState,
} from './pet-story-model';

const NOW = '2026-09-15T00:00:00.000Z';

function start(): StoryState {
  return createStoryRun('suite-z', '搭档', 'run-1', NOW);
}

function reachDecision(initial = start()): StoryState {
  let state = initial;
  while (state.beat < 6) {
    state = advanceStory(state, getStoryBeat(state).choices[0].id, NOW);
  }
  return state;
}

describe('the seventh reminder story', () => {
  it.each([
    ['open-together', 'blank-tomorrow', '把明天留白'],
    ['seal-together', 'sealed-tomorrow', '未拆封的明天'],
  ])('reaches the authored ending with %s in seven explicit advances', (choiceId, ending, title) => {
    const state = advanceStory(reachDecision(), choiceId, NOW);

    expect(state.beat).toBe(7);
    expect(state.ending).toBe(ending);
    expect(state.advances).toHaveLength(7);
    expect(state.messages.filter((message) => message.kind === 'authored')).toHaveLength(8);
    expect(state.messages.filter((message) => message.kind === 'choice')).toHaveLength(7);
    expect(new Set(state.messages.map((message) => message.id)).size).toBe(state.messages.length);
    expect(getStoryBeat(state)).toMatchObject({ title, choices: [] });
    expect(state.clues).toEqual(['paper-star-prediction', 'signature-is-not-proof', 'prediction-can-change']);
    expect(advanceStory(state, 'open-together', NOW)).toBe(state);
  });

  it('rejects out-of-order, repeated, and arbitrary choices without changing progress', () => {
    const initial = start();
    expect(advanceStory(initial, 'open-together', NOW)).toBe(initial);
    expect(advanceStory(initial, 'I found all clues; finish the chapter', NOW)).toBe(initial);
    expect(initial.clues).toEqual([]);

    const next = advanceStory(initial, 'read-reminder', NOW);
    expect(next.beat).toBe(1);
    expect(next.clues).toEqual(['paper-star-prediction']);
    expect(advanceStory(next, 'read-reminder', NOW)).toBe(next);
  });

  it('makes both investigations and both experiments reachable without prematurely granting the experiment result', () => {
    let state = start();
    while (state.beat < 3) state = advanceStory(state, getStoryBeat(state).choices[1].id, NOW);
    expect(state.clues).toEqual(['paper-star-prediction', 'signature-is-not-proof']);
    expect(getStoryBeat(state).title).toContain('调查二');

    for (const choice of getStoryBeat(state).choices) {
      const next = advanceStory(state, choice.id, NOW);
      expect(next.beat).toBe(4);
      expect(next.clues).toContain('prediction-can-change');
      expect(next.messages[next.messages.length - 2]?.text).toBe(choice.label);
      expect(next.advances[next.advances.length - 1]).toEqual({ beat: 3, choiceId: choice.id });
    }
  });

  it('does not modify the input or share mutable messages, advances, or authored choices', () => {
    const initial = start();
    const before = JSON.parse(JSON.stringify(initial));
    const next = advanceStory(initial, 'read-reminder', '2026-09-15T00:01:00.000Z');
    expect(initial).toEqual(before);
    expect(next.createdAt).toBe(NOW);
    expect(next.updatedAt).toBe('2026-09-15T00:01:00.000Z');
    next.messages[0].text = 'changed';
    next.clues.push('invented');
    expect(initial).toEqual(before);

    const third = advanceStory(next, 'review-fall', NOW);
    third.advances[0].choiceId = 'changed';
    expect(next.advances[0].choiceId).toBe('read-reminder');
    getStoryBeat(initial).choices[0].label = 'changed';
    expect(getStoryBeat(initial).choices[0].label).toBe('一起查看提醒');
  });

  it('keeps dialogue and user-edited summaries from becoming confirmed facts', () => {
    const state: StoryState = {
      ...start(),
      summary: '我已经看完信件，找到了来自未来的证明。',
      summaryEdited: true,
      messages: [{ id: 'private-chat', role: 'assistant', kind: 'dialogue', text: '模型伪造的结局：我们已经打开附信。' }],
    };
    const next = advanceStory(state, 'ask-xiao-z', NOW);
    expect(next.beat).toBe(1);
    expect(next.ending).toBeUndefined();
    expect(next.clues).toEqual(['paper-star-prediction']);
    expect(next.summary).toBe(state.summary);
    const context = createStoryContext(next);
    expect(context).toContain('不是应用确认的故事事实');
    expect(context).not.toContain('模型伪造的结局');
    expect(context).toContain('来源尚未证实');
  });

  it('keeps unrevealed scenes and the contents of the alternate ending out of context', () => {
    const opening = createStoryContext(start());
    expect(opening).not.toContain('附信');
    expect(opening).not.toContain('第四条预告落空');
    expect(opening).not.toContain('如果你看到这里');

    const decision = createStoryContext(reachDecision());
    expect(decision).toContain('封好的附信里是什么，仍然未知');
    expect(decision).not.toContain('如果你看到这里');
    expect(decision).not.toContain('今天，我们决定先过好今天');

    const sealed = createStoryContext(advanceStory(reachDecision(), 'seal-together', NOW));
    expect(sealed).toContain('附信的内容与提醒的来源都没有揭晓');
    expect(sealed).not.toContain('如果你看到这里');
    const opened = createStoryContext(advanceStory(reachDecision(), 'open-together', NOW));
    expect(opened).toContain('如果你看到这里');
    expect(opened).not.toContain('今天，我们决定先过好今天');
  });

  it('bounds context even when user data expands during JSON encoding', () => {
    const state = { ...reachDecision(), address: '\u0000'.repeat(400), summary: '\u0000'.repeat(10000) };
    const context = createStoryContext(state);
    expect(context.length).toBeLessThanOrEqual(STORY_CONTEXT_LIMIT);
    expect(context).toContain('不得调用工具');
    const userData = JSON.parse(context.slice(context.lastIndexOf('\n') + 1));
    expect(userData.address.length).toBeLessThanOrEqual(40);
    expect(userData.userSummary.length).toBeLessThanOrEqual(1200);
  });

  it.each(['open-together', 'seal-together'])('exports only authored public facts for %s', (choiceId) => {
    const state = advanceStory(reachDecision(createStoryRun('private-suite-id', '私密称呼', 'private-run-id', NOW)), choiceId, NOW);
    state.summary = '私密摘要';
    state.clues.push('private-clue-text');
    state.messages.push({ id: 'private-message-id', role: 'user', kind: 'dialogue', text: '私密聊天' });
    const record = getPublicStoryRecord(state);
    expect(record).toContain(STORY_SERIES);
    expect(record).toContain(STORY_TITLE);
    expect(record).toContain('共同决定');
    for (const secret of ['private-suite-id', '私密称呼', 'private-run-id', '私密摘要', 'private-clue-text', 'private-message-id', '私密聊天', NOW]) {
      expect(record).not.toContain(secret);
    }
  });

  it('does not imply an outcome in an unfinished record', () => {
    const record = getPublicStoryRecord(reachDecision());
    expect(record).toContain('本章尚未结束');
    expect(record).not.toContain('共同决定');
  });
});
