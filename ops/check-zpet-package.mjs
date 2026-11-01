import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parsePetSuitePackageArchive } from './load-zpet-import-api.mjs';

// Independent expectation checker for `.zpet` packages (ZP-2026-0158 E).
//
// The E acceptance requires "independent expectation assertions" instead of a
// model claiming success: parse the real package through the canonical parser
// and assert the projection against an explicit expectation file. This is a
// development/CI tool (the headless importer entry), not the shipped authoring
// component that ZP-2026-0152 owns.

function count(value) {
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === 'object') return Object.keys(value).length;
  if (value === undefined || value === null) return 0;
  return 1;
}

/**
 * Low-sensitivity projection of one parsed package. Only facts an expectation
 * may reasonably assert: identity, version, structural counts and presence.
 */
export function projectPackageSummary(bundle) {
  const manifest = bundle.manifest;
  const suite = manifest.suite ?? {};
  const metadata = manifest.metadata ?? {};
  return {
    format: manifest.format,
    manifestVersion: manifest.version,
    id: metadata.id ?? null,
    name: metadata.name ?? null,
    author: metadata.author ?? null,
    version: metadata.version ?? null,
    descriptionPresent: Boolean(metadata.description),
    assetCount: count(manifest.assets),
    appearanceRefCount: count(suite.appearanceRefs),
    actionGroupCount: count(suite.actionGroups?.groups),
    routeCount: count(suite.actionRoutes?.routes),
    galleryCount: count(suite.galleryItems),
    personaPresent: Boolean(manifest.persona ?? suite.persona),
    knowledgeSkillPresent: Boolean(manifest.knowledgeSkill),
    assetBytes: Object.values(manifest.assets ?? {}).reduce(
      (total, asset) => total + (Number.isFinite(asset?.size) ? asset.size : 0),
      0,
    ),
  };
}

function describe(value) {
  return JSON.stringify(value);
}

/**
 * Recursive subset match: every key in `expect` must match the summary.
 * Objects match key by key, arrays match element by element, scalars match
 * strictly. Missing keys and mismatches are reported as readable paths.
 */
export function matchExpectations(summary, expect, prefix = '') {
  const failures = [];
  if (expect && typeof expect === 'object' && !Array.isArray(expect)) {
    for (const [key, value] of Object.entries(expect)) {
      const at = prefix ? `${prefix}.${key}` : key;
      if (!(key in (summary ?? {}))) {
        failures.push(`${at}: summary has no such field`);
        continue;
      }
      failures.push(...matchExpectations(summary[key], value, at));
    }
    return failures;
  }
  if (Array.isArray(expect)) {
    if (!Array.isArray(summary)) return [`${prefix}: expected an array, got ${describe(summary)}`];
    if (summary.length !== expect.length) {
      return [`${prefix}: expected ${expect.length} items, got ${summary.length}`];
    }
    for (let index = 0; index < expect.length; index += 1) {
      failures.push(...matchExpectations(summary[index], expect[index], `${prefix}[${index}]`));
    }
    return failures;
  }
  if (summary !== expect) {
    failures.push(`${prefix || '<root>'}: expected ${describe(expect)}, got ${describe(summary)}`);
  }
  return failures;
}

export async function checkPackage(packagePath, expectations = null) {
  const bytes = new Uint8Array(await readFile(packagePath));
  const bundle = await parsePetSuitePackageArchive(bytes);
  if (!bundle) {
    return { ok: false, packagePath, failures: ['package could not be parsed by the canonical parser'], summary: null };
  }
  const summary = projectPackageSummary(bundle);
  const failures = expectations ? matchExpectations(summary, expectations) : [];
  return { ok: failures.length === 0, packagePath, failures, summary };
}

export function parseArgs(argv) {
  const options = { packagePath: null, expectPath: null };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--expect') {
      const value = argv[++index];
      if (!value || value.startsWith('--')) throw new Error('--expect requires a JSON file');
      if (options.expectPath) throw new Error('--expect may be provided only once');
      options.expectPath = value;
    } else if (argument.startsWith('--')) {
      throw new Error('unknown option: ' + argument);
    } else {
      if (options.packagePath) throw new Error('only one package path is supported');
      options.packagePath = argument;
    }
  }
  if (!options.packagePath) throw new Error('a .zpet package path is required');
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const expectations = options.expectPath
    ? JSON.parse(await readFile(path.resolve(options.expectPath), 'utf8'))
    : null;
  const result = await checkPackage(path.resolve(options.packagePath), expectations);
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
