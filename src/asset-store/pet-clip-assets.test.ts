import { describe, expect, it } from 'vitest';
import { readFile, stat } from 'node:fs/promises';
import { BUILT_IN_CLIP_PAGE_BYTES, BUILT_IN_CLIP_PAGE_SOURCES } from './pet-bundled-clip-pages';
import { inflateSync } from 'node:zlib';
import type { PetSuiteClip } from '../suite/pet-suite-model';
import { createPetClipReaders } from './pet-clip-assets';

describe('bundled performances', () => {
  it('keeps export preflight sizes in sync with all bundled pages', async () => {
    const pages = Object.keys(BUILT_IN_CLIP_PAGE_SOURCES);
    expect(pages.length).toBe(60);
    expect(Object.keys(BUILT_IN_CLIP_PAGE_BYTES).sort()).toEqual(pages.sort());
    await Promise.all(pages.map(async id => {
      expect(BUILT_IN_CLIP_PAGE_BYTES[id]).toBe((await stat('src/assets/' + id)).size);
    }));
  });

  it.each(['sleep', 'stretch', 'ice'])('derives every %s mask from its final WebP alpha', async name => {
    const clip: PetSuiteClip = {
      kind: 'flip', width: 458, height: 612, fps: 24, frameCount: 120, columns: 3, rows: 2,
      alignment: { centerX: 229, baselineY: 612, scale: 1 },
      pages: Array.from({ length: 20 }, (_, index) => ({
        type: 'system', assetId: `motion/${name}/pet-${String(index).padStart(2, '0')}.webp`,
      })),
    };
    const signal = new AbortController().signal;
    const masks = await createPetClipReaders(clip)!.readMasks(signal);
    const replay = await createPetClipReaders(clip)!.readMasks(signal);
    const reference = inflateSync(await readFile(`src/assets/motion/${name}/hit.bin`));
    expect(masks.length).toBe(120 * 458 * 612 / 8);
    expect(Buffer.compare(reference, masks)).toBe(0);
    expect(Buffer.compare(replay, masks)).toBe(0);
  });
});
