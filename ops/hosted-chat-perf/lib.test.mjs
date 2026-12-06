import { describe, expect, it } from 'vitest';
import {
  aggregateMetric, chunkTail, fixtureReplyPlan, kibToMib, markdownTable, median, metricCell, minMax, parseArgs,
} from './lib.mjs';

describe('median', () => {
  it('returns the middle value for odd counts', () => {
    expect(median([3, 1, 2])).toBe(2);
  });
  it('averages the two middle values for even counts', () => {
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
  it('is NaN for empty input', () => {
    expect(Number.isNaN(median([]))).toBe(true);
  });
});

describe('minMax', () => {
  it('reports both extremes', () => {
    expect(minMax([5, 2, 8])).toEqual({ min: 2, max: 8 });
  });
});

describe('aggregateMetric', () => {
  it('drops non-finite samples and aggregates the rest', () => {
    const metric = aggregateMetric('m', {
      unit: 'ms', layer: 'ui', samples: [10, Number.NaN, 20, 30], note: 'n',
    });
    expect(metric.n).toBe(3);
    expect(metric.median).toBe(20);
    expect(metric.min).toBe(10);
    expect(metric.max).toBe(30);
    expect(metric.note).toBe('n');
    expect(metric.layer).toBe('ui');
  });
});

describe('markdownTable', () => {
  it('renders a header, a separator and padded rows', () => {
    const table = markdownTable([['a', 1]], { align: ['left', 'right'], header: ['x', 'y'] });
    const lines = table.split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('| x');
    expect(lines[1]).toMatch(/^\|[ :|-]+\|$/);
    expect(lines[2]).toContain('| a');
    expect(lines[2]).toContain('1');
  });
  it('supports right alignment markers', () => {
    expect(markdownTable([['b', 2]], { align: ['left', 'right'], header: ['x', 'y'] }).split('\n')[1]).toContain('--:');
  });
});

describe('parseArgs', () => {
  it('parses --key value and --key=value', () => {
    const parsed = parseArgs(['--tree', '/tmp/tree', '--samples=3', '--flag']);
    expect(parsed.get('tree')).toBe('/tmp/tree');
    expect(parsed.get('samples')).toBe('3');
    expect(parsed.get('flag')).toBe(true);
  });
});

describe('fixtureReplyPlan', () => {
  it('embeds unique first and done markers and reaches the target length', () => {
    const plan = fixtureReplyPlan('L1', 400);
    expect(plan.text.startsWith('【L1·1】')).toBe(true);
    expect(plan.text.endsWith('【L1·完】')).toBe(true);
    expect(Array.from(plan.text).length).toBe(400);
    expect(plan.first).toContain('L1');
  });
  it('keeps markers unique per turn', () => {
    expect(fixtureReplyPlan('L2', 400).first).not.toBe(fixtureReplyPlan('L3', 400).first);
  });
});

describe('chunkTail', () => {
  it('splits into at most chunkCount pieces covering all code points', () => {
    const chunks = chunkTail('性能测量固定文本【t·完】', 3);
    expect(chunks.length).toBeLessThanOrEqual(3);
    expect(chunks.join('')).toBe('性能测量固定文本【t·完】');
  });
  it('keeps short tails intact within the chunk budget', () => {
    const chunks = chunkTail('abc', 20);
    expect(chunks.length).toBeLessThanOrEqual(20);
    expect(chunks.join('')).toBe('abc');
  });
});

describe('kibToMib', () => {
  it('converts KiB to MiB with one decimal', () => {
    expect(kibToMib(2048)).toBe(2);
    expect(kibToMib(2560)).toBe(2.5);
  });
});

describe('metricCell', () => {
  it('formats median with min-max range', () => {
    expect(metricCell({ median: 12.34, min: 10, max: 20, n: 5 }, 'ms')).toBe('12.3（10–20，n=5）');
  });
  it('falls back to a dash without data', () => {
    expect(metricCell(undefined, 'ms')).toBe('—');
  });
});
