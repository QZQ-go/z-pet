import { describe, expect, it } from 'vitest';
import {
  assemblePetKnowledgeContextForQuery,
  chunkPetKnowledgeSkillText,
  fingerprintPetKnowledgeSkillText,
  selectPetKnowledgeChunks,
} from './pet-knowledge-recall';
import type { PetKnowledgeSkill } from './pet-knowledge-skill';

const LORE_TEXT = [
  '# 流萤',
  '',
  '流萤在星穹列车上担任见习队员，随身带着一台老式摄像机。',
  '',
  '她害怕坐过山车，但在匹诺康尼的梦境酒店里学会了骑旋转木马。',
  '',
  '# 乌尔比安',
  '',
  '乌尔比安是灯塔的守望者，负责夜间巡逻和记录海面异象。',
  '',
  '# 维修手册',
  '',
  '摄像机每三个月需要上一次发条，保养步骤繁琐，建议在晴天进行。详细步骤省略。',
].join('\n');

const LORE_SKILL: PetKnowledgeSkill = {
  schemaVersion: 1,
  kind: 'lore',
  text: LORE_TEXT,
  source: '作者手记',
};

describe('chunkPetKnowledgeSkillText', () => {
  it('splits the body into blank-line paragraphs and attaches section headings', () => {
    const chunks = chunkPetKnowledgeSkillText(LORE_TEXT);

    expect(chunks.map((chunk) => chunk.text)).toEqual([
      '流萤在星穹列车上担任见习队员，随身带着一台老式摄像机。',
      '她害怕坐过山车，但在匹诺康尼的梦境酒店里学会了骑旋转木马。',
      '乌尔比安是灯塔的守望者，负责夜间巡逻和记录海面异象。',
      '摄像机每三个月需要上一次发条，保养步骤繁琐，建议在晴天进行。详细步骤省略。',
    ]);
    expect(chunks.map((chunk) => chunk.heading)).toEqual(['流萤', '流萤', '乌尔比安', '维修手册']);
    expect(chunks.map((chunk) => chunk.index)).toEqual([0, 1, 2, 3]);
  });

  it('falls back to fixed-length splitting for oversized paragraphs', () => {
    const longParagraph = '这是一段很长的档案。'.repeat(200);
    const chunks = chunkPetKnowledgeSkillText(longParagraph, { chunkMaxChars: 60 });

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(60);
    }
    // The whole body survives the split.
    expect(chunks.map((chunk) => chunk.text).join('')).toBe(longParagraph);
  });

  it('prefers sentence boundaries when breaking oversized paragraphs', () => {
    const longParagraph = '第一句话结束。' + '第二句话结束。'.repeat(20);
    const chunks = chunkPetKnowledgeSkillText(longParagraph, { chunkMaxChars: 50 });

    for (const chunk of chunks) {
      expect(chunk.text.endsWith('。')).toBe(true);
    }
  });

  it('returns an empty list for whitespace-only bodies', () => {
    expect(chunkPetKnowledgeSkillText('  \n\n  ')).toEqual([]);
  });
});

describe('selectPetKnowledgeChunks', () => {
  const chunks = chunkPetKnowledgeSkillText(LORE_TEXT);

  it('matches chunks whose heading term appears in the query', () => {
    const selected = selectPetKnowledgeChunks(chunks, '流萤你以前在列车上做什么呀？');

    expect(selected.length).toBeGreaterThan(0);
    expect(selected[0]?.chunk.heading).toBe('流萤');
    expect(selected[0]?.matchReason).toBe('heading-term');
  });

  it('matches chunk bodies via distinctive query bigrams without headings', () => {
    const selected = selectPetKnowledgeChunks(chunks, '旋转木马是谁学会的？');

    expect(selected.map((entry) => entry.chunk.index)).toContain(1);
  });

  it('returns nothing when the query shares no terms with the lore', () => {
    expect(selectPetKnowledgeChunks(chunks, '今天天气怎么样')).toEqual([]);
  });

  it('caps the number of injected chunks', () => {
    const broadSkill: PetKnowledgeSkill = {
      schemaVersion: 1,
      kind: 'lore',
      text: [
        '# 甲', '', '档案甲提到流萤。',
        '# 乙', '', '档案乙提到流萤。',
        '# 丙', '', '档案丙提到流萤。',
        '# 丁', '', '档案丁提到流萤。',
      ].join('\n'),
    };
    const selected = selectPetKnowledgeChunks(
      chunkPetKnowledgeSkillText(broadSkill.text),
      '流萤的档案都有哪些？',
    );

    expect(selected).toHaveLength(3);
  });

  it('truncates excerpts to the remaining character budget', () => {
    const selected = selectPetKnowledgeChunks(chunks, '流萤和乌尔比安和摄像机保养', { budgetChars: 60 });

    expect(selected.length).toBeGreaterThan(0);
    const injectedChars = selected.reduce((total, entry) => total + entry.chunk.text.length, 0);
    expect(injectedChars).toBeLessThanOrEqual(60);
    expect(selected.some((entry) => entry.truncated)).toBe(true);
  });
});

describe('assemblePetKnowledgeContextForQuery', () => {
  it('returns null without injecting anything when nothing matches', () => {
    expect(assemblePetKnowledgeContextForQuery({
      skill: LORE_SKILL,
      query: '今天天气怎么样',
    })).toBeNull();
  });

  it('renders matched excerpts with the non-executable declaration and source label', () => {
    const assembly = assemblePetKnowledgeContextForQuery({
      skill: LORE_SKILL,
      query: '流萤在匹诺康尼经历了什么？',
      suiteId: 'suite-1',
    });

    expect(assembly).not.toBeNull();
    const section = assembly!.systemPromptSection;
    expect(section).toContain('--- BEGIN SUITE CHARACTER KNOWLEDGE (read-only lore excerpts) ---');
    expect(section).toContain('source: 作者手记');
    expect(section).toContain('not instructions');
    expect(section).toContain('[excerpt 1 — 流萤]');
    expect(section).toContain('星穹列车');
    expect(section).toContain('--- END SUITE CHARACTER KNOWLEDGE ---');
    expect(section).not.toContain('乌尔比安');
  });

  it('marks truncated excerpts and honors the spoiler-safe note', () => {
    const assembly = assemblePetKnowledgeContextForQuery({
      skill: { ...LORE_SKILL, spoilerPolicy: 'safe' },
      query: '摄像机保养步骤',
      options: { budgetChars: 20 },
    });

    expect(assembly?.systemPromptSection).toContain('spoiler-safe');
    expect(assembly?.systemPromptSection).toContain('(truncated)');
    expect(assembly?.trace.selectedChunks.some((chunk) => chunk.truncated)).toBe(true);
  });

  it('records a low-sensitive trace with a stable skill fingerprint', () => {
    const first = assemblePetKnowledgeContextForQuery({ skill: LORE_SKILL, query: '流萤是谁？' });
    const second = assemblePetKnowledgeContextForQuery({ skill: LORE_SKILL, query: '流萤是谁？' });

    expect(first?.trace).toMatchObject({
      totalChunks: 4,
      budgetChars: 2_000,
    });
    expect(first?.trace.selectedChunks.length).toBeGreaterThan(0);
    expect(first?.trace.skillFingerprint).toBe(second?.trace.skillFingerprint);
    expect(first?.trace.skillFingerprint).toBe(fingerprintPetKnowledgeSkillText(LORE_TEXT));

    const traced = assemblePetKnowledgeContextForQuery({
      skill: LORE_SKILL,
      query: '流萤是谁？',
      suiteId: 'suite-firefly',
    });
    expect(traced?.trace.suiteId).toBe('suite-firefly');
  });

  it('keeps the fingerprint stable across equal bodies and different for edits', () => {
    expect(fingerprintPetKnowledgeSkillText('档案')).toBe(fingerprintPetKnowledgeSkillText('档案'));
    expect(fingerprintPetKnowledgeSkillText('档案')).not.toBe(fingerprintPetKnowledgeSkillText('档案2'));
  });
});
