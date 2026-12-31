import { setActiveSuiteInPreferences } from './pet-preferences-service-state';
import { createEditablePetPreferences } from './editable-pet-test-fixture';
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

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((promiseResolve) => { resolve = promiseResolve; });
  return { promise, resolve };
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
  options?: Omit<Parameters<typeof createPetPreferencesRepositoryService>[0], 'repository'>,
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
    await repository.initializeDefault();
    const envelope = repository.readDecodedEnvelope()!;
    envelope.preferences = createEditablePetPreferences();
    repository.writeCanonicalRaw(JSON.stringify(envelope));
    const editor = await mountService(repository);
    const competitor = await mountService(repository);

    const targetSuiteId = editor.getSnapshot()!.suiteLibrary.activeSuiteId;

    // 编辑发起后、提交前，另一窗口移除目标套组并推进 revision。
    const removed = await competitor.submit({
      kind: 'app-field',
      fingerprintSource: { edit: 'delete-suite' },
      recompute: (current) => {
        const remaining = current.suiteLibrary.suites.filter((suite) => suite.id !== targetSuiteId);
        return setActiveSuiteInPreferences({
          ...current,
          suiteLibrary: { ...current.suiteLibrary, suites: remaining },
        }, remaining[0].id);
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

  it('keeps an exhausted unknown commit explicit and reuses its exact pinned candidate', async () => {
    const inner = createFakePreferencesRepository();
    const requests: PreferencesCommitRequest[] = [];
    const repository: PetPreferencesRepository = {
      kind: inner.kind,
      load: () => inner.load(),
      initializeDefault: () => inner.initializeDefault(),
      loadAndSubscribe: (listener) => inner.loadAndSubscribe(listener),
      async commit(request) {
        requests.push(request);
        const result = await inner.commit(request);
        return result.status === 'committed' || result.status === 'already-committed'
          ? { status: 'commit-outcome-unknown' }
          : result;
      },
    };
    const service = await mountService(repository, { maxConflictRetries: 1 });
    const recompute = vi.fn((current: PetPreferences) => ({ ...current, dividerPercent: 67 }));
    const plan = {
      kind: 'app-field' as const,
      operationId: 'persistent-unknown-op',
      expectedRevision: 0,
      fingerprintSource: { field: 'dividerPercent', value: 67 },
      recompute,
    };

    const outcome = await service.submit(plan);

    expect(outcome.status).toBe('commit-outcome-unknown');
    expect(recompute).toHaveBeenCalledTimes(1);
    expect(requests).toHaveLength(3);
    expect(new Set(requests).size).toBe(1);
    expect(requests[0]?.operationId).toBe('persistent-unknown-op');
    expect(inner.readDecodedEnvelope()?.revision).toBe(1);

    await service.reload();
    const repeated = await service.submit(plan);
    expect(repeated.status).toBe('commit-outcome-unknown');
    expect(recompute).toHaveBeenCalledTimes(1);
    expect(requests).toHaveLength(4);
    expect(requests[3]?.operationId).toBe('persistent-unknown-op');
  });

  it('retries an unknown pinned commit before its revision event is published', async () => {
    const inner = createFakePreferencesRepository();
    const delayedEvent = deferred<void>();
    const repository: PetPreferencesRepository = {
      kind: inner.kind,
      load: () => inner.load(),
      initializeDefault: () => inner.initializeDefault(),
      commit: (request) => inner.commit(request),
      loadAndSubscribe: (listener) => inner.loadAndSubscribe((event) => {
        if (event.revision === 1) {
          void delayedEvent.promise.then(() => listener(event));
          return;
        }
        listener(event);
      }),
    };
    const service = await mountService(repository);
    inner.setNextCommitFault('commit-outcome-unknown');
    let computed = false;
    const recompute = vi.fn((current: PetPreferences) => {
      if (computed) throw new PetPreferencesMutationConflictError('revision-conflict');
      computed = true;
      return { ...current, dividerPercent: 66 };
    });

    const outcome = await service.submit({
      kind: 'library-restore',
      operationId: 'delayed-unknown-pinned-op',
      expectedRevision: 0,
      fingerprintSource: { restore: 'fixture' },
      recompute,
    });

    expect(outcome.status).toBe('committed');
    if (outcome.status === 'committed') expect(outcome.committedRevision).toBe(1);
    expect(recompute).toHaveBeenCalledTimes(1);
    expect(service.getRevision()).toBe(1);
    expect(service.getSnapshot()?.dividerPercent).toBe(66);
    expect(inner.readDecodedEnvelope()?.revision).toBe(1);
    delayedEvent.resolve();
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

  it('catches up to a higher revision received while the first reload is in flight', async () => {
    const inner = createFakePreferencesRepository();
    const loadCaptured = deferred<void>();
    const releaseLoad = deferred<void>();
    let holdNextLoad = false;
    const repository: PetPreferencesRepository = {
      kind: inner.kind,
      async load() {
        const captured = await inner.load();
        if (holdNextLoad) {
          holdNextLoad = false;
          loadCaptured.resolve();
          await releaseLoad.promise;
        }
        return captured;
      },
      initializeDefault: () => inner.initializeDefault(),
      commit: (request) => inner.commit(request),
      loadAndSubscribe: (listener) => inner.loadAndSubscribe(listener),
    };
    const service = await mountService(repository);
    const writer = await mountService(inner);

    holdNextLoad = true;
    const firstCommit = await writer.submit(createDividerPlan(writer, 55));
    expect(firstCommit.status).toBe('committed');
    await loadCaptured.promise;
    const reload = service.reload();

    expect((await writer.submit(createDividerPlan(writer, 66))).status).toBe('committed');
    releaseLoad.resolve();
    await reload;

    expect(service.getRevision()).toBe(2);
    expect(service.getSnapshot()?.dividerPercent).toBe(66);
  });

  it('preserves the last-good snapshot on reload failure and retries on a later revision event', async () => {
    const inner = createFakePreferencesRepository();
    const loadStarted = deferred<void>();
    const releaseLoad = deferred<void>();
    let failNextLoad = false;
    let holdFailingLoad = false;
    const repository: PetPreferencesRepository = {
      kind: inner.kind,
      async load() {
        if (failNextLoad) {
          failNextLoad = false;
          loadStarted.resolve();
          if (holdFailingLoad) await releaseLoad.promise;
          throw new Error('load failed');
        }
        return inner.load();
      },
      initializeDefault: () => inner.initializeDefault(),
      commit: (request) => inner.commit(request),
      loadAndSubscribe: (listener) => inner.loadAndSubscribe(listener),
    };
    const diagnostics: string[] = [];
    const service = await mountService(repository, {
      onDiagnostic: (event) => diagnostics.push(event.message),
    });
    const writer = await mountService(inner);

    failNextLoad = true;
    holdFailingLoad = true;
    expect((await writer.submit(createDividerPlan(writer, 55))).status).toBe('committed');
    await loadStarted.promise;
    const reload = service.reload();
    releaseLoad.resolve();
    await expect(reload).rejects.toThrow('load failed');

    expect(service.getRevision()).toBe(0);
    expect(diagnostics).toContain('preferences reload failed');
    expect((await writer.submit(createDividerPlan(writer, 66))).status).toBe('committed');
    await vi.waitFor(() => expect(service.getSnapshot()?.dividerPercent).toBe(66));
    expect(service.getRevision()).toBe(2);
  });

  it('does not publish a reload result that completes after unmount', async () => {
    const inner = createFakePreferencesRepository();
    const loadCaptured = deferred<void>();
    const releaseLoad = deferred<void>();
    let holdNextLoad = false;
    const repository: PetPreferencesRepository = {
      kind: inner.kind,
      async load() {
        const captured = await inner.load();
        if (holdNextLoad) {
          holdNextLoad = false;
          loadCaptured.resolve();
          await releaseLoad.promise;
        }
        return captured;
      },
      initializeDefault: () => inner.initializeDefault(),
      commit: (request) => inner.commit(request),
      loadAndSubscribe: (listener) => inner.loadAndSubscribe(listener),
    };
    const service = await mountService(repository);
    const writer = await mountService(inner);
    holdNextLoad = true;

    expect((await writer.submit(createDividerPlan(writer, 55))).status).toBe('committed');
    await loadCaptured.promise;
    const reload = service.reload();
    service.unmount();
    releaseLoad.resolve();
    await reload;

    expect(service.getRevision()).toBe(0);
    expect(service.getSnapshot()?.dividerPercent).not.toBe(55);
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

  it('does not publish default initialization completed after unmount', async () => {
    const inner = createFakePreferencesRepository();
    const initializationStarted = deferred<void>();
    const releaseInitialization = deferred<void>();
    const repository: PetPreferencesRepository = {
      kind: inner.kind,
      load: () => inner.load(),
      async initializeDefault() {
        const result = await inner.initializeDefault();
        initializationStarted.resolve();
        await releaseInitialization.promise;
        return result;
      },
      commit: (request) => inner.commit(request),
      loadAndSubscribe: (listener) => inner.loadAndSubscribe(listener),
    };
    const service = createPetPreferencesRepositoryService({ repository });
    const mounting = service.mount();

    await initializationStarted.promise;
    service.unmount();
    releaseInitialization.resolve();

    await expect(mounting).resolves.toEqual({ status: 'storage-failure' });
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
