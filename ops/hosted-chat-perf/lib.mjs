/**
 * Pure helpers for the hosted-chat performance harness. No side effects, no
 * I/O: everything here is unit-testable and shared by `run.mjs` and
 * `--compare` mode.
 */

/**
 * @param {readonly number[]} values
 * @returns {number} median value; even counts average the two middle values.
 */
export function median(values) {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * @param {readonly number[]} values
 * @returns {{min: number, max: number}}
 */
export function minMax(values) {
  if (values.length === 0) return { min: Number.NaN, max: Number.NaN };
  return { min: Math.min(...values), max: Math.max(...values) };
}

/**
 * Aggregates raw samples into a metric record.
 * @param {string} name
 * @param {{unit: string, layer: string, samples: number[], note?: string, extra?: Record<string, unknown>}} spec
 */
export function aggregateMetric(name, { unit, layer, samples, note, extra }) {
  const numeric = samples.filter((value) => typeof value === 'number' && Number.isFinite(value));
  return {
    name,
    unit,
    layer,
    samples: numeric,
    n: numeric.length,
    median: median(numeric),
    ...minMax(numeric),
    note: note ?? '',
    ...extra,
  };
}

const COLUMN_WIDTH = 8;

/**
 * Renders a markdown table. First row of `rows` is the header.
 * @param {string[][]} rows
 * @param {{align?: ('left'|'right')[], header?: string[]}} options
 */
export function markdownTable(rows, { align = [], header } = {}) {
  const body = header ? [header, ...rows] : rows;
  if (body.length === 0) return '';
  const width = Math.max(...body.map((row) => row.length));
  const columns = [];
  for (let index = 0; index < width; index += 1) {
    columns.push(Math.max(COLUMN_WIDTH, ...body.map((row) => String(row[index] ?? '').length)));
  }
  const alignment = (index) => (align[index] === 'right' ? '--:' : '---');
  const render = (row) => `| ${columns.map((width_, index) => String(row[index] ?? '').padEnd(width_)).join(' | ')} |`;
  const lines = [render(body[0]), `| ${columns.map((_, index) => alignment(index).padEnd(columns[index], '-')).join(' | ')} |`];
  for (const row of body.slice(1)) lines.push(render(row));
  return lines.join('\n');
}

const TIERS = ['B', 'KiB', 'MiB', 'GiB'];

/**
 * @param {number} kibibytes
 * @returns {number} mebibytes, one decimal.
 */
export function kibToMib(kibibytes) {
  return Math.round((kibibytes / 1024) * 10) / 10;
}

/**
 * Formats a byte-ish size the way the reports quote it.
 * @param {number} value value in `unit` source units (KiB on macOS ps).
 * @param {string} unit 'KiB' | 'B'
 */
export function formatMib(value, unit = 'KiB') {
  let current = Number(value);
  let tier = unit === 'B' ? 0 : 1;
  if (unit === 'B') current /= 1024;
  while (current >= 1024 && tier < TIERS.length - 1) {
    current /= 1024;
    tier += 1;
  }
  return `${Math.round(current * 10) / 10} ${TIERS[tier]}`;
}

/**
 * Median/min-max cell for compare tables: `median (min–max)` or `—`.
 * @param {{median: number, min: number, max: number, n: number}|undefined} metric
 * @param {string} unit
 */
export function metricCell(metric, unit) {
  if (!metric || !Number.isFinite(metric.median)) return '—';
  const digits = unit === 'ms' ? 1 : 1;
  const round = (value) => Math.round(value * 10 ** digits) / 10 ** digits;
  return `${round(metric.median)}（${round(metric.min)}–${round(metric.max)}，n=${metric.n}）`;
}

/**
 * Parses `--key value` / `--key=value` CLI arguments.
 * @param {readonly string[]} argv
 * @returns {Map<string, string|true>}
 */
export function parseArgs(argv) {
  const parsed = new Map();
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) continue;
    const eq = token.indexOf('=');
    if (eq > 0) {
      parsed.set(token.slice(2, eq), token.slice(eq + 1));
      continue;
    }
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith('--')) {
      parsed.set(token.slice(2), next);
      index += 1;
    } else {
      parsed.set(token.slice(2), true);
    }
  }
  return parsed;
}

/**
 * Builds the fixture reply for one turn: an immediately flushed first
 * fragment, a fixed-pace tail and a completion marker, ≈ `chars` code points.
 * @param {string} turn unique per-turn marker text
 * @param {number} chars target reply length in code points
 */
export function fixtureReplyPlan(turn, chars = 400) {
  const first = `【${turn}·1】`;
  const done = `【${turn}·完】`;
  const fillerUnit = '性能测量固定文本，';
  const fillerLength = Math.max(0, chars - Array.from(first).length - Array.from(done).length);
  const filler = (fillerUnit.repeat(Math.ceil(fillerLength / Array.from(fillerUnit).length))).slice(0, fillerLength);
  return { first, filler, done, text: first + filler + done };
}

/**
 * Splits the tail into evenly sized chunks for fixed-pace streaming.
 * @param {string} text tail text (filler + done marker)
 * @param {number} chunkCount
 */
export function chunkTail(text, chunkCount = 20) {
  const units = Array.from(text);
  const target = Math.min(Math.max(1, chunkCount), units.length);
  const size = Math.ceil(units.length / target);
  const chunks = [];
  for (let index = 0; index < units.length; index += size) chunks.push(units.slice(index, index + size).join(''));
  return chunks;
}
