#!/usr/bin/env node

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createAnonymousReader, sha256Bytes } from './anonymous-reader.mjs';
import { GiteaError, GiteaReleaseSource } from './gitea-release.mjs';
import { verifyArchive } from './migrate-release-assets.mjs';
import { compareVersions } from './verify-updater-feed.mjs';

/**
 * Rebuilds the releases of an offline archive in a Gitea repository: each
 * release with its tag, name and notes, then every attachment under its
 * original name, each one read back and compared with the archived digest.
 *
 * This is the rollback path once the origin repository is gone, and the check
 * to run in a throwaway repository before it goes: an archive that cannot be
 * rebuilt from is not a backup. The repository must already exist, and creating
 * or deleting one stays a deliberate act outside this tool. The repository the
 * archive was taken from is refused unless the operator says otherwise.
 */

export function usage() {
  return [
    'Usage: node ops/release/rebuild-releases.mjs --archive <dir> --server <gitea-base>',
    '       --target <owner>/<repo> [options]',
    '',
    'Options:',
    '  --receipt <file>       receipt path (default local/release/receipts/)',
    '  --publish              publish each release after its files verify; without it the release stays a draft',
    '  --target-is-origin     allow rebuilding the repository the archive was taken from',
    '  --apply                create the missing releases and upload the missing files; without it the run only reads',
    '',
    'Writing needs a Gitea token in ZPET_GITEA_TOKEN with release rights on the target.',
  ].join('\n');
}

function parseTarget(value) {
  const match = /^([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)$/.exec(String(value ?? '').trim());
  if (!match) throw new Error('--target must be <owner>/<repo>');
  return { owner: match[1], repo: match[2] };
}

function parseArgs(argv) {
  const values = { flags: new Set() };
  const flags = new Set(['publish', 'target-is-origin', 'apply', 'help', 'h']);
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (!argument.startsWith('-')) throw new Error(`unexpected argument: ${argument}`);
    const key = argument.replace(/^-+/, '');
    if (flags.has(key)) {
      if (key === 'help' || key === 'h') {
        console.log(usage());
        process.exit(0);
      }
      values.flags.add(key);
      continue;
    }
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`missing value for --${key}`);
    values[key] = value;
    index += 1;
  }
  for (const key of ['archive', 'server', 'target']) {
    if (!values[key]) throw new Error(`missing required option --${key}`);
  }
  return values;
}

function phase(target, name, status, detail = null) {
  target.phases.push({ phase: name, status, at: new Date().toISOString(), detail });
}

const sameRepository = (origin, target) => origin?.server === target.server
  && origin.owner === target.owner && origin.repo === target.repo;

export async function rebuildReleases({
  archiveDir,
  target,
  options = { flags: new Set() },
  client,
  reader = createAnonymousReader(),
  log = console.log,
  receiptRoot = 'local/release/receipts',
}) {
  const flags = options.flags;
  const apply = flags.has('apply');
  const publish = flags.has('publish');
  const place = `${target.server}/${target.owner}/${target.repo}`;
  if (!client) throw new GiteaError('gitea-config', 'rebuilding needs a Gitea client');
  if ((apply || publish) && !client.authenticated) {
    throw new GiteaError('gitea-auth', `--apply needs a Gitea token in ${client.tokenEnv}`);
  }
  // Only an intact archive of a finished migration is rebuilt from.
  const verification = verifyArchive(archiveDir);
  if (!verification.ok) {
    throw new Error(`the archive under ${verification.root} is not intact: ${verification.problems.join('; ') || 'it records no completed migration'}`);
  }
  const root = verification.root;
  const document = JSON.parse(readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  if (!flags.has('target-is-origin') && sameRepository(document.origin, target)) {
    throw new Error(`${place} is the repository this archive was taken from; pass --target-is-origin to rebuild it on purpose`);
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const receipt = {
    archive: path.relative(process.cwd(), root),
    target: { server: target.server, owner: target.owner, repo: target.repo },
    apply,
    publish,
    status: 'planned',
    releases: [],
  };
  const receiptFile = options.receipt ? path.resolve(options.receipt) : path.resolve(receiptRoot, `rebuild-${stamp}.json`);
  // Oldest first, so that the newest release is the one published last.
  const releases = [...document.releases].sort((left, right) => compareVersions(left.version, right.version));
  try {
    for (const release of releases) {
      const record = { version: release.version, tag: release.tag, assets: [], phases: [] };
      receipt.releases.push(record);
      const metadata = JSON.parse(readFileSync(path.join(root, release.metadata), 'utf8'));
      let working = await client.releaseByTag(release.tag);
      if (!working) {
        if (apply) {
          working = await client.createDraft({
            tag: release.tag,
            targetCommitish: metadata.target_commitish ?? undefined,
            name: metadata.name,
            body: metadata.body,
            prerelease: false,
          });
        }
        phase(record, 'release', apply ? 'created' : 'planned', { name: metadata.name });
      } else {
        phase(record, 'release', 'existing', { draft: Boolean(working.draft) });
      }
      const stored = working ? await client.listAssets(working.id) : [];
      // Everything already there is checked before anything is written: a file that is not the archived file stops the rebuild.
      const present = new Map();
      for (const asset of release.assets) {
        const existing = stored.find((item) => item.name === asset.name);
        if (!existing) continue;
        const sha256 = await client.storedAssetSha256(existing);
        if (sha256 !== asset.sha256) {
          throw new Error(`${asset.name} on ${release.tag} in ${place} holds other bytes than the archive; a rebuilt release is never patched in place`);
        }
        present.set(asset.name, sha256);
      }
      for (const asset of release.assets) {
        if (present.has(asset.name)) {
          record.assets.push({ name: asset.name, status: 'reused', sha256: present.get(asset.name) });
        } else if (apply) {
          await client.uploadAsset(working.id, { name: asset.name, filePath: path.join(root, release.tag, asset.name) });
          record.assets.push({ name: asset.name, status: 'uploaded' });
        } else {
          record.assets.push({ name: asset.name, status: 'planned' });
        }
      }
      if (working && apply) {
        // Whatever the repository holds for this release now, each file is the archived file.
        const live = await client.listAssets(working.id);
        for (const item of record.assets) {
          const archived = release.assets.find((asset) => asset.name === item.name);
          const storedAsset = live.find((asset) => asset.name === item.name);
          const sha256 = storedAsset ? await client.storedAssetSha256(storedAsset) : null;
          if (sha256 !== archived.sha256) {
            throw new Error(`${item.name} on ${release.tag} does not hash to the archived digest after the rebuild`);
          }
          item.sha256 = sha256;
        }
        phase(record, 'assets', 'verified', { count: record.assets.length });
        log(`${release.tag}: ${record.assets.length} files on ${place} are the archived bytes`);
      }
      if (publish && working) {
        if (working.draft) working = await client.publishRelease(working.id);
        const live = await client.listAssets(working.id);
        for (const asset of release.assets) {
          const storedAsset = live.find((item) => item.name === asset.name);
          const { bytes } = await reader.download(storedAsset.browser_download_url);
          if (sha256Bytes(bytes) !== asset.sha256) {
            throw new Error(`an anonymous download of ${asset.name} on ${release.tag} does not match the archive`);
          }
        }
        phase(record, 'anonymous-assets', 'verified', { count: release.assets.length });
      }
      record.complete = apply && (!publish || record.phases.some((item) => item.phase === 'anonymous-assets'));
    }
    const rebuilt = receipt.releases.every((item) => item.complete);
    receipt.status = apply ? (rebuilt ? 'complete' : 'partial') : 'planned';
  } catch (error) {
    receipt.status = 'blocked';
    receipt.blocked = {
      release: receipt.releases.at(-1)?.tag ?? null,
      code: typeof error?.code === 'string' ? error.code : null,
      reason: error instanceof Error ? error.message : String(error),
    };
    throw error;
  } finally {
    receipt.completedAt = new Date().toISOString();
    receipt.complete = receipt.status === 'complete';
    mkdirSync(path.dirname(receiptFile), { recursive: true });
    writeFileSync(receiptFile, `${JSON.stringify(receipt, null, 2)}\n`);
    receipt.receiptPath = path.relative(process.cwd(), receiptFile);
  }
  return receipt;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const client = new GiteaReleaseSource({
    server: options.server.replace(/\/$/, ''),
    ...parseTarget(options.target),
    token: process.env.ZPET_GITEA_TOKEN ?? null,
    tokenEnv: 'ZPET_GITEA_TOKEN',
  });
  const receipt = await rebuildReleases({ archiveDir: options.archive, target: { server: client.server, owner: client.owner, repo: client.repo }, options, client });
  console.log('');
  for (const release of receipt.releases) {
    console.log(`  ${release.tag}`);
    for (const item of release.phases) console.log(`    ${item.phase.padEnd(22)} ${item.status}`);
    for (const asset of release.assets) console.log(`    ${asset.status.padEnd(22)} ${asset.name}`);
  }
  console.log(`receipt ${receipt.receiptPath}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    const code = typeof error?.code === 'string' ? ` (${error.code})` : '';
    console.error(`release rebuild blocked${code}: ${error instanceof Error ? error.message : String(error)}`);
    console.error(usage());
    process.exitCode = 1;
  });
}
