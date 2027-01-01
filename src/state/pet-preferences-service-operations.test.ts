import { createEditablePetPreferences } from './editable-pet-test-fixture';
import { describe, expect, it, vi } from 'vitest';
import { createFakePreferencesRepository } from './pet-preferences-repository-fake';
import { encodePreferencesEnvelope } from './pet-preferences-envelope';
import {
  createPetPreferencesRepositoryService,
  type PetPreferencesSubmitOutcome,
} from './pet-preferences-repository-service';
import {
  createPetPreferencesOperations,
  type PetPreferencesOperations,
} from './pet-preferences-service-operations';
import type { PetPreferences, PetSuite } from './pet-preferences-types';
import { DEFAULT_PET_TRIGGER_BINDINGS } from './pet-trigger-bindings';
import {
  createDefaultPetActionEditorSuiteActionGroups,
  isRemovableBuiltInActionEditorActionGroupId,
} from '../suite/pet-action-editor-model';
import { DEFAULT_PET_SCHEDULER_CONFIG } from '../runtime/pet-runtime-contract';
import {
  materializePetSuiteActionGroupsV2,
  projectPetSuiteActionGroupsV2,
} from '../suite/pet-action-group-v2';
import { derivePetActionRoutesFromLegacy } from '../suite/pet-action-routes';
import { arePetRecommendationsDismissed } from './pet-preferences-suite-library';
import { exportPetSuitePackageById, importPetSuitePackage } from './pet-preferences-suite-package';
import { getActiveSuite, setActiveSuiteInPreferences } from './pet-preferences-service-state';
import { resolveSuiteIdleMotionStyle } from './pet-builtin-idle-motion';

let operationCounter = 0;

function createOperationIds(): () => string {
  return () => {
    operationCounter += 1;
    return `operations-op-${operationCounter}`;
  };
}

async function createMountedOperations(active: 'builtin' | 'user' = 'builtin'): Promise<{
  repository: ReturnType<typeof createFakePreferencesRepository>;
  operations: PetPreferencesOperations;
  service: ReturnType<typeof createPetPreferencesRepositoryService>;
}> {
  const repository = createFakePreferencesRepository();
  if (active === 'user') {
    await repository.initializeDefault();
    const envelope = repository.readDecodedEnvelope()!;
    envelope.preferences = createEditablePetPreferences({ galleryItems: [] });
    repository.writeCanonicalRaw(encodePreferencesEnvelope(envelope));
  }
  const service = createPetPreferencesRepositoryService({
    repository,
    createOperationId: createOperationIds(),
  });
  const mount = await service.mount();
  expect(mount.status).toBe('ready');

  return { repository, operations: createPetPreferencesOperations(service), service };
}

function addSecondSuite(preferences: PetPreferences): PetPreferences {
  const template = preferences.suiteLibrary.suites.find(suite => suite.id === preferences.suiteLibrary.activeSuiteId)!;
  const suite: PetSuite = {
    ...template,
    provenance: { type: 'user' },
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

function createAvatarFixtures(nonce: string) {
  const avatarAssetId = `user:upload/avatar-${nonce}`;
  const sourceAssetId = `user:upload/avatar-source-${nonce}`;

  return {
    avatarAssetId,
    sourceAssetId,
    avatar: {
      schemaVersion: 1 as const,
      assetRef: { type: 'user' as const, assetId: avatarAssetId },
      source: {
        assetRef: { type: 'user' as const, assetId: sourceAssetId },
        crop: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 },
      },
    },
    galleryItems: [
      {
        id: avatarAssetId,
        assetRef: { type: 'user' as const, assetId: avatarAssetId },
        assetId: avatarAssetId,
        name: 'Avatar',
        originalImageName: 'avatar.png',
        userImageName: '',
        src: `/assets/${nonce}.webp`,
      },
      {
        id: sourceAssetId,
        assetRef: { type: 'user' as const, assetId: sourceAssetId },
        assetId: sourceAssetId,
        name: 'Avatar source',
        originalImageName: 'avatar-source.png',
        userImageName: '',
        src: `/assets/${nonce}-source.webp`,
      },
    ],
  };
}

describe('createPetPreferencesOperations', () => {
  it('rejects bundled pet edits before any commit, handoff or revision change', async () => {
    const { service, repository } = await createMountedOperations();
    const begin = vi.fn();
    const operations = createPetPreferencesOperations(service, {
      suiteHandoff: { begin, listActiveRequestIds: vi.fn(), stopRequest: vi.fn(), end: vi.fn() },
    });
    const commit = vi.spyOn(repository, 'commit');
    const before = service.getSnapshot()!;
    const suite = before.suiteLibrary.suites[0];
    const id = suite.id;
    const { avatar, galleryItems } = createAvatarFixtures('blocked');
    const replacement = { ...suite, id: 'replacement', name: '替换' };
    const writes = [
      operations.renameActiveSuite('改名'),
      operations.duplicateActiveSuite('复制'),
      operations.deleteSuite(id),
      operations.setActiveSuiteAvatar(avatar, galleryItems),
      operations.setActiveSuitePersona({ ...suite.aiPersona!, identity: { ...suite.aiPersona!.identity, name: '改名' } }),
      operations.setActiveSuiteChatStage({ schemaVersion: 1, scaleMultiplier: 1.2, offsetX: 0, offsetY: 0 }),
      operations.setAppearanceSource('idle', '/other.webp'),
      operations.resetAppearanceSource('idle'),
      operations.setSchedulerConfig(DEFAULT_PET_SCHEDULER_CONFIG),
      operations.deleteCreatedActionGroup('xiaoz-butterfly'),
      operations.resetActionEditorActionGroupSetting('idle'),
      operations.setGalleryItems(galleryItems),
      operations.appendSuiteGalleryItems(id, galleryItems),
      operations.prependSuiteGalleryItems(id, galleryItems),
      operations.deleteSuiteGalleryItems(id, [suite.galleryItems[0].id]),
      operations.setGalleryItemUserImageName(suite.galleryItems[0].id, '改名'),
      operations.setGallerySystemItemName(suite.galleryItems[0].id, '改名'),
      operations.resetSurfaceEditablePreferences(),
      operations.appendImportedSuite(suite),
      operations.appendImportedSuite(replacement, { suiteId: id }),
      operations.replaceSuitePackage(id, replacement, { kind: 'suite-package-upgrade', expectedRevision: 0, operationId: 'upgrade' }),
      operations.replaceSuitePackage(id, replacement, { kind: 'suite-package-restore', expectedRevision: 0, operationId: 'restore' }),
      operations.replacePreferences({ ...before, suiteLibrary: { activeSuiteId: id, suites: [] } }, { expectedRevision: 0 }),
      operations.replacePreferences({ ...before, suiteLibrary: { activeSuiteId: id, suites: [suite, suite] } }, { expectedRevision: 0 }),
      operations.submitPlan({ kind: 'app-field', targetSuiteId: ' default-suite ', fingerprintSource: 'edit', recompute: vi.fn() }),
      operations.submitPlan({
        kind: 'app-field', fingerprintSource: 'edit', recompute(current) {
          current.suiteLibrary.suites[0].name = '改名';
          return current;
        },
      }),
      service.submit({ kind: 'app-field', fingerprintSource: 'edit', recompute: current => ({ ...current, galleryItems: [] }) }),
    ];
    for (const result of await Promise.all(writes)) {
      expect(result).toMatchObject({ status: 'conflict', reason: 'suite-protected' });
    }
    expect(begin).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
    expect(service.getSnapshot()).toEqual(before);
    expect(repository.readDecodedEnvelope()?.revision).toBe(0);
  });

  it('blocks forged active projections and returns to the bundled pet when deleting the final user pet', async () => {
    const { service, operations, repository } = await createMountedOperations('user');
    const before = service.getSnapshot()!;
    const builtin = before.suiteLibrary.suites[0];
    const result = await service.submit({
      kind: 'app-field', fingerprintSource: 'switch',
      recompute: current => ({ ...setActiveSuiteInPreferences(current, builtin.id), appearanceSources: { idle: 'forged' } }),
    });
    expect(result).toMatchObject({ status: 'conflict', reason: 'suite-protected' });
    expect(service.getSnapshot()).toEqual(before);
    expect(repository.readDecodedEnvelope()?.revision).toBe(0);
    expect((await operations.deleteSuite(before.suiteLibrary.activeSuiteId)).status).toBe('committed');
    expect(service.getSnapshot()!.suiteLibrary).toMatchObject({
      activeSuiteId: builtin.id, suites: [{ id: builtin.id, provenance: { type: 'builtin' } }],
    });
  });

  it('persists chat stage only on the captured suite and clears it without changing desktop scale', async () => {
    const { repository, operations, service } = await createMountedOperations('user');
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

  it('keeps the bundled pet idle motion choice in the profile instead of its read-only record', async () => {
    const { repository, operations, service } = await createMountedOperations('builtin');
    const before = service.getSnapshot()!;
    const builtin = before.suiteLibrary.suites[0];
    expect(builtin.idleMotionStyle).toBe('vertical');
    expect(before).not.toHaveProperty('builtinIdleMotionOverride');
    expect(resolveSuiteIdleMotionStyle(builtin, before)).toBe('vertical');

    // Choosing the official default is a no-op: the profile keeps following the record.
    expect((await operations.setSuiteIdleMotionStyle(builtin.id, 'vertical')).status).toBe('unchanged');
    expect((await operations.setSuiteIdleMotionStyle(builtin.id, 'sway')).status).toBe('committed');

    const after = service.getSnapshot()!;
    expect(after.builtinIdleMotionOverride).toBe('sway');
    // Only the profile-level choice changed; the record is untouched apart from the
    // legacy restConfig that every first save strips from stored suites.
    const { restConfig: _beforeLegacy, ...recordBefore } = builtin;
    const { restConfig: _afterLegacy, ...recordAfter } = after.suiteLibrary.suites[0];
    expect(recordAfter).toEqual(recordBefore);
    expect(resolveSuiteIdleMotionStyle(after.suiteLibrary.suites[0], after)).toBe('sway');

    const reloaded = createPetPreferencesRepositoryService({ repository });
    await reloaded.mount();
    expect(reloaded.getSnapshot()!.builtinIdleMotionOverride).toBe('sway');
    expect(reloaded.getSnapshot()!.suiteLibrary.suites.find((suite) => suite.id === builtin.id)?.idleMotionStyle).toBe('vertical');
    reloaded.unmount();

    expect((await operations.setSuiteIdleMotionStyle(builtin.id, 'vertical')).status).toBe('committed');
    expect(service.getSnapshot()!.builtinIdleMotionOverride).toBe('vertical');
    expect(service.getSnapshot()!.suiteLibrary.suites[0]).toEqual(recordAfter);
    service.unmount();
  });

  it('persists idle motion on the specified suite across switching, reloading and copying', async () => {
    const { repository, operations, service } = await createMountedOperations('user');
    const suiteId = service.getSnapshot()!.suiteLibrary.activeSuiteId;
    await operations.submitPlan({ kind: 'library-restore', fingerprintSource: 'seed-idle-motion', recompute: addSecondSuite });
    await operations.setActiveSuiteId('second-suite');

    expect((await operations.setSuiteIdleMotionStyle(suiteId, 'vertical')).status).toBe('committed');
    expect((await operations.setSuiteIdleMotionStyle(suiteId, 'vertical')).status).toBe('unchanged');
    const stored = repository.readDecodedEnvelope()!.preferences;
    expect(stored).not.toHaveProperty('idleMotionStyle');
    expect(stored.suiteLibrary.activeSuiteId).toBe('second-suite');
    expect(stored.suiteLibrary.suites.find((suite) => suite.id === 'second-suite')?.idleMotionStyle).toBeUndefined();

    const reloaded = createPetPreferencesRepositoryService({ repository });
    await reloaded.mount();
    expect(reloaded.getSnapshot()!.suiteLibrary.suites.find((suite) => suite.id === suiteId)?.idleMotionStyle).toBe('vertical');
    reloaded.unmount();

    await operations.setActiveSuiteId(suiteId);
    const copy = await operations.duplicateActiveSuite('复制静息设置');
    expect(copy.status).toBe('committed');
    const copied = service.getSnapshot()!.suiteLibrary;
    expect(copied.suites.find((suite) => suite.id === copied.activeSuiteId)?.idleMotionStyle).toBe('vertical');
    expect((await operations.setSuiteIdleMotionStyle(suiteId, 'sway')).status).toBe('committed');
    const switched = repository.readDecodedEnvelope()!.preferences.suiteLibrary;
    expect(switched.suites.find((suite) => suite.id === suiteId)?.idleMotionStyle).toBe('sway');
    expect(switched.suites.find((suite) => suite.id === copied.activeSuiteId)?.idleMotionStyle).toBe('vertical');
    service.unmount();
  });

  it('stores an explicit sway choice on a suite that never had the field', async () => {
    const { repository, operations, service } = await createMountedOperations('user');
    const suiteId = service.getSnapshot()!.suiteLibrary.activeSuiteId;
    expect(service.getSnapshot()!.suiteLibrary.suites.find((suite) => suite.id === suiteId)).not.toHaveProperty('idleMotionStyle');
    expect(resolveSuiteIdleMotionStyle(getActiveSuite(service.getSnapshot()!), service.getSnapshot()!)).toBe('sway');

    // The suite already plays sway, but picking sway there is still a new explicit choice.
    expect((await operations.setSuiteIdleMotionStyle(suiteId, 'sway')).status).toBe('committed');
    expect((await operations.setSuiteIdleMotionStyle(suiteId, 'sway')).status).toBe('unchanged');
    expect(repository.readDecodedEnvelope()!.preferences.suiteLibrary.suites.find((suite) => suite.id === suiteId)?.idleMotionStyle).toBe('sway');

    const reloaded = createPetPreferencesRepositoryService({ repository });
    await reloaded.mount();
    const reloadedSnapshot = reloaded.getSnapshot()!;
    expect(reloadedSnapshot.suiteLibrary.suites.find((suite) => suite.id === suiteId)?.idleMotionStyle).toBe('sway');
    expect(resolveSuiteIdleMotionStyle(getActiveSuite(reloadedSnapshot), reloadedSnapshot)).toBe('sway');
    reloaded.unmount();

    const copy = await operations.duplicateActiveSuite('复制轻摆');
    expect(copy.status).toBe('committed');
    const copied = service.getSnapshot()!.suiteLibrary;
    expect(copied.suites.find((suite) => suite.id === copied.activeSuiteId)?.idleMotionStyle).toBe('sway');
    expect(copied.suites.find((suite) => suite.id === suiteId)?.idleMotionStyle).toBe('sway');

    expect((await operations.setSuiteIdleMotionStyle(suiteId, 'vertical')).status).toBe('committed');
    expect((await operations.setSuiteIdleMotionStyle(suiteId, 'sway')).status).toBe('committed');
    expect((await operations.setSuiteIdleMotionStyle(suiteId, 'sway')).status).toBe('unchanged');
    const switched = service.getSnapshot()!.suiteLibrary;
    expect(switched.suites.find((suite) => suite.id === suiteId)?.idleMotionStyle).toBe('sway');
    expect(switched.suites.find((suite) => suite.id === copied.activeSuiteId)?.idleMotionStyle).toBe('sway');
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

  it('sets the theme preference as an app-field mutation and keeps suite data intact', async () => {
    const { repository, operations, service } = await createMountedOperations('user');
    await operations.submitPlan({
      kind: 'library-restore',
      fingerprintSource: 'seed-second-suite',
      recompute: (current) => addSecondSuite(current),
    });
    await operations.renameActiveSuite('改名套组');
    const renamedSuiteId = service.getSnapshot()!.suiteLibrary.activeSuiteId;

    const outcome = await operations.setThemePreference('dark');

    expect(outcome.status).toBe('committed');
    if (outcome.status !== 'committed') return;
    expect(outcome.snapshot.themePreference).toBe('dark');
    expect(service.getSnapshot()!.themePreference).toBe('dark');

    const stored = repository.readDecodedEnvelope()!.preferences;
    expect(stored.themePreference).toBe('dark');
    // App-scoped only: the theme stays out of suite and local app state.
    for (const suite of stored.suiteLibrary.suites) {
      expect(suite).not.toHaveProperty('themePreference');
    }
    expect(stored.localAppState).not.toHaveProperty('themePreference');
    // Suite-authored data survives the app-field commit.
    expect(
      stored.suiteLibrary.suites.find((suite) => suite.id === renamedSuiteId)?.name,
    ).toBe('改名套组');

    // Suite switching is orthogonal to the app-scoped theme.
    const switched = await operations.setActiveSuiteId('second-suite');
    expect(switched.status).toBe('committed');
    if (switched.status !== 'committed') return;
    expect(switched.snapshot.themePreference).toBe('dark');
    expect(repository.readDecodedEnvelope()!.preferences.themePreference).toBe('dark');
  });

  it('reports unchanged when the theme preference already matches the stored value', async () => {
    const { repository, operations } = await createMountedOperations();

    const outcome = await operations.setThemePreference('light');

    expect(outcome.status).toBe('unchanged');
    if (outcome.status !== 'unchanged') return;
    expect(outcome.snapshot.themePreference).toBe('light');
    expect(repository.readDecodedEnvelope()?.revision).toBe(0);
  });

  it('persists the reply bubble duration as an app preference across suite switches', async () => {
    const { repository, operations, service } = await createMountedOperations();
    await operations.submitPlan({
      kind: 'library-restore',
      fingerprintSource: 'seed-reply-duration-suite',
      recompute: addSecondSuite,
    });

    const outcome = await operations.setReplyBubbleDurationSeconds(12);

    expect(outcome.status).toBe('committed');
    expect(service.getSnapshot()!.replyBubbleDurationSeconds).toBe(12);
    expect(repository.readDecodedEnvelope()!.preferences.replyBubbleDurationSeconds).toBe(12);
    expect(repository.readDecodedEnvelope()!.preferences.suiteLibrary.suites[0]).not.toHaveProperty('replyBubbleDurationSeconds');

    const switched = await operations.setActiveSuiteId('second-suite');
    expect(switched.status).toBe('committed');
    expect(service.getSnapshot()!.replyBubbleDurationSeconds).toBe(12);
    service.unmount();
  });

  it('keeps the last committed theme preference when the commit fails', async () => {
    const { repository, operations, service } = await createMountedOperations();
    await operations.setThemePreference('dark');

    repository.setNextCommitFault('storage-failure');
    const outcome = await operations.setThemePreference('light');

    expect(outcome.status).toBe('storage-failure');
    if (outcome.status !== 'storage-failure') return;
    expect(outcome.snapshot.themePreference).toBe('dark');
    expect(service.getSnapshot()!.themePreference).toBe('dark');
    expect(repository.readDecodedEnvelope()!.preferences.themePreference).toBe('dark');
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
      recompute: () => addSecondSuite(createEditablePetPreferences()),
    });
    expect(seeded.status).toBe('committed');

    const operations = createPetPreferencesOperations(service);
    const outcome = await operations.renameActiveSuite('新名字');

    expect(outcome.status).toBe('committed');
    if (outcome.status !== 'committed') return;

    const activeId = outcome.snapshot.suiteLibrary.activeSuiteId;
    const active = outcome.snapshot.suiteLibrary.suites.find((suite) => suite.id === activeId)!;
    const other = outcome.snapshot.suiteLibrary.suites.find((suite) => suite.id === 'second-suite')!;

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
    const base = service.readSnapshot()!;
    const replacement: PetPreferences = {
      ...base.preferences,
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

    const outcome = await operations.replacePreferences(replacement, { expectedRevision: base.revision });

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

  it('persists global activity and shortcut settings without changing any suite scheduler config', async () => {
    const { operations, service, repository } = await createMountedOperations();
    const firstSuite = service.getSnapshot()!.suiteLibrary.suites[0];
    await operations.setSchedulerConfig({ freeActivityDelayMs: 31_000, freeActivityDelayJitterMs: 2_000 });
    await operations.submitPlan({
      kind: 'library-restore',
      fingerprintSource: 'seed-global-activity-suite',
      recompute: (current) => ({
        ...addSecondSuite(current),
        suiteLibrary: {
          ...addSecondSuite(current).suiteLibrary,
          suites: addSecondSuite(current).suiteLibrary.suites.map((suite) => suite.id === 'second-suite'
            ? { ...suite, schedulerConfig: { freeActivityDelayMs: 42_000, freeActivityDelayJitterMs: 5_000 } }
            : suite),
        },
      }),
    });

    const firstBefore = service.getSnapshot()!.suiteLibrary.suites.find((suite) => suite.id === firstSuite.id)!.schedulerConfig;
    const secondBefore = service.getSnapshot()!.suiteLibrary.suites.find((suite) => suite.id === 'second-suite')!.schedulerConfig;
    await operations.setFreeActivityIntervalSeconds(24);
    await operations.setGlobalShortcuts({ quickInput: 'Ctrl+Alt+I', togglePet: 'Ctrl+Alt+P' });

    expect(service.getSnapshot()!.freeActivityIntervalSeconds).toBe(24);
    expect(service.getSnapshot()!.globalShortcuts).toEqual({ quickInput: 'Ctrl+Alt+I', togglePet: 'Ctrl+Alt+P' });
    expect(service.getSnapshot()!.suiteLibrary.suites.find((suite) => suite.id === firstSuite.id)!.schedulerConfig).toEqual(firstBefore);
    expect(service.getSnapshot()!.suiteLibrary.suites.find((suite) => suite.id === 'second-suite')!.schedulerConfig).toEqual(secondBefore);
    const stored = repository.readDecodedEnvelope()!.preferences;
    expect(stored).toHaveProperty('freeActivityIntervalSeconds', 24);
    expect(stored).toHaveProperty('globalShortcuts', { quickInput: 'Ctrl+Alt+I', togglePet: 'Ctrl+Alt+P' });

    await operations.setActiveSuiteId('second-suite');
    expect(service.getSnapshot()!.freeActivityIntervalSeconds).toBe(24);
    expect(service.getSnapshot()!.schedulerConfig).toEqual({ freeActivityDelayMs: 42_000, freeActivityDelayJitterMs: 5_000 });
  });

  it('prepends gallery items in batch order without switching the active suite', async () => {
    const { operations, service } = await createMountedOperations();
    await operations.submitPlan({
      kind: 'library-restore',
      fingerprintSource: 'seed-second-suite-for-prepend',
      recompute: (current) => addSecondSuite(current),
    });

    const targetSuiteId = 'second-suite';
    await operations.appendSuiteGalleryItems(targetSuiteId, [{
      id: 'existing-gallery-item',
      name: 'existing',
      originalImageName: 'existing.png',
      userImageName: '',
      src: 'asset://local/uploads/existing.png',
      suiteId: targetSuiteId,
    }]);

    const outcome = await operations.prependSuiteGalleryItems(targetSuiteId, [
      {
        id: 'first-new-gallery-item',
        name: 'first-new',
        originalImageName: 'first-new.png',
        userImageName: '',
        src: 'asset://local/uploads/first-new.png',
        suiteId: targetSuiteId,
      },
      {
        id: 'second-new-gallery-item',
        name: 'second-new',
        originalImageName: 'second-new.png',
        userImageName: '',
        src: 'asset://local/uploads/second-new.png',
        suiteId: targetSuiteId,
      },
      {
        id: 'first-new-gallery-item',
        name: 'duplicate-first-new',
        originalImageName: 'duplicate-first-new.png',
        userImageName: '',
        src: 'asset://local/uploads/duplicate-first-new.png',
        suiteId: targetSuiteId,
      },
    ]);

    expect(outcome.status).toBe('committed');
    if (outcome.status !== 'committed') return;
    expect(outcome.snapshot.suiteLibrary.activeSuiteId).not.toBe(targetSuiteId);
    expect(outcome.snapshot.suiteLibrary.suites.find((suite) => suite.id === targetSuiteId)
      ?.galleryItems.map((item) => item.id)).toEqual([
      'first-new-gallery-item',
      'second-new-gallery-item',
      'existing-gallery-item',
    ]);
    expect(outcome.snapshot.galleryItems.map((item) => item.id)).not.toContain('first-new-gallery-item');
    expect(service.getSnapshot()?.suiteLibrary.suites.find((suite) => suite.id === targetSuiteId)
      ?.galleryItems.map((item) => item.id)).toEqual([
      'first-new-gallery-item',
      'second-new-gallery-item',
      'existing-gallery-item',
    ]);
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

  it('deletes a deduplicated batch with reliable removed, locked, and missing counts', async () => {
    const { operations, service } = await createMountedOperations('user');
    const suiteId = service.getSnapshot()!.suiteLibrary.activeSuiteId;
    const item = (id: string, src = `/${id}.webp`) => ({
      id,
      name: id,
      originalImageName: `${id}.webp`,
      userImageName: '',
      src,
      assetId: `user:gallery/${id}`,
      suiteId,
    });

    await operations.appendSuiteGalleryItems(suiteId, [item('free'), item('locked')]);
    await operations.setAppearanceSource('idle', '/locked.webp');

    const outcome = await operations.deleteSuiteGalleryItems(suiteId, [
      'free',
      'free',
      'locked',
      'missing',
    ]);

    expect(outcome.status).toBe('committed');
    if (outcome.status !== 'committed') return;
    expect(outcome.summary).toEqual({
      requestedCount: 3,
      removedCount: 1,
      lockedCount: 1,
      missingCount: 1,
    });
    expect(
      outcome.snapshot.suiteLibrary.suites
        .find((suite) => suite.id === suiteId)
        ?.galleryItems.some((galleryItem) => galleryItem.id === 'free'),
    ).toBe(false);
    expect(
      outcome.snapshot.suiteLibrary.suites
        .find((suite) => suite.id === suiteId)
        ?.galleryItems.some((galleryItem) => galleryItem.id === 'locked'),
    ).toBe(true);
  });

  it('locks a target item referenced by another suite and binds deletion to the target suite', async () => {
    const { operations, service } = await createMountedOperations('user');
    const firstSuiteId = service.getSnapshot()!.suiteLibrary.activeSuiteId;
    await operations.appendSuiteGalleryItems(firstSuiteId, [{
      id: 'shared-item',
      name: 'shared-item',
      originalImageName: 'shared-item.webp',
      userImageName: '',
      src: '/shared.webp',
      assetId: 'user:gallery/shared',
      suiteId: firstSuiteId,
    }]);
    await operations.submitPlan({
      kind: 'library-restore',
      fingerprintSource: 'add-second-suite-for-gallery-batch',
      recompute: addSecondSuite,
    });
    await operations.setActiveSuiteId('second-suite');
    await operations.setAppearanceSource('idle', '/shared.webp');

    const outcome = await operations.deleteSuiteGalleryItems(firstSuiteId, ['shared-item']);

    expect(outcome.status).toBe('unchanged');
    if (outcome.status !== 'unchanged') return;
    expect(outcome.summary).toEqual({
      requestedCount: 1,
      removedCount: 0,
      lockedCount: 1,
      missingCount: 0,
    });
    expect(
      outcome.snapshot.suiteLibrary.suites
        .find((suite) => suite.id === firstSuiteId)
        ?.galleryItems.map((galleryItem) => galleryItem.id),
    ).toContain('shared-item');
  });

  it('returns a target-suite conflict and preserves the request when the suite is removed', async () => {
    const { operations, service } = await createMountedOperations('user');
    const targetSuiteId = service.getSnapshot()!.suiteLibrary.activeSuiteId;
    await operations.submitPlan({
      kind: 'library-restore',
      fingerprintSource: 'add-second-suite-for-removal-conflict',
      recompute: addSecondSuite,
    });

    const envelope = service.getSnapshot()!;
    await operations.deleteSuite(targetSuiteId);
    const outcome = await operations.deleteSuiteGalleryItems(targetSuiteId, ['item']);

    expect(outcome.status).toBe('conflict');
    if (outcome.status === 'conflict') {
      expect(outcome.reason).toBe('target-suite-missing');
      expect(outcome.snapshot.suiteLibrary.suites.some((suite) => suite.id === envelope.suiteLibrary.activeSuiteId)).toBe(false);
    }
  });

  it('does not report a batch as committed when storage fails', async () => {
    const { operations, repository, service } = await createMountedOperations('user');
    const suiteId = service.getSnapshot()!.suiteLibrary.activeSuiteId;
    await operations.appendSuiteGalleryItems(suiteId, [{
      id: 'storage-failure-item',
      name: 'storage-failure-item',
      originalImageName: 'storage-failure-item.webp',
      userImageName: '',
      src: '/storage-failure.webp',
      assetId: 'user:gallery/storage-failure',
      suiteId,
    }]);
    repository.setNextCommitFault('storage-failure');

    const outcome = await operations.deleteSuiteGalleryItems(suiteId, ['storage-failure-item']);

    expect(outcome.status).toBe('storage-failure');
    expect(service.getSnapshot()!.suiteLibrary.suites
      .find((suite) => suite.id === suiteId)
      ?.galleryItems.some((galleryItem) => galleryItem.id === 'storage-failure-item')).toBe(true);
  });

  it('performs one repository submission for the batch and does not delete system items', async () => {
    const { operations, repository, service } = await createMountedOperations('user');
    const suiteId = service.getSnapshot()!.suiteLibrary.activeSuiteId;
    await operations.appendSuiteGalleryItems(suiteId, ['one', 'two'].map((id) => ({
      id,
      name: id,
      originalImageName: `${id}.webp`,
      userImageName: '',
      src: `/${id}.webp`,
      assetId: `user:gallery/${id}`,
      suiteId,
    })));
    const systemItemId = 'unreferenced-system-item';
    await operations.appendSuiteGalleryItems(suiteId, [{
      id: systemItemId,
      name: systemItemId,
      originalImageName: 'system.webp',
      userImageName: '',
      src: '/system.webp',
      assetId: 'system:bundled/test-system-item',
      suiteId,
    }]);
    const commitSpy = vi.spyOn(repository, 'commit');

    const outcome = await operations.deleteSuiteGalleryItems(suiteId, ['one', 'two', systemItemId]);

    expect(commitSpy).toHaveBeenCalledTimes(1);
    expect(outcome.status).toBe('committed');
    if (outcome.status !== 'committed') return;
    expect(outcome.summary).toEqual({
      requestedCount: 3,
      removedCount: 2,
      lockedCount: 1,
      missingCount: 0,
    });
    expect(outcome.snapshot.suiteLibrary.suites
      .find((suite) => suite.id === suiteId)
      ?.galleryItems.some((item) => item.id === systemItemId)).toBe(true);
  });

  it('rechecks all-suite references after a CAS retry and keeps the original target suite', async () => {
    const { operations, repository, service } = await createMountedOperations('user');
    const targetSuiteId = service.getSnapshot()!.suiteLibrary.activeSuiteId;
    await operations.appendSuiteGalleryItems(targetSuiteId, ['newly-used', 'still-free'].map((id) => ({
      id,
      name: id,
      originalImageName: `${id}.webp`,
      userImageName: '',
      src: `/${id}.webp`,
      assetId: `user:gallery/${id}`,
      suiteId: targetSuiteId,
    })));
    await operations.submitPlan({
      kind: 'library-restore',
      fingerprintSource: 'seed-second-suite-for-gallery-conflict',
      recompute: addSecondSuite,
    });
    const envelope = repository.readDecodedEnvelope()!;
    const switched = setActiveSuiteInPreferences(envelope.preferences, 'second-suite');
    const concurrent = {
      ...switched,
      appearanceSources: { ...switched.appearanceSources, idle: '/newly-used.webp' },
      suiteLibrary: {
        ...switched.suiteLibrary,
        suites: switched.suiteLibrary.suites.map((suite) => suite.id === 'second-suite'
          ? { ...suite, appearanceSources: { ...suite.appearanceSources, idle: '/newly-used.webp' } }
          : suite),
      },
    };
    repository.writeCanonicalRaw(encodePreferencesEnvelope({
      ...envelope,
      revision: envelope.revision + 1,
      revisionWatermark: envelope.revision + 1,
      updatedAt: '2026-10-11T00:00:01Z',
      preferences: concurrent,
    }));
    const commitSpy = vi.spyOn(repository, 'commit');

    const outcome = await operations.deleteSuiteGalleryItems(targetSuiteId, ['newly-used', 'still-free']);

    expect(commitSpy).toHaveBeenCalledTimes(2);
    expect(outcome.status).toBe('committed');
    if (outcome.status !== 'committed') return;
    expect(outcome.snapshot.suiteLibrary.activeSuiteId).toBe('second-suite');
    expect(outcome.summary).toEqual({
      requestedCount: 2,
      removedCount: 1,
      lockedCount: 1,
      missingCount: 0,
    });
    expect(outcome.snapshot.suiteLibrary.suites
      .find((suite) => suite.id === targetSuiteId)
      ?.galleryItems.map((item) => item.id)).toContain('newly-used');
    expect(outcome.snapshot.suiteLibrary.suites
      .find((suite) => suite.id === targetSuiteId)
      ?.galleryItems.map((item) => item.id)).not.toContain('still-free');
  });

  it('reports unchanged with zero deletions for an empty or missing-only batch', async () => {
    const { operations, repository, service } = await createMountedOperations('user');
    const suiteId = service.getSnapshot()!.suiteLibrary.activeSuiteId;
    const commitSpy = vi.spyOn(repository, 'commit');

    const empty = await operations.deleteSuiteGalleryItems(suiteId, []);
    const missing = await operations.deleteSuiteGalleryItems(suiteId, ['gone', 'gone']);

    expect(empty.status).toBe('unchanged');
    if (empty.status === 'unchanged') {
      expect(empty.summary).toEqual({ requestedCount: 0, removedCount: 0, lockedCount: 0, missingCount: 0 });
    }
    expect(missing.status).toBe('unchanged');
    if (missing.status === 'unchanged') {
      expect(missing.summary).toEqual({ requestedCount: 1, removedCount: 0, lockedCount: 0, missingCount: 1 });
    }
    expect(commitSpy).not.toHaveBeenCalled();
  });

  it('persists manual dismissal across restarts and ignores a failed dismissal', async () => {
    const { operations, service, repository } = await createMountedOperations();
    expect(arePetRecommendationsDismissed(service.getSnapshot()!)).toBe(false);
    repository.setNextCommitFault('storage-failure');
    expect((await operations.dismissPetRecommendations()).status).toBe('storage-failure');
    expect(arePetRecommendationsDismissed(service.getSnapshot()!)).toBe(false);
    expect((await operations.dismissPetRecommendations()).status).toBe('committed');
    expect((await operations.dismissPetRecommendations()).status).toBe('unchanged');
    await operations.setThemePreference('dark');
    service.unmount();
    await service.mount();
    expect(arePetRecommendationsDismissed(service.getSnapshot()!)).toBe(true);
    expect(service.getSnapshot()!.suiteLibrary.suites).toHaveLength(1);
  });

  it('retires recommendations on the third pet even if acquired out of the console and later deleted', async () => {
    const { operations, service, repository } = await createMountedOperations('user');
    const two = service.getSnapshot()!;
    expect(arePetRecommendationsDismissed(two)).toBe(false);
    await operations.appendImportedSuite(two.suiteLibrary.suites[1], { suiteId: 'third' });
    expect(repository.readDecodedEnvelope()!.preferences.petRecommendationsDismissed).toBe(true);
    await operations.deleteSuite('third');
    expect(repository.readDecodedEnvelope()!.preferences.petRecommendationsDismissed).toBe(true);
    expect(service.getSnapshot()!.suiteLibrary.suites).toHaveLength(2);
  });

  it('remembers a legacy profile with three pets when its first mutation removes the active one', async () => {
    const { operations, service, repository } = await createMountedOperations('user');
    const legacy = repository.readDecodedEnvelope()!;
    const first = legacy.preferences.suiteLibrary.suites[1];
    legacy.preferences.suiteLibrary.suites.push({ ...first, id: 'b' });
    repository.writeCanonicalRaw(JSON.stringify(legacy));
    service.unmount();
    await service.mount();
    expect(arePetRecommendationsDismissed(service.getSnapshot()!)).toBe(true);
    await operations.deleteSuite(first.id);
    expect(service.getSnapshot()!.suiteLibrary.suites).toHaveLength(2);
    expect(repository.readDecodedEnvelope()!.preferences.petRecommendationsDismissed).toBe(true);
  });

  it('keeps archive digests local to actual imports, excluding duplicates and portable data', async () => {
    const { operations, service } = await createMountedOperations();
    const digest = 'a'.repeat(64);
    const first = service.getSnapshot()!.suiteLibrary.suites[0];
    const imported = { ...first, id: 'official', provenance: { type: 'imported' as const }, importedPackageSha256: digest };
    await operations.appendImportedSuite(imported);
    await operations.setActiveSuiteId('official');
    await operations.renameActiveSuite('renamed');
    await operations.dismissPetRecommendations();
    const current = service.getSnapshot()!;
    expect(current.suiteLibrary.suites[1].importedPackageSha256).toBe(digest);
    const exported = exportPetSuitePackageById(current, 'official')!;
    expect(JSON.stringify(exported)).not.toMatch(/importedPackageSha256|petRecommendationsDismissed/);
    const spoofed = importPetSuitePackage(current, { ...exported, suite: { ...exported.suite, importedPackageSha256: digest } });
    expect(spoofed!.suiteLibrary.suites[2].importedPackageSha256).toBeUndefined();
    await operations.duplicateActiveSuite('copy');
    expect(service.getSnapshot()!.suiteLibrary.suites[2].importedPackageSha256).toBeUndefined();
  });

  it('assigns a fresh suite id when an imported suite id collides', async () => {
    const { operations, service } = await createMountedOperations('user');
    const existing = service.getSnapshot()!.suiteLibrary.suites[1];

    const outcome = await operations.appendImportedSuite({
      ...existing,
      name: '同名导入',
      galleryItems: [],
    });

    expect(outcome.status).toBe('committed');
    if (outcome.status !== 'committed') return;

    const ids = outcome.snapshot.suiteLibrary.suites.map((suite) => suite.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(3);
  });

  it('forwards an imported suite operation id to the repository commit', async () => {
    const { operations, service, repository } = await createMountedOperations();
    const commitSpy = vi.spyOn(repository, 'commit');
    const suite = service.getSnapshot()!.suiteLibrary.suites[0];

    const outcome = await operations.appendImportedSuite(
      { ...suite, id: 'forwarded-suite', name: 'Forwarded operation', galleryItems: [] },
      { operationId: 'install-forwarded-operation', suiteId: 'forwarded-suite' },
    );

    expect(outcome.status).toBe('committed');
    expect(commitSpy).toHaveBeenCalledWith(expect.objectContaining({
      operationId: 'install-forwarded-operation',
    }));
  });

  it('persists the complete active package and swaps the single recovery slot on restore', async () => {
    const { operations, service, repository } = await createMountedOperations('user');
    const oldAvatar = createAvatarFixtures('before-package-upgrade');
    await operations.dismissPetRecommendations();
    await operations.setThemePreference('dark');
    await operations.setActiveSuiteAvatar(oldAvatar.avatar, oldAvatar.galleryItems);
    const initial = service.getSnapshot()!;
    const target = initial.suiteLibrary.suites[1];
    const [appearance] = createAvatarFixtures('replacement-package').galleryItems;
    const actionGroupsV2 = {
      ...target.actionGroupsV2!,
      groups: target.actionGroupsV2!.groups.map((group) => ({
        ...group,
        display: { ...group.display, name: `Replacement ${group.id}` },
      })),
    };
    const actionRoutes = { ...target.actionRoutes!, routes: [] };
    const upgraded: PetSuite = {
      ...target,
      name: 'Upgraded Pet',
      importedPackageSha256: 'a'.repeat(64),
      provenance: { type: 'imported' },
      idleMotionStyle: 'vertical',
      packageMetadata: { id: 'new-package', name: 'Upgraded Pet', author: 'Author', version: '2.0', description: '' },
      schedulerConfig: { ...DEFAULT_PET_SCHEDULER_CONFIG, freeActivityDelayMs: 31_000 },
      appearanceRefs: { idle: appearance.assetRef },
      appearanceSources: { idle: appearance.src },
      actionGroupsV2,
      actionRoutes,
      avatar: undefined,
      aiPersona: undefined,
      galleryItems: [appearance],
    };

    const first = await operations.replaceSuitePackage(target.id, upgraded, {
      operationId: 'upgrade-operation-1',
      expectedRevision: service.getRevision()!,
      kind: 'suite-package-upgrade',
    });
    expect(first.status).toBe('committed');
    if (first.status !== 'committed') return;
    expect(first.snapshot.suiteLibrary.activeSuiteId).toBe(initial.suiteLibrary.activeSuiteId);
    expect(first.snapshot.themePreference).toBe('dark');
    const storedUpgrade = repository.readDecodedEnvelope()!.preferences;
    expect(storedUpgrade.suiteLibrary.suites[1]).toMatchObject({
      id: target.id,
      name: 'Upgraded Pet',
      idleMotionStyle: 'vertical',
      packageMetadata: { version: '2.0' },
      schedulerConfig: upgraded.schedulerConfig,
      appearanceSources: upgraded.appearanceSources,
      appearanceRefs: upgraded.appearanceRefs,
      actionGroupsV2: {
        groups: actionGroupsV2.groups.map((group) => ({ id: group.id, display: { name: group.display.name } })),
      },
      actionRoutes,
    });
    expect(storedUpgrade.appearanceRefs).toEqual(upgraded.appearanceRefs);
    expect(storedUpgrade.avatar).toBeUndefined();
    expect(storedUpgrade.aiPersona).toBeUndefined();
    expect(storedUpgrade.suiteLibrary.suites[1].avatar).toBeUndefined();
    expect(storedUpgrade.localAppState.galleryItems).toEqual(storedUpgrade.suiteLibrary.suites[1].galleryItems);
    expect(storedUpgrade.suiteLibrary.suites[1].galleryItems.map((item) => item.id)).toContain(appearance.id);
    expect(storedUpgrade.suiteLibrary.suites[1].galleryItems.map((item) => item.id)).not.toContain(oldAvatar.avatarAssetId);
    expect(storedUpgrade.suiteRecoverySlots[target.id]?.suite).toMatchObject({
      id: target.id, name: target.name, avatar: oldAvatar.avatar,
    });

    const secondReplacement: PetSuite = {
      ...upgraded,
      name: 'Upgraded Pet 3',
      importedPackageSha256: 'b'.repeat(64),
      packageMetadata: { id: 'new-package', name: 'Upgraded Pet 3', author: 'Author', version: '3.0', description: '' },
      schedulerConfig: { ...DEFAULT_PET_SCHEDULER_CONFIG, freeActivityDelayMs: 39_000 },
    };
    const second = await operations.replaceSuitePackage(target.id, secondReplacement, {
      operationId: 'upgrade-operation-2',
      expectedRevision: service.getRevision()!,
      kind: 'suite-package-upgrade',
    });
    expect(second.status).toBe('committed');
    if (second.status !== 'committed') return;
    expect(second.snapshot.suiteRecoverySlots[target.id]?.suite).toMatchObject({ id: target.id, name: 'Upgraded Pet' });

    const restoreTarget = second.snapshot.suiteRecoverySlots[target.id]!.suite;
    const restored = await operations.replaceSuitePackage(target.id, restoreTarget, {
      operationId: 'restore-operation-1',
      expectedRevision: service.getRevision()!,
      kind: 'suite-package-restore',
    });
    expect(restored.status).toBe('committed');
    if (restored.status !== 'committed') return;
    const storedRestore = repository.readDecodedEnvelope()!.preferences;
    expect(storedRestore.petRecommendationsDismissed).toBe(true);
    expect(storedRestore.suiteLibrary.suites[1].importedPackageSha256).toBe('a'.repeat(64));
    expect(storedRestore.suiteRecoverySlots[target.id].suite.importedPackageSha256).toBe('b'.repeat(64));
    expect(storedRestore.suiteLibrary.suites[1]).toMatchObject({
      id: target.id, name: 'Upgraded Pet', idleMotionStyle: 'vertical', schedulerConfig: upgraded.schedulerConfig,
    });
    expect(storedRestore.schedulerConfig).toEqual(upgraded.schedulerConfig);
    expect(storedRestore.suiteRecoverySlots[target.id]?.suite).toMatchObject({
      id: target.id, name: 'Upgraded Pet 3', schedulerConfig: secondReplacement.schedulerConfig,
    });
  });

  it('keeps missing fields empty across a package upgrade and two recovery swaps', async () => {
    const { operations, service, repository } = await createMountedOperations();
    const seed = service.getSnapshot()!.suiteLibrary.suites[0];
    const id = 'legacy-import';
    const older: PetSuite = {
      ...seed, id, name: 'Earlier', provenance: { type: 'imported' },
      avatar: undefined, aiPersona: undefined, knowledgeSkill: undefined, chatStage: undefined, galleryItems: [],
    };
    expect((await operations.appendImportedSuite(older, { suiteId: id })).status).toBe('committed');
    const { avatar, galleryItems } = createAvatarFixtures('newer');
    const newer: PetSuite = {
      ...older, name: 'Newer', ownsIdentity: true, avatar, galleryItems,
      aiPersona: { ...seed.aiPersona!, identity: { name: 'Newer' } },
      knowledgeSkill: { schemaVersion: 1, kind: 'lore', text: 'Only in the newer package' },
      chatStage: { schemaVersion: 1, scaleMultiplier: 1.25, offsetX: 0.1, offsetY: 0.2 },
    };
    for (const step of ['upgrade', 'restore-older', 'restore-newer']) {
      const replacement = step === 'upgrade' ? newer : service.getSnapshot()!.suiteRecoverySlots[id].suite;
      const result = await operations.replaceSuitePackage(id, replacement, {
        operationId: step, expectedRevision: service.getRevision()!,
        kind: step === 'upgrade' ? 'suite-package-upgrade' : 'suite-package-restore',
      });
      expect(result.status).toBe('committed');
      const stored = repository.readDecodedEnvelope()!.preferences;
      const current = stored.suiteLibrary.suites.find(suite => suite.id === id)!;
      const slot = stored.suiteRecoverySlots[id].suite;
      const [previous, latest] = step === 'restore-older' ? [current, slot] : [slot, current];
      expect(previous.name).toBe('Earlier');
      expect(previous.knowledgeSkill).toBeUndefined();
      expect(previous.chatStage).toBeUndefined();
      expect(previous.avatar).toBeUndefined();
      expect(previous.aiPersona).toBeUndefined();
      expect(previous.galleryItems).toEqual([]);
      expect(latest).toMatchObject({
        name: 'Newer', avatar, aiPersona: { identity: { name: 'Newer' } },
        knowledgeSkill: newer.knowledgeSkill, chatStage: newer.chatStage,
      });
      expect(latest.galleryItems.map(item => item.id)).toEqual(galleryItems.map(item => item.id));
    }
    service.unmount();
  });

  it('rejects suite package replacement on a stale revision without changing current or recovery state', async () => {
    const { operations, service } = await createMountedOperations('user');
    const initial = service.getSnapshot()!;
    const target = initial.suiteLibrary.suites[1];
    await operations.setThemePreference('dark');
    const outcome = await operations.replaceSuitePackage(target.id, { ...target, name: 'Stale Update' }, {
      operationId: 'upgrade-stale-revision',
      expectedRevision: 0,
      kind: 'suite-package-upgrade',
    });
    expect(outcome.status).toBe('conflict');
    if (outcome.status === 'conflict') expect(outcome.reason).toBe('revision-conflict');
    expect(service.getSnapshot()?.suiteLibrary.suites[1]?.name).toBe(target.name);
    expect(service.getSnapshot()?.suiteRecoverySlots[target.id]).toBeUndefined();
  });

  it('keeps state unchanged when deleting the last remaining suite', async () => {
    const { operations, repository } = await createMountedOperations();
    const suiteId = operations
      ? repository.readDecodedEnvelope()!.preferences.suiteLibrary.suites[0].id
      : '';

    const outcome = await operations.deleteSuite(suiteId);

    expect(outcome).toMatchObject({ status: 'conflict', reason: 'suite-protected' });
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
      soul: { personality: "温柔" },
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
      soul: { personality: "温柔" },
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

  it('never transfers suite-owned optional projections across active-suite transitions', async () => {
    // 矩阵回归（ZP-2026-0071 / ZP-2026-0079 缺陷类）：源套组携带全部四个
    // 套组自有可选投影并激活；切换 / 新建 / 删除回落三类改变 active 的
    // 提交都不得把源套组的投影写进目标套组或残留顶层。
    const buildFixtures = (sourceSuite: PetSuite) => {
      const actionGroupsV2 = materializePetSuiteActionGroupsV2(
        projectPetSuiteActionGroupsV2({
          provenance: sourceSuite.provenance ?? { type: 'user' },
          appearanceRefs: sourceSuite.appearanceRefs,
          actionEditorActionGroupSettings: sourceSuite.actionEditorActionGroupSettings,
          actionGroups: sourceSuite.actionGroups,
          createdActionGroups: sourceSuite.createdActionGroups,
          actionGroupMaterialPools: sourceSuite.actionGroupMaterialPools,
          removedActionEditorActionGroupIds: sourceSuite.removedActionEditorActionGroupIds,
          triggerBindings: sourceSuite.triggerBindings,
        }),
      );
      // 目标套组是模板默认克隆，sanitize 会为其物化“同源默认”的 v2/routes；
      // 给源套组的投影打上专属标记，才能区分“泄漏”与“默认值恰好相同”。
      actionGroupsV2.groups[0] = {
        ...actionGroupsV2.groups[0],
        display: { ...actionGroupsV2.groups[0].display, name: '源套组专属动作组' },
      };
      const actionRoutes = derivePetActionRoutesFromLegacy({
        actionGroupsV2,
        triggerBindings: sourceSuite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS,
      });
      actionRoutes.routes[0] = {
        ...actionRoutes.routes[0],
        trigger: { ...actionRoutes.routes[0].trigger, eligibilityRef: 'source-only-route' },
      };

      return {
        avatar: { schemaVersion: 1 as const, assetRef: { type: 'system' as const, assetId: 'default-pet/idle' } },
        aiPersona: {
          schemaVersion: 1 as const,
          identity: { name: '源人设' },
          soul: { personality: "源特质" },
          speechStyle: { tone: '源语气' },
        },
        actionGroupsV2,
        actionRoutes,
      } satisfies Pick<PetSuite, 'avatar' | 'aiPersona' | 'actionGroupsV2' | 'actionRoutes'>;
    };

    const seedProjectionSourceSuite = async () => {
      const mounted = await createMountedOperations('user');
      const seeded = await mounted.operations.submitPlan({
        kind: 'library-restore',
        fingerprintSource: 'seed-suite-owned-projection-source',
        recompute: (current) => {
          const sourceSuite = current.suiteLibrary.suites[1];
          const fixtures = buildFixtures(sourceSuite);
          const targetSuite: PetSuite = {
            ...sourceSuite,
            id: 'target-suite',
            name: '目标套组',
            galleryItems: [],
          };
          return {
            ...current,
            ...fixtures,
            suiteLibrary: {
              activeSuiteId: sourceSuite.id,
              suites: [current.suiteLibrary.suites[0], { ...sourceSuite, ...fixtures }, targetSuite],
            },
          };
        },
      });
      expect(seeded.status).toBe('committed');
      return mounted;
    };

    const projectionKeys = ['avatar', 'aiPersona', 'actionGroupsV2', 'actionRoutes'] as const;

    type ProjectionMarkerCheck = (value: unknown) => boolean;

    /** 源套组投影的专属标记：只有真正接收了源套组投影的对象才会命中。 */
    const sourceMarkers: Record<(typeof projectionKeys)[number], ProjectionMarkerCheck> = {
      avatar: (value) =>
        typeof value === 'object' && value !== null &&
        (value as { assetRef?: { assetId?: string } }).assetRef?.assetId === 'default-pet/idle',
      aiPersona: (value) =>
        typeof value === 'object' && value !== null &&
        ((value as { identity?: { name?: string } }).identity?.name === '源人设'),
      actionGroupsV2: (value) =>
        typeof value === 'object' && value !== null &&
        ((value as { groups?: Array<{ display?: { name?: string } }> }).groups?.[0]?.display?.name === '源套组专属动作组'),
      actionRoutes: (value) =>
        JSON.stringify(value ?? null).includes('source-only-route'),
    };

    const expectDoesNotCarrySourceMarkers = (
      label: string,
      carrier: (key: (typeof projectionKeys)[number]) => unknown,
    ) => {
      for (const key of projectionKeys) {
        expect(
          sourceMarkers[key](carrier(key)),
          `${label} must not receive the source suite's "${key}" projection`,
        ).toBe(false);
      }
    };

    // 1. 切换到无投影套组
    {
      const { repository, operations, service } = await seedProjectionSourceSuite();
      const switched = await operations.setActiveSuiteId('target-suite');
      expect(switched.status).toBe('committed');
      if (switched.status === 'committed') {
        expectDoesNotCarrySourceMarkers('switched top-level', (key) => switched.snapshot[key]);
        expectDoesNotCarrySourceMarkers('target suite', (key) =>
          switched.snapshot.suiteLibrary.suites.find((suite) => suite.id === 'target-suite')?.[key]);
      }
      const stored = repository.readDecodedEnvelope()!.preferences;
      expectDoesNotCarrySourceMarkers('stored top-level', (key) => stored[key]);
      expectDoesNotCarrySourceMarkers('stored target suite', (key) =>
        stored.suiteLibrary.suites.find((suite) => suite.id === 'target-suite')?.[key]);
      service.unmount();
    }

    // 2. 新建即激活空白套组
    {
      const { repository, operations, service } = await seedProjectionSourceSuite();
      const created = await operations.createSuite('空白套组');
      expect(created.status).toBe('committed');
      if (created.status === 'committed') {
        const newSuiteId = created.snapshot.suiteLibrary.activeSuiteId;
        expectDoesNotCarrySourceMarkers('created top-level', (key) => created.snapshot[key]);
        expectDoesNotCarrySourceMarkers('created suite', (key) =>
          created.snapshot.suiteLibrary.suites.find((suite) => suite.id === newSuiteId)?.[key]);
      }
      const stored = repository.readDecodedEnvelope()!.preferences;
      expectDoesNotCarrySourceMarkers('stored created suite', (key) =>
        stored.suiteLibrary.suites.find((suite) => suite.name === '空白套组')?.[key]);
      service.unmount();
    }

    // 3. 删除激活套组后回落
    {
      const { repository, operations, service } = await seedProjectionSourceSuite();
      const sourceId = service.getSnapshot()!.suiteLibrary.activeSuiteId;
      const deleted = await operations.deleteSuite(sourceId);
      expect(deleted.status).toBe('committed');
      if (deleted.status === 'committed') {
        expect(deleted.snapshot.suiteLibrary.activeSuiteId).toBe('default-suite');
        expectDoesNotCarrySourceMarkers('post-delete top-level', (key) => deleted.snapshot[key]);
        expectDoesNotCarrySourceMarkers('fallback suite', (key) =>
          deleted.snapshot.suiteLibrary.suites.find((suite) => suite.id === 'default-suite')?.[key]);
      }
      const stored = repository.readDecodedEnvelope()!.preferences;
      expectDoesNotCarrySourceMarkers('stored fallback suite', (key) =>
        stored.suiteLibrary.suites.find((suite) => suite.id === 'default-suite')?.[key]);
      service.unmount();
    }

    // 正向对照：复制激活套组是有意携带投影，四个标记都应跟到副本上。
    {
      const { operations, service } = await seedProjectionSourceSuite();
      const duplicated = await operations.duplicateActiveSuite('复制套组');
      expect(duplicated.status).toBe('committed');
      if (duplicated.status === 'committed') {
        const copy = duplicated.snapshot.suiteLibrary.suites.find((suite) => suite.name === '复制套组');
        for (const key of projectionKeys) {
          expect(
            sourceMarkers[key](copy?.[key]),
            `duplicated suite intentionally carries the source "${key}" projection`,
          ).toBe(true);
        }
      }
      service.unmount();
    }
  });
});

describe("suite gallery membership scoping (ZP-2026-0144)", () => {
	it("tags avatar memberships with the saved suite and never leaks them into the default suite", async () => {
		const { repository, operations, service } = await createMountedOperations();
		await operations.submitPlan({
			kind: "library-restore",
			fingerprintSource: "seed-second-suite",
			recompute: addSecondSuite,
		});

		const defaultSuiteId = service.getSnapshot()!.suiteLibrary.suites[0].id;
		const defaultGalleryBefore = service.getSnapshot()!
			.suiteLibrary.suites.find((suite) => suite.id === defaultSuiteId)!.galleryItems;
		await operations.setActiveSuiteId("second-suite");

		const first = createAvatarFixtures("avatar-first-0001");
		const firstSave = await operations.setActiveSuiteAvatar(first.avatar, first.galleryItems);
		expect(firstSave.status).toBe("committed");

		const afterFirst = repository.readDecodedEnvelope()!.preferences;
		const secondSuite = afterFirst.suiteLibrary.suites.find((suite) => suite.id === "second-suite")!;
		const defaultSuite = afterFirst.suiteLibrary.suites.find((suite) => suite.id === defaultSuiteId)!;
		expect(secondSuite.galleryItems).toEqual(
			first.galleryItems.map((item) => ({ ...item, suiteId: "second-suite" })),
		);
		expect(defaultSuite.galleryItems).toEqual(defaultGalleryBefore);
		expect(afterFirst.galleryItems.map((item) => item.suiteId)).toEqual([
			"second-suite",
			"second-suite",
		]);
		expect(afterFirst.localAppState.galleryItems.map((item) => item.suiteId)).toEqual([
			"second-suite",
			"second-suite",
		]);

		// 第二次保存（替换头像）：新成员仍归属目标套组，历史头像候选不外溢。
		const second = createAvatarFixtures("avatar-second-0002");
		expect((await operations.setActiveSuiteAvatar(second.avatar, second.galleryItems)).status).toBe("committed");

		const afterSecond = repository.readDecodedEnvelope()!.preferences;
		const secondSuiteAfterReplace = afterSecond.suiteLibrary.suites.find((suite) => suite.id === "second-suite")!;
		expect(secondSuiteAfterReplace.avatar?.assetRef.assetId).toBe(second.avatarAssetId);
		expect(secondSuiteAfterReplace.galleryItems).toHaveLength(4);
		expect(
			secondSuiteAfterReplace.galleryItems.every((item) => item.suiteId === "second-suite"),
		).toBe(true);
		expect(afterSecond.suiteLibrary.suites.find((suite) => suite.id === defaultSuiteId)!.galleryItems)
			.toEqual(defaultGalleryBefore);

		// 清除头像：只清空目标套组的当前头像，其他套组成员不变。
		expect((await operations.setActiveSuiteAvatar(undefined)).status).toBe("committed");

		const afterClear = repository.readDecodedEnvelope()!.preferences;
		const secondSuiteAfterClear = afterClear.suiteLibrary.suites.find((suite) => suite.id === "second-suite")!;
		expect(secondSuiteAfterClear.avatar).toBeUndefined();
		expect(secondSuiteAfterClear.galleryItems).toEqual(secondSuiteAfterReplace.galleryItems);
		expect(afterClear.suiteLibrary.suites.find((suite) => suite.id === defaultSuiteId)!.galleryItems)
			.toEqual(defaultGalleryBefore);

		// 重新加载仍保持归属：清洗不会把无主成员再判给默认套组。
		const reloaded = createPetPreferencesRepositoryService({ repository });
		await reloaded.mount();
		expect(
			reloaded.getSnapshot()!.suiteLibrary.suites.find((suite) => suite.id === defaultSuiteId)!.galleryItems,
		).toEqual(defaultGalleryBefore);
		reloaded.unmount();
		service.unmount();
	});

	it("keeps duplicated suite avatar candidates when the copy clears its avatar", async () => {
		const { repository, operations, service } = await createMountedOperations('user');
		const defaultSuiteId = service.getSnapshot()!.suiteLibrary.activeSuiteId;
		const fixtures = createAvatarFixtures("avatar-copy-0003");
		expect((await operations.setActiveSuiteAvatar(fixtures.avatar, fixtures.galleryItems)).status).toBe("committed");

		const duplicated = await operations.duplicateActiveSuite("复制套组");
		expect(duplicated.status).toBe("committed");
		if (duplicated.status !== "committed") return;
		const copy = duplicated.snapshot.suiteLibrary.suites.find((suite) => suite.name === "复制套组")!;
		expect(copy.avatar?.assetRef.assetId).toBe(fixtures.avatarAssetId);
		expect(copy.galleryItems.map((item) => item.suiteId)).toEqual([copy.id, copy.id]);

		// 副本清除头像后仍合法拥有候选素材成员，不能因为源套组在用就删除。
		expect((await operations.setActiveSuiteAvatar(undefined)).status).toBe("committed");

		const stored = repository.readDecodedEnvelope()!.preferences;
		expect(stored.suiteLibrary.suites.find((suite) => suite.id === defaultSuiteId)!.galleryItems).toHaveLength(2);
		expect(stored.suiteLibrary.suites.find((suite) => suite.id === copy.id)!.galleryItems).toHaveLength(2);
		service.unmount();
	});
});

describe('suite mutation target binding across CAS retry (ZP-2026-0151 R1)', () => {
	const OTHER_SUITE_ID = 'second-suite';

	function suiteOf(preferences: PetPreferences, suiteId: string): PetSuite {
		return preferences.suiteLibrary.suites.find((suite) => suite.id === suiteId)!;
	}

	/**
	 * 模拟另一窗口已把 active 套组切到 second-suite、revision 事件尚未送达：
	 * 直接推进 canonical 并让本窗口在提交冲突后 reload 到新状态。
	 */
	function switchActiveSuiteOnDisk(
		repository: ReturnType<typeof createFakePreferencesRepository>,
	): PetPreferences {
		const envelope = repository.readDecodedEnvelope()!;
		const switched = setActiveSuiteInPreferences(envelope.preferences, OTHER_SUITE_ID);
		repository.writeCanonicalRaw(
			encodePreferencesEnvelope({
				...envelope,
				revision: envelope.revision + 1,
				revisionWatermark: envelope.revision + 1,
				updatedAt: '2026-09-22T00:00:01Z',
				preferences: switched,
			}),
		);
		return switched;
	}

	/**
	 * 发起时 target 仍是 active；提交前外部切宠，重算必须仍落在发起时的 target。
	 */
	async function runWithExternalActiveSwitch(
		action: (
			operations: PetPreferencesOperations,
			targetSuiteId: string,
		) => Promise<PetPreferencesSubmitOutcome>,
		seed?: (operations: PetPreferencesOperations, targetSuiteId: string) => Promise<void>,
	): Promise<{
		outcome: PetPreferencesSubmitOutcome;
		stored: PetPreferences;
		/** 外部窗口切宠后的一致状态：B 侧字段必须与它完全一致。 */
		external: PetPreferences;
		targetSuiteId: string;
	}> {
		const { repository, operations, service } = await createMountedOperations('user');
		const seeded = await operations.submitPlan({
			kind: 'library-restore',
			fingerprintSource: 'seed-second-suite',
			recompute: addSecondSuite,
		});
		expect(seeded.status).toBe('committed');
		const targetSuiteId = service.getSnapshot()!.suiteLibrary.activeSuiteId;
		expect(targetSuiteId).not.toBe(OTHER_SUITE_ID);

		if (seed) {
			await seed(operations, targetSuiteId);
		}

		const external = switchActiveSuiteOnDisk(repository);
		const outcome = await action(operations, targetSuiteId);
		const stored = repository.readDecodedEnvelope()!.preferences;
		service.unmount();

		return { outcome, stored, external, targetSuiteId };
	}

	/** 外部窗口的套组 B 不能被本窗口捕获的 mutation 改动。 */
	function expectOtherSuiteUnchanged(stored: PetPreferences, external: PetPreferences): PetSuite {
		const other = suiteOf(stored, OTHER_SUITE_ID);
		expect(other).toEqual(suiteOf(external, OTHER_SUITE_ID));
		return other;
	}

	it('renames the captured suite instead of the suite that became active', async () => {
		const { outcome, stored, targetSuiteId } = await runWithExternalActiveSwitch(
			(operations) => operations.renameActiveSuite('发起时的那只'),
		);

		expect(outcome.status).toBe('committed');
		expect(stored.suiteLibrary.activeSuiteId).toBe(OTHER_SUITE_ID);
		expect(suiteOf(stored, targetSuiteId).name).toBe('发起时的那只');
		expect(suiteOf(stored, OTHER_SUITE_ID).name).toBe('第二套组');
	});

	it('writes persona only to the captured suite and keeps the active projection', async () => {
		const persona = {
			schemaVersion: 1 as const,
			identity: { name: '流萤' },
			soul: { personality: "温柔" },
			speechStyle: { tone: '柔软' },
		};
		const { outcome, stored, external, targetSuiteId } = await runWithExternalActiveSwitch(
			(operations) => operations.setActiveSuitePersona(persona),
		);

		expect(outcome.status).toBe('committed');
		expect(stored.suiteLibrary.activeSuiteId).toBe(OTHER_SUITE_ID);
		expect(suiteOf(stored, targetSuiteId).aiPersona?.identity.name).toBe('流萤');
		const other = expectOtherSuiteUnchanged(stored, external);
		// 顶层投影仍属于 active 套组，而不是被捕获的 target。
		expect(stored.aiPersona).toEqual(other.aiPersona);
	});

	it('writes avatar and its gallery memberships only to the captured suite', async () => {
		const fixtures = createAvatarFixtures('r1-avatar-0151');
		const { outcome, stored, external, targetSuiteId } = await runWithExternalActiveSwitch(
			(operations) => operations.setActiveSuiteAvatar(fixtures.avatar, fixtures.galleryItems),
		);

		expect(outcome.status).toBe('committed');
		const target = suiteOf(stored, targetSuiteId);
		expect(target.avatar?.assetRef.assetId).toBe(fixtures.avatarAssetId);
		expect(target.galleryItems.map((item) => item.assetRef?.assetId)).toEqual([
			fixtures.avatarAssetId,
			fixtures.sourceAssetId,
		]);
		const other = expectOtherSuiteUnchanged(stored, external);
		expect(stored.galleryItems).toEqual(other.galleryItems);
		expect(stored.galleryItems.some((item) => item.assetRef?.assetId === fixtures.avatarAssetId))
			.toBe(false);
	});

	it('applies appearance source edits to the captured suite', async () => {
		const { outcome, stored, external, targetSuiteId } = await runWithExternalActiveSwitch(
			(operations) => operations.setAppearanceSource('idle', '/captured-idle.webp'),
		);

		expect(outcome.status).toBe('committed');
		expect(suiteOf(stored, targetSuiteId).appearanceSources.idle).toBe('/captured-idle.webp');
		const other = expectOtherSuiteUnchanged(stored, external);
		expect(stored.appearanceSources.idle).toBe(other.appearanceSources.idle);
		expect(stored.appearanceSources.idle).not.toBe('/captured-idle.webp');
	});

	it('applies gallery replacement to the captured suite', async () => {
		const item = (id: string) => ({
			id,
			name: id,
			originalImageName: `${id}.webp`,
			userImageName: '',
			src: `/${id}.webp`,
			assetId: `user:gallery/${id}`,
		});
		const { outcome, stored, external, targetSuiteId } = await runWithExternalActiveSwitch(
			(operations, capturedSuiteId) => operations.setGalleryItems([
				{ ...item('captured'), suiteId: capturedSuiteId },
			]),
		);

		expect(outcome.status).toBe('committed');
		expect(suiteOf(stored, targetSuiteId).galleryItems.map((entry) => entry.id)).toEqual(['captured']);
		const other = expectOtherSuiteUnchanged(stored, external);
		expect(stored.galleryItems.map((entry) => entry.id))
			.toEqual(other.galleryItems.map((entry) => entry.id));
		expect(stored.galleryItems.some((entry) => entry.id === 'captured')).toBe(false);
	});

	it('applies action group setting edits and resets to the captured suite', async () => {
		const slot = createDefaultPetActionEditorSuiteActionGroups({ actionGroupSettings: {} })[0]
			.visualSlot;
		const setting = { durationMs: 1234, selectedAppliedActionId: null };
		const seedSetting = async (operations: PetPreferencesOperations) => {
			await operations.setActionEditorActionGroupSetting(slot, {
				durationMs: 999,
				selectedAppliedActionId: null,
			});
		};
		const edited = await runWithExternalActiveSwitch(
			(operations) => operations.setActionEditorActionGroupSetting(slot, setting),
			seedSetting,
		);

		expect(edited.outcome.status).toBe('committed');
		expect(suiteOf(edited.stored, edited.targetSuiteId).actionEditorActionGroupSettings[slot])
			.toEqual(setting);
		const editedOther = expectOtherSuiteUnchanged(edited.stored, edited.external);
		expect(editedOther.actionEditorActionGroupSettings[slot]).toBeUndefined();

		const reset = await runWithExternalActiveSwitch(
			(operations) => operations.resetActionEditorActionGroupSetting(slot),
			seedSetting,
		);

		expect(reset.outcome.status).toBe('committed');
		expect(suiteOf(reset.stored, reset.targetSuiteId).actionEditorActionGroupSettings[slot])
			.toBeUndefined();
		expectOtherSuiteUnchanged(reset.stored, reset.external);
	});

	it('deletes a built-in action group only from the captured suite', async () => {
		const removable = createDefaultPetActionEditorSuiteActionGroups({ actionGroupSettings: {} })
			.find((group) => isRemovableBuiltInActionEditorActionGroupId(group.id))!;
		const { outcome, stored, external, targetSuiteId } = await runWithExternalActiveSwitch(
			(operations) => operations.deleteActionEditorActionGroup(removable.id),
		);

		expect(outcome.status).toBe('committed');
		const target = suiteOf(stored, targetSuiteId);
		expect(target.removedActionEditorActionGroupIds).toContain(removable.id);
		expect(target.actionGroups?.some((group) => group.id === removable.id)).toBe(false);
		const other = expectOtherSuiteUnchanged(stored, external);
		expect(other.removedActionEditorActionGroupIds ?? []).not.toContain(removable.id);
		expect(other.actionGroups?.some((group) => group.id === removable.id)).toBe(true);
	});

	it('resets surface settings of the captured suite without touching the active one', async () => {
		const schedulerConfig = {
			freeActivityDelayMs: 12000,
			freeActivityDelayJitterMs: 12,
		};
		const { outcome, stored, external, targetSuiteId } = await runWithExternalActiveSwitch(
			(operations) => operations.resetSurfaceEditablePreferences(),
			async (operations) => {
				await operations.setSchedulerConfig(schedulerConfig);
			},
		);

		expect(outcome.status).toBe('committed');
		// 重置前的 seed 值必须被模板默认值替换掉。
		expect(suiteOf(external, targetSuiteId).schedulerConfig).toEqual(schedulerConfig);
		expect(suiteOf(stored, targetSuiteId).schedulerConfig).toEqual(DEFAULT_PET_SCHEDULER_CONFIG);
		const other = expectOtherSuiteUnchanged(stored, external);
		expect(stored.schedulerConfig).toEqual(other.schedulerConfig);
		expect(stored.suiteLibrary.activeSuiteId).toBe(OTHER_SUITE_ID);
	});

});
