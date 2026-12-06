import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildManifests } from './generate-updater-manifests.mjs';

const roots = [];
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

function buildSignature(comment = 'timestamp:1') {
  const blob = Buffer.concat([Buffer.from('ED', 'latin1'), Buffer.alloc(8, 0), Buffer.alloc(64, 0)]);
  return Buffer.from([
    'untrusted comment: signature from z-pet test key',
    blob.toString('base64'),
    `trusted comment: ${comment}`,
    Buffer.alloc(64, 0).toString('base64'),
    '',
  ].join('\n'), 'utf8').toString('base64');
}

function fixture({ version = '0.2.0', macSignature = buildSignature() } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'zpet-release-manifest-'));
  roots.push(root);
  const artifacts = path.join(root, 'artifacts');
  mkdirSync(artifacts);
  writeFileSync(path.join(artifacts, `z-pet_${version}_aarch64.app.tar.gz`), 'mac artifact');
  writeFileSync(path.join(artifacts, `z-pet_${version}_aarch64.app.tar.gz.sig`), macSignature);
  writeFileSync(path.join(artifacts, `z-pet_${version}_x64-setup.exe`), 'windows artifact');
  writeFileSync(path.join(artifacts, `z-pet_${version}_x64-setup.exe.sig`), buildSignature());
  return { root, artifacts, version };
}

const GITEA = 'https://gitea.example.invalid/gitea/example-owner/z-pet-release-test/releases/download/v0.2.0';

describe('updater manifest release gate', () => {
  it('builds a single Gitea source without requiring GitHub', () => {
    const { artifacts } = fixture();
    const result = buildManifests({
      version: '0.2.0',
      artifactDir: artifacts,
      sources: [{ id: 'gitea', provider: 'gitea', assetBaseUrl: GITEA }],
    });
    expect(Object.keys(result.manifests)).toEqual(['gitea']);
    expect(result.manifests.gitea.platforms['darwin-aarch64'].url)
      .toBe(`${GITEA}/z-pet_0.2.0_aarch64.app.tar.gz`);
    expect(result.manifests.gitea.platforms['windows-x86_64'].url)
      .toBe(`${GITEA}/z-pet_0.2.0_x64-setup.exe`);
    expect(result.checksums['z-pet_0.2.0_x64-setup.exe']).toMatch(/^[a-f0-9]{64}$/);
  });

  it('files an oss source under v<version>, which is where the oss publisher puts it', () => {
    const { artifacts } = fixture();
    const base = 'https://example-releases.s3.cn-north-1.example.invalid';
    const result = buildManifests({
      version: '0.2.0',
      artifactDir: artifacts,
      sources: [{ id: 'oss', provider: 'oss', assetBaseUrl: `${base}/` }],
    });
    expect(result.manifests.oss.platforms['darwin-aarch64'].url).toBe(`${base}/v0.2.0/z-pet_0.2.0_aarch64.app.tar.gz`);
    expect(result.manifests.oss.platforms['windows-x86_64'].url).toBe(`${base}/v0.2.0/z-pet_0.2.0_x64-setup.exe`);
  });

  it('keeps the same signatures on every enabled source', () => {
    const { artifacts } = fixture();
    const result = buildManifests({
      version: '0.2.0',
      artifactDir: artifacts,
      sources: [
        { id: 'gitea', provider: 'gitea', assetBaseUrl: GITEA },
        { id: 'github', provider: 'github', assetBaseUrl: 'https://github.com/example-owner/z-pet/releases/download/v0.2.0' },
      ],
    });
    expect(result.manifests.gitea.version).toBe(result.manifests.github.version);
    expect(result.manifests.gitea.pub_date).toBe(result.manifests.github.pub_date);
    expect(result.manifests.gitea.platforms['windows-x86_64'].signature)
      .toBe(result.manifests.github.platforms['windows-x86_64'].signature);
    expect(result.manifests.github.platforms['windows-x86_64'].url)
      .toContain('github.com/example-owner/z-pet/releases/download/v0.2.0/z-pet_0.2.0_x64-setup.exe');
  });

  it('rejects an empty or duplicated source set and unnamed providers', () => {
    const { artifacts } = fixture();
    expect(() => buildManifests({ version: '0.2.0', artifactDir: artifacts, sources: [] }))
      .toThrow(/at least one source/);
    expect(() => buildManifests({
      version: '0.2.0',
      artifactDir: artifacts,
      sources: [
        { id: 'gitea', provider: 'gitea', assetBaseUrl: GITEA },
        { id: 'gitea', provider: 'gitea', assetBaseUrl: GITEA },
      ],
    })).toThrow(/duplicate source id/);
    expect(() => buildManifests({
      version: '0.2.0',
      artifactDir: artifacts,
      sources: [{ id: 'mirror', provider: 's3', assetBaseUrl: GITEA }],
    })).toThrow(/unsupported provider/);
  });

  it('blocks a release if a platform signature is missing or an MSI is supplied', () => {
    const { artifacts } = fixture();
    rmSync(path.join(artifacts, 'z-pet_0.2.0_x64-setup.exe.sig'));
    expect(() => buildManifests({
      version: '0.2.0',
      artifactDir: artifacts,
      sources: [{ id: 'gitea', provider: 'gitea', assetBaseUrl: GITEA }],
    })).toThrow(/missing updater signature/);

    writeFileSync(path.join(artifacts, 'z-pet_0.2.0_x64-setup.exe.sig'), buildSignature());
    writeFileSync(path.join(artifacts, 'z-pet_0.2.0_x64-setup.msi'), 'forbidden MSI');
    expect(() => buildManifests({
      version: '0.2.0',
      artifactDir: artifacts,
      sources: [{ id: 'gitea', provider: 'gitea', assetBaseUrl: GITEA }],
    })).toThrow(/MSI assets are not supported/);
  });

  it('requires TLS asset base URLs', () => {
    const { artifacts } = fixture();
    expect(() => buildManifests({
      version: '0.2.0',
      artifactDir: artifacts,
      sources: [
        { id: 'gitea', provider: 'gitea', assetBaseUrl: GITEA },
        { id: 'plain', provider: 'static', assetBaseUrl: 'http://qzz.invalid/release' },
      ],
    })).toThrow(/must use https/);
  });

  it('blocks a mixed-version artifact directory', () => {
    const { artifacts } = fixture();
    expect(() => buildManifests({
      version: '0.3.0',
      artifactDir: artifacts,
      sources: [{ id: 'gitea', provider: 'gitea', assetBaseUrl: GITEA }],
    })).toThrow(/carries version 0\.2\.0/);
  });

  it('keeps the stable channel free of prereleases and partial platform sets', () => {
    const { artifacts } = fixture({ version: '0.2.0-test.1' });
    expect(() => buildManifests({
      version: '0.2.0-test.1',
      artifactDir: artifacts,
      channel: 'stable',
      sources: [{ id: 'gitea', provider: 'gitea', assetBaseUrl: GITEA }],
    })).toThrow(/finished versions only/);

    const stable = fixture();
    expect(() => buildManifests({
      version: '0.2.0',
      artifactDir: stable.artifacts,
      channel: 'stable',
      allowPartialPlatforms: true,
      sources: [{ id: 'gitea', provider: 'gitea', assetBaseUrl: GITEA }],
    })).toThrow(/needs both platforms/);
  });

  it('writes one manifest directory per source', async () => {
    const { artifacts } = fixture();
    const outputDir = path.join(artifacts, 'out');
    const result = buildManifests({
      version: '0.2.0',
      artifactDir: artifacts,
      sources: [{ id: 'gitea', provider: 'gitea', assetBaseUrl: GITEA }],
    });
    const { writeManifests } = await import('./generate-updater-manifests.mjs');
    writeManifests(result, outputDir);
    const written = JSON.parse(readFileSync(path.join(outputDir, 'gitea', 'latest.json'), 'utf8'));
    expect(written.version).toBe('0.2.0');
    expect(readFileSync(path.join(outputDir, 'SHA256SUMS'), 'utf8')).toContain('z-pet_0.2.0_x64-setup.exe');
  });
});
