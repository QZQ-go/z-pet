import { describe, expect, it, vi } from 'vitest';
import { createFakePreferencesRepository } from './pet-preferences-repository-fake';
import {
  createPetPreferencesRepositoryService,
  PetPreferencesMutationConflictError,
  type PetPreferencesRepositoryService,
} from './pet-preferences-repository-service';
import type {
  PetPreferencesRepository,
  PreferencesCommitRequest,
  PreferencesCommitResult,
} from './pet-preferences-repository';
import type { PetPreferences } from './pet-preferences-types';

// operationId 必须跨 service / 跨窗口唯一：使用文件级递增计数器，
// 避免两个 service 各自从 1 开始导致 IPC 幂等身份碰撞。
let deterministicOperationCounter = 0;

function createDeterministicOperationIds(): () => string {
  return () => {
    deterministicOperationCounter += 1;
    return `test-op-${deterministicOperationCounter}`;
  };
}

function createDividerPlan(
  service: PetPreferencesRepositoryService,
  value: number,
): { kind: 'app-field'; fingerprintSource: unknown; recompute: (current: PetPreferences) => PetPreferences } {
  return {
    kind: 'app-field',
    fingerprintSource: { field: 'dividerPercent', value },
    recompute(current) {
      void service;
      return { ...current, dividerPercent: value };
    },
  };
}

/** 永远 revision-conflict 的仓库包装，用于验证重试预算。 */
function createAlwaysConflictingRepository(
  inner: PetPreferencesRepository,
): PetPreferencesRepository {
  return {
    kind: inner.kind,
    load: () => inner.load(),
    initializeDefault: () => inner.initializeDefault(),
    loadAndSubscribe: (listener) => inner.loadAndSubscribe(listener),
    async commit(_request: PreferencesCommitRequest): Promise<PreferencesCommitResult> {
      return { status: 'revision-conflict', currentRevision: 99 };
    },
  };
}

async function mountService(
  repository: PetPreferencesRepository,
  options?: Parameters<typeof createPetPreferencesRepositoryService>[0],
): Promise<PetPreferencesRepositoryService> {
  const service = createPetPreferencesRepositoryService({
    repository,
    createOperationId: createDeterministicOperationIds(),
    ...options,
  });
  const mount = await service.mount();
  expect(mount.status).toBe('ready');

  return service;
}

describe('createPetPreferencesRepositoryService', () => {
  it('returns not-ready before mount and initializes canonical on first mount', async () => {
    const repository = createFakePreferencesRepository();
    const service = createPetPreferencesRepositoryService({
      repository,
      createOperationId: createDeterministicOperationIds(),
    });

    expect(service.getSnapshot()).toBeNull();

    const unready = await service.submit(createDividerPlan(service, 60));
    expect(unready).toEqual({ status: 'not-ready', snapshot: null });

    const mount = await service.mount();
    expect(mount).toEqual({ status: 'ready' });
    expect(service.getSnapshot()?.suiteLibrary.suites.length).toBeGreaterThan(0);
  });

  it('publishes snapshot only after a confirmed commit', async () => {
    const repository = createFakePreferencesRepository();
    const service = await mountService(repository);
    const snapshots: PetPreferences[] = [];
    service.subscribe((snapshot) => snapshots.push(snapshot));

    const outcome = await service.submit(createDividerPlan(service, 75));

    expect(outcome.status).toBe('committed');
    expect(service.getSnapshot()?.dividerPercent).toBe(75);
    expect(repository.readDecodedEnvelope()?.revision).toBe(1);
    expect(snapshots.length).toBe(1);
    expect(snapshots[0].dividerPercent).toBe(75);
  });

  it('skips commits when recompute reports no change', async () => {
    const repository = createFakePreferencesRepository();
    const service = await mountService(repository);

    const outcome = await service.submit({
      kind: 'app-field',
      fingerprintSource: 'noop',
      recompute: (current) => current,
    });

    expect(outcome.status).toBe('unchanged');
    expect(repository.readDecodedEnvelope()?.revision).toBe(0);
  });

  it('recomputes on revision conflict and commits against the latest revision', async () => {
    const repository = createFakePreferencesRepository();
    const first = await mountService(repository);
    const second = await mountService(repository);

    // 另一窗口先把 revision 推进到 1。
    const competing = await second.submit(createDividerPlan(second, 30));
    expect(competing.status).toBe('committed');

    // 本窗口仍基于 revision 0 提交：冲突 → reload → 重算 → 成功。
    const outcome = await first.submit(createDividerPlan(first, 80));

    expect(outcome.status).toBe('committed');
    expect(first.getSnapshot()?.dividerPercent).toBe(80);
    expect(first.getSnapshot()?.dividerPercent).toBe(second.getSnapshot()?.dividerPercent);
    expect(repository.readDecodedEnvelope()?.revision).toBe(2);
  });

  it('reports conflict when retry budget is exhausted', async () => {
    const repository = createFakePreferencesRepository();
    const conflicting = createAlwaysConflictingRepository(repository);
    const service = await mountService(conflicting);

    const outcome = await service.submit(createDividerPlan(service, 60));

    expect(outcome.status).toBe('conflict');
    if (outcome.status === 'conflict') {
      expect(outcome.reason).toBe('revision-conflict');
      expect(outcome.snapshot.dividerPercent).not.toBe(60);
    }
  });

  it('recovers an already-committed pinned operation even after the revision moved on', async () => {
    // ZP-2026-0155：commit-outcome-unknown 已落盘并广播后，快照追平使 pinned
    // 校验先于幂等查找触发；同 operationId 重试必须按原回执恢复，不误报冲突。
    const repository = createFakePreferencesRepository();
    const service = await mountService(repository);
    const plan = {
      ...createDividerPlan(service, 50),
      operationId: 'pinned-retry-op',
      expectedRevision: 0,
    } as const;

    const first = await service.submit(plan);
    expect(first.status).toBe('committed');

    // 同 operationId、旧 pinned revision 的重试：返回原提交，不重复推进 revision
    // （保留的回执 = 初始化 1 条 + 本次提交 1 条）。
    const retry = await service.submit(plan);
    expect(retry.status).toBe('committed');
    if (retry.status === 'committed') {
      expect(retry.committedRevision).toBe(1);
    }
    expect(repository.readDecodedEnvelope()?.revision).toBe(1);
    expect(repository.readDecodedEnvelope()?.receipts.length).toBe(2);

    // 未提交过该 operationId 的 pinned 冲突仍然如实报 conflict。
    const stale = await service.submit({
      ...createDividerPlan(service, 90),
      operationId: 'pinned-fresh-op',
      expectedRevision: 0,
    });
    expect(stale.status).toBe('conflict');
  });

  it('surfaces field-level conflicts from recompute and keeps the last snapshot', async () => {
    const repository = createFakePreferencesRepository();
    const service = await mountService(repository);

    const outcome = await service.submit({
      kind: 'suite-field',
      targetSuiteId: 'missing-suite',
      fingerprintSource: { edit: 'rename' },
      recompute: () => {
        throw new PetPreferencesMutationConflictError('target-suite-missing');
      },
    });

    expect(outcome.status).toBe('conflict');
    if (outcome.status === 'conflict') {
      expect(outcome.reason).toBe('target-suite-missing');
    }
    // 未提交任何 mutation。
    expect(repository.readDecodedEnvelope()?.revision).toBe(0);
  });

  it('fails suite edits when the target suite was deleted by another window mid-flight', async () => {
    const repository = createFakePreferencesRepository();
    const editor = await mountService(repository);
    const competitor = await mountService(repository);

    const targetSuiteId = editor.getSnapshot()!.suiteLibrary.activeSuiteId;

    // 编辑发起后、提交前，另一窗口移除目标套组并推进 revision。
    const removed = await competitor.submit({
      kind: 'app-field',
      fingerprintSource: { edit: 'delete-suite' },
      recompute: (current) => {
        const remaining = current.suiteLibrary.suites.filter((suite) => suite.id !== targetSuiteId);
        const replacement = {
          ...current.suiteLibrary.suites[0],
          id: 'replacement-suite',
          name: 'Replacement',
          galleryItems: [],
        };
        const suites = remaining.length > 0 ? remaining : [replacement, ...remaining];

        return {
          ...current,
          suiteLibrary: { activeSuiteId: suites[0].id, suites },
        };
      },
    });
    expect(removed.status).toBe('committed');

    const outcome = await editor.submit({
      kind: 'suite-field',
      targetSuiteId,
      fingerprintSource: { edit: 'rename' },
      recompute: (current) => {
        const exists = current.suiteLibrary.suites.some((suite) => suite.id === targetSuiteId);
        if (!exists) {
          throw new PetPreferencesMutationConflictError('target-suite-missing');
        }

        return {
          ...current,
          suiteLibrary: {
            ...current.suiteLibrary,
            suites: current.suiteLibrary.suites.map((suite) =>
              suite.id === targetSuiteId ? { ...suite, name: '改名后的套组' } : suite,
            ),
          },
        };
      },
    });

    // 编辑窗口基于旧 revision 提交会先冲突并 reload；重算发现套组已删除 → 显式冲突。
    expect(outcome.status).toBe('conflict');
    if (outcome.status === 'conflict') {
      expect(outcome.reason).toBe('target-suite-missing');
    }
  });

  it('resolves commit-outcome-unknown idempotently without double revision', async () => {
    const repository = createFakePreferencesRepository();
    const service = await mountService(repository);

    repository.setNextCommitFault('commit-outcome-unknown');
    const outcome = await service.submit(createDividerPlan(service, 66));

    expect(outcome.status).toBe('committed');
    expect(service.getSnapshot()?.dividerPercent).toBe(66);
    expect(repository.readDecodedEnvelope()?.revision).toBe(1);
  });

  it('keeps the last published snapshot on storage failure', async () => {
    const repository = createFakePreferencesRepository();
    const service = await mountService(repository);
    await service.submit(createDividerPlan(service, 40));

    repository.setNextCommitFault('storage-failure');
    const outcome = await service.submit(createDividerPlan(service, 90));

    expect(outcome.status).toBe('storage-failure');
    expect(service.getSnapshot()?.dividerPercent).toBe(40);
    expect(repository.readDecodedEnvelope()?.revision).toBe(1);
  });

  it('reloads when another window broadcasts a higher revision', async () => {
    const repository = createFakePreferencesRepository();
    const first = await mountService(repository);
    const second = await mountService(repository);
    const updates: PetPreferences[] = [];
    first.subscribe((snapshot) => updates.push(snapshot));

    await second.submit(createDividerPlan(second, 55));

    // 事件驱动的 reload 是异步调度。
    await vi.waitFor(() => {
      expect(first.getSnapshot()?.dividerPercent).toBe(55);
    });
    expect(updates.some((snapshot) => snapshot.dividerPercent === 55)).toBe(true);
  });

  it('ignores stale revision events and stops after unmount', async () => {
    const repository = createFakePreferencesRepository();
    const service = await mountService(repository);
    await service.submit(createDividerPlan(service, 20));

    repository.emitRevisionForTests(1); // 已知 revision：不触发 reload
    repository.emitRevisionForTests(0); // 乱序旧事件：忽略

    service.unmount();
    repository.emitRevisionForTests(5);

    expect(service.getSnapshot()?.dividerPercent).toBe(20);
  });

  it('mount initializes defaults when canonical is missing', async () => {
    const repository = createFakePreferencesRepository();
    // ZP-2026-0070：已登记候选不再阻塞初始化，canonical 未建立时直接建默认值。
    repository.registerLegacyCandidate(
      JSON.stringify({ suiteLibrary: { activeSuiteId: 's', suites: [] } }),
      'manual-import',
    );

    const service = createPetPreferencesRepositoryService({
      repository,
      createOperationId: createDeterministicOperationIds(),
    });

    const mount = await service.mount();

    expect(mount).toEqual({ status: 'ready' });
    expect(service.getSnapshot()?.suiteLibrary.suites.length).toBeGreaterThan(0);
    expect(repository.readDecodedEnvelope()?.revision).toBe(0);
  });

  it('mount propagates recovery statuses from a corrupt canonical', async () => {
    const repository = createFakePreferencesRepository();
    await repository.initializeDefault();
    repository.writeCanonicalRaw('corrupt');

    const service = createPetPreferencesRepositoryService({
      repository,
      createOperationId: createDeterministicOperationIds(),
    });

    const mount = await service.mount();
    expect(mount.status).toBe('corrupt-no-recovery');
    expect(service.getSnapshot()).toBeNull();
  });

  it('rejects stale reload results through the revision gate', async () => {
    const repository = createFakePreferencesRepository();
    const service = await mountService(repository);
    await service.submit(createDividerPlan(service, 25));

    // 直接调用内部 reload 语义：读取结果 revision 不低于当前值才发布。
    await service.reload();
    expect(service.getSnapshot()?.dividerPercent).toBe(25);
  });
});
