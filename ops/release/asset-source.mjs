import { GiteaReleaseSource } from './gitea-release.mjs';
import { GiteaAssetSource } from './gitea-asset-source.mjs';
import { createAnonymousReader } from './anonymous-reader.mjs';
import { OssAssetSource } from './oss-release.mjs';
import { createOssStore } from './oss-store.mjs';

/**
 * What `publish-release.mjs` needs from wherever a release's bytes live. The
 * orchestration is the same for every provider, so a provider only supplies:
 *
 *   authenticated           whether an `--apply` run has its credentials
 *   requireCredentials()    the refusal when it does not
 *   reader                  `{ download(url), json(url) }` for anonymous readback
 *   preflight()             a read-only look at what is already public
 *   planVersion()           what a dry run would create, without any network
 *   ensureVersion()         the version's container: a Gitea release, or the
 *                          `v<version>` prefix of an OSS bucket
 *   ensureAssets()          upload or reuse every asset, then return their
 *                          public addresses as `{ assetUrls }`
 *   publishDownloadIndex()  optional; the human-facing index, before the feed
 */

export function createAssetSource({
  source,
  plan,
  env = process.env,
  clientFactory = null,
  storeFactory = null,
  readerFactory = null,
}) {
  if (source.provider === 'gitea') {
    const client = clientFactory
      ? clientFactory(source)
      : new GiteaReleaseSource({
        server: source.gitea.server,
        owner: source.gitea.owner,
        repo: source.gitea.repo,
        token: env[source.gitea.tokenEnv] ?? null,
        tokenEnv: source.gitea.tokenEnv,
      });
    return new GiteaAssetSource({ source, plan, client });
  }
  if (source.provider === 'oss') {
    return new OssAssetSource({
      source,
      store: storeFactory ? storeFactory(source) : createOssStore({ source, env }),
      reader: readerFactory ? readerFactory(source) : createAnonymousReader(),
    });
  }
  throw new Error(`no asset source implements provider ${source.provider}`);
}
