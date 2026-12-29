/** Header inspection is deliberately separate from decoding the bitstream. */
export function isStaticAlphaWebp(bytes: Uint8Array, width: number, height: number): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  const u32 = (offset: number) => view.getUint32(offset, true);
  const u24 = (offset: number) => view.getUint16(offset, true) + bytes[offset + 2] * 65536;
  if (bytes.length < 12 || tag(0) !== 'RIFF' || u32(4) + 8 !== bytes.length || tag(8) !== 'WEBP') return false;

  // Accept a single lossless image, or an extended WebP with one alpha-bearing
  // image. Validate the image's own dimensions even under a valid VP8X header.
  let extended = false;
  let alpha = false;
  let image = false;
  for (let offset = 12; offset < bytes.length;) {
    if (offset + 8 > bytes.length) return false;
    const size = u32(offset + 4);
    const start = offset + 8;
    const end = start + size + (size % 2);
    if (end > bytes.length || (size % 2 && bytes[end - 1] !== 0)) return false;
    switch (tag(offset)) {
      case 'VP8X':
        if (offset !== 12 || size !== 10 || !(bytes[start] & 0x10) || (bytes[start] & 0x02)
          || u24(start + 4) + 1 !== width || u24(start + 7) + 1 !== height) return false;
        extended = true;
        break;
      case 'ALPH':
        if (!extended || image || alpha || size < 2) return false;
        alpha = true;
        break;
      case 'VP8 ':
        if (!alpha || image || size <= 10 || bytes[start] & 1 || u24(start + 3) !== 0x2a019d
          || (view.getUint16(start + 6, true) & 0x3fff) !== width
          || (view.getUint16(start + 8, true) & 0x3fff) !== height) return false;
        image = true;
        break;
      case 'VP8L': {
        if (image || alpha || size <= 5 || bytes[start] !== 0x2f) return false;
        const bits = u32(start + 1);
        if ((bits >>> 28) !== 1 || (bits & 0x3fff) + 1 !== width
          || ((bits >>> 14) & 0x3fff) + 1 !== height) return false;
        image = true;
        break;
      }
      case 'ICCP':
      case 'EXIF':
      case 'XMP ':
        if (!extended) return false;
        break;
      default:
        return false;
    }
    offset = end;
  }
  return image;
}

interface DecodedPage {
  width: number;
  height: number;
  rgba: Uint8Array | Uint8ClampedArray;
}

export type DecodePetClipPage = (bytes: Uint8Array) => Promise<DecodedPage>;

/** A frame must have both a clickable pixel and a transparent area. Padding
 * cells must be entirely transparent, including sub-threshold alpha. */
export function inspectPetClipPixels(
  page: DecodedPage,
  frameWidth: number,
  frameHeight: number,
  validFrames: number,
  /** Optional output, one independently byte-aligned mask per valid cell. */
  masks?: Uint8Array,
) {
  if (page.width !== frameWidth * 3 || page.height !== frameHeight * 2
    || page.rgba.length !== page.width * page.height * 4) return 'page-dimensions';
  for (let cell = 0; cell < 6; cell++) {
    const left = cell % 3 * frameWidth;
    const top = Math.floor(cell / 3) * frameHeight;
    const offset = cell * Math.ceil(frameWidth * frameHeight / 8);
    let pixel = 0;
    let min = 255;
    let max = 0;
    for (let y = top; y < top + frameHeight; y++) {
      let index = (y * page.width + left) * 4 + 3;
      for (let x = 0; x < frameWidth; x++, index += 4) {
        const alpha = page.rgba[index];
        min = Math.min(min, alpha);
        max = Math.max(max, alpha);
        if (masks && cell < validFrames && alpha >= 128) masks[offset + (pixel >> 3)] |= 0x80 >> (pixel & 7);
        pixel++;
      }
    }
    if (cell >= validFrames) {
      if (max !== 0) return 'nonempty-padding';
    } else {
      if (max < 128) return 'empty-frame';
      if (min >= 128) return 'opaque-frame';
    }
  }
  return null;
}
