import { isTauriRuntime } from '../pet-app/runtime-environment';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import { PREFERENCES_KEY } from './pet-preferences-types';
import { measureLegacyCandidateBytes } from './pet-preferences-legacy-candidate';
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

function collectBrowserSandboxLegacyCandidate(): LegacyPreferencesCandidate | null {
  if (typeof window === 'undefined') {
    return { status: 'absent' };
  }

  let raw: string | null;
  try {
    raw = window.localStorage.getItem(PREFERENCES_KEY);
  } catch {
    return { status: 'unreadable', sourceCategory: 'browser-dev-origin' };
  }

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

export async function bootstrapPetPreferences(options: {
  repository?: PetPreferencesRepository;
  installedAssetRegistry?: InstalledAssetRegistry;
  onDiagnostic?: Parameters<typeof createPetPreferencesRepositoryService>[0]['onDiagnostic'];
} = {}): Promise<PetPreferencesBootstrapOutcome> {
  const repository =
    options.repository ??
    (isTauriRuntime()
      ? createTauriAppDataPreferencesRepository()
      : createBrowserSandboxPreferencesRepository());

  const legacyCandidate = isTauriRuntime()
    ? collectTauriLegacyPreferencesCandidate
    : collectBrowserSandboxLegacyCandidate;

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

  return {
    status: 'ready',
    repositoryKind: repository.kind,
    service,
    operations: createPetPreferencesOperations(service, {
      installedAssetRegistry: options.installedAssetRegistry,
    }),
  };
}
