#!/usr/bin/env node
/**
 * Convert legacy `z-pet-suite` v1 archives into the open `zpet` v1 format.
 *
 * Usage:
 *   node ops/convert-legacy-zpet.mjs /path/Old.zpet
 *   node ops/convert-legacy-zpet.mjs /path/A.zpet /path/B.zpet --output-dir /tmp/zpet-v1
 *   node ops/convert-legacy-zpet.mjs /path/Old.zpet --output /path/New.v1.zpet
 *   node ops/convert-legacy-zpet.mjs /path/Old.zpet --output-format directory --output /tmp/OldPet
 */

import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

const LEGACY_PACKAGE_FORMAT = 'z-pet-suite';
const ZPET_PACKAGE_FORMAT = 'zpet';
const ZPET_PACKAGE_VERSION = 1;
const MANIFEST_ARCHIVE_PATH = 'manifest.json';
const ASSET_ARCHIVE_PATH_PREFIX = 'assets/';
const PREVIEW_ARCHIVE_PATH = 'thumbnails/preview.webp';
const FIXED_ARCHIVE_MTIME = new Date('1980-01-01T00:00:00Z');
const OUTPUT_FORMATS = new Set(['zpet', 'zip', 'directory']);

const LIMITS = {
  manifestMaxBytes: 256 * 1024,
  assetMaxBytes: 8 * 1024 * 1024,
  totalAssetMaxBytes: 64 * 1024 * 1024,
  archiveMaxBytes: 80 * 1024 * 1024,
  assetMaxCount: 128,
  imageMaxDimension: 4096,
  pathMaxLength: 160,
  assetIdMaxLength: 80,
  metadataTextMaxLength: 80,
};

const SUPPORTED_VISUAL_SLOTS = [
  'idle',
  'working',
  'rest-phone',
  'rest-tiptoe',
  'rest-popsicle',
  'rest-looking',
  'feedback-head-pat',
  'feedback-shy',
  'feedback-phone-call',
  'feedback-thinking',
  'expression',
  'expression-singing',
  'expression-crying',
  'expression-angry',
  'expression-happy',
  'expression-sleepy',
  'expression-smug',
  'expression-confused',
];

const PACKAGE_ASSET_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~-]*$/;
const PACKAGE_ASSET_PATH_PATTERN = /^assets\/[A-Za-z0-9][A-Za-z0-9._~/-]*\.(?:png|webp)$/i;
const URL_PROTOCOL_PATTERN = /^[A-Za-z][A-Za-z0-9+.-]*:/;

export function convertLegacyZpetArchive(archiveBytes, options = {}) {
  const converted = convertLegacyZpetArchiveToDirectoryEntries(archiveBytes, options);

  return {
    bytes: serializeConvertedArchiveEntries(converted.entries),
    manifest: converted.manifest,
    summary: converted.summary,
  };
}

export function convertLegacyZpetArchiveToDirectoryEntries(archiveBytes, options = {}) {
  if (archiveBytes.byteLength === 0 || archiveBytes.byteLength > LIMITS.archiveMaxBytes) {
    throw new Error('Archive is empty or too large.');
  }

  let files;
  try {
    files = unzipSync(archiveBytes);
  } catch (error) {
    throw new Error(`Archive could not be read as zip: ${error.message}`);
  }

  validateArchiveEntries(files);
  const legacyManifest = readLegacyManifest(files);
  const converted = convertLegacyManifest(legacyManifest, files, options);
  const entries = createConvertedDirectoryEntries(converted, files);

  return {
    entries,
    manifest: converted.manifest,
    summary: createConvertedSummary(converted),
  };
}

function readLegacyManifest(files) {
  const manifestBytes = files[MANIFEST_ARCHIVE_PATH];
  if (!manifestBytes || manifestBytes.byteLength > LIMITS.manifestMaxBytes) {
    throw new Error('Archive is missing a valid manifest.json.');
  }

  let manifest;
  try {
    manifest = JSON.parse(strFromU8(manifestBytes));
  } catch (error) {
    throw new Error(`manifest.json is not valid JSON: ${error.message}`);
  }

  if (manifest?.format === ZPET_PACKAGE_FORMAT && manifest?.version === ZPET_PACKAGE_VERSION) {
    throw new Error('Archive is already zpet v1; no legacy conversion is needed.');
  }

  if (manifest?.format !== LEGACY_PACKAGE_FORMAT || manifest?.version !== ZPET_PACKAGE_VERSION) {
    throw new Error(`Unsupported legacy package format: ${String(manifest?.format)} v${String(manifest?.version)}.`);
  }

  if (typeof manifest.suite !== 'object' || manifest.suite === null) {
    throw new Error('Legacy manifest is missing suite data.');
  }

  if (typeof manifest.assets !== 'object' || manifest.assets === null || Array.isArray(manifest.assets)) {
    throw new Error('Legacy manifest is missing asset data.');
  }

  return manifest;
}

function convertLegacyManifest(legacyManifest, files, options) {
  const suiteName = sanitizePortableText(legacyManifest.suite.name, LIMITS.metadataTextMaxLength)
    ?? basename(options.inputPath ?? 'Imported Pet', extname(options.inputPath ?? ''))
    ?? 'Imported Pet';
  const assetRecords = readAssetRecords(legacyManifest.assets, files);
  const appearanceRefs = convertAppearanceRefs(legacyManifest.suite.appearanceRefs, assetRecords);
  if (!appearanceRefs.idle && assetRecords.idle) {
    appearanceRefs.idle = { type: 'package', assetId: 'idle' };
  }

  const galleryItems = convertGalleryItems(legacyManifest.suite.galleryItems, assetRecords);
  ensureAllAssetsHaveGalleryItems(galleryItems, assetRecords);

  const actionGroups = convertActionGroups(legacyManifest.suite.actionGroups, appearanceRefs, assetRecords);
  const createdActionGroups = convertActionGroups(legacyManifest.suite.createdActionGroups, appearanceRefs, assetRecords);
  const usedAssetIds = collectReferencedPackageAssetIds({
    appearanceRefs,
    actionGroups,
    createdActionGroups,
    galleryItems,
  });
  const assets = Object.fromEntries(
    Object.entries(assetRecords)
      .filter(([assetId]) => usedAssetIds.has(assetId))
      .map(([assetId, record]) => [
        assetId,
        {
          path: record.path,
          mime: record.mime,
          size: record.size,
        },
      ]),
  );

  validateConvertedAssets(assets, assetRecords, usedAssetIds);

  return {
    manifest: {
      format: ZPET_PACKAGE_FORMAT,
      version: ZPET_PACKAGE_VERSION,
      metadata: {
        id: createMetadataId(suiteName),
        name: suiteName,
        author: '',
        version: '1.0.0',
        description: '',
      },
      suite: {
        name: suiteName,
        schedulerConfig: convertSchedulerConfig(legacyManifest.suite.restConfig),
        appearanceRefs,
        actionEditorActionGroupSettings: sanitizePlainObject(legacyManifest.suite.actionEditorActionGroupSettings),
        actionGroups,
        createdActionGroups,
        removedActionEditorActionGroupIds: Array.isArray(legacyManifest.suite.removedActionEditorActionGroupIds)
          ? legacyManifest.suite.removedActionEditorActionGroupIds
          : [],
        triggerBindings: sanitizePlainObject(legacyManifest.suite.triggerBindings),
        galleryItems,
        ...(typeof legacyManifest.suite.aiPersona === 'object' && legacyManifest.suite.aiPersona !== null
          ? { aiPersona: legacyManifest.suite.aiPersona }
          : {}),
      },
      assets,
    },
    previewPath: files[PREVIEW_ARCHIVE_PATH] && isValidPackageImagePayload(files[PREVIEW_ARCHIVE_PATH], 'image/webp')
      ? PREVIEW_ARCHIVE_PATH
      : undefined,
  };
}

function readAssetRecords(rawAssets, files) {
  const assetRecords = {};
  let totalAssetBytes = 0;

  for (const [rawAssetId, rawAsset] of Object.entries(rawAssets)) {
    const assetId = rawAssetId.trim();
    if (!isSafePackageAssetId(assetId)) {
      throw new Error(`Invalid asset id: ${rawAssetId}`);
    }
    if (typeof rawAsset !== 'object' || rawAsset === null) {
      throw new Error(`Invalid asset metadata: ${assetId}`);
    }

    const path = typeof rawAsset.path === 'string' ? rawAsset.path.trim() : '';
    const mime = rawAsset.mime;
    const size = Math.round(rawAsset.size);
    if (!isSafePackageAssetPath(path)) {
      throw new Error(`Invalid asset path for ${assetId}: ${path}`);
    }
    if (mime !== 'image/png' && mime !== 'image/webp') {
      throw new Error(`Unsupported asset mime for ${assetId}: ${String(mime)}`);
    }
    if (!isMatchingPackageAssetMime(path, mime)) {
      throw new Error(`Asset path and mime do not match for ${assetId}: ${path}`);
    }
    if (!Number.isFinite(size) || size <= 0) {
      throw new Error(`Invalid asset size for ${assetId}.`);
    }

    const bytes = files[path];
    if (!bytes) {
      throw new Error(`Missing asset payload for ${assetId}: ${path}`);
    }
    if (bytes.byteLength !== size) {
      throw new Error(`Asset size mismatch for ${assetId}: manifest=${size}, actual=${bytes.byteLength}`);
    }
    if (bytes.byteLength > LIMITS.assetMaxBytes) {
      throw new Error(`Asset is too large: ${assetId}`);
    }
    if (!isValidPackageImagePayload(bytes, mime)) {
      throw new Error(`Asset image header or dimensions are invalid: ${assetId}`);
    }

    totalAssetBytes += bytes.byteLength;
    assetRecords[assetId] = { path, mime, size, bytes };
  }

  if (Object.keys(assetRecords).length === 0) {
    throw new Error('Legacy manifest does not declare any assets.');
  }
  if (Object.keys(assetRecords).length > LIMITS.assetMaxCount) {
    throw new Error(`Legacy manifest declares too many assets. Limit: ${LIMITS.assetMaxCount}`);
  }
  if (totalAssetBytes > LIMITS.totalAssetMaxBytes) {
    throw new Error(`Legacy assets are too large in total. Limit: ${LIMITS.totalAssetMaxBytes}`);
  }

  return assetRecords;
}

function convertAppearanceRefs(rawRefs, assetRecords) {
  if (typeof rawRefs !== 'object' || rawRefs === null) {
    return {};
  }

  const refs = {};
  for (const slot of SUPPORTED_VISUAL_SLOTS) {
    const ref = sanitizePackageRef(rawRefs[slot], assetRecords);
    if (ref) {
      refs[slot] = ref;
    }
  }
  return refs;
}

function convertGalleryItems(rawItems, assetRecords) {
  if (!Array.isArray(rawItems)) {
    return [];
  }

  const usedIds = new Set();
  return rawItems.flatMap((item, index) => {
    if (typeof item !== 'object' || item === null) {
      return [];
    }

    const assetRef = sanitizePackageRef(item.assetRef, assetRecords)
      ?? inferPackageRefFromLegacyAssetId(item.assetId, assetRecords);
    if (!assetRef) {
      return [];
    }

    const fallbackName = assetRef.assetId;
    const id = createUniqueGalleryId(
      sanitizePortableText(item.id, LIMITS.metadataTextMaxLength) ?? `gallery-${assetRef.assetId}-${index}`,
      usedIds,
    );
    const name = sanitizePortableText(item.name, LIMITS.metadataTextMaxLength) ?? fallbackName;
    const originalImageName = sanitizePortableText(item.originalImageName, LIMITS.metadataTextMaxLength)
      ?? basename(assetRecords[assetRef.assetId].path);
    const userImageName = sanitizePortableText(item.userImageName, LIMITS.metadataTextMaxLength) ?? '';

    return [{
      id,
      name,
      originalImageName,
      userImageName,
      assetRef,
    }];
  });
}

function ensureAllAssetsHaveGalleryItems(galleryItems, assetRecords) {
  const referencedIds = new Set(
    galleryItems
      .map((item) => item.assetRef?.assetId)
      .filter(Boolean),
  );
  const usedGalleryIds = new Set(galleryItems.map((item) => item.id));

  for (const [assetId, record] of Object.entries(assetRecords)) {
    if (referencedIds.has(assetId)) {
      continue;
    }

    galleryItems.push({
      id: createUniqueGalleryId(`gallery-${assetId}`, usedGalleryIds),
      name: assetId,
      originalImageName: basename(record.path),
      userImageName: '',
      assetRef: { type: 'package', assetId },
    });
  }
}

function convertActionGroups(rawGroups, appearanceRefs, assetRecords) {
  if (!Array.isArray(rawGroups)) {
    return [];
  }

  return rawGroups.flatMap((group) => {
    if (typeof group !== 'object' || group === null) {
      return [];
    }

    const {
      imageSrc: _imageSrc,
      src: _src,
      assetId: _assetId,
      suiteId: _suiteId,
      assetRef: rawAssetRef,
      ...portableGroup
    } = group;
    const explicitRef = sanitizePackageRef(rawAssetRef, assetRecords);
    const visualSlot = typeof portableGroup.visualSlot === 'string' ? portableGroup.visualSlot : '';
    const fallbackRef = appearanceRefs[visualSlot]?.type === 'package'
      ? appearanceRefs[visualSlot]
      : undefined;
    const assetRef = explicitRef ?? fallbackRef;

    return [{
      ...portableGroup,
      ...(assetRef ? { assetRef } : {}),
    }];
  });
}

function collectReferencedPackageAssetIds({ appearanceRefs, actionGroups, createdActionGroups, galleryItems }) {
  const ids = new Set();
  for (const ref of Object.values(appearanceRefs)) {
    if (ref?.type === 'package') {
      ids.add(ref.assetId);
    }
  }
  for (const item of galleryItems) {
    if (item.assetRef?.type === 'package') {
      ids.add(item.assetRef.assetId);
    }
  }
  for (const group of [...actionGroups, ...createdActionGroups]) {
    if (group.assetRef?.type === 'package') {
      ids.add(group.assetRef.assetId);
    }
  }
  return ids;
}

function validateConvertedAssets(assets, assetRecords, usedAssetIds) {
  const assetIds = Object.keys(assets);
  if (assetIds.length === 0) {
    throw new Error('Converted package would not contain any referenced assets.');
  }

  for (const assetId of usedAssetIds) {
    if (!assetRecords[assetId] || !assets[assetId]) {
      throw new Error(`Converted package references a missing asset: ${assetId}`);
    }
  }
}

function createConvertedSummary(converted) {
  return {
    packageName: converted.manifest.metadata.name,
    suiteName: converted.manifest.suite.name,
    assetCount: Object.keys(converted.manifest.assets).length,
    galleryItemCount: converted.manifest.suite.galleryItems.length,
    appearanceSlotCount: Object.keys(converted.manifest.suite.appearanceRefs).length,
    hasPreview: Boolean(converted.previewPath),
  };
}

function createConvertedDirectoryEntries(converted, files) {
  const entries = {
    [MANIFEST_ARCHIVE_PATH]: strToU8(JSON.stringify(converted.manifest, null, 2)),
  };

  for (const [assetId, asset] of Object.entries(converted.manifest.assets)) {
    entries[asset.path] = files[asset.path];
    if (!entries[asset.path]) {
      throw new Error(`Missing asset bytes while serializing: ${assetId}`);
    }
  }

  if (converted.previewPath) {
    entries[converted.previewPath] = files[converted.previewPath];
  }

  return entries;
}

function serializeConvertedArchiveEntries(entries) {
  const archiveEntries = {};
  for (const [path, bytes] of Object.entries(entries)) {
    archiveEntries[path] = [
      bytes,
      {
        level: path === MANIFEST_ARCHIVE_PATH ? 6 : 0,
        mtime: FIXED_ARCHIVE_MTIME,
      },
    ];
  }

  return zipSync(archiveEntries, { level: 6, mtime: FIXED_ARCHIVE_MTIME });
}

function convertSchedulerConfig(restConfig) {
  if (typeof restConfig !== 'object' || restConfig === null) {
    return {
      freeActivityDelayMs: 20000,
      freeActivityDelayJitterMs: 2000,
    };
  }

  return {
    freeActivityDelayMs: sanitizePositiveInteger(restConfig.idleRestDelayMs, 20000),
    freeActivityDelayJitterMs: sanitizeNonNegativeInteger(restConfig.idleRestDelayJitterMs, 2000),
  };
}

function sanitizePlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {};
}

function sanitizePackageRef(value, assetRecords) {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  if (value.type !== 'package') {
    return undefined;
  }

  const assetId = typeof value.assetId === 'string' ? value.assetId.trim() : '';
  if (!isSafePackageAssetId(assetId) || !assetRecords[assetId]) {
    return undefined;
  }

  return { type: 'package', assetId };
}

function inferPackageRefFromLegacyAssetId(value, assetRecords) {
  if (typeof value !== 'string') {
    return undefined;
  }

  const assetId = Object.keys(assetRecords).find((candidate) => value.endsWith(`/${candidate}`));
  return assetId ? { type: 'package', assetId } : undefined;
}

function sanitizePortableText(value, maxLength) {
  if (typeof value !== 'string') {
    return null;
  }

  const text = value.trim();
  if (text.length === 0 || text.length > maxLength || /[\u0000-\u001f\u007f]/u.test(text)) {
    return null;
  }
  if (URL_PROTOCOL_PATTERN.test(text) || /^(?:\/|[A-Za-z]:[\\/])/u.test(text)) {
    return null;
  }

  return text;
}

function createMetadataId(name) {
  const normalized = name
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9._~-]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, LIMITS.metadataTextMaxLength);

  return normalized || `legacy-${hashString(name)}`;
}

function createUniqueGalleryId(candidate, usedIds) {
  let id = candidate;
  let index = 2;
  while (usedIds.has(id)) {
    id = `${candidate}-${index}`;
    index += 1;
  }
  usedIds.add(id);
  return id;
}

function validateArchiveEntries(files) {
  const paths = Object.keys(files);
  const totalBytes = Object.values(files).reduce((total, bytes) => total + bytes.byteLength, 0);
  if (totalBytes > LIMITS.archiveMaxBytes) {
    throw new Error(`Archive is too large. Limit: ${LIMITS.archiveMaxBytes}`);
  }

  for (const path of paths) {
    if (
      path !== MANIFEST_ARCHIVE_PATH
      && path !== PREVIEW_ARCHIVE_PATH
      && !isSafeArchiveAssetPath(path)
    ) {
      throw new Error(`Unexpected or unsafe archive entry: ${path}`);
    }
  }
}

function isSafePackageAssetId(assetId) {
  return assetId.length > 0
    && assetId.length <= LIMITS.assetIdMaxLength
    && PACKAGE_ASSET_ID_PATTERN.test(assetId);
}

function isSafePackageAssetPath(path) {
  return path.length > 0
    && path.length <= LIMITS.pathMaxLength
    && !path.includes('\0')
    && !path.startsWith('/')
    && !URL_PROTOCOL_PATTERN.test(path)
    && !path.includes('\\')
    && path.split('/').every((segment) => segment.length > 0 && segment !== '.' && segment !== '..')
    && PACKAGE_ASSET_PATH_PATTERN.test(path);
}

function isSafeArchiveAssetPath(path) {
  return path.startsWith(ASSET_ARCHIVE_PATH_PREFIX)
    && isSafePackageAssetPath(path);
}

function isMatchingPackageAssetMime(path, mime) {
  const normalizedPath = path.toLowerCase();
  return normalizedPath.endsWith('.png') ? mime === 'image/png' : mime === 'image/webp';
}

function isValidPackageImagePayload(bytes, mime) {
  const dimensions = mime === 'image/png' ? readPngDimensions(bytes) : readWebpDimensions(bytes);
  return dimensions !== null
    && dimensions.width > 0
    && dimensions.height > 0
    && dimensions.width <= LIMITS.imageMaxDimension
    && dimensions.height <= LIMITS.imageMaxDimension;
}

function readPngDimensions(bytes) {
  if (
    bytes.byteLength < 24
    || bytes[0] !== 0x89
    || bytes[1] !== 0x50
    || bytes[2] !== 0x4e
    || bytes[3] !== 0x47
    || bytes[4] !== 0x0d
    || bytes[5] !== 0x0a
    || bytes[6] !== 0x1a
    || bytes[7] !== 0x0a
    || readUint32BE(bytes, 8) !== 13
    || bytes[12] !== 0x49
    || bytes[13] !== 0x48
    || bytes[14] !== 0x44
    || bytes[15] !== 0x52
  ) {
    return null;
  }

  return {
    width: readUint32BE(bytes, 16),
    height: readUint32BE(bytes, 20),
  };
}

function readWebpDimensions(bytes) {
  if (
    bytes.byteLength < 16
    || bytes[0] !== 0x52
    || bytes[1] !== 0x49
    || bytes[2] !== 0x46
    || bytes[3] !== 0x46
    || bytes[8] !== 0x57
    || bytes[9] !== 0x45
    || bytes[10] !== 0x42
    || bytes[11] !== 0x50
  ) {
    return null;
  }

  const chunkType = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
  if (chunkType === 'VP8X') {
    if (bytes.byteLength < 30) {
      return null;
    }

    return {
      width: readUint24LE(bytes, 24) + 1,
      height: readUint24LE(bytes, 27) + 1,
    };
  }

  if (chunkType === 'VP8 ' && bytes.byteLength >= 30 && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
    return {
      width: readUint16LE(bytes, 26) & 0x3fff,
      height: readUint16LE(bytes, 28) & 0x3fff,
    };
  }

  if (chunkType === 'VP8L' && bytes.byteLength >= 25 && bytes[20] === 0x2f) {
    return {
      width: (((bytes[22] & 0x3f) << 8) | bytes[21]) + 1,
      height: (((bytes[24] & 0x0f) << 10) | (bytes[23] << 2) | ((bytes[22] & 0xc0) >> 6)) + 1,
    };
  }

  return null;
}

function readUint32BE(bytes, offset) {
  return (
    bytes[offset] * 0x1000000
    + ((bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3])
  ) >>> 0;
}

function readUint24LE(bytes, offset) {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

function readUint16LE(bytes, offset) {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function sanitizePositiveInteger(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : fallback;
}

function sanitizeNonNegativeInteger(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? Math.round(number) : fallback;
}

function hashString(value) {
  let hash = 0;
  for (const character of value) {
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  }
  return hash.toString(36);
}

function parseArgs(argv) {
  const args = {
    inputs: [],
    output: null,
    outputDir: null,
    outputFormat: 'zpet',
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
    } else if (arg === '--output-format' && index + 1 < argv.length) {
      args.outputFormat = argv[++index];
    } else if (arg.startsWith('--output-format=')) {
      args.outputFormat = arg.slice('--output-format='.length);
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
  if (!OUTPUT_FORMATS.has(args.outputFormat)) {
    throw new Error(`Unsupported --output-format: ${args.outputFormat}. Use zpet, zip, or directory.`);
  }

  return args;
}

function resolveOutputTarget(inputPath, args) {
  if (args.output) {
    return args.output;
  }

  const inputDirectory = dirname(inputPath);
  const outputDirectory = args.outputDir ?? inputDirectory;
  const inputBaseName = basename(inputPath, extname(inputPath));
  if (args.outputFormat === 'directory') {
    return join(outputDirectory, inputBaseName);
  }

  return join(outputDirectory, `${inputBaseName}.v1.${args.outputFormat}`);
}

function writeOutput(result, outputTarget, args) {
  if (args.outputFormat === 'directory') {
    writeDirectory(result.entries, outputTarget, args);
    return;
  }

  if (existsSync(outputTarget) && !args.force) {
    throw new Error(`Output already exists: ${outputTarget}. Use --force to overwrite.`);
  }

  mkdirSync(dirname(outputTarget), { recursive: true });
  writeFileSync(outputTarget, serializeConvertedArchiveEntries(result.entries));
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
  node ops/convert-legacy-zpet.mjs <legacy.zpet> [...more.zpet]
  node ops/convert-legacy-zpet.mjs <legacy.zpet> --output <converted.v1.zpet>
  node ops/convert-legacy-zpet.mjs <legacy.zpet> [...more.zpet] --output-dir <dir>
  node ops/convert-legacy-zpet.mjs <legacy.zpet> --output-format directory --output <authoring-dir>

Options:
  --dry-run       Validate and print the conversion summary without writing files.
  --force         Overwrite existing output files.
  --output        Output path for a single input package.
  --output-dir    Parent output directory for one or more input packages.
  --output-format Output carrier: zpet, zip, or directory. Defaults to zpet.
`);
}

function run() {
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

    const outputTarget = resolveOutputTarget(inputPath, args);

    const result = convertLegacyZpetArchiveToDirectoryEntries(readFileSync(inputPath), { inputPath });
    console.log(`${inputPath}`);
    console.log(`  suite: ${result.summary.suiteName}`);
    console.log(`  assets: ${result.summary.assetCount}, gallery: ${result.summary.galleryItemCount}, appearance slots: ${result.summary.appearanceSlotCount}`);
    console.log(`  output format: ${args.outputFormat}`);

    if (!args.dryRun) {
      writeOutput(result, outputTarget, args);
      console.log(`  wrote: ${outputTarget}`);
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    run();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
