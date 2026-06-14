import { createDefaultPetActionEditorSuiteActionGroups } from './pet-action-editor-model';
import type {
  PetActionEditorCreatedActionGroupInput,
  PetActionEditorSuiteActionGroupInput,
} from './pet-action-editor-model';
import { sanitizePetAiPersona } from '../ai/pet-ai-persona';
import type { PetVisualSlot } from '../asset-store/pet-appearance';
import {
  type PetGalleryItem,
  type PetActionGroupMaterialPool,
  type PetActionGroupMaterialRef,
  type PetPortableSuite,
  type PetSuitePackage,
  type SuiteAssetRef,
  resolveActionEditorActionGroupSettingsValue,
  sanitizeActionEditorActionGroupSettings,
  sanitizeActionEditorSuiteActionGroups,
  sanitizeCreatedActionGroups,
  sanitizeRemovedActionEditorActionGroupIds,
  sanitizeRestConfig,
  sanitizeSchedulerConfig,
  sanitizePetTriggerBindings,
  sanitizeSuiteAssetRefs,
} from '../state/pet-preferences';
import { BUILT_IN_ASSET_REGISTRY } from '../asset-store/pet-asset-registry';
import { sanitizePetSuiteProvenance } from '../state/pet-suite-policy';
import {
  ZPET_PACKAGE_FORMAT,
  ZPET_PACKAGE_LIMITS,
  ZPET_PACKAGE_VERSION,
} from './pet-suite-package-format';

export type PetSuitePackageAssetMime = 'image/png' | 'image/webp';

export type PetSuitePackageAssetRef = SuiteAssetRef | {
  type: 'package';
  assetId: string;
};

export type PetSuitePackageAppearanceRefs = Partial<Record<PetVisualSlot, PetSuitePackageAssetRef>>;

export interface PetSuitePackageManifestGalleryItem {
  id: string;
  name: string;
  originalImageName: string;
  userImageName: string;
  assetRef?: PetSuitePackageAssetRef;
}

export type PetSuitePackageManifestCreatedActionGroup = Omit<PetActionEditorCreatedActionGroupInput, 'assetRef'> & {
  assetRef?: PetSuitePackageAssetRef;
};

export type PetSuitePackageManifestSuiteActionGroup = Omit<PetActionEditorSuiteActionGroupInput, 'assetRef'> & {
  assetRef?: PetSuitePackageAssetRef;
};

export type PetSuitePackageManifestActionGroupMaterialRef = Omit<PetActionGroupMaterialRef, 'assetRef'> & {
  assetRef: PetSuitePackageAssetRef;
};

export type PetSuitePackageManifestActionGroupMaterialPool = Omit<PetActionGroupMaterialPool, 'coverAssetRef' | 'materialRefs'> & {
  coverAssetRef: PetSuitePackageAssetRef | null;
  materialRefs: PetSuitePackageManifestActionGroupMaterialRef[];
};

export interface PetSuitePackageManifestAsset {
  path: string;
  mime: PetSuitePackageAssetMime;
  size: number;
}

export type PetSuitePackageManifestAssets = Record<string, PetSuitePackageManifestAsset>;

export interface PetSuitePackageMetadata {
  id: string;
  name: string;
  author: string;
  version: string;
  description: string;
}

export interface PetSuitePackageManifestSuite extends Omit<PetPortableSuite, 'appearanceRefs' | 'actionGroups' | 'createdActionGroups' | 'actionGroupMaterialPools' | 'galleryItems'> {
  appearanceRefs: PetSuitePackageAppearanceRefs;
  actionGroups?: PetSuitePackageManifestSuiteActionGroup[];
  createdActionGroups: PetSuitePackageManifestCreatedActionGroup[];
  actionGroupMaterialPools?: PetSuitePackageManifestActionGroupMaterialPool[];
  galleryItems: PetSuitePackageManifestGalleryItem[];
}

export interface PetSuitePackageManifest {
  format: 'zpet';
  version: 1;
  metadata: PetSuitePackageMetadata;
  suite: PetSuitePackageManifestSuite;
  assets: PetSuitePackageManifestAssets;
}

const PACKAGE_ASSET_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~-]*$/;
const PACKAGE_ASSET_PATH_PATTERN = /^assets\/[A-Za-z0-9][A-Za-z0-9._~/-]*\.(?:png|webp)$/i;
const PACKAGE_METADATA_ID_PATTERN = /^[A-Za-z0-9._~-]+$/;
const URL_PROTOCOL_PATTERN = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const ABSOLUTE_PATH_PATTERN = /^(?:\/|[A-Za-z]:[\\/])/;
const SUPPORTED_VISUAL_SLOTS = [
  'idle',
  'working',
  'rest-phone',
  'rest-tiptoe',
  'rest-popsicle',
  'rest-looking',
  'feedback-head-pat',
  'feedback-shy',
  'feedback-phone-call',
  'feedback-thinking',
  'expression',
  'expression-singing',
  'expression-crying',
  'expression-angry',
  'expression-happy',
  'expression-sleepy',
  'expression-smug',
  'expression-confused',
] as const satisfies readonly PetVisualSlot[];

export function createPetSuitePackageManifest(
  suitePackage: PetSuitePackage,
  assets: PetSuitePackageManifestAssets = {},
): PetSuitePackageManifest | null {
  return sanitizePetSuitePackageManifest({
    format: suitePackage.format,
    version: suitePackage.version,
    metadata: suitePackage.metadata,
    suite: {
      ...suitePackage.suite,
      appearanceSources: {},
      appearanceRefs: rewriteUserRefsToPackageRefs(suitePackage.suite.appearanceRefs, assets),
      actionGroups: rewriteActionGroupsToPackageRefs(suitePackage.suite.actionGroups, assets),
      createdActionGroups: rewriteActionGroupsToPackageRefs(suitePackage.suite.createdActionGroups, assets),
      actionGroupMaterialPools: rewriteActionGroupMaterialPoolsToPackageRefs(suitePackage.suite.actionGroupMaterialPools ?? [], assets),
      galleryItems: rewriteGalleryItemsToPackageRefs(suitePackage.suite.galleryItems, assets),
    },
    assets,
  });
}

export function parsePetSuitePackageManifestJson(json: string): PetSuitePackageManifest | null {
  try {
    return sanitizePetSuitePackageManifest(JSON.parse(json));
  } catch {
    return null;
  }
}

export function serializePetSuitePackageManifest(manifest: PetSuitePackageManifest): string {
  return JSON.stringify(manifest, null, 2);
}

type ManifestActionGroup<T> = Omit<T, 'assetRef'> & { assetRef?: PetSuitePackageAssetRef };

export function sanitizePetSuitePackageManifest(value: unknown): PetSuitePackageManifest | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as { format?: unknown; version?: unknown; metadata?: unknown; suite?: unknown; assets?: unknown };
  if (candidate.format !== ZPET_PACKAGE_FORMAT || candidate.version !== ZPET_PACKAGE_VERSION) {
    return null;
  }

  const metadata = sanitizePackageMetadata(candidate.metadata);
  if (!metadata) {
    return null;
  }

  const assets = sanitizeManifestAssets(candidate.assets);
  if (!assets) {
    return null;
  }

  const suite = sanitizeManifestSuite(candidate.suite, assets);
  if (!suite) {
    return null;
  }

  return {
    format: ZPET_PACKAGE_FORMAT,
    version: ZPET_PACKAGE_VERSION,
    metadata,
    suite,
    assets,
  };
}

export function sanitizePackageMetadata(value: unknown): PetSuitePackageMetadata | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }

  const candidate = value as Partial<Record<keyof PetSuitePackageMetadata, unknown>>;
  const id = sanitizePackageMetadataText(candidate.id, ZPET_PACKAGE_LIMITS.metadataTextMaxLength);
  const name = sanitizePackageMetadataText(candidate.name, ZPET_PACKAGE_LIMITS.metadataTextMaxLength);
  if (!id || !name || !PACKAGE_METADATA_ID_PATTERN.test(id)) {
    return null;
  }

  return {
    id,
    name,
    author: sanitizePackageMetadataText(candidate.author, ZPET_PACKAGE_LIMITS.metadataTextMaxLength) ?? '',
    version: sanitizePackageMetadataText(candidate.version, ZPET_PACKAGE_LIMITS.metadataVersionMaxLength) ?? '',
    description: sanitizePackageMetadataText(candidate.description, ZPET_PACKAGE_LIMITS.metadataDescriptionMaxLength) ?? '',
  };
}

function sanitizePackageMetadataText(value: unknown, maxLength: number): string | null {
  if (value === undefined) {
    return null;
  }
  if (typeof value !== 'string') {
    return null;
  }

  const text = value.trim();
  if (
    text.length === 0 ||
    text.length > maxLength ||
    containsUnsafePortableText(text)
  ) {
    return null;
  }

  return text;
}

function containsUnsafePortableText(value: string): boolean {
  return /[\u0000-\u001f\u007f]/u.test(value)
    || URL_PROTOCOL_PATTERN.test(value)
    || ABSOLUTE_PATH_PATTERN.test(value)
    || /(?:api[_-]?key|access[_-]?token|bearer\s+|password\s*=|secret[_-]?key)/iu.test(value);
}

function rewriteUserRefsToPackageRefs(
  refs: PetPortableSuite['appearanceRefs'],
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageAppearanceRefs {
  const assetIds = Object.keys(assets);

  return SUPPORTED_VISUAL_SLOTS.reduce<PetSuitePackageAppearanceRefs>((rewrittenRefs, slot) => {
    const ref = refs[slot];
    if (!ref) {
      return rewrittenRefs;
    }

    if (ref.type === 'system') {
      rewrittenRefs[slot] = { ...ref };
      return rewrittenRefs;
    }

    const matchingPackageAssetId = assetIds.find((assetId) => ref.assetId.endsWith(`/${assetId}`));
    if (matchingPackageAssetId) {
      rewrittenRefs[slot] = { type: 'package', assetId: matchingPackageAssetId };
    }

    return rewrittenRefs;
  }, {});
}

function sanitizeManifestSuite(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageManifestSuite | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as Partial<PetSuitePackageManifestSuite>;
  const appearanceRefs = sanitizeManifestAppearanceRefs(candidate.appearanceRefs, assets);
  if (!appearanceRefs) {
    return null;
  }

  const sanitizedPersona = candidate.aiPersona === undefined
    ? undefined
    : sanitizePetAiPersona(candidate.aiPersona);

  const legacyRestDurationFallbackMs = candidate.restConfig === undefined
    ? undefined
    : sanitizeRestConfig(candidate.restConfig).restDurationMs;
  const actionEditorActionGroupSettings = sanitizeActionEditorActionGroupSettings(resolveActionEditorActionGroupSettingsValue(candidate));
  const actionGroupDurationSettings = applyLegacyRestDurationFallbackToManifestSettings(
    actionEditorActionGroupSettings,
    candidate.actionGroups === undefined ? legacyRestDurationFallbackMs : undefined,
  );
  const createdActionGroups = sanitizeManifestActionGroups(
    sanitizeCreatedActionGroups(candidate.createdActionGroups, legacyRestDurationFallbackMs),
    candidate.createdActionGroups,
    assets,
  );
  if (!createdActionGroups) {
    return null;
  }
  const removedActionEditorActionGroupIds = sanitizeRemovedActionEditorActionGroupIds(candidate.removedActionEditorActionGroupIds);
  const fallbackCreatedActionGroups = createdActionGroups.flatMap((group) => {
    if (group.assetRef?.type === 'package') {
      const { assetRef: _assetRef, ...withoutPackageRef } = group;
      return [withoutPackageRef];
    }

    return [group];
  });
  const fallbackActionGroups = createDefaultPetActionEditorSuiteActionGroups({
    actionGroupSettings: actionGroupDurationSettings,
    createdActionGroups: fallbackCreatedActionGroups,
    removedActionEditorActionGroupIds,
  }).filter((group) => group.id === 'idle' || group.source === 'user');
  const actionGroups = sanitizeManifestActionGroups(
    sanitizeActionEditorSuiteActionGroups(candidate.actionGroups, fallbackActionGroups, legacyRestDurationFallbackMs),
    candidate.actionGroups,
    assets,
  );
  if (!actionGroups) {
    return null;
  }

  const actionGroupMaterialPools = sanitizeManifestActionGroupMaterialPools(candidate.actionGroupMaterialPools, assets);
  if (!actionGroupMaterialPools) {
    return null;
  }

  const galleryItems = sanitizeManifestGalleryItems(candidate.galleryItems, assets);
  if (!galleryItems) {
    return null;
  }

  return {
    name: typeof candidate.name === 'string' && candidate.name.trim().length > 0
      ? candidate.name.trim()
      : 'Imported Pet',
    ...(candidate.provenance === undefined
      ? {}
      : { provenance: sanitizePetSuiteProvenance(candidate.provenance, 'portable-suite') }),
    schedulerConfig: sanitizeSchedulerConfig(candidate.schedulerConfig, candidate.restConfig),
    appearanceSources: {},
    appearanceRefs,
    actionEditorActionGroupSettings,
    actionGroups,
    createdActionGroups,
    actionGroupMaterialPools,
    removedActionEditorActionGroupIds,
    triggerBindings: sanitizePetTriggerBindings(candidate.triggerBindings),
    galleryItems,
    ...(sanitizedPersona ? { aiPersona: sanitizedPersona } : {}),
  };
}

function applyLegacyRestDurationFallbackToManifestSettings(
  settings: ReturnType<typeof sanitizeActionEditorActionGroupSettings>,
  fallbackDurationMs: number | undefined,
): ReturnType<typeof sanitizeActionEditorActionGroupSettings> {
  if (fallbackDurationMs === undefined) {
    return settings;
  }

  return SUPPORTED_VISUAL_SLOTS.reduce<ReturnType<typeof sanitizeActionEditorActionGroupSettings>>((nextSettings, slot) => {
    const existingSetting = nextSettings[slot];

    if (
      slot.startsWith('rest-') &&
      (!existingSetting || typeof existingSetting.durationMs !== 'number')
    ) {
      nextSettings[slot] = {
        durationMs: fallbackDurationMs,
        selectedAppliedActionId: existingSetting?.selectedAppliedActionId ?? null,
      };
    }

    return nextSettings;
  }, { ...settings });
}

function rewriteGalleryItemsToPackageRefs(
  galleryItems: PetGalleryItem[],
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageManifestGalleryItem[] {
  const assetIds = Object.keys(assets);

  return galleryItems.map((item) => {
    if (item.assetId?.startsWith('system:')) {
      return {
        ...item,
        assetRef: { type: 'system', assetId: item.assetId.slice('system:'.length) },
      };
    }

    if (item.assetId?.startsWith('user:')) {
      const matchingPackageAssetId = assetIds.find((assetId) => item.assetId?.endsWith(`/${assetId}`));
      if (matchingPackageAssetId) {
        return {
          ...item,
          assetRef: { type: 'package', assetId: matchingPackageAssetId },
        };
      }
    }

    return { ...item };
  });
}

function rewriteActionGroupsToPackageRefs<
  T extends PetActionEditorCreatedActionGroupInput | PetActionEditorSuiteActionGroupInput,
>(
  actionGroups: T[] | undefined,
  assets: PetSuitePackageManifestAssets,
): Array<ManifestActionGroup<T>> | undefined {
  if (!actionGroups) {
    return undefined;
  }

  const assetIds = Object.keys(assets);

  return actionGroups.map((actionGroup) => {
    const { assetRef: _assetRef, imageSrc: _imageSrc, ...portableActionGroup } = actionGroup;

    if (!actionGroup.assetRef) {
      return { ...actionGroup };
    }

    if (actionGroup.assetRef.type === 'system') {
      return {
        ...portableActionGroup,
        assetRef: { ...actionGroup.assetRef },
      } as ManifestActionGroup<T>;
    }

    const matchingPackageAssetId = assetIds.find((assetId) => actionGroup.assetRef?.assetId.endsWith(`/${assetId}`));

    if (!matchingPackageAssetId) {
      const { assetRef: _assetRef, ...withoutAssetRef } = actionGroup;
      return withoutAssetRef;
    }

    return {
      ...portableActionGroup,
      assetRef: { type: 'package', assetId: matchingPackageAssetId },
    } as ManifestActionGroup<T>;
  });
}

function rewriteActionGroupMaterialPoolsToPackageRefs(
  pools: PetActionGroupMaterialPool[],
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageManifestActionGroupMaterialPool[] {
  return pools.map((pool) => ({
    actionGroupId: pool.actionGroupId,
    coverAssetRef: rewriteMaterialPoolAssetRefToPackageRef(pool.coverAssetRef, assets),
    materialRefs: pool.materialRefs.flatMap((materialRef) => {
      const assetRef = rewriteMaterialPoolAssetRefToPackageRef(materialRef.assetRef, assets);
      return assetRef
        ? [{
            assetRef,
            enabled: materialRef.enabled,
            ...(materialRef.label ? { label: materialRef.label } : {}),
          }]
        : [];
    }),
  }));
}

function rewriteMaterialPoolAssetRefToPackageRef(
  ref: SuiteAssetRef | null,
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageAssetRef | null {
  if (!ref) {
    return null;
  }

  if (ref.type === 'system') {
    return { ...ref };
  }

  const matchingPackageAssetId = Object.keys(assets).find((assetId) => ref.assetId.endsWith(`/${assetId}`));
  return matchingPackageAssetId ? { type: 'package', assetId: matchingPackageAssetId } : null;
}

function sanitizeManifestActionGroups<T extends PetActionEditorCreatedActionGroupInput | PetActionEditorSuiteActionGroupInput>(
  actionGroups: T[],
  rawActionGroups: unknown,
  assets: PetSuitePackageManifestAssets,
): Array<Omit<T, 'assetRef'> & { assetRef?: PetSuitePackageAssetRef }> | null {
  const rawActionGroupById = Array.isArray(rawActionGroups)
    ? new Map(rawActionGroups.flatMap((rawActionGroup) => {
        if (typeof rawActionGroup !== 'object' || rawActionGroup === null) {
          return [];
        }

        const id = (rawActionGroup as { id?: unknown }).id;
        return typeof id === 'string' ? [[id, rawActionGroup]] : [];
      }))
    : new Map<string, unknown>();

  return actionGroups.reduce<Array<Omit<T, 'assetRef'> & { assetRef?: PetSuitePackageAssetRef }> | null>((groups, actionGroup) => {
    if (groups === null) {
      return null;
    }

    const rawActionGroup = rawActionGroupById.get(actionGroup.id);
    const hasRawActionGroup = typeof rawActionGroup === 'object' && rawActionGroup !== null;
    const hasRawAssetRef = hasRawActionGroup && Object.prototype.hasOwnProperty.call(rawActionGroup, 'assetRef');
    const rawAssetRef = hasRawAssetRef
      ? (rawActionGroup as { assetRef?: unknown }).assetRef
      : actionGroup.assetRef;
    const assetRef = sanitizeManifestActionAssetRef(rawAssetRef, assets);

    if (hasRawAssetRef && !assetRef) {
      return null;
    }

    groups.push({
      ...actionGroup,
      ...(assetRef ? { assetRef } : {}),
    });

    return groups;
  }, []);
}

function sanitizeManifestActionGroupMaterialPools(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageManifestActionGroupMaterialPool[] | null {
  if (!Array.isArray(value)) {
    return [];
  }

  const seenActionGroupIds = new Set<string>();
  return value.reduce<PetSuitePackageManifestActionGroupMaterialPool[] | null>((pools, candidate) => {
    if (pools === null) {
      return null;
    }

    const pool = sanitizeManifestActionGroupMaterialPool(candidate, assets);
    if (!pool) {
      return null;
    }

    if (!seenActionGroupIds.has(pool.actionGroupId)) {
      pools.push(pool);
      seenActionGroupIds.add(pool.actionGroupId);
    }

    return pools;
  }, []);
}

function sanitizeManifestActionGroupMaterialPool(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageManifestActionGroupMaterialPool | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as Partial<PetSuitePackageManifestActionGroupMaterialPool>;
  const actionGroupId = typeof candidate.actionGroupId === 'string'
    ? candidate.actionGroupId.trim()
    : '';
  if (actionGroupId.length === 0 || !Array.isArray(candidate.materialRefs)) {
    return null;
  }

  const coverAssetRef = candidate.coverAssetRef === null || candidate.coverAssetRef === undefined
    ? null
    : sanitizeManifestActionAssetRef(candidate.coverAssetRef, assets);
  if (candidate.coverAssetRef !== null && candidate.coverAssetRef !== undefined && !coverAssetRef) {
    return null;
  }

  const materialRefs = candidate.materialRefs.reduce<PetSuitePackageManifestActionGroupMaterialRef[] | null>((refs, materialRef) => {
    if (refs === null) {
      return null;
    }

    const sanitizedRef = sanitizeManifestActionGroupMaterialRef(materialRef, assets);
    if (!sanitizedRef) {
      return null;
    }

    refs.push(sanitizedRef);
    return refs;
  }, []);

  return materialRefs
    ? {
        actionGroupId,
        coverAssetRef: coverAssetRef ?? null,
        materialRefs,
      }
    : null;
}

function sanitizeManifestActionGroupMaterialRef(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageManifestActionGroupMaterialRef | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as Partial<PetSuitePackageManifestActionGroupMaterialRef>;
  const assetRef = sanitizeManifestActionAssetRef(candidate.assetRef, assets);
  if (!assetRef || typeof candidate.enabled !== 'boolean') {
    return null;
  }

  const label = typeof candidate.label === 'string' ? candidate.label.trim() : '';
  return {
    assetRef,
    enabled: candidate.enabled,
    ...(label.length > 0 ? { label } : {}),
  };
}

function sanitizeManifestActionAssetRef(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageAssetRef | undefined {
  const ref = sanitizeManifestAppearanceRef(value);
  if (!ref) {
    return undefined;
  }

  if (ref.type === 'package' && !assets[ref.assetId]) {
    return undefined;
  }

  return ref;
}

function sanitizeManifestGalleryItems(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageManifestGalleryItem[] | null {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.reduce<PetSuitePackageManifestGalleryItem[] | null>((items, item) => {
    if (items === null) {
      return null;
    }

    const hasRawAssetRef = typeof item === 'object'
      && item !== null
      && Object.prototype.hasOwnProperty.call(item, 'assetRef');
    const sanitizedItem = sanitizeManifestGalleryItem(item, assets);
    if (!sanitizedItem) {
      return hasRawAssetRef ? null : items;
    }

    items.push(sanitizedItem);
    return items;
  }, []);
}

function sanitizeManifestGalleryItem(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageManifestGalleryItem | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as Partial<PetSuitePackageManifestGalleryItem>;
  const id = typeof candidate.id === 'string' ? candidate.id.trim() : '';
  const name = typeof candidate.name === 'string' ? candidate.name.trim() : '';
  const originalImageName = typeof candidate.originalImageName === 'string' ? candidate.originalImageName.trim() : '';
  const userImageName = typeof candidate.userImageName === 'string' ? candidate.userImageName.trim() : '';
  const assetRef = sanitizeManifestGalleryAssetRef(candidate.assetRef, assets);

  if (id.length === 0 || name.length === 0 || originalImageName.length === 0 || !assetRef) {
    return null;
  }

  return {
    id,
    name,
    originalImageName,
    userImageName,
    assetRef,
  };
}

function sanitizeManifestGalleryAssetRef(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageAssetRef | undefined {
  const ref = sanitizeManifestAppearanceRef(value);
  if (!ref) {
    return undefined;
  }

  if (ref.type === 'package' && !assets[ref.assetId]) {
    return undefined;
  }

  return ref;
}

function sanitizeManifestAppearanceRefs(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageAppearanceRefs | null {
  if (typeof value !== 'object' || value === null) {
    return {};
  }

  const candidate = value as Partial<Record<PetVisualSlot, unknown>>;
  return SUPPORTED_VISUAL_SLOTS.reduce<PetSuitePackageAppearanceRefs | null>((refs, slot) => {
    if (refs === null) {
      return null;
    }

    const rawRef = candidate[slot];
    if (rawRef === undefined) {
      return refs;
    }

    const ref = sanitizeManifestAppearanceRef(rawRef);
    if (!ref) {
      return null;
    }

    if (ref.type === 'package' && !assets[ref.assetId]) {
      return null;
    }

    refs[slot] = ref;
    return refs;
  }, {});
}

function sanitizeManifestAppearanceRef(value: unknown): PetSuitePackageAssetRef | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  const candidate = value as Partial<PetSuitePackageAssetRef>;
  if (candidate.type === 'package') {
    const assetId = typeof candidate.assetId === 'string' ? candidate.assetId.trim() : '';
    return isSafePackageAssetId(assetId) ? { type: 'package', assetId } : undefined;
  }

  if (candidate.type === 'system') {
    const assetId = typeof candidate.assetId === 'string' ? candidate.assetId.trim() : '';
    if (!BUILT_IN_ASSET_REGISTRY[assetId]) {
      return undefined;
    }
    return sanitizeSuiteAssetRefs({ idle: { type: 'system', assetId } }).idle;
  }

  return undefined;
}

function sanitizeManifestAssets(value: unknown): PetSuitePackageManifestAssets | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }

  return Object.entries(value as Record<string, unknown>).reduce<PetSuitePackageManifestAssets | null>((assets, [rawAssetId, rawAsset]) => {
    if (assets === null) {
      return null;
    }

    const assetId = rawAssetId.trim();
    const asset = sanitizeManifestAsset(rawAsset);
    if (!isSafePackageAssetId(assetId) || !asset) {
      return null;
    }

    assets[assetId] = asset;
    return assets;
  }, {});
}

function sanitizeManifestAsset(value: unknown): PetSuitePackageManifestAsset | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as Partial<PetSuitePackageManifestAsset>;
  const path = typeof candidate.path === 'string' ? candidate.path.trim() : '';

  if (!isSafePackageAssetPath(path)) {
    return null;
  }

  if (candidate.mime !== 'image/png' && candidate.mime !== 'image/webp') {
    return null;
  }

  if (!isMatchingPackageAssetMime(path, candidate.mime)) {
    return null;
  }

  if (typeof candidate.size !== 'number' || !Number.isFinite(candidate.size)) {
    return null;
  }

  const size = Math.round(candidate.size);
  if (size <= 0) {
    return null;
  }

  return {
    path,
    mime: candidate.mime,
    size,
  };
}

function isSafePackageAssetId(assetId: string): boolean {
  if (assetId.length === 0 || assetId.length > ZPET_PACKAGE_LIMITS.assetIdMaxLength) {
    return false;
  }

  return PACKAGE_ASSET_ID_PATTERN.test(assetId);
}

function isSafePackageAssetPath(path: string): boolean {
  if (path.length === 0 || path.length > ZPET_PACKAGE_LIMITS.pathMaxLength || path.includes('\0')) {
    return false;
  }

  if (
    path.startsWith('/')
    || URL_PROTOCOL_PATTERN.test(path)
    || path.includes('\\')
    || path.split('/').some((segment) => segment.length === 0 || segment === '.' || segment === '..')
  ) {
    return false;
  }

  return PACKAGE_ASSET_PATH_PATTERN.test(path);
}

function isMatchingPackageAssetMime(path: string, mime: PetSuitePackageAssetMime): boolean {
  const normalizedPath = path.toLowerCase();

  if (normalizedPath.endsWith('.png')) {
    return mime === 'image/png';
  }

  return mime === 'image/webp';
}
