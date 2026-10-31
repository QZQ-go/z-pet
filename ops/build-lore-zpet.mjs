#!/usr/bin/env node
/**
 * Build a ready-to-import `.zpet` v2 package that carries a user-authored
 * plain-text character knowledge skill (lore). This is the MVP playtest
 * on-ramp for ZP-2026-0074: one command turns a local lore file into a
 * package the console can import (review dialog shows source / spoiler
 * level / body length before enabling).
 *
 * The package uses built-in system assets only (the imported pet looks like
 * the default pet); private data, credentials and local paths never enter
 * the archive. The lore body is descriptive data and grants no tools or
 * file permissions.
 *
 * Usage:
 *   node ops/build-lore-zpet.mjs lore.txt
 *   node ops/build-lore-zpet.mjs lore.txt --name 流萤 --source 作者手记 --spoiler safe
 *   node ops/build-lore-zpet.mjs lore.txt --persona-name 小火花 --out /tmp/lore.zpet
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { strToU8, zipSync } from 'fflate';
import { createSystemBackedPetSuiteManifest } from './load-suite-package-factory.mjs';

const MANIFEST_ARCHIVE_PATH = 'manifest.json';
const FIXED_ARCHIVE_MTIME = new Date('1980-01-01T00:00:00Z');

const LIMITS = {
  metadataTextMaxLength: 80,
  knowledgeTextMaxLength: 50_000,
  knowledgeSourceMaxLength: 120,
};

const SPOILER_POLICIES = new Set(['safe', 'mixed', 'full']);

export function buildLoreZpetArchive(options) {
  const lore = sanitizeKnowledgeSkill(options);
  const suiteName = sanitizeMetadataText(options.name, 'suite name') ?? 'Lore Pet';
  const personaName = options.personaName !== undefined
    ? sanitizeMetadataText(options.personaName, 'persona name')
    : undefined;

  const base = createSystemBackedPetSuiteManifest({
    id: createMetadataId(suiteName),
    name: suiteName,
    author: '',
    version: '2.0.0',
    description: '',
  });
  const manifest = {
    ...base,
    suite: {
      ...base.suite,
      knowledgeSkill: lore,
      ...(personaName !== undefined
        ? {
            aiPersona: {
              schemaVersion: 1,
              identity: { name: personaName },
              soul: { personality: '' },
              speechStyle: { tone: '' },
            },
          }
        : {}),
    },
  };

  return {
    bytes: zipSync(
      {
        [MANIFEST_ARCHIVE_PATH]: [
          strToU8(JSON.stringify(manifest, null, 2)),
          { level: 6, mtime: FIXED_ARCHIVE_MTIME },
        ],
      },
      { level: 6, mtime: FIXED_ARCHIVE_MTIME },
    ),
    manifest,
  };
}

function sanitizeKnowledgeSkill(options) {
  if (typeof options.loreText !== 'string') {
    throw new Error('Lore text is required.');
  }

  // Mirror src/ai/pet-knowledge-skill.ts: keep paragraph structure, strip
  // control characters other than newline and tab, then trim.
  const text = options.loreText
    .replace(/\r\n?/gu, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu, ' ')
    .trim();

  if (text.length === 0) {
    throw new Error('Lore text is empty after normalization.');
  }
  if (text.length > LIMITS.knowledgeTextMaxLength) {
    throw new Error(`Lore text is ${text.length} characters; the limit is ${LIMITS.knowledgeTextMaxLength}.`);
  }

  const source = options.source !== undefined
    ? sanitizeMetadataText(options.source, 'lore source', LIMITS.knowledgeSourceMaxLength)
    : undefined;

  if (options.spoilerPolicy !== undefined && !SPOILER_POLICIES.has(options.spoilerPolicy)) {
    throw new Error(`Unsupported --spoiler policy: ${options.spoilerPolicy}. Use safe, mixed, or full.`);
  }

  return {
    schemaVersion: 1,
    kind: 'lore',
    text,
    ...(source !== undefined ? { source } : {}),
    ...(options.spoilerPolicy !== undefined ? { spoilerPolicy: options.spoilerPolicy } : {}),
  };
}

function hashStableString(value) {
  let hash = 0x811c9dc5;
  for (const character of value) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function sanitizeMetadataText(value, label, maxLength = LIMITS.metadataTextMaxLength) {
  if (typeof value !== 'string') {
    return undefined;
  }

  const normalized = value.replace(/\s+/gu, ' ').trim();
  if (normalized.length === 0) {
    return undefined;
  }
  if (normalized.length > maxLength) {
    throw new Error(`The ${label} is ${normalized.length} characters; the limit is ${maxLength}.`);
  }

  return normalized;
}

function createMetadataId(name) {
  const normalized = name
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9._~-]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, LIMITS.metadataTextMaxLength);

  return normalized || `lore-${hashStableString(name)}`;
}

function parseArgs(argv) {
  const args = {
    input: null,
    name: null,
    source: null,
    spoilerPolicy: null,
    personaName: null,
    output: null,
    force: false,
    dryRun: false,
    help: false,
  };

  const readValue = (flag, index) => {
    if (index + 1 >= argv.length) {
      throw new Error(`${flag} requires a value.`);
    }
    return argv[index + 1];
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      args.help = true;
    } else if (arg === '--name') {
      args.name = readValue(arg, index++);
    } else if (arg === '--source') {
      args.source = readValue(arg, index++);
    } else if (arg === '--spoiler') {
      args.spoilerPolicy = readValue(arg, index++);
    } else if (arg === '--persona-name') {
      args.personaName = readValue(arg, index++);
    } else if (arg === '--out') {
      args.output = resolve(readValue(arg, index++));
    } else if (arg === '--force') {
      args.force = true;
    } else if (arg === '--dry-run') {
      args.dryRun = true;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (args.input === null) {
      args.input = resolve(arg);
    } else {
      throw new Error('Only one lore text input is supported.');
    }
  }

  if (args.spoilerPolicy !== null && !SPOILER_POLICIES.has(args.spoilerPolicy)) {
    throw new Error(`Unsupported --spoiler policy: ${args.spoilerPolicy}. Use safe, mixed, or full.`);
  }

  return args;
}

function resolveOutputTarget(inputPath, args) {
  if (args.output) {
    return args.output;
  }

  const baseName = basename(inputPath, extname(inputPath));
  return join(dirname(inputPath), `${baseName}.lore.zpet`);
}

function printUsage() {
  console.log(`Usage:
  node ops/build-lore-zpet.mjs <lore.txt> [options]

Options:
  --name <套组名>        Suite and package display name (defaults to the file name).
  --source <来源>        Lore source label shown in the import review.
  --spoiler <policy>     safe | mixed | full spoiler level shown in the import review.
  --persona-name <名字>  Optional minimal persona name for the imported pet.
  --out <path>           Output .zpet path (defaults to <input>.lore.zpet).
  --dry-run              Validate and print the summary without writing.
  --force                Overwrite an existing output file.

The lore text keeps plain text only: use "# 标题" or blank lines to separate
topics so the runtime recall can slice it into excerpts. The built package
uses built-in system assets and imports through the normal console review.
`);
}

function run() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args.input === null) {
    printUsage();
    process.exitCode = args.help ? 0 : 1;
    return;
  }

  if (!existsSync(args.input)) {
    throw new Error(`Lore text file does not exist: ${args.input}`);
  }

  const result = buildLoreZpetArchive({
    loreText: readFileSync(args.input, 'utf8'),
    name: args.name ?? basename(args.input, extname(args.input)),
    ...(args.source !== null ? { source: args.source } : {}),
    ...(args.spoilerPolicy !== null ? { spoilerPolicy: args.spoilerPolicy } : {}),
    ...(args.personaName !== null ? { personaName: args.personaName } : {}),
  });

  const suite = result.manifest.suite;
  console.log(`suite: ${suite.name}`);
  console.log(`knowledge skill: ${suite.knowledgeSkill.text.length} chars, source: ${suite.knowledgeSkill.source ?? '(未注明)'}, spoiler: ${suite.knowledgeSkill.spoilerPolicy ?? '(未标记)'}`);
  console.log(`action groups: ${suite.actionGroups.groups.length}, routes: ${suite.actionRoutes.routes.length}, assets: 0 (system-backed)`);

  if (!args.dryRun) {
    const outputTarget = resolveOutputTarget(args.input, args);
    if (existsSync(outputTarget) && !args.force) {
      throw new Error(`Output already exists: ${outputTarget}. Use --force to overwrite.`);
    }

    mkdirSync(dirname(outputTarget), { recursive: true });
    writeFileSync(outputTarget, result.bytes);
    console.log(`wrote: ${outputTarget}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    run();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
