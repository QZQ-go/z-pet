import {
  computePreferencesMutationFingerprint,
  type LegacyCandidateSummary,
  type LegacyPreferencesCandidate,
  type PetPreferencesRepository,
  type PreferencesMutationKind,
  type PreferencesRevisionEvent,
  type PreferencesSnapshot,
} from './pet-preferences-repository';
import type { PetPreferences } from './pet-preferences-types';

/**
 * 基于 repository 的异步 preferences service（ZP-2026-0067 Wave 2）。
 *
 * 契约：
 * - 保存成功（native commit 确认）后才替换内存 snapshot 并通知订阅者；
 *   失败或冲突未解决时保留最后一次成功状态，表面层保留草稿。
 * - mutation 通过 `PetPreferencesMutationPlan` 描述：service 在最新 snapshot 上重算，
 *     suite 相关编辑在发起时固定 `targetSuiteId`，重试不跟随新的 active suite。
 * - revision 事件只携带 revision：其他窗口提交后本服务 reload 追平；自身提交产生的
 *   事件 revision 不高于已知值，不会形成循环。
 * - 所有 publish / reload 结果经同一 revision 门禁，延迟旧响应不能回退状态。
 */

export class PetPreferencesMutationConflictError extends Error {
  constructor(readonly conflictReason: string) {
    super(`preferences mutation conflict: ${conflictReason}`);
    this.name = 'PetPreferencesMutationConflictError';
  }
}

export interface PetPreferencesMutationPlan {
  kind: PreferencesMutationKind;
  /** suite 相关 mutation 必须固定目标套组；重试期间套组被删除时由 recompute 报冲突。 */
  targetSuiteId?: string;
  /** mutation 内容身份来源；同一 submit 的重试使用相同 fingerprint。 */
  fingerprintSource: unknown;
  /**
   * 显式 operationId（imports 事务 journal 的提交证据链）：携带时同一 submit 的
   * 全部重试用同一 ID，envelope 回执可被 reconciliation 反查。缺省自动生成。
   */
  operationId?: string;
  /**
   * 基于最新 snapshot 的局部重算。返回同一引用表示无变化（不提交）；
   * 抛出 `PetPreferencesMutationConflictError` 表示字段级冲突（整库恢复等不自动 rebase 的
   * mutation 应直接抛出）。
   */
  recompute(current: PetPreferences): PetPreferences;
}

export type PetPreferencesSubmitOutcome =
  | { status: 'committed'; snapshot: PetPreferences }
  | { status: 'unchanged'; snapshot: PetPreferences }
  | { status: 'conflict'; snapshot: PetPreferences; reason: string }
  | { status: 'storage-failure'; snapshot: PetPreferences }
  | { status: 'not-ready'; snapshot: null };

export type PetPreferencesMountOutcome =
  | { status: 'ready' }
  | { status: 'needs-selection'; pendingCandidates: LegacyCandidateSummary[] }
  | { status: 'invalid-legacy'; reason: string }
  | { status: 'recovery-required' }
  | { status: 'corrupt-no-recovery' }
  | { status: 'unsupported-schema' }
  | { status: 'storage-failure' };

export interface PetPreferencesRepositoryService {
  readonly repositoryKind: PetPreferencesRepository['kind'];
  /** mount 完成前为 null。 */
  getSnapshot(): PetPreferences | null;
  /** 当前已发布 revision；mount 完成前为 null。补偿事务用它绑定提交结果。 */
  getRevision(): number | null;
  subscribe(listener: (snapshot: PetPreferences) => void): () => void;
  /** 完成 loadAndSubscribe（必要时 initialize），随后才允许挂载消费者。 */
  mount(): Promise<PetPreferencesMountOutcome>;
  unmount(): void;
  /** 窗口重连 / 重新显示时显式 reload，追平最新 revision。 */
  reload(): Promise<void>;
  submit(plan: PetPreferencesMutationPlan): Promise<PetPreferencesSubmitOutcome>;
}

export interface PetPreferencesRepositoryServiceOptions {
  repository: PetPreferencesRepository;
  /** bootstrap 阶段的当前 origin legacy 候选采集；缺省视为 absent。 */
  legacyCandidate?: () => LegacyPreferencesCandidate | null;
  onDiagnostic?: (event: {
    category: 'preferences-repository';
    message: string;
    detail?: Record<string, string | number | boolean | null>;
  }) => void;
  /** revision 冲突后的重算上限；默认 3。 */
  maxConflictRetries?: number;
  createOperationId?: () => string;
}

const DEFAULT_MAX_CONFLICT_RETRIES = 3;

function defaultCreateOperationId(): string {
  const cryptoRef = (globalThis as { crypto?: Crypto }).crypto;
  const random = cryptoRef?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `op-${random}`;
}

function clonePetPreferences(preferences: PetPreferences): PetPreferences {
  return JSON.parse(JSON.stringify(preferences)) as PetPreferences;
}

export function createPetPreferencesRepositoryService(
  options: PetPreferencesRepositoryServiceOptions,
): PetPreferencesRepositoryService {
  const { repository } = options;
  const maxConflictRetries = options.maxConflictRetries ?? DEFAULT_MAX_CONFLICT_RETRIES;
  const createOperationId = options.createOperationId ?? defaultCreateOperationId;
  const listeners = new Set<(snapshot: PetPreferences) => void>();

  let snapshot: PreferencesSnapshot | null = null;
  let unsubscribeRevision: (() => void) | null = null;
  let reloadInFlight: Promise<void> | null = null;

  function notifyDiagnostic(message: string, detail?: Record<string, string | number | boolean | null>): void {
    try {
      options.onDiagnostic?.({ category: 'preferences-repository', message, detail });
    } catch {
      // 诊断回调异常不得影响状态机。
    }
  }

  function publish(next: PreferencesSnapshot): void {
    if (snapshot && next.revision < snapshot.revision) {
      // 延迟旧响应不能回退已发布状态。
      return;
    }

    const changed = !snapshot || next.revision !== snapshot.revision;
    snapshot = { revision: next.revision, preferences: clonePetPreferences(next.preferences) };

    if (changed) {
      const published = clonePetPreferences(snapshot.preferences);
      for (const listener of listeners) {
        try {
          listener(published);
        } catch {
          // 订阅者异常不得中断广播。
        }
      }
    }
  }

  async function reloadInternal(): Promise<void> {
    if (reloadInFlight) {
      return reloadInFlight;
    }

    reloadInFlight = (async () => {
      const result = await repository.load();

      if (result.status === 'ready') {
        publish(result.snapshot);
      } else {
        notifyDiagnostic(`preferences reload returned ${result.status}`);
      }
    })().finally(() => {
      reloadInFlight = null;
    });

    return reloadInFlight;
  }

  function handleRevisionEvent(event: PreferencesRevisionEvent): void {
    if (snapshot && event.revision > snapshot.revision) {
      void reloadInternal();
    }
  }

  async function mount(): Promise<PetPreferencesMountOutcome> {
    if (unsubscribeRevision) {
      return { status: 'ready' };
    }

    const subscription = await repository.loadAndSubscribe(handleRevisionEvent);
    unsubscribeRevision = subscription.unsubscribe;

    if (subscription.status === 'ready') {
      publish(subscription.snapshot);
      return { status: 'ready' };
    }

    if (subscription.status !== 'not-initialized') {
      return { status: subscription.status };
    }

    const candidate = options.legacyCandidate?.() ?? null;
    const initialization = await repository.initializeFromLegacy(candidate);

    switch (initialization.status) {
      case 'ready':
        publish(initialization.snapshot);
        return { status: 'ready' };
      case 'needs-selection':
        return { status: 'needs-selection', pendingCandidates: initialization.pendingCandidates };
      case 'invalid-legacy':
        return { status: 'invalid-legacy', reason: initialization.reason };
      case 'storage-failure':
        return { status: 'storage-failure' };
    }
  }

  return {
    repositoryKind: repository.kind,
    getSnapshot() {
      return snapshot ? clonePetPreferences(snapshot.preferences) : null;
    },
    getRevision() {
      return snapshot ? snapshot.revision : null;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    mount,
    unmount() {
      unsubscribeRevision?.();
      unsubscribeRevision = null;
      repository.dispose?.();
    },
    reload: reloadInternal,
    async submit(plan) {
      const operationId = plan.operationId ?? createOperationId();
      let attemptsRemaining = maxConflictRetries + 2;

      while (attemptsRemaining > 0) {
        attemptsRemaining -= 1;

        const current = snapshot;
        if (!current) {
          return { status: 'not-ready', snapshot: null };
        }

        let next: PetPreferences;
        try {
          // 与旧 service 契约一致：传入内部 snapshot 对象，返回同一引用表示无变化；
          // recompute 不得原地修改入参。
          next = plan.recompute(current.preferences);
        } catch (error) {
          if (error instanceof PetPreferencesMutationConflictError) {
            return {
              status: 'conflict',
              snapshot: clonePetPreferences(current.preferences),
              reason: error.conflictReason,
            };
          }

          throw error;
        }

        if (next === current.preferences) {
          return { status: 'unchanged', snapshot: clonePetPreferences(next) };
        }

        const result = await repository.commit({
          expectedRevision: current.revision,
          operationId,
          mutation: {
            kind: plan.kind,
            ...(plan.targetSuiteId !== undefined ? { targetSuiteId: plan.targetSuiteId } : {}),
            fingerprint: computePreferencesMutationFingerprint(plan.fingerprintSource),
          },
          nextPreferences: next,
        });

        switch (result.status) {
          case 'committed': {
            publish({
              revision: result.receipt.committedRevision,
              preferences: next,
            });
            return { status: 'committed', snapshot: clonePetPreferences(next) };
          }
          case 'already-committed': {
            // 本 submit 的先前提交已落盘（如 commit-outcome-unknown 后重试）：
            // reload 追平后按成功返回。
            await reloadInternal();
            const latest = snapshot;
            return latest
              ? { status: 'committed', snapshot: clonePetPreferences(latest.preferences) }
              : { status: 'storage-failure', snapshot: clonePetPreferences(current.preferences) };
          }
          case 'revision-conflict': {
            await reloadInternal();
            break;
          }
          case 'commit-outcome-unknown': {
            // 已落盘但响应未知：同 operationId 立即重试取得回执。
            break;
          }
          case 'invalid-request': {
            return {
              status: 'conflict',
              snapshot: clonePetPreferences(current.preferences),
              reason: `invalid-request:${result.reason}`,
            };
          }
          case 'payload-too-large': {
            notifyDiagnostic('preferences commit payload too large', {
              byteLength: result.byteLength,
              maxBytes: result.maxBytes,
            });
            return {
              status: 'storage-failure',
              snapshot: clonePetPreferences(current.preferences),
            };
          }
          case 'storage-failure': {
            notifyDiagnostic('preferences commit storage failure');
            return {
              status: 'storage-failure',
              snapshot: clonePetPreferences(current.preferences),
            };
          }
        }
      }

      const latest = snapshot;
      if (!latest) {
        return { status: 'not-ready', snapshot: null };
      }

      return {
        status: 'conflict',
        snapshot: clonePetPreferences(latest.preferences),
        reason: 'revision-conflict',
      };
    },
  };
}
