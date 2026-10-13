import { isTauriRuntime } from '../pet-app/runtime-environment';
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
import { sanitizePetPreferences } from './pet-preferences-migration';
import {
  createPetPreferencesRepositoryService,
  type PetPreferencesRepositoryService,
  type PetPreferencesRepositoryServiceOptions,
} from './pet-preferences-repository-service';
import {
  createPetPreferencesOperations,
  type PetPreferencesOperations,
} from './pet-preferences-service-operations';
import type {
  PetPreferencesRepository,
  PreferencesSnapshot,
} from './pet-preferences-repository';
import type { PetPreferences } from './pet-preferences-types';
import { normalizeSuiteGalleryCatalog } from './pet-suite-asset-catalog';
import { createStoredPetPreferencesValue } from './pet-preferences-storage';
import { createPreferencesMutationIdentity } from './pet-preferences-repository';

/**
 * 各窗口统一的 preferences bootstrap（ZP-2026-0067 Wave 2）：
 * 1. 按运行环境选择 repository：Tauri → AppLocalData canonical；纯浏览器 → 显式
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
	// 空 registry（全新安装尚无 user 资产）也要包装：后续导入安装的资产依赖
	// 读取路径的增量合并进入 registry，跳过会让首台机器上的导入套组头像
	// 解析失败直到重启。
	if (!installedAssetRegistry) {
		return repository;
	}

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
  assetStoreDriver?: AppDataAssetStoreDriver | null;
  onDiagnostic?: Parameters<typeof createPetPreferencesRepositoryService>[0]['onDiagnostic'];
} = {}): Promise<PetPreferencesBootstrapOutcome> {
  const assetStoreDriver = options.assetStoreDriver !== undefined
    ? options.assetStoreDriver
    : (isTauriRuntime() ? createTauriAppDataAssetStoreDriver() : null);
  const repository = withInstalledAssetRefResolution(
    options.repository ??
      (isTauriRuntime()
        ? createTauriAppDataPreferencesRepository()
        : createBrowserSandboxPreferencesRepository()),
    options.installedAssetRegistry,
    resolveInstalledAssetRegistryRefreshDriver(assetStoreDriver),
  );

  const service = createPetPreferencesRepositoryService({
    repository,
    onDiagnostic: options.onDiagnostic,
  });

  // 启动 reconciliation 先于新导入与 GC（Wave 4）。
  await reconcileImportTransactionsOnBootstrap({ assetStoreDriver, onDiagnostic: options.onDiagnostic });

  const mount = await service.mount();

  if (mount.status !== 'ready') {
    return {
      status: mount.status,
      repositoryKind: repository.kind,
    };
  }

  const operations = createPetPreferencesOperations(service, {
    installedAssetRegistry: options.installedAssetRegistry,
  });

  await convergeSuiteGalleryCatalog({
    service,
    repository,
    installedAssetRegistry: options.installedAssetRegistry,
    onDiagnostic: options.onDiagnostic,
  });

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
 * 启动 reconciliation（Wave 4）：先于新导入与 GC 处理遗留 imports 事务。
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
  const preferences = service.getSnapshot();
  if (!preferences || assetStoreDriver === null) {
    return;
  }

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

  const outcome = await operations.replacePreferences(migration.preferences, { operationId });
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
