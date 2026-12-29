import { BUILT_IN_ASSET_REGISTRY } from '../asset-store/pet-asset-registry';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import type { PetGalleryItem, PetSuite, SuiteAssetRef } from './pet-suite-model';

export type SuiteAssetRefLocation =
  | 'appearance'
  | 'avatar'
  | 'avatar-source'
  | 'action-group-v2'
  | 'action-group'
  | 'action-group-material'
  | 'action-group-cover'
  | 'clip-page'
  | 'gallery';

export interface SuiteAssetRefUsage {
  /** Internal sheets have ownership and cleanup semantics but no gallery membership. */
  role?: 'clip-page';
  ref?: SuiteAssetRef;
  location: string;
  src?: string;
  name?: string;
}

export type SuiteAssetCatalogDiagnosticCode =
  | 'duplicate-membership'
  | 'missing-membership'
  | 'missing-bytes'
  | 'source-only-legacy'
  | 'invalid-system-ref'
  /** 形状可疑但缺少污染证据：只诊断，永不据此删除（ZP-2026-0144）。 */
  | 'contaminated-membership-suspected'
  | 'contaminated-membership-removal-planned'
  | 'contaminated-membership-removed'
  | 'contaminated-membership-already-absent'
  | 'contaminated-membership-precondition-stale'
  | 'contaminated-membership-commit-failed';

export interface SuiteAssetCatalogDiagnostic {
  code: SuiteAssetCatalogDiagnosticCode;
  assetId?: string;
  location: string;
  message: string;
  /** 被判定为错误目的地的套组（成员当前所在套组）。 */
  suiteId?: string;
  /** 证据声明的真实归属套组。 */
  ownerSuiteId?: string;
  /** 图库成员 id（与 item.location 冗余，便于直接过滤）。 */
  memberId?: string;
  /** 修复证据 id；只有经确认的修复计划才携带。 */
  evidenceId?: string;
  /** 成功移除后的持久化 revision。 */
  committedRevision?: number;
}

export interface SuiteAssetCatalogNormalization {
  galleryItems: PetGalleryItem[];
  diagnostics: SuiteAssetCatalogDiagnostic[];
  changed: boolean;
}

function isSuiteAssetRef(value: unknown): value is SuiteAssetRef {
  return typeof value === 'object'
    && value !== null
    && ((value as Partial<SuiteAssetRef>).type === 'system'
      || (value as Partial<SuiteAssetRef>).type === 'user')
    && typeof (value as Partial<SuiteAssetRef>).assetId === 'string'
    && (value as Partial<SuiteAssetRef>).assetId!.trim().length > 0;
}

function cloneRef(ref: SuiteAssetRef): SuiteAssetRef {
  return { type: ref.type, assetId: ref.assetId.trim() };
}

function refKey(ref: SuiteAssetRef): string {
  return `${ref.type}:${ref.assetId}`;
}

function refFromAssetId(assetId: string | undefined): SuiteAssetRef | undefined {
  const normalized = assetId?.trim();
  if (!normalized) return undefined;
  if (normalized.startsWith('system:')) {
    const systemAssetId = normalized.slice('system:'.length).trim();
    return systemAssetId ? { type: 'system', assetId: systemAssetId } : undefined;
  }
  if (normalized.startsWith('user:')) return { type: 'user', assetId: normalized };
  if (BUILT_IN_ASSET_REGISTRY[normalized]?.type === 'system') {
    return { type: 'system', assetId: normalized };
  }
  return undefined;
}

function resolveSource(ref: SuiteAssetRef, installedAssetRegistry: InstalledAssetRegistry): string | undefined {
  // System sources remain a runtime projection from the built-in registry;
  // they are intentionally not hydrated into canonical preferences. User
  // sources may be cached from the installed asset registry during repair.
  if (ref.type === 'system') return undefined;
  const entry = installedAssetRegistry[ref.assetId];
  return entry?.type === ref.type && entry.src.trim().length > 0 ? entry.src : undefined;
}

function refFromSrc(src: string | undefined, installedAssetRegistry: InstalledAssetRegistry): SuiteAssetRef | undefined {
  const normalized = src?.trim();
  if (!normalized) return undefined;
  for (const [assetId, entry] of Object.entries(BUILT_IN_ASSET_REGISTRY)) {
    if (entry.src === normalized) return { type: 'system', assetId };
  }
  for (const [assetId, entry] of Object.entries(installedAssetRegistry)) {
    if (entry.type === 'user' && entry.src === normalized) return { type: 'user', assetId };
  }
  return undefined;
}

function addUsage(usages: SuiteAssetRefUsage[], usage: SuiteAssetRefUsage): void {
  if (usage.ref) usage.ref = cloneRef(usage.ref);
  if (usage.src?.trim()) usage.src = usage.src.trim();
  usages.push(usage);
}

export function collectSuiteAssetRefs(suite: Pick<PetSuite, 'appearanceRefs' | 'appearanceSources' | 'actionGroupsV2' | 'actionGroups' | 'createdActionGroups' | 'actionGroupMaterialPools' | 'avatar' | 'galleryItems' | 'clips'>): SuiteAssetRefUsage[] {
  const usages: SuiteAssetRefUsage[] = [];

  for (const [id, clip] of Object.entries(suite.clips ?? {})) {
    clip.pages.forEach((ref, index) => addUsage(usages, { role: 'clip-page', ref, location: `clip-page:${id}:${index}` }));
  }

  const appearanceSlots = new Set<string>([
    ...Object.keys(suite.appearanceRefs),
    ...Object.keys(suite.appearanceSources),
  ]);
  for (const slot of appearanceSlots) {
    const ref = suite.appearanceRefs[slot as keyof typeof suite.appearanceRefs];
    const src = suite.appearanceSources[slot as keyof typeof suite.appearanceSources];
    if (ref) {
      addUsage(usages, { ref, location: `appearance:${slot}`, src, name: slot });
    } else if (src) {
      addUsage(usages, { location: `appearance-source:${slot}`, src, name: slot });
    }
  }

  if (suite.avatar) {
    addUsage(usages, { ref: suite.avatar.assetRef, location: 'avatar' });
    if (suite.avatar.source) addUsage(usages, { ref: suite.avatar.source.assetRef, location: 'avatar-source' });
  }

  for (const group of suite.actionGroupsV2?.groups ?? []) {
    for (const material of group.visual.materialPool.materials) {
      addUsage(usages, {
        ref: material.assetRef,
        location: `action-group-v2:${group.id}:${material.id}`,
        name: group.display.name,
      });
    }
  }

  for (const group of [...(suite.createdActionGroups ?? []), ...(suite.actionGroups ?? [])]) {
    if (group.assetRef) {
      addUsage(usages, { ref: group.assetRef, location: `action-group:${group.id}`, src: group.imageSrc, name: group.name });
    } else if (group.imageSrc) {
      addUsage(usages, { location: `action-group-source:${group.id}`, src: group.imageSrc, name: group.name });
    }
  }

  for (const pool of suite.actionGroupMaterialPools ?? []) {
    if (pool.coverAssetRef) addUsage(usages, { ref: pool.coverAssetRef, location: `action-group-cover:${pool.actionGroupId}` });
    for (const material of pool.materialRefs) {
      addUsage(usages, { ref: material.assetRef, location: `action-group-material:${pool.actionGroupId}`, name: material.label });
    }
  }

  for (const item of suite.galleryItems) {
    const ref = isSuiteAssetRef((item as PetGalleryItem & { assetRef?: unknown }).assetRef)
      ? cloneRef((item as PetGalleryItem & { assetRef: SuiteAssetRef }).assetRef)
      : refFromAssetId(item.assetId);
    addUsage(usages, { ...(ref ? { ref } : {}), location: `gallery:${item.id}`, src: item.src, name: item.userImageName || item.name });
  }

  return usages;
}

function createDiagnostic(
  diagnostics: SuiteAssetCatalogDiagnostic[],
  diagnostic: SuiteAssetCatalogDiagnostic,
): void {
  const key = `${diagnostic.code}:${diagnostic.assetId ?? ''}:${diagnostic.location}`;
  if (diagnostics.some((entry) => `${entry.code}:${entry.assetId ?? ''}:${entry.location}` === key)) return;
  diagnostics.push(diagnostic);
}

function createGeneratedGalleryId(suiteId: string, assetId: string, existingIds: Set<string>): string {
  const slug = assetId.replace(/[^A-Za-z0-9._~-]+/g, '-').replace(/^-+|-+$/g, '') || 'asset';
  const base = `${suiteId}-asset-${slug}`;
  let id = base;
  let suffix = 2;
  while (existingIds.has(id)) id = `${base}-${suffix++}`;
  return id;
}

function createGeneratedGalleryItem(
  suite: Pick<PetSuite, 'id'>,
  ref: SuiteAssetRef,
  source: string,
  usage: SuiteAssetRefUsage | undefined,
  existingIds: Set<string>,
): PetGalleryItem {
  const label = usage?.name?.trim() || ref.assetId.split('/').pop() || ref.assetId;
  const id = createGeneratedGalleryId(suite.id, ref.assetId, existingIds);
  return {
    id,
    assetRef: cloneRef(ref),
    assetId: ref.assetId,
    name: label,
    originalImageName: label,
    userImageName: usage?.name?.trim() ?? '',
    src: source,
    suiteId: suite.id,
  };
}

export function normalizeSuiteGalleryCatalog(
  suite: Pick<PetSuite, 'id' | 'appearanceRefs' | 'appearanceSources' | 'actionGroupsV2' | 'actionGroups' | 'createdActionGroups' | 'actionGroupMaterialPools' | 'avatar' | 'galleryItems' | 'clips'>,
  options: { installedAssetRegistry?: InstalledAssetRegistry } = {},
): SuiteAssetCatalogNormalization {
  const installedAssetRegistry = options.installedAssetRegistry ?? {};
  const diagnostics: SuiteAssetCatalogDiagnostic[] = [];
  const galleryItems: PetGalleryItem[] = [];
  const membershipKeys = new Set<string>();
  const existingIds = new Set<string>();
  const usages = collectSuiteAssetRefs(suite).filter(usage => usage.role !== 'clip-page');
  const refsBySource = new Map<string, SuiteAssetRef>();
  const sourceByRef = new Map<string, string>();
  for (const usage of usages) {
    if (usage.ref?.type === 'user' && usage.src) {
      refsBySource.set(usage.src, cloneRef(usage.ref));
      const key = refKey(usage.ref);
      if (!sourceByRef.has(key)) sourceByRef.set(key, usage.src);
    }
  }

  for (const item of suite.galleryItems) {
    const legacyItem = item as PetGalleryItem & { assetRef?: unknown };
    const ref = isSuiteAssetRef(legacyItem.assetRef)
      ? cloneRef(legacyItem.assetRef)
      : refFromAssetId(item.assetId)
        ?? refFromSrc(item.src, installedAssetRegistry)
        ?? refsBySource.get(item.src.trim());

    if (!ref) {
      galleryItems.push({ ...item });
      existingIds.add(item.id);
      createDiagnostic(diagnostics, {
        code: 'source-only-legacy',
        location: `gallery:${item.id}`,
        message: 'Gallery item has no stable suite asset reference and remains a migration candidate.',
      });
      continue;
    }

    const key = refKey(ref);
    // Stable user refs are the source of truth for runtime URLs. The stored
    // `src` can point at the pre-profile-migration AppData location, so prefer
    // the current installed registry before retaining any persisted source.
    const hydratedSource = resolveSource(ref, installedAssetRegistry)
      || sourceByRef.get(key)
      || item.src.trim()
      || '';
    if (membershipKeys.has(key)) {
      const firstIndex = galleryItems.findIndex((candidate) => {
        const candidateRef = isSuiteAssetRef(candidate.assetRef)
          ? candidate.assetRef
          : refFromAssetId(candidate.assetId);
        return candidateRef ? refKey(candidateRef) === key : false;
      });
      if (firstIndex >= 0 && !galleryItems[firstIndex].src && hydratedSource) {
        galleryItems[firstIndex] = { ...galleryItems[firstIndex], src: hydratedSource };
      }
      createDiagnostic(diagnostics, {
        code: 'duplicate-membership',
        assetId: ref.assetId,
        location: `gallery:${item.id}`,
        message: 'Duplicate gallery membership was ignored in favor of the first record.',
      });
      continue;
    }

    membershipKeys.add(key);
    existingIds.add(item.id);
    const normalizedItem: PetGalleryItem = {
      ...item,
      src: hydratedSource,
      ...(item.assetId ? {} : { assetId: ref.assetId }),
      ...(ref.type === 'user' && !item.assetRef ? { assetRef: cloneRef(ref) } : {}),
      ...(item.suiteId ? { suiteId: item.suiteId } : {}),
    };
    galleryItems.push(normalizedItem);

    if (ref.type === 'system' && !BUILT_IN_ASSET_REGISTRY[ref.assetId]) {
      createDiagnostic(diagnostics, {
        code: 'invalid-system-ref',
        assetId: ref.assetId,
        location: `gallery:${item.id}`,
        message: 'System gallery reference is not present in the built-in asset registry.',
      });
    }
    if (ref.type === 'user' && !installedAssetRegistry[ref.assetId]) {
      createDiagnostic(diagnostics, {
        code: 'missing-bytes',
        assetId: ref.assetId,
        location: `gallery:${item.id}`,
        message: 'User gallery reference has no installed asset-store entry.',
      });
    }
  }

  const usageByKey = new Map<string, SuiteAssetRefUsage>();
  for (const usage of usages) {
    if (!usage.ref) {
      createDiagnostic(diagnostics, {
        code: 'source-only-legacy',
        location: usage.location,
        message: 'Persisted image source has no stable suite asset reference.',
      });
      continue;
    }
    const key = refKey(usage.ref);
    if (!usageByKey.has(key)) usageByKey.set(key, usage);
    if (usage.ref.type === 'system' && !BUILT_IN_ASSET_REGISTRY[usage.ref.assetId]) {
      createDiagnostic(diagnostics, {
        code: 'invalid-system-ref',
        assetId: usage.ref.assetId,
        location: usage.location,
        message: 'System reference is not present in the built-in asset registry.',
      });
    }
  }

  for (const [key, usage] of usageByKey) {
    if (!usage.ref || usage.ref.type !== 'user' || membershipKeys.has(key)) continue;
    const source = sourceByRef.get(key) || resolveSource(usage.ref, installedAssetRegistry) || '';
    if (!source) {
      createDiagnostic(diagnostics, {
        code: 'missing-membership',
        assetId: usage.ref.assetId,
        location: usage.location,
        message: 'Referenced user asset has no gallery membership and cannot be reconstructed without asset bytes.',
      });
      createDiagnostic(diagnostics, {
        code: 'missing-bytes',
        assetId: usage.ref.assetId,
        location: usage.location,
        message: 'Referenced user asset is absent from the installed asset store.',
      });
      const item = createGeneratedGalleryItem(suite, usage.ref, source, usage, existingIds);
      galleryItems.push(item);
      existingIds.add(item.id);
      membershipKeys.add(key);
      continue;
    }
    const item = createGeneratedGalleryItem(suite, usage.ref, source, usage, existingIds);
    galleryItems.push(item);
    existingIds.add(item.id);
    membershipKeys.add(key);
  }

  const changed = galleryItems.length !== suite.galleryItems.length
    || galleryItems.some((item, index) => {
      const previous = suite.galleryItems[index];
      return !previous
        || previous.id !== item.id
        || previous.assetId !== item.assetId
        || previous.assetRef?.type !== item.assetRef?.type
        || previous.assetRef?.assetId !== item.assetRef?.assetId
        || previous.name !== item.name
        || previous.originalImageName !== item.originalImageName
        || previous.userImageName !== item.userImageName
        || previous.src !== item.src
        || previous.suiteId !== item.suiteId;
    });

  return { galleryItems, diagnostics, changed };
}
