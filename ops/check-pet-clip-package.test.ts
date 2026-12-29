import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ZPET_PACKAGE_LIMITS } from '../src/suite/pet-suite-package-format';

const cli = fileURLToPath(new URL('./check-pet-clip-package.mjs', import.meta.url));
let work: string;

function run(args: string[], status = 0, env = process.env) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: work, encoding: 'utf8', env });
  expect(result.status, result.stderr || result.stdout).toBe(status);
  const output = JSON.parse(result.stdout);
  expect(output.ok).toBe(status === 0);
  return output;
}

describe('development clip package preflight', () => {
  beforeEach(() => { work = mkdtempSync(join(tmpdir(), 'zpet-clip-check-')); });
  afterEach(() => { rmSync(work, { recursive: true }); });

  it('checks both versions and never prints character text', () => {
    const v3 = run(['--fixture', '3']);
    expect(v3.report).toMatchObject({ version: 3, portraitCount: 3, clips: [] });
    const v4 = run(['--fixture', '4']);
    expect(v4.report).toMatchObject({ version: 4, frameCount: 56, pageCount: 11, pixelValidation: 'not-run' });
    expect(v4).not.toHaveProperty('manifest');
    expect(JSON.stringify(v4)).not.toContain('小橘');
  });

  it('writes only to a new directory and inspects local contents without replacing them', () => {
    const args = ['--fixture', '4', '--write-fixture', 'demo'];
    const { report } = run(args);
    expect(run(['demo']).report).toEqual(report);
    const manifest = join(work, 'demo', 'manifest.json');
    writeFileSync(manifest, '{');
    expect(run(args, 1).issue.code).toBe('EEXIST');
    expect(run(['demo'], 1).issue).toEqual({ code: 'invalid-json', path: 'manifest.json' });
    expect(readFileSync(manifest, 'utf8')).toBe('{');
    expect(run(['demo', '--write-fixture', 'bad'], 1).issue.code).toBe('usage');
  });

  it('refuses symlinks at the root and inside a package, and unexpected paths', () => {
    mkdirSync(join(work, 'other'));
    mkdirSync(join(work, 'demo'));
    symlinkSync(join(work, 'other'), join(work, 'demo', 'assets'), 'junction');
    expect(run(['demo/assets'], 1).issue.code).toBe('symlink');
    expect(run(['demo'], 1).issue).toEqual({ code: 'symlink', path: 'assets' });
    writeFileSync(join(work, 'other', 'video.mp4'), 'unrecognized');
    expect(run(['other'], 1).issue.code).toBe('invalid-path');
  });

  it('limits each file and all assets before reading any payloads', () => {
    const assets = join(work, 'assets');
    mkdirSync(assets);
    const page = join(assets, 'page.webp');
    writeFileSync(page, '');
    const { assetMaxBytes, totalAssetMaxBytes, manifestMaxBytes } = ZPET_PACKAGE_LIMITS;
    truncateSync(page, assetMaxBytes + 1);
    expect(run(['.'], 1).issue.code).toBe('asset-size');
    truncateSync(page, 1);
    const manifest = join(work, 'manifest.json');
    writeFileSync(manifest, '');
    truncateSync(manifest, manifestMaxBytes + 1);
    expect(run(['.'], 1).issue.code).toBe('manifest-size');
    truncateSync(manifest, 0);
    for (let i = 0; i < totalAssetMaxBytes / assetMaxBytes; i++) {
      const path = join(assets, i + '.webp');
      writeFileSync(path, '');
      truncateSync(path, assetMaxBytes);
    }
    expect(run(['.'], 1).issue.code).toBe('asset-budget');
  });

  it('fails explicitly if pixel validation was requested without dwebp', () => {
    expect(run(['--fixture', '4', '--pixels'], 1, { ...process.env, PATH: work }).issue.code).toBe('dwebp-unavailable');
  });

  it.skipIf(spawnSync('dwebp', ['-version']).status !== 0)('decodes the real sheets and detects painted padding', () => {
    const { report } = run(['--fixture', '4', '--write-fixture', 'demo', '--pixels']);
    expect(report.pixelValidation).toBe('passed');
    const root = join(work, 'demo');
    const file = join(root, 'manifest.json');
    const manifest = JSON.parse(readFileSync(file, 'utf8'));
    const first = manifest.assets['yawn-0'];
    const last = manifest.assets['yawn-8'];
    copyFileSync(join(root, first.path), join(root, last.path));
    last.size = first.size;
    writeFileSync(file, JSON.stringify(manifest));
    expect(run(['demo']).report.pixelValidation).toBe('not-run');
    expect(run(['demo', '--pixels'], 1).issue).toEqual({ code: 'nonempty-padding', path: last.path });
  });
});
