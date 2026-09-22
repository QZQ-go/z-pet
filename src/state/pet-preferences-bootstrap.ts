import { isTauriRuntime } from '../pet-app/runtime-environment';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import type { AppDataAssetStoreDriver } from '../asset-store/pet-app-data-asset-store';
import { createTauriAppDataAssetStoreDriver } from '../asset-store/pet-tauri-app-data-asset-store';
import { PREFERENCES_KEY } from './pet-preferences-types';
import { measureLegacyCandidateBytes } from './pet-preferences-legacy-candidate';
import { sanitizePetPreferences } from './pet-preferences-migration';
import {
  countInlineImages,
  migrateInlineImagesToAssetStore,
} from './pet-preferences-inline-image-migration';
import {
  createBrowserSandboxPreferencesRepository,
} from './pet-preferences-browser-sandbox-repository';
import {
  collectTauriLegacyPreferencesCandidate,
  createTauriAppDataPreferencesRepository,
} from './pet-preferences-tauri-repository';
import {
  createPetPreferencesRepositoryService,
  type PetPreferencesRepositoryService,
} from './pet-preferences-repository-service';
import {
  createPetPreferencesOperations,
  type PetPreferencesOperations,
} from './pet-preferences-service-operations';
import {
  PREFERENCES_LEGACY_CANDIDATE_MAX_BYTES,
  type LegacyCandidateSummary,
  type LegacyPreferencesCandidate,
  type PetPreferencesRepository,
  type PreferencesSnapshot,
} from './pet-preferences-repository';

/**
 * 各窗口统一的 preferences bootstrap（ZP-2026-0067 Wave 2）：
 * 1. 按运行环境选择 repository：Tauri → AppLocalData canonical；纯浏览器 → 显式
 *    browser-sandbox（不是桌面事实源）；
 * 2. mount 完成 loadAndSubscribe 与必要的 legacy 初始化，之后才允许挂载消费者；
 * 3. ready 时返回 service + operations。
 *
 * 桌面 repository 初始化失败不得静默退回 localStorage：失败状态原样上抛，
 * 由窗口显示恢复 / 重试表面。
 */

export type PetPreferencesBootstrapOutcome =
  | {
      status: 'ready';
      repositoryKind: PetPreferencesRepository['kind'];
      service: PetPreferencesRepositoryService;
      operations: PetPreferencesOperations;
    }
  | {
      status: 'needs-selection';
      repositoryKind: PetPreferencesRepository['kind'];
      pendingCandidates: LegacyCandidateSummary[];
    }
  | {
      status: 'invalid-legacy';
      repositoryKind: PetPreferencesRepository['kind'];
      reason: string;
    }
  | {
      status: 'recovery-required' | 'corrupt-no-recovery' | 'unsupported-schema' | 'storage-failure';
      repositoryKind: PetPreferencesRepository['kind'];
    };

function inspectRawLegacyCandidate(raw: string | null): LegacyPreferencesCandidate {
  if (raw === null) {
    return { status: 'absent' };
  }

  if (measureLegacyCandidateBytes(raw) > PREFERENCES_LEGACY_CANDIDATE_MAX_BYTES) {
    return {
      status: 'oversized',
      byteLength: measureLegacyCandidateBytes(raw),
      sourceCategory: 'browser-dev-origin',
    };
  }

  return { status: 'present', raw, sourceCategory: 'browser-dev-origin' };
}

function collectBrowserSandboxLegacyCandidate(): LegacyPreferencesCandidate | null {
  if (typeof window === 'undefined') {
    return { status: 'absent' };
  }

  // 浏览器禁用或环境不提供 localStorage（jsdom + Node 实验标志等）时，
  // legacy 候选按不存在处理：canonical 初始化为默认值，而不是误报候选损坏。
  if (typeof window.localStorage?.getItem !== 'function') {
    return { status: 'absent' };
  }

  try {
    return inspectRawLegacyCandidate(window.localStorage.getItem(PREFERENCES_KEY));
  } catch {
    return { status: 'unreadable', sourceCategory: 'browser-dev-origin' };
  }
}

/**
 * 注入 storage 的窗口（测试 / 浏览器 smoke）从同一 storage 采集 legacy 候选，
 * 使 legacy 种子数据与 sandbox canonical 保持同一事实源。
 */
export function createStorageBackedLegacyCandidate(
  storage: Pick<Storage, 'getItem'>,
): () => LegacyPreferencesCandidate | null {
  return () => {
    try {
      return inspectRawLegacyCandidate(storage.getItem(PREFERENCES_KEY));
    } catch {
      return { status: 'unreadable', sourceCategory: 'browser-dev-origin' };
    }
  };
}

/**
 * 稳定 asset ref 在 load 后解析（任务文档 §迁移语义）：canonical/迁移 sanitize 是
 * 纯函数、不携带运行时 asset registry；窗口 bootstrap 在读取路径上用本窗口的
 * installed asset registry 重投影，使 user asset ref 解析为可用 `src`。
 * envelope 内容不变，只影响内存快照；提交路径由 operations 的 registry sanitize 承接。
 */
function withInstalledAssetRefResolution(
	repository: PetPreferencesRepository,
	installedAssetRegistry?: InstalledAssetRegistry,
): PetPreferencesRepository {
	if (!installedAssetRegistry || Object.keys(installedAssetRegistry).length === 0) {
		return repository;
	}

	const resolveSnapshot = (snapshot: PreferencesSnapshot): PreferencesSnapshot => ({
		revision: snapshot.revision,
		preferences: sanitizePetPreferences({
			...snapshot.preferences,
			installedAssetRegistry,
		}),
	});

	return {
		...repository,
		async load() {
			const result = await repository.load();
			return result.status === 'ready'
				? { status: 'ready', snapshot: resolveSnapshot(result.snapshot) }
				: result;
		},
		async initializeFromLegacy(candidate) {
			const initialization = await repository.initializeFromLegacy(candidate);
			return initialization.status === 'ready'
				? { ...initialization, snapshot: resolveSnapshot(initialization.snapshot) }
				: initialization;
		},
		async loadAndSubscribe(listener) {
			const subscription = await repository.loadAndSubscribe(listener);
			return subscription.status === 'ready'
				? { ...subscription, snapshot: resolveSnapshot(subscription.snapshot) }
				: subscription;
		},
	};
}

export async function bootstrapPetPreferences(options: {
  repository?: PetPreferencesRepository;
  installedAssetRegistry?: InstalledAssetRegistry;
  legacyCandidate?: () => LegacyPreferencesCandidate | null;
  assetStoreDriver?: AppDataAssetStoreDriver | null;
  onDiagnostic?: Parameters<typeof createPetPreferencesRepositoryService>[0]['onDiagnostic'];
} = {}): Promise<PetPreferencesBootstrapOutcome> {
  const repository = withInstalledAssetRefResolution(
    options.repository ??
      (isTauriRuntime()
        ? createTauriAppDataPreferencesRepository()
        : createBrowserSandboxPreferencesRepository()),
    options.installedAssetRegistry,
  );

  const legacyCandidate = options.legacyCandidate
    ?? (isTauriRuntime()
      ? collectTauriLegacyPreferencesCandidate
      : collectBrowserSandboxLegacyCandidate);

  const service = createPetPreferencesRepositoryService({
    repository,
    legacyCandidate,
    onDiagnostic: options.onDiagnostic,
  });

  const mount = await service.mount();

  if (mount.status === 'needs-selection') {
    return {
      status: 'needs-selection',
      repositoryKind: repository.kind,
      pendingCandidates: mount.pendingCandidates,
    };
  }

  if (mount.status === 'invalid-legacy') {
    return {
      status: 'invalid-legacy',
      repositoryKind: repository.kind,
      reason: mount.reason,
    };
  }

  if (mount.status !== 'ready') {
    return {
      status: mount.status,
      repositoryKind: repository.kind,
    };
  }

  const operations = createPetPreferencesOperations(service, {
    installedAssetRegistry: options.installedAssetRegistry,
  });

  await convergeInlineImages({
    service,
    operations,
    assetStoreDriver: options.assetStoreDriver !== undefined
      ? options.assetStoreDriver
      : (isTauriRuntime() ? createTauriAppDataAssetStoreDriver() : null),
    onDiagnostic: options.onDiagnostic,
  });

  return {
    status: 'ready',
    repositoryKind: repository.kind,
    service,
    operations,
  };
}

/**
 * canonical 存量内联图片收敛（Wave 3）：legacy 初始化、显式恢复或早期迁移
 * 写入 canonical 的 data URL 图片，在 bootstrap ready 后安装到 asset store、
 * 重写为稳定 user asset ref 并经 CAS 提交。迁移失败保留原文，下轮重试；
 * 违规记低敏诊断（位置与原因，不含图片内容）。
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
  onDiagnostic?: Parameters<typeof createPetPreferencesRepositoryService>[0]['onDiagnostic'];
}): Promise<void> {
  const preferences = service.getSnapshot();
  if (!preferences || assetStoreDriver === null) {
    return;
  }

  if (countInlineImages(preferences) === 0) {
    return;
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
    return;
  }

  const outcome = await operations.replacePreferences(migration.preferences);
  if (outcome.status !== 'committed' && outcome.status !== 'unchanged') {
    // 提交失败：内存快照仍是原文，下轮 bootstrap 重试；不回滚已安装资产
    // （重试按内容定址幂等覆盖，不产生重复）。
    onDiagnostic?.({
      category: 'preferences-repository',
      message: 'inline image migration commit failed; will retry on next bootstrap',
      detail: { outcome: outcome.status },
    });
  }
}
