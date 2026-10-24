/**
 * Node filesystem driver for the app-data asset store (ZP-2026-0148).
 *
 * Implements the `AppDataAssetStoreDriver` contract that the browser bundle
 * normally satisfies through the Tauri commands in
 * `src-tauri/src/commands/app_data_assets.rs`. Every boundary mirrors that Rust
 * implementation — index CAS with a writer-stamped revision, private asset root,
 * atomic temp-file + rename writes, path validation, size limits — so a headless
 * import leaves the same on-disk state the app itself would write.
 *
 * The staging methods of the driver contract stay unimplemented on purpose:
 * `supportsStagedAssetWrites` only enables them when all four exist, and a plain
 * `writeAssetFile` is enough for the import path.
 */

import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, sep } from 'node:path';

const ASSET_ROOT_DIRECTORY = 'pet-images';
const INDEX_FILE_NAME = 'installed-assets.json';
const MAX_INDEX_BYTES = 8 * 1024 * 1024;
const MAX_ASSET_FILE_BYTES = 25 * 1024 * 1024;
const PRIVATE_DIRECTORY_MODE = 0o700;
const PRIVATE_FILE_MODE = 0o600;

let temporaryFileCounter = 0;

/** Resolve the app-data asset root the app uses (`<AppLocalData>/pet-images`). */
export function resolveAppDataAssetRoot(appDataRoot) {
  return join(appDataRoot, ASSET_ROOT_DIRECTORY);
}

/**
 * Actual `convertFileSrc` semantics from the Tauri runtime: the whole absolute
 * path is percent-encoded, and Windows serves the asset protocol over
 * `http://asset.localhost`. Backslashes are normalized first, because the
 * preferences sanitizer rejects encoded separators.
 */
export function appDataAssetPathToSrc(absolutePath, platform = process.platform) {
  const normalized = absolutePath.split('\\').join('/');
  const encoded = encodeURIComponent(normalized);

  return platform === 'win32'
    ? `http://asset.localhost/${encoded}`
    : `asset://localhost/${encoded}`;
}

export function createFsAppDataAssetStoreDriver({ appDataRoot, platform = process.platform }) {
  if (typeof appDataRoot !== 'string' || appDataRoot.length === 0) {
    throw new Error('App data root is required');
  }

  const assetRoot = resolveAppDataAssetRoot(appDataRoot);
  const indexPath = join(assetRoot, INDEX_FILE_NAME);

  return {
    async readIndexJson() {
      const current = readIndex(indexPath);
      return current ? current.raw : null;
    },

    async writeIndexJson(json, expectedRevision) {
      if (typeof expectedRevision !== 'number') {
        // The Rust command rejects a missing CAS token outright; a Node writer
        // that silently accepted one would drop the conflict guarantee.
        throw new Error('App data asset index expected revision is required');
      }

      const nextIndex = parseAssetIndex(json);
      const current = readIndex(indexPath);
      const revision = current ? current.revision : 0;

      if (expectedRevision !== revision) {
        throw new Error(`App data asset index revision conflict: current ${revision}`);
      }
      if (revision >= Number.MAX_SAFE_INTEGER) {
        throw new Error('App data asset index revision is exhausted');
      }

      nextIndex.revision = revision + 1;
      const serialized = serializeAssetIndex(nextIndex);
      if (Buffer.byteLength(serialized, 'utf8') > MAX_INDEX_BYTES) {
        throw new Error('App data asset index is too large');
      }

      ensureAssetRoot(assetRoot);
      writePrivateFileAtomically(indexPath, serialized, PRIVATE_FILE_MODE);
    },

    async writeAssetFile(path, bytes) {
      const payload = toBuffer(bytes);
      if (!isSafeAppDataAssetPath(path) || payload.byteLength === 0) {
        throw new Error('Invalid app data asset path or empty asset payload');
      }
      if (payload.byteLength > MAX_ASSET_FILE_BYTES) {
        throw new Error('App data asset payload exceeds the maximum file size');
      }

      ensureAssetRoot(assetRoot);
      const target = join(assetRoot, path);
      const parent = dirname(target);
      // Nested asset directories keep the default mode, matching the app's
      // `create_dir_all`; only the asset root itself is forced private.
      mkdirSync(parent, { recursive: true });
      assertContained(assetRoot, parent);

      if (isSymlink(target)) {
        throw new Error('App data asset path must not be a symlink');
      }

      writePrivateFileAtomically(target, payload, PRIVATE_FILE_MODE);
      return target;
    },

    async deleteAssetFile(path) {
      if (!isSafeAppDataAssetPath(path)) {
        throw new Error('Invalid app data asset path');
      }

      const target = join(assetRoot, path);
      if (!existsSync(target)) {
        return;
      }
      if (isSymlink(target)) {
        throw new Error('App data asset path must not be a symlink');
      }

      const parent = dirname(target);
      assertContained(assetRoot, parent);
      unlinkSync(target);
      removeEmptyAssetDirectories(assetRoot, parent);
    },

    async resolveAssetFilePath(path) {
      if (!isSafeAppDataAssetPath(path)) {
        throw new Error('Invalid app data asset path');
      }

      const target = join(assetRoot, path);
      if (!existsSync(target)) {
        throw new Error('App data asset file is missing');
      }

      assertContained(assetRoot, dirname(target));
      return target;
    },

    assetPathToSrc(path) {
      return appDataAssetPathToSrc(path, platform);
    },
  };
}

/**
 * `is_safe_app_data_asset_path`: relative, no traversal, no NUL, bounded length,
 * and a bitmap extension the store understands. Backslashes are rejected instead
 * of normalized so a Windows-style separator cannot smuggle a traversal segment.
 */
export function isSafeAppDataAssetPath(path) {
  if (typeof path !== 'string' || path.length === 0 || path.length > 512) {
    return false;
  }
  if (path.includes('\0') || path.includes('\\') || isAbsolute(path)) {
    return false;
  }
  if (!/\.(?:png|webp)$/.test(path)) {
    return false;
  }

  return path.split('/').every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

function parseAssetIndex(json) {
  if (typeof json !== 'string' || json.length === 0) {
    throw new Error('App data asset index is corrupt');
  }
  if (Buffer.byteLength(json, 'utf8') > MAX_INDEX_BYTES) {
    throw new Error('App data asset index is too large');
  }

  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('App data asset index is corrupt');
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('App data asset index is corrupt');
  }
  if (parsed.version !== 1) {
    throw new Error('App data asset index schema is unsupported');
  }
  if (!Array.isArray(parsed.assets)) {
    throw new Error('App data asset index is corrupt');
  }
  if (
    parsed.revision !== undefined
    && (!Number.isSafeInteger(parsed.revision) || parsed.revision < 0)
  ) {
    throw new Error('App data asset index is corrupt');
  }

  return parsed;
}

function readIndex(path) {
  let stats;
  try {
    stats = lstatSync(path);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }

  if (stats.isSymbolicLink()) {
    throw new Error('App data asset index must be a regular file without symlink');
  }
  if (!stats.isFile()) {
    throw new Error('App data asset index must be a regular file without symlink');
  }
  if (stats.size > MAX_INDEX_BYTES) {
    throw new Error('App data asset index is too large');
  }

  const raw = readFileSync(path, 'utf8');
  const parsed = parseAssetIndex(raw);
  return { raw, revision: parsed.revision ?? 0 };
}

/** serde_json serializes `Value` maps with sorted keys; keep the same shape. */
function serializeAssetIndex(index) {
  return JSON.stringify(sortKeysDeep(index), null, 2);
}

function sortKeysDeep(value) {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value).sort().map((key) => [key, sortKeysDeep(value[key])]),
    );
  }

  return value;
}

function ensureAssetRoot(assetRoot) {
  if (isSymlink(assetRoot)) {
    throw new Error('App data asset root must not be a symlink');
  }

  mkdirSync(assetRoot, { recursive: true, mode: PRIVATE_DIRECTORY_MODE });

  const stats = lstatSync(assetRoot);
  if (!stats.isDirectory()) {
    throw new Error('App data asset root must be a directory');
  }
}

/**
 * Shared private-write primitive: temp file in the destination directory, fsync,
 * rename, and a best-effort directory fsync — the same durability shape the Rust
 * commands use. Exported so the preferences-envelope writer in
 * `ops/import-zpet.mjs` publishes canonical state the same way.
 */
export function writePrivateFileAtomically(path, contents, mode) {
  const directory = dirname(path);
  temporaryFileCounter += 1;
  const temporary = join(
    directory,
    `.${basename(path)}.tmp-${process.pid}-${temporaryFileCounter}`,
  );

  const descriptor = openSync(temporary, 'wx', mode);
  try {
    writeSync(descriptor, contents);
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }

  renameSync(temporary, path);
  syncDirectory(directory);
}

function syncDirectory(directory) {
  let descriptor;
  try {
    descriptor = openSync(directory, 'r');
  } catch {
    return;
  }

  try {
    fsyncSync(descriptor);
  } catch {
    // Directory fsync is not portable; the rename already published the file.
  } finally {
    closeSync(descriptor);
  }
}

function assertContained(assetRoot, directory) {
  const canonicalRoot = realpathSync(assetRoot);
  const canonicalDirectory = realpathSync(directory);
  if (canonicalDirectory !== canonicalRoot && !canonicalDirectory.startsWith(canonicalRoot + sep)) {
    throw new Error('App data asset path escaped the asset root');
  }
}

function removeEmptyAssetDirectories(assetRoot, directory) {
  let current = directory;
  while (current !== assetRoot && current.startsWith(assetRoot + sep)) {
    try {
      rmdirSync(current);
    } catch {
      return;
    }
    current = dirname(current);
  }
}

function isSymlink(path) {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

function toBuffer(bytes) {
  if (Buffer.isBuffer(bytes)) {
    return bytes;
  }
  if (bytes instanceof Uint8Array) {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  throw new Error('App data asset payload must be bytes');
}
