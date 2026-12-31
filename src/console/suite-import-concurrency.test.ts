// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import { type PetPreferences } from '../state/pet-preferences';
import { mountPetConsoleApp } from './app';
import type { PetSuitePackageImportResult } from './suite-package-actions';
import { createNextSuiteId } from '../state/pet-preferences-service-state';
import {
	commitSandboxPreferencesFromAnotherWindow,
	readSandboxPreferences,
} from '../pet-app/test-helpers';
import { createStorageStub, createTestAppearance, openSuitePanel, seedTwoSuitePreferences } from './test-helpers';

describe('suite import concurrency', () => {
  it('preserves saved edits and new suites while a package import is pending', async () => {
    const root = document.createElement('div');
    const storage = createStorageStub();
    vi.stubGlobal('localStorage', storage);
    await seedTwoSuitePreferences(storage, 'suite-bunny');
    let beforeImport: PetPreferences | undefined;
    let finishImport!: () => void;
    const importSuitePackage = vi.fn((preferences: PetPreferences) => {
      beforeImport = preferences;
      return new Promise<PetSuitePackageImportResult>((resolve) => {
        finishImport = () => {
          // 模拟共享安装服务的单次提交（ADR 0010）：在最新 canonical 之上追加
          // 已安装套组；控制台只提交，不再用导入前的旧快照回写。
          commitSandboxPreferencesFromAnotherWindow(storage, (latest) => ({
            ...latest,
            suiteLibrary: {
              ...latest.suiteLibrary,
              suites: [...latest.suiteLibrary.suites, {
                ...latest.suiteLibrary.suites[1],
                id: 'imported-suite', name: 'Imported suite', provenance: { type: 'imported' },
                galleryItems: [{
                  id: 'imported-image', suiteId: 'imported-suite', name: 'Imported image',
                  originalImageName: 'imported.png', userImageName: '',
                  src: 'data:image/png;base64,imported',
                }],
              }],
            },
          }));
          resolve({
            status: 'imported', importedSuiteId: 'imported-suite',
            preferences: readSandboxPreferences(storage),
          });
        };
      });
    });
    const cleanup = await mountPetConsoleApp(root, {
      appearance: createTestAppearance(), storage,
      suitePackageImporter: { importSuitePackage },
    });
    try {
      openSuitePanel(root);
      root.querySelector<HTMLButtonElement>('[data-suite-import]')!.click();
      expect(importSuitePackage).toHaveBeenCalledOnce();
      expect(beforeImport!.suiteLibrary.suites).toHaveLength(2);
      // 模拟另一窗口的并发编辑：rename、缩放与新建套组都推进 canonical。
      commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
        ...preferences,
        suiteLibrary: {
          ...preferences.suiteLibrary,
          suites: preferences.suiteLibrary.suites.map((suite) =>
            suite.id === 'suite-bunny' ? { ...suite, name: 'Edited during import' } : suite,
          ),
        },
      }));
      commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
        ...preferences,
        petScale: 0.75,
        localAppState: { ...preferences.localAppState, petScale: 0.75 },
      }));
      const concurrentSuiteId = createNextSuiteId(readSandboxPreferences(storage));
      const occupiedId = concurrentSuiteId;
      commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
        ...preferences,
        suiteLibrary: {
          ...preferences.suiteLibrary,
          activeSuiteId: occupiedId,
          suites: [...preferences.suiteLibrary.suites, {
            ...preferences.suiteLibrary.suites[1],
            id: occupiedId, name: 'Created during import', provenance: { type: 'user' },
            galleryItems: [],
          }],
        },
      }));
      finishImport();
      await vi.waitFor(() => expect(readSandboxPreferences(storage).suiteLibrary.suites).toHaveLength(4));
      const saved = readSandboxPreferences(storage);
      expect(saved.petScale).toBe(0.75);
      expect(saved.suiteLibrary.activeSuiteId).toBe(occupiedId);
      expect(saved.suiteLibrary.suites.map((suite) => suite.name)).toEqual([
        '猫娘小Z', 'Edited during import', 'Created during import', 'Imported suite',
      ]);
      expect(new Set(saved.suiteLibrary.suites.map((suite) => suite.id)).size).toBe(4);
      expect(saved.suiteLibrary.suites[3].provenance?.type).toBe('imported');
      expect(saved.suiteLibrary.suites[3].galleryItems[0].suiteId).toBe(saved.suiteLibrary.suites[3].id);
      // 控制台刷新表面：安装结果出现在套组卡片列表中。
      await vi.waitFor(() => expect(
        root.querySelector('[data-suite-card="imported-suite"]'),
      ).not.toBeNull());
    } finally {
      cleanup();
    }
  });
});
