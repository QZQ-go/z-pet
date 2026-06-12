import { describe, expect, it } from 'vitest';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { convertLegacyZpetArchive } from './convert-legacy-zpet.mjs';
import { convertZpetArchiveToDirectoryEntries } from './zpet-to-directory.mjs';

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

function createOpenManifest() {
  const idleBytes = createWebpBytes();

  return {
    format: 'zpet',
    version: 1,
    metadata: {
      id: 'ops-pet',
      name: 'Ops Pet',
      author: '',
      version: '1.0.0',
      description: '',
    },
    suite: {
      name: 'Ops Pet',
      schedulerConfig: {
        freeActivityDelayMs: 20000,
        freeActivityDelayJitterMs: 2000,
      },
      appearanceRefs: {
        idle: { type: 'package', assetId: 'idle' },
      },
      actionGroups: [],
      createdActionGroups: [],
      removedActionEditorActionGroupIds: [],
      triggerBindings: {},
      galleryItems: [
        {
          id: 'gallery-idle',
          name: 'Idle',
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
      },
    },
  };
}

function createOpenArchive(prefix = '') {
  return zipSync({
    [`${prefix}manifest.json`]: strToU8(JSON.stringify(createOpenManifest(), null, 2)),
    [`${prefix}assets/idle.webp`]: createWebpBytes(),
    [`${prefix}thumbnails/preview.webp`]: createWebpBytes(),
  });
}

function createLegacyArchive() {
  const openManifest = createOpenManifest();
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
        appearanceRefs: openManifest.suite.appearanceRefs,
        actionGroups: [],
        createdActionGroups: [],
        removedActionEditorActionGroupIds: [],
        triggerBindings: {},
        galleryItems: openManifest.suite.galleryItems,
        actionEditorActionGroupSettings: {},
      },
      assets: openManifest.assets,
    })),
    'assets/idle.webp': createWebpBytes(),
  });
}

describe('zpet-to-directory ops script', () => {
  it('returns authoring directory entries for an open zpet package', () => {
    const result = convertZpetArchiveToDirectoryEntries(createOpenArchive());

    expect(Object.keys(result.entries).sort()).toEqual([
      'assets/idle.webp',
      'manifest.json',
      'thumbnails/preview.webp',
    ]);
    expect(result.convertedFromLegacy).toBe(false);
    expect(result.summary).toEqual({
      packageName: 'Ops Pet',
      suiteName: 'Ops Pet',
      assetCount: 1,
      galleryItemCount: 1,
      hasPreview: true,
    });
  });

  it('normalizes a single wrapper directory before writing entries', () => {
    const result = convertZpetArchiveToDirectoryEntries(createOpenArchive('wrapped-pet/'));

    expect(result.entries['manifest.json']).toBeInstanceOf(Uint8Array);
    expect(result.entries['assets/idle.webp']).toEqual(createWebpBytes());
  });

  it('upgrades legacy z-pet-suite archives before returning directory entries', () => {
    const legacyArchive = createLegacyArchive();
    const result = convertZpetArchiveToDirectoryEntries(legacyArchive, { inputPath: '/tmp/Legacy.zpet' });
    const converted = convertLegacyZpetArchive(legacyArchive, { inputPath: '/tmp/Legacy.zpet' });

    expect(result.convertedFromLegacy).toBe(true);
    expect(JSON.parse(new TextDecoder().decode(result.entries['manifest.json']))).toEqual(converted.manifest);
    expect(result.entries['assets/idle.webp']).toEqual(unzipSync(converted.bytes)['assets/idle.webp']);
  });

  it('rejects extra entries outside the open package shape', () => {
    const archive = zipSync({
      'manifest.json': strToU8(JSON.stringify(createOpenManifest())),
      'assets/idle.webp': createWebpBytes(),
      'README.md': strToU8('extra'),
    });

    expect(() => convertZpetArchiveToDirectoryEntries(archive)).toThrow('Unexpected archive entry: README.md');
  });
});
