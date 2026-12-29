import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import {
  BUNDLED_SYSTEM_GALLERY_ITEMS,
  DEFAULT_BUNDLED_PET_ASSET_SOURCES,
} from './pet-bundled-assets';

describe('pet-bundled-assets', () => {
  it('uses the phone-call asset for the context-menu trigger slot', () => {
    expect(DEFAULT_BUNDLED_PET_ASSET_SOURCES['feedback-phone-call']).toContain(
      'pet-xiaoz-feedback-phone-call.webp',
    );
  });

  it('exposes the imported Xiao Z images as bundled system gallery items', () => {
    expect(BUNDLED_SYSTEM_GALLERY_ITEMS).toHaveLength(55);
    for (const id of ['sleep', 'stretch']) {
      expect(BUNDLED_SYSTEM_GALLERY_ITEMS.find(item => item.id === 'bundled-xiaoz-rest-' + id))
        .toMatchObject({ assetId: 'system:bundled/xiaoz-rest-' + id });
    }
    expect(BUNDLED_SYSTEM_GALLERY_ITEMS.some(item => item.src.includes('/motion/'))).toBe(false);
    expect(BUNDLED_SYSTEM_GALLERY_ITEMS.map((item) => item.title)).toContain(
      '小Z（触发态-打电话）',
    );
    expect(BUNDLED_SYSTEM_GALLERY_ITEMS.map((item) => item.title)).toContain(
      '小Z（表情-星星眼）',
    );
    expect(BUNDLED_SYSTEM_GALLERY_ITEMS.map((item) => item.title)).toContain(
      '小Z（表情-疑惑歪头-3）',
    );
    expect(BUNDLED_SYSTEM_GALLERY_ITEMS.map((item) => item.title)).toContain(
      '小Z（反馈-讲述）',
    );
    expect(BUNDLED_SYSTEM_GALLERY_ITEMS.map((item) => item.title)).toContain(
      '小Z（反馈-思考-2）',
    );
    expect(
      BUNDLED_SYSTEM_GALLERY_ITEMS.find(
        (item) => item.id === 'bundled-xiaoz-rest-phone-2',
      )?.assetId,
    ).toBe('system:bundled/xiaoz-rest-phone-2');
  });

  it('does not keep duplicate bundled bitmap payloads under different file names', () => {
    const assetsDirectory = join(process.cwd(), 'src/assets');
    const hashesByDigest = new Map<string, string[]>();

    for (const fileName of readdirSync(assetsDirectory).sort()) {
      if (!/\.(?:png|webp)$/iu.test(fileName)) {
        continue;
      }

      const filePath = join(assetsDirectory, fileName);
      if (!statSync(filePath).isFile()) {
        continue;
      }

      const digest = createHash('sha256')
        .update(readFileSync(filePath))
        .digest('hex');
      hashesByDigest.set(digest, [
        ...(hashesByDigest.get(digest) ?? []),
        fileName,
      ]);
    }

    const duplicates = Array.from(hashesByDigest.values())
      .filter((fileNames) => fileNames.length > 1)
      .map((fileNames) => fileNames.join(', '));

    expect(duplicates).toEqual([]);
  });
});
