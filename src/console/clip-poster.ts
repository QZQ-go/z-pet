import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { createPetClipReaders } from "../asset-store/pet-clip-assets";
import type { PetSuiteClip } from "../suite/pet-suite-model";

// A sheet can be much larger than a thumbnail. Decode one at a time, with
// the portrait remaining visible until its replacement has been painted.
let pending = Promise.resolve();

export function mountClipPoster(
  canvas: HTMLCanvasElement,
  clip: PetSuiteClip,
  registry: InstalledAssetRegistry,
  signal: AbortSignal,
): void {
  if (signal.aborted || typeof createImageBitmap !== "function") return;
  const paint = async () => {
    if (signal.aborted || !canvas.isConnected) return;
    const readers = createPetClipReaders(clip, registry);
    if (!readers) return;
    const { columns, rows, width, height, frameCount } = clip;
    const frame = Math.floor(frameCount / 2);
    const index = Math.floor(frame / (columns * rows));
    const page = await readers.readPage(index, signal);
    signal.throwIfAborted();
    const bitmap = await createImageBitmap(page);
    try {
      if (signal.aborted || !canvas.isConnected) return;
      const context = canvas.getContext("2d");
      if (!context) return;
      const scale = Math.min(1, 360 / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const col = frame % columns;
      const row = Math.floor(frame / columns) % rows;
      context.drawImage(bitmap, col * width, row * height, width, height, 0, 0, canvas.width, canvas.height);
      canvas.hidden = false;
    } finally {
      bitmap.close();
    }
  };
  const enqueue = () => {
    pending = pending.then(paint).catch(() => { /* Keep the portrait on decode or asset failure. */ });
  };
  if (typeof IntersectionObserver === "undefined") return enqueue();
  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    enqueue();
  });
  observer.observe(canvas.parentElement ?? canvas);
  signal.addEventListener("abort", () => observer.disconnect(), { once: true });
}
