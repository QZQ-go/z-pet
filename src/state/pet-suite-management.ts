import {
  type PetManagementSpaceProbe,
  type PetManagementSuiteSummary,
  petManagementWorkspaceBinding,
} from '../suite/pet-management-contract';
import {
  PetPreferencesMutationConflictError,
  type PetPreferencesRepositoryService,
  type PetPreferencesSubmitOutcome,
} from './pet-preferences-repository-service';
import type { PetPreferencesOperations } from './pet-preferences-service-operations';
import { setActiveSuiteInPreferences } from './pet-preferences-service-state';
import type { PetPreferences, PetSuite } from './pet-preferences-types';
import { isBuiltinPetSuite, isBuiltinPetSuiteId, projectPetSuitePolicy } from './pet-suite-policy';

/**
 * 外部管理通道的套组管理 façade（ZP-2026-0155 阶段 A）。
 *
 * 职责：在共享 `PetPreferencesOperations` 提交管线之上补齐外部写操作需要的
 * 精确结果——外部 operationId、严格前置条件（expectedRevision 不重算）、
 * 来自实际成功提交那一次状态变换的 previousSuiteId / committedRevision。
 * UI 与内置助手继续走原 `PetPreferencesOperations`，语义不变。
 *
 * - 查询读 repository service 的完整快照：main 窗口快照不受原生
 *   `suite_library` 投影 128 截断影响，coverage 恒为 full；
 * - 删除与恢复受套组策略约束，拒绝内置身份时不发起聊天交接；
 * - 预览只读：探测函数由装配层注入（原生 space probe），不初始化助理空间。
 */

export interface PetSuiteManagementFacadeDeps {
  service: PetPreferencesRepositoryService;
  operations: PetPreferencesOperations;
  /**
   * 只读探测目标套组是否已有助理空间目录；缺省（无法探测）按 unknown 报告，
   * 不猜测。实现不得创建目录或读写 state.json。
   */
  probeAssistantSpace?: (suiteId: string) => Promise<PetManagementSpaceProbe | null>;
  /** Post-commit asset cleanup for a restore slot rotation. */
  afterSuiteRestoreCommitted?: (preferences: PetPreferences) => Promise<void>;
}

export type PetSuiteManagementListOutcome =
  | { status: 'ready'; revision: number; coverage: 'full'; suites: PetManagementSuiteSummary[] }
  | { status: 'not-ready' };

export type PetSuiteManagementShowOutcome =
  | { status: 'ready'; revision: number; suite: PetManagementSuiteSummary }
  | { status: 'suite-not-found'; revision: number }
  | { status: 'not-ready' };

export interface PetSuiteManagementDeletePreview {
  status: 'ready';
  revision: number;
  target: { suiteId: string; name: string; isActive: boolean };
  /** 删除当前宠时的回落套组；非当前宠删除为 null（当前宠不变）。 */
  fallbackSuiteId: string | null;
  suiteCount: number;
  retention: {
    /** 素材与聊天历史默认保留，本命令不执行清理。 */
    assets: 'preserved';
    chats: 'preserved';
    assistantSpace: 'exists' | 'absent' | 'unknown';
    /** 被删除 suite 当前绑定的工作区类型；探测失败时省略。 */
    assistantWorkspace?: 'shared' | 'dedicated';
  };
  /** 命中即拒绝执行（如 last-suite）。 */
  blockers: ('suite-protected' | 'last-suite')[];
}

export type PetSuiteManagementDeletePreviewOutcome =
  | PetSuiteManagementDeletePreview
  | { status: 'suite-not-found'; revision: number }
  | { status: 'not-ready' };

export type PetSuiteManagementWriteFailureCode =
  | 'suite-not-found'
  | 'suite-protected'
  | 'last-suite'
  | 'recovery-slot-unavailable'
  | 'recovery-slot-corrupt'
  | 'revision-conflict'
  | 'preferences-unavailable'
  | 'storage-failure'
  | 'invalid-request'
  | 'internal-error';

export type PetSuiteManagementWriteOutcome =
  | {
    status: 'committed';
    command: 'suite-activate' | 'suite-delete' | 'suite-restore';
    committedRevision: number;
    activeSuiteId: string;
    /** suite-activate：成功提交那一次变换之前的活动套组。 */
    previousSuiteId?: string | null;
    /** suite-delete：删除当前宠后的回落套组。 */
    fallbackSuiteId?: string | null;
    restoredName?: string;
    restoredVersion?: string | null;
    retainedName?: string;
    retainedVersion?: string | null;
  }
  | {
    status: 'unchanged';
    command: 'suite-activate';
    reason: 'already-active';
    observedRevision: number;
    activeSuiteId: string;
  }
  | {
    status: 'failed';
    command: 'suite-activate' | 'suite-delete' | 'suite-restore';
    code: PetSuiteManagementWriteFailureCode;
    /** storage-failure / preferences-unavailable 可安全重试（同 operationId）。 */
    retryable: boolean;
  };

export interface PetSuiteManagementFacade {
  listSuites(): PetSuiteManagementListOutcome;
  showSuite(suiteId: string): PetSuiteManagementShowOutcome;
  previewDeleteSuite(suiteId: string): Promise<PetSuiteManagementDeletePreviewOutcome>;
  activateSuite(input: { suiteId: string; operationId: string }): Promise<PetSuiteManagementWriteOutcome>;
  deleteSuite(input: {
    suiteId: string;
    operationId: string;
    expectedRevision: number;
  }): Promise<PetSuiteManagementWriteOutcome>;
  restoreSuite(input: { suiteId: string; operationId: string; expectedRevision: number }): Promise<PetSuiteManagementWriteOutcome>;
}

/** 套组摘要投影。旧 assetCount 沿用原生 suite_entry 的外观 URL 计数。 */
export function projectPetManagementSuiteSummary(
  suite: PetSuite,
  activeSuiteId: string,
  recoverySuite?: PetSuite,
  recoveryCorrupt = false,
): PetManagementSuiteSummary {
  const appearanceSources = suite.appearanceSources ?? {};
  const appearanceSlotCount = Object.values(appearanceSources).filter(
    (source) => typeof source === 'string' && source.length > 0,
  ).length;
  const currentVersion = suite.packageMetadata?.version;
  const builtin = isBuiltinPetSuite(suite);
  const imported = suite.provenance?.type === 'imported' || typeof suite.importedAt === 'string';
  const recovery = builtin ? undefined : recoverySuite;

  return {
    suiteId: suite.id,
    name: suite.name,
    active: suite.id === activeSuiteId,
    source: builtin ? 'builtin' : imported ? 'imported' : 'user',
    ...(currentVersion ? { currentVersion } : {}),
    appearanceSlotCount,
    assetCount: appearanceSlotCount,
    ...(recovery ? {
      recoveryVersion: {
        name: recovery.name,
        ...(recovery.packageMetadata?.version ? { version: recovery.packageMetadata.version } : {}),
      },
    } : {}),
    recoveryState: recovery ? 'available' : !builtin && recoveryCorrupt ? 'corrupt' : 'none',
  };
}

function mapSubmitFailure(
  command: 'suite-activate' | 'suite-delete' | 'suite-restore',
  outcome: Extract<PetPreferencesSubmitOutcome, { status: 'conflict' | 'commit-outcome-unknown' | 'storage-failure' | 'not-ready' }>,
): PetSuiteManagementWriteOutcome {
  if (outcome.status === 'not-ready') {
    return { status: 'failed', command, code: 'preferences-unavailable', retryable: true };
  }

  if (outcome.status === 'storage-failure' || outcome.status === 'commit-outcome-unknown') {
    return { status: 'failed', command, code: 'storage-failure', retryable: true };
  }

  switch (outcome.reason) {
    case 'suite-not-found':
      return { status: 'failed', command, code: 'suite-not-found', retryable: false };
    case 'suite-protected':
      return { status: 'failed', command, code: 'suite-protected', retryable: false };
    case 'last-suite':
      return { status: 'failed', command, code: 'last-suite', retryable: false };
    case 'recovery-slot-unavailable':
      return { status: 'failed', command, code: 'recovery-slot-unavailable', retryable: false };
    case 'recovery-slot-corrupt':
      return { status: 'failed', command, code: 'recovery-slot-corrupt', retryable: false };
    case 'revision-conflict':
      return { status: 'failed', command, code: 'revision-conflict', retryable: false };
    default:
      return { status: 'failed', command, code: 'invalid-request', retryable: false };
  }
}

export function createPetSuiteManagementFacade(
  deps: PetSuiteManagementFacadeDeps,
): PetSuiteManagementFacade {
  const { service, operations, probeAssistantSpace, afterSuiteRestoreCommitted } = deps;

  function readSnapshot(): { preferences: PetPreferences; revision: number } | null {
    return service.readSnapshot();
  }

  return {
    listSuites() {
      const snapshot = readSnapshot();
      if (!snapshot) {
        return { status: 'not-ready' };
      }

      const { preferences, revision } = snapshot;
      const activeSuiteId = preferences.suiteLibrary.activeSuiteId;

      return {
        status: 'ready',
        revision,
        coverage: 'full',
        suites: preferences.suiteLibrary.suites.map((suite) =>
          projectPetManagementSuiteSummary(
            suite,
            activeSuiteId,
            preferences.suiteRecoverySlots[suite.id]?.suite,
            preferences.suiteRecoveryCorruptSuiteIds.includes(suite.id),
          ),
        ),
      };
    },

    showSuite(suiteId) {
      const snapshot = readSnapshot();
      if (!snapshot) {
        return { status: 'not-ready' };
      }

      const { preferences, revision } = snapshot;
      const suite = preferences.suiteLibrary.suites.find((candidate) => candidate.id === suiteId);

      if (!suite) {
        return { status: 'suite-not-found', revision };
      }

      return {
        status: 'ready',
        revision,
        suite: projectPetManagementSuiteSummary(
          suite,
          preferences.suiteLibrary.activeSuiteId,
          preferences.suiteRecoverySlots[suite.id]?.suite,
          preferences.suiteRecoveryCorruptSuiteIds.includes(suite.id),
        ),
      };
    },

    async previewDeleteSuite(suiteId) {
      const snapshot = readSnapshot();
      if (!snapshot) {
        return { status: 'not-ready' };
      }

      const { preferences, revision } = snapshot;
      const suite = preferences.suiteLibrary.suites.find((candidate) => candidate.id === suiteId);

      if (!suite) {
        return { status: 'suite-not-found', revision };
      }

      const library = preferences.suiteLibrary;
      const isActive = library.activeSuiteId === suiteId;
      const remaining = library.suites.filter((candidate) => candidate.id !== suiteId);
      const probe = probeAssistantSpace ? await probeAssistantSpace(suiteId) : null;
      const policy = projectPetSuitePolicy(suite, library);

      return {
        status: 'ready',
        revision,
        target: { suiteId, name: suite.name, isActive },
        fallbackSuiteId: isActive && policy.canDelete ? remaining[0].id : null,
        suiteCount: library.suites.length,
        retention: {
          assets: 'preserved',
          chats: 'preserved',
          assistantSpace: probe?.status ?? 'unknown',
          ...(petManagementWorkspaceBinding(probe)
            ? { assistantWorkspace: petManagementWorkspaceBinding(probe) }
            : {}),
        },
        blockers: policy.canDelete ? [] : [isBuiltinPetSuite(suite) ? 'suite-protected' : 'last-suite'],
      };
    },

    async activateSuite({ suiteId, operationId }) {
      // previousSuiteId 只能来自实际成功提交的那次 recompute：CAS 重算会覆盖
      // 捕获值，最终留下的就是赢得提交那次的前值；no-op 尝试显式清空。
      let previousSuiteId: string | null = null;
      let observedNoOp = false;
		const before = readSnapshot();
		if (!before) return { status: 'failed', command: 'suite-activate', code: 'preferences-unavailable', retryable: true };
		const previousActiveSuiteId = before.preferences.suiteLibrary.activeSuiteId;
		if (previousActiveSuiteId === suiteId) {
			const outcome = await operations.setActiveSuiteId(suiteId, { operationId, handoffToken: operationId });
			if (outcome.status === 'unchanged') {
				return {
					status: 'unchanged',
					command: 'suite-activate',
					reason: 'already-active',
					observedRevision: service.getRevision() ?? 0,
					activeSuiteId: suiteId,
				};
			}
			return outcome.status === 'committed'
				? { status: 'committed', command: 'suite-activate', committedRevision: outcome.committedRevision, activeSuiteId: suiteId, previousSuiteId: null }
				: mapSubmitFailure('suite-activate', outcome as Exclude<typeof outcome, { status: 'committed' | 'unchanged' }>);
		}

		const commit = () => operations.submitPlan({
        kind: 'app-field',
        operationId,
        fingerprintSource: { operation: 'mgmt-suite-activate', suiteId },
        recompute: (current) => {
          if (current.suiteLibrary.activeSuiteId !== previousActiveSuiteId) {
            throw new PetPreferencesMutationConflictError('revision-conflict');
          }
          if (!current.suiteLibrary.suites.some((candidate) => candidate.id === suiteId)) {
            throw new PetPreferencesMutationConflictError('suite-not-found');
          }

          const next = setActiveSuiteInPreferences(current, suiteId);

          if (next === current) {
            observedNoOp = true;
            previousSuiteId = null;
          } else {
            observedNoOp = false;
            previousSuiteId = current.suiteLibrary.activeSuiteId;
          }

          return next;
        },
      });
		const outcome = previousActiveSuiteId === suiteId
			? await commit()
			: await operations.runSuiteHandoff(previousActiveSuiteId, suiteId, { handoffToken: operationId, operationId }, commit);

      if (outcome.status === 'committed') {
        return {
          status: 'committed',
          command: 'suite-activate',
          committedRevision: outcome.committedRevision,
          activeSuiteId: suiteId,
          previousSuiteId,
        };
      }

      if (outcome.status === 'unchanged') {
        // 仅在 no-op 由“目标已是当前宠”产生时报告 already-active；目标缺失
        // 已在 recompute 转成 suite-not-found 冲突，不会走到这里。
        if (!observedNoOp) {
          return { status: 'failed', command: 'suite-activate', code: 'internal-error', retryable: false };
        }

        return {
          status: 'unchanged',
          command: 'suite-activate',
          reason: 'already-active',
          observedRevision: service.getRevision() ?? 0,
          activeSuiteId: suiteId,
        };
      }

      return mapSubmitFailure('suite-activate', outcome);
    },

    async deleteSuite({ suiteId, operationId, expectedRevision }) {
		if (isBuiltinPetSuiteId(suiteId)) {
			return { status: 'failed', command: 'suite-delete', code: 'suite-protected', retryable: false };
		}
		const before = readSnapshot();
		if (!before) return { status: 'failed', command: 'suite-delete', code: 'preferences-unavailable', retryable: true };
		const oldActiveSuiteId = before.preferences.suiteLibrary.activeSuiteId;
		const isActiveSuite = oldActiveSuiteId === suiteId;
		let fallbackSuiteId: string | null = isActiveSuite
			? before.preferences.suiteLibrary.suites.find((suite) => suite.id !== suiteId)?.id
			?? null
			: null;
		const commit = () => operations.submitPlan({
        kind: 'suite-field',
        targetSuiteId: suiteId,
        operationId,
        // 严格前置条件：候选只对该 revision 有效，冲突不重算（重新预览）。
        expectedRevision,
        fingerprintSource: { operation: 'mgmt-suite-delete', suiteId },
        recompute: (current) => {
          if (isActiveSuite && current.suiteLibrary.activeSuiteId !== oldActiveSuiteId) {
            throw new PetPreferencesMutationConflictError('revision-conflict');
          }
          const suite = current.suiteLibrary.suites.find((candidate) => candidate.id === suiteId);

          if (!suite) {
            throw new PetPreferencesMutationConflictError('suite-not-found');
          }

          if (!projectPetSuitePolicy(suite, current.suiteLibrary).canDelete) {
            throw new PetPreferencesMutationConflictError('last-suite');
          }

          const suites = current.suiteLibrary.suites.filter((candidate) => candidate.id !== suiteId);
          const wasActive = current.suiteLibrary.activeSuiteId === suiteId;
          const nextActiveSuiteId = wasActive ? suites[0].id : current.suiteLibrary.activeSuiteId;
          fallbackSuiteId = wasActive ? suites[0].id : null;

          // 与 UI deleteSuite 相同的回落语义：中间态保持旧 active 指向已删除
          // 套组，再显式切换，保证顶层投影按回落套组重派生。
          return setActiveSuiteInPreferences(
            {
              ...current,
              suiteLibrary: {
                ...current.suiteLibrary,
                suites,
              },
            },
            nextActiveSuiteId,
          );
        },
      });
		const outcome = isActiveSuite && fallbackSuiteId
			? await operations.runSuiteHandoff(oldActiveSuiteId, fallbackSuiteId, { handoffToken: operationId, operationId }, commit)
			: await commit();

      if (outcome.status === 'committed') {
        return {
          status: 'committed',
          command: 'suite-delete',
          committedRevision: outcome.committedRevision,
          activeSuiteId: outcome.snapshot.suiteLibrary.activeSuiteId,
          fallbackSuiteId,
        };
      }

      // 删除没有合法的 unchanged：目标缺失 / 最后一只已在 recompute 转成
      // 类型化冲突。兜底为 internal-error，不包装成成功。
      if (outcome.status === 'unchanged') {
        return { status: 'failed', command: 'suite-delete', code: 'internal-error', retryable: false };
      }

      return mapSubmitFailure('suite-delete', outcome);
    },

    async restoreSuite({ suiteId, operationId, expectedRevision }) {
      if (isBuiltinPetSuiteId(suiteId)) {
        return { status: 'failed', command: 'suite-restore', code: 'suite-protected', retryable: false };
      }
      const snapshot = readSnapshot();
      if (!snapshot) return { status: 'failed', command: 'suite-restore', code: 'preferences-unavailable', retryable: true };
      const suite = snapshot.preferences.suiteLibrary.suites.find((candidate) => candidate.id === suiteId);
      if (!suite) return { status: 'failed', command: 'suite-restore', code: 'suite-not-found', retryable: false };
      const recovery = snapshot.preferences.suiteRecoverySlots[suiteId]?.suite;
      if (!recovery) return {
        status: 'failed', command: 'suite-restore',
        code: snapshot.preferences.suiteRecoveryCorruptSuiteIds.includes(suiteId) ? 'recovery-slot-corrupt' : 'recovery-slot-unavailable',
        retryable: false,
      };
      if (recovery.id !== suiteId) {
        return { status: 'failed', command: 'suite-restore', code: 'recovery-slot-corrupt', retryable: false };
      }
      const outcome = await operations.replaceSuitePackage(suiteId, recovery, {
        operationId,
        expectedRevision,
        kind: 'suite-package-restore',
      });
      if (outcome.status === 'committed') {
        if (afterSuiteRestoreCommitted) await afterSuiteRestoreCommitted(outcome.snapshot).catch(() => undefined);
        return {
          status: 'committed',
          command: 'suite-restore',
          committedRevision: outcome.committedRevision,
          activeSuiteId: outcome.snapshot.suiteLibrary.activeSuiteId,
          restoredName: recovery.name,
          restoredVersion: recovery.packageMetadata?.version ?? null,
          retainedName: suite.name,
          retainedVersion: suite.packageMetadata?.version ?? null,
        };
      }
      if (outcome.status === 'unchanged') {
        return { status: 'failed', command: 'suite-restore', code: 'internal-error', retryable: false };
      }
      return mapSubmitFailure('suite-restore', outcome);
    },
  };
}
