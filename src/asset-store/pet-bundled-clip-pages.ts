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
  'head-pat': [
    388558, 390670, 383390, 382208, 382626, 379044, 376638, 382706, 383090, 388816,
  ],
  sleep: [
    398428, 389780, 393928, 393456, 393592, 389744, 374656, 348968, 337524, 324320,
    323878, 324372, 360332, 427984, 412802, 391730, 402126, 400282, 411320, 407956,
  ],
  stretch: [
    395016, 396202, 394886, 389526, 373010, 353208, 361428, 361474, 355306, 345874,
    356242, 355296, 351960, 347232, 363172, 364586, 390946, 395564, 391976, 396964,
  ],
  ice: [
    404432, 391936, 389478, 384298, 386318, 377002, 353806, 357372, 358724, 352282,
    353924, 368654, 379844, 376626, 378078, 380460, 370302, 366492, 369558, 352412,
  ],
  look: [
    400950, 381740, 375150, 406734, 377400, 344550, 345328, 361374, 387182, 379366,
    347400, 332640, 339744, 339458, 351792, 361434, 396276, 412752, 404592, 400974,
  ],
  phone: [
    400788, 385480, 377654, 373914, 374016, 374656, 358530, 338634, 352700, 379742,
    362264, 335506, 339866, 353624, 343086, 360094, 360014, 323246, 334836, 323204,
    320616, 315376, 306098, 306064, 302314, 294824, 299376, 299620, 304404, 318540,
    316590, 310566, 312112, 312420, 314628, 310710, 312986, 314514, 309320, 309324,
  ],
  butterfly: [
    411738, 416196, 416140, 406394, 394260, 386584, 380730, 381566, 388920, 374292,
    346166, 341682, 367152, 378946, 379220, 354202, 339158, 369180, 385360, 374486,
    366194, 376706, 365810, 344038, 346632, 369534, 374980, 367492, 354312, 347158,
    309164, 313738, 319834, 317484, 311048, 296890, 293112, 279280, 284642, 290222,
  ],
};
export const BUILT_IN_CLIP_PAGE_BYTES: Readonly<Record<string, number>> = Object.fromEntries(
  Object.entries(pageSizes).flatMap(([name, sizes]) => sizes.map((bytes, index) =>
    [`motion/${name}/pet-${String(index).padStart(2, '0')}.webp`, bytes])),
);
