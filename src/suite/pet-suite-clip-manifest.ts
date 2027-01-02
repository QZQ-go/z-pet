import { isPetClipId, isPetClipSlotAllowed, isPetHeadPatClipSlot, isPetMaterialClipRef, type PetMaterialClipRef } from './pet-material-clip';
import {
  findPetActionTextReferenceIssue,
  sanitizePetActionDescriptions,
  sanitizePetActionLines,
  type ActionTextOptions,
  type PetActionDescription,
  type PetActionLine,
} from './pet-action-lines';
import { ZPET_PACKAGE_LIMITS as limits } from './pet-suite-package-format';
import type { PetSuitePackageManifest } from './pet-suite-package-manifest';

// Shared pre-allocation ceilings for authoring, installation and local playback.
// The peak is raw RGBA for the current and next pages, not process or GPU memory.
export const PET_CLIP_PACKAGE_LIMITS = {
  frameCount: 1440,
  peakDecodedPageBytes: 64 * 1024 * 1024,
  clipMaskBytes: 64 * 1024 * 1024,
  maskCacheBytes: 64 * 1024 * 1024,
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
  /** A flip clip may start on this idle drawing and still flip back from its last frame. */
  entryIdleSha256?: string;
}

export interface PetSuiteClipPackageManifest extends PetSuitePackageManifest {
  version: 4;
  suite: PetSuitePackageManifest['suite'] & { clips: Record<string, PetPackageClip> };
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

export class InvalidPackage extends Error {
  constructor(readonly code: string, readonly path: string, readonly location?: {
    actionGroupId?: string; materialId?: string;
  }) { super(code); }
}

export function reject(code: string, path: string): never {
  throw new InvalidPackage(code, path);
}

export function parseManifest(bytes: Uint8Array): Fields {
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

  rejectDuplicateKeys(text);
  return raw;
}

export function rejectDuplicateKeys(text: string) {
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
}

/** Local and portable clips have the same playback shape. Identity and
 * ownership are checked separately for local refs and archive asset IDs. */
export function readClipShape(value: unknown, path: string): Omit<PetPackageClip, 'pages'> & { pages: unknown[] } {
  if (!record(value)) reject('invalid-clip', path);
  const { kind, width, height, fps, frameCount, columns, rows, pages, alignment, idleSha256, entryIdleSha256 } = value;
  if (kind !== 'idle' && kind !== 'flip') reject('invalid-kind', path + '.kind');
  if (kind === 'idle' ? typeof idleSha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(idleSha256)
    : idleSha256 !== undefined) reject('invalid-idle-digest', path + '.idleSha256');
  if (entryIdleSha256 !== undefined && (kind !== 'flip' || typeof entryIdleSha256 !== 'string'
    || !/^[a-f0-9]{64}$/u.test(entryIdleSha256))) reject('invalid-idle-digest', path + '.entryIdleSha256');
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
  if (![centerX, baselineY, scale].every(Number.isFinite) || typeof centerX !== 'number' || centerX < 0 || centerX > width
    || typeof baselineY !== 'number' || baselineY < 0 || baselineY > height
    || typeof scale !== 'number' || scale <= 0 || scale > 4) reject('invalid-alignment', path + '.alignment');
  return {
    kind, width, height, fps, frameCount, columns, rows, pages, alignment: { centerX, baselineY, scale },
    ...(typeof idleSha256 === 'string' ? { idleSha256 } : {}),
    ...(typeof entryIdleSha256 === 'string' ? { entryIdleSha256 } : {}),
  };
}

function readClips(value: unknown): Record<string, PetPackageClip> {
  if (!record(value) || !Object.keys(value).length) reject('missing-clips', 'suite.clips');
  const clips: Record<string, PetPackageClip> = {};
  for (const [id, input] of Object.entries(value)) {
    const path = 'suite.clips.' + id;
    if (!isPetClipId(id)) reject('invalid-clip', path);
    const clip = readClipShape(input, path);
    const pages = clip.pages.map((page, i) => {
      if (!isPetClipId(page)) reject('missing-page', path + '.pages[' + i + ']');
      return page;
    });
    clips[id] = { ...clip, pages };
  }
  return clips;
}

export function clipAllocation(clip: Pick<PetPackageClip, 'width' | 'height' | 'frameCount'> & { pages: unknown[] }) {
  const pagePixels = clip.width * clip.height * 6;
  const peakDecodedPageBytes = Math.min(2, clip.pages.length) * pagePixels * 4;
  const maskBytes = Math.ceil(clip.width * clip.height / 8) * clip.frameCount;
  return { pagePixels, peakDecodedPageBytes, maskBytes };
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

export function readPackageActionGroupText(
  group: Fields,
  materials: readonly { id: string; clipRef?: PetMaterialClipRef }[],
  clips: Record<string, PetPackageClip>,
  groupPath: string,
): { lines?: PetActionLine[]; descriptions?: PetActionDescription[] } {
  const stateGroupId = record(group.behavior) ? group.behavior.stateGroupId : undefined;
  const slot = record(group.visual) ? group.visual.slotRef : undefined;
  const headPat = typeof stateGroupId === 'string' && typeof slot === 'string' && isPetHeadPatClipSlot(stateGroupId, slot);
  function readField<T extends PetActionLine | PetActionDescription>(
    field: 'lines' | 'descriptions',
    sanitize: (value: unknown, options: ActionTextOptions<T>) => T[] | undefined,
  ): T[] | undefined {
    if (!Object.prototype.hasOwnProperty.call(group, field)) return undefined;
    const input = group[field];
    const path = `${groupPath}.${field}`;
    function invalid(suffix: string, candidate?: unknown): never {
      throw new InvalidPackage('invalid-action-text', path + suffix, {
        ...(typeof group.id === 'string' ? { actionGroupId: group.id } : {}),
        ...(record(candidate) && typeof candidate.materialId === 'string' ? { materialId: candidate.materialId } : {}),
      });
    }
    if (!Array.isArray(input)) invalid('');
    const entries = sanitize(input, {
      onInvalid: (index, issue) => invalid(`[${index}]` + (issue ? '.' + issue : ''), input[index]),
      accepts: (entry, index) => {
        if ('cues' in entry && headPat) invalid(`[${index}].cues`, entry);
        const issue = findPetActionTextReferenceIssue(entry, materials, clips);
        if (issue) invalid(`[${index}].${issue}`, entry);
        return true;
      },
    });
    return entries?.length ? entries : undefined;
  }
  const lines = readField<PetActionLine>('lines', sanitizePetActionLines);
  const descriptions = readField<PetActionDescription>('descriptions', sanitizePetActionDescriptions);
  return { ...(lines ? { lines } : {}), ...(descriptions ? { descriptions } : {}) };
}

export function readManifest(raw: Fields, sanitizeBase: (input: unknown) => PetSuitePackageManifest | null) {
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
  const actionText: ReturnType<typeof readPackageActionGroupText>[] = [];
  // Work on the private parsed JSON tree, never the caller's source bytes.
  // The shared parser preserves group/material order or refuses the package.
  for (const [g, group] of raw.suite.actionGroups.groups.entries()) {
    const groupPath = `suite.actionGroups.groups[${g}]`;
    const materials = group?.visual?.materialPool?.materials;
    if (!Array.isArray(materials)) reject('invalid-material-pool', groupPath + '.visual.materialPool');
    const ids = new Set<string>();
    const textMaterials: { id: string; clipRef?: PetMaterialClipRef }[] = [];
    for (const [m, material] of materials.entries()) {
      const path = `${groupPath}.visual.materialPool.materials[${m}]`;
      if (!record(material) || typeof material.id !== 'string' || ids.has(material.id)) reject('invalid-material', path + '.id');
      ids.add(material.id);
      const textMaterial: (typeof textMaterials)[number] = { id: material.id.trim() };
      textMaterials.push(textMaterial);
      if (!('clipRef' in material)) continue;
      if (version === 3) reject('clips-in-v3', path + '.clipRef');
      const ref = material.clipRef;
      if (!isPetMaterialClipRef(ref)) reject('invalid-clip-ref', path + '.clipRef');
      if (!Object.prototype.hasOwnProperty.call(clips, ref.id)) reject('missing-clip', path + '.clipRef.id');
      if (!isPetClipSlotAllowed(group.behavior?.stateGroupId, group.visual.slotRef, clips[ref.id]?.kind)) {
        reject('invalid-clip-slot', path + '.clipRef');
      }
      used.add(ref.id);
      bindings.push({ group: g, material: m, ref });
      textMaterial.clipRef = ref;
      delete material.clipRef;
    }
    actionText.push(readPackageActionGroupText(group, textMaterials, clips, groupPath));
    delete group.lines;
    delete group.descriptions;
  }
  for (const id of Object.keys(clips)) {
    if (!used.has(id)) reject('unbound-clip', 'suite.clips.' + id);
  }
  const originalClips = raw.suite.clips;
  delete raw.suite.clips;
  // A sender's local ownership never participates in portable content.
  // Ignore it even on older v4 exports, preserving strict checks on the rest.
  delete raw.suite.provenance;
  const base = sanitizeBase({ ...raw, version: 3 });
  if (!base) reject('invalid-manifest', 'manifest.json');
  base.suite.actionGroups.groups.forEach((group, index) => Object.assign(group, actionText[index]));
  if (version === 3) return { base, manifest: { ...base, version } as const, clips };
  checkPreserved(raw, { ...base, version }, '');
  checkPreserved(originalClips, clips, 'suite.clips');
  if (!base.suite.appearanceRefs.idle) reject('missing-idle', 'suite.appearanceRefs.idle');
  const manifest: PetSuiteClipPackageManifest = { ...base, version, suite: { ...base.suite, clips } };
  for (const { group, material, ref } of bindings) {
    manifest.suite.actionGroups.groups[group].visual.materialPool.materials[material].clipRef = ref;
  }
  return { base, manifest, clips };
}

export function measureClips(
  base: PetSuitePackageManifest, clips: Record<string, PetPackageClip>, portraits: Set<string>, idleHash: string | null,
) {
  const pages = new Set<string>();
  const budgets: ClipBudget[] = [];
  for (const [id, clip] of Object.entries(clips)) {
    const path = 'suite.clips.' + id;
    const { frameCount, kind } = clip;
    const pageCount = clip.pages.length;
    const { pagePixels, peakDecodedPageBytes, maskBytes: clipMaskBytes } = clipAllocation(clip);
    if (peakDecodedPageBytes > PET_CLIP_PACKAGE_LIMITS.peakDecodedPageBytes
      || clipMaskBytes > PET_CLIP_PACKAGE_LIMITS.clipMaskBytes) reject('clip-budget', path);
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
