#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Minimal Gitea release adapter for the z-pet publish path.
 *
 * Gitea does not implement GitHub's `releases/latest/download/<asset>` route, so
 * the client never talks to it: it serves immutable version assets, and the
 * long-lived static `latest.json` on qzq.zone points at them. Asset download
 * URLs are taken from the API response, never assembled from a path pattern,
 * and every reuse decision is made by hashing the bytes that are already there.
 *
 * Nothing here decides that a release should be published. The caller passes one
 * planned tag, one repository and one asset set; repository settings, visibility
 * and permissions are never touched.
 */

export class GiteaError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'GiteaError';
    this.code = code;
  }
}

const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;
const DEFAULT_MAX_BYTES = 1024 * 1024 * 1024;

/** Never echo a token, not even a prefix, into logs or receipts. */
export function redactSecrets(value, token) {
  const text = String(value);
  return token ? text.split(token).join('[redacted]') : text;
}

function assertToken(token, envName) {
  if (typeof token !== 'string' || token.trim().length < 20 || /\s/.test(token.trim())) {
    throw new GiteaError('gitea-token-missing', `no usable Gitea token in ${envName}; export a scoped token before publishing`);
  }
  return token.trim();
}

function apiBase(server) {
  return `${server.replace(/\/$/, '')}/api/v1`;
}

function encodeSegment(value) {
  return encodeURIComponent(value);
}

export class GiteaReleaseSource {
  constructor({ server, owner, repo, token = null, tokenEnv = 'ZPET_GITEA_TOKEN', fetchImpl = globalThis.fetch, readFile = readFileSync }) {
    if (!server || !owner || !repo) throw new GiteaError('gitea-config', 'server, owner and repo are required');
    this.server = server.replace(/\/$/, '');
    this.owner = owner;
    this.repo = repo;
    this.token = token === null || token === undefined ? null : assertToken(token, tokenEnv);
    this.tokenEnv = tokenEnv;
    this.fetchImpl = fetchImpl;
    this.readFile = readFile;
  }

  get repository() {
    return `${this.owner}/${this.repo}`;
  }

  get authenticated() {
    return Boolean(this.token);
  }

  async request(method, route, { body = null, anonymous = false, binary = false, maxBytes = DEFAULT_MAX_BYTES } = {}) {
    const headers = { Accept: binary ? '*/*' : 'application/json' };
    if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
    // Without a token the request still goes out anonymously: a public
    // repository answers reads, and a write comes back as gitea-auth.
    if (!anonymous && this.token) headers.Authorization = `token ${this.token}`;
    const url = route.startsWith('http') ? route : `${apiBase(this.server)}${route}`;
    let response;
    try {
      response = await this.fetchImpl(url, {
        method,
        headers,
        body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
        redirect: 'follow',
        signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
      });
    } catch (error) {
      throw new GiteaError('gitea-transport', `${method} ${redactSecrets(url, this.token)} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (response.status === 404) return { status: 404, json: null, bytes: null, headers: response.headers };
    if (response.status === 401 || response.status === 403) {
      throw new GiteaError('gitea-auth', `${method} ${redactSecrets(url, this.token)} was rejected with HTTP ${response.status}`);
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new GiteaError('gitea-http', `${method} ${redactSecrets(url, this.token)} returned HTTP ${response.status}: ${redactSecrets(detail, this.token).slice(0, 200)}`);
    }
    if (binary) {
      const chunks = [];
      let total = 0;
      for await (const chunk of response.body) {
        total += chunk.length;
        if (total > maxBytes) throw new GiteaError('gitea-payload-too-large', `GET ${redactSecrets(url, this.token)} exceeded ${maxBytes} bytes`);
        chunks.push(Buffer.from(chunk));
      }
      return { status: response.status, json: null, bytes: Buffer.concat(chunks), headers: response.headers };
    }
    return { status: response.status, json: await response.json(), bytes: null, headers: response.headers };
  }

  async serverVersion() {
    const { json } = await this.request('GET', '/version', { anonymous: true });
    return json?.version ?? 'unknown';
  }

  /** Confirms the repository is readable without credentials before a release relies on it. */
  async anonymousRepository() {
    const { status, json } = await this.request('GET', `/repos/${encodeSegment(this.owner)}/${encodeSegment(this.repo)}`, { anonymous: true });
    if (status === 404) throw new GiteaError('gitea-repo-not-public', `${this.repository} is not readable anonymously`);
    return json;
  }

  async releaseByTag(tag) {
    const { status, json } = await this.request(
      'GET',
      `/repos/${encodeSegment(this.owner)}/${encodeSegment(this.repo)}/releases/tags/${encodeSegment(tag)}`,
    );
    return status === 404 ? null : json;
  }

  async releaseById(id) {
    const { status, json } = await this.request('GET', `/repos/${encodeSegment(this.owner)}/${encodeSegment(this.repo)}/releases/${id}`);
    return status === 404 ? null : json;
  }

  async createDraft({ tag, targetCommitish, name, body, prerelease }) {
    const payload = {
      tag_name: tag,
      name: name ?? tag,
      body: body ?? '',
      draft: true,
      prerelease: Boolean(prerelease),
    };
    if (targetCommitish) payload.target_commitish = targetCommitish;
    const { json } = await this.request('POST', `/repos/${encodeSegment(this.owner)}/${encodeSegment(this.repo)}/releases`, { body: payload });
    return json;
  }

  async listAssets(releaseId) {
    const { json } = await this.request('GET', `/repos/${encodeSegment(this.owner)}/${encodeSegment(this.repo)}/releases/${releaseId}/assets`);
    return Array.isArray(json) ? json : [];
  }

  /**
   * Uploads one file. Gitea has no upload checksum, so the caller must hash the
   * stored asset before treating an existing name as reusable.
   */
  async uploadAsset(releaseId, { name, filePath }) {
    const form = new FormData();
    const bytes = this.readFile(filePath);
    form.append('attachment', new Blob([bytes]), name);
    const { json } = await this.request(
      'POST',
      `/repos/${encodeSegment(this.owner)}/${encodeSegment(this.repo)}/releases/${releaseId}/assets?name=${encodeURIComponent(name)}`,
      { body: form },
    );
    return json;
  }

  /** Downloads an asset exactly as an anonymous user would, with no credentials. */
  async anonymousDownload(url) {
    const { status, bytes, headers } = await this.request('GET', url, { anonymous: true, binary: true });
    if (status === 404) throw new GiteaError('gitea-asset-missing', `anonymous download of ${url} returned 404`);
    const contentType = headers.get('content-type') ?? '';
    if (/text\/html/i.test(contentType)) {
      throw new GiteaError('gitea-asset-html', `anonymous download of ${url} returned an HTML page, not the asset`);
    }
    return { bytes, contentType };
  }

  async anonymousJson(url) {
    const { bytes, headers } = await this.anonymousDownload(url);
    const contentType = headers.get('content-type') ?? '';
    if (!/json/i.test(contentType)) {
      throw new GiteaError('gitea-asset-html', `${url} served ${contentType || 'an unknown content type'} instead of JSON`);
    }
    try {
      return JSON.parse(bytes.toString('utf8'));
    } catch (error) {
      throw new GiteaError('gitea-invalid-json', `${url} did not return JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async publishRelease(releaseId) {
    const { json } = await this.request(
      'PATCH',
      `/repos/${encodeSegment(this.owner)}/${encodeSegment(this.repo)}/releases/${releaseId}`,
      { body: { draft: false } },
    );
    return json;
  }
  /** Hashes one stored asset by streaming it back with the publish token. */
  async storedAssetSha256(asset) {
    const url = asset.browser_download_url ?? asset.download_url;
    const { bytes } = await this.request('GET', url, { binary: true });
    return createHash('sha256').update(bytes).digest('hex');
  }
}

/**
 * Maps each planned asset name to the download URL the API returned for it.
 *
 * Gitea 1.27 serves release attachments from `/attachments/<uuid>`, not from a
 * `releases/download/<tag>/<name>` directory, and that shape depends on the
 * deployment and version. The static manifest therefore carries one API-returned
 * URL per package instead of a base URL plus a file name: any prefix we invented
 * would be a guess.
 */
export function assetUrlsFrom(release, assets, server, expectedNames = null) {
  const host = new URL(server).host;
  const urls = new Map();
  for (const asset of assets) {
    const url = asset.browser_download_url ?? asset.download_url;
    if (typeof url !== 'string' || !url.startsWith('https://')) {
      throw new GiteaError('gitea-asset-url', `release asset ${asset.name ?? '<unnamed>'} has no HTTPS download URL`);
    }
    if (new URL(url).host !== host) {
      throw new GiteaError('gitea-asset-url', `release asset ${asset.name} is served from ${new URL(url).host}, expected ${host}`);
    }
    urls.set(asset.name, url);
  }
  for (const name of expectedNames ?? []) {
    if (!urls.has(name)) {
      throw new GiteaError('gitea-asset-url', `release ${release?.id ?? ''} returned no download URL for ${name}`);
    }
  }
  return urls;
}

/** Whether a URL basename is a recognizable artifact file name at all. */
export function looksLikeArtifactName(name) {
  return typeof name === 'string' && /\.[A-Za-z0-9]{2,8}$/.test(name) && !/^[0-9a-f-]{20,}$/i.test(name);
}

/** Maps a local inventory entry to the release tag's asset identity. */
export function expectedAssets(inventory) {
  const assets = [];
  for (const platform of inventory.platforms) {
    if (platform.installer && platform.installer.name !== platform.updater.name) {
      assets.push({ name: platform.installer.name, path: platform.installer.path, sha256: platform.installer.sha256, size: platform.installer.size });
    }
    if (platform.updater) {
      assets.push({
        name: platform.updater.name,
        path: platform.updater.path,
        sha256: platform.updater.sha256,
        size: platform.updater.size,
      });
      assets.push({
        name: `${platform.updater.name}.sig`,
        path: platform.updater.signaturePath,
        sha256: platform.updater.signatureSha256,
        size: platform.updater.signatureSize,
      });
    }
  }
  const seen = new Set();
  return assets.filter((asset) => {
    if (seen.has(asset.name)) return false;
    seen.add(asset.name);
    return true;
  });
}

export function fileNameOf(url) {
  try {
    return decodeURIComponent(path.basename(new URL(url).pathname));
  } catch {
    return '';
  }
}
