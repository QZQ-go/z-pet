/** Development-only package preflight. This module does not install assets or
 * widen the production v3 parser. Inputs are already extracted directory entries. */
import { sha256Hex } from '../asset-store/pet-sha256';
import { isPetClipId, isPetMaterialClipRef, type PetMaterialClipRef } from './pet-material-clip';
import { inspectPetClipPixels, isStaticAlphaWebp, type DecodePetClipPage } from './pet-suite-clip-package-webp';
import { listPackageAssetRefs, validatePackageAssetPayload, validatePackagePreviewPayload } from './pet-suite-package-bundle';
import { ZPET_PACKAGE_LIMITS as limits } from './pet-suite-package-format';
import {
  sanitizePetSuitePackageManifest, type PetSuitePackageActionGroup,
  type PetSuitePackageActionGroupMaterial, type PetSuitePackageManifest,
} from './pet-suite-package-manifest';
import {
  isSafePackageSourceEntryPath, normalizePetSuitePackageSourceEntries, type PetSuitePackageSourceEntries,
} from './pet-suite-package-source';

export type { DecodePetClipPage } from './pet-suite-clip-package-webp';

// Provisional ceilings for authoring experiments, pending desktop measurements.
// The peak is raw RGBA for the current and next pages, not process or GPU memory.
export const PET_CLIP_PACKAGE_LIMITS = {
  frameCount: 240,
  peakDecodedPageBytes: 64 * 1024 * 1024,
  clipMaskBytes: 16 * 1024 * 1024,
  totalMaskBytes: 64 * 1024 * 1024,
} as const;

export interface PetPackageClip {
  kind: 'idle' | 'flip';
  width: number;
  height: number;
  fps: 24;
  frameCount: number;
  columns: 3;
  rows: 2;
  pages: string[];
  /** Origin at the top left. Scale is displayed frame height / reference stage height. */
  alignment: { centerX: number; baselineY: number; scale: number };
  idleSha256?: string;
}

type ClipMaterial = PetSuitePackageActionGroupMaterial & { clipRef?: PetMaterialClipRef };
type ClipGroup = Omit<PetSuitePackageActionGroup, 'visual'> & {
  visual: {
    slotRef: PetSuitePackageActionGroup['visual']['slotRef'];
    materialPool: { coverMaterialId?: string; materials: ClipMaterial[] };
  };
};

export interface PetSuiteClipPackageManifest extends Omit<PetSuitePackageManifest, 'version' | 'suite'> {
  version: 4;
  suite: Omit<PetSuitePackageManifest['suite'], 'actionGroups'> & {
    actionGroups: { version: 2; groups: ClipGroup[] };
    clips: Record<string, PetPackageClip>;
  };
}

interface ClipBudget {
  id: string;
  kind: PetPackageClip['kind'];
  frameCount: number;
  pageCount: number;
  pageBytes: number;
  pagePixels: number;
  peakDecodedPageBytes: number;
  maskBytes: number;
  /** null for flips or when the current idle bytes are external to this package. */
  idleMatch: boolean | null;
}

type Fields = Record<string, unknown>;
function record(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

class InvalidPackage extends Error {
  constructor(readonly code: string, readonly path: string) { super(code); }
}

function reject(code: string, path: string): never {
  throw new InvalidPackage(code, path);
}

function parseManifest(bytes: Uint8Array): Fields {
  if (!bytes?.length || bytes.length > limits.manifestMaxBytes) reject('manifest-size', 'manifest.json');
  let text: string;
  let raw: unknown;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    raw = JSON.parse(text);
  } catch {
    reject('invalid-json', 'manifest.json');
  }
  if (!record(raw) || raw.format !== 'zpet') reject('unsupported-format', 'format');
  if (raw.version !== 3 && raw.version !== 4) reject('unsupported-version', 'version');

  // JSON.parse keeps only the final value of a repeated key. On valid JSON,
  // only object keys are strings immediately followed by a colon.
  const keys: Set<string>[] = [];
  for (const [token, suffix] of text.matchAll(/[{}]|"(?:[^"\\]|\\.)*"(\s*:)?/gu)) {
    if (token === '{') keys.push(new Set());
    else if (token === '}') keys.pop();
    else if (suffix) {
      const name: string = JSON.parse(token.slice(0, -suffix.length));
      const current = keys[keys.length - 1];
      if (current.has(name)) reject('duplicate-key', name);
      current.add(name);
    }
  }
  return raw;
}

function readClips(value: unknown): Record<string, PetPackageClip> {
  if (!record(value) || !Object.keys(value).length) reject('missing-clips', 'suite.clips');
  const clips: Record<string, PetPackageClip> = {};
  for (const [id, clip] of Object.entries(value)) {
    const path = 'suite.clips.' + id;
    if (!isPetClipId(id) || !record(clip)) reject('invalid-clip', path);
    const { kind, width, height, fps, frameCount, columns, rows, pages, alignment, idleSha256 } = clip;
    if (kind !== 'idle' && kind !== 'flip') reject('invalid-kind', path + '.kind');
    if (kind === 'idle' ? typeof idleSha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(idleSha256)
      : idleSha256 !== undefined) reject('invalid-idle-digest', path + '.idleSha256');
    if (fps !== 24 || columns !== 3 || rows !== 2) reject('invalid-playback', path);
    if (typeof width !== 'number' || typeof height !== 'number'
      || !Number.isSafeInteger(width) || !Number.isSafeInteger(height)
      || width < 1 || height < 1 || width * columns > limits.imageMaxDimension
      || height * rows > limits.imageMaxDimension) reject('invalid-frame-size', path);
    if (typeof frameCount !== 'number' || !Number.isSafeInteger(frameCount)
      || frameCount < 1 || frameCount > PET_CLIP_PACKAGE_LIMITS.frameCount) reject('invalid-frame-count', path + '.frameCount');
    if (!Array.isArray(pages) || pages.length !== Math.ceil(frameCount / (columns * rows))) {
      reject('invalid-page-count', path + '.pages');
    }
    if (!record(alignment)) reject('invalid-alignment', path + '.alignment');
    const { centerX, baselineY, scale } = alignment;
    if (typeof centerX !== 'number' || centerX < 0 || centerX > width
      || typeof baselineY !== 'number' || baselineY < 0 || baselineY > height
      || typeof scale !== 'number' || scale <= 0 || scale > 4) reject('invalid-alignment', path + '.alignment');
    clips[id] = {
      kind, width, height, fps, frameCount, columns, rows, pages, alignment: { centerX, baselineY, scale },
      ...(typeof idleSha256 === 'string' ? { idleSha256 } : {}),
    };
  }
  return clips;
}

// v3 intentionally normalizes incomplete data. An author checking a new v4
// file must see which declared values would be dropped or rewritten.
function checkPreserved(input: unknown, parsed: unknown, path: string) {
  if (input === parsed) return;
  if (Array.isArray(input) && Array.isArray(parsed) && input.length === parsed.length) {
    input.forEach((item, i) => checkPreserved(item, parsed[i], `${path}[${i}]`));
  } else if (record(input) && record(parsed)) {
    for (const [key, item] of Object.entries(input)) {
      checkPreserved(item, Object.prototype.hasOwnProperty.call(parsed, key) ? parsed[key] : undefined,
        path ? path + '.' + key : key);
    }
  } else reject('lossy-manifest', path);
}

function readManifest(raw: Fields) {
  const version = raw.version as 3 | 4;
  if (!record(raw.suite) || !record(raw.suite.actionGroups) || !Array.isArray(raw.suite.actionGroups.groups)) {
    reject('invalid-manifest', 'suite.actionGroups');
  }
  if (version === 3 && 'clips' in raw.suite) reject('clips-in-v3', 'suite.clips');
  const clips: Record<string, PetPackageClip> = version === 4 ? readClips(raw.suite.clips) : {};
  if (version === 4 && record(raw.suite.aiPersona) && 'memorySummary' in raw.suite.aiPersona) {
    reject('private-memory', 'suite.aiPersona.memorySummary');
  }
  const used = new Set<string>();
  const bindings: { group: number; material: number; ref: PetMaterialClipRef }[] = [];
  // Work on the private parsed JSON tree, never the caller's source bytes.
  // The shared parser preserves group/material order or refuses the package.
  for (const [g, group] of raw.suite.actionGroups.groups.entries()) {
    const groupPath = `suite.actionGroups.groups[${g}]`;
    const materials = group?.visual?.materialPool?.materials;
    if (!Array.isArray(materials)) reject('invalid-material-pool', groupPath + '.visual.materialPool');
    const ids = new Set<string>();
    for (const [m, material] of materials.entries()) {
      const path = `${groupPath}.visual.materialPool.materials[${m}]`;
      if (!record(material) || typeof material.id !== 'string' || ids.has(material.id)) reject('invalid-material', path + '.id');
      ids.add(material.id);
      if (!('clipRef' in material)) continue;
      if (version === 3) reject('clips-in-v3', path + '.clipRef');
      const ref = material.clipRef;
      if (!isPetMaterialClipRef(ref)) reject('invalid-clip-ref', path + '.clipRef');
      if (!Object.prototype.hasOwnProperty.call(clips, ref.id)) reject('missing-clip', path + '.clipRef.id');
      if (group.behavior?.stateGroupId !== 'free-activity' || group.visual.slotRef !== 'free-activity') {
        reject('invalid-clip-slot', path + '.clipRef');
      }
      used.add(ref.id);
      bindings.push({ group: g, material: m, ref });
      delete material.clipRef;
    }
  }
  for (const id of Object.keys(clips)) {
    if (!used.has(id)) reject('unbound-clip', 'suite.clips.' + id);
  }
  const originalClips = raw.suite.clips;
  delete raw.suite.clips;
  const base = sanitizePetSuitePackageManifest({ ...raw, version: 3 });
  if (!base) reject('invalid-manifest', 'manifest.json');
  if (version === 3) return { base, manifest: base, clips };
  checkPreserved(raw, { ...base, version }, '');
  checkPreserved(originalClips, clips, 'suite.clips');
  if (!base.suite.appearanceRefs.idle) reject('missing-idle', 'suite.appearanceRefs.idle');
  const manifest: PetSuiteClipPackageManifest = { ...base, version, suite: { ...base.suite, clips } };
  for (const { group, material, ref } of bindings) {
    manifest.suite.actionGroups.groups[group].visual.materialPool.materials[material].clipRef = ref;
  }
  return { base, manifest, clips };
}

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
  const portraits = new Set(listPackageAssetRefs(base));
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

function measureClips(
  base: PetSuitePackageManifest, clips: Record<string, PetPackageClip>, portraits: Set<string>, idleHash: string | null,
) {
  const pages = new Set<string>();
  const budgets: ClipBudget[] = [];
  let maskBytes = 0;
  for (const [id, clip] of Object.entries(clips)) {
    const path = 'suite.clips.' + id;
    const { width, height, columns, rows, frameCount, kind } = clip;
    const pageCount = clip.pages.length;
    const pagePixels = width * height * columns * rows;
    const peakDecodedPageBytes = Math.min(2, pageCount) * pagePixels * 4;
    const clipMaskBytes = Math.ceil(width * height / 8) * frameCount;
    maskBytes += clipMaskBytes;
    if (peakDecodedPageBytes > PET_CLIP_PACKAGE_LIMITS.peakDecodedPageBytes
      || clipMaskBytes > PET_CLIP_PACKAGE_LIMITS.clipMaskBytes
      || maskBytes > PET_CLIP_PACKAGE_LIMITS.totalMaskBytes) reject('clip-budget', path);
    let pageBytes = 0;
    for (const [i, page] of clip.pages.entries()) {
      const pagePath = `${path}.pages[${i}]`;
      if (!isPetClipId(page) || !Object.prototype.hasOwnProperty.call(base.assets, page)) reject('missing-page', pagePath);
      if (portraits.has(page) || pages.has(page)) reject('page-ownership', pagePath);
      const asset = base.assets[page];
      if (asset.mime !== 'image/webp') reject('page-mime', pagePath);
      pages.add(page);
      pageBytes += asset.size;
    }
    budgets.push({
      id, kind, frameCount, pageCount, pageBytes, pagePixels, peakDecodedPageBytes, maskBytes: clipMaskBytes,
      idleMatch: kind === 'idle' && idleHash ? idleHash === clip.idleSha256 : null,
    });
  }
  for (const id of Object.keys(base.assets)) {
    if (!portraits.has(id) && !pages.has(id)) reject('unused-asset', 'assets.' + id);
  }
  return budgets;
}

async function validatePages(
  base: PetSuitePackageManifest, clips: Record<string, PetPackageClip>,
  entries: PetSuitePackageSourceEntries, decode?: DecodePetClipPage,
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
          issue = inspectPetClipPixels(page, clip.width, clip.height, clip.frameCount - index * 6);
        } catch {
          reject('page-decode', path);
        }
        if (issue) reject(issue, path);
      }
    }
  }
}

async function preflight(input: PetSuitePackageSourceEntries, decode?: DecodePetClipPage) {
  const entries = normalizePetSuitePackageSourceEntries(input);
  if (!entries || !Object.keys(input).every(isSafePackageSourceEntryPath)) reject('invalid-source', 'manifest.json');
  if (Object.values(entries).reduce((total, bytes) => total + bytes.length, 0) > limits.archiveMaxBytes) {
    reject('archive-budget', 'manifest.json');
  }
  const { manifest, base, clips } = readManifest(parseManifest(entries['manifest.json']));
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
