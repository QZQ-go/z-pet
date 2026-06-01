import { describe, expect, it } from 'vitest';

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
    expect(BUNDLED_SYSTEM_GALLERY_ITEMS).toHaveLength(53);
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
  });
});
