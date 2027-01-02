import { describe, expect, it } from 'vitest';
import { readFile, stat } from 'node:fs/promises';
import { BUILT_IN_CLIP_PAGE_BYTES, BUILT_IN_CLIP_PAGE_SOURCES } from './pet-bundled-clip-pages';
import { inflateSync } from 'node:zlib';
import type { PetSuiteClip } from '../suite/pet-suite-model';
import { createPetSuiteClipPackageFixture } from '../suite/pet-suite-clip-package-fixture';
import { cacheInstalledPetClipMasks, createPetClipReaders, createRuntimePetClipReaders } from './pet-clip-assets';

it('evicts the least recently used page when the mask cache reaches 256 entries', async () => {
  const entries = createPetSuiteClipPackageFixture();
  const snapshots = ['yawn-0', 'gift-0'].map(id => ({
    system: false,
    src: 'data:image/webp;base64,' + Buffer.from(entries['assets/' + id + '.webp']).toString('base64'),
  }));
  const reader = createRuntimePetClipReaders({ width: 13, height: 15, frameCount: 12 }, snapshots);
  async function readMasks(index: number) {
    const { image, masks } = await reader.decodePage(index, new AbortController().signal);
    image.close();
    return masks;
  }
  const first = await readMasks(0);
  const second = await readMasks(1);
  for (let i = 0; i < 254; i++) {
    await cacheInstalledPetClipMasks(Uint8Array.of(i), new Uint8Array(1));
  }
  expect(await readMasks(0)).toBe(first);
  await cacheInstalledPetClipMasks(Uint8Array.of(254), new Uint8Array(1));
  expect(await readMasks(0)).toBe(first);
  const rebuilt = await readMasks(1);
  expect(rebuilt).not.toBe(second);
  expect(rebuilt).toEqual(second);
});

describe('bundled performances', () => {
  it('keeps export preflight sizes in sync with all bundled pages', async () => {
    const pages = Object.keys(BUILT_IN_CLIP_PAGE_SOURCES);
    expect(pages.length).toBe(170);
    expect(pages.some(id => id.includes('/butterfly/'))).toBe(true);
    expect(Object.keys(BUILT_IN_CLIP_PAGE_BYTES).sort()).toEqual(pages.sort());
    await Promise.all(pages.map(async id => {
      expect(BUILT_IN_CLIP_PAGE_BYTES[id]).toBe((await stat('src/assets/' + id)).size);
    }));
  });

  // The longest case decodes 40 full WebP sheets (67 million pixels) in WASM.
  it.each([
    ['sleep', 120], ['stretch', 120], ['ice', 120], ['look', 120], ['phone', 240], ['butterfly', 240], ['head-pat', 60],
  ])('derives every %s mask from its final WebP alpha', async (name, frameCount) => {
    const pageCount = Math.ceil(frameCount / 6);
    const clip: PetSuiteClip = {
      kind: 'flip', width: 458, height: 612, fps: 24, frameCount, columns: 3, rows: 2,
      alignment: { centerX: 229, baselineY: 612, scale: 1 },
      pages: Array.from({ length: pageCount }, (_, index) => ({
        type: 'system', assetId: `motion/${name}/pet-${String(index).padStart(2, '0')}.webp`,
      })),
    };
    const signal = new AbortController().signal;
    const reference = inflateSync(await readFile(`src/assets/motion/${name}/hit.bin`));
    const reader = createPetClipReaders(clip)!;
    const stride = Math.ceil(clip.width * clip.height / 8);
    expect(reference.length).toBe(frameCount * stride);
    for (let index = 0; index < pageCount; index++) {
      const { image, masks } = await reader.decodePage(index, signal);
      image.close();
      const expected = reference.subarray(index * 6 * stride, (index + 1) * 6 * stride);
      expect(Buffer.compare(expected, masks)).toBe(0);
    }
  }, 20_000);
});
