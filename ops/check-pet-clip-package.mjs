#!/usr/bin/env node
// Development preflight only. No package installation or profile access.
import { execFileSync } from 'node:child_process';
import {
  closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync, writeFileSync,
} from 'node:fs';
import { opendir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { buildSync } from 'esbuild';

const usage = 'node ops/check-pet-clip-package.mjs (<directory> | --fixture 3|4 [--write-fixture <new-directory>]) [--pixels]';

// Same in-memory loading strategy as load-zpet-import-api.mjs.
const build = buildSync({
  stdin: {
    resolveDir: import.meta.dirname,
    contents: `
      export { validatePetSuiteClipPackage, PET_CLIP_PACKAGE_LIMITS } from '../src/suite/pet-suite-clip-package';
      export { createPetSuiteClipPackageFixture } from '../src/suite/pet-suite-clip-package-fixture';
      export { ZPET_PACKAGE_LIMITS } from '../src/suite/pet-suite-package-format';
      export { isSafePackageSourceEntryPath } from '../src/suite/pet-suite-package-source';
    `,
  },
  bundle: true, platform: 'node', format: 'esm', write: false,
  loader: { '.webp': 'empty', '.png': 'empty', '.jpg': 'empty', '.jpeg': 'empty' },
});
const {
  validatePetSuiteClipPackage, createPetSuiteClipPackageFixture, isSafePackageSourceEntryPath,
  ZPET_PACKAGE_LIMITS: limits, PET_CLIP_PACKAGE_LIMITS: clipLimits,
} = await import('data:text/javascript;base64,' + Buffer.from(build.outputFiles[0].contents).toString('base64'));

function fail(code, path) {
  throw Object.assign(new Error(code), { code, path });
}

function checkDirectory(path) {
  const info = lstatSync(path);
  if (info.isSymbolicLink()) fail('symlink', path);
  if (!info.isDirectory()) fail('not-directory', path);
}

async function readDirectory(root) {
  checkDirectory(root);
  const files = [];
  let assets = 0, assetBytes = 0, total = 0;

  async function scan(prefix) {
    for await (const entry of await opendir(join(root, prefix))) {
      const path = prefix + entry.name;
      if (!isSafePackageSourceEntryPath(path)) fail('invalid-path', path);
      const info = lstatSync(join(root, path));
      if (info.isSymbolicLink()) fail('symlink', path);
      if (info.isDirectory()) {
        if (path !== 'thumbnails' && path !== 'assets' && !/^assets\/[A-Za-z0-9._~/-]+$/u.test(path)) fail('invalid-path', path);
        await scan(path + '/');
        continue;
      }
      if (!info.isFile()) fail('not-file', path);
      if (path === 'manifest.json' && info.size > limits.manifestMaxBytes) fail('manifest-size', path);
      if (info.size > limits.assetMaxBytes) fail('asset-size', path);
      if (path !== 'manifest.json' && path !== 'thumbnails/preview.webp') {
        if (!/^assets\/[A-Za-z0-9][A-Za-z0-9._~/-]*\.(?:png|webp)$/iu.test(path)) fail('invalid-path', path);
        if (++assets > limits.assetMaxCount) fail('too-many-assets', path);
        assetBytes += info.size;
        if (assetBytes > limits.totalAssetMaxBytes) fail('asset-budget', path);
      }
      total += info.size;
      if (total > limits.archiveMaxBytes) fail('archive-budget', path);
      files.push({ path, info });
    }
  }

  // Check the full budget first. Bound each read even if a file grows after the scan.
  await scan('');
  const entries = Object.create(null);
  for (const { path, info } of files) {
    const fd = openSync(join(root, path), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const current = fstatSync(fd);
      if (!current.isFile() || current.dev !== info.dev || current.ino !== info.ino || current.size !== info.size) {
        fail('source-changed', path);
      }
      const bytes = Buffer.alloc(info.size);
      if (readSync(fd, bytes) !== info.size) fail('source-changed', path);
      entries[path] = bytes;
    } finally {
      closeSync(fd);
    }
  }
  return entries;
}

function writeFixture(root, entries) {
  checkDirectory(dirname(root));
  mkdirSync(root); // Exclusive creation, including when the destination is an empty directory.
  for (const [path, bytes] of Object.entries(entries)) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes, { flag: 'wx' });
  }
}

async function decodePage(bytes) {
  const pam = execFileSync('dwebp', ['-quiet', '-pam', '-o', '-', '--', '-'], {
    input: bytes, stdio: 'pipe', windowsHide: true, timeout: 15000, maxBuffer: clipLimits.peakDecodedPageBytes + 128,
  });
  const header = /^P7\r?\nWIDTH (\d+)\r?\nHEIGHT (\d+)\r?\nDEPTH 4\r?\nMAXVAL 255\r?\nTUPLTYPE RGB_ALPHA\r?\nENDHDR\r?\n/u
    .exec(pam.toString('latin1', 0, 128));
  if (!header) throw new Error('Invalid dwebp PAM output');
  return { width: Number(header[1]), height: Number(header[2]), rgba: pam.subarray(header[0].length) };
}

async function main() {
  const { positionals, values: { fixture, 'write-fixture': output, pixels, help } } = parseArgs({
    allowPositionals: true,
    options: {
      fixture: { type: 'string' }, 'write-fixture': { type: 'string' },
      pixels: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    },
  });
  if (help) return { ok: true, usage };
  if (fixture === undefined) {
    if (positionals.length !== 1 || !positionals[0] || output !== undefined) fail('usage', usage);
  } else if (positionals.length || !['3', '4'].includes(fixture) || output === '') {
    fail('usage', usage);
  }
  if (pixels) {
    try {
      execFileSync('dwebp', ['-version'], { stdio: 'ignore', windowsHide: true, timeout: 5000 });
    } catch {
      fail('dwebp-unavailable', 'dwebp');
    }
  }
  const entries = fixture ? createPetSuiteClipPackageFixture(Number(fixture)) : await readDirectory(resolve(positionals[0]));
  const result = await validatePetSuiteClipPackage(entries, pixels ? decodePage : undefined);
  if (!result.ok) return result;
  if (output) writeFixture(resolve(output), entries);
  return { ok: true, report: result.report, ...(output ? { writtenDirectory: resolve(output) } : {}) };
}

const result = await main().catch((error) => ({
  ok: false, issue: { code: error.code ?? 'check-failed', path: error.path ?? usage },
}));
console.log(JSON.stringify(result, null, 2));
if (!result.ok) process.exitCode = 1;
