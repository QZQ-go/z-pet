import { describe, expect, it } from 'vitest';
import { createFakePreferencesRepository } from './pet-preferences-repository-fake';
import { encodePreferencesEnvelope } from './pet-preferences-envelope';
import {
  createPetPreferencesRepositoryService,
} from './pet-preferences-repository-service';
import {
  createPetPreferencesOperations,
  type PetPreferencesOperations,
} from './pet-preferences-service-operations';
import type { PetPreferences, PetSuite } from './pet-preferences-types';

let operationCounter = 0;

function createOperationIds(): () => string {
  return () => {
    operationCounter += 1;
    return `operations-op-${operationCounter}`;
  };
}

async function createMountedOperations(): Promise<{
  repository: ReturnType<typeof createFakePreferencesRepository>;
  operations: PetPreferencesOperations;
  service: ReturnType<typeof createPetPreferencesRepositoryService>;
}> {
  const repository = createFakePreferencesRepository();
  const service = createPetPreferencesRepositoryService({
    repository,
    createOperationId: createOperationIds(),
  });
  const mount = await service.mount();
  expect(mount.status).toBe('ready');

  return { repository, operations: createPetPreferencesOperations(service), service };
}

function addSecondSuite(preferences: PetPreferences): PetPreferences {
  const template = preferences.suiteLibrary.suites[0];
  const suite: PetSuite = {
    ...template,
    id: 'second-suite',
    name: '第二套组',
    galleryItems: [],
  };

  return {
    ...preferences,
    suiteLibrary: {
      ...preferences.suiteLibrary,
      suites: [...preferences.suiteLibrary.suites, suite],
    },
  };
}

describe('createPetPreferencesOperations', () => {
  it('persists chat stage only on the captured suite and clears it without changing desktop scale', async () => {
    const { repository, operations, service } = await createMountedOperations();
    await operations.submitPlan({ kind: 'library-restore', fingerprintSource: 'seed-stage', recompute: addSecondSuite });
    const original = service.getSnapshot()!;
    const target = original.suiteLibrary.activeSuiteId;
    await operations.setActiveSuiteId('second-suite');
    const profile = { schemaVersion: 1 as const, scaleMultiplier: 0.75, offsetX: 0.1, offsetY: -0.2 };
    const saving = operations.setActiveSuiteChatStage(profile, target);
    profile.scaleMultiplier = 2;
    expect((await saving).status).toBe('committed');
    const stored = repository.readDecodedEnvelope()!.preferences;
    expect(stored.suiteLibrary.activeSuiteId).toBe('second-suite');
    expect(stored.suiteLibrary.suites.find((suite) => suite.id === target)?.chatStage?.scaleMultiplier).toBe(0.75);
    expect(stored.suiteLibrary.suites.find((suite) => suite.id === 'second-suite')?.chatStage).toBeUndefined();
    expect(stored).not.toHaveProperty('chatStage');
    expect(service.getSnapshot()!.petScale).toBe(original.petScale);
    const reloaded = createPetPreferencesRepositoryService({ repository });
    await reloaded.mount();
    expect(reloaded.getSnapshot()!.suiteLibrary.suites.find((suite) => suite.id === target)?.chatStage?.offsetY).toBe(-0.2);
    expect((await operations.setActiveSuiteChatStage(undefined, target)).status).toBe('committed');
    expect(repository.readDecodedEnvelope()!.preferences.suiteLibrary.suites.find((suite) => suite.id === target)?.chatStage).toBeUndefined();
    reloaded.unmount();
    service.unmount();
  });

  it('rejects a chat stage save when the editing suite no longer exists', async () => {
    const { operations, service } = await createMountedOperations();
    const outcome = await operations.setActiveSuiteChatStage({ schemaVersion: 1, scaleMultiplier: 1.2, offsetX: 0, offsetY: 0 }, 'deleted-suite');
    expect(outcome).toMatchObject({ status: 'conflict', reason: 'target-suite-missing' });
    service.unmount();
  });

  it('commits app-field mutations and strips legacy restConfig from the stored value', async () => {
    const { repository, operations } = await createMountedOperations();

    const outcome = await operations.setDividerPercent(80);

    expect(outcome.status).toBe('committed');
    if (outcome.status !== 'committed') return;
    expect(outcome.snapshot.dividerPercent).toBe(80);

    const envelope = repository.readDecodedEnvelope();
    expect(envelope?.revision).toBe(1);
    expect(envelope?.preferences.restConfig).toBeUndefined();
    expect(
      envelope?.preferences.suiteLibrary.suites.every((suite) => suite.restConfig === undefined),
    ).toBe(true);
  });

  it('renames the captured active suite only', async () => {
    const repository = createFakePreferencesRepository();
    const service = createPetPreferencesRepositoryService({
      repository,
      createOperationId: createOperationIds(),
    });
    await service.mount();

    // 预置两个套组。
    const seeded = await service.submit({
      kind: 'library-restore',
      fingerprintSource: 'seed',
      recompute: (current) => addSecondSuite(current),
    });
    expect(seeded.status).toBe('committed');

    const operations = createPetPreferencesOperations(service);
    const outcome = await operations.renameActiveSuite('新名字');

    expect(outcome.status).toBe('committed');
    if (outcome.status !== 'committed') return;

    const activeId = outcome.snapshot.suiteLibrary.activeSuiteId;
    const active = outcome.snapshot.suiteLibrary.suites.find((suite) => suite.id === activeId)!;
    const other = outcome.snapshot.suiteLibrary.suites.find((suite) => suite.id !== activeId)!;

    expect(active.name).toBe('新名字');
    expect(other.name).toBe('第二套组');
  });

  it('fails suite edits with target-suite-missing when the suite is deleted mid-flight', async () => {
    const { repository, operations } = await createMountedOperations();

    // 预置第二个套组并激活。
    await operations.submitPlan({
      kind: 'library-restore',
      fingerprintSource: 'seed-second-suite',
      recompute: (current) => {
        const seeded = addSecondSuite(current);
        return {
          ...seeded,
          suiteLibrary: { ...seeded.suiteLibrary, activeSuiteId: 'second-suite' },
        };
      },
    });

    // 模拟另一窗口的并发删除（事件延迟 / 丢失未到达本窗口）：
    // 直接推进 canonical revision 并移除目标套组。
    const envelope = repository.readDecodedEnvelope()!;
    const suites = envelope.preferences.suiteLibrary.suites.filter(
      (suite) => suite.id !== 'second-suite',
    );
    repository.writeCanonicalRaw(
      encodePreferencesEnvelope({
        ...envelope,
        revision: envelope.revision + 1,
        revisionWatermark: envelope.revision + 1,
        updatedAt: '2026-09-22T00:00:01Z',
        preferences: {
          ...envelope.preferences,
          suiteLibrary: { activeSuiteId: suites[0].id, suites },
        },
      }),
    );

    // 编辑者仍持有旧快照（active = second-suite）；提交冲突后 reload，
    // 重算发现目标套组已被删除 → 显式冲突。
    const outcome = await operations.renameActiveSuite('迟到的新名字');

    expect(outcome.status).toBe('conflict');
    if (outcome.status === 'conflict') {
      expect(outcome.reason).toBe('target-suite-missing');
    }
  });

  it('replaces the library without rebasing onto concurrent revisions', async () => {
    const { repository, operations, service } = await createMountedOperations();

    // 编辑者基于当前 snapshot 构造完整恢复候选。
    const replacement: PetPreferences = {
      ...service.getSnapshot()!,
      dividerPercent: 10,
    };

    // 提交前另一窗口推进 revision（事件延迟未到达）。
    const envelope = repository.readDecodedEnvelope()!;
    repository.writeCanonicalRaw(
      encodePreferencesEnvelope({
        ...envelope,
        revision: envelope.revision + 1,
        revisionWatermark: envelope.revision + 1,
        updatedAt: '2026-09-22T00:00:01Z',
        preferences: {
          ...envelope.preferences,
          dividerPercent: 33,
        },
      }),
    );

    const outcome = await operations.replacePreferences(replacement);

    expect(outcome.status).toBe('conflict');
    if (outcome.status === 'conflict') {
      expect(outcome.reason).toBe('revision-conflict');
    }
    expect(repository.readDecodedEnvelope()?.revision).toBe(1);
    expect(
      repository.readDecodedEnvelope()?.preferences.dividerPercent,
    ).toBe(33);
  });

  it('appends gallery items to a non-active suite without switching the active suite', async () => {
    const repository = createFakePreferencesRepository();
    const service = createPetPreferencesRepositoryService({
      repository,
      createOperationId: createOperationIds(),
    });
    await service.mount();
    const operations = createPetPreferencesOperations(service);

    await operations.submitPlan({
      kind: 'library-restore',
      fingerprintSource: 'seed-second-suite',
      recompute: (current) => addSecondSuite(current),
    });

    const outcome = await operations.appendSuiteGalleryItems('second-suite', [
      {
        id: 'gallery-item-1',
        name: 'a.png',
        originalImageName: 'a.png',
        userImageName: 'a.png',
        src: 'asset://local/uploads/a.webp',
        suiteId: 'second-suite',
      },
    ]);

    expect(outcome.status).toBe('committed');
    if (outcome.status !== 'committed') return;

    expect(outcome.snapshot.suiteLibrary.activeSuiteId).not.toBe('second-suite');
    const target = outcome.snapshot.suiteLibrary.suites.find(
      (suite) => suite.id === 'second-suite',
    )!;
    expect(target.galleryItems.some((item) => item.id === 'gallery-item-1')).toBe(true);
    // 非 active 套组：顶层 gallery 投影不被覆盖。
    expect(outcome.snapshot.galleryItems.every((item) => item.id !== 'gallery-item-1')).toBe(
      true,
    );
  });

  it('reports conflict when appending to a missing suite', async () => {
    const { operations } = await createMountedOperations();

    const outcome = await operations.appendSuiteGalleryItems('missing-suite', [
      {
        id: 'x',
        name: 'x.png',
        originalImageName: 'x.png',
        userImageName: 'x.png',
        src: 'asset://local/uploads/x.webp',
        suiteId: 'missing-suite',
      },
    ]);

    expect(outcome.status).toBe('conflict');
    if (outcome.status === 'conflict') {
      expect(outcome.reason).toBe('target-suite-missing');
    }
  });

  it('assigns a fresh suite id when an imported suite id collides', async () => {
    const { operations, service } = await createMountedOperations();
    const existing = service.getSnapshot()!.suiteLibrary.suites[0];

    const outcome = await operations.appendImportedSuite({
      ...existing,
      name: '同名导入',
      galleryItems: [],
    });

    expect(outcome.status).toBe('committed');
    if (outcome.status !== 'committed') return;

    const ids = outcome.snapshot.suiteLibrary.suites.map((suite) => suite.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(2);
  });

  it('keeps state unchanged when deleting the last remaining suite', async () => {
    const { operations, repository } = await createMountedOperations();
    const suiteId = operations
      ? repository.readDecodedEnvelope()!.preferences.suiteLibrary.suites[0].id
      : '';

    const outcome = await operations.deleteSuite(suiteId);

    expect(outcome.status).toBe('unchanged');
    expect(repository.readDecodedEnvelope()?.revision).toBe(0);
  });

  it('creates a suite, switches active, and persists through the repository', async () => {
    const { operations, repository } = await createMountedOperations();

    const created = await operations.createSuite('我的套组');
    expect(created.status).toBe('committed');

    const snapshot = created.status === 'committed' ? created.snapshot : null;
    expect(snapshot?.suiteLibrary.suites.map((suite) => suite.name)).toContain('我的套组');
    expect(repository.readDecodedEnvelope()?.revision).toBe(1);

    const switched = await operations.setActiveSuiteId(
      snapshot!.suiteLibrary.suites[0].id,
    );
    expect(switched.status).toBe('committed');
    expect(
      switched.status === 'committed'
        ? switched.snapshot.suiteLibrary.activeSuiteId
        : null,
    ).toBe(snapshot!.suiteLibrary.suites[0].id);
  });

  it('does not stamp the previous active persona onto a freshly created suite', async () => {
    const { repository, operations } = await createMountedOperations();

    await operations.setActiveSuitePersona({
      schemaVersion: 1,
      identity: { name: '流萤' },
      soul: { coreTraits: ['温柔'] },
      speechStyle: { tone: '柔软' },
    });

    const created = await operations.createSuite('空白套组');
    expect(created.status).toBe('committed');
    if (created.status !== 'committed') return;

    const newSuiteId = created.snapshot.suiteLibrary.activeSuiteId;
    const newSuite = created.snapshot.suiteLibrary.suites.find(
      (suite) => suite.id === newSuiteId,
    )!;
    expect(newSuite.name).toBe('空白套组');
    // 新建空白套组不应继承上一只桌宠的人设。
    expect(newSuite.aiPersona).toBeUndefined();
    expect(created.snapshot.aiPersona).toBeUndefined();

    const stored = repository.readDecodedEnvelope()!.preferences;
    expect(
      stored.suiteLibrary.suites.find((suite) => suite.id === newSuiteId)?.aiPersona,
    ).toBeUndefined();
  });

  it('does not stamp the deleted active persona onto the fallback active suite', async () => {
    const { repository, operations, service } = await createMountedOperations();
    await operations.submitPlan({
      kind: 'library-restore',
      fingerprintSource: 'seed-second-suite',
      recompute: (current) => addSecondSuite(current),
    });

    await operations.setActiveSuiteId('second-suite');
    await operations.setActiveSuitePersona({
      schemaVersion: 1,
      identity: { name: '流萤' },
      soul: { coreTraits: ['温柔'] },
      speechStyle: { tone: '柔软' },
    });

    const deleted = await operations.deleteSuite('second-suite');
    expect(deleted.status).toBe('committed');
    if (deleted.status !== 'committed') return;

    // 删除激活套组后回落到剩余第一个套组；被删套组的人设不应跟随迁移，
    // 回落套组保留自己的原始人设（模板默认 猫娘小Z）。
    const fallbackSuiteId = deleted.snapshot.suiteLibrary.activeSuiteId;
    expect(fallbackSuiteId).toBe(
      service.getSnapshot()!.suiteLibrary.suites[0].id,
    );
    for (const suite of deleted.snapshot.suiteLibrary.suites) {
      expect(suite.aiPersona?.identity.name).not.toBe('流萤');
    }
    expect(
      deleted.snapshot.suiteLibrary.suites.find((suite) => suite.id === fallbackSuiteId)
        ?.aiPersona?.identity.name,
    ).toBe('猫娘小Z');
    expect(deleted.snapshot.aiPersona?.identity.name).toBe('猫娘小Z');

    const stored = repository.readDecodedEnvelope()!.preferences;
    for (const suite of stored.suiteLibrary.suites) {
      expect(suite.aiPersona?.identity.name).not.toBe('流萤');
    }
  });
});
