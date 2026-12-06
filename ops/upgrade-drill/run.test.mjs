import { describe, expect, it } from 'vitest';
import {
  collectChecks,
  contentText,
  conversationMessages,
  failedChecks,
  linearMessages,
  matchesSequence,
  turnIdOf,
} from './run.mjs';

describe('contentText', () => {
  it('passes plain string content through', () => {
    expect(contentText('hello')).toBe('hello');
  });

  it('joins the text parts of a multimodal content array', () => {
    expect(contentText([
      { type: 'text', text: 'before ' },
      { type: 'image', source: 'x' },
      { type: 'text', text: 'after' },
    ])).toBe('before after');
  });

  it('treats unknown content as empty text', () => {
    expect(contentText(null)).toBe('');
    expect(contentText([{ type: 'image' }])).toBe('');
  });
});

describe('conversationMessages / turnIdOf', () => {
  it('keeps only user and assistant entries in order', () => {
    const messages = conversationMessages([
      { role: 'system', content: 'instructions' },
      { role: 'user', content: 'q1' },
      { role: 'assistant', content: [{ type: 'text', text: 'a1' }] },
      { role: 'tool', content: 'result' },
      { role: 'user', content: 'q2' },
    ]);
    expect(messages).toEqual([
      { role: 'user', text: 'q1' },
      { role: 'assistant', text: 'a1' },
      { role: 'user', text: 'q2' },
    ]);
  });

  it('identifies a turn by the last user message', () => {
    expect(turnIdOf([
      { role: 'user', content: 'seed-c1-1' },
      { role: 'assistant', content: 'seed-c1-1-reply' },
      { role: 'user', content: 'seed-c1-2' },
    ])).toBe('seed-c1-2');
    expect(turnIdOf([{ role: 'system', content: 'x' }])).toBe('');
  });
});

describe('matchesSequence', () => {
  it('requires the same roles and texts in the same order', () => {
    expect(matchesSequence(
      [{ role: 'user', text: 'a' }, { role: 'assistant', text: 'b' }],
      [{ role: 'user', text: 'a' }, { role: 'assistant', text: 'b' }],
    )).toBe(true);
    expect(matchesSequence(
      [{ role: 'user', text: 'a' }],
      [{ role: 'user', text: 'a' }, { role: 'assistant', text: 'b' }],
    )).toBe(false);
    expect(matchesSequence(
      [{ role: 'user', text: 'a' }, { role: 'assistant', text: 'other' }],
      [{ role: 'user', text: 'a' }, { role: 'assistant', text: 'b' }],
    )).toBe(false);
  });
});

describe('linearMessages', () => {
  it('walks parents from the current message back to the root', () => {
    const rows = [
      { id: 'u1', parent_id: null, role: 'user', content: 'q1' },
      { id: 'a1', parent_id: 'u1', role: 'assistant', content: 'r1' },
      { id: 'u2', parent_id: 'a1', role: 'user', content: 'q2' },
    ];
    const path = linearMessages(rows, 'u2');
    expect(path.map(row => row.id)).toEqual(['u1', 'a1', 'u2']);
  });

  it('detects a parent cycle instead of looping', () => {
    const rows = [
      { id: 'u1', parent_id: 'u2', role: 'user', content: 'q1' },
      { id: 'u2', parent_id: 'u1', role: 'user', content: 'q2' },
    ];
    expect(() => linearMessages(rows, 'u1')).toThrow('cycle');
  });

  it('rejects a current message id outside the row set', () => {
    expect(() => linearMessages([{ id: 'u1', parent_id: null }], 'missing')).toThrow('missing');
  });
});

describe('collectChecks / failedChecks', () => {
  it('collects mixed check shapes and lists the failures', () => {
    const checks = collectChecks([
      { name: 'kept', pass: true, detail: 'ok' },
      { name: 'broken', pass: false, detail: 'why' },
      'missing-check',
    ]);
    expect(failedChecks(checks)).toEqual(['broken', 'missing-check']);
    expect(failedChecks([{ name: 'fine', pass: true }])).toEqual([]);
  });
});
