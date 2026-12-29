/** Authoring preflight and reports use the same manifest and budgets as installation. */
import { sha256Hex } from '../asset-store/pet-sha256';
import {
  InvalidPackage, measureClips, parseManifest, readManifest, reject, type PetPackageClip,
} from './pet-suite-clip-manifest';
export { PET_CLIP_PACKAGE_LIMITS, type PetPackageClip, type PetSuiteClipPackageManifest } from './pet-suite-clip-manifest';
import { inspectPetClipPixels, isStaticAlphaWebp, type DecodePetClipPage } from './pet-suite-clip-package-webp';
import { type PetSuitePackageBundle, createPetSuitePackageBundle, listPackagePortraitRefs, validatePackageAssetPayload, validatePackagePreviewPayload } from './pet-suite-package-bundle';
import { ZPET_PACKAGE_LIMITS as limits } from './pet-suite-package-format';
import {
  sanitizePetSuitePackageManifest, type PetSuitePackageManifest,
} from './pet-suite-package-manifest';
import {
  isSafePackageSourceEntryPath, normalizePetSuitePackageSourceEntries, type PetSuitePackageSourceEntries,
} from './pet-suite-package-source';

export type { DecodePetClipPage } from './pet-suite-clip-package-webp';

function validateAssets(base: PetSuitePackageManifest, entries: PetSuitePackageSourceEntries) {
  const paths = new Set(['manifest.json']);
  const preview = entries['thumbnails/preview.webp'];
  if (preview) {
    if (!validatePackagePreviewPayload({ path: 'thumbnails/preview.webp', mime: 'image/webp', size: preview.length, bytes: preview })) {
      reject('invalid-preview', 'thumbnails/preview.webp');
    }
    paths.add('thumbnails/preview.webp');
  }
  const ids = Object.keys(base.assets);
  if (ids.length > limits.assetMaxCount) reject('too-many-assets', 'assets');
  const portraits = new Set(listPackagePortraitRefs(base));
  for (const id of portraits) {
    if (!Object.prototype.hasOwnProperty.call(base.assets, id)) reject('missing-asset', 'assets.' + id);
  }
  let assetBytes = 0;
  for (const [id, asset] of Object.entries(base.assets)) {
    const bytes = entries[asset.path];
    if (paths.has(asset.path)) reject('duplicate-asset-path', 'assets.' + id);
    if (!bytes || !validatePackageAssetPayload(asset, { ...asset, bytes })) reject('invalid-asset', asset.path);
    paths.add(asset.path);
    assetBytes += bytes.length;
  }
  if (assetBytes > limits.totalAssetMaxBytes) reject('asset-budget', 'assets');
  for (const path of Object.keys(entries)) {
    if (!paths.has(path)) reject('undeclared-file', path);
  }
  return { portraits, assetCount: ids.length, assetBytes };
}

async function validatePages(
  base: PetSuitePackageManifest, clips: Record<string, PetPackageClip>,
  entries: PetSuitePackageSourceEntries, decode?: DecodePetClipPage,
  onMasks?: (bytes: Uint8Array, masks: Uint8Array) => Promise<void>,
) {
  for (const clip of Object.values(clips)) {
    for (const [index, id] of clip.pages.entries()) {
      const path = base.assets[id].path;
      const bytes = entries[path];
      if (!isStaticAlphaWebp(bytes, clip.width * clip.columns, clip.height * clip.rows)) reject('invalid-webp-page', path);
      if (decode) {
        let issue;
        try {
          const page = await decode(bytes);
          const valid = Math.min(6, clip.frameCount - index * 6);
          const masks = onMasks ? new Uint8Array(Math.ceil(clip.width * clip.height / 8) * valid) : undefined;
          issue = inspectPetClipPixels(page, clip.width, clip.height, valid, masks);
          if (!issue && masks && onMasks) await onMasks(bytes, masks);
        } catch {
          reject('page-decode', path);
        }
        if (issue) reject(issue, path);
      }
    }
  }
}

/** Validate all page payloads before the first asset write, including backup restores.
 * The caller may retain masks by content. They are never accepted from the package. */
export async function validatePetSuiteClipBundlePixels(
  bundle: PetSuitePackageBundle,
  decode: DecodePetClipPage,
  onMasks?: (bytes: Uint8Array, masks: Uint8Array) => Promise<void>,
) {
  try {
    const { manifest, assets, preview } = bundle;
    if (!createPetSuitePackageBundle(manifest, assets, preview)) reject('invalid-bundle', 'manifest.json');
    const entries = Object.fromEntries(Object.values(assets).map(asset => [asset.path, asset.bytes]));
    await validatePages(manifest, manifest.suite.clips ?? {}, entries, decode, onMasks);
    return { ok: true as const };
  } catch (error) {
    if (!(error instanceof InvalidPackage)) throw error;
    return { ok: false as const, issue: { code: error.code, path: error.path } };
  }
}

async function preflight(input: PetSuitePackageSourceEntries, decode?: DecodePetClipPage) {
  const entries = normalizePetSuitePackageSourceEntries(input);
  if (!entries || !Object.keys(input).every(isSafePackageSourceEntryPath)) reject('invalid-source', 'manifest.json');
  if (Object.values(entries).reduce((total, bytes) => total + bytes.length, 0) > limits.archiveMaxBytes) {
    reject('archive-budget', 'manifest.json');
  }
  const { manifest, base, clips } = readManifest(parseManifest(entries['manifest.json']), sanitizePetSuitePackageManifest);
  const { portraits, ...totals } = validateAssets(base, entries);
  const idle = base.suite.appearanceRefs.idle;
  const idleHash = manifest.version === 4 && idle?.type === 'package'
    ? await sha256Hex(entries[base.assets[idle.assetId].path]) : null;
  const budgets = measureClips(base, clips, portraits, idleHash);
  await validatePages(base, clips, entries, decode);
  const sum = (metric: 'pageCount' | 'pageBytes' | 'maskBytes' | 'frameCount') =>
    budgets.reduce((total, budget) => total + budget[metric], 0);
  const report = {
    version: manifest.version, ...totals, clips: budgets,
    portraitCount: portraits.size, portraitBytes: totals.assetBytes - sum('pageBytes'),
    pageCount: sum('pageCount'), pageBytes: sum('pageBytes'), frameCount: sum('frameCount'), maskBytes: sum('maskBytes'),
    pagePixels: budgets.reduce((total, clip) => total + clip.pagePixels * clip.pageCount, 0),
    peakDecodedPageBytes: Math.max(0, ...budgets.map(clip => clip.peakDecodedPageBytes)),
    pixelValidation: decode && budgets.length ? 'passed' as const : 'not-run' as const,
  };
  return { ok: true as const, manifest, report };
}

export async function validatePetSuiteClipPackage(entries: PetSuitePackageSourceEntries, decodePage?: DecodePetClipPage) {
  try {
    return await preflight(entries, decodePage);
  } catch (error) {
    if (!(error instanceof InvalidPackage)) throw error;
    return { ok: false as const, issue: { code: error.code, path: error.path } };
  }
}
