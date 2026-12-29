#!/usr/bin/env node
/**
 * Headless `.zpet` importer for a stopped app instance (ZP-2026-0148).
 *
 * Installs `.zpet` suites into a user data root (`<profile>/data`, ZP-2026-0181)
 * that is not in use: payloads land under `assets/`, the asset index advances through its
 * revision CAS, and the imported suite is appended to the canonical preferences
 * through the same pipeline the app uses (`createPetPreferencesSaveCandidate` →
 * `sanitizePetPreferences` → `createStoredPetPreferencesValue` →
 * `PreferencesRepositoryEngine.commit`).
 *
 * This is an ops tool, not a product channel: the console import and the in-app
 * assistant inbox stay the only user-facing entry points, and nothing here
 * switches the active suite or touches AI settings, credentials, or chat data.
 *
 * Batch semantics (ZP-2026-0151): packages sharing a content/operation identity
 * within one run are applied once; a failing item rolls back only the assets it
 * installed itself that no committed canonical references, so it never undoes
 * an earlier successful item or pre-existing material; the receipt ends with a
 * re-read canonical / asset index / disk consistency check.
 *
 * Usage:
 *   node ops/import-zpet.mjs --data-root <dir> <package.zpet> [more.zpet ...]
 *   node ops/import-zpet.mjs --data-root <dir> --apply <package.zpet>
 *   npm run ops:import-zpet -- --data-root <dir> --apply <package.zpet>
 *
 * Options:
 *   --data-root <dir>          Required. Canonical user data root of the stopped
 *                              instance: ~/.zpet/data for the daily profile, or
 *                              <ZPET_PROFILE_HOME>/data for an isolated instance.
 *   --apply                    Write changes. Without it the command only reports.
 *   --instance-id <id>         Override the content-derived asset namespace.
 *   --operation-id <id>        Override the content-derived idempotency key.
 *   --trust-persona            Enable the imported persona (default: on).
 *   --no-trust-persona         Keep the imported persona disabled.
 *   --trust-lore               Enable the imported knowledge skill (default: off).
 *   --no-trust-lore            Keep the imported knowledge skill disabled.
 *   --force                    Continue although a z-pet process seems to run.
 *   --allow-archived-content   Allow packages under a `do-not-import` path.
 *   --backup-dir <dir>         Override the default local/backups/<date>-<slug>.
 *   --json                     Print the machine-readable receipt only.
 *   --help                     Show this help text.
 */

import { decodePetClipPage } from './decode-pet-clip-page.mjs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  createFsAppDataAssetStoreDriver,
  writePrivateFileAtomically,
} from './zpet-fs-asset-store-driver.mjs';
import { ASSETS_DIRECTORY_NAME, SUITE_LIBRARY_DIRECTORY_NAME } from './profile-paths.mjs';

const REPOSITORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const INDEX_FILE_NAME = 'installed-assets.json';
const CANONICAL_FILE_NAME = 'preferences.json';
const LAST_GOOD_FILE_NAME = 'preferences.last-good.json';
const WATERMARK_FILE_NAME = 'preferences.revision-watermark';
const BACKUP_DIRECTORY_NAME = 'local/backups';
const BACKUP_SLUG = 'pre-headless-zpet-import';
const ARCHIVED_PATH_MARKER = 'do-not-import';
const SAFE_PACKAGE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~-]*$/;
const DEFAULT_OPERATION_ID_PREFIX = 'ops-import';
const MAX_OPERATION_ID_LENGTH = 128;

// Best-effort gates: a repo path that merely contains "z-pet" must not match,
// so only the app binary and its dev launcher count as a running instance.
const RUNNING_APP_PATTERNS = [
  /z-pet\.app[\\/]Contents[\\/]MacOS[\\/]/i,
  /[\\/]target[\\/](?:debug|release)[\\/]z-pet(?:\.exe)?(?:\s|$)/i,
  /ops[\\/]run-tauri\.mjs/i,
];

function buildUsage() {
  return `Headless .zpet importer for a stopped app instance (ZP-2026-0148)

Usage:
  node ops/import-zpet.mjs --data-root <dir> <package.zpet> [more.zpet ...]
  node ops/import-zpet.mjs --data-root <dir> --apply <package.zpet>

Options:
  --data-root <dir>          Required. Canonical user data root of the stopped
                             instance (<profile>/data): ~/.zpet/data for the daily
                             profile, or <ZPET_PROFILE_HOME>/data for an isolated
                             dev instance.
  --apply                    Write changes. Without it the command only reports.
  --instance-id <id>         Override the content-derived asset namespace.
  --operation-id <id>        Override the content-derived idempotency key.
  --trust-persona            Enable the imported persona (default: on).
  --no-trust-persona         Keep the imported persona disabled.
  --trust-lore               Enable the imported knowledge skill (default: off).
  --no-trust-lore            Keep the imported knowledge skill disabled.
  --force                    Continue although a z-pet process seems to run.
  --allow-archived-content   Allow packages under a \`do-not-import\` path.
  --backup-dir <dir>         Override the default local/backups/<date>-<slug>.
  --json                     Print the machine-readable receipt only.
  --help                     Show this help text.`;
}

export function parseImporterArgs(argv) {
  const options = {
    help: false,
    apply: false,
    json: false,
    force: false,
    allowArchivedContent: false,
    trustPersona: true,
    trustLore: false,
    dataRoot: undefined,
    instanceId: undefined,
    operationId: undefined,
    backupDirectory: undefined,
    packages: [],
  };

  const takeValue = (token, index) => {
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`${token} requires a value`);
    }
    return value;
  };

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--help' || token === '-h') {
      options.help = true;
    } else if (token === '--apply') {
      options.apply = true;
    } else if (token === '--json') {
      options.json = true;
    } else if (token === '--force') {
      options.force = true;
    } else if (token === '--allow-archived-content') {
      options.allowArchivedContent = true;
    } else if (token === '--trust-persona') {
      options.trustPersona = true;
    } else if (token === '--no-trust-persona') {
      options.trustPersona = false;
    } else if (token === '--trust-lore') {
      options.trustLore = true;
    } else if (token === '--no-trust-lore') {
      options.trustLore = false;
    } else if (token === '--data-root') {
      options.dataRoot = takeValue(token, index);
      index += 1;
    } else if (token === '--instance-id') {
      options.instanceId = takeValue(token, index);
      index += 1;
    } else if (token === '--operation-id') {
      options.operationId = takeValue(token, index);
      index += 1;
    } else if (token === '--backup-dir') {
      options.backupDirectory = takeValue(token, index);
      index += 1;
    } else if (token.startsWith('--')) {
      throw new Error(`unknown option ${token}`);
    } else {
      options.packages.push(token);
    }
  }

  return options;
}

/** Best-effort detection of a running app instance; never throws. */
export function findRunningPetProcesses({ platform = process.platform } = {}) {
  let output;
  try {
    output = platform === 'win32'
      ? execFileSync('tasklist', ['/FO', 'CSV', '/NH'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      : execFileSync('ps', ['-Ao', 'pid=,command='], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return [];
  }

  const matches = [];
  for (const line of output.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      continue;
    }
    if (RUNNING_APP_PATTERNS.some((pattern) => pattern.test(trimmed))) {
      matches.push(trimmed);
    }
  }

  return matches;
}

function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function loadImportApi() {
  return import('./load-zpet-import-api.mjs');
}

function createFileEnvelopeSlot(stateDirectory) {
  const canonicalPath = join(stateDirectory, CANONICAL_FILE_NAME);
  const lastGoodPath = join(stateDirectory, LAST_GOOD_FILE_NAME);
  const watermarkPath = join(stateDirectory, WATERMARK_FILE_NAME);

  const readOrNull = (path) => {
    try {
      return readFileSync(path, 'utf8');
    } catch {
      return null;
    }
  };

  return {
    readCanonicalRaw: () => readOrNull(canonicalPath),
    writeCanonicalRaw: (raw) => writePrivateFileAtomically(canonicalPath, raw),
    readLastGoodRaw: () => readOrNull(lastGoodPath),
    writeLastGoodRaw: (raw) => writePrivateFileAtomically(lastGoodPath, raw),
    readArchiveRaw: () => null,
    writeArchiveRaw: () => {
      throw new Error('legacy candidate archive writes are not supported by the headless importer');
    },
    readRevisionWatermark: () => {
      const raw = readOrNull(watermarkPath);
      if (!raw) {
        return null;
      }
      const parsed = Number.parseInt(raw.trim(), 10);
      return Number.isFinite(parsed) ? parsed : null;
    },
    writeRevisionWatermark: (value) => writePrivateFileAtomically(watermarkPath, String(value)),
  };
}

function resolvePersonalityLength(soul) {
  if (typeof soul?.personality === "string") {
    return soul.personality.length;
  }

  // 旧包把性格存成 coreTraits 数组：按读取兼容的规则用换行连接后计长。
  return Array.isArray(soul?.coreTraits)
    ? soul.coreTraits.filter((item) => typeof item === "string").join("\n").length
    : 0;
}

function summarizePersona(persona) {
  if (!persona) {
    return null;
  }

  return {
    name: persona.identity?.name ?? null,
    shortDescriptionLength: persona.identity?.shortDescription?.length ?? 0,
    // 包内人格可能是新格式（personality 正文）或仍带已退役的 coreTraits 数组；
    // 这里只报告正文规模，不解释条目数，避免把旧数组形态当成当前契约。
    personalityLength: resolvePersonalityLength(persona.soul),
    exampleLineCount: Array.isArray(persona.speechStyle?.exampleLines)
      ? persona.speechStyle.exampleLines.length
      : 0,
    // Private memory does not travel in portable packages; surface it when a
    // legacy archive still carries it, because importing it re-publishes it.
    memorySummaryLength: persona.memorySummary?.length ?? 0,
  };
}

function summarizeLore(knowledgeSkill) {
  if (!knowledgeSkill) {
    return null;
  }

  return {
    kind: knowledgeSkill.kind ?? null,
    source: knowledgeSkill.source ?? null,
    spoilerPolicy: knowledgeSkill.spoilerPolicy ?? null,
    textLength: knowledgeSkill.text?.length ?? 0,
  };
}

export function summarizePackageBundle(bundle) {
  const { manifest } = bundle;
  const { suite } = manifest;

  return {
    suiteName: suite.name,
    assetCount: Object.keys(bundle.assets).length,
    slotCount: Object.keys(suite.appearanceRefs ?? {}).length,
    actionGroupCount: Array.isArray(suite.actionGroups?.groups) ? suite.actionGroups.groups.length : 0,
    routeCount: Array.isArray(suite.actionRoutes?.routes) ? suite.actionRoutes.routes.length : 0,
    galleryItemCount: Array.isArray(suite.galleryItems) ? suite.galleryItems.length : 0,
    hasAvatar: Boolean(suite.avatar),
    hasPreview: Boolean(bundle.preview),
    metadata: {
      id: manifest.metadata?.id ?? null,
      name: manifest.metadata?.name ?? null,
      author: manifest.metadata?.author ?? null,
      version: manifest.metadata?.version ?? null,
      description: manifest.metadata?.description ?? null,
    },
    persona: summarizePersona(suite.aiPersona),
    lore: summarizeLore(suite.knowledgeSkill),
  };
}

async function collectPackageFacts(api, packagePath, options) {
  const absolutePath = resolve(packagePath);
  if (!existsSync(absolutePath) || !statSync(absolutePath).isFile()) {
    return { path: absolutePath, status: 'failed', reason: 'package-not-found' };
  }

  const bytes = new Uint8Array(readFileSync(absolutePath));
  const sha256 = sha256Hex(bytes);
  const derivedId = sha256.slice(0, 16);
  const instanceId = options.instanceId ?? `zpet-${derivedId}`;
  const operationId = options.operationId ?? `${DEFAULT_OPERATION_ID_PREFIX}-${derivedId}`;

  const facts = {
    path: absolutePath,
    fileName: basename(absolutePath),
    byteLength: bytes.byteLength,
    sha256,
    instanceId,
    operationId,
  };

  if (!SAFE_PACKAGE_ID_PATTERN.test(instanceId)) {
    return { ...facts, status: 'failed', reason: 'invalid-instance-id' };
  }
  if (
    operationId.length === 0
    || operationId.length > MAX_OPERATION_ID_LENGTH
    || operationId.startsWith('initialize:')
  ) {
    return { ...facts, status: 'failed', reason: 'invalid-operation-id' };
  }

  const bundle = await api.parsePetSuitePackageArchive(bytes);
  if (!bundle) {
    const manifestJson = await api.readPetSuitePackageArchiveManifestJson(bytes);
    const reason = api.mapManifestIssueToFailureReason(
      api.diagnosePetSuitePackageManifest(manifestJson),
    );
    return { ...facts, status: 'failed', reason: reason ?? 'invalid-package' };
  }

  if (bundle.manifest.version === 4) {
    const pixels = await api.validatePetSuiteClipBundlePixels(bundle, decodePetClipPage);
    if (!pixels.ok) return { ...facts, status: 'failed', reason: pixels.issue.code };
  }

  return { ...facts, status: 'importable', bytes, bundle, summary: summarizePackageBundle(bundle) };
}

function assertDataRoot(dataRoot) {
  if (!existsSync(dataRoot) || !statSync(dataRoot).isDirectory()) {
    throw new Error(`data root does not exist: ${dataRoot}`);
  }

  const canonicalPath = join(dataRoot, SUITE_LIBRARY_DIRECTORY_NAME, CANONICAL_FILE_NAME);
  if (!existsSync(canonicalPath)) {
    throw new Error(
      `data root does not look like a z-pet user data root `
      + `(missing ${SUITE_LIBRARY_DIRECTORY_NAME}/${CANONICAL_FILE_NAME}): ${dataRoot}`,
    );
  }
}

function assertPathPolicy(packagePath, allowArchivedContent) {
  if (allowArchivedContent) {
    return;
  }

  const segments = resolve(packagePath).split(/[\\/]/);
  if (!segments.some((segment) => segment.includes(ARCHIVED_PATH_MARKER))) {
    return;
  }

  throw new Error(
    `refusing to import from a "${ARCHIVED_PATH_MARKER}" path: ${resolve(packagePath)}\n`
    + '  Archived packages may be format-valid but carry rolled-back persona content or private memory\n'
    + '  (ZP-2026-0138 / ZP-2026-0141). Pass --allow-archived-content only when that is intended.',
  );
}

function resolveDefaultBackupDirectory({ backupRoot, now }) {
  const date = now.toISOString().slice(0, 10);
  const baseName = `${date}-${BACKUP_SLUG}`;
  const directory = join(backupRoot, baseName);
  if (!existsSync(directory)) {
    return directory;
  }

  return join(backupRoot, `${baseName}-${now.toISOString().slice(11, 19).replace(/:/g, '')}`);
}

/** Copy the state files and the asset index the importer is about to rewrite. */
function createBackupInDirectory({ dataRoot, directory }) {
  mkdirSync(directory, { recursive: true });

  const stateDirectory = join(dataRoot, SUITE_LIBRARY_DIRECTORY_NAME);
  const sources = [];
  for (const entry of readdirSync(stateDirectory, { withFileTypes: true })) {
    if (entry.isFile()) {
      sources.push({
        absolutePath: join(stateDirectory, entry.name),
        backupName: entry.name,
      });
    }
  }

  const indexPath = join(dataRoot, ASSETS_DIRECTORY_NAME, INDEX_FILE_NAME);
  if (existsSync(indexPath)) {
    sources.push({ absolutePath: indexPath, backupName: INDEX_FILE_NAME });
  }

  const checksumLines = [];
  for (const source of sources.sort((left, right) => left.backupName.localeCompare(right.backupName))) {
    const contents = readFileSync(source.absolutePath);
    copyFileSync(source.absolutePath, join(directory, source.backupName));
    checksumLines.push(`${sha256Hex(contents)}  ${source.backupName}`);
  }

  writeFileSync(join(directory, 'SHA256SUMS'), `${checksumLines.join('\n')}\n`, 'utf8');
  return { directory, files: checksumLines.length };
}

async function buildFullAssetRegistry(api, driver) {
  const index = await api.loadAppDataAssetStoreIndex(driver);
  const srcByAssetId = new Map();

  await Promise.all(index.assets.map(async (asset) => {
    const relativePath = api.resolveInstalledUserAssetPath(asset);
    if (!relativePath) {
      return;
    }

    try {
      const absolutePath = await driver.resolveAssetFilePath(relativePath);
      srcByAssetId.set(asset.assetId, driver.assetPathToSrc(absolutePath));
    } catch {
      // Stale index entry: leave it unresolved instead of inventing a source.
    }
  }));

  return api.buildInstalledUserAssetRegistry(index, {
    resolveAssetSrc: (asset) => srcByAssetId.get(asset.assetId),
  });
}

function collectUserAssetIds(value, collected = new Set()) {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectUserAssetIds(item, collected);
    }
    return collected;
  }

  if (value === null || typeof value !== 'object') {
    return collected;
  }

  if (value.type === 'user' && typeof value.assetId === 'string') {
    collected.add(value.assetId);
  }
  for (const nested of Object.values(value)) {
    collectUserAssetIds(nested, collected);
  }

  return collected;
}

/** Content/operation identity of a package within one batch (instance + operation id). */
function packageBatchIdentity(facts) {
  return `${facts.instanceId}\n${facts.operationId}`;
}

/**
 * Re-read the canonical preferences, the asset index, and the asset files, and
 * report whether every user asset reference still resolves with bytes on disk.
 * The receipt carries this instead of only the per-package verification each
 * item observed at its own commit time (ZP-2026-0151 N3).
 */
async function collectFinalConsistencyState({ api, driver, engine }) {
  const state = {
    canonicalStatus: 'load-error',
    canonicalRevision: null,
    assetIndexStatus: 'unreadable',
    assetIndexRevision: null,
    assetIndexAssetCount: null,
    suiteCount: null,
    unresolvedUserAssetRefs: [],
    assetIdsWithMissingBytes: [],
    consistent: false,
  };

  let canonical = null;
  try {
    canonical = await engine.load();
  } catch {
    canonical = null;
  }
  if (!canonical || canonical.status !== 'ready') {
    state.canonicalStatus = canonical ? canonical.status : 'load-error';
    return state;
  }
  state.canonicalStatus = 'ready';
  state.canonicalRevision = canonical.snapshot.revision;

  let index = null;
  try {
    index = await api.loadAppDataAssetStoreIndex(driver);
  } catch {
    index = null;
  }
  if (!index) {
    return state;
  }
  state.assetIndexStatus = 'ok';
  state.assetIndexRevision = index.revision ?? 0;
  state.assetIndexAssetCount = index.assets.length;

  const suites = canonical.snapshot.preferences.suiteLibrary?.suites ?? [];
  state.suiteCount = suites.length;
  const unresolved = new Map();
  const missingBytes = new Map();
  const record = (map, assetId, suiteId) => {
    const suiteIds = map.get(assetId) ?? new Set();
    suiteIds.add(suiteId);
    map.set(assetId, suiteIds);
  };

  for (const suite of suites) {
    for (const assetId of collectUserAssetIds(suite)) {
      const entry = index.assets.find((asset) => asset.assetId === assetId);
      if (!entry) {
        record(unresolved, assetId, suite.id);
        continue;
      }

      const relativePath = api.resolveInstalledUserAssetPath(entry);
      let bytesPresent = false;
      if (relativePath) {
        try {
          await driver.resolveAssetFilePath(relativePath);
          bytesPresent = true;
        } catch {
          bytesPresent = false;
        }
      }
      if (!bytesPresent) {
        record(missingBytes, assetId, suite.id);
      }
    }
  }

  state.unresolvedUserAssetRefs = [...unresolved]
    .map(([assetId, suiteIds]) => ({ assetId, suiteIds: [...suiteIds] }));
  state.assetIdsWithMissingBytes = [...missingBytes]
    .map(([assetId, suiteIds]) => ({ assetId, suiteIds: [...suiteIds] }));
  state.consistent = unresolved.size === 0 && missingBytes.size === 0;
  return state;
}

async function appendFinalStateToReceipt({ api, driver, engine, receipt, logError }) {
  const finalState = await collectFinalConsistencyState({ api, driver, engine });
  receipt.finalState = finalState;
  if (!finalState.consistent) {
    const unresolved = finalState.unresolvedUserAssetRefs.map((entry) => entry.assetId);
    const missing = finalState.assetIdsWithMissingBytes.map((entry) => entry.assetId);
    logError(
      '[import-zpet] final state is not consistent '
      + `(canonical ${finalState.canonicalStatus}, asset index ${finalState.assetIndexStatus}`
      + `${unresolved.length > 0 ? `, unresolved: ${unresolved.join(', ')}` : ''}`
      + `${missing.length > 0 ? `, missing bytes: ${missing.join(', ')}` : ''})`,
    );
  }
  return finalState.consistent;
}

/**
 * Roll back only the assets this item actually installed under its own package
 * namespace. An asset is removable only when it was absent before the batch
 * started AND the currently committed canonical does not reference it — the
 * canonical is re-read here, so assets an earlier successful item of the same
 * batch committed stay protected. An unreadable index or canonical means the
 * cleanup decision is unknown, which never authorizes deletion (ZP-2026-0151
 * N3); such assets are retained and reported with a reason.
 */
async function rollbackNewAssets({ api, driver, engine, instanceId, preRunAssetIds }) {
  const deleted = [];
  const retained = [];
  const retainedReasons = {};

  let index = null;
  try {
    index = await api.loadAppDataAssetStoreIndex(driver);
  } catch {
    index = null;
  }
  if (!index) {
    return { deleted, retained, retainedReasons, assetIndexStatus: 'unreadable' };
  }

  const installedIds = index.assets
    .filter((asset) => asset.packageId === instanceId)
    .map((asset) => asset.assetId);

  let canonical = null;
  try {
    canonical = await engine.load();
  } catch {
    canonical = null;
  }
  const referencedAssetIds = canonical && canonical.status === 'ready'
    ? collectUserAssetIds(canonical.snapshot.preferences)
    : null;

  for (const assetId of installedIds) {
    if (preRunAssetIds.has(assetId)) {
      // A previously committed import owns this identity; deleting it would
      // break that suite, so the replacement stays.
      retained.push(assetId);
      retainedReasons[assetId] = 'present-before-run';
      continue;
    }
    if (referencedAssetIds === null) {
      retained.push(assetId);
      retainedReasons[assetId] = 'canonical-reference-unknown';
      continue;
    }
    if (referencedAssetIds.has(assetId)) {
      // Committed preferences still reference this asset (an earlier item of
      // this batch may own it); an uncommitted later item must not delete it.
      retained.push(assetId);
      retainedReasons[assetId] = 'referenced-by-committed-preferences';
      continue;
    }

    try {
      const removed = await api.deleteAppDataAsset(driver, assetId);
      if (removed) {
        deleted.push(assetId);
      } else {
        retained.push(assetId);
        retainedReasons[assetId] = 'not-found-in-index';
      }
    } catch {
      retained.push(assetId);
      retainedReasons[assetId] = 'delete-failed';
    }
  }

  return {
    deleted,
    retained,
    retainedReasons,
    canonicalStatus: canonical ? canonical.status : 'load-error',
  };
}

export async function applyPackage({
  api,
  driver,
  engine,
  canonicalPath,
  facts,
  options,
  preRunAssetIds,
}) {
  const before = await engine.load();
  if (before.status !== 'ready') {
    return { status: 'failed', reason: `canonical-unreadable:${before.status}` };
  }

  const current = before.snapshot.preferences;
  const importResult = await api.importPetSuitePackageBundleWithResult(
    current,
    facts.bundle,
    driver,
    {
      createPackageInstanceId: () => facts.instanceId,
      decodeClipPage: decodePetClipPage,
      sourceKind: 'zpet',
      trustImportedPersona: options.trustPersona,
      trustImportedKnowledgeSkill: options.trustLore,
    },
  );

  if (importResult.status !== 'imported') {
    // The importer rolls back its own installs; re-check anyway so a partial
    // internal rollback cannot leave index entries behind.
    const rollback = await rollbackNewAssets({
      api,
      driver,
      engine,
      instanceId: facts.instanceId,
      preRunAssetIds,
    });
    return { status: 'failed', reason: importResult.reason ?? 'install-failed', rollback };
  }

  const importedSuite = importResult.preferences.suiteLibrary.suites.find(
    (suite) => suite.id === importResult.importedSuiteId,
  );
  if (!importedSuite) {
    const rollback = await rollbackNewAssets({
      api,
      driver,
      engine,
      instanceId: facts.instanceId,
      preRunAssetIds,
    });
    return { status: 'failed', reason: 'install-failed', rollback };
  }

  // Product semantics (appendImportedSuite): append the new suite to the
  // current canonical preferences and re-derive every projection from there.
  const suiteId = current.suiteLibrary.suites.some((suite) => suite.id === importedSuite.id)
    ? api.createNextImportedSuiteId(current.suiteLibrary.suites)
    : importedSuite.id;
  const appendedSuite = {
    ...importedSuite,
    id: suiteId,
    galleryItems: importedSuite.galleryItems.map((item) => ({ ...item, suiteId })),
  };
  const appended = {
    ...current,
    suiteLibrary: {
      ...current.suiteLibrary,
      suites: [...current.suiteLibrary.suites, appendedSuite],
    },
  };

  const installedAssetRegistry = await buildFullAssetRegistry(api, driver);
  const candidate = api.createPetPreferencesSaveCandidate(appended, current);
  const sanitized = api.sanitizePetPreferences({ ...candidate, installedAssetRegistry });
  const stored = api.createStoredPetPreferencesValue(sanitized);
  const mutation = api.createPreferencesMutationIdentity('suite-import', {
    fingerprintSource: {
      operation: 'append-imported-suite',
      suiteId,
      suiteName: importedSuite.name,
      galleryItemCount: importedSuite.galleryItems.length,
    },
  });

  const commit = await engine.commit({
    expectedRevision: before.snapshot.revision,
    operationId: facts.operationId,
    mutation,
    nextPreferences: stored,
  });

  if (commit.status !== 'committed' && commit.status !== 'already-committed') {
    const rollback = await rollbackNewAssets({
      api,
      driver,
      engine,
      instanceId: facts.instanceId,
      preRunAssetIds,
    });
    return { status: 'failed', reason: `commit-${commit.status}`, commit, rollback };
  }

  const after = await engine.load();
  const assetIndex = await api.loadAppDataAssetStoreIndex(driver);
  const knownAssetIds = new Set(assetIndex.assets.map((asset) => asset.assetId));
  const unresolvedAssetRefs = [...collectUserAssetIds(appendedSuite)]
    .filter((assetId) => !knownAssetIds.has(assetId));

  const receiptEnvelope = api.decodePreferencesEnvelope(readFileSync(canonicalPath, 'utf8'));
  const verification = {
    committedRevision: after.status === 'ready' ? after.snapshot.revision : null,
    watermark: receiptEnvelope.status === 'ok' ? (receiptEnvelope.envelope.revisionWatermark ?? null) : null,
    suitePresent: after.status === 'ready'
      ? after.snapshot.preferences.suiteLibrary.suites.some((suite) => suite.id === suiteId)
      : false,
    assetIndexRevision: assetIndex.revision ?? 0,
    unresolvedAssetRefs,
  };

  return {
    status: 'imported',
    commitStatus: commit.status,
    suiteId,
    receipt: commit.receipt,
    verification,
    summary: summarizePackageBundle(facts.bundle),
  };
}

export async function runImportZpet(argv, runtime = {}) {
  const options = parseImporterArgs(argv);
  const log = runtime.log ?? ((line) => console.log(line));
  const logError = runtime.logError ?? ((line) => console.error(line));
  const now = runtime.now ?? new Date();
  const backupRoot = runtime.backupRoot ?? join(REPOSITORY_ROOT, BACKUP_DIRECTORY_NAME);
  const explicitBackupDirectory = options.backupDirectory ?? runtime.backupDirectory ?? null;

  if (options.help) {
    log(buildUsage());
    return { exitCode: 0 };
  }

  if (!options.dataRoot) {
    throw new Error(`--data-root is required\n\n${buildUsage()}`);
  }
  if (options.packages.length === 0) {
    throw new Error(`at least one package path is required\n\n${buildUsage()}`);
  }

  const dataRoot = resolve(options.dataRoot);
  assertDataRoot(dataRoot);
  for (const packagePath of options.packages) {
    assertPathPolicy(packagePath, options.allowArchivedContent);
  }

  if (!options.force) {
    const running = (runtime.findRunningProcesses ?? (() => findRunningPetProcesses(runtime)))();
    if (running.length > 0) {
      throw new Error(
        'a z-pet process appears to be running; this offline importer only targets a stopped instance.\n'
        + 'Install into the running app instead (no restart, no kill):\n'
        + '  npm run ops:install-zpet -- instances --json\n'
        + '  npm run ops:install-zpet -- install <package> --instance <instance-id> --wait --json\n'
        + 'Otherwise stop the app and retry, or pass --force to write anyway (the running app may overwrite it).\n'
        + running.map((line) => `  ${line}`).join('\n'),
      );
    }
  }

  const api = await loadImportApi();
  const driver = createFsAppDataAssetStoreDriver({ assetRoot: join(dataRoot, ASSETS_DIRECTORY_NAME) });
  const engine = new api.PreferencesRepositoryEngine({
    kind: 'tauri-app-data',
    slot: createFileEnvelopeSlot(join(dataRoot, SUITE_LIBRARY_DIRECTORY_NAME)),
  });
  const canonicalPath = join(dataRoot, SUITE_LIBRARY_DIRECTORY_NAME, CANONICAL_FILE_NAME);

  const bootstrap = await engine.load();
  if (bootstrap.status !== 'ready') {
    throw new Error(`canonical preferences are not readable (${bootstrap.status})`);
  }

  const preRunIndex = await api.loadAppDataAssetStoreIndex(driver);
  const preRunAssetIds = new Set(preRunIndex.assets.map((asset) => asset.assetId));
  const preRunEnvelope = api.decodePreferencesEnvelope(readFileSync(canonicalPath, 'utf8'));
  const knownOperationIds = new Set(
    preRunEnvelope.status === 'ok'
      ? preRunEnvelope.envelope.receipts.map((receipt) => receipt.operationId)
      : [],
  );

  const packages = [];
  // Same-batch duplicates share the content-derived (or overridden) instance and
  // operation identity. The first occurrence is applied; later ones must never
  // reinstall the same assets, because a commit under an already-used
  // operationId with a different fingerprint is rejected and the old rollback
  // would then delete what the first item committed (ZP-2026-0151 N3).
  const firstIdentityIndex = new Map();
  for (const packagePath of options.packages) {
    const facts = await collectPackageFacts(api, packagePath, options);
    if (facts.status === 'importable' && knownOperationIds.has(facts.operationId)) {
      facts.status = 'already-imported';
    }
    if (facts.status === 'importable' || facts.status === 'already-imported') {
      const identity = packageBatchIdentity(facts);
      const firstIndex = firstIdentityIndex.get(identity);
      if (firstIndex !== undefined) {
        packages.push({
          ...facts,
          status: 'duplicate-package',
          duplicateOf: packages[firstIndex].path,
        });
        continue;
      }
      firstIdentityIndex.set(identity, packages.length);
    }
    packages.push(facts);
  }

  const receipt = {
    mode: options.apply ? 'apply' : 'dry-run',
    dataRoot,
    canonicalRevisionBefore: bootstrap.snapshot.revision,
    assetIndexRevisionBefore: preRunIndex.revision ?? 0,
    trust: { persona: options.trustPersona, lore: options.trustLore },
    backupDirectory: null,
    packages: [],
    rollback: null,
  };

  if (!options.apply) {
    for (const facts of packages) {
      receipt.packages.push(describePackageResult(facts, { applied: false }));
    }

    const failed = packages.filter((facts) => facts.status === 'failed');
    const duplicates = packages.filter((facts) => facts.status === 'duplicate-package');
    emitReceipt(log, options, receipt, {
      title: 'dry-run: no files were written',
      notes: [
        `trust switches: persona=${options.trustPersona ? 'on' : 'off'}, lore=${options.trustLore ? 'on' : 'off'}`,
        failed.length > 0 ? `${failed.length} package(s) cannot be imported` : 'every package is importable',
        duplicates.length > 0
          ? `${duplicates.length} duplicate package(s) share an earlier package's content/operation identity and are imported once`
          : null,
      ].filter((note) => note !== null),
    });

    return { exitCode: failed.length > 0 ? 1 : 0, receipt };
  }

  const applicable = packages.filter((facts) => facts.status === 'importable');
  if (applicable.length === 0) {
    for (const facts of packages) {
      receipt.packages.push(describePackageResult(facts, { applied: false }));
    }
    const consistent = await appendFinalStateToReceipt({ api, driver, engine, receipt, logError });
    emitReceipt(log, options, receipt, { title: 'apply: nothing to import' });
    return {
      exitCode: (packages.some((facts) => facts.status === 'failed') || !consistent) ? 1 : 0,
      receipt,
    };
  }

  const backup = explicitBackupDirectory
    ? createBackupInDirectory({ dataRoot, directory: resolve(explicitBackupDirectory) })
    : createBackupInDirectory({
      dataRoot,
      directory: resolveDefaultBackupDirectory({ backupRoot, now }),
    });
  receipt.backupDirectory = backup.directory;
  log(`[import-zpet] backup written to ${backup.directory} (${backup.files} files + SHA256SUMS)`);

  let exitCode = 0;
  let rollbackReport = null;
  let stoppedReason = null;
  // Identity -> outcome of the first occurrence that is already committed in
  // canonical preferences. Updated after every success so a later duplicate or
  // rollback knows which assets and suites the committed state owns.
  const committedIdentities = new Map();

  for (const facts of packages) {
    if (facts.status === 'duplicate-package') {
      const committed = committedIdentities.get(packageBatchIdentity(facts));
      if (committed) {
        receipt.packages.push({
          ...describePackageResult(facts, { applied: false }),
          status: 'already-imported',
          suiteId: committed.suiteId,
          committedRevision: committed.committedRevision,
        });
      } else {
        exitCode = 1;
        receipt.packages.push({
          ...describePackageResult(facts, { applied: false }),
          status: 'not-attempted',
          reason: stoppedReason
            ? `batch-stopped-after-failure:${stoppedReason}`
            : `duplicate-of-unimported-package:${facts.duplicateOf}`,
        });
      }
      continue;
    }

    if (facts.status !== 'importable') {
      receipt.packages.push(describePackageResult(facts, { applied: false }));
      if (facts.status === 'already-imported') {
        committedIdentities.set(packageBatchIdentity(facts), { suiteId: null, committedRevision: null });
      } else if (facts.status === 'failed') {
        exitCode = 1;
      }
      continue;
    }

    if (stoppedReason !== null) {
      exitCode = 1;
      receipt.packages.push({
        ...describePackageResult(facts, { applied: false }),
        status: 'not-attempted',
        reason: `batch-stopped-after-failure:${stoppedReason}`,
      });
      continue;
    }

    const outcome = await applyPackage({
      api,
      driver,
      engine,
      canonicalPath,
      facts,
      options,
      preRunAssetIds,
    });

    if (outcome.status !== 'imported') {
      exitCode = 1;
      stoppedReason = outcome.reason;
      receipt.packages.push(describePackageResult(facts, { applied: false, outcome }));
      if (outcome.rollback) {
        rollbackReport = { packagePath: facts.path, ...outcome.rollback };
      }
      logError(`[import-zpet] ${facts.fileName}: import failed (${outcome.reason}); later packages are not attempted`);
      continue;
    }

    committedIdentities.set(packageBatchIdentity(facts), {
      suiteId: outcome.suiteId,
      committedRevision: outcome.verification.committedRevision,
    });
    receipt.packages.push(describePackageResult(facts, { applied: true, outcome }));
    log(
      `[import-zpet] ${facts.fileName}: imported suite ${outcome.suiteId} `
      + `at revision ${outcome.verification.committedRevision}`,
    );

    if (outcome.verification.unresolvedAssetRefs.length > 0) {
      exitCode = 1;
      logError(
        `[import-zpet] ${facts.fileName}: ${outcome.verification.unresolvedAssetRefs.length} user asset reference(s) do not resolve in the asset index`,
      );
    }
  }

  if (rollbackReport) {
    receipt.rollback = rollbackReport;
  }

  const consistent = await appendFinalStateToReceipt({ api, driver, engine, receipt, logError });
  if (!consistent) {
    exitCode = 1;
  }

  emitReceipt(log, options, receipt, { title: 'apply: finished' });
  return { exitCode, receipt };
}

function describePackageResult(facts, { applied, outcome }) {
  const result = {
    path: facts.path,
    fileName: facts.fileName,
    byteLength: facts.byteLength ?? null,
    sha256: facts.sha256 ?? null,
    instanceId: facts.instanceId,
    operationId: facts.operationId,
    status: facts.status,
  };
  if (facts.duplicateOf) {
    result.duplicateOf = facts.duplicateOf;
  }

  if (facts.status === 'failed') {
    return { ...result, reason: facts.reason };
  }
  if (!applied) {
    if (outcome) {
      // A real apply attempt failed: report it as failed with its reason.
      // Leaving the classification status ("importable") next to a broken
      // result would overstate what the run achieved.
      return {
        ...result,
        status: 'failed',
        reason: outcome.reason,
        summary: facts.summary,
        commitStatus: outcome.commitStatus ?? null,
      };
    }
    return { ...result, summary: facts.summary };
  }

  return {
    ...result,
    status: outcome.status === 'imported' ? 'imported' : 'failed',
    summary: outcome.summary,
    suiteId: outcome.suiteId ?? null,
    commitStatus: outcome.commitStatus ?? null,
    committedRevision: outcome.verification?.committedRevision ?? null,
    verification: outcome.verification ?? null,
  };
}

function emitReceipt(log, options, receipt, { title, notes = [] }) {
  if (options.json) {
    log(JSON.stringify(receipt, null, 2));
    return;
  }

  log(`[import-zpet] ${title}`);
  log(`[import-zpet] data-root: ${receipt.dataRoot} (canonical revision ${receipt.canonicalRevisionBefore}, asset index revision ${receipt.assetIndexRevisionBefore})`);
  for (const entry of receipt.packages) {
    const detail = entry.status === 'imported'
      ? `suite ${entry.suiteId}, revision ${entry.committedRevision}`
      : (entry.reason ?? entry.status);
    const counts = entry.summary
      ? `assets=${entry.summary.assetCount} slots=${entry.summary.slotCount} groups=${entry.summary.actionGroupCount} routes=${entry.summary.routeCount}`
      : '';
    log(`[import-zpet]   ${entry.fileName}: ${detail}${counts ? ` (${counts})` : ''}`);
    if (entry.summary?.persona) {
      log(`[import-zpet]     persona: ${JSON.stringify(entry.summary.persona)}`);
    }
    if (entry.summary?.lore) {
      log(`[import-zpet]     lore: ${JSON.stringify(entry.summary.lore)}`);
    }
  }
  if (receipt.rollback) {
    const retained = receipt.rollback.retained ?? [];
    log(
      `[import-zpet] rollback for ${receipt.rollback.packagePath}: deleted ${receipt.rollback.deleted.length}, `
      + `retained ${retained.length}${retained.length > 0 ? ` (${retained.join(', ')})` : ''}`,
    );
  }
  if (receipt.finalState) {
    const finalState = receipt.finalState;
    log(
      `[import-zpet] final state: ${finalState.consistent ? 'consistent' : 'INCONSISTENT'} `
      + `(canonical ${finalState.canonicalStatus} revision ${finalState.canonicalRevision}, `
      + `asset index ${finalState.assetIndexStatus} revision ${finalState.assetIndexRevision}, `
      + `${finalState.assetIndexAssetCount} asset(s), ${finalState.suiteCount} suite(s))`,
    );
  }
  for (const note of notes) {
    log(`[import-zpet] ${note}`);
  }
  log(`[import-zpet] receipt:\n${JSON.stringify(receipt, null, 2)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runImportZpet(process.argv.slice(2)).then(
    ({ exitCode }) => {
      process.exitCode = exitCode;
    },
    (error) => {
      console.error(`[import-zpet] ${error.message}`);
      process.exitCode = 1;
    },
  );
}
