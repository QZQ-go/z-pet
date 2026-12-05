import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createAnonymousReader, sha256Bytes } from './anonymous-reader.mjs';
import {
  DOWNLOAD_INDEX_CACHE_CONTROL,
  DOWNLOAD_INDEX_FILE,
  downloadIndexAssetIdentity,
  publishDownloadIndex,
} from './download-index.mjs';
import {
  OSS_RESERVED_PREFIX,
  assetUrl,
  downloadIndexUrl,
  ossObjectKey,
  releaseTag,
} from './release-plan.mjs';
import { OssError } from './oss-store.mjs';

/**
 * The OSS asset source: immutable release files in a public bucket, filed
 * under `v<version>`, plus the one mutable download index.
 *
 * Each file is written with a single conditional `PutObject`. The store decides
 * the precondition atomically, so two plans racing on the same name cannot
 * both succeed, and a name that already exists is only reused after its bytes
 * are read back and hashed. Nothing here uses multipart: one put is all or
 * nothing, so an interrupted release leaves no object to clean up.
 */

/** Measured on the target store (2026-12-04): a 31-byte value is refused as `Cache-Control too long`. */
export const OSS_CACHE_CONTROL_LIMIT = 30;
export const OSS_ASSET_CACHE_CONTROL = 'max-age=31536000, immutable';
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/;

const CONTENT_TYPES = [
  [/\.json$/i, 'application/json'],
  [/\.sig$/i, 'text/plain'],
  [/\.exe$/i, 'application/vnd.microsoft.portable-executable'],
  [/\.dmg$/i, 'application/x-apple-diskimage'],
  [/\.tar\.gz$/i, 'application/gzip'],
];

export function contentTypeFor(name) {
  return CONTENT_TYPES.find(([pattern]) => pattern.test(name))?.[1] ?? 'application/octet-stream';
}

/** Packages download as attachments under their canonical name; JSON is left inline so a page can read it. */
export function contentDispositionFor(name) {
  return /\.json$/i.test(name) ? undefined : `attachment; filename="${name}"`;
}

export function assertCacheControl(value) {
  if (!/^[\x20-\x7e]+$/.test(value) || Buffer.byteLength(value, 'latin1') > OSS_CACHE_CONTROL_LIMIT) {
    throw new OssError('oss-cache-control', `Cache-Control ${JSON.stringify(value)} does not fit the ${OSS_CACHE_CONTROL_LIMIT} bytes the store accepts`);
  }
  return value;
}

/** Everything needed to store one release file: its key, its public address and the headers it must be served with. */
export function planOssObjects(source, { version, assets }) {
  return assets.map((asset) => {
    if (!SAFE_NAME.test(asset.name)) throw new OssError('oss-asset-name', `${asset.name} is not a safe object name`);
    return {
      ...asset,
      key: ossObjectKey(source, releaseTag(version), asset.name),
      url: assetUrl(source, { version, name: asset.name }),
      contentType: contentTypeFor(asset.name),
      contentDisposition: contentDispositionFor(asset.name),
      cacheControl: assertCacheControl(OSS_ASSET_CACHE_CONTROL),
    };
  });
}

/** The download page entry for a version: installer and updater per platform, with the shared Windows package listed once. */
export function downloadIndexAssets({ inventory, source, version }) {
  const assets = [];
  for (const platform of inventory.platforms) {
    for (const kind of ['installer', 'updater']) {
      const entry = platform[kind];
      if (!entry || assets.some((asset) => asset.name === entry.name)) continue;
      assets.push({
        platform: platform.key,
        kind,
        name: entry.name,
        url: assetUrl(source, { version, name: entry.name }),
        size: entry.size,
        sha256: entry.sha256,
      });
    }
  }
  return assets;
}

function gitId(revision) {
  try {
    return execFileSync('git', ['rev-parse', '--verify', '--quiet', revision], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

/** Where a revision stands: its commit and the tree it carries, or `null` when it is not available locally. */
function gitDescribe(revision) {
  const commit = gitId(`${revision}^{commit}`);
  return commit ? { commit, tree: gitId(`${revision}^{tree}`) } : null;
}

function phase(receipt, name, status, detail = null) {
  receipt.phases.push({ phase: name, status, at: new Date().toISOString(), detail });
}

export class OssAssetSource {
  /**
   * `store` is `null` when the plan's credential variables are missing: a dry
   * run then plans without touching the bucket, and `--apply` is refused.
   */
  constructor({ source, store = null, reader = createAnonymousReader(), resolveSourceTag = gitDescribe, resolveSourceCommit = gitDescribe }) {
    this.source = source;
    this.store = store;
    this.reader = reader;
    this.resolveSourceTag = resolveSourceTag;
    this.resolveSourceCommit = resolveSourceCommit;
  }

  get authenticated() {
    return Boolean(this.store);
  }

  requireCredentials() {
    if (!this.store) {
      throw new OssError('oss-credentials-missing', `--apply needs the access key pair in ${this.source.oss.accessKeyIdEnv} and ${this.source.oss.secretAccessKeyEnv}`);
    }
  }

  /** Read-only: what a client without credentials finds at the planned addresses today. */
  async preflight({ version, assets, receipt }) {
    const existing = [];
    for (const object of planOssObjects(this.source, { version, assets })) {
      const response = await this.reader.head(object.url);
      if (response.status === 200) {
        existing.push({ name: object.name, contentLength: Number(response.headers.get('content-length')), etag: response.headers.get('etag') });
      } else if (response.status !== 404) {
        throw new OssError('oss-anonymous-preflight', `anonymous HEAD of ${object.url} returned HTTP ${response.status}`);
      }
    }
    const index = await this.reader.head(downloadIndexUrl(this.source));
    return {
      bucket: this.source.oss.bucket,
      region: this.source.oss.region,
      public: true,
      existingAssets: existing,
      downloadIndexStatus: index.status === 404 ? 'absent' : `HTTP ${index.status}`,
    };
  }

  /** A dry run names the prefix it would fill; the tag check needs no network. */
  planVersion({ plan, receipt }) {
    return this.ensureVersion({ plan, receipt });
  }

  /** The OSS source has no release object to create; its version is the `v<version>` prefix every file lands in. */
  ensureVersion({ plan, receipt }) {
    const tag = releaseTag(plan.version);
    const sourceTag = this.resolveSourceTag(tag);
    const findings = [];
    if (!sourceTag) {
      findings.push({ level: 'warning', code: 'source-tag-unverified', message: `${tag} is not available in this checkout; the source commit could not be compared with the tag` });
    } else {
      // A tag may sit on the merge that landed the release commit. That is the
      // same release when both commits carry the same tree, and only then.
      const planned = this.resolveSourceCommit(plan.sourceCommit);
      const sameRelease = sourceTag.commit.startsWith(plan.sourceCommit)
        || Boolean(planned?.tree && sourceTag.tree && sourceTag.tree === planned.tree);
      if (!sameRelease) {
        throw new OssError('oss-source-tag-mismatch', `${tag} points at ${sourceTag.commit}, whose source differs from the planned commit ${plan.sourceCommit}`);
      }
    }
    phase(receipt, 'oss-release', 'verified', { tag, bucket: this.source.oss.bucket, region: this.source.oss.region, sourceTag: sourceTag?.commit ?? null, findings });
    return { tag, findings };
  }

  async ensureAssets({ plan, assets, apply, receipt }) {
    const objects = planOssObjects(this.source, { version: plan.version, assets });
    const assetUrls = new Map(objects.map((object) => [object.name, object.url]));
    if (!apply) {
      phase(receipt, 'oss-assets', 'planned', { keys: objects.map((object) => object.key) });
      return { assetUrls };
    }
    const swept = await this.sweepAbandonedUploads();
    const uploaded = [];
    const reused = [];
    for (const object of objects) {
      (await this.ensureObject(object, plan) === 'uploaded' ? uploaded : reused).push(object.name);
    }
    receipt.ossObjects = objects.map((object) => ({ name: object.name, key: object.key, url: object.url }));
    phase(receipt, 'oss-assets', uploaded.length ? 'uploaded' : 'reused', { uploaded, reused, abandonedUploadsAborted: swept });
    return { assetUrls };
  }

  async ensureObject(object, plan) {
    const stored = await this.store.head(object.key);
    if (stored) {
      await this.assertSameBytes(object, stored, 'already exists');
      return 'reused';
    }
    try {
      await this.store.put(object.key, {
        body: readFileSync(object.path),
        contentType: object.contentType,
        contentDisposition: object.contentDisposition,
        cacheControl: object.cacheControl,
        metadata: { 'zpet-sha256': object.sha256, 'zpet-source-commit': plan.sourceCommit, ...(plan.task ? { 'zpet-task': plan.task } : {}) },
        ifNoneMatch: '*',
      });
      return 'uploaded';
    } catch (error) {
      // Another plan stored this name first. It counts as present only if it is the same bytes.
      if (error.status !== 412) throw error;
      const winner = await this.store.head(object.key);
      if (!winner) throw new OssError('oss-asset-vanished', `${object.name} refused a conditional create but is not there now`);
      await this.assertSameBytes(object, winner, 'was stored concurrently');
      return 'reused';
    }
  }

  /** A published version is immutable: an existing name is reused only when it holds exactly the planned bytes. */
  async assertSameBytes(object, stored, situation) {
    if (stored.size != null && stored.size !== object.size) {
      throw new OssError('oss-asset-conflict', `${object.name} ${situation} with ${stored.size} bytes, expected ${object.size}; a correction needs a new version`);
    }
    const current = await this.store.get(object.key);
    if (!current || sha256Bytes(current.bytes) !== object.sha256) {
      throw new OssError('oss-asset-conflict', `${object.name} ${situation} with different content; a correction needs a new version`);
    }
  }

  /**
   * This flow never starts a multipart upload, so one found under the release
   * root is debris from an interrupted or foreign run. It cannot corrupt a
   * published file, but it bills for its parts, so it is aborted. The probe
   * area is left alone: a probe may legitimately be mid-upload.
   */
  async sweepAbandonedUploads() {
    const root = this.source.oss.prefix;
    const reserved = ossObjectKey(this.source, OSS_RESERVED_PREFIX);
    const abandoned = (await this.store.listMultipartUploads(root))
      .filter((item) => item.key !== reserved && !item.key.startsWith(`${reserved}/`));
    for (const item of abandoned) await this.store.abortMultipartUpload(item.key, item.uploadId);
    return abandoned.map((item) => item.key);
  }

  /** The index as a client without credentials sees it; `null` when it does not exist yet. */
  async loadIndexAnonymously(url) {
    try {
      const { bytes, headers } = await this.reader.download(url);
      return { bytes, etag: headers.get('etag') };
    } catch (error) {
      if (error?.code === 'anonymous-missing' || /\b404\b/.test(String(error?.message))) return null;
      throw error;
    }
  }

  /**
   * The index goes out only after every asset of the version was read back
   * anonymously, and always before the feed: a page can list a release that is
   * not announced yet, but a feed must never point at a release the page lacks.
   * A run that does not write reads the baseline the same anonymous way, so a
   * dry run or preflight never needs credentials.
   */
  async publishDownloadIndex({ plan, inventory, notes, pubDate, apply, receipt }) {
    const url = downloadIndexUrl(this.source);
    const entry = {
      version: plan.version,
      pubDate,
      notes,
      sourceCommit: plan.sourceCommit,
      assets: downloadIndexAssets({ inventory, source: this.source, version: plan.version }),
    };
    const key = ossObjectKey(this.source, DOWNLOAD_INDEX_FILE);
    receipt.downloadIndex = { url, key };
    const result = await publishDownloadIndex({
      load: apply ? () => this.store.get(key) : () => this.loadIndexAnonymously(url),
      write: (input) => this.store.put(key, input),
      entry,
      apply,
      receipt,
      cacheControl: DOWNLOAD_INDEX_CACHE_CONTROL,
    });
    Object.assign(receipt.downloadIndex, { status: result.status, baselineEtag: result.baseline?.etag ?? null, releases: result.index?.releases.length ?? null });
    if (apply) {
      const served = (await this.reader.json(url)).releases?.find((item) => item.version === entry.version);
      if (!served || downloadIndexAssetIdentity(served) !== downloadIndexAssetIdentity(entry)) {
        throw new OssError('download-index-readback', `${url} does not serve the ${entry.version} entry that was just written`);
      }
    }
    return result;
  }
}
