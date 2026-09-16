import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkTaskIndex } from './docs-task-index.mjs';

const cli = fileURLToPath(new URL('./docs-task-index.mjs', import.meta.url));
const roots = [];
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'zpet-docs-index-'));
  roots.push(root);
  mkdirSync(path.join(root, 'docs/tasks'), { recursive: true });
  return root;
}

function task(root, state, id, title = '任务', slug = 'task') {
  const file = path.join(root, 'docs/tasks', state, `${id}-${slug}.md`);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `ID: ${id}\nKind: maintenance\nTitle: ${title}\nCreated: 2026-09-16\nUpdated: 2026-09-16\n\n# ${title}\n\n## 收尾\n验收证据：已验证。\n`);
  return file;
}

function generate(root) {
  return spawnSync(process.execPath, [cli, '--write'], { cwd: root, encoding: 'utf8' });
}

describe('task index guardrails', () => {
  it('rejects duplicate identities across states without overwriting the existing board', async () => {
    const root = fixture();
    task(root, 'ready', 'ZP-2026-0025', '凭据产品化');
    task(root, 'done', 'ZP-2026-0025', '菜单定位');
    const index = path.join(root, 'docs/tasks/INDEX.md');
    writeFileSync(index, 'existing board\n');
    const result = generate(root);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('duplicate task ID ZP-2026-0025');
    expect(readFileSync(index, 'utf8')).toBe('existing board\n');
    expect(await checkTaskIndex(root)).toEqual(expect.arrayContaining([expect.stringContaining('duplicate task ID')]));
  });

  it('detects moved tasks and metadata drift, and regeneration repairs the board', async () => {
    const root = fixture();
    const before = task(root, 'ready', 'ZP-2026-0042');
    expect(generate(root).status).toBe(0);
    expect(await checkTaskIndex(root)).toEqual([]);
    const after = path.join(root, 'docs/tasks/done', path.basename(before));
    mkdirSync(path.dirname(after));
    renameSync(before, after);
    expect(await checkTaskIndex(root)).toEqual([expect.stringContaining('out of date')]);
    expect(generate(root).status).toBe(0);
    const content = readFileSync(after, 'utf8').replace('Title: 任务', 'Title: 已验收的任务');
    writeFileSync(after, content);
    expect(await checkTaskIndex(root)).toEqual([expect.stringContaining('out of date')]);
    expect(generate(root).status).toBe(0);
    expect(await checkTaskIndex(root)).toEqual([]);
    const board = readFileSync(path.join(root, 'docs/tasks/INDEX.md'), 'utf8');
    expect(board).toContain('./done/ZP-2026-0042-task.md');
    expect(board).toContain('已验收的任务');
    expect(board).not.toContain('./ready/');
  });

  it('detects missing and extra entries instead of merely checking that links exist', async () => {
    const root = fixture();
    task(root, 'ready', 'ZP-2026-0042');
    generate(root);
    const second = task(root, 'doing', 'ZP-2026-0043');
    expect(await checkTaskIndex(root)).toEqual([expect.stringContaining('out of date')]);
    generate(root);
    rmSync(second);
    expect(await checkTaskIndex(root)).toEqual([expect.stringContaining('out of date')]);
    generate(root);
    expect(await checkTaskIndex(root)).toEqual([]);
  });

  it('supports child IDs and safely renders titles and paths, with repeatable output', async () => {
    const root = fixture();
    task(root, 'doing', 'ZP-2026-0042.1', '父子 | 任务 <说明>', '中文 任务');
    expect(generate(root).status).toBe(0);
    expect(await checkTaskIndex(root)).toEqual([]);
    const index = path.join(root, 'docs/tasks/INDEX.md');
    const before = readFileSync(index, 'utf8');
    expect(before).toContain('父子 &#124; 任务 &lt;说明&gt;');
    expect(before).toContain(encodeURI('./doing/ZP-2026-0042.1-中文 任务.md'));
    expect(generate(root).status).toBe(0);
    expect(readFileSync(index, 'utf8')).toBe(before);
  });
});
