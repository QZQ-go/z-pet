import { isBuiltinPetSuiteId } from './pet-suite-policy';
import {
  collectSuiteAssetRefs,
  type SuiteAssetCatalogDiagnostic,
} from './pet-suite-asset-catalog';
import { computePreferencesMutationFingerprint } from './pet-preferences-repository';
import type {
  PetGalleryItem,
  PetPreferences,
  PetSuite,
  SuiteAssetRef,
} from './pet-preferences-types';

/**
 * 套组图库成员的跨套组污染修复（ZP-2026-0144）。
 *
 * 背景：头像保存曾把成员写到图库时漏打 `suiteId`，旧数据通道把无主条目判给默认
 * 套组，导致其他套组的头像成员出现在默认套组里。写路径与归属自愈已经修好，
 * 这里只处理**已经落盘的残留**。
 *
 * 原则：
 * - 归属证据必须逐条显式提供（`SuiteGalleryContaminationEvidence`）；启发式只产出
 *   `contaminated-membership-suspected` 诊断，永不生成可执行计划。
 * - 应用计划时重新校验全部前置条件；任何一条不成立就保留成员并诊断，不追求清零。
 * - 复制 / 导入 / 明确加入的合法共享成员不在删除范围内：真实归属套组必须仍拥有
 *   同一资产，本套组还必须完全没有其他用途引用。
 */

export interface SuiteGalleryContaminationEvidence {
  /** 可追溯的证据 id（本地取证记录编号），进入诊断与提交身份。 */
  evidenceId: string;
  /** 被污染的目的套组（成员当前所在套组）。 */
  contaminatedSuiteId: string;
  /** 真实归属套组，必须仍拥有同一资产的成员。 */
  ownerSuiteId: string;
  /** 被错误写入目的套组的成员 id。 */
  itemId: string;
  /** 完整资产引用；不使用通配符或时间戳近似匹配。 */
  assetRef: SuiteAssetRef;
  /**
   * 取证时的 canonical revision。只用于识别数据回退（当前 revision 低于取证基线
   * 时放弃该条），不作为硬门禁：并发编辑使 revision 前进时，成员前置条件仍可复核。
   */
  expectedRevision?: number;
}

export interface SuiteGalleryContaminationChange {
  evidenceId: string;
  contaminatedSuiteId: string;
  ownerSuiteId: string;
  itemId: string;
  assetRef: SuiteAssetRef;
}

export interface SuiteGalleryContaminationRepairPlan {
  nextPreferences: PetPreferences;
  changes: SuiteGalleryContaminationChange[];
  diagnostics: SuiteAssetCatalogDiagnostic[];
  changed: boolean;
}

const AVATAR_UPLOAD_ASSET_ID_PATTERN = /^user:upload\/avatar(-source)?-/;

function normalizeRef(ref: SuiteAssetRef): SuiteAssetRef {
  return {
    type: ref.type,
    assetId: ref.assetId.trim(),
  };
}

function isSameAssetRef(left: SuiteAssetRef, right: SuiteAssetRef): boolean {
  return left.type === right.type && left.assetId === right.assetId;
}

/**
 * 成员的规范资产引用。历史条目可能只有 legacy `assetId`（`user:` / `system:` 前缀），
 * 仍然可以参与证据匹配；无法解析时返回 undefined，该成员不进入任何修复判断。
 */
export function resolveGalleryItemAssetRef(item: PetGalleryItem): SuiteAssetRef | undefined {
  if (item.assetRef) {
    const assetId = item.assetRef.assetId?.trim();
    if (assetId) return { type: item.assetRef.type, assetId };
  }

  const assetId = item.assetId?.trim();
  if (!assetId) return undefined;
  if (assetId.startsWith('user:')) return { type: 'user', assetId };
  if (assetId.startsWith('system:')) {
    const systemAssetId = assetId.slice('system:'.length).trim();
    return systemAssetId ? { type: 'system', assetId: systemAssetId } : undefined;
  }
  return undefined;
}

function findSuite(suites: readonly PetSuite[], suiteId: string): PetSuite | undefined {
  return suites.find((suite) => suite.id === suiteId);
}

function findMembership(
  suite: PetSuite,
  itemId: string,
  ref: SuiteAssetRef,
): PetGalleryItem | undefined {
  return suite.galleryItems.find((item) => {
    if (item.id !== itemId) return false;
    const candidateRef = resolveGalleryItemAssetRef(item);
    return candidateRef ? isSameAssetRef(candidateRef, ref) : false;
  });
}

/**
 * 目的套组是否仍把这个资产用于图库之外（外观 / 动作组包含 V2 / 材质池与封面 /
 * 头像 / 裁切源）。`collectSuiteAssetRefs()` 同时覆盖仅保留 `src` 的旧引用：
 * 无法确认归属时保守跳过，不把候选匹配当成删除授权。
 */
function findBlockingUsage(
  suite: PetSuite,
  ref: SuiteAssetRef,
  memberSrc: string,
): { reason: 'referenced' | 'src-only'; location: string } | undefined {
  const usages = collectSuiteAssetRefs(suite).filter((usage) => !usage.location.startsWith('gallery:'));

  for (const usage of usages) {
    if (usage.ref && isSameAssetRef(usage.ref, ref)) {
      return { reason: 'referenced', location: usage.location };
    }
  }

  const normalizedSrc = memberSrc.trim();
  if (normalizedSrc) {
    for (const usage of usages) {
      if (!usage.ref && usage.src?.trim() === normalizedSrc) {
        return { reason: 'src-only', location: usage.location };
      }
    }
  }

  return undefined;
}

function createCleanupDiagnostic(
  code: SuiteAssetCatalogDiagnostic['code'],
  evidence: SuiteGalleryContaminationEvidence,
  message: string,
  extra: Partial<SuiteAssetCatalogDiagnostic> = {},
): SuiteAssetCatalogDiagnostic {
  return {
    code,
    assetId: evidence.assetRef.assetId,
    location: `gallery:${evidence.itemId}`,
    message,
    suiteId: evidence.contaminatedSuiteId,
    ownerSuiteId: evidence.ownerSuiteId,
    memberId: evidence.itemId,
    evidenceId: evidence.evidenceId,
    ...extra,
  };
}

function rebuildActiveSuiteGalleryProjection(
  preferences: PetPreferences,
  suites: PetSuite[],
): PetPreferences {
  const activeSuite = findSuite(suites, preferences.suiteLibrary.activeSuiteId) ?? suites[0];
  const projectedGalleryItems = activeSuite.galleryItems.map((item) => ({ ...item }));

  // 顶层与 localAppState 是 active suite 的投影：只按修复后的 active suite 重建，
  // 不整库覆盖 runtime src 等派生缓存，也不按 assetId 全局过滤（真实归属套组
  // 激活时同一资产的成员必须留在其投影里）。
  return {
    ...preferences,
    suiteLibrary: {
      ...preferences.suiteLibrary,
      suites,
    },
    galleryItems: projectedGalleryItems,
    localAppState: {
      ...preferences.localAppState,
      galleryItems: projectedGalleryItems.map((item) => ({ ...item })),
    },
  };
}

/**
 * 纯函数：按显式证据规划残留清理。不提交、不读取外部状态；返回的
 * `nextPreferences` 与 `changes` 只在 `changed === true` 时有效。
 */
export function planSuiteGalleryContaminationRepair(
  preferences: PetPreferences,
  evidence: readonly SuiteGalleryContaminationEvidence[],
  options: { currentRevision?: number } = {},
): SuiteGalleryContaminationRepairPlan {
  const diagnostics: SuiteAssetCatalogDiagnostic[] = [];
  const changes: SuiteGalleryContaminationChange[] = [];
  const removalsBySuite = new Map<string, Set<string>>();
  const suites = preferences.suiteLibrary.suites;
  const currentRevision = options.currentRevision;

  for (const entry of evidence) {
    if (isBuiltinPetSuiteId(entry.contaminatedSuiteId)) continue;
    const ref = normalizeRef(entry.assetRef);

    if (
      currentRevision !== undefined
      && entry.expectedRevision !== undefined
      && currentRevision < entry.expectedRevision
    ) {
      diagnostics.push(createCleanupDiagnostic(
        'contaminated-membership-precondition-stale',
        entry,
        'Persisted revision is older than the forensic baseline; the evidence may no longer describe this snapshot.',
      ));
      continue;
    }

    const contaminatedSuite = findSuite(suites, entry.contaminatedSuiteId);
    if (!contaminatedSuite) {
      diagnostics.push(createCleanupDiagnostic(
        'contaminated-membership-precondition-stale',
        entry,
        'Contaminated suite is no longer present.',
      ));
      continue;
    }

    const membership = findMembership(contaminatedSuite, entry.itemId, ref);
    if (!membership) {
      diagnostics.push(createCleanupDiagnostic(
        'contaminated-membership-already-absent',
        entry,
        'Recorded contaminated membership is already absent; nothing to remove.',
      ));
      continue;
    }

    const ownerSuite = findSuite(suites, entry.ownerSuiteId);
    const ownerStillOwnsAsset = ownerSuite?.galleryItems.some((item) => {
      const ownerRef = resolveGalleryItemAssetRef(item);
      return ownerRef ? isSameAssetRef(ownerRef, ref) : false;
    }) === true;
    if (!ownerStillOwnsAsset) {
      diagnostics.push(createCleanupDiagnostic(
        'contaminated-membership-precondition-stale',
        entry,
        'Claimed owner suite no longer holds the same asset.',
      ));
      continue;
    }

    const blockingUsage = findBlockingUsage(contaminatedSuite, ref, membership.src);
    if (blockingUsage) {
      diagnostics.push(createCleanupDiagnostic(
        'contaminated-membership-precondition-stale',
        entry,
        blockingUsage.reason === 'referenced'
          ? `Contaminated suite still references this asset at ${blockingUsage.location}.`
          : `Contaminated suite still holds a source-only reference at ${blockingUsage.location}; ownership cannot be excluded.`,
      ));
      continue;
    }

    const pendingIds = removalsBySuite.get(contaminatedSuite.id) ?? new Set<string>();
    pendingIds.add(entry.itemId);
    removalsBySuite.set(contaminatedSuite.id, pendingIds);
    changes.push({
      evidenceId: entry.evidenceId,
      contaminatedSuiteId: entry.contaminatedSuiteId,
      ownerSuiteId: entry.ownerSuiteId,
      itemId: entry.itemId,
      assetRef: ref,
    });
    diagnostics.push(createCleanupDiagnostic(
      'contaminated-membership-removal-planned',
      entry,
      'Verified contamination evidence; membership removal is planned.',
    ));
  }

  if (changes.length === 0) {
    return { nextPreferences: preferences, changes, diagnostics, changed: false };
  }

  const nextSuites = suites.map((suite) => {
    const removals = removalsBySuite.get(suite.id);
    if (!removals || removals.size === 0) return suite;

    return {
      ...suite,
      galleryItems: suite.galleryItems.filter((item) => !removals.has(item.id)),
    };
  });

  return {
    nextPreferences: rebuildActiveSuiteGalleryProjection(preferences, nextSuites),
    changes,
    diagnostics,
    changed: true,
  };
}

function usesAssetAsCurrentAvatar(suite: PetSuite, ref: SuiteAssetRef): boolean {
  const avatarRef = suite.avatar?.assetRef;
  if (avatarRef && isSameAssetRef(avatarRef, ref)) return true;
  const sourceRef = suite.avatar?.source?.assetRef;
  return sourceRef ? isSameAssetRef(sourceRef, ref) : false;
}

/**
 * 疑似污染发现（只诊断，不删除）。命中形状：本套组有一条头像上传命名的用户资产
 * 成员，本套组没有任何其他用途引用它，而另一个套组把同一资产用作当前头像 / 裁切源。
 *
 * 复制套组后清除副本头像等合法场景也会命中这个形状，因此这里只产出
 * `contaminated-membership-suspected`，删除必须依赖逐条证据。
 */
export function findSuspectedSuiteGalleryContamination(
  preferences: PetPreferences,
): SuiteAssetCatalogDiagnostic[] {
  const diagnostics: SuiteAssetCatalogDiagnostic[] = [];
  const suites = preferences.suiteLibrary.suites;

  for (const contaminatedSuite of suites) {
    for (const item of contaminatedSuite.galleryItems) {
      const ref = resolveGalleryItemAssetRef(item);
      if (!ref || ref.type !== 'user' || !AVATAR_UPLOAD_ASSET_ID_PATTERN.test(ref.assetId)) continue;
      if (findBlockingUsage(contaminatedSuite, ref, item.src)) continue;

      const ownerSuite = suites.find((candidate) =>
        candidate.id !== contaminatedSuite.id
        && candidate.galleryItems.some((candidateItem) => {
          const candidateRef = resolveGalleryItemAssetRef(candidateItem);
          return candidateRef ? isSameAssetRef(candidateRef, ref) : false;
        })
        && usesAssetAsCurrentAvatar(candidate, ref),
      );
      if (!ownerSuite) continue;

      diagnostics.push({
        code: 'contaminated-membership-suspected',
        assetId: ref.assetId,
        location: `gallery:${item.id}`,
        message: 'Avatar upload membership is shared with a suite that uses the asset as its current avatar; keep it unless contamination evidence exists.',
        suiteId: contaminatedSuite.id,
        ownerSuiteId: ownerSuite.id,
        memberId: item.id,
      });
    }
  }

  return diagnostics;
}

/**
 * 修复提交身份：同一份证据集合得到同一 operationId 与 mutation fingerprint，
 * 让重试与重启幂等（重复启动不会重复提交，也不会把已完成的修复再报一次成功）。
 */
export function createSuiteGalleryContaminationRepairIdentity(
  evidence: readonly SuiteGalleryContaminationEvidence[],
): { operationId: string; fingerprintSource: { evidenceId: string; contaminatedSuiteId: string; ownerSuiteId: string; itemId: string; assetRef: SuiteAssetRef }[] } {
  const fingerprintSource = [...evidence]
    .map((entry) => ({
      evidenceId: entry.evidenceId,
      contaminatedSuiteId: entry.contaminatedSuiteId,
      ownerSuiteId: entry.ownerSuiteId,
      itemId: entry.itemId,
      assetRef: normalizeRef(entry.assetRef),
    }))
    .sort((left, right) =>
      `${left.evidenceId}:${left.contaminatedSuiteId}:${left.itemId}`
        .localeCompare(`${right.evidenceId}:${right.contaminatedSuiteId}:${right.itemId}`),
    );

  return {
    operationId: `suite-gallery-repair:${computePreferencesMutationFingerprint(fingerprintSource)}`,
    fingerprintSource,
  };
}
