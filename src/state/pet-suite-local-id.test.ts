import { describe, expect, it } from 'vitest';
import { createPetPreferencesService } from './pet-preferences-service';
import { exportActivePetSuitePackage, importPetSuitePackage } from './pet-preferences-suite-package';

function createService() {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
  return { service: createPetPreferencesService({ storage }), storage };
}

describe('private assistant workspace identity', () => {
  it('never reuses a deleted pet identity after saving and restarting', () => {
    const { service, storage } = createService();
    const removed = service.createSuite('First').suiteLibrary.activeSuiteId;
    service.deleteSuite(removed);
    const restarted = createPetPreferencesService({ storage });
    const next = restarted.createSuite('First').suiteLibrary.activeSuiteId;
    expect(next).not.toBe(removed);
    expect(next).toMatch(/^suite-[0-9a-f-]{36}$/);
  });

  it('preserves identity across rename and creates a distinct copy', () => {
    const { service } = createService();
    const original = service.createSuite('First').suiteLibrary.activeSuiteId;
    expect(service.renameActiveSuite('Renamed').suiteLibrary.activeSuiteId).toBe(original);
    const copy = service.duplicateActiveSuite('Copy').suiteLibrary.activeSuiteId;
    expect(copy).not.toBe(original);
    service.deleteSuite(copy);
    expect(service.duplicateActiveSuite('Copy').suiteLibrary.activeSuiteId).not.toBe(copy);
  });

  it('gives repeated imports fresh local identities and excludes private work from packages', () => {
    const { service } = createService();
    const initial = service.getSnapshot();
    const poisoned = {
      ...initial,
      assistant: { permissionMode: 'full-access', workspacePath: '/private/work' },
      suiteLibrary: {
        ...initial.suiteLibrary,
        suites: initial.suiteLibrary.suites.map((suite) => ({
          ...suite,
          assistant: { grants: ['/private/notes'], tasks: ['private task'] },
        })),
      },
    };
    const pkg = exportActivePetSuitePackage(poisoned);
    expect(JSON.stringify(pkg)).not.toContain('/private/');
    expect(pkg.suite).not.toHaveProperty('assistant');
    const first = importPetSuitePackage(initial, pkg)!;
    const second = importPetSuitePackage(initial, pkg)!;
    const firstId = first.suiteLibrary.suites[first.suiteLibrary.suites.length - 1].id;
    const secondId = second.suiteLibrary.suites[second.suiteLibrary.suites.length - 1].id;
    expect(firstId).not.toBe(secondId);
    expect(firstId).not.toBe(initial.suiteLibrary.activeSuiteId);
  });
});
