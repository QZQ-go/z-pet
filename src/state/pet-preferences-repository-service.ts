import { changesBuiltinPet } from './pet-preferences-builtin';
import { isBuiltinPetSuiteId } from './pet-suite-policy';
import {
  computePreferencesMutationFingerprint,
  type PetPreferencesRepository,
  type PreferencesMutationKind,
  type PreferencesCommitRequest,
  type PreferencesCommitResult,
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
   * 候选所基于的 revision（ZP-2026-0151 R4）：携带时提交必须 CAS 到这个 revision，
   * 已发布的 revision 已推进就返回 conflict，不再按新 snapshot 重算。
   * 适用于「候选只对某一次读取有效」的整库替换（备份恢复），避免用旧候选覆盖
   * 其他窗口已提交的设置。
   */
  expectedRevision?: number;
  /**
   * 基于最新 snapshot 的局部重算。返回同一引用表示无变化（不提交）；
   * 抛出 `PetPreferencesMutationConflictError` 表示字段级冲突（整库恢复等不自动 rebase 的
   * mutation 应直接抛出）。
   */
  recompute(current: PetPreferences): PetPreferences;
}

export type PetPreferencesSubmitOutcome =
  | { status: 'committed'; snapshot: PetPreferences; committedRevision: number }
  | { status: 'unchanged'; snapshot: PetPreferences }
  | { status: 'conflict'; snapshot: PetPreferences; reason: string }
  | { status: 'commit-outcome-unknown'; snapshot: PetPreferences }
  | { status: 'storage-failure'; snapshot: PetPreferences }
  | { status: 'not-ready'; snapshot: null };

export type PetPreferencesMountOutcome =
  | { status: 'ready' }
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
  /**
   * 原子读取已发布 snapshot 与它对应的 revision（ZP-2026-0151 R4）。
   * 需要「候选 + expectedRevision 同源」的调用方（备份恢复）必须用它，
   * 不能分别调 `getSnapshot()` / `getRevision()` 再配对。
   */
  readSnapshot(): { preferences: PetPreferences; revision: number } | null;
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
  /** Populate in-memory defaults for compatible persisted snapshots. */
  projectSnapshot?: (preferences: PetPreferences) => PetPreferences;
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
const MAX_REVISION_CATCH_UP_LOADS = 3;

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
  let highestObservedRevision: number | null = null;
  let lifecycleGeneration = 0;
  let mounted = false;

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
    const projected = options.projectSnapshot?.(next.preferences) ?? next.preferences;
    snapshot = { revision: next.revision, preferences: clonePetPreferences(projected) };
    highestObservedRevision = Math.max(highestObservedRevision ?? next.revision, next.revision);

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
    if (!mounted) {
      return;
    }

    if (reloadInFlight) {
      return reloadInFlight;
    }

    const generation = lifecycleGeneration;
    let loads = 0;
    const inFlight = (async () => {
      while (loads < MAX_REVISION_CATCH_UP_LOADS) {
        loads += 1;
        const beforeRevision = snapshot?.revision ?? -1;
        let result;
        try {
          result = await repository.load();
        } catch (error) {
          notifyDiagnostic('preferences reload failed');
          throw error;
        }

        if (!mounted || generation !== lifecycleGeneration) {
          return;
        }

        if (result.status !== 'ready') {
          notifyDiagnostic(`preferences reload returned ${result.status}`);
          throw new Error(`preferences reload returned ${result.status}`);
        }

        publish(result.snapshot);
        const currentRevision = snapshot?.revision ?? -1;
        const targetRevision = highestObservedRevision;
        if (targetRevision === null || currentRevision >= targetRevision) {
          return;
        }

        if (currentRevision <= beforeRevision) {
          notifyDiagnostic('preferences reload did not advance toward the observed revision', {
            currentRevision,
            targetRevision,
          });
          throw new Error('preferences reload did not advance toward the observed revision');
        }
      }

      const currentRevision = snapshot?.revision ?? -1;
      const targetRevision = highestObservedRevision;
      if (targetRevision !== null && currentRevision < targetRevision) {
        notifyDiagnostic('preferences reload exhausted its catch-up budget', {
          currentRevision,
          targetRevision,
          loads,
        });
        throw new Error('preferences reload exhausted its catch-up budget');
      }
    })().finally(() => {
      if (reloadInFlight === inFlight) {
        reloadInFlight = null;
      }
    });
    reloadInFlight = inFlight;

    return inFlight;
  }

  function handleRevisionEvent(event: PreferencesRevisionEvent): void {
    highestObservedRevision = Math.max(highestObservedRevision ?? event.revision, event.revision);
    if (mounted && snapshot && highestObservedRevision > snapshot.revision) {
      void reloadInternal().catch(() => undefined);
    }
  }

  async function mount(): Promise<PetPreferencesMountOutcome> {
    if (unsubscribeRevision) {
      return { status: 'ready' };
    }

    const generation = ++lifecycleGeneration;
    const subscription = await repository.loadAndSubscribe(handleRevisionEvent);
    if (generation !== lifecycleGeneration) {
      subscription.unsubscribe();
      return { status: 'storage-failure' };
    }
    unsubscribeRevision = subscription.unsubscribe;
    mounted = true;

    if (subscription.status === 'ready') {
      publish(subscription.snapshot);
      highestObservedRevision = Math.max(highestObservedRevision ?? subscription.snapshot.revision, subscription.snapshot.revision);
      if (highestObservedRevision > subscription.snapshot.revision) {
        void reloadInternal().catch(() => undefined);
      }
      return { status: 'ready' };
    }

    if (subscription.status !== 'not-initialized') {
      return { status: subscription.status };
    }

    // canonical 未建立：直接初始化默认值（revision 0）。legacy localStorage 不再
    // 自动采集（ZP-2026-0070）；存量数据经控制台「旧设置」手动导入与显式恢复。
    const initialization = await repository.initializeDefault();
    if (!mounted || generation !== lifecycleGeneration) {
      return { status: 'storage-failure' };
    }

    switch (initialization.status) {
      case 'ready':
        publish(initialization.snapshot);
        highestObservedRevision = Math.max(highestObservedRevision ?? initialization.snapshot.revision, initialization.snapshot.revision);
        if (highestObservedRevision > initialization.snapshot.revision) {
          void reloadInternal().catch(() => undefined);
        }
        return { status: 'ready' };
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
    readSnapshot() {
      return snapshot
        ? { preferences: clonePetPreferences(snapshot.preferences), revision: snapshot.revision }
        : null;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    mount,
    unmount() {
      lifecycleGeneration += 1;
      mounted = false;
      reloadInFlight = null;
      unsubscribeRevision?.();
      unsubscribeRevision = null;
      repository.dispose?.();
    },
    reload: reloadInternal,
    async submit(plan) {
      const operationId = plan.operationId ?? createOperationId();
      const pinnedRevision = plan.expectedRevision;
      const conflict = (current: PreferencesSnapshot): PetPreferencesSubmitOutcome => ({
        status: 'conflict',
        snapshot: clonePetPreferences(current.preferences),
        reason: 'revision-conflict',
      });
      /**
       * ZP-2026-0155：pinned 候选遇到 revision 不匹配时，先以同 operationId 做一次
       * 幂等探测。已成功提交的 operationId 即使 expectedRevision 已过期也必须按
       * already-committed 恢复，不能误报冲突（如 commit-outcome-unknown 后的追平）。
       * 探测携带最新 snapshot 作为 payload：未提交过时 CAS 必然失败（envelope ≥
       * snapshot > pinned），不会产生副作用；提交过时引擎直接返回原回执。
       */
      const probePinnedIdempotency = async (
        current: PreferencesSnapshot,
      ): Promise<PetPreferencesSubmitOutcome | null> => {
        if (pinnedRevision === undefined || current.revision === pinnedRevision) {
          return null;
        }

        const probe = await repository.commit({
          expectedRevision: pinnedRevision,
          operationId,
          mutation: {
            kind: plan.kind,
            ...(plan.targetSuiteId !== undefined ? { targetSuiteId: plan.targetSuiteId } : {}),
            fingerprint: computePreferencesMutationFingerprint(plan.fingerprintSource),
          },
          nextPreferences: clonePetPreferences(current.preferences),
        });

        if (probe.status === 'commit-outcome-unknown') {
          return { status: 'commit-outcome-unknown', snapshot: clonePetPreferences(current.preferences) };
        }

        if (probe.status === 'storage-failure') {
          return { status: 'storage-failure', snapshot: clonePetPreferences(current.preferences) };
        }

        if (probe.status !== 'already-committed') {
          return conflict(current);
        }

        await reloadInternal();
        const latest = snapshot;
        return latest
          ? {
            status: 'committed',
            snapshot: clonePetPreferences(latest.preferences),
            committedRevision: probe.receipt.committedRevision,
          }
          : { status: 'storage-failure', snapshot: clonePetPreferences(current.preferences) };
      };
      let attemptsRemaining = maxConflictRetries + 2;
      let pendingUnknownCommit: PreferencesCommitRequest | undefined;

      while (attemptsRemaining > 0) {
        attemptsRemaining -= 1;

        const current = snapshot;
        if (!current) {
          return { status: 'not-ready', snapshot: null };
        }

        if (isBuiltinPetSuiteId(plan.targetSuiteId) || plan.kind === 'builtin-refresh') {
          return { status: 'conflict', reason: 'suite-protected', snapshot: clonePetPreferences(current.preferences) };
        }
        let next: PetPreferences;
        let result: PreferencesCommitResult;
        if (pendingUnknownCommit) {
          // An unknown response keeps the exact candidate alive. Retry it with the
          // same operation identity before recomputing, even if its revision event
          // has not published yet; a fresh recompute may reject a one-shot candidate.
          const retry = pendingUnknownCommit;
          result = await repository.commit(retry);
          if (result.status === 'commit-outcome-unknown') continue;
          pendingUnknownCommit = undefined;
          next = retry.nextPreferences;
        } else {
          // ZP-2026-0151 R4：候选只对发起时的 revision 有效。已发布 revision 推进后
          // 不能再拿旧候选去匹配新 revision，否则会覆盖其他窗口已提交的设置；
          // 但同 operationId 已成功提交的例外（幂等恢复，见 probePinnedIdempotency）。
          if (pinnedRevision !== undefined && current.revision !== pinnedRevision) {
            const recovered = await probePinnedIdempotency(current);
            if (recovered) {
              return recovered;
            }
          }

          try {
            // Give plans an isolated draft. In-place edits must never mutate the
            // baseline used to check protected content or publish a conflict.
            const draft = clonePetPreferences(current.preferences);
            next = plan.recompute(draft);
            if (changesBuiltinPet(current.preferences, next)) {
              throw new PetPreferencesMutationConflictError('suite-protected');
            }
            if (next === draft) next = current.preferences;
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

          const request: PreferencesCommitRequest = {
            expectedRevision: pinnedRevision ?? current.revision,
            operationId,
            mutation: {
              kind: plan.kind,
              ...(plan.targetSuiteId !== undefined ? { targetSuiteId: plan.targetSuiteId } : {}),
              fingerprint: computePreferencesMutationFingerprint(plan.fingerprintSource),
            },
            nextPreferences: next,
          };
          result = await repository.commit(request);
          if (result.status === 'commit-outcome-unknown') {
            pendingUnknownCommit = request;
            continue;
          }
        }

        switch (result.status) {
          case 'committed': {
            publish({
              revision: result.receipt.committedRevision,
              preferences: next,
            });
            return {
              status: 'committed',
              snapshot: clonePetPreferences(next),
              // ZP-2026-0155：实际成功提交的 canonical revision；外部管理回执
              // 必须绑定这一次状态变换，不能用事后 getRevision() 推测。
              committedRevision: result.receipt.committedRevision,
            };
          }
          case 'already-committed': {
            // 本 submit 的先前提交已落盘（如 commit-outcome-unknown 后重试）：
            // reload 追平后按成功返回；revision 用原回执，不是当前最新值。
            await reloadInternal();
            const latest = snapshot;
            return latest
              ? {
                status: 'committed',
                snapshot: clonePetPreferences(latest.preferences),
                committedRevision: result.receipt.committedRevision,
              }
              : { status: 'storage-failure', snapshot: clonePetPreferences(current.preferences) };
          }
          case 'revision-conflict': {
            // 绑定 revision 的候选不 rebase：直接按冲突失败，交调用方重新读取后重建。
            if (pinnedRevision !== undefined) {
              return conflict(current);
            }
            await reloadInternal();
            break;
          }
          case 'invalid-request': {
            return {
              status: 'conflict',
              snapshot: clonePetPreferences(current.preferences),
              reason: result.reason === 'suite-protected' ? result.reason : `invalid-request:${result.reason}`,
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

      if (pendingUnknownCommit) {
        notifyDiagnostic('preferences commit outcome remains unknown after retry budget');
        return {
          status: 'commit-outcome-unknown',
          snapshot: clonePetPreferences(latest.preferences),
        };
      }

      return {
        status: 'conflict',
        snapshot: clonePetPreferences(latest.preferences),
        reason: 'revision-conflict',
      };
    },
  };
}
