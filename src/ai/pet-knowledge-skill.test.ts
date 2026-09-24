import { describe, expect, it } from 'vitest';
import {
  PET_KNOWLEDGE_SKILL_LIMITS,
  sanitizeOptionalPetKnowledgeSkill,
  sanitizePetKnowledgeSkill,
} from './pet-knowledge-skill';

describe('sanitizePetKnowledgeSkill', () => {
  it('accepts a minimal lore skill', () => {
    expect(sanitizePetKnowledgeSkill({
      schemaVersion: 1,
      kind: 'lore',
      text: '流萤在星穹列车上担任列车组的见习成员。',
    })).toEqual({
      schemaVersion: 1,
      kind: 'lore',
      text: '流萤在星穹列车上担任列车组的见习成员。',
    });
  });

  it('accepts optional source and spoiler policy metadata', () => {
    expect(sanitizePetKnowledgeSkill({
      schemaVersion: 1,
      kind: 'lore',
      text: '虚构角色档案。',
      source: 'https://example.com/fan-lore',
      spoilerPolicy: 'mixed',
    })).toEqual({
      schemaVersion: 1,
      kind: 'lore',
      text: '虚构角色档案。',
      source: 'https://example.com/fan-lore',
      spoilerPolicy: 'mixed',
    });
  });

  it('preserves heading and blank-line structure used for chunking', () => {
    const text = '# 星穹列车\n\n流萤的章节经历。\n\n# 匹诺康尼\n\n梦境酒店的规则。';
    expect(sanitizePetKnowledgeSkill({ schemaVersion: 1, kind: 'lore', text })?.text).toBe(text);
  });

  it('normalizes line endings and strips control characters except newline and tab', () => {
    expect(sanitizePetKnowledgeSkill({
      schemaVersion: 1,
      kind: 'lore',
      text: '第一行\r\n第二行\u0000继续\u0007\t结尾',
    })?.text).toBe('第一行\n第二行 继续 \t结尾');
  });

  it('trims leading and trailing whitespace around the body', () => {
    expect(sanitizePetKnowledgeSkill({
      schemaVersion: 1,
      kind: 'lore',
      text: '\n\n  档案正文。\n\n',
    })?.text).toBe('档案正文。');
  });

  it('rejects non-object or array candidates', () => {
    expect(sanitizePetKnowledgeSkill(null)).toBeUndefined();
    expect(sanitizePetKnowledgeSkill('lore')).toBeUndefined();
    expect(sanitizePetKnowledgeSkill([{ schemaVersion: 1, kind: 'lore', text: 'x' }])).toBeUndefined();
  });

  it('rejects unsupported schemaVersion or kind', () => {
    const base = { kind: 'lore', text: '档案。' } as const;
    expect(sanitizePetKnowledgeSkill({ ...base, schemaVersion: 2 })).toBeUndefined();
    expect(sanitizePetKnowledgeSkill({ ...base, schemaVersion: '1' })).toBeUndefined();
    expect(sanitizePetKnowledgeSkill({ schemaVersion: 1, kind: 'executable', text: 'rm -rf /' })).toBeUndefined();
    expect(sanitizePetKnowledgeSkill({ schemaVersion: 1, text: '档案。' })).toBeUndefined();
  });

  it('rejects missing, empty, or non-string text', () => {
    expect(sanitizePetKnowledgeSkill({ schemaVersion: 1, kind: 'lore' })).toBeUndefined();
    expect(sanitizePetKnowledgeSkill({ schemaVersion: 1, kind: 'lore', text: '' })).toBeUndefined();
    expect(sanitizePetKnowledgeSkill({ schemaVersion: 1, kind: 'lore', text: '   \n ' })).toBeUndefined();
    expect(sanitizePetKnowledgeSkill({ schemaVersion: 1, kind: 'lore', text: 42 })).toBeUndefined();
  });

  it('rejects text beyond the independent knowledge body budget', () => {
    const overlong = '档'.repeat(PET_KNOWLEDGE_SKILL_LIMITS.textMaxLength + 1);
    expect(sanitizePetKnowledgeSkill({ schemaVersion: 1, kind: 'lore', text: overlong })).toBeUndefined();

    const atLimit = '档'.repeat(PET_KNOWLEDGE_SKILL_LIMITS.textMaxLength);
    expect(sanitizePetKnowledgeSkill({ schemaVersion: 1, kind: 'lore', text: atLimit })).toBeDefined();
  });

  it('drops invalid optional metadata instead of rejecting the skill', () => {
    expect(sanitizePetKnowledgeSkill({
      schemaVersion: 1,
      kind: 'lore',
      text: '档案。',
      source: '',
      spoilerPolicy: 'everything',
    })).toEqual({ schemaVersion: 1, kind: 'lore', text: '档案。' });

    expect(sanitizePetKnowledgeSkill({
      schemaVersion: 1,
      kind: 'lore',
      text: '档案。',
      source: 'a'.repeat(PET_KNOWLEDGE_SKILL_LIMITS.sourceMaxLength + 1),
    })).toEqual({ schemaVersion: 1, kind: 'lore', text: '档案。' });

    expect(sanitizePetKnowledgeSkill({
      schemaVersion: 1,
      kind: 'lore',
      text: '档案。',
      source: 123,
    })).toEqual({ schemaVersion: 1, kind: 'lore', text: '档案。' });
  });

  it('normalizes source metadata whitespace', () => {
    expect(sanitizePetKnowledgeSkill({
      schemaVersion: 1,
      kind: 'lore',
      text: '档案。',
      source: '  作者  手记\n第2版 ',
    })?.source).toBe('作者 手记 第2版');
  });
});

describe('sanitizeOptionalPetKnowledgeSkill', () => {
  it('keeps undefined absent and delegates present values', () => {
    expect(sanitizeOptionalPetKnowledgeSkill(undefined)).toBeUndefined();
    expect(sanitizeOptionalPetKnowledgeSkill({ schemaVersion: 2, kind: 'lore', text: 'x' })).toBeUndefined();
    expect(sanitizeOptionalPetKnowledgeSkill({ schemaVersion: 1, kind: 'lore', text: '档案。' }))
      .toEqual({ schemaVersion: 1, kind: 'lore', text: '档案。' });
  });
});
