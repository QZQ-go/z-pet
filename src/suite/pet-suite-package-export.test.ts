import { describe, expect, it } from 'vitest';
import { sanitizePetPreferences } from '../state/pet-preferences';
import { DEFAULT_PET_REST_CONFIG } from '../runtime/pet-runtime-contract';
import { parsePetSuitePackageArchive } from './pet-suite-package-archive';
import {
  exportActivePetSuitePackageArchive,
  type PetSuitePackageExportDriver,
} from './pet-suite-package-export';

function createDriver(): PetSuitePackageExportDriver {
  const bytesByAssetId: Record<string, Uint8Array> = {
    'user:upload/custom-idle': new Uint8Array([1, 2, 3, 4]),
  };

  return {
    async readIndexJson() {
      return JSON.stringify({
        version: 1,
        assets: [
          {
            assetId: 'user:upload/custom-idle',
            src: 'asset://local/uploads/custom-idle.webp',
            mime: 'image/webp',
            size: 4,
            source: 'upload',
          },
        ],
      });
    },
    async readAssetBytes(asset) {
      return bytesByAssetId[asset.assetId] ?? null;
    },
  };
}

describe('pet-suite-package-export', () => {
	it('exports the default suite with built-in system asset refs', async () => {
		const preferences = sanitizePetPreferences({});

		const archiveBytes = await exportActivePetSuitePackageArchive(preferences, createDriver());

		expect(archiveBytes).not.toBeNull();
		if (archiveBytes === null) {
			throw new Error('Expected default suite export archive bytes');
		}

		const bundle = await parsePetSuitePackageArchive(archiveBytes);

		expect(bundle?.manifest.suite.name).toBe('Default Pet');
		expect(bundle?.manifest.suite.appearanceRefs).toMatchObject({
			idle: { type: 'system', assetId: 'default-pet/idle' },
			working: { type: 'system', assetId: 'default-pet/working' },
		});
		expect(bundle?.manifest.assets).toEqual({});
	});

	it('packages active suite user assets into a zpet archive while preserving system refs', async () => {
    const preferences = sanitizePetPreferences({
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      galleryItems: [],
      gallerySystemItemNames: {},
      dividerPercent: 35,
      suiteLibrary: {
        activeSuiteId: 'suite-custom',
        suites: [
          {
            id: 'suite-custom',
            name: 'Custom Export Pet',
            restConfig: DEFAULT_PET_REST_CONFIG,
            appearanceSources: {
              idle: 'asset://local/uploads/custom-idle.webp',
            },
            appearanceRefs: {
              idle: { type: 'user', assetId: 'user:upload/custom-idle' },
              working: { type: 'system', assetId: 'default-pet/working' },
            },
            actionEditorActionGroupSettings: {},
            createdActionGroups: [],
          },
        ],
      },
    });

    const archiveBytes = await exportActivePetSuitePackageArchive(preferences, createDriver());

    expect(archiveBytes).not.toBeNull();
    if (archiveBytes === null) {
      throw new Error('Expected export archive bytes');
    }

    const bundle = await parsePetSuitePackageArchive(archiveBytes);

    expect(bundle).not.toBeNull();
    expect(bundle?.manifest.suite).toMatchObject({
      name: 'Custom Export Pet',
      appearanceSources: {},
      appearanceRefs: {
        idle: { type: 'package', assetId: 'idle' },
        working: { type: 'system', assetId: 'default-pet/working' },
      },
    });
    expect(bundle?.manifest.assets).toEqual({
      idle: {
        path: 'assets/idle.webp',
        mime: 'image/webp',
        sha256: '9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a',
        size: 4,
      },
    });
    expect(bundle?.assets.idle.bytes).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it('returns null without producing an archive when a referenced user asset is missing', async () => {
    const preferences = sanitizePetPreferences({
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      galleryItems: [],
      gallerySystemItemNames: {},
      dividerPercent: 35,
      suiteLibrary: {
        activeSuiteId: 'suite-custom',
        suites: [
          {
            id: 'suite-custom',
            name: 'Custom Export Pet',
            restConfig: DEFAULT_PET_REST_CONFIG,
            appearanceSources: {},
            appearanceRefs: {
              idle: { type: 'user', assetId: 'user:upload/missing' },
            },
            actionEditorActionGroupSettings: {},
            createdActionGroups: [],
          },
        ],
      },
    });

    await expect(exportActivePetSuitePackageArchive(preferences, createDriver())).resolves.toBeNull();
  });

  it('packages unused suite gallery candidate assets into portable package manifests', async () => {
    const preferences = sanitizePetPreferences({
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      galleryItems: [],
      gallerySystemItemNames: {},
      dividerPercent: 35,
      suiteLibrary: {
        activeSuiteId: 'suite-custom',
        suites: [
          {
            id: 'suite-custom',
            name: 'Custom Export Pet',
            restConfig: DEFAULT_PET_REST_CONFIG,
            appearanceSources: {},
            appearanceRefs: {
              working: { type: 'system', assetId: 'default-pet/working' },
            },
            actionEditorActionGroupSettings: {},
            createdActionGroups: [],
            galleryItems: [
              {
                id: 'unused-gallery-idle',
                assetId: 'user:upload/custom-idle',
                name: 'Unused idle',
                originalImageName: 'custom-idle.webp',
                userImageName: '',
                src: 'asset://local/uploads/custom-idle.webp',
                suiteId: 'suite-custom',
              },
            ],
          },
        ],
      },
    });

    expect(preferences.suiteLibrary.suites[0].galleryItems).toEqual([
      expect.objectContaining({
        id: 'unused-gallery-idle',
        assetId: 'user:upload/custom-idle',
      }),
    ]);

    const archiveBytes = await exportActivePetSuitePackageArchive(preferences, createDriver());

    expect(archiveBytes).not.toBeNull();
    if (archiveBytes === null) {
      throw new Error('Expected export archive bytes');
    }

    const bundle = await parsePetSuitePackageArchive(archiveBytes);

    expect(bundle?.manifest.suite.galleryItems).toEqual([
      expect.objectContaining({
        id: 'unused-gallery-idle',
        assetRef: { type: 'package', assetId: 'custom-idle' },
      }),
    ]);
    expect(bundle?.manifest.assets).toEqual({
      'custom-idle': {
        path: 'assets/custom-idle.webp',
        mime: 'image/webp',
        sha256: '9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a',
        size: 4,
      },
    });
  });

  it('packages created action group asset refs even when gallery membership is missing', async () => {
    const preferences = sanitizePetPreferences({
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      galleryItems: [],
      gallerySystemItemNames: {},
      dividerPercent: 35,
      suiteLibrary: {
        activeSuiteId: 'suite-custom',
        suites: [
          {
            id: 'suite-custom',
            name: 'Custom Export Pet',
            restConfig: DEFAULT_PET_REST_CONFIG,
            appearanceSources: {},
            appearanceRefs: {},
            actionEditorActionGroupSettings: {},
            createdActionGroups: [
              {
                id: 'user-rest-phone-custom',
                stateGroupId: 'free-activity',
                visualSlot: 'rest-phone',
                assetRef: { type: 'user', assetId: 'user:upload/custom-idle' },
                imageSrc: 'asset://local/uploads/custom-idle.webp',
                durationMs: 7000,
                selectedAppliedActionId: null,
              },
            ],
            galleryItems: [],
          },
        ],
      },
    });

    const archiveBytes = await exportActivePetSuitePackageArchive(preferences, createDriver());

    expect(archiveBytes).not.toBeNull();
    if (archiveBytes === null) {
      throw new Error('Expected export archive bytes');
    }

    const bundle = await parsePetSuitePackageArchive(archiveBytes);

    expect(bundle?.manifest.suite.createdActionGroups).toEqual([
      expect.objectContaining({
        id: 'user-rest-phone-custom',
        assetRef: { type: 'package', assetId: 'custom-idle' },
      }),
    ]);
    expect(bundle?.manifest.suite.createdActionGroups[0]).not.toHaveProperty('imageSrc');
    expect(bundle?.manifest.assets).toEqual({
      'custom-idle': {
        path: 'assets/custom-idle.webp',
        mime: 'image/webp',
        sha256: '9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a',
        size: 4,
      },
    });
  });
});
