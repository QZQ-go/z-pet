import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  checkArchitectureFreshness,
  checkDoneTaskHandoffs,
  checkOpenTaskReviews,
  findDoneTaskHandoffConflicts,
  findUntrackedMarkdownLinkTargets,
} from './check-docs-health.mjs';

const roots = [];
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'zpet-docs-health-'));
  roots.push(root);
  return root;
}

function file(root, relative, content) {
  const absolute = path.join(root, relative);
  mkdirSync(path.dirname(absolute), { recursive: true });
  writeFileSync(absolute, content);
  return absolute;
}

function architecture(root, header = '> Verified: 2026-10-07\n> Code-Anchor: `src/runtime.ts#createRuntime`', relative = 'docs/architecture/overview.md') {
  return file(root, relative, `# Architecture\n\n> 状态：done\n${header}\n\n## 当前事实\n已核验。\n`);
}

describe('architecture freshness gates', () => {
  it('verifies required documents and opt-in done documents using named code anchors', async () => {
    const root = fixture();
    file(root, 'src/runtime.ts', 'export function createRuntime() {}');
    const overview = architecture(root);
    const optional = architecture(root, '> Verified: 2026-10-07\n> Code-Anchor: src/runtime.ts#createRuntime', 'docs/architecture/feature.done.md');
    expect(await checkArchitectureFreshness(root, [overview, optional], { today: '2026-10-07' }))
      .toEqual({ failures: [], warnings: [] });
  });

  it('does not silently accept missing required metadata, while untracked historical documents can remain unchanged', async () => {
    const root = fixture();
    const required = architecture(root, '');
    const historical = architecture(root, '', 'docs/architecture/historical.done.md');
    const result = await checkArchitectureFreshness(root, [required, historical], { today: '2026-10-07' });
    expect(result.failures).toHaveLength(2);
    expect(result.failures.every((failure) => failure.includes('overview.md'))).toBe(true);
  });

  it('detects removed files and renamed symbols without accepting a longer identifier', async () => {
    const root = fixture();
    const doc = architecture(root);
    expect((await checkArchitectureFreshness(root, [doc])).failures).toContainEqual(expect.stringContaining('missing code anchor file'));
    file(root, 'src/runtime.ts', 'export function createRuntimeV2() {}');
    expect((await checkArchitectureFreshness(root, [doc])).failures).toContainEqual(expect.stringContaining('missing code anchor symbol'));
  });

  it.each([
    'export function createRuntimeV2() {} // createRuntime was renamed',
    'export function createRuntimeV2() {} /* function createRuntime() {} */',
    'const previousName = "createRuntime"; export function createRuntimeV2() {}',
    'const example = `function createRuntime() {}`; export function createRuntimeV2() {}',
    'import { createRuntime } from "./legacy.js"; export function createRuntimeV2() {}',
  ])('rejects TS/JS anchors that survive only as prose, examples, or references (%s)', async (source) => {
    const root = fixture();
    file(root, 'src/runtime.mjs', source);
    const doc = architecture(root, '> Verified: 2026-10-07\n> Code-Anchor: src/runtime.mjs#createRuntime');
    expect((await checkArchitectureFreshness(root, [doc], { today: '2026-10-07' })).failures)
      .toContainEqual(expect.stringContaining('missing code anchor symbol declaration'));
  });

  it('accepts real local and type declarations without counting uses as declarations', async () => {
    const root = fixture();
    file(root, 'src/runtime.ts', 'export interface Runtime { ready: boolean }\nexport function createRuntime() { const committedGeneration = 1; return committedGeneration; }');
    const doc = architecture(root, '> Verified: 2026-10-07\n> Code-Anchor: src/runtime.ts#Runtime\n> Code-Anchor: src/runtime.ts#committedGeneration');
    expect(await checkArchitectureFreshness(root, [doc], { today: '2026-10-07' }))
      .toEqual({ failures: [], warnings: [] });
  });

  it.each([
    'pub fn createRuntimeV2() {} // fn createRuntime() {}',
    '/* nested /* fn createRuntime() {} */ comment */ pub fn createRuntimeV2() {}',
    'const OLD: &str = "fn createRuntime() {}"; pub fn createRuntimeV2() {}',
    'const OLD: &str = r###"/* fn createRuntime() {} */ \\""###; pub fn createRuntimeV2() {}',
    'const OLD: &[u8] = br#"fn createRuntime() {}"#; pub fn createRuntimeV2() {}',
  ])('rejects Rust anchors that survive only in comments or string literals (%s)', async (source) => {
    const root = fixture();
    file(root, 'src-tauri/src/runtime.rs', source);
    const doc = architecture(root, '> Verified: 2026-10-07\n> Code-Anchor: src-tauri/src/runtime.rs#createRuntime');
    expect((await checkArchitectureFreshness(root, [doc], { today: '2026-10-07' })).failures)
      .toContainEqual(expect.stringContaining('missing code anchor symbol declaration'));
  });

  it.each([
    'pub const fn createRuntime() {}',
    'pub fn createRuntime<\'a>(value: &\'a str) -> &\'a str { value }',
    'pub struct createRuntime { value: String }',
    'pub enum createRuntime { Ready }',
    'pub trait createRuntime {}',
    'pub type createRuntime = String;',
    'pub const createRuntime: usize = 1;',
    'pub static mut createRuntime: usize = 1;',
  ])('accepts actual Rust declarations (%s)', async (source) => {
    const root = fixture();
    file(root, 'src-tauri/src/runtime.rs', source);
    const doc = architecture(root, '> Verified: 2026-10-07\n> Code-Anchor: src-tauri/src/runtime.rs#createRuntime');
    expect(await checkArchitectureFreshness(root, [doc], { today: '2026-10-07' }))
      .toEqual({ failures: [], warnings: [] });
  });

  it.each(['2026-02-30', '2026-13-01', '2026-10-08', '2026-10'])('rejects invalid or future verification dates (%s)', async (date) => {
    const root = fixture();
    file(root, 'src/runtime.ts', 'const createRuntime = () => {};');
    const doc = architecture(root, `> Verified: ${date}\n> Code-Anchor: src/runtime.ts#createRuntime`);
    expect((await checkArchitectureFreshness(root, [doc], { today: '2026-10-07' })).failures).toHaveLength(1);
  });

  it('reports old verification as a warning without claiming that age proves incorrectness', async () => {
    const root = fixture();
    file(root, 'src/runtime.ts', 'const createRuntime = () => {};');
    const doc = architecture(root, '> Verified: 2026-07-01\n> Code-Anchor: src/runtime.ts#createRuntime');
    const result = await checkArchitectureFreshness(root, [doc], { today: '2026-10-07' });
    expect(result.failures).toEqual([]);
    expect(result.warnings).toContainEqual(expect.stringContaining('98 days ago'));
  });

  it.each(['src/../private.ts#createRuntime', 'src/*.ts#createRuntime', 'src/runtime.ts', '../runtime.ts#createRuntime'])('rejects invalid anchors (%s)', async (anchor) => {
    const root = fixture();
    const doc = architecture(root, `> Verified: 2026-10-07\n> Code-Anchor: ${anchor}`);
    expect((await checkArchitectureFreshness(root, [doc], { today: '2026-10-07' })).failures).toContainEqual(expect.stringContaining('invalid code anchor'));
  });

  it('detects an explicit filename/header status conflict', async () => {
    const root = fixture();
    file(root, 'src/runtime.ts', 'const createRuntime = () => {};');
    const doc = file(root, 'docs/architecture/feature.done.md', '> 状态：doing\n> Verified: 2026-10-07\n> Code-Anchor: src/runtime.ts#createRuntime');
    expect((await checkArchitectureFreshness(root, [doc], { today: '2026-10-07' })).failures).toContainEqual(expect.stringContaining('header state is not done'));
  });
});

describe('done task handoff warnings', () => {
  it.each(['待：人工确认', '待验收', '待复核', '待修复', '未完成回归', 'TODO 补齐', '进行中', '- [ ] 验证'])('finds unfinished current handoff text (%s)', (text) => {
    expect(findDoneTaskHandoffConflicts(`# Task\n\n## 当前交接摘要\n\n${text}\n\n## 收尾\n完成。`))
      .toEqual([{ line: 5, text }]);
  });

  it('ignores historical headings and lines, code samples, comments, and text outside the current handoff', () => {
    const content = '# Task\n\n## 当前交接摘要\n\n已完成。\n\n### 历史基线（2026-09-01）\n待验收。\n\n### 当前结论\n历史：当时进行中。\n```text\nTODO 示例\n```\n<!--\n未完成的注释示例\n-->\n\n## 历史验收\n- [ ] 旧目标\n\n## 当前交接摘要（历史）\n待确认。';
    expect(findDoneTaskHandoffConflicts(content)).toEqual([]);
  });

  it.each(['历史记录清理', '性能基线', '早期兼容修复'])('keeps current work under headings that merely mention a historical topic (%s)', (heading) => {
    expect(findDoneTaskHandoffConflicts(`## 当前交接摘要\n### ${heading}\nTODO 修正。`))
      .toEqual([{ line: 3, text: 'TODO 修正。' }]);
  });

  it.each(['历史记录（2026-09-01）', '历史阶段：Phase 1', '性能基线（历史）'])('accepts an explicitly historical phase heading (%s)', (heading) => {
    expect(findDoneTaskHandoffConflicts(`## 当前交接摘要\n### ${heading}\nTODO 旧事项。`))
      .toEqual([]);
  });

  it('does not flag explicit absence of remaining work or unrelated words containing 待', () => {
    expect(findDoneTaskHandoffConflicts('## 当前交接摘要\n没有待确认事项；无 TODO；不再进行中。\n待机动作已验证，等待计时器已测；无未完成事项。\n- [x] 所有验收通过。'))
      .toEqual([]);
  });

  it.each(['TODO 已全部关闭。', '所有待办均已关闭。', '未完成事项已全部关闭。', '待复核项已全部完成。'])('does not flag explicitly resolved items (%s)', (text) => {
    expect(findDoneTaskHandoffConflicts(`## 当前交接摘要\n${text}`)).toEqual([]);
  });

  it('still reports current unresolved work after a resolved clause', () => {
    expect(findDoneTaskHandoffConflicts('## 当前交接摘要\nTODO 已全部关闭，但仍待复核。'))
      .toEqual([{ line: 2, text: 'TODO 已全部关闭，但仍待复核。' }]);
  });

  it('keeps comments inside code fences from masking subsequent current work', () => {
    const content = '## 当前交接摘要\n````text\n<!-- 示例\n```\nTODO 仍在四反引号示例内\n````\n待验收。';
    expect(findDoneTaskHandoffConflicts(content)).toEqual([{ line: 7, text: '待验收。' }]);
  });

  it('does not treat a history label later in a current-work line as an exemption', () => {
    expect(findDoneTaskHandoffConflicts('## 当前交接摘要\nTODO 验证；历史：曾通过。'))
      .toEqual([{ line: 2, text: 'TODO 验证；历史：曾通过。' }]);
  });

  it('reports line references only for tasks in done, preserving directory authority', async () => {
    const root = fixture();
    const done = file(root, 'docs/tasks/done/ZP-2026-0001-done.md', '## 当前交接摘要\n待验证。');
    const doing = file(root, 'docs/tasks/doing/ZP-2026-0002-doing.md', '## 当前交接摘要\n待验证。');
    expect(await checkDoneTaskHandoffs(root, [done, doing])).toEqual([
      expect.stringContaining('docs/tasks/done/ZP-2026-0001-done.md:2'),
    ]);
  });
});

describe('tracked markdown link targets', () => {
  it('accepts a tracked file target and rejects a target that exists only on this machine', async () => {
    const root = fixture();
    const doc = file(root, 'docs/records/2026/2026-10/2026-10-31.md', [
      '- evidence: [已跟踪](../../../../docs/README.md)',
      '- evidence: [本地未提交](../../../../src-tauri/resources/skills/zpet-character-production/references/art-style-routes.md)',
    ].join('\n'));
    file(root, 'docs/README.md', '# docs\n');
    file(root, 'src-tauri/resources/skills/zpet-character-production/references/art-style-routes.md', '# snapshot\n');

    expect(await findUntrackedMarkdownLinkTargets(root, [doc], new Set(['docs/README.md'])))
      .toEqual([expect.stringContaining('src-tauri/resources/skills/zpet-character-production/references/art-style-routes.md')]);
  });

  it('resolves fragments, percent escapes and directory targets through tracked content', async () => {
    const root = fixture();
    const doc = file(root, 'docs/records/2026/2026-10/2026-10-31.md', [
      '- anchor: [快照](../../../../docs/architecture/INDEX.md#当前事实)',
      '- directory: [目录](../../../../docs/architecture)',
      '- escape: [空格目录](../../../../docs/architecture/my%20doc.md)',
    ].join('\n'));
    file(root, 'docs/architecture/INDEX.md', '# index\n');
    file(root, 'docs/architecture/my doc.md', '# spaced\n');

    expect(await findUntrackedMarkdownLinkTargets(root, [doc], new Set(['docs/architecture/INDEX.md', 'docs/architecture/my doc.md'])))
      .toEqual([]);
    expect(await findUntrackedMarkdownLinkTargets(root, [doc], new Set(['docs/README.md'])))
      .toEqual([
        expect.stringContaining('docs/architecture/INDEX.md'),
        expect.stringContaining('docs/architecture (it would be missing in a fresh clone)'),
        expect.stringContaining('docs/architecture/my doc.md'),
      ]);
  });

  it('ignores targets outside the repository and targets that do not exist yet', async () => {
    const root = fixture();
    const doc = file(root, 'docs/records/2026/2026-10/2026-10-31.md', [
      '- outside: [外部](../../../../outside/keep.md)',
      '- missing: [缺失](../../../../docs/not-written-yet.md)',
      '- remote: [远程](https://example.com/a.md)',
    ].join('\n'));

    expect(await findUntrackedMarkdownLinkTargets(root, [doc], new Set())).toEqual([]);
  });
});

describe('open task review warnings', () => {
  it('warns only beyond the doing and verifying record-age thresholds', async () => {
    const root = fixture();
    const paths = [
      ['doing', '2026-09-25'],
      ['doing', '2026-09-24'],
      ['verifying', '2026-10-11'],
      ['verifying', '2026-10-10'],
      ['ready', '2026-01-01'],
      ['done', '2026-01-01'],
      ['deferred', '2026-01-01'],
    ].map(([state, updated], index) => file(root,
      'docs/tasks/' + state + '/ZP-2026-000' + index + '-task.md',
      'Updated: ' + updated + '\n\n# Task\n'));
    const warnings = await checkOpenTaskReviews(root, paths, { today: '2026-10-25' });
    expect(warnings).toEqual([
      expect.stringContaining('Updated is 31 days old'),
      expect.stringContaining('Updated is 15 days old'),
    ]);
    expect(warnings.every((warning) => warning.includes('record age, not time blocked'))).toBe(true);
  });

  it('warns about missing, invalid or overdue blocked review dates without treating today as overdue', async () => {
    const root = fixture();
    const dates = [undefined, '2026-02-30', '2026-10-24', '2026-10-25', '2026-11-01'];
    const paths = dates.map((date, index) => file(root,
      'docs/tasks/blocked/ZP-2026-000' + index + '-task.md',
      'Updated: 2026-10-25\n' + (date ? 'Review-After: ' + date + '\n' : '') + '\n# Task\n'));
    const warnings = await checkOpenTaskReviews(root, paths, { today: '2026-10-25' });
    expect(warnings).toEqual([
      expect.stringContaining('without a valid top field Review-After'),
      expect.stringContaining('without a valid top field Review-After'),
      expect.stringContaining('review is overdue (Review-After: 2026-10-24)'),
    ]);
  });

  it('uses top metadata only and accepts CRLF without reading dates from historical examples', async () => {
    const root = fixture();
    const blocked = file(root, 'docs/tasks/blocked/ZP-2026-0001-task.md',
      'Updated: 2026-10-25\r\n\r\n# Task\r\nReview-After: 2026-11-01\r\n');
    const verifying = file(root, 'docs/tasks/verifying/ZP-2026-0002-task.md',
      'Updated: 2026-10-10\r\n\r\n# Task\r\nUpdated: 2026-10-25\r\n');
    expect(await checkOpenTaskReviews(root, [blocked, verifying], { today: '2026-10-25' })).toEqual([
      expect.stringContaining('without a valid top field Review-After'),
      expect.stringContaining('Updated is 15 days old'),
    ]);
  });
});
