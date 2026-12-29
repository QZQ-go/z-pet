import { vi } from 'vitest';

// Vitest has neither a Vite asset server nor a working WebView canvas. Only
// replace the clip I/O adapter. Exercise the actual bundled WebP bytes.
vi.mock('./pet-clip-page-io', async importOriginal => {
  const io = await importOriginal<typeof import('./pet-clip-page-io')>();
  async function decodePetClipPage(bytes: Uint8Array) {
    const { PhotonImage } = await import('@silvia-odwyer/photon-node');
    const image = PhotonImage.new_from_byteslice(bytes);
    try {
      return { width: image.get_width(), height: image.get_height(), rgba: image.get_raw_pixels() };
    } finally {
      image.free();
    }
  }
  return {
    async readPetClipAssetBytes(src: string, signal?: AbortSignal) {
      if (!/^\/src\/assets\/(motion\/[\w-]+\/pet-\d{2,3}|pet-xiaoz-[\w-]+)\.webp$/u.test(src)) {
        return io.readPetClipAssetBytes(src, signal);
      }
      const { readFile } = await import('node:fs/promises');
      return new Uint8Array(await readFile('.' + src, { signal }));
    },
    decodePetClipPage,
    async openPetClipPage(bytes: Uint8Array) {
      const decoded = await decodePetClipPage(bytes);
      return {
        image: { width: decoded.width, height: decoded.height, close() {} },
        pixels: () => decoded,
      };
    },
  };
});
