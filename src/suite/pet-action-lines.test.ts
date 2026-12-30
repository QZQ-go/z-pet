import { describe, expect, it } from 'vitest';
import {
  sanitizePetActionDescriptions,
  sanitizePetActionLines,
} from './pet-action-lines';

describe('pet action lines and descriptions', () => {
  it('sanitizes touch lines and clip cues while isolating malformed entries', () => {
    expect(sanitizePetActionLines([
      { trigger: 'pet-click.head', touch: 'single', text: '轻一点' },
      { trigger: 'pet-click.head', text: '坏\n句子' },
      { trigger: 'scheduler.free-activity', materialId: 'm', clipId: 'c', cues: [
        { atMs: 1000, text: '先说' },
        { atMs: 900, text: '乱序' },
      ] },
    ])).toEqual([{ trigger: 'pet-click.head', touch: 'single', text: '轻一点' }]);
  });

  it('keeps descriptions at the 160 code-point limit', () => {
    const valid = '喵'.repeat(160);
    const invalid = '喵'.repeat(161);
    expect(sanitizePetActionDescriptions([
      { materialId: 'm', description: valid },
      { materialId: 'm', description: invalid },
      { materialId: 'm', clipId: 'c', cues: [{ atMs: 0, description: '开始' }] },
    ])).toEqual([
      { materialId: 'm', description: valid },
      { materialId: 'm', clipId: 'c', cues: [{ atMs: 0, description: '开始' }] },
    ]);
  });

  it('rejects raw controls, unpaired surrogates and ambiguous line shapes', () => {
    expect(sanitizePetActionLines([
      { trigger: 'pet-click.head', text: 'ok\u2028bad' },
      { trigger: 'pet-click.head', text: '\ud800' },
      { trigger: 'pet-click.head', text: 'ok', cues: [] },
      { trigger: 'pet-click.head', text: 'ok', materialId: '' },
      { trigger: 'pet-click.head', text: 'ok', clipId: 'orphan' },
      { trigger: 'pet-click.head', text: 'good' },
    ])).toEqual([{ trigger: 'pet-click.head', text: 'good' }]);
  });

  it('counts every cue toward the group limit without dropping later valid entries', () => {
    const cues = Array.from({ length: 33 }, (_, index) => ({ atMs: index, text: String(index) }));
    expect(sanitizePetActionLines([
      { trigger: 'scheduler.free-activity', materialId: 'm', clipId: 'c', cues },
      { trigger: 'pet-click.body', text: 'later' },
    ])).toEqual([{ trigger: 'pet-click.body', text: 'later' }]);
  });
});
