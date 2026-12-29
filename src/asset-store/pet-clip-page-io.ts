import type { DecodePetClipPage } from '../suite/pet-suite-clip-package-webp';
import { ZPET_PACKAGE_LIMITS } from '../suite/pet-suite-package-format';

/** Only the application resolver supplies URLs. Portable clips contain asset IDs. */
export async function readPetClipAssetBytes(src: string, signal?: AbortSignal): Promise<Uint8Array> {
  signal?.throwIfAborted();
  const response = await fetch(src, { signal });
  if (!response.ok || Number(response.headers.get('Content-Length')) > ZPET_PACKAGE_LIMITS.assetMaxBytes) {
    throw new Error('clip-asset-unavailable');
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  signal?.throwIfAborted();
  if (!bytes.length || bytes.length > ZPET_PACKAGE_LIMITS.assetMaxBytes) throw new Error('clip-asset-size');
  return bytes;
}

function readPixels(bitmap: ImageBitmap) {
  const canvas = document.createElement('canvas');
  try {
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('clip-canvas-unavailable');
    ctx.drawImage(bitmap, 0, 0);
    const { width, height, data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return { width, height, rgba: data };
  } finally {
    canvas.width = canvas.height = 0;
  }
}

/** The caller owns the bitmap. Read back pixels only on a mask cache miss. */
export async function openPetClipPage(bytes: Uint8Array) {
  const image = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }));
  return { image, pixels: () => readPixels(image) };
}

export const decodePetClipPage: DecodePetClipPage = async bytes => {
  const page = await openPetClipPage(bytes);
  try {
    return page.pixels();
  } finally {
    page.image.close();
  }
};
