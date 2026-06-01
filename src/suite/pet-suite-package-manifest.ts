import { createDefaultPetActionEditorSuiteActionGroups } from './pet-action-editor-model';
import type {
  PetActionEditorCreatedActionGroupInput,
  PetActionEditorSuiteActionGroupInput,
} from './pet-action-editor-model';
import { sanitizePetAiPersona } from '../ai/pet-ai-persona';
import type { PetVisualSlot } from '../asset-store/pet-appearance';
import {
  type PetGalleryItem,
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
import { sanitizePetSuiteProvenance } from '../state/pet-suite-policy';

export type PetSuitePackageAssetMime = 'image/png' | 'image/webp';

export type PetSuitePackageAssetRef = SuiteAssetRef | {
  type: 'package';
  assetId: string;
};

export type PetSuitePackageAppearanceRefs = Partial<Record<PetVisualSlot, PetSuitePackageAssetRef>>;

export interface PetSuitePackageManifestGalleryItem extends PetGalleryItem {
  assetRef?: PetSuitePackageAssetRef;
}

export type PetSuitePackageManifestCreatedActionGroup = Omit<PetActionEditorCreatedActionGroupInput, 'assetRef'> & {
  assetRef?: PetSuitePackageAssetRef;
};

export type PetSuitePackageManifestSuiteActionGroup = Omit<PetActionEditorSuiteActionGroupInput, 'assetRef'> & {
  assetRef?: PetSuitePackageAssetRef;
};

export interface PetSuitePackageManifestAsset {
  path: string;
  mime: PetSuitePackageAssetMime;
  sha256: string;
  size: number;
}

export type PetSuitePackageManifestAssets = Record<string, PetSuitePackageManifestAsset>;

export interface PetSuitePackageManifestSuite extends Omit<PetPortableSuite, 'appearanceRefs' | 'actionGroups' | 'createdActionGroups'> {
  appearanceRefs: PetSuitePackageAppearanceRefs;
  actionGroups?: PetSuitePackageManifestSuiteActionGroup[];
  createdActionGroups: PetSuitePackageManifestCreatedActionGroup[];
  galleryItems: PetSuitePackageManifestGalleryItem[];
}

export interface PetSuitePackageManifest {
  format: 'z-pet-suite';
  version: 1;
  suite: PetSuitePackageManifestSuite;
  assets: PetSuitePackageManifestAssets;
}

const MANIFEST_FORMAT = 'z-pet-suite';
const MANIFEST_VERSION = 1;
const SHA256_PATTERN = /^[a-f0-9]{64}$/i;
const PACKAGE_ASSET_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~-]*$/;
const PACKAGE_ASSET_PATH_PATTERN = /^assets\/[A-Za-z0-9][A-Za-z0-9._~/-]*\.(?:png|webp)$/i;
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
    suite: {
      ...suitePackage.suite,
      appearanceSources: {},
      appearanceRefs: rewriteUserRefsToPackageRefs(suitePackage.suite.appearanceRefs, assets),
      actionGroups: rewriteActionGroupsToPackageRefs(suitePackage.suite.actionGroups, assets),
      createdActionGroups: rewriteActionGroupsToPackageRefs(suitePackage.suite.createdActionGroups, assets),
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

  const candidate = value as { format?: unknown; version?: unknown; suite?: unknown; assets?: unknown };
  if (candidate.format !== MANIFEST_FORMAT || candidate.version !== MANIFEST_VERSION) {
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
    format: MANIFEST_FORMAT,
    version: MANIFEST_VERSION,
    suite,
    assets,
  };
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
    actionGroups: sanitizeManifestActionGroups(
      sanitizeActionEditorSuiteActionGroups(candidate.actionGroups, fallbackActionGroups, legacyRestDurationFallbackMs),
      candidate.actionGroups,
      assets,
    ),
    createdActionGroups,
    removedActionEditorActionGroupIds,
    triggerBindings: sanitizePetTriggerBindings(candidate.triggerBindings),
    galleryItems: sanitizeManifestGalleryItems(candidate.galleryItems, assets),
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

function sanitizeManifestActionGroups<T extends PetActionEditorCreatedActionGroupInput | PetActionEditorSuiteActionGroupInput>(
  actionGroups: T[],
  rawActionGroups: unknown,
  assets: PetSuitePackageManifestAssets,
): Array<Omit<T, 'assetRef'> & { assetRef?: PetSuitePackageAssetRef }> {
  const rawActionGroupById = Array.isArray(rawActionGroups)
    ? new Map(rawActionGroups.flatMap((rawActionGroup) => {
        if (typeof rawActionGroup !== 'object' || rawActionGroup === null) {
          return [];
        }

        const id = (rawActionGroup as { id?: unknown }).id;
        return typeof id === 'string' ? [[id, rawActionGroup]] : [];
      }))
    : new Map<string, unknown>();

  return actionGroups.map((actionGroup) => {
    const rawActionGroup = rawActionGroupById.get(actionGroup.id);
    const rawAssetRef = typeof rawActionGroup === 'object' && rawActionGroup !== null
      ? (rawActionGroup as { assetRef?: unknown }).assetRef
      : actionGroup.assetRef;
    const assetRef = sanitizeManifestActionAssetRef(rawAssetRef, assets);

    return {
      ...actionGroup,
      ...(assetRef ? { assetRef } : {}),
    };
  });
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
): PetSuitePackageManifestGalleryItem[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((item) => {
    const sanitizedItem = sanitizeManifestGalleryItem(item, assets);
    return sanitizedItem ? [sanitizedItem] : [];
  });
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
  const src = typeof candidate.src === 'string' ? candidate.src.trim() : '';
  const suiteId = typeof candidate.suiteId === 'string' ? candidate.suiteId.trim() : '';
  const assetId = typeof candidate.assetId === 'string' ? candidate.assetId.trim() : '';
  const assetRef = sanitizeManifestGalleryAssetRef(candidate.assetRef, assets)
    ?? sanitizeManifestGalleryLegacyAssetId(assetId);

  if (id.length === 0 || name.length === 0 || originalImageName.length === 0 || (!assetRef && src.length === 0)) {
    return null;
  }

  return {
    id,
    ...(assetId.length > 0 ? { assetId } : {}),
    name,
    originalImageName,
    userImageName,
    src,
    ...(suiteId.length > 0 ? { suiteId } : {}),
    ...(assetRef ? { assetRef } : {}),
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

function sanitizeManifestGalleryLegacyAssetId(assetId: string): PetSuitePackageAssetRef | undefined {
  if (assetId.startsWith('system:')) {
    return { type: 'system', assetId: assetId.slice('system:'.length) };
  }

  return undefined;
}

function sanitizeManifestAppearanceRefs(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageAppearanceRefs | null {
  if (typeof value !== 'object' || value === null) {
    return {};
  }

  const candidate = value as Partial<Record<PetVisualSlot, unknown>>;
  const sanitizedSystemAndUserRefs = sanitizeSuiteAssetRefs(value);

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

    refs[slot] = ref.type === 'package'
      ? ref
      : sanitizedSystemAndUserRefs[slot] ?? ref;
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

  return sanitizeSuiteAssetRefs({ idle: candidate }).idle;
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
  const sha256 = typeof candidate.sha256 === 'string' ? candidate.sha256.trim().toLowerCase() : '';

  if (!isSafePackageAssetPath(path)) {
    return null;
  }

  if (candidate.mime !== 'image/png' && candidate.mime !== 'image/webp') {
    return null;
  }

  if (!isMatchingPackageAssetMime(path, candidate.mime)) {
    return null;
  }

  if (!SHA256_PATTERN.test(sha256)) {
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
    sha256,
    size,
  };
}

function isSafePackageAssetId(assetId: string): boolean {
  if (assetId.length === 0 || assetId.length > 128) {
    return false;
  }

  return PACKAGE_ASSET_ID_PATTERN.test(assetId);
}

function isSafePackageAssetPath(path: string): boolean {
  if (path.length === 0 || path.length > 512 || path.includes('\0')) {
    return false;
  }

  if (path.startsWith('/') || path.includes('://') || path.includes('..')) {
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
