import {
  isSupportedInstalledAssetMime,
  type InstalledAssetMime,
} from './pet-installed-asset-store';

export async function readPetImageDataUrl(src: string): Promise<{
  mime: InstalledAssetMime;
  bytes: Uint8Array;
} | null> {
  try {
    if (new URL(src).protocol !== 'data:') {
      return null;
    }

    const response = await fetch(src);
    const mime = response.headers.get('content-type')?.split(';')[0];
    if (!response.ok || !isSupportedInstalledAssetMime(mime)) {
      return null;
    }

    return { mime, bytes: new Uint8Array(await response.arrayBuffer()) };
  } catch {
    return null;
  }
}
