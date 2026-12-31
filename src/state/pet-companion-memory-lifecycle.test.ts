import { createEditablePetPreferences } from './editable-pet-test-fixture';
import { sanitizePetPreferences } from './pet-preferences-migration';
import { describe, expect, it } from 'vitest';
import { createDefaultPetPreferences } from './pet-preferences-defaults';
import {
  clonePreferences,
  cloneSuite,
  getActiveSuite,
  retainCanonicalLegacyMemory,
} from './pet-preferences-service-state';
import { createPetPreferencesOperations } from './pet-preferences-service-operations';
import { createPetPreferencesRepositoryService } from './pet-preferences-repository-service';
import { createFakePreferencesRepository } from './pet-preferences-repository-fake';

describe('private memory suite lifecycle', () => {
  const persona = {
    schemaVersion: 1,
    identity: { name: '合成角色' },
    soul: { personality: '温柔' },
    speechStyle: { tone: '轻快' },
  } as const;
  const knowledgeSkill = {
    schemaVersion: 1, kind: 'lore', text: '曾经在灯塔工作。', source: '作者手记', spoilerPolicy: 'safe',
  } as const;

  it('copies public lore independently and keeps legacy memory on the source', () => {
    const preferences = createEditablePetPreferences();
    const suite = getActiveSuite(preferences);
    suite.aiPersona = { ...persona, memorySummary: '只属于原桌宠的合成事实' };
    suite.knowledgeSkill = { ...knowledgeSkill };
    const snapshot = getActiveSuite(clonePreferences(preferences));
    expect(snapshot.knowledgeSkill).not.toBe(suite.knowledgeSkill);
    expect(snapshot.aiPersona).toEqual(suite.aiPersona);

    const copy = cloneSuite(suite, { id: 'copy', name: 'copy' });
    expect(copy.aiPersona).toEqual(persona);
    expect(copy.aiPersona).not.toHaveProperty('memorySummary');
    expect(copy.knowledgeSkill).toEqual(knowledgeSkill);
    copy.knowledgeSkill!.text = '副本的故事';
    expect(suite.knowledgeSkill).toEqual(knowledgeSkill);
    expect(suite.aiPersona.memorySummary).toBe('只属于原桌宠的合成事实');
  });

  it('retains the imported public character after duplicating and reloading, without copying local memory', async () => {
    const repository = createFakePreferencesRepository();
    const service = createPetPreferencesRepositoryService({ repository });
    await service.mount();
    const operations = createPetPreferencesOperations(service);
    // Simulate an installed suite with legacy data from its own local history.
    const source = {
      ...getActiveSuite(createDefaultPetPreferences()),
      id: 'local-source',
      provenance: { type: 'imported' as const },
      aiPersona: { ...persona, memorySummary: '原件私人记忆' },
      knowledgeSkill,
    };
    expect((await operations.appendImportedSuite(source)).status).toBe('committed');
    expect((await operations.setActiveSuiteId(source.id)).status).toBe('committed');
    expect((await operations.duplicateActiveSuite('副本')).status).toBe('committed');
    service.unmount();

    const reloaded = createPetPreferencesRepositoryService({ repository });
    await reloaded.mount();
    const saved = reloaded.getSnapshot()!;
    const copy = getActiveSuite(saved);
    expect(copy.id).not.toBe(source.id);
    expect(copy.aiPersona).toEqual(persona);
    expect(copy.aiPersona).not.toHaveProperty('memorySummary');
    expect(copy.knowledgeSkill).toEqual(knowledgeSkill);
    expect(saved.aiPersona).not.toHaveProperty('memorySummary');
    expect(saved.suiteLibrary.suites.find((suite) => suite.id === source.id))
      .toMatchObject({ aiPersona: source.aiPersona, knowledgeSkill });
    reloaded.unmount();
  });

  it('keeps unmigrated legacy input when refreshing the official content', () => {
    const preferences = createDefaultPetPreferences();
    const suite = preferences.suiteLibrary.suites[0];
    suite.aiPersona = { ...suite.aiPersona!, memorySummary: '尚未迁移的合成事实' };
    const reset = sanitizePetPreferences(preferences);
    expect(reset.suiteLibrary.suites[0].aiPersona?.memorySummary).toBe('尚未迁移的合成事实');
  });

  it('refuses new legacy writes while retaining canonical input until host migration', () => {
    const persona = createDefaultPetPreferences().suiteLibrary.suites[0].aiPersona!;
    expect(retainCanonicalLegacyMemory({ ...persona, memorySummary: '新写入' }, persona)).not.toHaveProperty('memorySummary');
    expect(retainCanonicalLegacyMemory({ ...persona, memorySummary: '新写入' }, { ...persona, memorySummary: '原值' }).memorySummary).toBe('原值');
  });

  it('ordinary persona saves do not resurrect a legacy value after canonical migration', async () => {
    const repository = createFakePreferencesRepository();
    const service = createPetPreferencesRepositoryService({ repository });
    await service.mount();
    const operations = createPetPreferencesOperations(service);
    const persona = service.getSnapshot()!.suiteLibrary.suites[0].aiPersona!;
    await operations.createSuite('可编辑');
    const outcome = await operations.setActiveSuitePersona({ ...persona, memorySummary: '迟到的旧草稿' });
    expect(['committed', 'unchanged']).toContain(outcome.status);
    expect(getActiveSuite(service.getSnapshot()!).aiPersona).not.toHaveProperty('memorySummary');
  });
});
