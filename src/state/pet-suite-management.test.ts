import { describe, expect, it } from 'vitest';
import { createFakePreferencesRepository } from './pet-preferences-repository-fake';
import {
  createPetPreferencesRepositoryService,
  type PetPreferencesRepositoryService,
} from './pet-preferences-repository-service';
import { createPetPreferencesOperations } from './pet-preferences-service-operations';
import { setActiveSuiteInPreferences } from './pet-preferences-service-state';
import {
  createPetSuiteManagementFacade,
  projectPetManagementSuiteSummary,
  type PetSuiteManagementFacade,
} from './pet-suite-management';
import type { PetPreferences } from './pet-preferences-types';
import type {
  PetPreferencesRepository,
  PreferencesCommitRequest,
  PreferencesCommitResult,
} from './pet-preferences-repository';
import type { FakePreferencesRepository } from './pet-preferences-repository-fake';

let operationCounter = 0;

function createDeterministicOperationIds(): () => string {
  return () => {
    operationCounter += 1;
    return `mgmt-test-op-${operationCounter}`;
  };
}

interface ManagementHarness {
  repository: FakePreferencesRepository;
  service: PetPreferencesRepositoryService;
  facade: PetSuiteManagementFacade;
  suiteIds: [string, string, string];
  revision: () => number;
}

async function mountManagement(
  options?: {
    probeAssistantSpace?: (suiteId: string) => Promise<{ status: 'exists' | 'absent' | 'unknown' } | null>;
  },
): Promise<ManagementHarness> {
  const repository = createFakePreferencesRepository();
  const service = createPetPreferencesRepositoryService({
    repository,
    createOperationId: createDeterministicOperationIds(),
  });
  const mount = await service.mount();
  expect(mount.status).toBe('ready');

  const operations = createPetPreferencesOperations(service);
  await operations.createSuite('Alpha');
  await operations.createSuite('Beta');
  // 回到剩余第一只，保证三个套组里 active 是第一个。
  const snapshot = service.getSnapshot()!;
  const firstSuiteId = snapshot.suiteLibrary.suites[0].id;
  if (snapshot.suiteLibrary.activeSuiteId !== firstSuiteId) {
    await operations.setActiveSuiteId(firstSuiteId);
  }

  const suiteIds = service.getSnapshot()!.suiteLibrary.suites.map((suite) => suite.id);
  expect(suiteIds.length).toBe(3);

  const facade = createPetSuiteManagementFacade({
    service,
    operations,
    ...(options?.probeAssistantSpace ? { probeAssistantSpace: options.probeAssistantSpace } : {}),
  });

  return {
    repository,
    service,
    facade,
    suiteIds: suiteIds as [string, string, string],
    revision: () => service.getRevision() ?? -1,
  };
}

/** 把套组库裁成单套组，用于 last-suite 场景。 */
async function trimToSingleSuite(harness: ManagementHarness): Promise<void> {
  const outcome = await harness.service.submit({
    kind: 'library-restore',
    fingerprintSource: 'trim-to-single',
    recompute: (current: PetPreferences) => {
      const only = current.suiteLibrary.suites[0];
      return {
        ...current,
        suiteLibrary: { activeSuiteId: only.id, suites: [only] },
      };
    },
  });
  expect(outcome.status).toBe('committed');
}

describe('createPetSuiteManagementFacade queries', () => {
  it('lists all suites from the full snapshot with revision and coverage', async () => {
    const harness = await mountManagement();
    const outcome = harness.facade.listSuites();

    expect(outcome.status).toBe('ready');
    if (outcome.status !== 'ready') return;
    expect(outcome.coverage).toBe('full');
    expect(outcome.revision).toBe(harness.revision());
    expect(outcome.suites.map((suite) => suite.suiteId)).toEqual([...harness.suiteIds]);
    expect(outcome.suites.map((suite) => suite.source)).toEqual(['builtin', 'user', 'user']);
    expect(outcome.suites[0].active).toBe(true);
    expect(outcome.suites[1].active).toBe(false);
    expect(outcome.suites.every((suite) => typeof suite.name === 'string')).toBe(true);
  });

  it('shows a single suite summary and reports missing targets', async () => {
    const harness = await mountManagement();
    const found = harness.facade.showSuite(harness.suiteIds[1]);

    expect(found.status).toBe('ready');
    if (found.status !== 'ready') return;
    expect(found.suite.suiteId).toBe(harness.suiteIds[1]);
    expect(found.suite.active).toBe(false);

    const missing = harness.facade.showSuite('no-such-suite');
    expect(missing.status).toBe('suite-not-found');
  });

  it('returns not-ready while preferences are unmounted', async () => {
    const repository = createFakePreferencesRepository();
    const service = createPetPreferencesRepositoryService({
      repository,
      createOperationId: createDeterministicOperationIds(),
    });
    const facade = createPetSuiteManagementFacade({
      service,
      operations: createPetPreferencesOperations(service),
    });

    expect(facade.listSuites()).toEqual({ status: 'not-ready' });
    expect(facade.showSuite('any')).toEqual({ status: 'not-ready' });
    expect(await facade.previewDeleteSuite('any')).toEqual({ status: 'not-ready' });
  });
});

describe('createPetSuiteManagementFacade previewDeleteSuite', () => {
  it('previews deleting the active suite with the first-remaining fallback', async () => {
    const harness = await mountManagement({
      probeAssistantSpace: async () => ({ status: 'exists' }),
    });
    const suiteId = harness.suiteIds[1];
    await harness.facade.activateSuite({ suiteId, operationId: 'activate-before-preview' });
    const preview = await harness.facade.previewDeleteSuite(suiteId);

    expect(preview).toEqual({
      status: 'ready',
      revision: harness.revision(),
      target: { suiteId, name: expect.any(String), isActive: true },
      fallbackSuiteId: harness.suiteIds[0],
      suiteCount: 3,
      retention: { assets: 'preserved', chats: 'preserved', assistantSpace: 'exists' },
      blockers: [],
    });
  });

  it('previews deleting a non-active suite without changing the active marker', async () => {
    const harness = await mountManagement({
      probeAssistantSpace: async () => ({ status: 'absent' }),
    });
    const preview = await harness.facade.previewDeleteSuite(harness.suiteIds[2]);

    expect(preview.status).toBe('ready');
    if (preview.status !== 'ready') return;
    expect(preview.target.isActive).toBe(false);
    expect(preview.fallbackSuiteId).toBeNull();
    expect(preview.retention.assistantSpace).toBe('absent');
    expect(preview.blockers).toEqual([]);
  });

  it('reports unknown space when no probe is available and blocks the last suite', async () => {
    const harness = await mountManagement();
    const unknownPreview = await harness.facade.previewDeleteSuite(harness.suiteIds[0]);
    expect(unknownPreview.status).toBe('ready');
    if (unknownPreview.status !== 'ready') return;
    expect(unknownPreview.retention.assistantSpace).toBe('unknown');
    expect(unknownPreview.blockers).toEqual(['suite-protected']);
    expect(unknownPreview.fallbackSuiteId).toBeNull();

    await trimToSingleSuite(harness);
    const blocked = await harness.facade.previewDeleteSuite(harness.suiteIds[0]);
    expect(blocked.status).toBe('ready');
    if (blocked.status !== 'ready') return;
    expect(blocked.blockers).toEqual(['suite-protected']);
    expect(blocked.fallbackSuiteId).toBeNull();
  });

  it('reports suite-not-found for previews of missing targets', async () => {
    const harness = await mountManagement();
    expect(await harness.facade.previewDeleteSuite('ghost')).toEqual({
      status: 'suite-not-found',
      revision: harness.revision(),
    });
  });
});

describe('createPetSuiteManagementFacade activateSuite', () => {
  it('commits a switch with the previous suite and revision from the winning attempt', async () => {
    const harness = await mountManagement();
    const beforeRevision = harness.revision();

    const outcome = await harness.facade.activateSuite({
      suiteId: harness.suiteIds[2],
      operationId: 'mgmt-activate-1',
    });

    expect(outcome).toEqual({
      status: 'committed',
      command: 'suite-activate',
      committedRevision: beforeRevision + 1,
      activeSuiteId: harness.suiteIds[2],
      previousSuiteId: harness.suiteIds[0],
    });
    expect(harness.service.getSnapshot()?.suiteLibrary.activeSuiteId).toBe(harness.suiteIds[2]);
  });

	it('refuses to continue a handoff when another writer changes the active suite', async () => {
    const repository = createFakePreferencesRepository();
    const injected = { done: false };
    let serviceRef: PetPreferencesRepositoryService | null = null;
    let suiteIdsRef: string[] = [];

    // 首次 activate 提交进入仓库前，注入一次“另一窗口”的活动套组切换，
    // 迫使 façade 走 revision-conflict 重算路径。
    const racingRepository: PetPreferencesRepository = {
      kind: repository.kind,
      load: () => repository.load(),
      initializeDefault: () => repository.initializeDefault(),
      loadAndSubscribe: (listener) => repository.loadAndSubscribe(listener),
      async commit(request: PreferencesCommitRequest): Promise<PreferencesCommitResult> {
        if (!injected.done && request.operationId === 'mgmt-activate-cas') {
          injected.done = true;
          const switchOutcome = await serviceRef!.submit({
            kind: 'app-field',
            fingerprintSource: { operation: 'external-window-switch' },
            recompute: (current: PetPreferences) =>
              setActiveSuiteInPreferences(current, suiteIdsRef[1]),
          });
          expect(switchOutcome.status).toBe('committed');
        }
        return repository.commit(request);
      },
    };

    const service = createPetPreferencesRepositoryService({
      repository: racingRepository,
      createOperationId: createDeterministicOperationIds(),
    });
    serviceRef = service;
    expect((await service.mount()).status).toBe('ready');

    const operations = createPetPreferencesOperations(service);
    await operations.createSuite('Alpha');
    await operations.createSuite('Beta');
    suiteIdsRef = service.getSnapshot()!.suiteLibrary.suites.map((suite) => suite.id);
    await operations.setActiveSuiteId(suiteIdsRef[0]);

    const facade = createPetSuiteManagementFacade({ service, operations });
    const outcome = await facade.activateSuite({
      suiteId: suiteIdsRef[2],
      operationId: 'mgmt-activate-cas',
    });

		// 活动身份在 handoff 预检后变化时不再跨身份重新提交。
		expect(outcome).toEqual({
			status: 'failed',
			command: 'suite-activate',
			code: 'revision-conflict',
			retryable: false,
		});
		expect(service.getSnapshot()?.suiteLibrary.activeSuiteId).toBe(suiteIdsRef[1]);
  });

  it('returns unchanged already-active with the observed revision and does not commit', async () => {
    const harness = await mountManagement();
    const beforeRevision = harness.revision();

    const outcome = await harness.facade.activateSuite({
      suiteId: harness.suiteIds[0],
      operationId: 'mgmt-activate-noop',
    });

    expect(outcome).toEqual({
      status: 'unchanged',
      command: 'suite-activate',
      reason: 'already-active',
      observedRevision: beforeRevision,
      activeSuiteId: harness.suiteIds[0],
    });
    expect(harness.revision()).toBe(beforeRevision);
    expect(harness.repository.readDecodedEnvelope()?.revision).toBe(beforeRevision);
  });

  it('fails with suite-not-found for missing activation targets', async () => {
    const harness = await mountManagement();
    const outcome = await harness.facade.activateSuite({
      suiteId: 'ghost',
      operationId: 'mgmt-activate-missing',
    });

    expect(outcome).toEqual({
      status: 'failed',
      command: 'suite-activate',
      code: 'suite-not-found',
      retryable: false,
    });
  });
});

describe('createPetSuiteManagementFacade deleteSuite', () => {
  it('commits deleting a non-active suite without changing the active suite', async () => {
    const harness = await mountManagement();
    const beforeRevision = harness.revision();

    const outcome = await harness.facade.deleteSuite({
      suiteId: harness.suiteIds[2],
      operationId: 'mgmt-delete-1',
      expectedRevision: beforeRevision,
    });

    expect(outcome).toEqual({
      status: 'committed',
      command: 'suite-delete',
      committedRevision: beforeRevision + 1,
      activeSuiteId: harness.suiteIds[0],
      fallbackSuiteId: null,
    });
    const remaining = harness.service.getSnapshot()!.suiteLibrary.suites.map((suite) => suite.id);
    expect(remaining).toEqual([harness.suiteIds[0], harness.suiteIds[1]]);
  });

  it('commits deleting the active suite with the first-remaining fallback', async () => {
    const harness = await mountManagement();
    const suiteId = harness.suiteIds[1];
    await harness.facade.activateSuite({ suiteId, operationId: 'activate-before-delete' });

    const outcome = await harness.facade.deleteSuite({
      suiteId,
      operationId: 'mgmt-delete-active',
      expectedRevision: harness.revision(),
    });

    expect(outcome).toEqual({
      status: 'committed',
      command: 'suite-delete',
      committedRevision: harness.revision(),
      activeSuiteId: harness.suiteIds[0],
      fallbackSuiteId: harness.suiteIds[0],
    });
  });

  it('protects the built-in pet from delete and restore while other pets are installed', async () => {
    const harness = await mountManagement();
    const before = harness.repository.readDecodedEnvelope();
    const target = { suiteId: harness.suiteIds[0], expectedRevision: harness.revision() };
    const deleted = await harness.facade.deleteSuite({ ...target, operationId: 'mgmt-delete-protected' });
    const restored = await harness.facade.restoreSuite({ ...target, operationId: 'mgmt-restore-protected' });
    for (const outcome of [deleted, restored]) {
      expect(outcome).toMatchObject({ status: 'failed', code: 'suite-protected', retryable: false });
    }
    expect(harness.repository.readDecodedEnvelope()).toEqual(before);
  });

  it('refuses the last remaining suite and missing targets without committing', async () => {
    const harness = await mountManagement();
    await trimToSingleSuite(harness);
    const beforeRevision = harness.revision();

    const last = await harness.facade.deleteSuite({
      suiteId: harness.suiteIds[0],
      operationId: 'mgmt-delete-last',
      expectedRevision: beforeRevision,
    });
    expect(last).toEqual({
      status: 'failed',
      command: 'suite-delete',
      code: 'suite-protected',
      retryable: false,
    });

    const missing = await harness.facade.deleteSuite({
      suiteId: 'ghost',
      operationId: 'mgmt-delete-missing',
      expectedRevision: beforeRevision,
    });
    expect(missing.status).toBe('failed');
    if (missing.status !== 'failed') return;
    expect(missing.code).toBe('suite-not-found');
    expect(harness.revision()).toBe(beforeRevision);
  });

  it('enforces the pinned expectedRevision and does not silently recompute', async () => {
    const harness = await mountManagement();
    const pinnedRevision = harness.revision();

    // 预览之后外部窗口提交了新的 revision。
    await harness.service.submit({
      kind: 'app-field',
      fingerprintSource: 'external-divider-change',
      recompute: (current) => ({ ...current, dividerPercent: 66 }),
    });
    expect(harness.revision()).toBe(pinnedRevision + 1);

    const outcome = await harness.facade.deleteSuite({
      suiteId: harness.suiteIds[2],
      operationId: 'mgmt-delete-stale',
      expectedRevision: pinnedRevision,
    });

    expect(outcome).toEqual({
      status: 'failed',
      command: 'suite-delete',
      code: 'revision-conflict',
      retryable: false,
    });
    expect(harness.service.getSnapshot()!.suiteLibrary.suites.length).toBe(3);
  });

  it('maps storage failures to retryable outcomes and survives commit-outcome-unknown retries', async () => {
    const harness = await mountManagement();

    harness.repository.setNextCommitFault('storage-failure');
    const failed = await harness.facade.deleteSuite({
      suiteId: harness.suiteIds[2],
      operationId: 'mgmt-delete-fault',
      expectedRevision: harness.revision(),
    });
    expect(failed).toEqual({
      status: 'failed',
      command: 'suite-delete',
      code: 'storage-failure',
      retryable: true,
    });

    harness.repository.setNextCommitFault('commit-outcome-unknown');
    const recovered = await harness.facade.deleteSuite({
      suiteId: harness.suiteIds[2],
      operationId: 'mgmt-delete-unknown',
      expectedRevision: harness.revision(),
    });
    expect(recovered.status).toBe('committed');
    if (recovered.status !== 'committed') return;
    // 落盘后响应未知：同 operationId 重试取得原回执，revision 只前进一次。
    expect(recovered.committedRevision).toBe(harness.revision());
    expect(harness.service.getSnapshot()!.suiteLibrary.suites.length).toBe(2);
  });
});

describe('createPetSuiteManagementFacade restoreSuite', () => {
  it('restores the retained snapshot with a pinned revision and rotates the slot', async () => {
    const harness = await mountManagement();
    const suiteId = harness.suiteIds[2];
    const current = harness.service.getSnapshot()!.suiteLibrary.suites.find((suite) => suite.id === suiteId)!;
    const previous = {
      ...current,
      name: 'Earlier Pet',
      packageMetadata: { id: 'earlier', name: 'Earlier Pet', author: 'Author', version: '1.0', description: '' },
    };
    await harness.service.submit({
      kind: 'library-restore',
      fingerprintSource: 'seed-recovery-slot',
      recompute: (preferences) => ({
        ...preferences,
        suiteRecoverySlots: {
          ...preferences.suiteRecoverySlots,
          [suiteId]: { suite: previous, savedAt: '2026-11-21T00:00:00.000Z' },
        },
      }),
    });
    const expectedRevision = harness.revision();
    const outcome = await harness.facade.restoreSuite({ suiteId, operationId: 'mgmt-restore-1', expectedRevision });

    expect(outcome).toMatchObject({
      status: 'committed',
      command: 'suite-restore',
      committedRevision: expectedRevision + 1,
      restoredName: 'Earlier Pet',
      restoredVersion: '1.0',
      retainedName: current.name,
    });
    const result = harness.service.getSnapshot()!;
    expect(result.suiteLibrary.suites.find((suite) => suite.id === suiteId)?.name).toBe('Earlier Pet');
    expect(result.suiteRecoverySlots[suiteId]?.suite.name).toBe(current.name);
  });

  it('rejects missing recovery slots and stale revisions without changing the suite', async () => {
    const harness = await mountManagement();
    const suiteId = harness.suiteIds[2];
    const missing = await harness.facade.restoreSuite({ suiteId, operationId: 'mgmt-restore-missing', expectedRevision: harness.revision() });
    expect(missing).toMatchObject({ status: 'failed', code: 'recovery-slot-unavailable' });

    const current = harness.service.getSnapshot()!.suiteLibrary.suites.find((suite) => suite.id === suiteId)!;
    await harness.service.submit({
      kind: 'library-restore',
      fingerprintSource: 'seed-stale-recovery-slot',
      recompute: (preferences) => ({
        ...preferences,
        suiteRecoverySlots: {
          ...preferences.suiteRecoverySlots,
          [suiteId]: { suite: { ...current, name: 'Earlier Pet' }, savedAt: '2026-11-21T00:00:00.000Z' },
        },
      }),
    });
    const pinnedRevision = harness.revision();
    await harness.service.submit({
      kind: 'app-field',
      fingerprintSource: 'concurrent-change',
      recompute: (preferences) => ({ ...preferences, dividerPercent: 64 }),
    });
    const stale = await harness.facade.restoreSuite({ suiteId, operationId: 'mgmt-restore-stale', expectedRevision: pinnedRevision });
    expect(stale).toMatchObject({ status: 'failed', command: 'suite-restore', code: 'revision-conflict' });
    expect(harness.service.getSnapshot()!.suiteLibrary.suites.find((suite) => suite.id === suiteId)?.name).toBe(current.name);
    expect(harness.service.getSnapshot()!.suiteRecoverySlots[suiteId]?.suite.name).toBe('Earlier Pet');
  });
});

describe('projectPetManagementSuiteSummary', () => {
  it('reports the current and recovery versions and labels the legacy slot count', () => {
    const suite = {
      id: 'suite-x',
      name: 'X',
      appearanceSources: { base: 'asset-a', rest: '', extra: 'asset-b' },
      galleryItems: [],
      createdActionGroups: [],
      appearanceRefs: {},
      actionEditorActionGroupSettings: {},
    } as unknown as Parameters<typeof projectPetManagementSuiteSummary>[0];

    const metadata = { id: 'package-x', name: 'X', author: '', version: '0.2.0', description: '' };
    const imported = { ...suite, importedAt: '2026-01-01', packageMetadata: metadata };
    const recovery = { ...suite, packageMetadata: { ...metadata, version: '0.1.0' } };

    expect(projectPetManagementSuiteSummary(imported, 'other', recovery)).toEqual({
      suiteId: 'suite-x',
      name: 'X',
      active: false,
      source: 'imported',
      currentVersion: '0.2.0',
      appearanceSlotCount: 2,
      assetCount: 2,
      recoveryState: 'available',
      recoveryVersion: { name: 'X', version: '0.1.0' },
    });
    expect(projectPetManagementSuiteSummary(suite, 'suite-x')).toEqual({
      suiteId: 'suite-x',
      name: 'X',
      active: true,
      source: 'user',
      appearanceSlotCount: 2,
      assetCount: 2,
      recoveryState: 'none',
    });
    expect(projectPetManagementSuiteSummary({ ...imported, id: 'default-suite' }, 'other', recovery))
      .toMatchObject({ source: 'builtin', recoveryState: 'none' });
  });
});
