import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { APP_PATH, CORE_PATH, PROJECT_SOURCE, RECEIPT_NAME, parseArgs, syncPetProductionSkill, validateBundle } from './sync-pet-production-skill.mjs';
import { createDirectoryLink } from './test-utils/filesystem-links.mjs';

const roots = [];
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));
const sha = (content) => createHash('sha256').update(content).digest('hex');
function file(root, name, content) {
  const target = path.join(root, name);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
  return target;
}
function read(root, name) { return readFileSync(path.join(root, name), 'utf8'); }
function fixture() {
  const base = realpathSync(mkdtempSync(path.join(tmpdir(), 'zpet-production-sync-')));
  roots.push(base);
  const repoRoot = path.join(base, 'repository');
  const personalDir = path.join(base, 'private/zpet-character-production');
  const toolDir = path.join(base, 'tool');
  const entry = '---\nname: zpet-character-production\ndescription: Build pets\nx-zpet-production-version: 1\nx-zpet-context-role: research-authoring-sidecar\nx-zpet-context-runtime-import: unsupported\n---\n\n# Production\n\n[Project](references/project-structure.md)\n[Tools](references/tools-local.md)\n[Styles](references/styles/README.md)\n';
  file(repoRoot, CORE_PATH + '/SKILL.md', entry);
  file(repoRoot, CORE_PATH + '/references/tools-local.md', '# Local\nCLI code path: bgremove/hatch.py.\n');
  file(repoRoot, CORE_PATH + '/references/tools-app.md', '# App\n');
  file(repoRoot, CORE_PATH + '/references/styles/README.md', '# Styles\n[Route](sample/route.md)\n');
  file(repoRoot, CORE_PATH + '/references/styles/sample/route.json', JSON.stringify({ format: 'zpet-style-route', version: 1, id: 'sample', master: 'prompt-master.md' }, null, 2) + '\n');
  file(repoRoot, CORE_PATH + '/references/styles/sample/prompt-master.md', '# Prompt\n[Metadata](route.md)\n');
  file(repoRoot, CORE_PATH + '/scripts/build.mjs', 'console.log("build");\n');
  file(repoRoot, PROJECT_SOURCE, '# Project\n\nShared engineering contract.\n\n<!-- repository-only:start -->\n[Repository navigation](../README.md)\n<!-- repository-only:end -->\n');
  file(personalDir, 'SKILL.md', '---\nname: zpet-character-production\n---\nOld personal entry\n');
  file(personalDir, 'references/personal-environment.md', '# Local\n[Machine](/Users/example/private/file.md)\n');
  file(personalDir, 'agents/openai.yaml', 'interface:\n  display_name: 私人桌宠\n');
  file(toolDir, 'pyproject.toml', '[project]\nname = "z-pet-tool"\n');
  file(toolDir, 'bgremove/hatch.py', '# Tool fixture\n');
  return { repoRoot, personalDir, toolDir };
}

describe('pet production skill distribution', () => {
  it('defaults to a read-only missing/drift check and writes deterministic idempotent copies', async () => {
    const options = fixture();
    const initial = await syncPetProductionSkill(options);
    expect(initial.failures).toContainEqual(expect.stringContaining('missing generated file'));
    expect(existsSync(path.join(options.repoRoot, APP_PATH, 'SKILL.md'))).toBe(false);
    const first = await syncPetProductionSkill({ ...options, write: true });
    expect(first.failures).toEqual([]);
    expect(first.changed.length).toBeGreaterThan(0);
    const second = await syncPetProductionSkill({ ...options, write: true });
    expect(second.failures).toEqual([]);
    expect(second.changed).toEqual([]);
    expect((await syncPetProductionSkill(options)).failures).toEqual([]);
    file(options.repoRoot, APP_PATH + '/references/tools-local.md', '# Drift\n');
    expect((await syncPetProductionSkill(options)).failures).toContainEqual(expect.stringContaining('app: generated drift: references/tools-local.md'));
  });

  it('ships official skill scripts and rejects unsupported script extensions', async () => {
    const options = fixture();
    const first = await syncPetProductionSkill({ ...options, write: true });
    expect(first.failures).toEqual([]);
    expect(read(options.repoRoot, APP_PATH + '/scripts/build.mjs')).toBe('console.log("build");\n');
    const receipt = JSON.parse(read(options.repoRoot, APP_PATH + '/' + RECEIPT_NAME));
    expect(receipt.files.map((item) => item.path)).toContain('scripts/build.mjs');
    // Managed script drift is reported like any other generated file.
    file(options.repoRoot, APP_PATH + '/scripts/build.mjs', 'console.log("edited");\n');
    expect((await syncPetProductionSkill(options)).failures)
      .toContainEqual(expect.stringContaining('app: generated drift: scripts/build.mjs'));
    // Binaries and unknown extensions never travel with the skill bundle.
    file(options.repoRoot, CORE_PATH + '/scripts/tool.bin', 'binary');
    expect((await syncPetProductionSkill(options)).failures)
      .toContainEqual(expect.stringContaining('scripts/tool.bin: unsupported script extension'));
  });

  it('ships bounded public assets with hashes, preserves unknown files, and rejects collisions', async () => {
    const options = fixture();
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64');
    file(options.repoRoot, CORE_PATH + '/assets/example.png', png);
    file(options.repoRoot, CORE_PATH + '/assets/config.json', '{"version":1}\n');
    expect((await syncPetProductionSkill({ ...options, write: true })).failures).toEqual([]);
    for (const target of [path.join(options.repoRoot, APP_PATH), options.personalDir]) {
      expect(readFileSync(path.join(target, 'assets/example.png'))).toEqual(png);
      expect(JSON.parse(read(target, RECEIPT_NAME)).files.find((item) => item.path === 'assets/example.png'))
        .toMatchObject({ sha256: sha(png), source: { path: CORE_PATH + '/assets/example.png', sha256: sha(png) } });
    }
    file(options.personalDir, 'assets/private.json', '{"private":true}\n');
    expect((await syncPetProductionSkill({ ...options, write: true })).failures).toEqual([]);
    file(options.repoRoot, CORE_PATH + '/assets/private.json', '{"public":true}\n');
    const collision = await syncPetProductionSkill({ ...options, write: true });
    expect(collision.failures).toContainEqual(expect.stringContaining('refusing to overwrite unmanaged file assets/private.json'));
    expect(collision.changed).toEqual([]);
    expect(read(options.personalDir, 'assets/private.json')).toContain('"private":true');
  });

  it('rejects unsupported, malformed, private, oversized, and linked public assets before writing', async () => {
    expect(validateBundle(new Map([['assets/tool.bin', Buffer.from('binary')]])))
      .toContainEqual(expect.stringContaining('unsupported asset extension'));
    expect(validateBundle(new Map([['assets/example.png', Buffer.from('not a PNG')]])))
      .toContainEqual(expect.stringContaining('invalid image asset header'));
    expect(validateBundle(new Map([['assets/config.json', '{broken']]))).
      toContainEqual(expect.stringContaining('invalid JSON asset'));
    expect(validateBundle(new Map([['assets/config.json', '{"source":"/Users/example/private/key"}']]))).
      toContainEqual(expect.stringContaining('absolute personal path'));
    expect(validateBundle(new Map([['assets/config.txt', Buffer.from([0xff])]]))).
      toContainEqual(expect.stringContaining('asset text must be UTF-8'));
    expect(validateBundle(new Map([['assets/oversized.webp', Buffer.alloc(8 * 1024 * 1024 + 1)]]))).
      toContainEqual(expect.stringContaining('8388608 byte limit'));
    const options = fixture();
    file(options.toolDir, 'private.json', '{"private":true}');
    const outsideDir = path.join(options.toolDir, 'private-dir');
    mkdirSync(outsideDir);
    file(options.repoRoot, CORE_PATH + '/assets/keep.json', '{}');
    // Directory junctions provide the same lstat/isSymbolicLink signal on
    // Windows without requiring Developer Mode or administrator privileges.
    createDirectoryLink(outsideDir, path.join(options.repoRoot, CORE_PATH, 'assets/linked.json'));
    const linked = await syncPetProductionSkill({ ...options, write: true });
    expect(linked.failures).toContainEqual(expect.stringContaining('symlink'));
    expect(linked.changed).toEqual([]);
  });

  it('uses one production skill identity across hosts while preserving context metadata and private overrides', async () => {
    const options = fixture();
    const local = read(options.personalDir, 'references/personal-environment.md');
    const ui = read(options.personalDir, 'agents/openai.yaml');
    file(options.personalDir, 'references/my-notes.md', 'private notes');
    const result = await syncPetProductionSkill({ ...options, write: true });
    expect(result.failures).toEqual([]);
    const app = read(options.repoRoot, APP_PATH + '/SKILL.md');
    expect(app).toMatch(/^---\nname: zpet-character-production\n/);
    expect(app).toContain('x-zpet-context-runtime-import: unsupported');
    expect(app).toContain('skillId:"builtin/zpet-character-production"');
    expect(read(options.personalDir, 'references/personal-environment.md')).toBe(local);
    expect(read(options.personalDir, 'agents/openai.yaml')).toBe(ui);
    expect(read(options.personalDir, 'references/my-notes.md')).toBe('private notes');
    const receipt = JSON.parse(read(options.personalDir, RECEIPT_NAME));
    expect(receipt.files.map((item) => item.path)).not.toContain('references/personal-environment.md');
  });

  it('uses the product document and route JSON as sole inputs for generated references and traces their hashes', async () => {
    const options = fixture();
    expect((await syncPetProductionSkill({ ...options, write: true })).failures).toEqual([]);
    const coreProject = read(options.repoRoot, CORE_PATH + '/references/project-structure.md');
    expect(coreProject).toContain('Shared engineering contract.');
    expect(coreProject).not.toContain('Repository navigation');
    expect(read(options.repoRoot, APP_PATH + '/references/project-structure.md')).toBe(coreProject);
    const routeRelative = 'references/styles/sample/route.md';
    const route = read(options.repoRoot, CORE_PATH + '/' + routeRelative);
    expect(JSON.parse(route.split(String.fromCharCode(96).repeat(3) + 'json\n')[1].split('\n' + String.fromCharCode(96).repeat(3))[0])).toEqual(JSON.parse(read(options.repoRoot, CORE_PATH + '/references/styles/sample/route.json')));
    expect(read(options.repoRoot, APP_PATH + '/' + routeRelative)).toBe(route);
    expect(read(options.toolDir, 'prompts/styles/sample/route.md')).toBe(route);
    expect(read(options.toolDir, 'prompts/styles/sample/route.json')).toBe(read(options.repoRoot, CORE_PATH + '/references/styles/sample/route.json'));
    const receipt = JSON.parse(read(options.repoRoot, APP_PATH + '/' + RECEIPT_NAME));
    expect(receipt).toMatchObject({ format: 'zpet-production-skill-sync', version: 1, productionVersion: 1, target: 'app' });
    const tracked = receipt.files.find((item) => item.path === 'references/project-structure.md');
    expect(tracked.source).toEqual({ path: PROJECT_SOURCE, sha256: sha(read(options.repoRoot, PROJECT_SOURCE)) });
    expect(tracked.sha256).toBe(sha(coreProject));
    expect(JSON.stringify(receipt)).not.toContain(options.repoRoot);
    file(options.repoRoot, CORE_PATH + '/references/project-structure.md', '# Edited generated copy\n');
    expect((await syncPetProductionSkill(options)).failures).toContainEqual(expect.stringContaining('core: generated drift'));
    expect((await syncPetProductionSkill({ ...options, write: true })).failures).toEqual([]);
    expect(read(options.repoRoot, CORE_PATH + '/references/project-structure.md')).toBe(coreProject);
  });

  it('removes only previously managed retired references and refuses to delete edited retired files', async () => {
    const options = fixture();
    file(options.repoRoot, CORE_PATH + '/references/retired.md', '# Retired\n');
    expect((await syncPetProductionSkill({ ...options, write: true })).failures).toEqual([]);
    file(options.repoRoot, APP_PATH + '/references/unknown.md', '# Keep\n');
    rmSync(path.join(options.repoRoot, CORE_PATH, 'references/retired.md'));
    file(options.personalDir, 'references/retired.md', '# Private modification\n');
    const blocked = await syncPetProductionSkill({ ...options, write: true });
    expect(blocked.failures).toContainEqual(expect.stringContaining('refusing to remove edited retired file'));
    expect(blocked.changed).toEqual([]);
    file(options.personalDir, 'references/retired.md', '# Retired\n');
    expect((await syncPetProductionSkill({ ...options, write: true })).failures).toEqual([]);
    expect(existsSync(path.join(options.repoRoot, APP_PATH, 'references/retired.md'))).toBe(false);
    expect(read(options.repoRoot, APP_PATH + '/references/unknown.md')).toBe('# Keep\n');
  });

  it('rejects a new public path colliding with a private unknown file before changing any destination', async () => {
    const options = fixture();
    expect((await syncPetProductionSkill({ ...options, write: true })).failures).toEqual([]);
    const destinations = [
      path.join(options.repoRoot, CORE_PATH),
      path.join(options.repoRoot, APP_PATH),
      options.personalDir,
      path.join(options.toolDir, 'prompts/styles'),
    ];
    const receipts = destinations.map((root) => read(root, RECEIPT_NAME));
    const previousProject = read(options.repoRoot, CORE_PATH + '/references/project-structure.md');
    file(options.personalDir, 'references/my-notes.md', '# Private notes\n');
    file(options.repoRoot, CORE_PATH + '/references/my-notes.md', '# Shared notes\n');
    file(options.repoRoot, PROJECT_SOURCE, '# Updated source contract\n');
    const result = await syncPetProductionSkill({ ...options, write: true });
    expect(result.failures).toContainEqual(expect.stringContaining('personal: refusing to overwrite unmanaged file references/my-notes.md'));
    expect(result.changed).toEqual([]);
    expect(read(options.personalDir, 'references/my-notes.md')).toBe('# Private notes\n');
    expect(read(options.repoRoot, CORE_PATH + '/references/project-structure.md')).toBe(previousProject);
    expect(existsSync(path.join(options.repoRoot, APP_PATH, 'references/my-notes.md'))).toBe(false);
    expect(destinations.map((root) => read(root, RECEIPT_NAME))).toEqual(receipts);
  });

  it('adopts a previously unknown file when its bytes already match the new public source', async () => {
    const options = fixture();
    expect((await syncPetProductionSkill({ ...options, write: true })).failures).toEqual([]);
    const content = '# Shared notes\n';
    file(options.personalDir, 'references/my-notes.md', content);
    file(options.repoRoot, CORE_PATH + '/references/my-notes.md', content);
    const result = await syncPetProductionSkill({ ...options, write: true });
    expect(result.failures).toEqual([]);
    expect(result.changed).not.toContain('personal:references/my-notes.md');
    const receipt = JSON.parse(read(options.personalDir, RECEIPT_NAME));
    expect(receipt.files.find((item) => item.path === 'references/my-notes.md')).toMatchObject({ sha256: sha(content) });
    expect((await syncPetProductionSkill(options)).failures).toEqual([]);
    file(options.personalDir, 'references/my-notes.md', '# Managed drift\n');
    expect((await syncPetProductionSkill({ ...options, write: true })).failures).toEqual([]);
    expect(read(options.personalDir, 'references/my-notes.md')).toBe(content);
  });

  it.each([
    ['missing', '[Missing](missing.md)\n', 'missing reference'],
    ['outside', '[Outside](../../outside.md)\n', 'unsafe relative path'],
    ['encoded escape', '[Outside](%2e%2e/%2e%2e/outside.md)\n', 'unsafe relative path'],
    ['absolute', '[Private](/tmp/private.md)\n', 'absolute or nonportable link'],
    ['private path prose', 'Source: /Users/example/projects/pet\n', 'absolute personal path'],
    ['oversized', 'x'.repeat(256 * 1024 + 1), '262144 byte limit'],
  ])('blocks invalid %s content before writing any destination', async (_label, content, expected) => {
    const options = fixture();
    file(options.repoRoot, CORE_PATH + '/references/bad.md', content);
    const result = await syncPetProductionSkill({ ...options, write: true });
    expect(result.failures).toContainEqual(expect.stringContaining(expected));
    expect(result.changed).toEqual([]);
    expect(existsSync(path.join(options.repoRoot, APP_PATH, 'SKILL.md'))).toBe(false);
  });

  it('checks entry byte budgets, reference-style links, and literal reference reader paths', () => {
    expect(validateBundle(new Map([['SKILL.md', '中'.repeat(6000)]]))).toContainEqual(expect.stringContaining('16384 byte limit'));
    expect(validateBundle(new Map([['SKILL.md', '[details][a]\n\n[a]: references/missing.md\n']]))).toContainEqual(expect.stringContaining('missing reference'));
    expect(validateBundle(new Map([['SKILL.md', String.fromCharCode(96) + 'references/missing.md' + String.fromCharCode(96)]]))).toContainEqual(expect.stringContaining('missing reference'));
    expect(validateBundle(new Map([['SKILL.md', 'External code: bgremove/hatch.py; ' + String.fromCharCode(96) + 'bgremove/hatch.py' + String.fromCharCode(96)]]))).toEqual([]);
    expect(validateBundle(new Map([['references/styles/sample/route.json', '{"master":"missing.md"}']]))).toContainEqual(expect.stringContaining('missing prompt master'));
    expect(validateBundle(new Map([['references/styles/sample/route.json', '{"master":"../../outside.md"}']]))).toContainEqual(expect.stringContaining('unsafe relative path'));
  });

  it('rejects foreign personal destinations and missing local environment without partial writes', async () => {
    const options = fixture();
    file(options.personalDir, 'SKILL.md', '---\nname: another-skill\n---\n');
    expect((await syncPetProductionSkill({ ...options, write: true })).failures).toContainEqual(expect.stringContaining('different skill name'));
    expect(existsSync(path.join(options.repoRoot, APP_PATH, 'SKILL.md'))).toBe(false);
    file(options.personalDir, 'SKILL.md', '---\nname: zpet-character-production\n---\n');
    rmSync(path.join(options.personalDir, 'references/personal-environment.md'));
    expect((await syncPetProductionSkill({ ...options, write: true })).failures).toContainEqual(expect.stringContaining('requires user-maintained'));
  });

  it('rejects source and destination symlinks and unsafe receipt paths', async () => {
    const options = fixture();
    const outside = file(options.toolDir, 'outside.md', '# outside\n');
    const outsideDir = path.join(options.toolDir, 'outside-dir');
    mkdirSync(outsideDir);
    const unsafe = path.join(options.repoRoot, CORE_PATH, 'references/link.md');
    createDirectoryLink(outsideDir, unsafe);
    expect((await syncPetProductionSkill({ ...options, write: true })).failures).toContainEqual(expect.stringContaining('symlink'));
    rmSync(unsafe);
    expect((await syncPetProductionSkill({ ...options, write: true })).failures).toEqual([]);
    const target = path.join(options.repoRoot, APP_PATH, 'references/tools-local.md');
    rmSync(target);
    createDirectoryLink(outsideDir, target);
    expect((await syncPetProductionSkill({ ...options, write: true })).failures).toContainEqual(expect.stringContaining('symlink'));
    rmSync(target);
    const receipt = JSON.parse(read(options.repoRoot, APP_PATH + '/' + RECEIPT_NAME));
    receipt.files.push({ path: '../../outside.md', sha256: sha('# outside\n') });
    file(options.repoRoot, APP_PATH + '/' + RECEIPT_NAME, JSON.stringify(receipt));
    expect((await syncPetProductionSkill({ ...options, write: true })).failures).toContainEqual(expect.stringContaining('unsafe relative path'));
    expect(read(options.toolDir, 'outside.md')).toBe('# outside\n');
  });

  it('detects tool-only drift and emits no absolute paths in any public receipt', async () => {
    const options = fixture();
    expect((await syncPetProductionSkill({ ...options, write: true })).failures).toEqual([]);
    file(options.toolDir, 'prompts/styles/sample/prompt-master.md', '# Drift\n');
    expect((await syncPetProductionSkill(options)).failures).toContainEqual(expect.stringContaining('tool: generated drift'));
    expect((await syncPetProductionSkill({ repoRoot: options.repoRoot })).failures).toEqual([]);
    const receipt = JSON.parse(read(options.toolDir, 'prompts/styles/' + RECEIPT_NAME));
    expect(receipt.files.every((item) => !path.isAbsolute(item.source.path))).toBe(true);
  });

  it('parses explicit modes and refuses ambiguous or malformed destinations', () => {
    expect(parseArgs([])).toEqual({});
    expect(parseArgs(['--check'])).toEqual({ write: false });
    expect(parseArgs(['--write', '--personal-dir', '/explicit/personal', '--tool-dir', '/explicit/tool'])).toEqual({ write: true, personalDir: '/explicit/personal', toolDir: '/explicit/tool' });
    for (const argv of [['--check', '--write'], ['--personal-dir'], ['--wat'], ['--tool-dir', '--check']]) expect(() => parseArgs(argv)).toThrow();
  });
});
