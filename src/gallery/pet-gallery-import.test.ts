import { describe, expect, it, vi } from 'vitest';

const invokeMock = vi.hoisted(() => vi.fn());

vi.mock('@tauri-apps/api/core', () => ({
  invoke: invokeMock,
}));

import {
  reimportFireflyGalleryItemsFromDirectory,
  reimportGanyuGalleryItemsFromDirectory,
} from './pet-gallery-import';

describe('pet-gallery-import', () => {
  it('reads prepared Ganyu gallery items through the dedicated tauri command', async () => {
    invokeMock.mockResolvedValue([
      {
        id: 'gallery-import-ganyu',
        name: 'Q版甘雨',
        originalImageName: 'Q版甘雨.webp',
        userImageName: '',
        src: 'data:image/webp;base64,AQID',
      },
    ]);

    await expect(reimportGanyuGalleryItemsFromDirectory()).resolves.toHaveLength(1);

    expect(invokeMock).toHaveBeenCalledWith('reimport_ganyu_gallery_items');
  });

  it('reads prepared Firefly gallery items through the dedicated tauri command', async () => {
    invokeMock.mockResolvedValue([
      {
        id: 'gallery-import-firefly',
        name: 'Q版流萤',
        originalImageName: 'Q版流萤（表情-星星眼）.webp',
        userImageName: '',
        src: 'data:image/webp;base64,AQID',
      },
    ]);

    await expect(reimportFireflyGalleryItemsFromDirectory()).resolves.toHaveLength(1);

    expect(invokeMock).toHaveBeenCalledWith('reimport_firefly_gallery_items');
  });
});
