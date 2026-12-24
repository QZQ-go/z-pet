import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCharacterContextBoundary } from './check-character-context-boundary.mjs';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const roots = [];
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

function write(root, relative, text) {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'zpet-context-boundary-'));
  roots.push(root);
  for (const name of ['zpet-guide', 'zpet-character-production']) {
    const relative = `src-tauri/resources/skills/${name}/SKILL.md`;
    write(root, relative, readFileSync(path.join(repoRoot, relative), 'utf8'));
  }
  const characterReference = 'src-tauri/resources/skills/zpet-character-production/references/character-context.md';
  write(root, characterReference, readFileSync(path.join(repoRoot, characterReference), 'utf8'));
  return root;
}

describe('character context research/authoring boundary', () => {
  it('accepts current Skill metadata/template and runtime sources', async () => {
    expect(await checkCharacterContextBoundary(repoRoot)).toEqual([]);
    // This one reads every production source file in the real repo, so it is
    // slower than the fixture cases below and needs headroom on a loaded machine.
  }, 30_000);

  it.each([
    ['src/state/preferences.ts', 'export interface Suite { characterContext: unknown }'],
    ['src-tauri/src/commands/hatch.rs', 'let packet = read("character-context.json");'],
    ['ops/pi/app-tools.mjs', 'const format = "zpet-character-context";'],
    ['ops/build-pet.mjs', 'const packet = JSON.parse(readFile("character-context.json"));'],
    ['contracts/sidecar.v1.json', '{"format":"zpet-character-context","version":1}'],
    ['src/ai/pet-character-context.ts', 'export const parser = JSON.parse;'],
  ])('rejects production consumption at %s', async (relative, text) => {
    const root = fixture();
    write(root, relative, text);
    expect(await checkCharacterContextBoundary(root)).toEqual([
      expect.stringContaining(`${relative}:1: research sidecar must not become a runtime/package contract`),
    ]);
  });

  it('allows synthetic rejection cases in tests and human review evidence', async () => {
    const root = fixture();
    write(root, 'src/state/package.test.ts', 'expect(importPacket("zpet-character-context")).toBeNull();');
    write(root, 'src-tauri/src/commands/tests.rs', 'assert_rejected("character-context.json");');
    write(root, 'docs/review/character-context.json', '{"format":"zpet-character-context","version":1}');
    expect(await checkCharacterContextBoundary(root)).toEqual([]);
  });

  it('rejects removed or changed boundary declarations', async () => {
    const root = fixture();
    const relative = 'src-tauri/resources/skills/zpet-character-production/SKILL.md';
    const original = readFileSync(path.join(root, relative), 'utf8');
    write(root, relative, original.replace('x-zpet-context-runtime-import: unsupported', 'x-zpet-context-runtime-import: enabled'));
    expect(await checkCharacterContextBoundary(root)).toEqual([
      expect.stringContaining('x-zpet-context-runtime-import must remain unsupported'),
    ]);
  });

  it('keeps format/version declarations on the character reference', async () => {
    const root = fixture();
    const relative = 'src-tauri/resources/skills/zpet-character-production/references/character-context.md';
    const original = readFileSync(path.join(root, relative), 'utf8');
    write(root, relative, original.replace('x-zpet-context-version: 1', 'x-zpet-context-version: 2'));
    expect(await checkCharacterContextBoundary(root)).toEqual([
      expect.stringContaining('x-zpet-context-version must remain 1'),
    ]);
  });

  it('uses the shared parser to reject malformed Skill frontmatter', async () => {
    const root = fixture();
    const relative = 'src-tauri/resources/skills/zpet-guide/SKILL.md';
    const original = readFileSync(path.join(root, relative), 'utf8');
    write(root, relative, original.replace('name: zpet-guide', 'name: "not.a.valid.skill"'));
    expect(await checkCharacterContextBoundary(root)).toEqual([
      expect.stringContaining('invalid bundled Skill name/description frontmatter'),
    ]);
  });

  it.each([
    ['"version": 1,', '"version": 2,', 'must match format/version'],
    ['"version": 1,', '"version": invalid,', 'invalid JSON authoring example'],
  ])('rejects an inconsistent authoring example (%s)', async (before, after, message) => {
    const root = fixture();
    const relative = 'src-tauri/resources/skills/zpet-character-production/references/character-context.md';
    const original = readFileSync(path.join(root, relative), 'utf8');
    write(root, relative, original.replace(before, after));
    expect(await checkCharacterContextBoundary(root)).toEqual([expect.stringContaining(message)]);
  });

  it('reports a missing bundled Skill as a boundary failure', async () => {
    const root = fixture();
    rmSync(path.join(root, 'src-tauri/resources/skills/zpet-character-production/SKILL.md'));
    expect(await checkCharacterContextBoundary(root)).toEqual([expect.stringContaining('cannot read bundled Skill')]);
  });
});
