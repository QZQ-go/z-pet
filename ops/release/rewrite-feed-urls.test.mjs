import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  RewriteRefused,
  buildRemoteRewriteScript,
  rewriteManifest,
} from './publish-update-channel.mjs';
import {
  OSS_BASE_URL,
  OSS_SOURCE,
  artifactSet,
  ephemeralSigner,
  planFor,
  writeUpdaterConfig,
} from './release-test-kit.mjs';
import { planRewrite, runRewrite } from './rewrite-feed-urls.mjs';

const roots = [];
const signer = ephemeralSigner();
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

function tempDir(prefix) {
  const root = mkdtempSync(path.join(tmpdir(), prefix));
  roots.push(root);
  return root;
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const VERSION = '0.2.2';
const GITEA = 'https://gitea.example.invalid/gitea/QZQ/z-pet-releases/releases/download';
const FEED = OSS_SOURCE.feed.url;
const phaseList = (receipt) => receipt.phases.map((item) => `${item.phase}:${item.status}`);

/**
 * A live feed that serves a Gitea release, the same packages already stored on
 * the OSS source, and a reader that serves both the way an anonymous client
 * sees them.
 */
function setUp({ signingKey = signer, stored = null } = {}) {
  const artifactDir = artifactSet({ signer: signingKey, version: VERSION });
  roots.push(artifactDir);
  const names = {
    'darwin-aarch64': `z-pet_${VERSION}_aarch64.app.tar.gz`,
    'windows-x86_64': `z-pet_${VERSION}_x64-setup.exe`,
  };
  const packages = Object.fromEntries(Object.entries(names).map(([platform, name]) => [platform, readFileSync(path.join(artifactDir, name))]));
  const liveManifest = {
    version: VERSION,
    notes: `## z-pet ${VERSION}\n\n- notes stay as they are`,
    pub_date: '2026-11-20T08:00:00.000Z',
    platforms: Object.fromEntries(Object.entries(names).map(([platform, name]) => [platform, {
      signature: readFileSync(path.join(artifactDir, `${name}.sig`), 'utf8').trim(),
      url: `${GITEA}/v${VERSION}/${name}`,
    }])),
  };
  const liveBytes = Buffer.from(`${JSON.stringify(liveManifest, null, 2)}\n`);
  const served = new Map([[FEED, liveBytes]]);
  for (const [platform, name] of Object.entries(names)) {
    served.set(`${GITEA}/v${VERSION}/${name}`, packages[platform]);
    served.set(`${OSS_BASE_URL}/v${VERSION}/${name}`, stored?.[platform] ?? packages[platform]);
  }
  const calls = { downloads: [], remote: [] };
  const reader = {
    async download(url) {
      calls.downloads.push(url);
      if (!served.has(url)) throw new Error(`anonymous 404 for ${url}`);
      return { bytes: served.get(url), contentType: 'application/octet-stream' };
    },
  };
  const work = tempDir('z-pet-rewrite-');
  const config = writeUpdaterConfig(path.join(work, 'tauri.conf.json'), signer.pubkey);
  const plan = planFor(artifactDir, { sources: [OSS_SOURCE], task: 'ZP-2026-0190' });
  const options = (extra = {}) => ({
    flags: new Set(),
    'updater-config': config,
    'expect-manifest-sha256': sha256(liveBytes),
    receipt: path.join(work, 'receipt.json'),
    ...extra,
  });
  /** Stands in for the remote half: `replace` makes the network serve the staged file. */
  const remote = (behaviour = 'replace') => async (request) => {
    calls.remote.push(request);
    if (behaviour === 'refuse') {
      throw new RewriteRefused(`the live manifest is not the one this rewrite was prepared against (sha256 ${'a'.repeat(64)})`);
    }
    if (behaviour === 'replace') served.set(FEED, readFileSync(request.manifestFile));
    return { replaced: behaviour === 'replace', alreadyRewritten: behaviour === 'report-rewritten' };
  };
  return { artifactDir, names, liveManifest, liveBytes, served, calls, reader, work, plan, options, remote };
}

function rewrite(setup, { options = setup.options(), remote = setup.remote(), plan = setup.plan } = {}) {
  return runRewrite({
    plan,
    options,
    reader: setup.reader,
    remote,
    stagingRoot: path.join(setup.work, 'staging'),
    log: () => {},
  });
}

describe('rewrite planning', () => {
  it('moves each platform to the same file under its version on the oss source and changes nothing else', () => {
    const setup = setUp();
    const source = setup.plan.enabledSources[0];
    const { next, moves } = planRewrite({ manifest: setup.liveManifest, source });
    expect(moves.map((move) => [move.platform, move.oldUrl, move.newUrl])).toEqual([
      ['darwin-aarch64', `${GITEA}/v0.2.2/z-pet_0.2.2_aarch64.app.tar.gz`, `${OSS_BASE_URL}/v0.2.2/z-pet_0.2.2_aarch64.app.tar.gz`],
      ['windows-x86_64', `${GITEA}/v0.2.2/z-pet_0.2.2_x64-setup.exe`, `${OSS_BASE_URL}/v0.2.2/z-pet_0.2.2_x64-setup.exe`],
    ]);
    const withoutUrls = (document) => {
      const copy = structuredClone(document);
      for (const entry of Object.values(copy.platforms)) delete entry.url;
      return copy;
    };
    expect(withoutUrls(next)).toEqual(withoutUrls(setup.liveManifest));
    expect(setup.liveManifest.platforms['darwin-aarch64'].url).toBe(`${GITEA}/v0.2.2/z-pet_0.2.2_aarch64.app.tar.gz`);
  });

  it('refuses an address that names no release file, a shared package and an empty platform list', () => {
    const setup = setUp();
    const source = setup.plan.enabledSources[0];
    const attachment = structuredClone(setup.liveManifest);
    attachment.platforms['darwin-aarch64'].url = 'https://gitea.example.invalid/gitea/attachments/3f79bb7b-5345-4d20-9f2f-6a1b2c3d4e5f';
    expect(() => planRewrite({ manifest: attachment, source })).toThrow(/darwin-aarch64 address does not name a release file/);
    const shared = structuredClone(setup.liveManifest);
    shared.platforms['windows-x86_64'].url = shared.platforms['darwin-aarch64'].url;
    expect(() => planRewrite({ manifest: shared, source })).toThrow(/more than one platform at z-pet_0\.2\.2_aarch64\.app\.tar\.gz/);
    expect(() => planRewrite({ manifest: { version: VERSION, platforms: {} }, source })).toThrow(/lists no platforms/);
  });
});

describe('remote rewrite script', () => {
  const OLD = 'a'.repeat(64);
  const NEW = 'b'.repeat(64);
  const base = { remoteDir: '/srv/example-updates/stable', token: 'c'.repeat(32), version: VERSION, expectedOldManifestHash: OLD, manifestHash: NEW };
  const script = (extra = {}) => buildRemoteRewriteScript({
    ...base,
    remoteStage: `${base.remoteDir}/.z-pet-publish-${base.token}`,
    ...extra,
  });

  it('takes the publication lock, then insists on the exact live manifest before anything moves', () => {
    const text = script();
    const at = (needle) => text.indexOf(needle);
    expect(at('flock -x 9')).toBeGreaterThan(at('exec 9>"$live/.publish.lock"'));
    expect(at('flock -x 9')).toBeLessThan(at('current_hash='));
    expect(text).toContain(`[ "$current_hash" != '${OLD}' ]`);
    expect(at('[ "$current_version" != \'0.2.2\' ]')).toBeLessThan(at('mv -f -- "$manifest_temp" "$live/latest.json"'));
    expect(text).toContain(`[ "$current_hash" = '${NEW}' ]`);
    expect(text.match(/mv -f/g)).toHaveLength(1);
  });

  it('refuses a rewrite that would not change the manifest, or that carries no digest', () => {
    expect(() => script({ manifestHash: OLD })).toThrow(/must differ from the live one/);
    expect(() => script({ expectedOldManifestHash: 'ABC' })).toThrow(/expected old manifest hash must be a SHA-256 digest/);
    expect(() => script({ remoteStage: '/srv/elsewhere' })).toThrow(/does not match this transaction/);
  });
});

describe('rewriteManifest', () => {
  const OLD = 'a'.repeat(64);
  /** Records every ssh/scp call; the second ssh call runs the rewrite script. */
  function fakeSsh(scriptStep) {
    const calls = [];
    const run = (command, args, options) => {
      calls.push({ command, args, input: options.input ?? null });
      if (command === 'scp') return undefined;
      return calls.filter((call) => call.command === 'ssh').length === 2 ? scriptStep() : '';
    };
    return { calls, run };
  }
  const request = (run) => ({
    manifestFile: path.join(work(), 'latest.json'),
    ssh: 'release-host',
    remoteDir: '/srv/example-updates/stable',
    version: VERSION,
    expectedOldManifestHash: OLD,
    run,
  });
  function work() {
    const dir = tempDir('z-pet-rewrite-remote-');
    writeFileSync(path.join(dir, 'latest.json'), `{"version":"${VERSION}"}\n`);
    return dir;
  }
  const attempt = async (input) => {
    try {
      return { result: await rewriteManifest(input) };
    } catch (error) {
      return { error };
    }
  };

  it('stages the manifest, sends the staged hash together with the baseline, and reports the replacement', async () => {
    const ssh = fakeSsh(() => 'rewritten 0.2.2\n');
    const input = request(ssh.run);
    const { result } = await attempt(input);
    expect(result).toEqual({ replaced: true, alreadyRewritten: false });
    expect(ssh.calls.map((call) => call.command)).toEqual(['ssh', 'scp', 'ssh']);
    expect(ssh.calls[0].input).toContain('mkdir -m 700');
    expect(ssh.calls[1].args[0]).toBe(input.manifestFile);
    expect(ssh.calls[2].input).toContain(sha256(readFileSync(input.manifestFile)));
    expect(ssh.calls[2].input).toContain(OLD);
  });

  it('recognises a feed an earlier run already rewrote and replaces nothing', async () => {
    const ssh = fakeSsh(() => 'already-rewritten 0.2.2\n');
    const { result } = await attempt(request(ssh.run));
    expect(result).toEqual({ replaced: false, alreadyRewritten: true });
    expect(ssh.calls).toHaveLength(3);
  });

  it('makes no host call for a transaction that cannot be right', async () => {
    const ssh = fakeSsh(() => 'rewritten 0.2.2\n');
    const input = request(ssh.run);
    const { error } = await attempt({ ...input, expectedOldManifestHash: sha256(readFileSync(input.manifestFile)) });
    expect(error.message).toMatch(/must differ from the live one/);
    expect(ssh.calls).toEqual([]);
  });

  it('carries the remote reason when the host refuses, and removes its staging directory', async () => {
    const reason = `the live manifest is not the one this rewrite was prepared against (sha256 ${'d'.repeat(64)})`;
    const ssh = fakeSsh(() => {
      throw Object.assign(new Error('Command failed: ssh'), { status: 1, stderr: `Warning:Permanently added...\n${reason}\n` });
    });
    const { error } = await attempt(request(ssh.run));
    expect(error).toBeInstanceOf(RewriteRefused);
    expect(error.reason).toBe(reason);
    expect(error.message).toBe(`the live feed was left untouched: ${reason}`);
    expect(ssh.calls.at(-1).input).toMatch(/rm -rf/);
  });

  it('reports a transport failure that left no reason as a transfer failure', async () => {
    const ssh = fakeSsh(() => {
      throw Object.assign(new Error('ssh: connect to host'), { status: 255 });
    });
    const { error } = await attempt(request(ssh.run));
    expect(error).not.toBeInstanceOf(RewriteRefused);
    expect(error.message).toBe('secure manifest transfer failed (exit 255)');
  });
});

describe('feed rewrite', () => {
  it('plans without touching the host: the staged manifest differs from the live one only in its package URLs', async () => {
    const setup = setUp();
    const receipt = await rewrite(setup);
    expect(setup.calls.remote).toEqual([]);
    expect(receipt.status).toBe('planned');
    expect(phaseList(receipt)).toEqual(['live-baseline:verified', 'package-equality:verified', 'feed-rewritten:planned']);
    const before = setup.liveBytes.toString('utf8').split('\n');
    const after = readFileSync(receipt.manifest, 'utf8').split('\n');
    expect(after).toHaveLength(before.length);
    expect(after.filter((line, index) => line !== before[index])).toEqual([
      `      "url": "${OSS_BASE_URL}/v0.2.2/z-pet_0.2.2_aarch64.app.tar.gz"`,
      `      "url": "${OSS_BASE_URL}/v0.2.2/z-pet_0.2.2_x64-setup.exe"`,
    ]);
    expect(receipt.oldManifestSha256).toBe(sha256(setup.liveBytes));
    expect(receipt.newManifestSha256).toBe(sha256(readFileSync(receipt.manifest)));
    expect(setup.served.get(FEED)).toBe(setup.liveBytes);
  });

  it('replaces the live feed against the exact baseline and reads the replacement back', async () => {
    const setup = setUp();
    const receipt = await rewrite(setup, {
      options: setup.options({ flags: new Set(['apply']) }),
      remote: setup.remote('replace'),
    });
    expect(receipt.status).toBe('rewritten');
    expect(phaseList(receipt)).toEqual([
      'live-baseline:verified',
      'package-equality:verified',
      'feed-rewritten:rewritten',
      'anonymous-feed:verified',
    ]);
    expect(setup.calls.remote).toHaveLength(1);
    expect(setup.calls.remote[0]).toMatchObject({
      ssh: 'release-host',
      remoteDir: '/srv/example-updates/stable',
      version: VERSION,
      expectedOldManifestHash: sha256(setup.liveBytes),
    });
    expect(setup.served.get(FEED).toString('utf8')).toBe(readFileSync(receipt.manifest, 'utf8'));
    expect(receipt.task).toBe('ZP-2026-0190');
    expect(receipt.packages.map((item) => `${item.platform}:${item.sha256}`)).toEqual([
      `darwin-aarch64:${sha256(readFileSync(path.join(setup.artifactDir, setup.names['darwin-aarch64'])))}`,
      `windows-x86_64:${sha256(readFileSync(path.join(setup.artifactDir, setup.names['windows-x86_64'])))}`,
    ]);
    expect(JSON.parse(readFileSync(setup.work + '/receipt.json', 'utf8')).status).toBe('rewritten');
  });

  it('recognises a feed an earlier run already rewrote', async () => {
    const setup = setUp();
    // The host reports that the live manifest already is the rewritten one: an earlier
    // run replaced it and stopped before it could read the feed back.
    const remote = async (request) => {
      setup.calls.remote.push(request);
      setup.served.set(FEED, readFileSync(request.manifestFile));
      return { replaced: false, alreadyRewritten: true };
    };
    const receipt = await rewrite(setup, { options: setup.options({ flags: new Set(['apply']) }), remote });
    expect(receipt.status).toBe('already-rewritten');
    expect(phaseList(receipt)).toEqual([
      'live-baseline:verified',
      'package-equality:verified',
      'feed-rewritten:already-rewritten',
      'anonymous-feed:verified',
    ]);
  });

  it('stops before any host call when the live manifest is not the one the operator prepared against', async () => {
    const setup = setUp();
    const options = setup.options({ 'expect-manifest-sha256': 'e'.repeat(64) });
    await expect(rewrite(setup, { options })).rejects.toThrow(/hashes to [0-9a-f]{64}, not the expected e{64}/);
    expect(setup.calls.remote).toEqual([]);
    const receipt = JSON.parse(readFileSync(options.receipt, 'utf8'));
    expect(receipt.status).toBe('refused');
    expect(phaseList(receipt)).toEqual(['live-baseline:refused']);
  });

  it('stops when the live feed announces another version than the plan', async () => {
    const setup = setUp();
    const plan = planFor(setup.artifactDir, { version: '0.2.3', sources: [OSS_SOURCE] });
    await expect(rewrite(setup, { plan })).rejects.toThrow(/announces 0\.2\.2; this rewrite is prepared for 0\.2\.3/);
    expect(setup.calls.remote).toEqual([]);
  });

  it('stops when the new address serves other bytes than the live feed', async () => {
    const setup = setUp({ stored: { 'windows-x86_64': Buffer.from('another build') } });
    await expect(rewrite(setup)).rejects.toThrow(
      /z-pet_0\.2\.2_x64-setup\.exe at https:\/\/z-pet-releases\.s3\.cn-north-1\.jdcloud-oss\.com\/v0\.2\.2\/z-pet_0\.2\.2_x64-setup\.exe hashes to [0-9a-f]{64}, while the live feed serves [0-9a-f]{64}/,
    );
    expect(setup.calls.remote).toEqual([]);
    const receipt = JSON.parse(readFileSync(setup.options().receipt, 'utf8'));
    expect(receipt.status).toBe('refused');
    expect(phaseList(receipt)).toEqual(['live-baseline:verified', 'package-equality:refused']);
  });

  it('stops when the package at the new address does not verify against the updater key', async () => {
    const setup = setUp({ signingKey: ephemeralSigner() });
    await expect(rewrite(setup)).rejects.toThrow(/does not verify against the updater key/);
    expect(setup.calls.remote).toEqual([]);
  });

  it('records a refusal from the host and leaves the receipt saying so', async () => {
    const setup = setUp();
    await expect(rewrite(setup, {
      options: setup.options({ flags: new Set(['apply']) }),
      remote: setup.remote('refuse'),
    })).rejects.toThrow(/the live feed was left untouched/);
    expect(setup.served.get(FEED)).toBe(setup.liveBytes);
    const receipt = JSON.parse(readFileSync(setup.options().receipt, 'utf8'));
    expect(receipt.status).toBe('refused');
    expect(receipt.reason).toMatch(/not the one this rewrite was prepared against/);
    expect(phaseList(receipt).at(-1)).toBe('feed-rewritten:refused');
  });

  it('reports a replaced manifest the public network does not serve back', async () => {
    const setup = setUp();
    // The host says the feed was replaced, but the network still hands out the old bytes.
    const remote = async (request) => {
      setup.calls.remote.push(request);
      return { replaced: true, alreadyRewritten: false };
    };
    await expect(rewrite(setup, { options: setup.options({ flags: new Set(['apply']) }), remote })).rejects.toThrow(/does not serve the rewritten manifest/);
    const receipt = JSON.parse(readFileSync(setup.options().receipt, 'utf8'));
    expect(receipt.status).toBe('readback-mismatch');
    expect(phaseList(receipt).at(-1)).toBe('anonymous-feed:mismatch');
    expect(receipt.phases.at(-1).detail.sha256).toBe(sha256(setup.liveBytes));
  });

  it('needs an enabled oss source to know where the packages move', async () => {
    const setup = setUp();
    const plan = planFor(setup.artifactDir);
    await expect(rewrite(setup, { plan })).rejects.toThrow(/needs an enabled oss source/);
    expect(setup.calls.remote).toEqual([]);
  });

  it('finds nothing to do when the feed already points at the source, and makes no host call', async () => {
    const setup = setUp();
    const source = setup.plan.enabledSources[0];
    const { next } = planRewrite({ manifest: setup.liveManifest, source });
    const liveBytes = Buffer.from(`${JSON.stringify(next, null, 2)}\n`);
    setup.served.set(FEED, liveBytes);
    const receipt = await rewrite(setup, {
      options: setup.options({ flags: new Set(['apply']), 'expect-manifest-sha256': sha256(liveBytes) }),
    });
    expect(receipt.status).toBe('already-rewritten');
    expect(phaseList(receipt)).toEqual(['live-baseline:verified', 'package-equality:verified', 'feed-rewritten:already-rewritten']);
    expect(setup.calls.remote).toEqual([]);
  });
});
