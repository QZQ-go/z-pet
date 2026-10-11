import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildManifests } from './generate-updater-manifests.mjs';

const roots = [];
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'zpet-release-manifest-'));
  roots.push(root);
  const artifacts = path.join(root, 'artifacts');
  mkdirSync(artifacts);
  writeFileSync(path.join(artifacts, 'z-pet_0.2.0_aarch64.app.tar.gz'), 'mac artifact');
  writeFileSync(path.join(artifacts, 'z-pet_0.2.0_aarch64.app.tar.gz.sig'), 'mac signature');
  writeFileSync(path.join(artifacts, 'z-pet_0.2.0_x64-setup.exe'), 'windows artifact');
  writeFileSync(path.join(artifacts, 'z-pet_0.2.0_x64-setup.exe.sig'), 'windows signature');
  return { root, artifacts };
}

describe('updater manifest release gate', () => {
  it('creates matching manifests for GitHub and Gitea from the same signed artifacts', () => {
    const { artifacts } = fixture();
    const result = buildManifests({
      version: '0.2.0',
      artifactDir: artifacts,
      githubBaseUrl: 'https://github.com/QZQ/z-pet/releases/download/v0.2.0',
      giteaBaseUrl: 'https://qzq.zone/gitea/QZQ/z-pet/releases/download/v0.2.0',
      outputDir: path.join(artifacts, 'out'),
    });
    expect(result.manifests.github.version).toBe(result.manifests.gitea.version);
    expect(result.manifests.github.pub_date).toBe(result.manifests.gitea.pub_date);
    expect(result.manifests.github.platforms['windows-x86_64'].signature)
      .toBe(result.manifests.gitea.platforms['windows-x86_64'].signature);
    expect(result.manifests.github.platforms['windows-x86_64'].url)
      .toContain('github.com/QZQ/z-pet/releases/download/v0.2.0/z-pet_0.2.0_x64-setup.exe');
    expect(result.checksums['z-pet_0.2.0_x64-setup.exe']).toMatch(/^[a-f0-9]{64}$/);
  });

  it('blocks a release if a platform signature is missing or an MSI is supplied', () => {
    const { artifacts } = fixture();
    rmSync(path.join(artifacts, 'z-pet_0.2.0_x64-setup.exe.sig'));
    expect(() => buildManifests({
      version: '0.2.0',
      artifactDir: artifacts,
      githubBaseUrl: 'https://github.com/QZQ/z-pet/releases/download/v0.2.0',
      giteaBaseUrl: 'https://qzq.zone/gitea/QZQ/z-pet/releases/download/v0.2.0',
      outputDir: path.join(artifacts, 'out'),
    })).toThrow(/missing updater signature/);

    writeFileSync(path.join(artifacts, 'z-pet_0.2.0_x64-setup.exe.sig'), 'windows signature');
    writeFileSync(path.join(artifacts, 'z-pet_0.2.0_x64-setup.msi'), 'forbidden MSI');
    expect(() => buildManifests({
      version: '0.2.0',
      artifactDir: artifacts,
      githubBaseUrl: 'https://github.com/QZQ/z-pet/releases/download/v0.2.0',
      giteaBaseUrl: 'https://qzq.zone/gitea/QZQ/z-pet/releases/download/v0.2.0',
      outputDir: path.join(artifacts, 'out'),
    })).toThrow(/MSI assets are not supported/);
  });

  it('requires TLS endpoints', () => {
    const { artifacts } = fixture();
    expect(() => buildManifests({
      version: '0.2.0',
      artifactDir: artifacts,
      githubBaseUrl: 'http://github.invalid/release',
      giteaBaseUrl: 'https://qzq.zone/release',
      outputDir: path.join(artifacts, 'out'),
    })).toThrow(/must use https/);
  });

  it('blocks a mixed-version artifact directory', () => {
    const { artifacts } = fixture();
    expect(() => buildManifests({
      version: '0.3.0',
      artifactDir: artifacts,
      githubBaseUrl: 'https://github.com/QZQ/z-pet/releases/download/v0.3.0',
      giteaBaseUrl: 'https://qzq.zone/gitea/QZQ/z-pet/releases/download/v0.3.0',
      outputDir: path.join(artifacts, 'out'),
    })).toThrow(/does not contain requested version/);
  });
});
