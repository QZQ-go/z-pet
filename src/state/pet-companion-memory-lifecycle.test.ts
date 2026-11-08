import { describe, expect, it } from 'vitest';
import { createDefaultPetPreferences } from './pet-preferences-defaults';
import { cloneSuite, resetSuiteFromTemplateInPreferences, retainCanonicalLegacyMemory } from './pet-preferences-service-state';
import { createPetPreferencesOperations } from './pet-preferences-service-operations';
import { createPetPreferencesRepositoryService } from './pet-preferences-repository-service';
import { createFakePreferencesRepository } from './pet-preferences-repository-fake';

describe('private memory suite lifecycle', () => {
  it('strips legacy memory from copies and preserves the source', () => {
    const suite = createDefaultPetPreferences().suiteLibrary.suites[0];
    suite.aiPersona = { schemaVersion: 1, identity: { name: '合成角色' }, soul: { personality: '温柔' },
      speechStyle: { tone: '轻快' }, memorySummary: '只属于原桌宠的合成事实' };
    const copy = cloneSuite(suite, { id: 'copy', name: 'copy' });
    expect(copy.aiPersona?.identity.name).toBe('合成角色');
    expect(copy.aiPersona).not.toHaveProperty('memorySummary');
    expect(suite.aiPersona.memorySummary).toBe('只属于原桌宠的合成事实');
  });

  it('keeps unmigrated legacy input when the synchronous projection resets a template', () => {
    const preferences = createDefaultPetPreferences();
    const suite = preferences.suiteLibrary.suites[0];
    suite.aiPersona = { ...suite.aiPersona!, memorySummary: '尚未迁移的合成事实' };
    const reset = resetSuiteFromTemplateInPreferences(preferences, suite.id);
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
    const outcome = await operations.setActiveSuitePersona({ ...persona, memorySummary: '迟到的旧草稿' });
    expect(['committed', 'unchanged']).toContain(outcome.status);
    expect(service.getSnapshot()!.suiteLibrary.suites[0].aiPersona).not.toHaveProperty('memorySummary');
  });
});
