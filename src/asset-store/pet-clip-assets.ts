import type { PetSuiteClip } from '../suite/pet-suite-model';
import { PET_CLIP_PACKAGE_LIMITS } from '../suite/pet-suite-clip-manifest';
import { sanitizePetSuiteClip } from '../suite/pet-suite-clips';
import { inspectPetClipPixels, isStaticAlphaWebp } from '../suite/pet-suite-clip-package-webp';
import type { InstalledAssetRegistry } from './pet-asset-registry';
import { BUILT_IN_CLIP_PAGE_SOURCES } from './pet-bundled-clip-pages';
import { openPetClipPage, readPetClipAssetBytes } from './pet-clip-page-io';
import { sha256Hex } from './pet-sha256';

// Derived page masks can always be rebuilt from immutable bytes after eviction,
// restart or a window switch. Neither the suite nor the archive stores a hit map.
const maskCache = new Map<string, Uint8Array>();
const bundledDigests = new Map<string, string>();
let cachedBytes = 0;

function cacheMasks(key: string, masks: Uint8Array) {
  const previous = maskCache.get(key);
  if (previous) {
    maskCache.delete(key);
    cachedBytes -= previous.byteLength;
  }
  maskCache.set(key, masks);
  cachedBytes += masks.byteLength;
  for (const [id, entry] of maskCache) {
    if (cachedBytes <= PET_CLIP_PACKAGE_LIMITS.maskCacheBytes && maskCache.size <= 256) break;
    maskCache.delete(id);
    cachedBytes -= entry.byteLength;
  }
}

export async function cacheInstalledPetClipMasks(bytes: Uint8Array, masks: Uint8Array) {
  const digest = await sha256Hex(bytes);
  if (digest) cacheMasks(digest, masks);
}

export async function readBundledPetClipPage(assetId: string): Promise<Uint8Array | null> {
  const src = BUILT_IN_CLIP_PAGE_SOURCES[assetId];
  if (typeof src !== 'string') return null;
  return readPetClipAssetBytes(src).catch(() => null);
}

export async function matchesPetClipIdle(
  clip: Pick<PetSuiteClip, 'kind' | 'idleSha256' | 'entryIdleSha256'>, idleSrc: string, signal: AbortSignal,
) {
  signal.throwIfAborted();
  if (clip.kind === 'flip' && !clip.entryIdleSha256) return true;
  const expected = clip.kind === 'idle' ? clip.idleSha256 : clip.entryIdleSha256;
  if (!expected || !idleSrc) return false;
  const digest = await sha256Hex(await readPetClipAssetBytes(idleSrc, signal));
  signal.throwIfAborted();
  return expected === digest;
}

export interface PetClipPageSnapshot {
  readonly src: string;
  readonly digest?: string;
  readonly system: boolean;
}

/** Snapshot every URL and hash before returning. A registry refresh must never
 * make a running performance mix different versions of a page. */
export function compilePetClipPages(value: PetSuiteClip, registry: InstalledAssetRegistry = {}): readonly PetClipPageSnapshot[] | null {
  const clip = sanitizePetSuiteClip(value);
  if (!clip) return null;
  const pages: PetClipPageSnapshot[] = [];
  for (const ref of clip.pages) {
    const entry = ref.type === 'user' ? registry[ref.assetId] : undefined;
    const src = ref.type === 'system' ? BUILT_IN_CLIP_PAGE_SOURCES[ref.assetId]
      : entry?.type === 'user' ? entry.src : undefined;
    if (typeof src !== 'string' || !src) return null;
    const system = ref.type === 'system';
    pages.push({ src, system, digest: entry?.geometryMetadata?.assetIdentity?.sha256 });
  }
  return pages;
}

export function createPetClipReaders(value: PetSuiteClip, registry: InstalledAssetRegistry = {}) {
  const pages = compilePetClipPages(value, registry);
  return pages && createRuntimePetClipReaders(value, pages);
}

export function createRuntimePetClipReaders(
  clip: Pick<PetSuiteClip, 'width' | 'height' | 'frameCount'>,
  snapshots: readonly PetClipPageSnapshot[],
) {
  // A session learns the hashes of cold bundled pages during decode. Neither
  // those hashes nor the session's reader functions belong in a projection.
  const pages = snapshots.map(page => ({
    ...page, digest: page.system ? bundledDigests.get(page.src) : page.digest,
  }));
  const { width, height, frameCount } = clip;
  const stride = Math.ceil(width * height / 8);
  async function load(index: number, signal: AbortSignal) {
    const page = pages[index];
    if (!Number.isInteger(index) || !page) throw new Error('clip-page-index');
    const bytes = await readPetClipAssetBytes(page.src, signal);
    if (!isStaticAlphaWebp(bytes, width * 3, height * 2)) throw new Error('clip-page-dimensions');
    const digest = await sha256Hex(bytes);
    signal.throwIfAborted();
    if (page.digest && page.digest !== digest) throw new Error('clip-page-changed');
    if (digest) {
      page.digest = digest;
      // Bundled URLs are versioned by Vite. User entries are always pinned
      // by their installed digest instead of trusting a mutable source URL.
      if (page.system) bundledDigests.set(page.src, digest);
    }
    return bytes;
  }

  return {
    async readPage(index: number, signal: AbortSignal) {
      return new Blob([await load(index, signal)], { type: 'image/webp' });
    },
    async decodePage(index: number, signal: AbortSignal) {
      const bytes = await load(index, signal);
      const { image, pixels } = await openPetClipPage(bytes);
      try {
        signal.throwIfAborted();
        if (image.width !== width * 3 || image.height !== height * 2) throw new Error('clip-page-dimensions');
        const valid = Math.min(6, frameCount - index * 6);
        const digest = pages[index].digest;
        let masks = digest ? maskCache.get(digest) : undefined;
        if (!masks || masks.length !== valid * stride) {
          masks = new Uint8Array(valid * stride);
          const issue = inspectPetClipPixels(pixels(), width, height, valid, masks);
          if (issue) throw new Error(issue);
        }
        // Reinsert hits as well so eviction follows last use, not installation order.
        if (digest) cacheMasks(digest, masks);
        return { image, masks };
      } catch (error) {
        image.close();
        throw error;
      }
    },
  };
}
