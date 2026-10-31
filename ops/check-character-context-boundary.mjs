import { buildSync } from 'esbuild';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const skillContract = buildSync({
  entryPoints: [fileURLToPath(new URL('../src/skills/pet-skill-contract.ts', import.meta.url))],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  logLevel: 'silent',
});
const { parsePetSkillFrontmatter } = await import(
  `data:text/javascript;base64,${Buffer.from(skillContract.outputFiles[0].text).toString('base64')}`,
);

const sidecarMarker = /zpet-character-context|character-context\.json|\b\w*character_?context\w*\b/iu;
const sourceExtensions = new Set(['.ts', '.tsx', '.js', '.mjs', '.rs', '.json']);

async function filesUnder(root) {
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const files = [];
  for (const entry of entries) {
    const file = path.join(root, entry.name);
    if (entry.isDirectory()) files.push(...await filesUnder(file));
    else if (entry.isFile()) files.push(file);
  }
  return files;
}

function isProductionSource(file) {
  // Windows 上 path.join 产出反斜杠路径；先归一为 POSIX 分隔符再匹配
  // test / tests 排除规则，否则 src-tauri/src/commands/tests.rs 会被误判为生产源码。
  const posix = file.split(path.sep).join('/');
  return sourceExtensions.has(path.extname(file))
    && !/\.(?:test|spec)\./u.test(posix)
    && !/(?:^|\/)tests(?:\/|\.rs$)/u.test(posix);
}

export async function checkCharacterContextBoundary(repoRoot) {
  const failures = [];
  for (const name of ['zpet-guide', 'zpet-character-production']) {
    const relative = `src-tauri/resources/skills/${name}/SKILL.md`;
    let markdown;
    try {
      markdown = await readFile(path.join(repoRoot, relative), 'utf8');
    } catch (error) {
      failures.push(`${relative}: cannot read bundled Skill (${error.code ?? 'read-error'})`);
      continue;
    }
    const frontmatter = parsePetSkillFrontmatter(markdown);
    if (frontmatter.name !== name || !frontmatter.description) {
      failures.push(`${relative}: invalid bundled Skill name/description frontmatter`);
    }
    const expected = name === 'zpet-character-production' ? {
      'x-zpet-context-role': 'research-authoring-sidecar',
      'x-zpet-context-runtime-import': 'unsupported',
    } : {};
    for (const [key, value] of Object.entries(expected)) {
      if (frontmatter.unknown[key] !== value) {
        failures.push(`${relative}: ${key} must remain ${value} (ADR 0008)`);
      }
    }
    if (name === 'zpet-character-production') {
      let characterReference;
      try {
        characterReference = await readFile(path.join(repoRoot, 'src-tauri/resources/skills/zpet-character-production/references/character-context.md'), 'utf8');
      } catch (error) {
        failures.push(`src-tauri/resources/skills/zpet-character-production/references/character-context.md: cannot read character context reference (${error.code ?? 'read-error'})`);
        continue;
      }
      const referenceFrontmatter = parsePetSkillFrontmatter(characterReference);
      for (const [key, value] of Object.entries({
        'x-zpet-context-role': 'research-authoring-sidecar',
        'x-zpet-context-format': 'zpet-character-context',
        'x-zpet-context-version': '1',
        'x-zpet-context-runtime-import': 'unsupported',
      })) {
        if (referenceFrontmatter.unknown[key] !== value) {
          failures.push(`src-tauri/resources/skills/zpet-character-production/references/character-context.md: ${key} must remain ${value} (ADR 0008)`);
        }
      }
      const examples = [...characterReference.matchAll(/```json\s*\n([\s\S]*?)\n```/gu)];
      if (examples.length !== 1) {
        failures.push(`src-tauri/resources/skills/zpet-character-production/references/character-context.md: expected one JSON authoring example`);
      } else {
        try {
          // This checks the documentation example, never an app input packet.
          const example = JSON.parse(examples[0][1]);
          if (example.format !== 'zpet-character-context' || example.version !== 1) {
            failures.push(`src-tauri/resources/skills/zpet-character-production/references/character-context.md: authoring example must match format/version declarations`);
          }
        } catch {
          failures.push(`src-tauri/resources/skills/zpet-character-production/references/character-context.md: invalid JSON authoring example`);
        }
      }
    }
  }

  const productionRoots = ['src', 'src-tauri/src', 'contracts', 'ops/pi'];
  const files = (await Promise.all(productionRoots.map((root) => filesUnder(path.join(repoRoot, root)))))
    .flat().filter(isProductionSource);
  files.push(...(await filesUnder(path.join(repoRoot, 'ops'))).filter((file) =>
    path.dirname(file) === path.join(repoRoot, 'ops')
    && /^(?:build-|convert-|zpet-|hatch-|load-suite-)/u.test(path.basename(file))
    && isProductionSource(file)));
  for (const file of files.sort()) {
    const relative = path.relative(repoRoot, file).split(path.sep).join('/');
    const text = await readFile(file, 'utf8');
    const lineIndex = text.split('\n').findIndex((line) => sidecarMarker.test(line));
    if (lineIndex >= 0 || /character-context/iu.test(path.basename(file))) {
      failures.push(`${relative}:${Math.max(1, lineIndex + 1)}: research sidecar must not become a runtime/package contract (ADR 0008)`);
    }
  }
  return failures;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const failures = await checkCharacterContextBoundary(process.cwd());
  if (failures.length > 0) {
    console.error(failures.join('\n'));
    process.exitCode = 1;
  } else {
    console.log('Character context research/authoring boundary: passed');
  }
}
