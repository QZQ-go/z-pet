import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { createPetSuiteClipPackageFixture } from '../src/suite/pet-suite-clip-package-fixture';
import { convertLegacyZpetArchive } from './convert-legacy-zpet.mjs';
import { convertZpetArchiveToDirectoryEntries, ZPET_TO_DIRECTORY_LIMITS } from './zpet-to-directory.mjs';
import { ZPET_PACKAGE_LIMITS } from '../src/suite/pet-suite-package-format';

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
    version: 3,
    metadata: {
      id: 'ops-pet',
      name: 'Ops Pet',
      author: '',
      version: '2.0.0',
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
      actionGroups: {
        version: 3,
        groups: [
          {
            id: 'idle',
            source: 'system',
            lifecycle: { state: 'active' },
            display: { name: '默认动作组' },
            behavior: {
              stateGroupId: 'idle',
              trigger: { triggerRef: null },
              motion: { selectedAppliedActionId: null },
              duration: { type: 'fixed', durationMs: 5000 },
              returnTarget: { type: 'idle' },
            },
            visual: {
              slotRef: 'idle',
              materialPool: {
                coverMaterialId: 'mat_idle',
                materials: [
                  {
                    id: 'mat_idle',
                    assetRef: { type: 'package', assetId: 'idle' },
                    enabled: true,
                  },
                ],
              },
            },
          },
        ],
      },
      actionRoutes: {
        version: 1,
        routes: [
          {
            id: 'route:pet-click.body',
            trigger: { token: 'pet-click.body' },
            selection: { type: 'single', actionGroupId: 'idle' },
            completion: { type: 'return', target: 'previous' },
          },
        ],
      },
      galleryItems: [
        {
          id: 'gallery-idle',
          name: 'Idle',
          originalImageName: 'idle.webp',
          userImageName: '',
          assetRef: { type: 'package', assetId: 'idle' },
        },
      ],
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

function createLegacyZpetV1Archive() {
  const manifest = createOpenManifest();
  return zipSync({
    'manifest.json': strToU8(JSON.stringify({
      ...manifest,
      version: 1,
      metadata: { ...manifest.metadata, name: 'Legacy V1 Pet' },
      suite: {
        ...manifest.suite,
        name: 'Legacy V1 Pet',
      },
    })),
    'assets/idle.webp': createWebpBytes(),
  });
}

describe('zpet-to-directory ops script', () => {
  it('matches the canonical archive read limit and extracts a 2 MiB manifest', async () => {
    expect(ZPET_TO_DIRECTORY_LIMITS).toMatchObject({
      manifestMaxBytes: ZPET_PACKAGE_LIMITS.manifestMaxBytes,
      archiveMaxBytes: ZPET_PACKAGE_LIMITS.archiveMaxBytes,
    });
    const manifest = JSON.stringify(createOpenManifest());
    const atLimit = manifest + ' '.repeat(ZPET_PACKAGE_LIMITS.manifestMaxBytes - Buffer.byteLength(manifest));
    const archive = (text) => zipSync({
      'manifest.json': strToU8(text),
      'assets/idle.webp': createWebpBytes(),
    });
    const result = await convertZpetArchiveToDirectoryEntries(archive(atLimit));
    expect(result.entries['manifest.json'].byteLength).toBe(ZPET_PACKAGE_LIMITS.manifestMaxBytes);
    await expect(convertZpetArchiveToDirectoryEntries(archive(atLimit + ' '))).rejects.toThrow();
  });

  it('returns authoring directory entries for an open zpet package', async () => {
    const result = await convertZpetArchiveToDirectoryEntries(createOpenArchive());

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

  it('normalizes a single wrapper directory before writing entries', async () => {
    const result = await convertZpetArchiveToDirectoryEntries(createOpenArchive('wrapped-pet/'));

    expect(result.entries['manifest.json']).toBeInstanceOf(Uint8Array);
    expect(result.entries['assets/idle.webp']).toEqual(createWebpBytes());
  });

  it('preserves the v4 manifest and every payload byte while validating clip pixels', async () => {
    const entries = createPetSuiteClipPackageFixture();
    const manifest = JSON.parse(strFromU8(entries['manifest.json']));
    for (const group of manifest.suite.actionGroups.groups) {
      for (const material of group.visual.materialPool.materials) {
        if (material.clipRef) material.clipRef.enabled = false;
      }
    }
    entries['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
    const decodePage = (bytes) => {
      const lastPage = ['assets/yawn-8.webp', 'assets/gift-1.webp']
        .some((path) => strFromU8(entries[path], true) === strFromU8(bytes, true));
      const rgba = new Uint8Array(39 * 30 * 4);
      for (let cell = 0; cell < (lastPage ? 1 : 6); cell++) {
        const pixel = Math.floor(cell / 3) * 15 * 39 + cell % 3 * 13;
        rgba[pixel * 4 + 3] = 255;
      }
      return { width: 39, height: 30, rgba };
    };
    const converted = await convertZpetArchiveToDirectoryEntries(zipSync({ Pet: entries }), { decodePage });
    expect(converted.entries).toEqual(entries);
    expect(converted.manifest).toEqual(manifest);
    expect(converted.convertedFromLegacy).toBe(false);
  });

  it('rejects missing pages, unsafe ZIP paths and unknown versions', async () => {
    const entries = createPetSuiteClipPackageFixture();
    const missingPage = { ...entries };
    delete missingPage['assets/yawn-0.webp'];
    await expect(convertZpetArchiveToDirectoryEntries(zipSync(missingPage))).rejects.toThrow('Missing asset payload');
    await expect(convertZpetArchiveToDirectoryEntries(zipSync({ ...entries, '../escape.webp': new Uint8Array([0]) })))
      .rejects.toThrow('safe zip package');
    const manifest = JSON.parse(strFromU8(entries['manifest.json']));
    manifest.version = 5;
    entries['manifest.json'] = strToU8(JSON.stringify(manifest));
    await expect(convertZpetArchiveToDirectoryEntries(zipSync(entries))).rejects.toThrow('Unsupported package format: zpet v5');
  });

  it('upgrades legacy z-pet-suite archives before returning directory entries', async () => {
    const legacyArchive = createLegacyArchive();
    const result = await convertZpetArchiveToDirectoryEntries(legacyArchive, { inputPath: '/tmp/Legacy.zpet' });
    const converted = convertLegacyZpetArchive(legacyArchive, { inputPath: '/tmp/Legacy.zpet' });

    expect(result.convertedFromLegacy).toBe(true);
    expect(JSON.parse(new TextDecoder().decode(result.entries['manifest.json']))).toEqual(converted.manifest);
    expect(result.entries['assets/idle.webp']).toEqual(unzipSync(converted.bytes)['assets/idle.webp']);
  });

  it('upgrades zpet v1 archives before returning directory entries', async () => {
    const result = await convertZpetArchiveToDirectoryEntries(createLegacyZpetV1Archive(), {
      inputPath: '/tmp/LegacyV1.zpet',
    });
    const manifest = JSON.parse(new TextDecoder().decode(result.entries['manifest.json']));

    expect(result.convertedFromLegacy).toBe(true);
    expect(manifest.version).toBe(3);
    expect(manifest.suite.name).toBe('Legacy V1 Pet');
    expect(manifest.suite.actionRoutes.version).toBe(1);
  });

  it('rejects extra entries outside the open package shape', async () => {
    const archive = zipSync({
      'manifest.json': strToU8(JSON.stringify(createOpenManifest())),
      'assets/idle.webp': createWebpBytes(),
      'README.md': strToU8('extra'),
    });

    await expect(convertZpetArchiveToDirectoryEntries(archive)).rejects.toThrow('Unexpected archive entry: README.md');
  });
});
