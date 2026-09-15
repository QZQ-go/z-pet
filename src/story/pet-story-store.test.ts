import { describe, expect, it } from 'vitest';
import { advanceStory, createStoryRun } from './pet-story-model';
import { createPetStoryStore, parseStoryRun } from './pet-story-store';

function storage() {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
}

describe('local story saves', () => {
  it('restores choice progress and private dialogue within its own suite', () => {
    const disk = storage(); const first = createPetStoryStore(disk, 'suite-a');
    expect(first.read()).toEqual([]);
    let run = advanceStory(createStoryRun('suite-a', '搭档', 'run-a'), 'read-reminder');
    run = { ...run, summary: '我的摘要', summaryEdited: true, messages: [...run.messages, { id: 'dialogue-a', role: 'user', kind: 'dialogue', text: '私人对话' }] };
    first.write([run]);
    expect(createPetStoryStore(disk, 'suite-a').read()).toEqual([run]);
    expect(createPetStoryStore(disk, 'suite-b').read()).toEqual([]);
    expect(() => parseStoryRun(run, 'suite-b')).toThrow();
  });

  it('rejects invented progress and corrupted authored text', () => {
    const run = createStoryRun('suite-a', '搭档', 'run-a');
    expect(() => parseStoryRun({ ...run, beat: 7, ending: 'blank-tomorrow' }, 'suite-a')).toThrow();
    expect(() => parseStoryRun({ ...run, clues: ['prediction-can-change'] }, 'suite-a')).toThrow();
    expect(() => parseStoryRun({ ...run, advances: [{ beat: 0, choiceId: 'open-together' }] }, 'suite-a')).toThrow();
    expect(() => parseStoryRun({ ...run, messages: [{ ...run.messages[0], text: '我已删除真实文件' }] }, 'suite-a')).toThrow();
    expect(() => parseStoryRun({ ...run, version: 2 }, 'suite-a')).toThrow();
  });

  it('does not overwrite a changed or unreadable save', () => {
    const disk = storage(); const first = createPetStoryStore(disk, 'suite-a'); const second = createPetStoryStore(disk, 'suite-a');
    first.read(); second.read();
    first.write([createStoryRun('suite-a', '搭档', 'run-a')]);
    expect(() => second.write([])).toThrow('story-store-conflict');
    expect(first.read()).toHaveLength(1);
    disk.setItem('z-pet.story.v1.suite-a', '{bad');
    const broken = createPetStoryStore(disk, 'suite-a');
    expect(() => broken.read()).toThrow();
    expect(() => broken.write([])).toThrow();
    expect(disk.getItem('z-pet.story.v1.suite-a')).toBe('{bad');
  });
});
