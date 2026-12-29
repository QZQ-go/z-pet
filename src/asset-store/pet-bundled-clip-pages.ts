/** System clip pages belong to the asset store, never to the portrait gallery.
 * Node-only package tools can parse system refs without a Vite asset graph. */
const pages = import.meta.env ? import.meta.glob<string>('../assets/motion/*/pet-*.webp', {
  eager: true, query: '?url', import: 'default',
}) : {};

export const BUILT_IN_CLIP_PAGE_SOURCES: Record<string, string> = Object.fromEntries(
  Object.entries(pages).map(([path, url]) => [path.replace('../assets/motion/', 'motion/'), url]),
);

// Sizes of the final WebP assets, checked byte-for-byte against all bundled
// pages in pet-clip-assets.test.ts. Draft checks must not fetch every sheet.
const pageSizes = {
  sleep: [
    398428, 389780, 393928, 393456, 393592, 389744, 374656, 348968, 337524, 324320,
    323878, 324372, 360332, 427984, 412802, 391730, 402126, 400282, 411320, 407956,
  ],
  stretch: [
    395016, 396202, 394886, 389526, 373010, 353208, 361428, 361474, 355306, 345874,
    356242, 355296, 351960, 347232, 363172, 364586, 390946, 395564, 391976, 396964,
  ],
  ice: [
    401458, 393956, 396622, 390832, 392534, 393136, 391098, 379388, 394202, 380380,
    374778, 374552, 374158, 375312, 375302, 386676, 389504, 388870, 393182, 394934,
  ],
};
export const BUILT_IN_CLIP_PAGE_BYTES: Readonly<Record<string, number>> = Object.fromEntries(
  Object.entries(pageSizes).flatMap(([name, sizes]) => sizes.map((bytes, index) =>
    [`motion/${name}/pet-${String(index).padStart(2, '0')}.webp`, bytes])),
);
