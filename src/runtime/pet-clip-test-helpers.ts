import { vi } from "vitest";
import * as clipResolver from "./pet-clip-resolver";

/** Substitute only the image data. Session, player, canvas frame and caption clocks stay connected. */
export function mockPetClip(frameCount: number, kind: "flip" | "idle" = "flip") {
  const decodePage = vi.fn(async (index: number) => ({
    image: { width: 48, height: 32, close() {} } as ImageBitmap,
    masks: new Uint8Array(Math.min(6, frameCount - index * 6) * 32),
  }));
  vi.spyOn(clipResolver, "resolveClip").mockResolvedValue({ ok: true, description: {
    kind, width: 16, height: 16, fps: 24, frameCount, pageCount: Math.ceil(frameCount / 6), columns: 3, rows: 2,
    alignment: { centerX: 8, baselineY: 15, scale: 1 },
    readPage: async () => new Blob(), decodePage,
  } });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
  return decodePage;
}
