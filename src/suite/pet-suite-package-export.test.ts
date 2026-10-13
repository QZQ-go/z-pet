import { describe, expect, it } from 'vitest';
import { sanitizePetPreferences } from '../state/pet-preferences';
import { DEFAULT_PET_REST_CONFIG } from '../runtime/pet-runtime-contract';
import { parsePetSuitePackageArchive } from './pet-suite-package-archive';
import { createSystemBackedPetSuiteManifest } from './pet-suite-package-factory';
import { createPetSuitePackageBundle } from './pet-suite-package-bundle';
import { importPetSuitePackageBundleWithResult } from './pet-suite-package-import';
import {
  exportActivePetSuitePackageArchive,
  type PetSuitePackageExportDriver,
} from './pet-suite-package-export';

function createWebpBytes(width = 1, height = 1): Uint8Array {
  return new Uint8Array([
    0x52, 0x49, 0x46, 0x46,
    0x16, 0x00, 0x00, 0x00,
    0x57, 0x45, 0x42, 0x50,
    0x56, 0x50, 0x38, 0x58,
    0x0a, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00,
    (width - 1) & 0xff,
    ((width - 1) >> 8) & 0xff,
    ((width - 1) >> 16) & 0xff,
    (height - 1) & 0xff,
    ((height - 1) >> 8) & 0xff,
    ((height - 1) >> 16) & 0xff,
  ]);
}

const WEBP_BYTES = createWebpBytes();

function createDriver(): PetSuitePackageExportDriver {
  const bytesByAssetId: Record<string, Uint8Array> = {
    'user:upload/custom-idle': WEBP_BYTES,
    'user:upload/v2-rest': WEBP_BYTES,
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
            size: WEBP_BYTES.byteLength,
            source: 'upload',
          },
          {
            assetId: 'user:upload/v2-rest',
            src: 'asset://local/uploads/v2-rest.webp',
            mime: 'image/webp',
            size: WEBP_BYTES.byteLength,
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
	it('preserves V2 material, group, package, and interaction metadata through import and export', async () => {
		const manifest = createSystemBackedPetSuiteManifest({
			id: 'author-suite', name: 'Author Suite', author: 'Author', version: '3.2.1', description: 'Shared character lore',
		});
		manifest.suite.interactionProfile = { origin: 'hatch-profile', relationship: 'Trusted colleague', upperBodyClick: 'observe', freeActivity: ['rest-phone'], forbiddenStates: ['shy'] };
		const rest = manifest.suite.actionGroups.groups.find((group) => group.id === 'rest-phone')!;
		rest.display = { name: 'Rest', description: 'Custom description' };
		rest.visual.materialPool.materials[0] = {
			...rest.visual.materialPool.materials[0],
			label: 'Alt costume', weight: 0, tags: ['evening', 'casual'], enabled: false,
		};
		const bundle = createPetSuitePackageBundle(manifest, {})!;
		const imported = await importPetSuitePackageBundleWithResult(sanitizePetPreferences({}), bundle, {
			async readIndexJson() { return null; }, async writeIndexJson() {}, async writeAssetFile() { throw new Error('system-only fixture'); },
			async deleteAssetFile() {}, assetPathToSrc(path: string) { return path; },
		}, { createPackageInstanceId: () => 'metadata-roundtrip' });
		expect(imported.status).toBe('imported');
		if (imported.status !== 'imported') throw new Error('Expected import');
		const archive = await exportActivePetSuitePackageArchive(imported.preferences, createDriver(), imported.importedSuiteId);
		const roundtrip = await parsePetSuitePackageArchive(archive!);
		expect(roundtrip?.manifest.metadata).toEqual(manifest.metadata);
		expect(roundtrip?.manifest.suite.interactionProfile).toEqual(manifest.suite.interactionProfile);
		expect(roundtrip?.manifest.suite.actionGroups).toEqual(manifest.suite.actionGroups);
		expect(roundtrip?.manifest.suite.actionRoutes).toEqual(manifest.suite.actionRoutes);
	});

	it('exports canonical refs while ignoring stale raw sources and resolved caches', async () => {
		const manifest = createSystemBackedPetSuiteManifest({ id: 'identity', name: 'Identity', author: '', version: '', description: '' });
		const groups = manifest.suite.actionGroups;
		const idle = groups.groups.find((group) => group.id === 'idle')!;
		idle.visual.materialPool.materials[0].assetRef = { type: 'user', assetId: 'user:upload/custom-idle' };
		const preferences = sanitizePetPreferences({ suiteLibrary: { activeSuiteId: 'identity', suites: [{
			id: 'identity', name: 'Identity', appearanceSources: { idle: 'data:image/png;base64,STALE' },
			appearanceRefs: { idle: { type: 'user', assetId: 'user:upload/custom-idle' } },
			actionEditorActionGroupSettings: {}, createdActionGroups: [], galleryItems: [], actionGroupsV2: groups,
		}] } });
		const suite = preferences.suiteLibrary.suites[0];
		suite.actionGroups![0].imageSrc = 'data:image/png;base64,STALE-IMAGE';
		(suite.actionGroupMaterialPools![0] as { resolvedMaterialSources?: Record<string, string> }).resolvedMaterialSources = {
			'user:upload/custom-idle': 'asset://stale-cache',
		};
		const archive = await exportActivePetSuitePackageArchive(preferences, createDriver());
		const exported = await parsePetSuitePackageArchive(archive!);
		expect(exported?.manifest.suite.appearanceRefs.idle).toEqual({ type: 'package', assetId: 'idle' });
		expect(exported?.assets.idle.bytes).toEqual(WEBP_BYTES);
		expect(exported?.manifest.suite.actionGroups.groups[0].visual.materialPool.materials[0].assetRef).toEqual({ type: 'package', assetId: 'idle' });
		expect(JSON.stringify(exported?.manifest)).not.toMatch(/STALE|stale-cache|imageSrc|resolvedMaterialSources|appearanceSources/);
	});

	it('fails when canonical asset bytes are missing even if a raw source is present', async () => {
		const preferences = sanitizePetPreferences({ suiteLibrary: { activeSuiteId: 'missing', suites: [{
			id: 'missing', name: 'Missing', appearanceSources: { idle: 'data:image/webp;base64,RAW' },
			appearanceRefs: { idle: { type: 'user', assetId: 'user:upload/missing' } },
			actionEditorActionGroupSettings: {}, createdActionGroups: [], galleryItems: [],
		}] } });
		await expect(exportActivePetSuitePackageArchive(preferences, createDriver())).resolves.toBeNull();
	});

	it('rejects a raw canonical suite with an uncatalogued user reference', async () => {
		const preferences = sanitizePetPreferences({ suiteLibrary: { activeSuiteId: 'orphan', suites: [{
			id: 'orphan', name: 'Orphan', appearanceSources: {},
			appearanceRefs: { idle: { type: 'user', assetId: 'user:upload/custom-idle' } },
			actionEditorActionGroupSettings: {}, createdActionGroups: [], galleryItems: [],
		}] } });
		preferences.suiteLibrary.suites[0].galleryItems = [];

		await expect(exportActivePetSuitePackageArchive(preferences, createDriver())).resolves.toBeNull();
	});

	it('exports the default suite with built-in system asset refs', async () => {
		const preferences = sanitizePetPreferences({});

		const archiveBytes = await exportActivePetSuitePackageArchive(preferences, createDriver());

		expect(archiveBytes).not.toBeNull();
		if (archiveBytes === null) {
			throw new Error('Expected default suite export archive bytes');
		}

		const bundle = await parsePetSuitePackageArchive(archiveBytes);

		expect(bundle?.manifest.suite.name).toBe('猫娘小Z');
		expect(bundle?.manifest.suite.appearanceRefs).toMatchObject({
			idle: { type: 'system', assetId: 'default-pet/idle' },
			working: { type: 'system', assetId: 'default-pet/working' },
		});
		expect(bundle?.manifest.assets).toEqual({});
		// The default suite carries no chat stage override.
		expect(bundle?.manifest.suite).not.toHaveProperty('chatStage');
	});

	it('exports a non-active suite by id instead of the active one', async () => {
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
					{
						id: 'suite-rest',
						name: 'Rest Export Pet',
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {
							idle: 'asset://local/uploads/v2-rest.webp',
						},
						appearanceRefs: {
							idle: { type: 'user', assetId: 'user:upload/v2-rest' },
							working: { type: 'system', assetId: 'default-pet/working' },
						},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
					},
				],
			},
		});

		const archiveBytes = await exportActivePetSuitePackageArchive(
			preferences,
			createDriver(),
			'suite-rest',
		);

		expect(archiveBytes).not.toBeNull();
		const bundle = archiveBytes
			? await parsePetSuitePackageArchive(archiveBytes)
			: null;

		expect(bundle?.manifest.suite).toMatchObject({
			name: 'Rest Export Pet',
			appearanceRefs: {
				idle: { type: 'package', assetId: 'idle' },
				working: { type: 'system', assetId: 'default-pet/working' },
			},
		});
		expect(bundle?.manifest.assets).toEqual({
			idle: {
				path: 'assets/idle.webp',
				mime: 'image/webp',
				size: WEBP_BYTES.byteLength,
			},
		});
		expect(bundle?.assets.idle.bytes).toEqual(WEBP_BYTES);
	});

	it('returns null when exporting an unknown suite id', async () => {
		const preferences = sanitizePetPreferences({});

		await expect(
			exportActivePetSuitePackageArchive(preferences, createDriver(), 'missing-suite'),
		).resolves.toBeNull();
	});

	it('exports the suite chat stage profile inside the manifest', async () => {
		const preferences = sanitizePetPreferences({
			suiteLibrary: {
				activeSuiteId: 'suite-stage',
				suites: [
					{
						id: 'suite-stage',
						name: 'Stage Export Pet',
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
						chatStage: { schemaVersion: 1, scaleMultiplier: 1.4, offsetX: 0.2, offsetY: -0.3 },
					},
				],
			},
		});

		const archiveBytes = await exportActivePetSuitePackageArchive(preferences, createDriver());

		expect(archiveBytes).not.toBeNull();
		const bundle = archiveBytes ? await parsePetSuitePackageArchive(archiveBytes) : null;

		expect(bundle?.manifest.suite.chatStage).toEqual({
			schemaVersion: 1,
			scaleMultiplier: 1.4,
			offsetX: 0.2,
			offsetY: -0.3,
		});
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
      appearanceRefs: {
        idle: { type: 'package', assetId: 'idle' },
        working: { type: 'system', assetId: 'default-pet/working' },
      },
    });
    expect(bundle?.manifest.assets).toEqual({
      idle: {
        path: 'assets/idle.webp',
        mime: 'image/webp',
        size: WEBP_BYTES.byteLength,
      },
    });
    expect(bundle?.assets.idle.bytes).toEqual(WEBP_BYTES);
    expect(bundle?.manifest.metadata).toMatchObject({
      id: 'custom-export-pet',
      name: 'Custom Export Pet',
    });
  });

  it('exports the suite knowledge skill while stripping the private memory summary from persona', async () => {
    const preferences = sanitizePetPreferences({
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      galleryItems: [],
      gallerySystemItemNames: {},
      dividerPercent: 35,
      suiteLibrary: {
        activeSuiteId: 'suite-lore',
        suites: [
          {
            id: 'suite-lore',
            name: 'Lore Export Pet',
            restConfig: DEFAULT_PET_REST_CONFIG,
            appearanceSources: {},
            appearanceRefs: {},
            actionEditorActionGroupSettings: {},
            createdActionGroups: [],
            aiPersona: {
              schemaVersion: 1,
              identity: { name: '小火花' },
              soul: { coreTraits: ['温柔'] },
              speechStyle: { tone: '元气' },
              memorySummary: '主人喜欢在深夜被提醒喝水。',
            },
            knowledgeSkill: {
              schemaVersion: 1,
              kind: 'lore',
              text: '# 星穹列车\n\n流萤的虚构经历。',
              source: '作者手记',
              spoilerPolicy: 'safe',
            },
          },
        ],
      },
    });

    const archiveBytes = await exportActivePetSuitePackageArchive(preferences, createDriver());

    expect(archiveBytes).not.toBeNull();
    const bundle = await parsePetSuitePackageArchive(archiveBytes!);

    expect(bundle?.manifest.suite.knowledgeSkill).toEqual({
      schemaVersion: 1,
      kind: 'lore',
      text: '# 星穹列车\n\n流萤的虚构经历。',
      source: '作者手记',
      spoilerPolicy: 'safe',
    });
    expect(bundle?.manifest.suite.aiPersona).toMatchObject({
      identity: { name: '小火花' },
    });
    expect(bundle?.manifest.suite.aiPersona).not.toHaveProperty('memorySummary');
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

  it.each([
    'data:image/png;base64,YnJva2Vu',
    'data:image/jpeg;base64,YnJva2Vu',
    '/missing.png',
  ])('fails export instead of omitting an unresolvable gallery image: %s', async (src) => {
    const preferences = sanitizePetPreferences({
      galleryItems: [{ id: 'legacy-upload', name: 'Legacy', originalImageName: 'legacy.png', userImageName: '', src }],
    });
    await expect(exportActivePetSuitePackageArchive(preferences, createDriver())).resolves.toBeNull();
  });

  it('exports canonical v2 action groups and routes from canonical v2 storage', async () => {
    const preferences = sanitizePetPreferences({
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      galleryItems: [],
      gallerySystemItemNames: {},
      dividerPercent: 35,
      suiteLibrary: {
        activeSuiteId: 'suite-v2',
        suites: [
          {
            id: 'suite-v2',
            name: 'V2 Export Pet',
            restConfig: DEFAULT_PET_REST_CONFIG,
            appearanceSources: {},
            appearanceRefs: {},
            actionEditorActionGroupSettings: {},
            actionGroups: [],
            createdActionGroups: [],
            actionGroupMaterialPools: [],
            actionGroupsV2: {
              version: 2,
              groups: [
                {
                  id: 'user-rest-v2',
                  source: 'user',
                  lifecycle: { state: 'active' },
                  display: { name: 'V2 Rest' },
                  behavior: {
                    stateGroupId: 'free-activity',
                    trigger: { triggerRef: 'scheduler.free-activity' },
                    motion: { selectedAppliedActionId: 'expression-angry-pop' },
                    duration: { type: 'fixed', durationMs: 6_500 },
                    returnTarget: { type: 'idle' },
                  },
                  visual: {
                    slotRef: 'rest-phone',
                    materialPool: {
                      coverMaterialId: 'mat_v2_rest',
                      materials: [
                        {
                          id: 'mat_v2_rest',
                          assetRef: { type: 'user', assetId: 'user:upload/v2-rest' },
                          enabled: true,
                          label: 'V2 Rest Image',
                        },
                      ],
                    },
                  },
                },
              ],
            },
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

    expect(bundle?.manifest.suite.actionGroups).toEqual({
      version: 2,
      groups: [
        {
          id: 'user-rest-v2',
          source: 'user',
          lifecycle: { state: 'active' },
          display: { name: 'V2 Rest' },
          behavior: {
            stateGroupId: 'free-activity',
            trigger: { triggerRef: 'scheduler.free-activity' },
            motion: { selectedAppliedActionId: 'expression-angry-pop' },
            duration: { type: 'fixed', durationMs: 6_500 },
            returnTarget: { type: 'idle' },
          },
          visual: {
            slotRef: 'rest-phone',
            materialPool: {
              coverMaterialId: 'mat_v2_rest',
              materials: [
                {
                  id: 'mat_v2_rest',
                  assetRef: { type: 'package', assetId: 'v2-rest' },
                  enabled: true,
                  label: 'V2 Rest Image',
                },
              ],
            },
          },
        },
      ],
    });
    expect(bundle?.manifest.suite.actionRoutes.routes).toEqual([
      {
        id: 'route:scheduler.free-activity',
        trigger: { token: 'scheduler.free-activity' },
        selection: {
          type: 'pool',
          actionGroupIds: ['user-rest-v2'],
          policy: 'shuffle-bag',
          avoidImmediateRepeat: true,
        },
        completion: { type: 'return', target: 'idle' },
      },
    ]);
    expect(bundle?.manifest.assets['v2-rest']).toEqual({
      path: 'assets/v2-rest.webp',
      mime: 'image/webp',
      size: WEBP_BYTES.byteLength,
    });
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
        size: WEBP_BYTES.byteLength,
      },
    });
    expect(bundle?.manifest.suite.galleryItems[0]).not.toHaveProperty('src');
    expect(bundle?.manifest.suite.galleryItems[0]).not.toHaveProperty('assetId');
    expect(bundle?.manifest.suite.galleryItems[0]).not.toHaveProperty('suiteId');
  });

  it('packages action group material assets even when gallery membership is missing', async () => {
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

    const exportedGroup = bundle?.manifest.suite.actionGroups.groups.find(
      (group) => group.id === 'user-rest-phone-custom',
    );
    expect(exportedGroup?.visual.materialPool.materials).toEqual([
      expect.objectContaining({
        assetRef: { type: 'package', assetId: 'custom-idle' },
      }),
    ]);
    expect(exportedGroup).not.toHaveProperty('imageSrc');
    expect(bundle?.manifest.assets).toEqual({
      'custom-idle': {
        path: 'assets/custom-idle.webp',
        mime: 'image/webp',
        size: WEBP_BYTES.byteLength,
      },
    });
  });
});
