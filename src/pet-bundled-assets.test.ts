import { describe, expect, it } from 'vitest';

import {
  BUNDLED_SYSTEM_GALLERY_ITEMS,
  DEFAULT_BUNDLED_PET_ASSET_SOURCES,
} from './pet-bundled-assets';

describe('pet-bundled-assets', () => {
  it('uses the greeting asset for the context-menu trigger slot', () => {
    expect(DEFAULT_BUNDLED_PET_ASSET_SOURCES['feedback-phone-call']).toContain(
      'pet-feedback-greeting.webp',
    );
  });

  it('exposes the remaining imported images as bundled gallery-only items', () => {
    expect(BUNDLED_SYSTEM_GALLERY_ITEMS).toHaveLength(14);
    expect(BUNDLED_SYSTEM_GALLERY_ITEMS.map((item) => item.title)).toContain(
      'Q版小舞（触发态-打电话）',
    );
    expect(BUNDLED_SYSTEM_GALLERY_ITEMS.map((item) => item.title)).toContain(
      'Q版小舞（表情-星星眼）',
    );
    expect(BUNDLED_SYSTEM_GALLERY_ITEMS.map((item) => item.title)).not.toContain(
      'Q版小舞（触发态-打招呼）',
    );
  });
});
