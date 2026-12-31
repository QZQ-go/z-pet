import { describe, expect, it } from 'vitest';
import {
  findPetActionTextReferenceIssue,
  sanitizePetActionDescriptions,
  sanitizePetActionLine,
  sanitizePetActionLines,
} from './pet-action-lines';
import revealFixture from './pet-action-reveal-points.fixture.json';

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

  it('keeps local and host line indices aligned after isolating an invalid point sequence', () => {
    const materials = [{ id: 'material', clipRef: { id: 'clip' } }];
    const clips = { clip: { frameCount: 7, fps: 24 } };
    const after = { trigger: 'pet-click.body', text: '后一句' };
    for (const { points, issue } of revealFixture.cases) {
      const cue = { ...revealFixture.cue, revealPoints: points };
      const start = { atMs: 0, text: '开场' };
      const line = { trigger: 'scheduler.free-activity', materialId: 'material', clipId: 'clip', cues: [start, cue] };
      const lines = sanitizePetActionLines([line, after], {
        accepts: entry => !findPetActionTextReferenceIssue(entry, materials, clips),
      });
      const normalized = { ...line, cues: [start, { ...cue, text: cue.text.trim() }] };
      expect(lines).toEqual(issue ? [after] : [normalized, after]);
    }
  });

  it('bounds points by the next cue and three seconds, independently of sentence and code point budgets', () => {
    const binding = { trigger: 'scheduler.free-activity', materialId: 'm', clipId: 'c' };
    const cue = (time: number) => ({ atMs: 10, text: '喵呜', revealPoints: [{ graphemeIndex: 1, atMs: time }] });
    for (const next of [40, 4000]) {
      const end = Math.min(next, 3010);
      const line = (time: number) => ({ ...binding, cues: [cue(time), { atMs: next, text: '下一句' }] });
      expect(sanitizePetActionLine(line(end - 1))).toEqual(line(end - 1));
      expect(sanitizePetActionLine(line(end))).toBeUndefined();
    }
    const cues = Array.from({ length: 32 }, (_, i) => ({
      atMs: 50 * i, text: '🐈'.repeat(48),
      revealPoints: Array.from({ length: 47 }, (_, j) => ({ graphemeIndex: j + 1, atMs: 50 * i + j + 1 })),
    }));
    expect(sanitizePetActionLines([{ ...binding, cues }])).toEqual([{ ...binding, cues }]);
    cues[0].text += '🐈';
    expect(sanitizePetActionLine({ ...binding, cues })).toBeUndefined();
    const { text, revealPoints } = cue(11);
    expect(sanitizePetActionLine({ trigger: 'pet-click.body', text, revealPoints })).toBeUndefined();
    expect(sanitizePetActionDescriptions([{ materialId: 'm', clipId: 'c', cues: [
      { atMs: 10, description: '静坐', revealPoints },
    ] }])).toEqual([]);
  });
});
