// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import { createPetPreferencesService } from '../state/pet-preferences-service';
import { loadPetPreferences, type PetPreferences } from '../state/pet-preferences';
import { mountPetConsoleApp } from './app';
import type { PetSuitePackageImportResult } from './suite-package-actions';
import { createStorageStub, createTestAppearance, openSuitePanel } from './test-helpers';

describe('suite import concurrency', () => {
  it.each(['file', 'directory', 'hatch'] as const)('preserves saved edits and new suites while a %s import is pending', async (kind) => {
    const root = document.createElement('div');
    const storage = createStorageStub();
    const external = createPetPreferencesService({ storage });
    external.renameActiveSuite('Before import');
    let beforeImport: PetPreferences | undefined;
    let finishImport!: (result: PetSuitePackageImportResult) => void;
    const importSuitePackage = vi.fn((preferences: PetPreferences) => {
      beforeImport = preferences;
      return new Promise<PetSuitePackageImportResult>((resolve) => { finishImport = resolve; });
    });
    const cleanup = mountPetConsoleApp(root, {
      appearance: createTestAppearance(), storage,
      suitePackageImporter: { importSuitePackage, importSuitePackageDirectory: importSuitePackage },
    });
    try {
      openSuitePanel(root);
      const selector = kind === 'directory' ? '[data-suite-import-directory]'
        : kind === 'hatch' ? '[data-suite-hatch-import]' : '[data-suite-import]';
      root.querySelector<HTMLButtonElement>(selector)!.click();
      expect(importSuitePackage).toHaveBeenCalledOnce();
      const snapshot = beforeImport!;
      external.renameActiveSuite('Edited during import');
      external.setPetScale(0.75);
      const concurrent = external.createSuite('Created during import');
      const occupiedId = concurrent.suiteLibrary.activeSuiteId;
      finishImport({
        status: 'imported', importedSuiteId: occupiedId,
        preferences: {
          ...snapshot,
          suiteLibrary: {
            ...snapshot.suiteLibrary,
            suites: [...snapshot.suiteLibrary.suites, {
              ...snapshot.suiteLibrary.suites[0],
              id: occupiedId, name: 'Imported suite', provenance: { type: 'imported' },
              galleryItems: [{
                id: 'imported-image', suiteId: occupiedId, name: 'Imported image',
                originalImageName: 'imported.png', userImageName: '',
                src: 'data:image/png;base64,imported',
              }],
            }],
          },
        },
      });
      await vi.waitFor(() => expect(loadPetPreferences(storage).suiteLibrary.suites).toHaveLength(3));
      const saved = loadPetPreferences(storage);
      expect(saved.petScale).toBe(0.75);
      expect(saved.suiteLibrary.activeSuiteId).toBe(occupiedId);
      expect(saved.suiteLibrary.suites.map((suite) => suite.name)).toEqual([
        'Edited during import', 'Created during import', 'Imported suite',
      ]);
      expect(new Set(saved.suiteLibrary.suites.map((suite) => suite.id)).size).toBe(3);
      expect(saved.suiteLibrary.suites[2].provenance?.type).toBe('imported');
      expect(saved.suiteLibrary.suites[2].galleryItems[0].suiteId).toBe(saved.suiteLibrary.suites[2].id);
    } finally {
      cleanup();
    }
  });
});
