import { isBuiltinPetSuite } from './pet-suite-policy';
import { isTauriRuntime } from '../shell/runtime-environment';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import {
	deleteAppDataAsset,
	type AppDataAssetStoreDriver,
	refreshInstalledAssetRegistry,
	resolveInstalledAssetRegistryRefreshDriver,
} from '../asset-store/pet-app-data-asset-store';
import { createTauriAppDataAssetStoreDriver } from '../asset-store/pet-tauri-app-data-asset-store';
import {
  countInlineImages,
  migrateInlineImagesToAssetStore,
} from './pet-preferences-inline-image-migration';
import {
  beginImportTransaction,
  finishImportTransaction,
  markImportAssetsInstalled,
  markImportPreferencesCommitted,
  reconcileImportTransactions,
  type ImportReconciliationOutcome,
} from './pet-preferences-imports-journal';
import {
  createBrowserSandboxPreferencesRepository,
} from './pet-preferences-browser-sandbox-repository';
import {
  createTauriAppDataPreferencesRepository,
} from './pet-preferences-tauri-repository';
import { refreshBuiltinPet } from './pet-preferences-builtin';
import { resolveFreeActivityIntervalSeconds, sanitizePetPreferences } from './pet-preferences-migration';
import { sanitizeGlobalShortcuts } from './pet-preferences-sanitizers';
import { persistDesktopPetSetting } from './pet-desktop-setting';
import { sanitizeFreeActivityLineChancePercent, sanitizePetInteractions } from './pet-interaction-settings';
import { sanitizeStoredPetTouchBouncePreferences } from './pet-touch-bounce-preferences';
import {
  createPetPreferencesRepositoryService,
  type PetPreferencesRepositoryService,
  type PetPreferencesRepositoryServiceOptions,
} from './pet-preferences-repository-service';
import {
  createPetPreferencesOperations,
	type PetSuiteHandoffHooks,
  type PetPreferencesOperations,
} from './pet-preferences-service-operations';
import { createTauriPetSuiteHandoffHooks } from './tauri-pet-suite-handoff';
import type {
  PetPreferencesRepository,
  PreferencesSnapshot,
} from './pet-preferences-repository';
import type { PetPreferences } from './pet-preferences-types';
import {
  normalizeSuiteGalleryCatalog,
  type SuiteAssetCatalogDiagnostic,
} from './pet-suite-asset-catalog';
import {
  createSuiteGalleryContaminationRepairIdentity,
  findSuspectedSuiteGalleryContamination,
  planSuiteGalleryContaminationRepair,
  type SuiteGalleryContaminationEvidence,
} from './pet-suite-gallery-contamination-repair';
import { createStoredPetPreferencesValue } from './pet-preferences-storage';
import { createPreferencesMutationIdentity } from './pet-preferences-repository';

/**
 * 各窗口统一的 preferences bootstrap（ZP-2026-0067 Wave 2）：
 * 1. 按运行环境选择 repository：Tauri → 用户 profile 的 canonical 数据；纯浏览器 → 显式
 *    browser-sandbox（不是桌面事实源）；
 * 2. mount 完成 loadAndSubscribe（canonical 未建立时初始化默认值），之后才允许挂载消费者；
 * 3. ready 时返回 service + operations。
 *
 * 桌面 repository 初始化失败不得静默退回 localStorage：失败状态原样上抛，
 * 由窗口显示恢复 / 重试表面。legacy localStorage 不再自动采集（ZP-2026-0070）：
 * 存量数据迁移只经控制台「旧设置」手动导入候选文件与显式恢复。
 */

export type PetPreferencesBootstrapOutcome =
  | {
      status: 'ready';
      repositoryKind: PetPreferencesRepository['kind'];
      service: PetPreferencesRepositoryService;
      operations: PetPreferencesOperations;
    }
  | {
      status: 'recovery-required' | 'corrupt-no-recovery' | 'unsupported-schema' | 'storage-failure';
      repositoryKind: PetPreferencesRepository['kind'];
    };

/**
 * 稳定 asset ref 在 load 后解析（任务文档 §迁移语义）：canonical/迁移 sanitize 是
 * 纯函数、不携带运行时 asset registry；窗口 bootstrap 在读取路径上用本窗口的
 * installed asset registry 重投影，使 user asset ref 解析为可用 `src`。
 * envelope 内容不变，只影响内存快照；提交路径由 operations 的 registry sanitize 承接。
 *
 * 读取路径同时把磁盘上新增、但本窗口 registry 快照缺失的资产（其他窗口或本窗口
 * 导入 / 裁切后安装）就地合并进 registry：头像等只存稳定 asset ref 的展示面依赖
 * registry 解析，缺少新条目会退化成空态。合并是 best-effort，失败只保留现状。
 */
function withInstalledAssetRefResolution(
	repository: PetPreferencesRepository,
	installedAssetRegistry?: InstalledAssetRegistry,
	refreshDriver?: Parameters<typeof refreshInstalledAssetRegistry>[1],
): PetPreferencesRepository {
	if (!installedAssetRegistry) return repository;

  const resolveSnapshot = (snapshot: PreferencesSnapshot): PreferencesSnapshot => {
    return {
      revision: snapshot.revision,
      preferences: sanitizePetPreferences({
        ...snapshot.preferences,
        installedAssetRegistry,
      }),
    };
  };
	const resolveSnapshotAfterRegistrySync = async (snapshot: PreferencesSnapshot): Promise<PreferencesSnapshot> => {
		if (refreshDriver) {
			await refreshInstalledAssetRegistry(installedAssetRegistry, refreshDriver).catch(() => 0);
		}
		return resolveSnapshot(snapshot);
	};

	return {
		...repository,
		async load() {
			const result = await repository.load();
			return result.status === 'ready'
				? { status: 'ready', snapshot: await resolveSnapshotAfterRegistrySync(result.snapshot) }
				: result;
		},
		async initializeDefault() {
			const initialization = await repository.initializeDefault();
			return initialization.status === 'ready'
				? { ...initialization, snapshot: await resolveSnapshotAfterRegistrySync(initialization.snapshot) }
				: initialization;
		},
		async loadAndSubscribe(listener) {
			const subscription = await repository.loadAndSubscribe(listener);
			return subscription.status === 'ready'
				? { ...subscription, snapshot: await resolveSnapshotAfterRegistrySync(subscription.snapshot) }
				: subscription;
		},
	};
}

export async function bootstrapPetPreferences(options: {
  repository?: PetPreferencesRepository;
  installedAssetRegistry?: InstalledAssetRegistry;
  refreshInstalledAssetsOnLoad?: boolean;
  convergeSuiteGalleryOnLoad?: boolean;
  assetStoreDriver?: AppDataAssetStoreDriver | null;
  suiteHandoff?: PetSuiteHandoffHooks;
  onDiagnostic?: Parameters<typeof createPetPreferencesRepositoryService>[0]['onDiagnostic'];
  /**
   * 已确认的套组图库污染修复计划（逐条证据，缺省为空）。只有显式提供时才删除
   * 持久化成员；启发式候选只产出诊断（ZP-2026-0144），普通重启不会自动修复。
   */
  suiteGalleryRepairPlan?: readonly SuiteGalleryContaminationEvidence[];
} = {}): Promise<PetPreferencesBootstrapOutcome> {
  const assetStoreDriver = options.assetStoreDriver !== undefined
    ? options.assetStoreDriver
    : (isTauriRuntime() ? createTauriAppDataAssetStoreDriver() : null);
  const rawRepository = options.repository ??
    (isTauriRuntime()
      ? createTauriAppDataPreferencesRepository()
      : createBrowserSandboxPreferencesRepository());
  const repository = withInstalledAssetRefResolution(
    rawRepository,
    options.installedAssetRegistry,
    options.refreshInstalledAssetsOnLoad === false
      ? undefined
      : resolveInstalledAssetRegistryRefreshDriver(assetStoreDriver),
  );

  const service = createPetPreferencesRepositoryService({
    repository,
    onDiagnostic: options.onDiagnostic,
    projectSnapshot(raw) {
      const preferences = refreshBuiltinPet(raw);
      return {
        ...preferences,
        freeActivityIntervalSeconds: resolveFreeActivityIntervalSeconds(preferences),
        ...sanitizeStoredPetTouchBouncePreferences(preferences),
        actionLinesEnabled: preferences.actionLinesEnabled !== false,
        freeActivityLineChancePercent: sanitizeFreeActivityLineChancePercent(preferences.freeActivityLineChancePercent),
        petInteractions: sanitizePetInteractions(preferences.petInteractions, preferences.suiteLibrary.suites),
        globalShortcuts: sanitizeGlobalShortcuts(preferences.globalShortcuts),
      };
    },
  });

  // 启动 reconciliation（Wave 4）先于新导入与 GC，但必须在 repository mount
  // ready 之后执行（ZP-2026-0151 N2）：canonical 需要恢复 / 不可读时引用状态
  // 未知，stale-with-assets 的清理授权只能基于确认可读的有效状态。
  const mount = await service.mount();

  if (mount.status !== 'ready') {
    // 清理链路保留现场：journal 与资产原样保留，恢复完成后的下一次 bootstrap
    // 再基于可读的 canonical 判断（native 侧同样不会把未知分类成可删除）。
    if (assetStoreDriver) {
      options.onDiagnostic?.({
        category: 'preferences-repository',
        message: 'preferences imports reconciliation deferred until the repository is ready',
        detail: { status: mount.status },
      });
    }
    return {
      status: mount.status,
      repositoryKind: repository.kind,
    };
  }

  await reconcileImportTransactionsOnBootstrap({ assetStoreDriver, onDiagnostic: options.onDiagnostic });

  const operations = createPetPreferencesOperations(service, {
    installedAssetRegistry: options.installedAssetRegistry,
		suiteHandoff: options.suiteHandoff ?? (isTauriRuntime() ? createTauriPetSuiteHandoffHooks() : undefined),
    persistDesktopPetSetting: (setting) => persistDesktopPetSetting(rawRepository, service, setting),
  });

  try {
    const outcome = await persistDesktopPetSetting(rawRepository, service);
    if (outcome.status !== 'committed' && outcome.status !== 'unchanged') {
      options.onDiagnostic?.({
        category: 'preferences-repository',
        message: 'desktop settings and bundled pet refresh could not be committed',
        detail: { outcome: outcome.status },
      });
    }
  } catch {
    options.onDiagnostic?.({
      category: 'preferences-repository',
      message: 'desktop settings and bundled pet refresh could not be committed',
    });
  }

  // 残留修复必须基于未经 withInstalledAssetRefResolution 清洗的持久化快照规划，
  // 且先于 gallery catalog convergence：后者按内存投影收敛，会把脏成员归并掉，
  // 使磁盘残留与内存快照不再可比。
  try {
    await applySuiteGalleryContaminationRepair({
      repository: rawRepository,
      service,
      evidence: options.suiteGalleryRepairPlan ?? [],
      onDiagnostic: options.onDiagnostic,
    });
  } catch {
    // repository 异常不能把启动拖挂：修复是尽力而为，下一次启动重新取证。
    options.onDiagnostic?.({
      category: 'preferences-repository',
      message: 'suite gallery contamination repair threw; the previous snapshot remains active',
    });
  }

  try {
    await reportSuspectedSuiteGalleryContamination({
      repository: rawRepository,
      onDiagnostic: options.onDiagnostic,
    });
  } catch {
    // 诊断扫描失败不影响启动。
  }

  if (options.convergeSuiteGalleryOnLoad !== false) {
    await convergeSuiteGalleryCatalog({
      service,
      repository,
      installedAssetRegistry: options.installedAssetRegistry,
      onDiagnostic: options.onDiagnostic,
    });
  }

  await convergeInlineImages({
    service,
    operations,
    assetStoreDriver,
    onDiagnostic: options.onDiagnostic,
  });

  return {
    status: 'ready',
    repositoryKind: repository.kind,
    service,
    operations,
  };
}


function reportSuiteGalleryCatalogDiagnostics(
  diagnostics: readonly SuiteAssetCatalogDiagnostic[],
  onDiagnostic: PetPreferencesRepositoryServiceOptions['onDiagnostic'],
  extra: { committedRevision?: number } = {},
): void {
  for (const diagnostic of diagnostics) {
    onDiagnostic?.({
      category: 'preferences-repository',
      message: `suite gallery contamination ${diagnostic.code}`,
      detail: {
        code: diagnostic.code,
        location: diagnostic.location,
        ...(diagnostic.assetId ? { assetId: diagnostic.assetId } : {}),
        ...(diagnostic.suiteId ? { suiteId: diagnostic.suiteId } : {}),
        ...(diagnostic.ownerSuiteId ? { ownerSuiteId: diagnostic.ownerSuiteId } : {}),
        ...(diagnostic.memberId ? { memberId: diagnostic.memberId } : {}),
        ...(diagnostic.evidenceId ? { evidenceId: diagnostic.evidenceId } : {}),
        ...(extra.committedRevision !== undefined ? { committedRevision: extra.committedRevision } : {}),
      },
    });
  }
}

/**
 * 已确认证据的残留清理：以 raw repository 的持久化 snapshot + revision 规划，
 * CAS 提交后再 reload 确认才发布成功诊断（ZP-2026-0144）。
 *
 * 失败语义：提交失败保留最后已提交状态；revision 冲突重新读取最新 raw snapshot
 * 并重新校验目标与引用（保留并发修改）；未知结果以同一 operationId 重试取得回执。
 */
async function applySuiteGalleryContaminationRepair({
  repository,
  service,
  evidence,
  onDiagnostic,
}: {
  repository: PetPreferencesRepository;
  service: PetPreferencesRepositoryService;
  evidence: readonly SuiteGalleryContaminationEvidence[];
  onDiagnostic?: PetPreferencesRepositoryServiceOptions['onDiagnostic'];
}): Promise<void> {
  if (evidence.length === 0) {
    return;
  }

  const identity = createSuiteGalleryContaminationRepairIdentity(evidence);
  const mutation = createPreferencesMutationIdentity('library-restore', {
    fingerprintSource: identity.fingerprintSource,
  });

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const loaded = await repository.load();
    if (loaded.status !== 'ready') {
      onDiagnostic?.({
        category: 'preferences-repository',
        message: 'suite gallery contamination repair skipped; canonical is not readable',
        detail: { status: loaded.status },
      });
      return;
    }

    const plan = planSuiteGalleryContaminationRepair(loaded.snapshot.preferences, evidence, {
      currentRevision: loaded.snapshot.revision,
    });
    reportSuiteGalleryCatalogDiagnostics(plan.diagnostics, onDiagnostic);
    if (!plan.changed) {
      return;
    }

    const request = {
      expectedRevision: loaded.snapshot.revision,
      operationId: identity.operationId,
      mutation,
      nextPreferences: createStoredPetPreferencesValue(plan.nextPreferences),
    };
    let result = await repository.commit(request);
    // 已落盘但响应未知：同一 operationId 重试取得回执（幂等，不重复删改）。
    for (let retry = 0; retry < 2 && result.status === 'commit-outcome-unknown'; retry += 1) {
      result = await repository.commit(request);
    }

    if (result.status === 'committed' || result.status === 'already-committed') {
      const committedRevision = result.receipt.committedRevision;
      await service.reload();
      const published = service.getSnapshot();
      const removalsConfirmed = published !== null && plan.changes.every((change) => {
        const suite = published.suiteLibrary.suites.find((candidate) => candidate.id === change.contaminatedSuiteId);
        return suite !== undefined && !suite.galleryItems.some((item) => item.id === change.itemId);
      });

      if (!removalsConfirmed) {
        onDiagnostic?.({
          category: 'preferences-repository',
          message: 'suite gallery contamination repair committed but the reloaded snapshot still holds the members',
          detail: { committedRevision, changeCount: plan.changes.length },
        });
        return;
      }

      reportSuiteGalleryCatalogDiagnostics(
        plan.changes.map((change) => ({
          code: 'contaminated-membership-removed',
          assetId: change.assetRef.assetId,
          location: `gallery:${change.itemId}`,
          message: 'Contaminated gallery membership was removed from the persisted snapshot.',
          suiteId: change.contaminatedSuiteId,
          ownerSuiteId: change.ownerSuiteId,
          memberId: change.itemId,
          evidenceId: change.evidenceId,
        })),
        onDiagnostic,
        { committedRevision },
      );
      return;
    }

    if (result.status === 'revision-conflict') {
      await service.reload();
      continue;
    }

    onDiagnostic?.({
      category: 'preferences-repository',
      message: 'suite gallery contamination repair commit failed; the previous snapshot remains active',
      detail: {
        outcome: result.status,
        ...('reason' in result ? { reason: result.reason } : {}),
        ...('byteLength' in result ? { byteLength: result.byteLength } : {}),
      },
    });
    return;
  }

  onDiagnostic?.({
    category: 'preferences-repository',
    message: 'suite gallery contamination repair exceeded CAS retry limit; the previous snapshot remains active',
  });
}

/**
 * 疑似污染只做诊断（缺省为空计划时同样运行）：形状命中不等于归属证据，
 * 复制 / 导入产生的合法共享成员必须原样保留。
 */
async function reportSuspectedSuiteGalleryContamination({
  repository,
  onDiagnostic,
}: {
  repository: PetPreferencesRepository;
  onDiagnostic?: PetPreferencesRepositoryServiceOptions['onDiagnostic'];
}): Promise<void> {
  const loaded = await repository.load();
  if (loaded.status !== 'ready') {
    return;
  }

  reportSuiteGalleryCatalogDiagnostics(
    findSuspectedSuiteGalleryContamination(loaded.snapshot.preferences),
    onDiagnostic,
  );
}

async function convergeSuiteGalleryCatalog({
  service,
  repository,
  installedAssetRegistry,
  onDiagnostic,
}: {
  service: PetPreferencesRepositoryService;
  repository: PetPreferencesRepository;
  installedAssetRegistry?: InstalledAssetRegistry;
  onDiagnostic?: PetPreferencesRepositoryServiceOptions['onDiagnostic'];
}): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const current = service.getSnapshot();
    const revision = service.getRevision();
    if (!current || revision === null) {
      return;
    }

    const suites = current.suiteLibrary.suites.map((suite) => {
      if (isBuiltinPetSuite(suite)) return suite;
      const normalized = normalizeSuiteGalleryCatalog(suite, { installedAssetRegistry });
      for (const diagnostic of normalized.diagnostics) {
        onDiagnostic?.({
          category: 'preferences-repository',
          message: `suite gallery catalog ${diagnostic.code}`,
          detail: {
            ...(diagnostic.assetId ? { assetId: diagnostic.assetId } : {}),
            location: diagnostic.location,
          },
        });
      }
      return normalized.changed ? { ...suite, galleryItems: normalized.galleryItems } : suite;
    });
    // The mounted service already exposes the canonical runtime projection.
    // Convergence only changes suite gallery memberships; re-running the full
    // sanitizer here would re-resolve legacy/system appearance sources and can
    // overwrite an intentional user source before the first render.
    const next: PetPreferences = {
      ...current,
      suiteLibrary: { ...current.suiteLibrary, suites },
    };
    if (JSON.stringify(next) === JSON.stringify(current)) {
      return;
    }

    const result = await repository.commit({
      expectedRevision: revision,
      operationId: `suite-gallery-convergence-${revision}-${attempt + 1}`,
      mutation: createPreferencesMutationIdentity('library-restore', {
        fingerprintSource: next,
      }),
      nextPreferences: createStoredPetPreferencesValue(next),
    });
    if (result.status === 'committed' || result.status === 'already-committed') {
      await service.reload();
      return;
    }
    if (result.status !== 'revision-conflict' && result.status !== 'commit-outcome-unknown') {
      onDiagnostic?.({
        category: 'preferences-repository',
        message: 'suite gallery catalog convergence commit failed; the previous snapshot remains active',
        detail: { outcome: result.status },
      });
      return;
    }
    await service.reload();
  }

  onDiagnostic?.({
    category: 'preferences-repository',
    message: 'suite gallery catalog convergence exceeded CAS retry limit; the previous snapshot remains active',
  });
}

/**
 * 启动 reconciliation（Wave 4）：先于新导入与 GC 处理遗留 imports 事务，
 * 且只在 repository mount ready（canonical 确认可读）后调用（ZP-2026-0151 N2）。
 * committed → finish 闭环；stale-with-assets → asset store 管线清理后 finish；
 * recovery-required → 保留现场记低敏诊断。清理失败保留事务，下轮重试
 * （删除幂等）。非 Tauri 环境为 no-op。
 */
async function reconcileImportTransactionsOnBootstrap(options: {
  assetStoreDriver: AppDataAssetStoreDriver | null;
  onDiagnostic?: PetPreferencesRepositoryServiceOptions['onDiagnostic'];
}): Promise<void> {
  if (!options.assetStoreDriver) {
    return;
  }

  let outcomes: ImportReconciliationOutcome[];
  try {
    outcomes = await reconcileImportTransactions();
  } catch {
    options.onDiagnostic?.({
      category: 'preferences-repository',
      message: 'preferences imports reconciliation command failed',
    });
    return;
  }

  for (const outcome of outcomes) {
    // 单条 outcome 结构异常或清理命令失败不得阻断 mount：保留事务，
    // 记低敏诊断后继续（删除幂等，下轮 reconcile 重试）。
    try {
      if (outcome.outcome === 'committed') {
        try {
          await finishImportTransaction(outcome.transactionId);
        } catch {
          // journal 删除失败：下轮 reconcile 幂等重试。
        }
        continue;
      }

      if (outcome.outcome === 'stale-with-assets') {
        let cleanupFailed = false;
        for (const assetId of outcome.assetIds) {
          try {
            await deleteAppDataAsset(options.assetStoreDriver, assetId);
          } catch {
            cleanupFailed = true;
          }
        }

        if (cleanupFailed) {
          options.onDiagnostic?.({
            category: 'preferences-repository',
            message: 'preferences imports stale cleanup failed; kept for retry',
            detail: { transactionId: outcome.transactionId },
          });
          continue;
        }

        try {
          await finishImportTransaction(outcome.transactionId);
        } catch {
          // 同上：保留待重试。
        }
        continue;
      }

      options.onDiagnostic?.({
        category: 'preferences-repository',
        message: 'preferences imports reconciliation needs recovery',
        detail: { transactionId: outcome.transactionId, reason: outcome.reason },
      });
    } catch {
      options.onDiagnostic?.({
        category: 'preferences-repository',
        message: 'preferences imports reconciliation outcome handling failed',
        detail: { outcome: String((outcome as { outcome?: unknown } | null)?.outcome ?? 'unknown') },
      });
    }
  }
}

/**
 * canonical 存量内联图片收敛（Wave 3）：legacy 初始化、显式恢复或早期迁移
 * 写入 canonical 的 data URL 图片，在 bootstrap ready 后安装到 asset store、
 * 重写为稳定 user asset ref 并经 CAS 提交。迁移失败保留原文，下轮重试；
 * 违规记低敏诊断（位置与原因，不含图片内容）。迁移经 imports journal
 * 登记（Wave 4）：CAS 用同一 operationId 提交，强杀后可 reconciliation。
 */
async function convergeInlineImages({
  service,
  operations,
  assetStoreDriver,
  onDiagnostic,
}: {
  service: PetPreferencesRepositoryService;
  operations: PetPreferencesOperations;
  assetStoreDriver: AppDataAssetStoreDriver | null;
  onDiagnostic?: PetPreferencesRepositoryServiceOptions['onDiagnostic'];
}): Promise<void> {
  const base = service.readSnapshot();
  if (!base || assetStoreDriver === null) {
    return;
  }
  const preferences = base.preferences;

  if (countInlineImages(preferences) === 0) {
    return;
  }

  const transactionId = `legacy-inline-image-${defaultCreateImportTransactionSuffix()}`;
  const operationId = `import:${transactionId}`;
  let journalActive = false;
  try {
    await beginImportTransaction({ transactionId, operationId, kind: 'legacy-inline-image' });
    journalActive = true;
  } catch {
    // journal 登记失败不阻断迁移（reconciliation 缺席时回退既有重试语义）。
  }

  const migration = await migrateInlineImagesToAssetStore(
    preferences,
    assetStoreDriver,
  );
  const report = migration.report;

  onDiagnostic?.({
    category: 'preferences-repository',
    message: 'inline image migration finished',
    detail: {
      installedCount: report.installedCount,
      violationCount: report.violations.length,
      violations: report.violations
        .slice(0, 20)
        .map((violation) => `${violation.location}:${violation.reason}`)
        .join(','),
    },
  });

  if (report.installedCount === 0) {
    if (journalActive) {
      try {
        await finishImportTransaction(transactionId);
      } catch {
        // 保留待 reconcile。
      }
    }
    return;
  }

  if (journalActive) {
    try {
      await markImportAssetsInstalled(transactionId, collectInstalledImportedAssetIds(migration.preferences));
    } catch {
      // 阶段推进失败：reconciliation 以 operationId 回执为准。
    }
  }

  const outcome = await operations.replacePreferences(migration.preferences, {
    operationId,
    expectedRevision: base.revision,
  });
  if (outcome.status !== 'committed' && outcome.status !== 'unchanged') {
    // 提交失败：内存快照仍是原文，下轮 bootstrap 重试；不回滚已安装资产
    // （重试按内容定址幂等覆盖，不产生重复）。
    onDiagnostic?.({
      category: 'preferences-repository',
      message: 'inline image migration commit failed; will retry on next bootstrap',
      detail: { outcome: outcome.status },
    });
    return;
  }

  if (journalActive) {
    try {
      await markImportPreferencesCommitted(transactionId);
      await finishImportTransaction(transactionId);
    } catch {
      // "CAS 后、通知前"强杀窗口：reconciliation 以 envelope 回执闭环。
    }
  }
}

function collectInstalledImportedAssetIds(preferences: PetPreferences): string[] {
  const assetIds = new Set<string>();
  for (const suite of preferences.suiteLibrary.suites) {
    for (const item of suite.galleryItems) {
      if (item.assetId?.startsWith('user:imported/legacy-preferences/')) {
        assetIds.add(item.assetId);
      }
    }
  }
  return [...assetIds];
}


function defaultCreateImportTransactionSuffix(): string {
  const cryptoRef = (globalThis as { crypto?: Crypto }).crypto;
  return cryptoRef?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
