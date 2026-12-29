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

export const decodePetClipPage: DecodePetClipPage = async bytes => {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }));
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
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
};
