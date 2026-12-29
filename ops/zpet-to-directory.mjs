#!/usr/bin/env node
/**
 * Convert open `.zpet` / `.zip` package archives into the authoring directory shape.
 *
 * Legacy `format: "z-pet-suite"` v1 archives and `.zpet` v1 packages are
 * upgraded through `convert-legacy-zpet.mjs` first, then written as the same
 * canonical v3 authoring directory.
 *
 * Usage:
 *   node ops/zpet-to-directory.mjs /path/Pet.zpet
 *   node ops/zpet-to-directory.mjs /path/A.zpet /path/B.zip --output-dir /tmp/zpet-dirs
 *   node ops/zpet-to-directory.mjs /path/Pet.zpet --output /tmp/MyPet
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { strFromU8 } from 'fflate';
import { convertLegacyZpetArchive } from './convert-legacy-zpet.mjs';
import { decodePetClipPage } from './decode-pet-clip-page.mjs';
import {
  isSupportedZpetPackageVersion,
  readPetSuitePackageArchiveEntries,
  validatePetSuiteClipPackage,
} from './load-zpet-import-api.mjs';

const LEGACY_PACKAGE_FORMAT = 'z-pet-suite';
const ZPET_PACKAGE_FORMAT = 'zpet';
const LEGACY_ZPET_VERSION = 1;
const MANIFEST_PATH = 'manifest.json';
const ASSET_PATH_PREFIX = 'assets/';
const PREVIEW_PATH = 'thumbnails/preview.webp';

export const ZPET_TO_DIRECTORY_LIMITS = {
  manifestMaxBytes: 2 * 1024 * 1024,
  archiveMaxBytes: 520 * 1024 * 1024,
  pathMaxLength: 160,
};
const LIMITS = ZPET_TO_DIRECTORY_LIMITS;

export async function convertZpetArchiveToDirectoryEntries(archiveBytes, options = {}) {
  if (archiveBytes.byteLength === 0 || archiveBytes.byteLength > LIMITS.archiveMaxBytes) {
    throw new Error('Archive is empty or too large.');
  }

  let files = await readPetSuitePackageArchiveEntries(archiveBytes);
  if (!files) throw new Error('Archive could not be read as a safe zip package.');
  let normalizedEntries = normalizePackageEntries(files);
  let manifest = readPackageManifest(normalizedEntries);
  let convertedFromLegacy = false;

  const isLegacySuite = manifest.format === LEGACY_PACKAGE_FORMAT && manifest.version === LEGACY_ZPET_VERSION;
  const isLegacyZpetV1 = manifest.format === ZPET_PACKAGE_FORMAT && manifest.version === LEGACY_ZPET_VERSION;
  if (isLegacySuite || isLegacyZpetV1) {
    const converted = convertLegacyZpetArchive(archiveBytes, options);
    files = await readPetSuitePackageArchiveEntries(converted.bytes);
    if (!files) throw new Error('Converted archive could not be read as a safe zip package.');
    normalizedEntries = normalizePackageEntries(files);
    manifest = readPackageManifest(normalizedEntries);
    convertedFromLegacy = true;
  }

  if (manifest.format !== ZPET_PACKAGE_FORMAT || !isSupportedZpetPackageVersion(manifest.version)) {
    throw new Error(`Unsupported package format: ${String(manifest.format)} v${String(manifest.version)}.`);
  }

  validateOpenPackageEntries(normalizedEntries, manifest);

  // Validate v4 clips before writing the original manifest and page bytes.
  if (manifest.version === 4) {
    const result = await validatePetSuiteClipPackage(normalizedEntries, options.decodePage ?? decodePetClipPage);
    if (!result.ok) {
      throw new Error(`Package failed clip validation: ${result.issue.code} at ${result.issue.path}`);
    }
  }

  return {
    entries: normalizedEntries,
    manifest,
    convertedFromLegacy,
    summary: {
      packageName: manifest.metadata?.name ?? manifest.suite?.name ?? 'Unnamed Pet',
      suiteName: manifest.suite?.name ?? manifest.metadata?.name ?? 'Unnamed Pet',
      assetCount: Object.keys(manifest.assets ?? {}).length,
      galleryItemCount: Array.isArray(manifest.suite?.galleryItems)
        ? manifest.suite.galleryItems.length
        : 0,
      hasPreview: Boolean(normalizedEntries[PREVIEW_PATH]),
    },
  };
}

function normalizePackageEntries(entries) {
  assertSafeEntryMap(entries);
  if (entries[MANIFEST_PATH]) {
    return entries;
  }

  const paths = Object.keys(entries);
  const topLevelNames = new Set(paths.map((path) => path.split('/')[0]).filter(Boolean));
  if (topLevelNames.size !== 1) {
    throw new Error('Archive must contain manifest.json at the root or inside one top-level wrapper directory.');
  }

  const [wrapperName] = Array.from(topLevelNames);
  if (!isSafePackagePath(wrapperName)) {
    throw new Error(`Unsafe wrapper directory: ${wrapperName}`);
  }

  const wrapperPrefix = `${wrapperName}/`;
  const normalizedEntries = {};
  for (const [path, bytes] of Object.entries(entries)) {
    if (!path.startsWith(wrapperPrefix)) {
      throw new Error(`Archive entry is outside wrapper directory: ${path}`);
    }

    const normalizedPath = path.slice(wrapperPrefix.length);
    if (!isSafePackagePath(normalizedPath)) {
      throw new Error(`Unsafe archive entry after wrapper normalization: ${path}`);
    }
    normalizedEntries[normalizedPath] = bytes;
  }

  if (!normalizedEntries[MANIFEST_PATH]) {
    throw new Error('Archive is missing manifest.json.');
  }

  return normalizedEntries;
}

function assertSafeEntryMap(entries) {
  let totalBytes = 0;
  for (const [path, bytes] of Object.entries(entries)) {
    if (!isSafePackagePath(path)) {
      throw new Error(`Unsafe archive entry: ${path}`);
    }
    if (!(bytes instanceof Uint8Array)) {
      throw new Error(`Archive entry is not binary data: ${path}`);
    }
    totalBytes += bytes.byteLength;
  }

  if (totalBytes > LIMITS.archiveMaxBytes) {
    throw new Error(`Archive is too large after extraction. Limit: ${LIMITS.archiveMaxBytes}`);
  }
}

function readPackageManifest(entries) {
  const manifestBytes = entries[MANIFEST_PATH];
  if (!manifestBytes || manifestBytes.byteLength > LIMITS.manifestMaxBytes) {
    throw new Error('Archive is missing a valid manifest.json.');
  }

  try {
    return JSON.parse(strFromU8(manifestBytes));
  } catch (error) {
    throw new Error(`manifest.json is not valid JSON: ${error.message}`);
  }
}

function validateOpenPackageEntries(entries, manifest) {
  if (typeof manifest.assets !== 'object' || manifest.assets === null || Array.isArray(manifest.assets)) {
    throw new Error('Open package manifest is missing asset data.');
  }

  const manifestAssetPaths = new Set();
  for (const [assetId, asset] of Object.entries(manifest.assets)) {
    if (typeof asset !== 'object' || asset === null || typeof asset.path !== 'string') {
      throw new Error(`Invalid asset metadata: ${assetId}`);
    }
    if (!isSafeAssetPath(asset.path)) {
      throw new Error(`Invalid asset path for ${assetId}: ${asset.path}`);
    }
    if (!entries[asset.path]) {
      throw new Error(`Missing asset payload for ${assetId}: ${asset.path}`);
    }
    manifestAssetPaths.add(asset.path);
  }

  for (const path of Object.keys(entries)) {
    if (path === MANIFEST_PATH || path === PREVIEW_PATH) {
      continue;
    }
    if (!isSafeAssetPath(path) || !manifestAssetPaths.has(path)) {
      throw new Error(`Unexpected archive entry: ${path}`);
    }
  }
}

function isSafePackagePath(path) {
  return path.length > 0
    && path.length <= LIMITS.pathMaxLength
    && !path.startsWith('/')
    && !path.includes('\\')
    && !path.includes('\0')
    && !/^[A-Za-z][A-Za-z0-9+.-]*:/u.test(path)
    && path.split('/').every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

function isSafeAssetPath(path) {
  return path.startsWith(ASSET_PATH_PREFIX)
    && isSafePackagePath(path)
    && /\.(?:png|webp)$/iu.test(path);
}

function parseArgs(argv) {
  const args = {
    inputs: [],
    output: null,
    outputDir: null,
    force: false,
    dryRun: false,
    help: false,
  };

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      args.help = true;
    } else if (arg === '--output' && index + 1 < argv.length) {
      args.output = resolve(argv[++index]);
    } else if (arg.startsWith('--output=')) {
      args.output = resolve(arg.slice('--output='.length));
    } else if (arg === '--output-dir' && index + 1 < argv.length) {
      args.outputDir = resolve(argv[++index]);
    } else if (arg.startsWith('--output-dir=')) {
      args.outputDir = resolve(arg.slice('--output-dir='.length));
    } else if (arg === '--force') {
      args.force = true;
    } else if (arg === '--dry-run') {
      args.dryRun = true;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      args.inputs.push(resolve(arg));
    }
  }

  if (args.output && args.outputDir) {
    throw new Error('Use either --output or --output-dir, not both.');
  }
  if (args.output && args.inputs.length !== 1) {
    throw new Error('--output can only be used with exactly one input package.');
  }

  return args;
}

function resolveOutputDirectory(inputPath, args) {
  if (args.output) {
    return args.output;
  }

  const inputDirectory = dirname(inputPath);
  const outputDirectory = args.outputDir ?? inputDirectory;
  const inputBaseName = basename(inputPath, extname(inputPath));
  return join(outputDirectory, inputBaseName);
}

function writeDirectory(entries, outputDirectory, args) {
  if (existsSync(outputDirectory)) {
    if (!args.force) {
      throw new Error(`Output directory already exists: ${outputDirectory}. Use --force to overwrite.`);
    }
    if (!statSync(outputDirectory).isDirectory()) {
      throw new Error(`Output path exists but is not a directory: ${outputDirectory}`);
    }
    rmSync(outputDirectory, { recursive: true, force: true });
  }

  for (const [path, bytes] of Object.entries(entries)) {
    const outputPath = join(outputDirectory, path);
    mkdirSync(dirname(outputPath), { recursive: true });
    writeFileSync(outputPath, bytes);
  }
}

function printUsage() {
  console.log(`Usage:
  node ops/zpet-to-directory.mjs <package.zpet|package.zip> [...more packages]
  node ops/zpet-to-directory.mjs <package.zpet|package.zip> --output <authoring-dir>
  node ops/zpet-to-directory.mjs <package.zpet|package.zip> [...more packages] --output-dir <dir>

Options:
  --dry-run       Validate and print the conversion summary without writing files.
  --force         Overwrite existing output directories.
  --output        Output directory path for a single input package.
  --output-dir    Parent output directory for one or more input packages.
`);
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args.inputs.length === 0) {
    printUsage();
    process.exitCode = args.help ? 0 : 1;
    return;
  }

  for (const inputPath of args.inputs) {
    if (!existsSync(inputPath)) {
      throw new Error(`Input package does not exist: ${inputPath}`);
    }

    const outputDirectory = resolveOutputDirectory(inputPath, args);
    const result = await convertZpetArchiveToDirectoryEntries(readFileSync(inputPath), { inputPath });
    console.log(`${inputPath}`);
    console.log(`  suite: ${result.summary.suiteName}`);
    console.log(`  assets: ${result.summary.assetCount}, gallery: ${result.summary.galleryItemCount}, preview: ${result.summary.hasPreview ? 'yes' : 'no'}`);
    const source = `canonical zpet v${result.manifest.version}`;
    console.log(`  source: ${result.convertedFromLegacy ? `legacy package, converted to ${source}` : source}`);

    if (!args.dryRun) {
      writeDirectory(result.entries, outputDirectory, args);
      console.log(`  wrote: ${outputDirectory}`);
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await run();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
