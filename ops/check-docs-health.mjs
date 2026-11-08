import { readdir, readFile, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { checkTaskIndex } from './docs-task-index.mjs';
import { checkCharacterContextBoundary } from './check-character-context-boundary.mjs';
import { syncPetProductionSkill } from './sync-pet-production-skill.mjs';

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
  'docs/ops',
  'docs/development/README.md',
  'docs/development/done/documentation-system-refresh.md',
  'docs/issue/README.md',
  'docs/learning/README.md',
];

const excludedPathRoots = [
  'docs/draft',
];

const activePathRoots = ['src', 'src-tauri', 'docs'];
// ZP-2026-0111 retired the hardcoded single-machine gallery reimport channel;
// docs keep historical references to these deleted paths with legacy context markers.
const legacyPathReferences = new Set([
  'src/pet-runtime.ts',
  'src/pet-runtime-renderer.ts',
  'src/pet-visual-frame.ts',
  'src/pet-stage.ts',
  'src-tauri/src/commands/gallery_import.rs',
  'src/gallery/pet-gallery-import.ts',
  'src/gallery/pet-gallery-import.test.ts',
  'src/suite/pet-ganyu-suite-import.ts',
  'src/suite/pet-ganyu-suite-import.test.ts',
  'src/suite/pet-firefly-suite-import.ts',
  'src/suite/pet-firefly-suite-import.test.ts',
  'src/suite/bundled-suite-import-preferences-port.ts',
]);
// The v2.0 event ledger was named docs/logs until 2026-09-09 (paradigm revision), then renamed to
// docs/records. Historical bodies (done tasks, existing ledger entries) keep the old path as written.
const legacyDocsPathPrefixes = ['docs/logs'];
// Generated build artifacts are machine state (cargo target dirs, the macOS-side
// sidecar prep), not repo content; their existence depends on the host, so path
// references into them cannot be verified on a fresh checkout.
const generatedPathPrefixes = [
  'src-tauri/target',
  'src-tauri/binaries',
  'src-tauri/resources/pi',
  'src-tauri/resources/authoring/python',
  'src-tauri/resources/authoring/components',
];
const legacyPathContextPattern = /旧路径|历史路径|历史资料|历史正文|路径已更新|改为当前|已从|避免旧|可能已经拆分|re-export|兼容/;
const pathPattern = /\b(?:src|src-tauri|docs)\/[^\s`"'()[\]{}<>，。；：、]+/g;

const failures = [];
const warnings = [];

export const requiredArchitectureFreshnessDocs = new Set([
  'docs/architecture/overview.md',
  'docs/architecture/runtime/pet-scheduler-design.done.md',
  'docs/architecture/state/scheduler-config-and-action-duration.done.md',
  'docs/architecture/assets/zpet-hatch-authoring-pipeline.done.md',
]);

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

  if (generatedPathPrefixes.some((prefix) => reference === prefix || reference.startsWith(`${prefix}/`))) {
    return true;
  }

  return !activePathRoots.some((root) => reference === root || reference.startsWith(`${root}/`));
}

function normalizeReference(rawReference) {
  return rawReference.replace(/[.,;:!?]+$/u, '').split('#')[0];
}

function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

function typescriptDeclarations(reference, source) {
  const declarations = new Set();
  const file = ts.createSourceFile(reference, source, ts.ScriptTarget.Latest, true);
  function visit(node) {
    if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) ||
      ts.isClassDeclaration(node) || ts.isClassExpression(node) ||
      ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) ||
      ts.isEnumDeclaration(node) || ts.isModuleDeclaration(node) ||
      ts.isVariableDeclaration(node) || ts.isBindingElement(node) ||
      ts.isMethodDeclaration(node) || ts.isMethodSignature(node) ||
      ts.isPropertyDeclaration(node) || ts.isPropertySignature(node) ||
      ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node) ||
      ts.isEnumMember(node)) {
      if (node.name && ts.isIdentifier(node.name)) declarations.add(node.name.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return declarations;
}

function rustDeclarations(source) {
  const code = [];
  let index = 0;
  // Rust block comments nest, and raw strings may contain both comment markers and quotes.
  while (index < source.length) {
    if (source.startsWith('//', index)) {
      const end = source.indexOf('\n', index + 2);
      index = end < 0 ? source.length : end;
      code.push(' ');
    } else if (source.startsWith('/*', index)) {
      let depth = 1;
      index += 2;
      while (index < source.length && depth > 0) {
        if (source.startsWith('/*', index)) { depth += 1; index += 2; }
        else if (source.startsWith('*/', index)) { depth -= 1; index += 2; }
        else index += 1;
      }
      code.push(' ');
    } else {
      const raw = (source[index] === 'r' || source[index] === 'b') &&
        source.slice(index).match(/^(?:br|r)(#*)"/);
      if (raw) {
        const endMarker = `"${raw[1]}`;
        const end = source.indexOf(endMarker, index + raw[0].length);
        index = end < 0 ? source.length : end + endMarker.length;
        code.push(' ');
      } else if (source[index] === '"') {
        index += 1;
        while (index < source.length) {
          if (source[index] === '\\') index += 2;
          else if (source[index++] === '"') break;
        }
        code.push(' ');
      } else {
        const character = source[index] === "'" && source.slice(index)
          .match(/^'(?:\\(?:u\{[0-9a-fA-F_]+\}|x[0-9a-fA-F]{2}|.)|[^'\\\r\n])'/u);
        if (character) { index += character[0].length; code.push(' '); }
        else code.push(source[index++]);
      }
    }
  }
  const text = code.join('');
  return new Set([
    ...text.matchAll(/\b(?:fn|struct|enum|trait|type|mod|union|macro)\s+(?:r#)?([A-Za-z_]\w*)\b/g),
    ...text.matchAll(/\b(?:const|static)\s+(?:mut\s+)?(?:r#)?([A-Za-z_]\w*)\s*(?=[:=])/g),
    ...text.matchAll(/\bmacro_rules!\s*(?:r#)?([A-Za-z_]\w*)\b/g),
  ].map((match) => match[1]));
}

function codeDeclarations(reference, source) {
  if (/\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/.test(reference)) return typescriptDeclarations(reference, source);
  if (reference.endsWith('.rs')) return rustDeclarations(source);
  return new Set();
}

function isHistoricalHeading(title) {
  if (/[（(]\s*历史\s*[）)]/.test(title)) return true;
  return /^(?:历史|早期)(?:阶段|记录|基线|交接记录|推进记录|验收记录)(?:\s*(?:[（(](?:\d{4}-\d{2}-\d{2}|Phase\s*\d|Wave\s*\d)[^）)]*[）)]|[：:]\s*(?:\d{4}-\d{2}-\d{2}|Phase\s*\d|Wave\s*\d).*))?\s*$/i.test(title);
}

const unfinishedWorkSource = String.raw`\bTODO\b|未完成|进行中|待(?:[：:]|办|补充|补齐|确认|验收|验证|完成|实现|处理|决策|核对|复核|修复|推进|人工|提交|合并|发布|测试|收口)`;
const unfinishedWorkPattern = new RegExp(unfinishedWorkSource, 'i');
const resolvedWorkPattern = new RegExp(`(?:${unfinishedWorkSource})(?:事项|项目|清单|任务|条目|项)?[ \\t：:]*(?:已(?:全部)?|(?:均|都)已)(?:关闭|完成|解决|补齐)`, 'gi');

export async function checkArchitectureFreshness(root, markdownFiles, {
  today = new Date().toLocaleDateString('en-CA'),
  maxAgeDays = 90,
} = {}) {
  const result = { failures: [], warnings: [] };
  const declarationsByFile = new Map();
  for (const filePath of markdownFiles) {
    const relative = toPosixPath(path.relative(root, filePath));
    if (!relative.startsWith('docs/architecture/')) continue;
    const content = await readFile(filePath, 'utf8');
    const header = content.split(/^##\s/m)[0];
    const verified = header.match(/^>\s*Verified:[ \t]*(\S+)[ \t]*$/m)?.[1];
    const anchors = [...header.matchAll(/^>\s*Code-Anchor:[ \t]*`?([^`\s]+)`?[ \t]*$/gm)]
      .map((match) => match[1]);
    const required = requiredArchitectureFreshnessDocs.has(relative);
    if (!required && !/^>\s*(?:Verified|Code-Anchor):/m.test(header)) continue;
    if (relative.endsWith('.done.md') || relative === 'docs/architecture/overview.md') {
      if (header.match(/^>\s*状态：([^\n]+)/m)?.[1].trim() !== 'done') {
        result.failures.push(`${relative} has a done filename/role but its header state is not done`);
      }
    }
    if (!validDate(verified)) {
      result.failures.push(`${relative} requires Verified: YYYY-MM-DD with a valid calendar date`);
    } else {
      const ageDays = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${verified}T00:00:00Z`)) / 86_400_000;
      if (ageDays < 0) result.failures.push(`${relative} has a future Verified date: ${verified}`);
      else if (ageDays > maxAgeDays) {
        result.warnings.push(`${relative} was last verified ${ageDays} days ago (${verified}); review its anchors and current facts`);
      }
    }
    if (anchors.length === 0) {
      result.failures.push(`${relative} requires at least one Code-Anchor: repo/path#symbol`);
    }
    for (const anchor of anchors) {
      const match = anchor.match(/^((?:src|src-tauri|ops|contracts)\/[^#]+)#([A-Za-z_$][\w$]*)$/);
      if (!match || match[1].split('/').some((part) => part === '..') || match[1].includes('*')) {
        result.failures.push(`${relative} has an invalid code anchor: ${anchor}`);
        continue;
      }
      const [, reference, symbol] = match;
      const source = await readFile(path.join(root, reference), 'utf8').catch(() => null);
      if (source === null) {
        result.failures.push(`${relative} references missing code anchor file: ${reference}`);
      } else {
        if (!declarationsByFile.has(reference)) declarationsByFile.set(reference, codeDeclarations(reference, source));
        if (!declarationsByFile.get(reference).has(symbol)) {
          result.failures.push(`${relative} references missing code anchor symbol declaration: ${anchor}`);
        }
      }
    }
  }
  return result;
}

export function findDoneTaskHandoffConflicts(content) {
  const conflicts = [];
  let handoffLevel = null;
  let historyLevel = null;
  let fence = null;
  let inComment = false;
  const lines = content.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    let line = lines[index];
    const codeFence = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (fence !== null) {
      if (codeFence && codeFence[1][0] === fence.character &&
        codeFence[1].length >= fence.length && codeFence[2].trim() === '') fence = null;
      continue;
    }
    if (inComment) {
      if (!line.includes('-->')) continue;
      line = line.slice(line.indexOf('-->') + 3);
      inComment = false;
    }
    if (line.includes('<!--')) {
      const start = line.indexOf('<!--');
      const end = line.indexOf('-->', start + 4);
      inComment = end < 0;
      line = line.slice(0, start) + (end < 0 ? '' : line.slice(end + 3));
    }
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      fence = { character: fenceMatch[1][0], length: fenceMatch[1].length };
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)/);
    if (heading) {
      const level = heading[1].length;
      if (handoffLevel !== null && level <= handoffLevel) {
        handoffLevel = null;
        historyLevel = null;
      }
      if (/当前交接摘要/.test(heading[2]) && !isHistoricalHeading(heading[2])) {
        handoffLevel = level;
      }
      if (historyLevel !== null && level <= historyLevel) historyLevel = null;
      if (handoffLevel !== null && isHistoricalHeading(heading[2])) historyLevel = level;
      continue;
    }
    if (handoffLevel === null || historyLevel !== null || /^\s*(?:[-*]\s+)?(?:历史|基线|早期)[：:（(]/.test(line)) continue;
    const current = line.replace(/(?:无需|不再|没有|不存在|无任何|无)[ \t]*(?:待[^\s，。；：:;]+|未完成(?:事项)?|TODO|进行中)/gi, '')
      .replace(resolvedWorkPattern, '');
    if (unfinishedWorkPattern.test(current) || /^\s*[-*]\s+\[ \]/.test(current)) {
      conflicts.push({ line: index + 1, text: line.trim() });
    }
  }
  return conflicts;
}

export async function checkDoneTaskHandoffs(root, markdownFiles) {
  const result = [];
  for (const filePath of markdownFiles) {
    const relative = toPosixPath(path.relative(root, filePath));
    if (!relative.startsWith('docs/tasks/done/')) continue;
    for (const conflict of findDoneTaskHandoffConflicts(await readFile(filePath, 'utf8'))) {
      result.push(`${relative}:${conflict.line} is done but its current handoff may contain unfinished work: ${conflict.text}`);
    }
  }
  return result;
}

export async function checkOpenTaskReviews(root, markdownFiles, {
  today = new Date().toISOString().slice(0, 10),
} = {}) {
  const result = [];
  const ageThresholds = { doing: 30, verifying: 14 };
  for (const filePath of markdownFiles) {
    const relative = toPosixPath(path.relative(root, filePath));
    const state = relative.match(/^docs\/tasks\/(doing|verifying|blocked)\/[^/]+\.md$/)?.[1];
    if (!state) continue;
    const content = await readFile(filePath, 'utf8');
    const block = content.split(/\r?\n\s*\r?\n/)[0];
    const updated = block.match(/^Updated:[ \t]*(\S+)[ \t]*$/m)?.[1];
    if (state in ageThresholds && validDate(updated)) {
      const age = (Date.parse(today + 'T00:00:00Z') - Date.parse(updated + 'T00:00:00Z')) / 86_400_000;
      if (age > ageThresholds[state]) {
        result.push(relative + ' Updated is ' + age + ' days old (' + updated + '); review current facts and remaining work (record age, not time blocked)');
      }
    }
    if (state === 'blocked') {
      const reviewAfter = block.match(/^Review-After:[ \t]*(\S+)[ \t]*$/m)?.[1];
      if (!validDate(reviewAfter)) {
        result.push(relative + ' is blocked without a valid top field Review-After: YYYY-MM-DD; record its release conditions and next review date');
      } else if (reviewAfter < today) {
        result.push(relative + ' blocked review is overdue (Review-After: ' + reviewAfter + '); recheck the dependency and release conditions');
      }
    }
  }
  return result;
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
      // Paths inside external URLs (e.g. a GitHub link to another repo's docs/) are
      // not repo-relative references; strip URLs before matching, mirroring the
      // https skip already applied to markdown link targets.
      const lineWithoutUrls = line.replace(/https?:\/\/\S+/g, '');
      for (const match of lineWithoutUrls.matchAll(pathPattern)) {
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

async function listTrackedRepoFiles() {
  const { stdout } = await execFileAsync('git', ['ls-files', '--cached', '-z'], {
    cwd: repoRoot,
    maxBuffer: 128 * 1024 * 1024,
  });
  return new Set(stdout.split('\0').filter(Boolean));
}

// A relative link that resolves to a file present on this machine still breaks a fresh clone when
// the target is untracked. checkMarkdownRelativeLinks only asks pathExists(), so a locally present
// but never committed reference, bundled asset or skill passed every gate while being absent from
// the repository. Here a target counts as real only when git tracks it (staged or committed);
// untracked-but-not-ignored files are rejected too, because they would not survive a clone.
export async function findUntrackedMarkdownLinkTargets(root, markdownFiles, trackedFiles) {
  const trackedDirectories = new Set();
  for (const trackedFile of trackedFiles) {
    let directory = path.posix.dirname(trackedFile);
    while (directory !== '.' && directory !== '' && !trackedDirectories.has(directory)) {
      trackedDirectories.add(directory);
      directory = path.posix.dirname(directory);
    }
  }

  const found = [];
  for (const filePath of markdownFiles) {
    const docRelativePath = toPosixPath(path.relative(root, filePath));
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
      if (absoluteTarget !== root && !absoluteTarget.startsWith(root + path.sep)) {
        continue;
      }

      let targetStat;
      try {
        targetStat = await stat(absoluteTarget);
      } catch {
        // Absent targets are already reported by checkMarkdownRelativeLinks.
        continue;
      }

      const targetRelativePath = toPosixPath(path.relative(root, absoluteTarget));
      if (targetRelativePath === '') {
        continue;
      }

      const tracked = targetStat.isDirectory()
        ? trackedDirectories.has(targetRelativePath)
        : trackedFiles.has(targetRelativePath);
      if (!tracked) {
        found.push(`${docRelativePath} references a markdown link target that git does not track: ${targetRelativePath} (it would be missing in a fresh clone)`);
      }
    }
  }
  return found;
}

export async function checkMarkdownLinkTargetsTracked(markdownFiles) {
  let trackedFiles;
  try {
    trackedFiles = await listTrackedRepoFiles();
  } catch (error) {
    return [`failed to list tracked files via git: ${error.message}`];
  }
  return findUntrackedMarkdownLinkTargets(repoRoot, markdownFiles, trackedFiles);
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
  failures.push(...await checkMarkdownLinkTargetsTracked(uniqueMarkdownFiles));
  await checkRecordsTracked();
  await checkPlannedLinks(uniqueMarkdownFiles);
  await checkDoneDocsHaveNoDriftSection(uniqueMarkdownFiles);
  const freshness = await checkArchitectureFreshness(repoRoot, uniqueMarkdownFiles);
  failures.push(...freshness.failures);
  warnings.push(...freshness.warnings, ...await checkDoneTaskHandoffs(repoRoot, uniqueMarkdownFiles));
  warnings.push(...await checkOpenTaskReviews(repoRoot, uniqueMarkdownFiles));
  await checkDevelopmentReadmeGrouping(uniqueMarkdownFiles);
  failures.push(...await checkTaskIndex(repoRoot));
  failures.push(...await checkCharacterContextBoundary(repoRoot));
  failures.push(...(await syncPetProductionSkill({ repoRoot })).failures);

  if (warnings.length > 0) {
    console.warn('Docs health warnings (manual review required):');
    for (const warning of warnings) console.warn(`- ${warning}`);
  }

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

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
