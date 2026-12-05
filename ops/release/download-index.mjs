import { compareVersions, parseVersion } from './verify-updater-feed.mjs';
import { OssError } from './oss-store.mjs';

/**
 * The download page index: one JSON object in the OSS bucket that lists every
 * published stable release for humans, while `latest.json` stays the machine
 * feed. It is the only mutable object in the bucket, so it is replaced by
 * compare-and-swaps against the ETag that was read, never by a blind write.
 *
 * An OSS store decides a conditional write atomically (measured 2026-12-04:
 * eight concurrent writers, one winner, the rest answered 412), which is why
 * this needs no lock object and cannot be left locked by a crashed run.
 */

export const DOWNLOAD_INDEX_SCHEMA = 1;
export const DOWNLOAD_INDEX_FILE = 'index.json';
export const DOWNLOAD_INDEX_CONTENT_TYPE = 'application/json';
/** Short-lived by design: a browser or CDN must ask whether the index changed. */
export const DOWNLOAD_INDEX_CACHE_CONTROL = 'no-cache';
const DEFAULT_ATTEMPTS = 5;

function assertReleaseEntry(entry) {
  const version = entry?.version;
  const parsed = typeof version === 'string' ? parseVersion(version) : null;
  if (!parsed || parsed.prerelease.length) {
    throw new OssError('download-index-invalid', `index entry ${String(version)} is not a finished semantic version`);
  }
  for (const field of ['pubDate', 'notes', 'sourceCommit']) {
    if (typeof entry[field] !== 'string') throw new OssError('download-index-invalid', `index entry ${version} has no ${field}`);
  }
  if (!Array.isArray(entry.assets) || !entry.assets.length) {
    throw new OssError('download-index-invalid', `index entry ${version} lists no assets`);
  }
  for (const asset of entry.assets) {
    const valid = asset && ['installer', 'updater'].includes(asset.kind)
      && ['darwin-aarch64', 'windows-x86_64'].includes(asset.platform)
      && typeof asset.name === 'string' && typeof asset.url === 'string' && asset.url.startsWith('https://')
      && Number.isInteger(asset.size) && asset.size >= 0 && /^[0-9a-f]{64}$/.test(String(asset.sha256));
    if (!valid) throw new OssError('download-index-invalid', `index entry ${version} has a malformed asset ${String(asset?.name)}`);
  }
  return entry;
}

/** Refuses anything this code did not write: an unreadable index is reported, never overwritten. */
export function parseDownloadIndex(text) {
  let index;
  try {
    index = JSON.parse(text);
  } catch (error) {
    throw new OssError('download-index-invalid', `the stored download index is not JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!index || typeof index !== 'object' || Array.isArray(index) || index.schema !== DOWNLOAD_INDEX_SCHEMA
    || typeof index.generatedAt !== 'string' || !Array.isArray(index.releases)) {
    throw new OssError('download-index-invalid', `the stored download index is not a schema ${DOWNLOAD_INDEX_SCHEMA} document`);
  }
  index.releases.forEach(assertReleaseEntry);
  return index;
}

/** What makes a listed version "the same release": the exact asset set and bytes behind every link. */
export function downloadIndexAssetIdentity(release) {
  return release.assets.map((asset) => `${asset.platform}|${asset.kind}|${asset.name}|${asset.url}|${asset.size}|${asset.sha256}`).sort().join('\n');
}

/**
 * Adds one release to the index. A version that is already listed is left as
 * it is when its assets match, which makes a re-run after a failed feed step
 * idempotent, and refused when they differ, because a published version is
 * never rewritten.
 */
export function mergeDownloadIndex(existing, entry, { generatedAt }) {
  assertReleaseEntry(entry);
  const releases = existing ? existing.releases : [];
  const listed = releases.find((release) => release.version === entry.version);
  if (listed) {
    if (downloadIndexAssetIdentity(listed) !== downloadIndexAssetIdentity(entry)) {
      throw new OssError('download-index-conflict', `the download index already lists ${entry.version} with different assets; a correction needs a new version`);
    }
    return { index: existing, status: 'unchanged' };
  }
  const index = {
    schema: DOWNLOAD_INDEX_SCHEMA,
    generatedAt,
    releases: [...releases, entry].sort((left, right) => compareVersions(right.version, left.version)),
  };
  return { index, status: releases.length ? 'added' : 'created' };
}

function serialise(index) {
  return `${JSON.stringify(index, null, 2)}\n`;
}

/**
 * Read, merge, write: each write carries the ETag of the read it was based
 * on. When another publisher moved the index in between the store answers
 * 412, nothing is overwritten, and the merge runs again on the fresh baseline.
 *
 * `load` returns the stored document as `{ etag, bytes }` or `null`; `write`
 * receives the body with `ifMatch` or `ifNoneMatch` and returns the new ETag.
 * A run that does not write may load through an anonymous read.
 */
export async function publishDownloadIndex({
  load,
  write = null,
  entry,
  apply,
  receipt = null,
  maxAttempts = DEFAULT_ATTEMPTS,
  now = () => new Date(),
  cacheControl = DOWNLOAD_INDEX_CACHE_CONTROL,
}) {
  if (apply && !write) throw new OssError('download-index-readonly', 'publishing the download index needs somewhere to write it');
  const record = (status, detail) => {
    if (receipt) receipt.phases.push({ phase: 'download-index', status, at: now().toISOString(), detail });
  };
  let attempts = 0;
  let baseline = null;
  while (attempts < maxAttempts) {
    attempts += 1;
    const current = await load();
    // Without an ETag there is nothing to compare against; a blind write could
    // erase another publisher's release.
    if (current && !current.etag) {
      throw new OssError('download-index-invalid', 'the stored download index has no ETag; it cannot be replaced safely');
    }
    baseline = { present: Boolean(current), etag: current?.etag ?? null };
    const existing = current ? parseDownloadIndex(current.bytes.toString('utf8')) : null;
    const { index, status } = mergeDownloadIndex(existing, entry, { generatedAt: now().toISOString() });
    if (status === 'unchanged') {
      record('unchanged', { baseline, releases: index.releases.length, version: entry.version });
      return { status, baseline, index, attempts };
    }
    if (!apply) {
      record('planned', { baseline, status, releases: index.releases.length, version: entry.version });
      return { status: 'planned', wouldBe: status, baseline, index, attempts };
    }
    try {
      const written = await write({
        body: serialise(index),
        contentType: DOWNLOAD_INDEX_CONTENT_TYPE,
        cacheControl,
        ...(current ? { ifMatch: current.etag } : { ifNoneMatch: '*' }),
      });
      record(status, { baseline, etag: written.etag, releases: index.releases.length, version: entry.version, attempts });
      return { status, baseline, index, etag: written.etag, attempts };
    } catch (error) {
      if (error.status !== 412) throw error;
    }
  }
  record('contended', { baseline, attempts, version: entry.version });
  throw new OssError('download-index-contended', `the download index changed under this plan ${maxAttempts} times; nothing was overwritten`);
}
