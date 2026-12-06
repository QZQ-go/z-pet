import {
  GiteaError,
  assetUrlsFrom,
} from './gitea-release.mjs';

/**
 * The Gitea asset source: a draft release that collects the attachments, is
 * checked for completeness, then published. A published release is only ever
 * reused: its identity and every stored asset are verified by hash first,
 * because a public version is never rewritten.
 */

function phase(receipt, name, status, detail = null) {
  receipt.phases.push({ phase: name, status, at: new Date().toISOString(), detail });
}

/** Re-derives a draft's identity from the API before anything is uploaded. A tag that gained a different release between two runs must not be mistaken for ours just because the name looks familiar. */
function assertReleaseIdentity({ release, plan, source, notes }) {
  if (release.tag_name !== source.gitea.tag) {
    throw new Error(`release ${release.id} carries tag ${release.tag_name}, the plan publishes ${source.gitea.tag}`);
  }
  if (Boolean(release.prerelease) !== plan.prerelease) {
    throw new Error(`release ${release.id} prerelease=${Boolean(release.prerelease)} does not match the ${plan.channel} channel`);
  }
  if (notes && typeof release.body === 'string' && release.body.trim() && release.body.trim() !== notes.trim()) {
    throw new Error(`release ${release.id} carries different release notes than the plan`);
  }
  return release;
}

export class GiteaAssetSource {
  constructor({ source, plan, client }) {
    this.source = source;
    this.plan = plan;
    this.client = client;
    this.release = null;
    this.published = false;
  }

  get authenticated() {
    return this.client.authenticated;
  }

  /** Anonymous reads still go through the provider client: it knows which addresses are the asset's real ones. */
  get reader() {
    return {
      download: (url) => this.client.anonymousDownload(url),
      json: (url) => this.client.anonymousJson(url),
    };
  }

  requireCredentials() {
    if (!this.client.authenticated) {
      throw new GiteaError('gitea-token-missing', `--apply needs the token in ${this.source.gitea.tokenEnv}`);
    }
  }

  /** Read-only: server version, anonymous readability, the tag's current state and one public download. */
  async preflight({ receipt, log }) {
    const { gitea } = this.source;
    const serverVersion = await this.client.serverVersion();
    const repository = await this.client.anonymousRepository();
    const published = await this.client.releaseByTag(gitea.tag);
    const result = {
      serverVersion,
      public: repository?.private === false,
      existingRelease: published ? { id: published.id, draft: Boolean(published.draft), url: published.html_url } : null,
    };
    log(`gitea ${gitea.owner}/${gitea.repo} ${serverVersion}: anonymous repository ${result.public ? 'readable' : 'blocked'}`);
    if (published && !published.draft) {
      const assets = await this.client.listAssets(published.id);
      const probe = assets[0];
      if (probe) {
        const { bytes, contentType } = await this.client.anonymousDownload(probe.browser_download_url);
        result.anonymousProbe = { name: probe.name, size: bytes.length, contentType, url: probe.browser_download_url };
        log(`anonymous download of ${probe.name} returned ${bytes.length} bytes (${contentType || 'no content type'})`);
      }
    }
    return result;
  }

  /** A dry run names the release it would create without asking the server anything. */
  planVersion({ receipt }) {
    phase(receipt, 'gitea-release', 'planned', { tag: this.source.gitea.tag });
  }

  /** Reuses an existing draft or creates one; a published release is only reused after hashing. */
  async ensureVersion({ notes, apply, receipt }) {
    const { source, plan, client } = this;
    const existing = await client.releaseByTag(source.gitea.tag);
    if (existing) {
      assertReleaseIdentity({ release: existing, plan, source, notes });
      phase(receipt, 'gitea-release', existing.draft ? 'reused-draft' : 'reused-published', { releaseId: existing.id });
      this.release = existing;
      this.published = !existing.draft;
      return this.release;
    }
    if (!apply) {
      phase(receipt, 'gitea-release', 'planned', { tag: source.gitea.tag });
      return null;
    }
    const created = await client.createDraft({
      tag: source.gitea.tag,
      targetCommitish: source.gitea.targetCommitish,
      name: `${plan.identifier} ${plan.version}`,
      body: notes,
      prerelease: plan.prerelease,
    });
    phase(receipt, 'gitea-release', 'created', { releaseId: created.id });
    this.release = created;
    this.published = false;
    return created;
  }

  /**
   * Uploads only what is missing, checks the draft, publishes, and returns the
   * download address of every asset as the API reports it. Gitea serves
   * attachments from per-asset addresses, so the manifest carries the URL that
   * was published rather than one built from a guessed path pattern.
   */
  async ensureAssets({ inventory, assets, apply, receipt }) {
    const { source, client } = this;
    if (this.release) {
      receipt.release = {
        id: this.release.id,
        tag: this.release.tag_name,
        url: this.release.html_url ?? null,
        draft: Boolean(this.release.draft),
      };
    }
    // An explicit base wins over the API's addresses, in a dry run and in a real
    // run alike; without one the addresses only exist once the release does.
    let assetUrls = source.assetBaseUrl
      ? new Map(assets.map((asset) => [asset.name, `${source.assetBaseUrl}/${encodeURIComponent(asset.name)}`]))
      : null;
    if (!apply) return { assetUrls };
    if (!this.release) throw new Error('no draft release was created');

    const stored = await client.listAssets(this.release.id);
    const byName = new Map(stored.map((asset) => [asset.name, asset]));
    const uploaded = [];
    const reused = [];
    for (const asset of assets) {
      const present = byName.get(asset.name);
      if (present) {
        if (present.size && present.size !== asset.size) {
          throw new Error(`asset ${asset.name} already exists with ${present.size} bytes, expected ${asset.size}`);
        }
        const hash = await client.storedAssetSha256(present);
        if (hash !== asset.sha256) {
          throw new Error(`asset ${asset.name} already exists with different content; a correction needs a new version`);
        }
        reused.push(asset.name);
        continue;
      }
      await client.uploadAsset(this.release.id, { name: asset.name, filePath: asset.path });
      uploaded.push(asset.name);
    }
    receipt.assets = { uploaded, reused };
    phase(receipt, 'gitea-assets', uploaded.length === 0 ? 'reused' : 'uploaded', { uploaded, reused });

    const complete = await client.listAssets(this.release.id);
    const storedByName = new Map(complete.map((asset) => [asset.name, asset]));
    for (const asset of assets) {
      const present = storedByName.get(asset.name);
      if (!present) throw new Error(`release ${this.release.id} is missing ${asset.name}`);
      if (present.size && present.size !== asset.size) {
        throw new Error(`release ${this.release.id} stores ${asset.name} with ${present.size} bytes, expected ${asset.size}`);
      }
    }
    phase(receipt, 'gitea-draft-complete', 'verified', { assets: assets.length });

    let publishedNow = false;
    if (!this.published) {
      this.release = await client.publishRelease(this.release.id);
      phase(receipt, 'gitea-published', 'published', { releaseId: this.release.id });
      this.published = true;
      publishedNow = true;
    } else {
      phase(receipt, 'gitea-published', 'reused', { releaseId: this.release.id });
    }
    receipt.release = { id: this.release.id, tag: this.release.tag_name, url: this.release.html_url ?? null, draft: false };
    if (!assetUrls) {
      assetUrls = assetUrlsFrom(
        this.release,
        await client.listAssets(this.release.id),
        source.gitea.server,
        assets.map((asset) => asset.name),
      );
    }
    return { assetUrls, publishedNow };
  }
}
