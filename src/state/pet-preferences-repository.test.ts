import { describe, expect, it } from 'vitest';
import { createDefaultPetPreferences } from './pet-preferences-defaults';
import {
  PREFERENCES_ENVELOPE_SCHEMA_VERSION,
  PREFERENCES_RECEIPT_RETAINED_COUNT,
  PREFERENCES_REVISION_EVENT,
  createPreferencesMutationIdentity,
  type PetPreferencesRepository,
  type PreferencesCommitRequest,
  type PreferencesRevisionEvent,
} from './pet-preferences-repository';
import {
  decodePreferencesEnvelope,
  trimPreferencesEnvelopeReceipts,
  type PreferencesEnvelopeReceipt,
} from './pet-preferences-envelope';
import { createFakePreferencesRepository } from './pet-preferences-repository-fake';
import { createBrowserSandboxPreferencesRepository } from './pet-preferences-browser-sandbox-repository';
import { PREFERENCES_SANDBOX_STORAGE_KEY } from './pet-preferences-sandbox-keys';
import type { PetPreferences } from './pet-preferences-types';

interface ContractRepositoryFactoryOptions {
  now?: () => string;
  payloadLimitBytes?: number;
}

type ContractRepositoryFactory = (
  options?: ContractRepositoryFactoryOptions,
) => PetPreferencesRepository;

function createStorageStub(options?: { failWrites?: boolean }): Storage {
  const map = new Map<string, string>();

  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      if (options?.failWrites) {
        throw new Error('QuotaExceededError');
      }
      map.set(key, value);
    },
  };
}

function createDeterministicNow(): () => string {
  let tick = 0;
  return () => {
    tick += 1;
    return new Date(Date.UTC(2026, 0, 1, 0, 0, tick)).toISOString();
  };
}

const LEGACY_GALLERY_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/** 模拟另一 origin 的 legacy localStorage 原文：两个套组 + 内联图片。 */
function createValidLegacyRaw(): string {
  const preferences = createDefaultPetPreferences();
  const activeSuite = preferences.suiteLibrary.suites[0];
  const importedSuite = {
    ...activeSuite,
    id: 'firefly-suite',
    name: '流萤套组',
    galleryItems: [
      {
        id: 'firefly-gallery-1',
        name: 'firefly.png',
        originalImageName: 'firefly.png',
        userImageName: 'firefly.png',
        src: LEGACY_GALLERY_DATA_URL,
        suiteId: 'firefly-suite',
      },
    ],
  };

  return JSON.stringify({
    ...preferences,
    petScale: 0.75,
    localAppState: {
      ...preferences.localAppState,
      petScale: 0.75,
    },
    suiteLibrary: {
      activeSuiteId: 'firefly-suite',
      suites: [activeSuite, importedSuite],
    },
  });
}

function createCommitRequest(
  snapshot: { revision: number; preferences: PetPreferences },
  overrides?: Partial<PreferencesCommitRequest>,
): PreferencesCommitRequest {
  return {
    expectedRevision: snapshot.revision,
    operationId: `test-operation-${snapshot.revision + 1}`,
    mutation: createPreferencesMutationIdentity('app-field', {
      fingerprintSource: { field: 'dividerPercent', value: snapshot.preferences.dividerPercent + 1 },
    }),
    nextPreferences: {
      ...snapshot.preferences,
      dividerPercent: (snapshot.preferences.dividerPercent + 1) % 100,
    },
    ...overrides,
  };
}

async function initializeReadyRepository(
  create: ContractRepositoryFactory,
  options?: ContractRepositoryFactoryOptions,
) {
  const repository = create(options);
  const initialization = await repository.initializeFromLegacy(null);

  expect(initialization.status).toBe('ready');

  return {
    repository,
    snapshot: initialization.status === 'ready' ? initialization.snapshot : null!,
  };
}

function runPetPreferencesRepositoryContractSuite(
  suiteName: string,
  create: ContractRepositoryFactory,
): void {
  describe(`${suiteName} repository contract`, () => {
    it('returns not-initialized on empty canonical without writing defaults', async () => {
      const repository = create();
      const result = await repository.load();

      expect(result).toEqual({ status: 'not-initialized', snapshot: null });
    });

    it('rejects commits before canonical initialization', async () => {
      const repository = create();
      const snapshot = { revision: 0, preferences: createDefaultPetPreferences() };
      const result = await repository.commit(createCommitRequest(snapshot));

      expect(result).toEqual({ status: 'invalid-request', reason: 'not-initialized' });
    });

    it('initializes canonical from confirmed absent candidate at revision 0', async () => {
      const repository = create();
      const initialization = await repository.initializeFromLegacy(null);

      expect(initialization.status).toBe('ready');
      if (initialization.status !== 'ready') return;

      expect(initialization.snapshot.revision).toBe(0);
      expect(initialization.snapshot.preferences.suiteLibrary.suites.length).toBeGreaterThan(0);
      expect(initialization.archivedCandidates).toEqual([]);

      const loaded = await repository.load();
      expect(loaded.status).toBe('ready');
    });

    it('keeps initialization idempotent when canonical already exists', async () => {
      const { repository, snapshot } = await initializeReadyRepository(create);
      const again = await repository.initializeFromLegacy(null);

      expect(again.status).toBe('ready');
      if (again.status !== 'ready') return;

      expect(again.snapshot.revision).toBe(snapshot.revision);
    });

    it('commits with revision+1 and records an inspectable receipt', async () => {
      const { repository, snapshot } = await initializeReadyRepository(create);
      const result = await repository.commit(createCommitRequest(snapshot));

      expect(result.status).toBe('committed');
      if (result.status !== 'committed') return;

      expect(result.receipt.committedRevision).toBe(1);
      expect(result.snapshot.revision).toBe(1);
      expect(result.receipt.operationId).toBe(`test-operation-${snapshot.revision + 1}`);

      const loaded = await repository.load();
      expect(loaded.status === 'ready' && loaded.snapshot.revision).toBe(1);
    });

    it('rejects stale commits with revision-conflict and does not overwrite', async () => {
      const { repository, snapshot } = await initializeReadyRepository(create);
      await repository.commit(createCommitRequest(snapshot));

      const stale = await repository.commit(
        createCommitRequest(snapshot, { operationId: 'stale-operation' }),
      );

      expect(stale).toEqual({ status: 'revision-conflict', currentRevision: 1 });

      const loaded = await repository.load();
      expect(loaded.status === 'ready' && loaded.snapshot.revision).toBe(1);
    });

    it('returns the original receipt for a retried operationId even with stale revision', async () => {
      const { repository, snapshot } = await initializeReadyRepository(create);
      const request = createCommitRequest(snapshot);
      const first = await repository.commit(request);

      expect(first.status).toBe('committed');

      const otherCommit = await repository.commit(
        createCommitRequest(
          first.status === 'committed' ? first.snapshot : snapshot,
          { operationId: 'other-operation' },
        ),
      );
      expect(otherCommit.status).toBe('committed');

      const retry = await repository.commit(request);

      expect(retry.status).toBe('already-committed');
      if (retry.status !== 'already-committed') return;

      expect(retry.receipt.operationId).toBe(request.operationId);
      expect(retry.receipt.committedRevision).toBe(1);
      expect(retry.snapshot.revision).toBe(2);
    });

    it('rejects operationId reuse with a different mutation identity', async () => {
      const { repository, snapshot } = await initializeReadyRepository(create);
      const request = createCommitRequest(snapshot);
      await repository.commit(request);

      const mismatch = await repository.commit(
        createCommitRequest(snapshot, {
          mutation: createPreferencesMutationIdentity('app-field', {
            fingerprintSource: { field: 'petScale', value: 0.5 },
          }),
        }),
      );

      expect(mismatch).toEqual({
        status: 'invalid-request',
        reason: 'mutation-identity-mismatch',
      });
    });

    it('rejects structurally invalid commit requests', async () => {
      const { repository, snapshot } = await initializeReadyRepository(create);
      const base = createCommitRequest(snapshot);

      expect(await repository.commit({ ...base, operationId: '' })).toEqual({
        status: 'invalid-request',
        reason: 'empty-operation-id',
      });
      expect(
        await repository.commit({ ...base, operationId: 'x'.repeat(129) }),
      ).toEqual({ status: 'invalid-request', reason: 'operation-id-too-long' });
      expect(
        await repository.commit({ ...base, operationId: 'initialize:defaults' }),
      ).toEqual({ status: 'invalid-request', reason: 'reserved-operation-id' });
      expect(
        await repository.commit({
          ...base,
          mutation: { kind: 'app-field', fingerprint: '' },
        }),
      ).toEqual({ status: 'invalid-request', reason: 'invalid-mutation-identity' });
      expect(
        await repository.commit({ ...base, expectedRevision: -1 }),
      ).toEqual({ status: 'invalid-request', reason: 'invalid-expected-revision' });
    });

    it('enforces the commit payload byte limit', async () => {
      const { repository, snapshot } = await initializeReadyRepository(create, {
        payloadLimitBytes: 128,
      });

      const result = await repository.commit(createCommitRequest(snapshot));

      expect(result.status).toBe('payload-too-large');
      if (result.status !== 'payload-too-large') return;

      expect(result.maxBytes).toBe(128);
      expect(result.byteLength).toBeGreaterThan(128);
    });

    it('initializes from a valid legacy candidate and marks it applied', async () => {
      const repository = create();
      const initialization = await repository.initializeFromLegacy({
        status: 'present',
        raw: createValidLegacyRaw(),
        sourceCategory: 'tauri-dev-origin',
      });

      expect(initialization.status).toBe('ready');
      if (initialization.status !== 'ready') return;

      expect(initialization.snapshot.revision).toBe(0);
      expect(initialization.snapshot.preferences.petScale).toBe(0.75);
      expect(initialization.snapshot.preferences.suiteLibrary.suites.map((suite) => suite.id)).toContain('firefly-suite');

      // 相同候选重复初始化：canonical 已存在，幂等返回且不再产生 applied marker。
      const again = await repository.initializeFromLegacy({
        status: 'present',
        raw: createValidLegacyRaw(),
        sourceCategory: 'tauri-dev-origin',
      });

      expect(again.status).toBe('ready');
      if (again.status !== 'ready') return;
      expect(again.snapshot.revision).toBe(0);
      expect(again.archivedCandidates).toEqual([]);
    });

    it('rejects invalid legacy JSON without creating canonical', async () => {
      const repository = create();
      const result = await repository.initializeFromLegacy({
        status: 'present',
        raw: '{"petScale":',
        sourceCategory: 'tauri-dev-origin',
      });

      expect(result.status).toBe('invalid-legacy');
      if (result.status !== 'invalid-legacy') return;

      expect(result.reason).toBe('invalid-json');
      expect(result.archivedCandidates.length).toBe(1);
      expect(result.archivedCandidates[0].parseStatus).toBe('invalid-json');

      expect(await repository.load()).toEqual({ status: 'not-initialized', snapshot: null });
    });

    it('rejects oversized legacy candidates without treating them as absent', async () => {
      const repository = create();
      const result = await repository.initializeFromLegacy({
        status: 'oversized',
        byteLength: 99_999_999,
        sourceCategory: 'tauri-packaged-origin',
      });

      expect(result.status).toBe('invalid-legacy');
      if (result.status !== 'invalid-legacy') return;

      expect(result.reason).toBe('oversized');
      expect(await repository.load()).toEqual({ status: 'not-initialized', snapshot: null });
    });

    it('archives a new conflicting candidate but keeps canonical authoritative', async () => {
      const { repository, snapshot } = await initializeReadyRepository(create);

      const result = await repository.initializeFromLegacy({
        status: 'present',
        raw: createValidLegacyRaw(),
        sourceCategory: 'tauri-packaged-origin',
      });

      expect(result.status).toBe('ready');
      if (result.status !== 'ready') return;

      expect(result.snapshot.revision).toBe(snapshot.revision);
      expect(result.archivedCandidates.length).toBe(1);
      expect(result.archivedCandidates[0].sourceCategory).toBe('tauri-packaged-origin');
    });

    it('subscribes to revision events and stops after unsubscribe', async () => {
      const { repository, snapshot } = await initializeReadyRepository(create);
      const events: PreferencesRevisionEvent[] = [];

      const subscription = await repository.loadAndSubscribe((event) => {
        events.push(event);
      });

      expect(subscription.status).toBe('ready');
      if (subscription.status !== 'ready') return;

      expect(subscription.snapshot.revision).toBe(snapshot.revision);

      const commit = await repository.commit(createCommitRequest(subscription.snapshot));
      expect(commit.status).toBe('committed');

      expect(events.map((event) => event.revision)).toEqual([1]);

      subscription.unsubscribe();

      const next = await repository.commit(
        createCommitRequest(
          commit.status === 'committed' ? commit.snapshot : subscription.snapshot,
          { operationId: 'after-unsubscribe' },
        ),
      );
      expect(next.status).toBe('committed');
      expect(events.map((event) => event.revision)).toEqual([1]);
    });
  });
}

describe('PetPreferencesRepository implementations', () => {
  runPetPreferencesRepositoryContractSuite('test-fake', (options) =>
    createFakePreferencesRepository(options),
  );

  runPetPreferencesRepositoryContractSuite('browser-sandbox', (options) =>
    createBrowserSandboxPreferencesRepository({
      storage: createStorageStub(),
      eventTarget: null,
      ...options,
    }),
  );

  it('uses the fixed revision event name', () => {
    expect(PREFERENCES_REVISION_EVENT).toBe('preferences-revision-changed');
  });

  describe('test-fake 专有行为', () => {
    it('requires selection when another origin candidate conflicts before initialization', async () => {
      const repository = createFakePreferencesRepository({ now: createDeterministicNow() });
      const otherSummary = repository.registerLegacyCandidate(
        createValidLegacyRaw(),
        'tauri-packaged-origin',
      );

      const result = await repository.initializeFromLegacy({
        status: 'present',
        raw: JSON.stringify({ ...createDefaultPetPreferences(), petScale: 0.6 }),
        sourceCategory: 'tauri-dev-origin',
      });

      expect(result.status).toBe('needs-selection');
      if (result.status !== 'needs-selection') return;

      expect(result.pendingCandidates.map((summary) => summary.candidateId)).toContain(
        otherSummary.candidateId,
      );
      // needs-selection 不得建立 canonical。
      expect(await repository.load()).toEqual({ status: 'not-initialized', snapshot: null });
    });

    it('initializes from the user-selected archived candidate (流萤事故回归夹具)', async () => {
      const repository = createFakePreferencesRepository({ now: createDeterministicNow() });

      // 事故形态：packaged origin 持有套组 metadata（含已安装资产引用），
      // 当前 dev origin 采集结果为 absent。
      const packagedSummary = repository.registerLegacyCandidate(
        createValidLegacyRaw(),
        'tauri-packaged-origin',
      );

      const needsSelection = await repository.initializeFromLegacy(null);
      expect(needsSelection.status).toBe('needs-selection');
      if (needsSelection.status !== 'needs-selection') return;

      // 候选不丢失：留档可查。
      expect(repository.archivedCandidateSummaries().map((summary) => summary.candidateId)).toContain(
        packagedSummary.candidateId,
      );

      const selected = await repository.initializeFromLegacy({
        status: 'selected',
        candidateId: packagedSummary.candidateId,
      });

      expect(selected.status).toBe('ready');
      if (selected.status !== 'ready') return;

      const suites = selected.snapshot.preferences.suiteLibrary.suites;
      expect(suites.map((suite) => suite.id)).toContain('firefly-suite');
      expect(suites.find((suite) => suite.id === 'firefly-suite')?.galleryItems[0].src).toBe(
        LEGACY_GALLERY_DATA_URL,
      );
    });

    it('rejects selecting an unknown candidate id', async () => {
      const repository = createFakePreferencesRepository();
      const result = await repository.initializeFromLegacy({
        status: 'selected',
        candidateId: 'missing',
      });

      expect(result).toEqual({
        status: 'invalid-legacy',
        reason: 'unknown-candidate',
        archivedCandidates: [],
      });
    });

    it('reports commit-outcome-unknown but keeps the commit idempotent', async () => {
      const repository = createFakePreferencesRepository({ now: createDeterministicNow() });
      const initialization = await repository.initializeFromLegacy(null);
      if (initialization.status !== 'ready') throw new Error('initialization failed');

      const request = createCommitRequest(initialization.snapshot);
      repository.setNextCommitFault('commit-outcome-unknown');

      const unknown = await repository.commit(request);
      expect(unknown).toEqual({ status: 'commit-outcome-unknown' });

      // 已落盘：load 能看到新 revision，重试取得原回执。
      const loaded = await repository.load();
      expect(loaded.status === 'ready' && loaded.snapshot.revision).toBe(1);

      const retry = await repository.commit(request);
      expect(retry.status).toBe('already-committed');
      if (retry.status === 'already-committed') {
        expect(retry.receipt.committedRevision).toBe(1);
      }
    });

    it('leaves canonical untouched on injected storage failure', async () => {
      const repository = createFakePreferencesRepository({ now: createDeterministicNow() });
      const initialization = await repository.initializeFromLegacy(null);
      if (initialization.status !== 'ready') throw new Error('initialization failed');

      repository.setNextCommitFault('storage-failure');
      const failed = await repository.commit(createCommitRequest(initialization.snapshot));
      expect(failed).toEqual({ status: 'storage-failure' });

      const loaded = await repository.load();
      expect(loaded.status === 'ready' && loaded.snapshot.revision).toBe(0);
    });

    it('catches up when a commit lands between subscribe registration and load', async () => {
      const repository = createFakePreferencesRepository({ now: createDeterministicNow() });
      const initialization = await repository.initializeFromLegacy(null);
      if (initialization.status !== 'ready') throw new Error('initialization failed');

      const events: number[] = [];
      repository.holdNextLoad();

      const pending = repository.loadAndSubscribe((event) => {
        events.push(event.revision);
      });

      await Promise.resolve();
      await Promise.resolve();

      const commit = await repository.commit(createCommitRequest(initialization.snapshot));
      expect(commit.status).toBe('committed');

      repository.releaseHeldLoad();
      const subscription = await pending;

      // load 读到的是 stale rev0，但订阅期间缓存了 rev1 事件，必须追平后返回。
      expect(subscription.status).toBe('ready');
      if (subscription.status === 'ready') {
        expect(subscription.snapshot.revision).toBe(1);
      }
      expect(events).toEqual([1]);
    });

    it('filters duplicate and stale revision events for subscribers', async () => {
      const repository = createFakePreferencesRepository({ now: createDeterministicNow() });
      await repository.initializeFromLegacy(null);

      const events: number[] = [];
      const subscription = await repository.loadAndSubscribe((event) => {
        events.push(event.revision);
      });
      if (subscription.status !== 'ready') throw new Error('subscribe failed');

      repository.emitRevisionForTests(1);
      repository.emitRevisionForTests(1);
      repository.emitRevisionForTests(0);
      repository.emitRevisionForTests(2);
      repository.emitRevisionForTests(1);

      expect(events).toEqual([1, 2]);
    });

    it('reports recovery-required for corrupt canonical with a valid backup', async () => {
      const repository = createFakePreferencesRepository({ now: createDeterministicNow() });
      const initialization = await repository.initializeFromLegacy(null);
      if (initialization.status !== 'ready') throw new Error('initialization failed');

      const commit = await repository.commit(createCommitRequest(initialization.snapshot));
      if (commit.status !== 'committed') throw new Error('commit failed');

      repository.writeCanonicalRaw('{"schemaVersion":1,"revision":');

      expect(await repository.load()).toEqual({ status: 'recovery-required', snapshot: null });

      // 损坏期间普通 mutation 被阻止。
      const blocked = await repository.commit(createCommitRequest(commit.snapshot));
      expect(blocked).toEqual({ status: 'storage-failure' });

      // 显式恢复：损坏原文留存，revision 前进，旧 CAS token 失效。
      const restored = repository.restoreLastGoodBackup();
      expect(restored.status).toBe('ready');
      if (restored.status !== 'ready') return;

      expect(restored.snapshot.revision).toBe(2);
      expect(repository.corruptRetentionEntries().length).toBe(1);

      const staleCommit = await repository.commit(createCommitRequest(commit.snapshot));
      expect(staleCommit).toEqual({ status: 'revision-conflict', currentRevision: 2 });
    });

    it('reports corrupt-no-recovery when both canonical and backup are unusable', async () => {
      const repository = createFakePreferencesRepository({ now: createDeterministicNow() });
      await repository.initializeFromLegacy(null);
      repository.writeCanonicalRaw('not json');

      expect(await repository.load()).toEqual({ status: 'corrupt-no-recovery', snapshot: null });
      expect(repository.restoreLastGoodBackup()).toEqual({
        status: 'corrupt-no-recovery',
        snapshot: null,
      });
    });

    it('returns unsupported-schema for a newer envelope schema without touching backup', async () => {
      const repository = createFakePreferencesRepository({ now: createDeterministicNow() });
      await repository.initializeFromLegacy(null);

      repository.writeCanonicalRaw(
        JSON.stringify({
          schemaVersion: PREFERENCES_ENVELOPE_SCHEMA_VERSION + 1,
          revision: 0,
          updatedAt: '2026-09-22T00:00:00Z',
          preferences: {},
          receipts: [],
          migration: { version: 1, appliedCandidates: [] },
        }),
      );

      expect(await repository.load()).toEqual({ status: 'unsupported-schema', snapshot: null });
    });

    it('trims receipts to the retained window and loses older dedupe protection', async () => {
      const repository = createFakePreferencesRepository({ now: createDeterministicNow() });
      const initialization = await repository.initializeFromLegacy(null);
      if (initialization.status !== 'ready') throw new Error('initialization failed');

      let snapshot = initialization.snapshot;
      const firstOperationId = 'evicted-operation';

      for (let index = 0; index <= PREFERENCES_RECEIPT_RETAINED_COUNT + 1; index += 1) {
        const request = createCommitRequest(snapshot, {
          operationId: index === 0 ? firstOperationId : `bulk-${index}`,
        });
        const result = await repository.commit(request);
        if (result.status !== 'committed') throw new Error(`bulk commit ${index} failed`);
        snapshot = result.snapshot;
      }

      const envelope = repository.readDecodedEnvelope();
      expect(envelope?.receipts.length).toBe(PREFERENCES_RECEIPT_RETAINED_COUNT);
      expect(envelope?.receipts.some((receipt) => receipt.operationId === firstOperationId)).toBe(
        false,
      );

      // 去重窗口外的 operationId：按新提交处理（文档化行为），不返回原回执。
      const evictedRetry = await repository.commit(
        createCommitRequest(snapshot, { operationId: firstOperationId }),
      );
      expect(evictedRetry.status).toBe('committed');
    });
  });

  describe('browser-sandbox 专有行为', () => {
    it('never writes the legacy z-pet:preferences key', async () => {
      const storage = createStorageStub();
      const repository = createBrowserSandboxPreferencesRepository({
        storage,
        eventTarget: null,
        now: createDeterministicNow(),
      });

      const initialization = await repository.initializeFromLegacy({
        status: 'present',
        raw: createValidLegacyRaw(),
        sourceCategory: 'browser-dev-origin',
      });
      if (initialization.status !== 'ready') throw new Error('initialization failed');

      const commit = await repository.commit(createCommitRequest(initialization.snapshot));
      if (commit.status !== 'committed') throw new Error('commit failed');

      expect(storage.getItem('z-pet:preferences')).toBeNull();
      expect(storage.getItem(PREFERENCES_SANDBOX_STORAGE_KEY.canonical)).toContain(
        '"schemaVersion": 1',
      );
    });

    it('folds storage quota failures into storage-failure', async () => {
      const storage = createStorageStub({ failWrites: true });
      const repository = createBrowserSandboxPreferencesRepository({
        storage,
        eventTarget: null,
        now: createDeterministicNow(),
      });

      const initialization = await repository.initializeFromLegacy(null);
      expect(initialization).toEqual({ status: 'storage-failure' });
    });

    it('forwards cross-tab storage changes through the isolated event adapter', async () => {
      const storage = createStorageStub();
      const listeners: ((event: { key: string | null; newValue: string | null }) => void)[] = [];
      const eventTarget = {
        addEventListener: (_type: string, listener: (event: unknown) => void) => {
          listeners.push(listener as (event: { key: string | null; newValue: string | null }) => void);
        },
        removeEventListener: () => {},
      };

      const writer = createBrowserSandboxPreferencesRepository({
        storage,
        eventTarget: null,
        now: createDeterministicNow(),
      });
      const initialization = await writer.initializeFromLegacy(null);
      if (initialization.status !== 'ready') throw new Error('initialization failed');
      const commit = await writer.commit(createCommitRequest(initialization.snapshot));
      if (commit.status !== 'committed') throw new Error('commit failed');

      const reader = createBrowserSandboxPreferencesRepository({
        storage,
        eventTarget: eventTarget as unknown as Window,
        now: createDeterministicNow(),
      });

      const events: number[] = [];
      const subscription = await reader.loadAndSubscribe((event) => {
        events.push(event.revision);
      });
      if (subscription.status !== 'ready') throw new Error('subscribe failed');
      expect(subscription.snapshot.revision).toBe(1);

      // 模拟另一标签页写入后的 storage 事件。
      for (const listener of listeners) {
        listener({
          key: PREFERENCES_SANDBOX_STORAGE_KEY.canonical,
          newValue: storage.getItem(PREFERENCES_SANDBOX_STORAGE_KEY.canonical),
        });
      }

      expect(events).toEqual([1]);
    });
  });
});

describe('preferences envelope codec', () => {
  it('decodes a well-formed envelope', () => {
    const raw = JSON.stringify({
      schemaVersion: 1,
      revision: 7,
      updatedAt: '2026-09-22T00:00:00Z',
      preferences: { petScale: 1 },
      receipts: [
        {
          operationId: 'op-1',
          mutation: { kind: 'app-field', fingerprint: 'fnv1a64:abc' },
          committedRevision: 7,
          committedAt: '2026-09-22T00:00:00Z',
        },
      ],
      migration: {
        version: 1,
        appliedCandidates: [
          {
            candidateId: '1:tauri-dev-origin:fnv1a64:abc',
            migrationVersion: 1,
            sourceCategory: 'tauri-dev-origin',
            candidateHash: 'fnv1a64:abc',
            appliedRevision: 0,
            appliedAt: '2026-09-22T00:00:00Z',
          },
        ],
      },
    });

    const decoded = decodePreferencesEnvelope(raw);
    expect(decoded.status).toBe('ok');
    if (decoded.status !== 'ok') return;

    expect(decoded.envelope.revision).toBe(7);
    expect(decoded.envelope.receipts[0].operationId).toBe('op-1');
    expect(decoded.envelope.migration.appliedCandidates[0].sourceCategory).toBe('tauri-dev-origin');
  });

  it('classifies unknown newer schema independently from corruption', () => {
    const raw = JSON.stringify({
      schemaVersion: 2,
      revision: 0,
      updatedAt: '2026-09-22T00:00:00Z',
      preferences: {},
      receipts: [],
      migration: { version: 1, appliedCandidates: [] },
    });

    expect(decodePreferencesEnvelope(raw)).toEqual({
      status: 'unsupported-schema',
      schemaVersion: 2,
    });
  });

  it('classifies invalid JSON and invalid shapes as corrupt', () => {
    expect(decodePreferencesEnvelope('nope')).toEqual({
      status: 'corrupt',
      reason: 'invalid-json',
    });

    const invalidShape = JSON.stringify({
      schemaVersion: 1,
      revision: -3,
      updatedAt: 'x',
      preferences: {},
      receipts: [],
      migration: { version: 1, appliedCandidates: [] },
    });

    expect(decodePreferencesEnvelope(invalidShape)).toEqual({
      status: 'corrupt',
      reason: 'invalid-shape',
    });
  });

  it('keeps only the newest receipts within the retained window', () => {
    const receipts: PreferencesEnvelopeReceipt[] = Array.from(
      { length: PREFERENCES_RECEIPT_RETAINED_COUNT + 5 },
      (_, index) => ({
        operationId: `op-${index}`,
        mutation: { kind: 'app-field', fingerprint: 'fnv1a64:0' },
        committedRevision: index + 1,
        committedAt: '2026-09-22T00:00:00Z',
      }),
    );

    const trimmed = trimPreferencesEnvelopeReceipts(receipts);

    expect(trimmed.length).toBe(PREFERENCES_RECEIPT_RETAINED_COUNT);
    expect(trimmed[0].operationId).toBe('op-5');
    expect(trimmed[trimmed.length - 1].operationId).toBe(
      `op-${PREFERENCES_RECEIPT_RETAINED_COUNT + 4}`,
    );
  });
});
