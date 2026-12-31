import { isBuiltinPetSuite, isBuiltinPetSuiteId } from './pet-suite-policy';
import type { PetVisualSlot } from '../asset-store/pet-appearance';
import type {
  PetActionEditorCreatedActionGroupInput,
  PetActionEditorSuiteActionGroupInput,
} from '../suite/pet-action-editor-model';
import type { PetAiPersona } from '../ai/pet-ai-persona';
import {
  computePreferencesMutationFingerprint,
} from './pet-preferences-repository';
import type {
  PetGalleryItem,
  PetPreferences,
  PetSuite,
  SuiteAssetRef,
} from './pet-preferences-types';

/**
 * 旧 preferences 内联图片（data URL）的迁移规划与稳定 ref 重写（Wave 0 固定规则，
 * Wave 3 执行安装）。
 *
 * 规则：
 * - 遍历 gallery `src`、appearance `imageSrc`、动作组 `imageSrc` 与 persona
 *   `avatarSrc` 的 data URL 字段（每个 suite 与顶层 legacy 投影都要走）；
 * - 以内容 fingerprint 去重：同一张图只安装一次，重写为同一稳定引用；
 * - 单项 / 总量 / 数量超限或 MIME 不支持时保留 legacy 原文并记为 violation，
 *   不剥离后假报成功；
 * - 安装失败时本次新增资产全部回滚（Wave 3 事务协议负责）。
 */

export interface PreferencesInlineImageLimits {
  /** 单个内联图片（data URL 字符，≈UTF-8 字节）上限。 */
  singleMaxBytes: number;
  /** 单次迁移所有内联图片总量上限。 */
  totalMaxBytes: number;
  /** 单次迁移最多处理条目数。 */
  maxItems: number;
}

export const DEFAULT_PREFERENCES_INLINE_IMAGE_LIMITS: PreferencesInlineImageLimits = {
  singleMaxBytes: 4_000_000,
  totalMaxBytes: 32_000_000,
  maxItems: 256,
};

const SUPPORTED_INLINE_IMAGE_MIME_PATTERN = /^data:image\/(?:png|jpeg|webp);base64,/i;

export type PreferencesInlineImageScope = 'suite' | 'top-level';

export type PreferencesInlineImageLocation =
  | { kind: 'gallery-item'; scope: PreferencesInlineImageScope; suiteId?: string; itemId: string }
  | {
      kind: 'appearance-source';
      scope: PreferencesInlineImageScope;
      suiteId?: string;
      slot: PetVisualSlot;
    }
  | {
      kind: 'created-action-group';
      scope: PreferencesInlineImageScope;
      suiteId?: string;
      actionGroupId: string;
    }
  | {
      kind: 'suite-action-group';
      scope: PreferencesInlineImageScope;
      suiteId?: string;
      actionGroupId: string;
    }
  | { kind: 'persona-avatar'; scope: PreferencesInlineImageScope; suiteId?: string };

export interface PreferencesInlineImagePlanItem {
  location: PreferencesInlineImageLocation;
  dataUrl: string;
  byteLength: number;
  /** 内容去重键：同一 fingerprint 的图片只安装一次。 */
  assetKey: string;
}

export type PreferencesInlineImageViolationReason =
  | 'single-limit'
  | 'total-limit'
  | 'count-limit'
  | 'unsupported-mime';

export interface PreferencesInlineImageViolation {
  location: PreferencesInlineImageLocation;
  reason: PreferencesInlineImageViolationReason;
  byteLength: number;
}

export interface PreferencesInlineImageMigrationPlan {
  items: PreferencesInlineImagePlanItem[];
  violations: PreferencesInlineImageViolation[];
  totals: { byteLength: number; count: number };
  limits: PreferencesInlineImageLimits;
}

interface InlineImageCandidate {
  location: PreferencesInlineImageLocation;
  value: string;
}

function collectGalleryItemCandidates(
  galleryItems: PetGalleryItem[],
  scope: PreferencesInlineImageScope,
  suiteId: string | undefined,
): InlineImageCandidate[] {
  return galleryItems
    .filter((item) => isInlineImageDataUrl(item.src))
    .map((item) => ({
      location: { kind: 'gallery-item', scope, ...(suiteId ? { suiteId } : {}), itemId: item.id },
      value: item.src,
    }));
}

function collectAppearanceSourceCandidates(
  appearanceSources: Partial<Record<PetVisualSlot, string>>,
  scope: PreferencesInlineImageScope,
  suiteId: string | undefined,
): InlineImageCandidate[] {
  const candidates: InlineImageCandidate[] = [];

  for (const [slot, source] of Object.entries(appearanceSources)) {
    if (typeof source === 'string' && isInlineImageDataUrl(source)) {
      candidates.push({
        location: {
          kind: 'appearance-source',
          scope,
          ...(suiteId ? { suiteId } : {}),
          slot: slot as PetVisualSlot,
        },
        value: source,
      });
    }
  }

  return candidates;
}

function collectCreatedActionGroupCandidates(
  createdActionGroups: PetActionEditorCreatedActionGroupInput[],
  scope: PreferencesInlineImageScope,
  suiteId: string | undefined,
): InlineImageCandidate[] {
  return createdActionGroups
    .filter((group) => typeof group.imageSrc === 'string' && isInlineImageDataUrl(group.imageSrc))
    .map((group) => ({
      location: {
        kind: 'created-action-group',
        scope,
        ...(suiteId ? { suiteId } : {}),
        actionGroupId: group.id,
      },
      value: group.imageSrc as string,
    }));
}

function collectSuiteActionGroupCandidates(
  actionGroups: PetActionEditorSuiteActionGroupInput[] | undefined,
  scope: PreferencesInlineImageScope,
  suiteId: string | undefined,
): InlineImageCandidate[] {
  return (actionGroups ?? [])
    .filter((group) => typeof group.imageSrc === 'string' && isInlineImageDataUrl(group.imageSrc))
    .map((group) => ({
      location: {
        kind: 'suite-action-group',
        scope,
        ...(suiteId ? { suiteId } : {}),
        actionGroupId: group.id,
      },
      value: group.imageSrc as string,
    }));
}

function collectPersonaAvatarCandidate(
  aiPersona: PetAiPersona | undefined,
  scope: PreferencesInlineImageScope,
  suiteId: string | undefined,
): InlineImageCandidate[] {
  const avatarSrc = aiPersona?.identity?.avatarSrc;

  if (typeof avatarSrc === 'string' && isInlineImageDataUrl(avatarSrc)) {
    return [
      {
        location: { kind: 'persona-avatar', scope, ...(suiteId ? { suiteId } : {}) },
        value: avatarSrc,
      },
    ];
  }

  return [];
}

function collectSuiteCandidates(suite: PetSuite): InlineImageCandidate[] {
  return [
    ...collectGalleryItemCandidates(suite.galleryItems, 'suite', suite.id),
    ...collectAppearanceSourceCandidates(suite.appearanceSources, 'suite', suite.id),
    ...collectCreatedActionGroupCandidates(suite.createdActionGroups, 'suite', suite.id),
    ...collectSuiteActionGroupCandidates(suite.actionGroups, 'suite', suite.id),
    ...collectPersonaAvatarCandidate(suite.aiPersona, 'suite', suite.id),
  ];
}

function collectTopLevelCandidates(preferences: PetPreferences): InlineImageCandidate[] {
  return [
    ...collectGalleryItemCandidates(preferences.galleryItems, 'top-level', undefined),
    ...collectGalleryItemCandidates(preferences.localAppState.galleryItems, 'top-level', undefined),
    ...collectAppearanceSourceCandidates(preferences.appearanceSources, 'top-level', undefined),
    ...collectCreatedActionGroupCandidates(preferences.createdActionGroups, 'top-level', undefined),
    ...collectSuiteActionGroupCandidates(preferences.actionGroups, 'top-level', undefined),
    ...collectPersonaAvatarCandidate(preferences.aiPersona, 'top-level', undefined),
  ];
}

/** data: 前缀即视为内联图片候选；能否安装由 plan 里的 MIME 分类决定。 */
export function isInlineImageDataUrl(value: string): boolean {
  return value.startsWith('data:');
}

export function isSupportedInlineImageDataUrl(value: string): boolean {
  return SUPPORTED_INLINE_IMAGE_MIME_PATTERN.test(value);
}

export function createInlineImageAssetKey(dataUrl: string): string {
  return `inline:${computePreferencesMutationFingerprint(dataUrl)}`;
}

export function planInlineImageMigration(
  preferences: PetPreferences,
  limits: Partial<PreferencesInlineImageLimits> = {},
): PreferencesInlineImageMigrationPlan {
  const effectiveLimits = { ...DEFAULT_PREFERENCES_INLINE_IMAGE_LIMITS, ...limits };
  const candidates = [
    ...preferences.suiteLibrary.suites.flatMap((suite) => isBuiltinPetSuite(suite) ? [] : collectSuiteCandidates(suite)),
    ...(isBuiltinPetSuiteId(preferences.suiteLibrary.activeSuiteId) ? [] : collectTopLevelCandidates(preferences)),
  ];

  const items: PreferencesInlineImagePlanItem[] = [];
  const violations: PreferencesInlineImageViolation[] = [];
  const seenAssetKeys = new Set<string>();
  let totalBytes = 0;

  for (const candidate of candidates) {
    const byteLength = candidate.value.length;

    if (!isSupportedInlineImageDataUrl(candidate.value)) {
      violations.push({
        location: candidate.location,
        reason: 'unsupported-mime',
        byteLength,
      });
      continue;
    }

    if (byteLength > effectiveLimits.singleMaxBytes) {
      violations.push({ location: candidate.location, reason: 'single-limit', byteLength });
      continue;
    }

    if (items.length >= effectiveLimits.maxItems) {
      violations.push({ location: candidate.location, reason: 'count-limit', byteLength });
      continue;
    }

    if (totalBytes + byteLength > effectiveLimits.totalMaxBytes) {
      violations.push({ location: candidate.location, reason: 'total-limit', byteLength });
      continue;
    }

    const assetKey = createInlineImageAssetKey(candidate.value);
    if (!seenAssetKeys.has(assetKey)) {
      seenAssetKeys.add(assetKey);
      totalBytes += byteLength;
    }

    items.push({
      location: candidate.location,
      dataUrl: candidate.value,
      byteLength,
      assetKey,
    });
  }

  return {
    items,
    violations,
    totals: { byteLength: totalBytes, count: seenAssetKeys.size },
    limits: effectiveLimits,
  };
}

export interface PreferencesInlineImageReplacement {
  assetKey: string;
  assetId: string;
  /** 安装后的运行时 src（asset: 协议 URL 或等价稳定引用）。 */
  src: string;
}

/**
 * 把已安装的稳定引用按内容键重写回 preferences 的对应位置。
 * 没有匹配 replacement 的内联图片保持 legacy 原文（含 violation 条目），
 * 不做剥离；返回新对象，不修改入参。
 */
export function applyInlineImageRefReplacements(
  preferences: PetPreferences,
  replacements: PreferencesInlineImageReplacement[],
): PetPreferences {
  // 直接以 assetKey 匹配 data URL：plan item 的 assetKey 即 data URL 的内容键。
  const dataUrlKeys = new Map(replacements.map((replacement) => [replacement.assetKey, replacement]));
  const resolveReplacement = (dataUrl: string): PreferencesInlineImageReplacement | undefined =>
    dataUrlKeys.get(createInlineImageAssetKey(dataUrl));

  const replaceGalleryItems = (galleryItems: PetGalleryItem[]): PetGalleryItem[] =>
    galleryItems.map((item) => {
      if (!isInlineImageDataUrl(item.src)) {
        return item;
      }

      const replacement = resolveReplacement(item.src);
      return replacement
        ? { ...item, src: replacement.src, assetId: replacement.assetId }
        : item;
    });

  const replaceAppearanceSources = (
    appearanceSources: Partial<Record<PetVisualSlot, string>>,
  ): Partial<Record<PetVisualSlot, string>> => {
    const next: Partial<Record<PetVisualSlot, string>> = {};
    let changed = false;

    for (const [slot, source] of Object.entries(appearanceSources)) {
      if (typeof source === 'string' && isInlineImageDataUrl(source)) {
        const replacement = resolveReplacement(source);
        if (replacement) {
          next[slot as PetVisualSlot] = replacement.src;
          changed = true;
          continue;
        }
      }
      next[slot as PetVisualSlot] = source;
    }

    return changed ? next : appearanceSources;
  };

  const replaceCreatedActionGroups = <T extends PetActionEditorCreatedActionGroupInput>(
    groups: T[],
  ): T[] =>
    groups.map((group) => {
      if (typeof group.imageSrc !== 'string' || !isInlineImageDataUrl(group.imageSrc)) {
        return group;
      }

      const replacement = resolveReplacement(group.imageSrc);
      if (!replacement) {
        return group;
      }

      const { imageSrc: _removed, ...rest } = group;
      return {
        ...rest,
        assetRef: createUserAssetRef(replacement.assetId),
      } as T;
    });

  const replacePersona = (aiPersona: PetAiPersona | undefined): PetAiPersona | undefined => {
    const avatarSrc = aiPersona?.identity?.avatarSrc;

    if (!aiPersona || typeof avatarSrc !== 'string' || !isInlineImageDataUrl(avatarSrc)) {
      return aiPersona;
    }

    const replacement = resolveReplacement(avatarSrc);
    if (!replacement) {
      return aiPersona;
    }

    return {
      ...aiPersona,
      identity: { ...aiPersona.identity, avatarSrc: replacement.src },
    };
  };

  const suites = preferences.suiteLibrary.suites.map((suite) => isBuiltinPetSuite(suite) ? suite : ({
    ...suite,
    galleryItems: replaceGalleryItems(suite.galleryItems),
    appearanceSources: replaceAppearanceSources(suite.appearanceSources),
    createdActionGroups: replaceCreatedActionGroups(suite.createdActionGroups),
    actionGroups: replaceCreatedActionGroups(suite.actionGroups ?? []),
    aiPersona: replacePersona(suite.aiPersona),
  }));

  if (isBuiltinPetSuiteId(preferences.suiteLibrary.activeSuiteId)) {
    return { ...preferences, suiteLibrary: { ...preferences.suiteLibrary, suites } };
  }

  return {
    ...preferences,
    galleryItems: replaceGalleryItems(preferences.galleryItems),
    localAppState: {
      ...preferences.localAppState,
      galleryItems: replaceGalleryItems(preferences.localAppState.galleryItems),
    },
    appearanceSources: replaceAppearanceSources(preferences.appearanceSources),
    createdActionGroups: replaceCreatedActionGroups(preferences.createdActionGroups),
    actionGroups: replaceCreatedActionGroups(preferences.actionGroups ?? []),
    aiPersona: replacePersona(preferences.aiPersona),
    suiteLibrary: { ...preferences.suiteLibrary, suites },
  };
}

function createUserAssetRef(assetId: string): SuiteAssetRef {
  return { type: 'user', assetId };
}
