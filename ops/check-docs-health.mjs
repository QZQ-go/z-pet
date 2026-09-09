import { readdir, readFile, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';

const execFileAsync = promisify(execFile);

const repoRoot = process.cwd();
const docsRoot = path.join(repoRoot, 'docs');

const activeDocRoots = [
  'docs/README.md',
  'docs/AGENT_NAV.md',
  'docs/architecture',
  'docs/product',
  'docs/design',
  'docs/tasks',
  'docs/KB',
  'docs/material',
  'docs/records',
  'docs/development/README.md',
  'docs/development/done/documentation-system-refresh.md',
  'docs/issue/README.md',
  'docs/learning/README.md',
];

const excludedPathRoots = [
  'docs/draft',
];

const activePathRoots = ['src', 'src-tauri', 'docs'];
const legacyPathReferences = new Set([
  'src/pet-runtime.ts',
  'src/pet-runtime-renderer.ts',
  'src/pet-visual-frame.ts',
  'src/pet-stage.ts',
]);
// The v2.0 event ledger was named docs/logs until 2026-09-09 (paradigm revision), then renamed to
// docs/records. Historical bodies (done tasks, existing ledger entries) keep the old path as written.
const legacyDocsPathPrefixes = ['docs/logs'];
const legacyPathContextPattern = /旧路径|历史路径|历史资料|历史正文|路径已更新|改为当前|已从|避免旧|可能已经拆分|re-export|兼容/;
const pathPattern = /\b(?:src|src-tauri|docs)\/[^\s`"'()[\]{}<>，。；：、]+/g;

const failures = [];

function toPosixPath(value) {
  return value.split(path.sep).join('/');
}

async function pathExists(filePath) {
  try {
    await stat(filePath);
    return true;
  } catch {
    return false;
  }
}

async function collectFiles(root) {
  const absoluteRoot = path.join(repoRoot, root);
  const rootStat = await stat(absoluteRoot);
  if (rootStat.isFile()) {
    return [absoluteRoot];
  }

  const results = [];
  const entries = await readdir(absoluteRoot, { withFileTypes: true });
  for (const entry of entries) {
    const absolutePath = path.join(absoluteRoot, entry.name);
    const relativePath = toPosixPath(path.relative(repoRoot, absolutePath));

    if (entry.isDirectory()) {
      results.push(...await collectFiles(relativePath));
      continue;
    }

    if (entry.isFile()) {
      results.push(absolutePath);
    }
  }
  return results;
}

async function collectAllDocsEntries(root) {
  const results = [];
  const entries = await readdir(root, { withFileTypes: true });
  for (const entry of entries) {
    const absolutePath = path.join(root, entry.name);
    results.push(absolutePath);
    if (entry.isDirectory()) {
      results.push(...await collectAllDocsEntries(absolutePath));
    }
  }
  return results;
}

function isMarkdown(filePath) {
  return filePath.endsWith('.md');
}

function shouldSkipPathReference(docRelativePath, reference, line) {
  if (reference.includes('*')) {
    return true;
  }

  if (excludedPathRoots.some((root) => docRelativePath.startsWith(`${root}/`))) {
    return true;
  }

  if (legacyPathReferences.has(reference) && legacyPathContextPattern.test(line)) {
    return true;
  }

  if (legacyDocsPathPrefixes.some((prefix) => reference === prefix || reference.startsWith(`${prefix}/`))) {
    return true;
  }

  return !activePathRoots.some((root) => reference === root || reference.startsWith(`${root}/`));
}

function normalizeReference(rawReference) {
  return rawReference.replace(/[.,;:!?]+$/u, '');
}

async function checkNoDsStore() {
  const entries = await collectAllDocsEntries(docsRoot);
  for (const entry of entries) {
    if (path.basename(entry) === '.DS_Store') {
      failures.push(`docs contains .DS_Store: ${toPosixPath(path.relative(repoRoot, entry))}`);
    }
  }
}

async function checkMarkdownPathReferences(markdownFiles) {
  for (const filePath of markdownFiles) {
    const docRelativePath = toPosixPath(path.relative(repoRoot, filePath));
    const content = await readFile(filePath, 'utf8');
    const lines = content.split('\n');

    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      for (const match of line.matchAll(pathPattern)) {
        const reference = normalizeReference(match[0]);
        if (shouldSkipPathReference(docRelativePath, reference, line)) {
          continue;
        }

        const absoluteReference = path.join(repoRoot, reference);
        if (!await pathExists(absoluteReference)) {
          failures.push(`${docRelativePath}:${index + 1} references missing path: ${reference}`);
        }
      }
    }
  }
}

async function checkPlannedLinks(markdownFiles) {
  for (const filePath of markdownFiles) {
    const docRelativePath = toPosixPath(path.relative(repoRoot, filePath));
    const content = await readFile(filePath, 'utf8');
    if (docRelativePath === 'docs/architecture/INDEX.md' || docRelativePath === 'docs/README.md') {
      continue;
    }

    if (content.includes('.planned.md')) {
      failures.push(`${docRelativePath} still references .planned.md`);
    }
  }
}

async function checkDoneDocsHaveNoDriftSection(markdownFiles) {
  for (const filePath of markdownFiles) {
    const relativePath = toPosixPath(path.relative(repoRoot, filePath));
    if (!relativePath.startsWith('docs/architecture/') || !relativePath.endsWith('.done.md')) {
      continue;
    }

    const content = await readFile(filePath, 'utf8');
    if (content.includes('当前已知漂移')) {
      failures.push(`${relativePath} is .done.md but still contains 当前已知漂移`);
    }
  }
}

async function checkDevelopmentReadmeGrouping(markdownFiles) {
  const readmePath = path.join(repoRoot, 'docs/development/README.md');
  const doneReadmePath = path.join(repoRoot, 'docs/development/done/README.md');
  const content = await readFile(readmePath, 'utf8');
  const doneContent = await readFile(doneReadmePath, 'utf8');
  const activeSection = content.split('## Active')[1]?.split('## Done')[0] ?? '';
  const doneSection = doneContent.split('## One-line Index')[1] ?? '';

  for (const filePath of markdownFiles) {
    const relativePath = toPosixPath(path.relative(repoRoot, filePath));
    if (!relativePath.startsWith('docs/development/') || relativePath === 'docs/development/README.md') {
      continue;
    }

    const taskContent = await readFile(filePath, 'utf8');
    const statusMatch = taskContent.match(/>\s*状态：([^\n]+)/);
    if (!statusMatch) {
      continue;
    }

    const status = statusMatch[1].trim();
    const fileName = path.basename(filePath);

    if (status.startsWith('done') && activeSection.includes(fileName)) {
      failures.push(`done development doc is still listed in Active: ${relativePath}`);
    }

    if (status.startsWith('done') && !doneSection.includes(fileName)) {
      failures.push(`done development doc is missing from Done index: ${relativePath}`);
    }
  }
}

const taskStateDirectories = new Set([
  'proposed',
  'ready',
  'doing',
  'verifying',
  'blocked',
  'deferred',
  'done',
  'invalid',
]);
const taskIdPattern = /^ZP-\d{4}-\d{4}$/;

async function checkTasksStructure() {
  const tasksRoot = path.join(repoRoot, 'docs/tasks');
  const files = await collectFiles('docs/tasks');

  for (const filePath of files) {
    if (!isMarkdown(filePath)) {
      continue;
    }

    const relativePath = toPosixPath(path.relative(repoRoot, filePath));
    const relativeToTasks = toPosixPath(path.relative(tasksRoot, filePath));
    const parts = relativeToTasks.split('/');
    const fileName = parts[parts.length - 1];

    if (parts.length === 1) {
      if (fileName !== 'README.md' && fileName !== 'INDEX.md') {
        failures.push(`tasks doc must live in a state directory (or be README/INDEX): ${relativePath}`);
      }
      continue;
    }

    if (parts.length !== 2 || !taskStateDirectories.has(parts[0])) {
      failures.push(`tasks doc is in an unknown state directory: ${relativePath}`);
      continue;
    }

    const state = parts[0];
    const idInFilename = fileName.split('-').slice(0, 3).join('-');
    if (!taskIdPattern.test(idInFilename)) {
      failures.push(`tasks filename must start with ZP-YYYY-NNNN id: ${relativePath}`);
      continue;
    }

    const content = await readFile(filePath, 'utf8');
    const fieldBlock = content.split('\n\n')[0];
    const idMatch = fieldBlock.match(/^ID:\s*(.+)$/m);
    const kindMatch = fieldBlock.match(/^Kind:\s*(.+)$/m);
    const updatedMatch = fieldBlock.match(/^Updated:\s*(.+)$/m);

    if (!idMatch || !taskIdPattern.test(idMatch[1].trim())) {
      failures.push(`tasks doc missing valid top field block ID: ${relativePath}`);
    } else if (idMatch[1].trim() !== idInFilename) {
      failures.push(`tasks doc ID does not match filename: ${relativePath}`);
    }

    if (!kindMatch) {
      failures.push(`tasks doc missing top field block Kind: ${relativePath}`);
    }

    if (!updatedMatch || !/^\d{4}-\d{2}-\d{2}$/.test(updatedMatch[1].trim())) {
      failures.push(`tasks doc missing top field block Updated (YYYY-MM-DD): ${relativePath}`);
    }

    if (state === 'deferred' && !/重启|复查|解除/.test(content)) {
      failures.push(`deferred task must state restart/recheck conditions: ${relativePath}`);
    }

    if (state === 'done' && !/收尾|验收证据|evidence/i.test(content)) {
      failures.push(`done task must have a closing record or evidence: ${relativePath}`);
    }
  }
}

const markdownLinkPattern = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

async function checkRecordsTracked() {
  // Paradigm v2.0 (2026-09-09): records files are a version-controlled persistent ledger, so a
  // path merely existing on disk is not enough — it must not be swallowed by an ignore rule (the
  // failure mode that hit the pre-rename docs/logs ledger until 2026-09-07). `--others
  // --exclude-standard` lists untracked files that are NOT ignored, so ignored records stay absent
  // from the output and fail here; staged, committed, and fresh-not-yet-added entries all pass.
  let listedFiles;
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['ls-files', '--cached', '--others', '--exclude-standard', '--', 'docs/records'],
      { cwd: repoRoot },
    );
    listedFiles = new Set(stdout.split('\n').filter(Boolean));
  } catch (error) {
    failures.push(`failed to list records files via git: ${error.message}`);
    return;
  }

  const recordFiles = await collectFiles('docs/records');
  for (const filePath of recordFiles) {
    const relativePath = toPosixPath(path.relative(repoRoot, filePath));
    if (!listedFiles.has(relativePath)) {
      failures.push(`records file is ignored by .gitignore rules: ${relativePath}`);
    }
  }
}

async function checkMarkdownRelativeLinks(markdownFiles) {
  for (const filePath of markdownFiles) {
    const docRelativePath = toPosixPath(path.relative(repoRoot, filePath));
    const content = await readFile(filePath, 'utf8');

    for (const match of content.matchAll(markdownLinkPattern)) {
      const rawTarget = match[1];
      if (/^(https?:|mailto:|#|\/)/.test(rawTarget)) {
        continue;
      }

      const withoutFragment = rawTarget.split('#')[0];
      if (withoutFragment === '') {
        continue;
      }

      let decodedTarget;
      try {
        decodedTarget = decodeURIComponent(withoutFragment);
      } catch {
        decodedTarget = withoutFragment;
      }

      const absoluteTarget = path.resolve(path.dirname(filePath), decodedTarget);
      if (!await pathExists(absoluteTarget)) {
        failures.push(`${docRelativePath} references missing markdown link target: ${rawTarget}`);
      }
    }
  }
}

async function main() {
  const files = [];
  for (const root of activeDocRoots) {
    files.push(...await collectFiles(root));
  }

  const uniqueMarkdownFiles = [...new Set(files)].filter(isMarkdown);

  await checkNoDsStore();
  await checkMarkdownPathReferences(uniqueMarkdownFiles);
  await checkMarkdownRelativeLinks(uniqueMarkdownFiles);
  await checkRecordsTracked();
  await checkPlannedLinks(uniqueMarkdownFiles);
  await checkDoneDocsHaveNoDriftSection(uniqueMarkdownFiles);
  await checkDevelopmentReadmeGrouping(uniqueMarkdownFiles);
  await checkTasksStructure();

  if (failures.length > 0) {
    console.error('Docs health check failed:');
    for (const failure of failures) {
      console.error(`- ${failure}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log('Docs health check passed.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
