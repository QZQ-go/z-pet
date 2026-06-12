import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strToU8, unzipSync, zipSync } from 'fflate';
import {
  convertLegacyZpetArchive,
  convertLegacyZpetArchiveToDirectoryEntries,
} from './convert-legacy-zpet.mjs';
import { parsePetSuitePackageArchive } from '../src/suite/pet-suite-package-archive';
import { createPetSuitePackageBundleFromEntries } from '../src/suite/pet-suite-package-source';

const REPO_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

function createWebpBytes(width = 1, height = 1) {
  return new Uint8Array([
    0x52, 0x49, 0x46, 0x46,
    0x16, 0x00, 0x00, 0x00,
    0x57, 0x45, 0x42, 0x50,
    0x56, 0x50, 0x38, 0x58,
    0x0a, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00,
    (width - 1) & 0xff,
    ((width - 1) >> 8) & 0xff,
    ((width - 1) >> 16) & 0xff,
    (height - 1) & 0xff,
    ((height - 1) >> 8) & 0xff,
    ((height - 1) >> 16) & 0xff,
  ]);
}

function createLegacyArchive() {
  const idleBytes = createWebpBytes();
  const happyBytes = createWebpBytes(2, 2);
  return zipSync({
    'manifest.json': strToU8(JSON.stringify({
      format: 'z-pet-suite',
      version: 1,
      suite: {
        name: 'Legacy Pet',
        restConfig: {
          idleRestDelayMs: 20000,
          idleRestDelayJitterMs: 2000,
        },
        appearanceRefs: {
          idle: { type: 'package', assetId: 'idle' },
          'expression-happy': { type: 'package', assetId: 'happy' },
        },
        actionGroups: [
          {
            id: 'happy-action',
            stateGroupId: 'feedback',
            visualSlot: 'expression-happy',
            durationMs: 1200,
            assetRef: { type: 'package', assetId: 'happy' },
          },
        ],
        createdActionGroups: [],
        removedActionEditorActionGroupIds: [],
        triggerBindings: {},
        galleryItems: [
          {
            id: 'gallery-idle',
            name: 'Idle',
            originalImageName: 'idle.webp',
            userImageName: '',
            assetRef: { type: 'package', assetId: 'idle' },
          },
        ],
        actionEditorActionGroupSettings: {},
      },
      assets: {
        idle: {
          path: 'assets/idle.webp',
          mime: 'image/webp',
          size: idleBytes.byteLength,
          sha256: 'legacy-hash-not-carried-forward',
        },
        happy: {
          path: 'assets/happy.webp',
          mime: 'image/webp',
          size: happyBytes.byteLength,
          sha256: 'legacy-hash-not-carried-forward',
        },
      },
    })),
    'assets/idle.webp': idleBytes,
    'assets/happy.webp': happyBytes,
    'thumbnails/preview.webp': createWebpBytes(),
  });
}

function decodeManifest(bytes) {
  return JSON.parse(new TextDecoder().decode(bytes));
}

function expectOpenV1Manifest(manifest) {
  expect(manifest.format).toBe('zpet');
  expect(manifest.version).toBe(1);
  expect(manifest.metadata).toMatchObject({
    id: 'legacy-pet',
    name: 'Legacy Pet',
    author: '',
    version: '1.0.0',
    description: '',
  });
  expect(manifest.suite.name).toBe('Legacy Pet');
  expect(Object.values(manifest.assets)).toEqual([
    {
      path: 'assets/idle.webp',
      mime: 'image/webp',
      size: createWebpBytes().byteLength,
    },
    {
      path: 'assets/happy.webp',
      mime: 'image/webp',
      size: createWebpBytes(2, 2).byteLength,
    },
  ]);
  expect(JSON.stringify(manifest)).not.toContain('sha256');
}

describe('convert-legacy-zpet ops script', () => {
  it('converts legacy packages to open zpet v1 archives accepted by package validation', async () => {
    const result = convertLegacyZpetArchive(createLegacyArchive(), { inputPath: '/tmp/Legacy.zpet' });
    const entries = unzipSync(result.bytes);
    const parsedBundle = await parsePetSuitePackageArchive(result.bytes);

    expect(Object.keys(entries).sort()).toEqual([
      'assets/happy.webp',
      'assets/idle.webp',
      'manifest.json',
      'thumbnails/preview.webp',
    ]);
    expectOpenV1Manifest(decodeManifest(entries['manifest.json']));
    expect(decodeManifest(entries['manifest.json'])).toEqual(result.manifest);
    expect(parsedBundle?.assets.idle.bytes).toEqual(createWebpBytes());
    expect(parsedBundle?.assets.happy.bytes).toEqual(createWebpBytes(2, 2));
    expect(parsedBundle?.preview?.path).toBe('thumbnails/preview.webp');
    expect(result.summary).toEqual({
      packageName: 'Legacy Pet',
      suiteName: 'Legacy Pet',
      assetCount: 2,
      galleryItemCount: 2,
      appearanceSlotCount: 2,
      hasPreview: true,
    });
  });

  it('converts legacy packages to authoring directory entries accepted by package validation', () => {
    const result = convertLegacyZpetArchiveToDirectoryEntries(createLegacyArchive(), { inputPath: '/tmp/Legacy.zpet' });
    const bundle = createPetSuitePackageBundleFromEntries(result.entries);

    expect(Object.keys(result.entries).sort()).toEqual([
      'assets/happy.webp',
      'assets/idle.webp',
      'manifest.json',
      'thumbnails/preview.webp',
    ]);
    expectOpenV1Manifest(decodeManifest(result.entries['manifest.json']));
    expect(decodeManifest(result.entries['manifest.json'])).toEqual(result.manifest);
    expect(bundle?.assets.idle.bytes).toEqual(createWebpBytes());
    expect(bundle?.assets.happy.bytes).toEqual(createWebpBytes(2, 2));
  });

  it('writes zpet, zip, and directory carriers from the output-format CLI option', async () => {
    const tempDirectory = mkdtempSync(join(tmpdir(), 'zpet-legacy-convert-'));
    const inputPath = join(tempDirectory, 'Legacy.zpet');
    const zpetPath = join(tempDirectory, 'Legacy.v1.zpet');
    const zipPath = join(tempDirectory, 'Legacy.v1.zip');
    const directoryPath = join(tempDirectory, 'LegacyPet');
    writeFileSync(inputPath, createLegacyArchive());

    execFileSync('node', [
      'ops/convert-legacy-zpet.mjs',
      inputPath,
      '--output-format',
      'zpet',
      '--output',
      zpetPath,
    ], { cwd: REPO_ROOT });
    execFileSync('node', [
      'ops/convert-legacy-zpet.mjs',
      inputPath,
      '--output-format',
      'zip',
      '--output',
      zipPath,
    ], { cwd: REPO_ROOT });
    execFileSync('node', [
      'ops/convert-legacy-zpet.mjs',
      inputPath,
      '--output-format',
      'directory',
      '--output',
      directoryPath,
    ], { cwd: REPO_ROOT });

    const parsedZpet = await parsePetSuitePackageArchive(readFileSync(zpetPath));
    const parsedZip = await parsePetSuitePackageArchive(readFileSync(zipPath));
    const directoryEntries = {
      'manifest.json': readFileSync(join(directoryPath, 'manifest.json')),
      'assets/idle.webp': readFileSync(join(directoryPath, 'assets/idle.webp')),
      'assets/happy.webp': readFileSync(join(directoryPath, 'assets/happy.webp')),
      'thumbnails/preview.webp': readFileSync(join(directoryPath, 'thumbnails/preview.webp')),
    };
    const directoryBundle = createPetSuitePackageBundleFromEntries(directoryEntries);

    expect(parsedZpet?.manifest).toEqual(parsedZip?.manifest);
    expect(directoryBundle?.manifest).toEqual(parsedZpet?.manifest);
    expect(existsSync(zpetPath)).toBe(true);
    expect(existsSync(zipPath)).toBe(true);
    expect(statSync(directoryPath).isDirectory()).toBe(true);
    expectOpenV1Manifest(parsedZpet?.manifest);
  });
});
