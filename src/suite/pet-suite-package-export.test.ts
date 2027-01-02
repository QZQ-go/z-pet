import { describe, expect, it } from 'vitest';
import { sanitizePetPreferences } from '../state/pet-preferences';
import { resolveSuiteIdleMotionStyle } from '../state/pet-builtin-idle-motion';
import { createEditablePetPreferences } from '../state/editable-pet-test-fixture';
import { deleteActionEditorActionGroupFromPreferences } from '../state/pet-preferences-service-state';
import { createSuiteScopedGalleryItems } from '../console/panels';
import { planSuiteGalleryContaminationRepair } from '../state/pet-suite-gallery-contamination-repair';
import { DEFAULT_PET_REST_CONFIG } from '../runtime/pet-runtime-contract';
import { parsePetSuitePackageArchive } from './pet-suite-package-archive';
import { createSystemBackedPetSuiteManifest } from './pet-suite-package-factory';
import { createPetSuitePackageBundle } from './pet-suite-package-bundle';
import {
  exportActivePetSuitePackageArchive,
  importPetSuitePackageBundleWithResult,
} from '../state/pet-preferences-package-io';
import type { PetSuitePackageExportDriver } from './pet-suite-package-export';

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
		manifest.suite.interactionProfile = { origin: 'hatch-profile', relationship: 'Trusted colleague', upperBodyClick: 'observe', freeActivity: ['free-activity'], forbiddenStates: ['shy'] };
		manifest.suite.idleMotionStyle = 'vertical';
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
		expect(roundtrip?.manifest.suite.idleMotionStyle).toBe('vertical');
		expect(roundtrip?.manifest.suite.actionGroups).toEqual(manifest.suite.actionGroups);
		expect(roundtrip?.manifest.suite.actionRoutes).toEqual(manifest.suite.actionRoutes);

		const changedInterval = await exportActivePetSuitePackageArchive(
			{ ...imported.preferences, freeActivityIntervalSeconds: 60 },
			createDriver(),
			imported.importedSuiteId,
		);
		const changedPackage = await parsePetSuitePackageArchive(changedInterval!);
		expect(changedPackage?.manifest.suite).toEqual(roundtrip?.manifest.suite);
	});

	// Packages keep the compatible encoding: sway is omitted, so a hand-picked
	// sway and a never-chosen suite both read back as "plays sway" elsewhere.
	it('omits an explicit sway from v3 and v4 packages while they keep playing sway after a roundtrip', async () => {
		const userAssetDriver = {
			async readIndexJson() { return null; }, async writeIndexJson() {}, async writeAssetFile(path: string) { return path; },
			async deleteAssetFile() {}, assetPathToSrc(path: string) { return 'asset://localhost/' + path; },
		};

		// v3: a pure-image suite.
		const v3Preferences = sanitizePetPreferences({ suiteLibrary: { activeSuiteId: 'suite-sway', suites: [{
			id: 'suite-sway', name: 'Sway Suite', idleMotionStyle: 'sway',
			appearanceSources: { idle: 'asset://local/uploads/custom-idle.webp' },
			appearanceRefs: { idle: { type: 'user', assetId: 'user:upload/custom-idle' } },
			actionEditorActionGroupSettings: {}, createdActionGroups: [], galleryItems: [],
		}] } });
		expect(v3Preferences.suiteLibrary.suites.find((suite) => suite.id === 'suite-sway')?.idleMotionStyle).toBe('sway');
		const v3Bundle = await parsePetSuitePackageArchive((await exportActivePetSuitePackageArchive(v3Preferences, createDriver()))!);
		expect(v3Bundle?.manifest.version).toBe(3);
		expect(v3Bundle?.manifest.suite).not.toHaveProperty('idleMotionStyle');
		const v3Imported = await importPetSuitePackageBundleWithResult(sanitizePetPreferences({}), v3Bundle!, userAssetDriver,
			{ createPackageInstanceId: () => 'sway-v3' });
		if (v3Imported.status !== 'imported') throw new Error('Expected v3 import');
		const v3Received = v3Imported.preferences.suiteLibrary.suites.find((suite) => suite.id === v3Imported.importedSuiteId)!;
		expect(v3Received).not.toHaveProperty('idleMotionStyle');
		expect(resolveSuiteIdleMotionStyle(v3Received, v3Imported.preferences)).toBe('sway');

		// v4: the bundled template with clips.
		const v4Preferences = createEditablePetPreferences({ idleMotionStyle: 'sway' });
		const v4Bundle = await parsePetSuitePackageArchive((await exportActivePetSuitePackageArchive(v4Preferences, createDriver()))!);
		expect(v4Bundle?.manifest.version).toBe(4);
		expect(v4Bundle?.manifest.suite).not.toHaveProperty('idleMotionStyle');
		let index: string | null = null;
		const v4Imported = await importPetSuitePackageBundleWithResult(sanitizePetPreferences({}), v4Bundle!, {
			async readIndexJson() { return index; }, async writeIndexJson(value) { index = value; },
			async writeAssetFile(path) { return path; }, async deleteAssetFile() {},
			assetPathToSrc(path: string) { return 'asset://localhost/' + path; },
		}, { createPackageInstanceId: () => 'sway-v4' });
		if (v4Imported.status !== 'imported') throw new Error('Expected v4 import');
		const v4Received = v4Imported.preferences.suiteLibrary.suites.find((suite) => suite.id === v4Imported.importedSuiteId)!;
		expect(v4Received).not.toHaveProperty('idleMotionStyle');
		expect(resolveSuiteIdleMotionStyle(v4Received, v4Imported.preferences)).toBe('sway');
	}, 60_000);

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
		const suite = preferences.suiteLibrary.suites.find(item => item.id === 'identity')!;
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
		preferences.suiteLibrary.suites.find(item => item.id === 'orphan')!.galleryItems = [];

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
		expect(bundle?.manifest.suite).not.toHaveProperty('provenance');
		expect(bundle?.manifest.suite).not.toHaveProperty('id');
		expect(bundle?.manifest.suite.appearanceRefs).toMatchObject({
			idle: { type: 'system', assetId: 'default-pet/idle' },
			working: { type: 'system', assetId: 'default-pet/working' },
		});
		expect(bundle?.manifest.version).toBe(4);
		expect(Object.keys(bundle!.assets)).toHaveLength(170);
		expect(bundle!.manifest.suite.clips!.ice.entryIdleSha256).toBe(bundle!.manifest.suite.clips!.sleep.idleSha256);
		expect(bundle!.manifest.suite.clips!.phone.entryIdleSha256).toBe(bundle!.manifest.suite.clips!.sleep.idleSha256);
		expect(bundle!.manifest.suite.clips!.butterfly.entryIdleSha256).toBe(bundle!.manifest.suite.clips!.sleep.idleSha256);
		expect(Object.keys(bundle!.manifest.suite.clips!).sort()).toEqual(['butterfly', 'head-pat', 'ice', 'look', 'phone', 'sleep', 'stretch']);
		for (const clip of Object.values(bundle!.manifest.suite.clips!)) {
			expect(clip.pages).toHaveLength(clip.frameCount / 6);
			expect(clip.pages.every(id => bundle?.assets[id].mime === 'image/webp')).toBe(true);
		}
		expect(JSON.stringify(bundle!.manifest)).not.toMatch(/motion\/|hit\.bin/);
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

	// This full-template round trip includes pixel validation of all 170 bundled sheets.
	it('exports the suite speech pose config and keeps it through an import roundtrip', async () => {
		const speechPose = { version: 1 as const, actionGroupIds: ['idle', 'feedback-shy'], frequency: 'paragraph' as const };
		const preferences = createEditablePetPreferences({ speechPose });
		const template = preferences.suiteLibrary.suites[1];

		const archiveBytes = await exportActivePetSuitePackageArchive(preferences, createDriver());
		expect(archiveBytes).not.toBeNull();
		const bundle = archiveBytes ? await parsePetSuitePackageArchive(archiveBytes) : null;
		expect(bundle?.manifest.suite.speechPose).toEqual(speechPose);

		let index: string | null = null;
		const imported = await importPetSuitePackageBundleWithResult(sanitizePetPreferences({}), bundle!, {
			async readIndexJson() { return index; }, async writeIndexJson(value) { index = value; },
			async writeAssetFile(path) { return path; }, async deleteAssetFile() {},
			assetPathToSrc(path: string) { return 'asset://localhost/' + path; },
		}, { createPackageInstanceId: () => 'speech-pose-roundtrip', trustImportedPersona: true });
		expect(imported.status).toBe('imported');
		if (imported.status !== 'imported') throw new Error('Expected import');
		const received = imported.preferences.suiteLibrary.suites.find((suite) => suite.id === imported.importedSuiteId)!;
		expect(received.speechPose).toEqual(speechPose);
		expect(received.avatar).toEqual(template.avatar);
		expect(received.aiPersona).toEqual(template.aiPersona);
		expect(Object.values(received.clips!).flatMap(clip => clip.pages)).toHaveLength(170);
		expect(received.clips!['head-pat']).toMatchObject({ kind: 'idle', frameCount: 60 });
		expect(received.clips!.ice.entryIdleSha256).toBe(template.clips!.sleep.idleSha256);
		expect(received.clips!.phone.entryIdleSha256).toBe(template.clips!.sleep.idleSha256);
		expect(received.clips!.butterfly.entryIdleSha256).toBe(template.clips!.sleep.idleSha256);
		expect(received.clips!.ice.pages.every(page => page.type === 'user')).toBe(true);
		expect(received.galleryItems).toHaveLength(template.galleryItems.length);
	}, 60_000);

	it('leaves the speech pose absent when the suite never configured one', async () => {
		const archiveBytes = await exportActivePetSuitePackageArchive(sanitizePetPreferences({}), createDriver());

		const bundle = await parsePetSuitePackageArchive(archiveBytes!);
		expect(bundle?.manifest.suite).not.toHaveProperty('speechPose');
	});

	it('prunes speaking candidates whose group no longer exists instead of failing the export', async () => {
		const preferences = createEditablePetPreferences({
			// Local data tolerates stale candidates until pruned; the package
			// may only reference declared groups, so the export drops them.
			speechPose: { version: 1, actionGroupIds: ['idle', 'deleted-group', 'feedback-shy'], frequency: 'reply' },
		});

		const afterDelete = deleteActionEditorActionGroupFromPreferences(preferences, 'feedback-shy');
		const archiveBytes = await exportActivePetSuitePackageArchive(afterDelete, createDriver());

		expect(archiveBytes).not.toBeNull();
		const bundle = archiveBytes ? await parsePetSuitePackageArchive(archiveBytes) : null;
		expect(bundle?.manifest.suite.actionGroups.groups.find((group) => group.id === 'feedback-shy')?.lifecycle.state).toBe('removed');
		expect(bundle?.manifest.suite.speechPose).toEqual({ version: 1, actionGroupIds: ['idle'], frequency: 'reply' });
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
              soul: { personality: "温柔" },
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
    const preferences = createEditablePetPreferences({
      galleryItems: [{ id: 'legacy-upload', name: 'Legacy', originalImageName: 'legacy.png', userImageName: '', src }],
    });
    expect(preferences.galleryItems).toHaveLength(1);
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
                    slotRef: 'free-activity',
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
            slotRef: 'free-activity',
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

    expect(preferences.suiteLibrary.suites.find(item => item.id === 'suite-custom')!.galleryItems).toEqual([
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
                visualSlot: 'free-activity',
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

const REPAIR_AVATAR_REF = { type: 'user' as const, assetId: 'user:upload/avatar-fixture-0144' };
const REPAIR_SOURCE_REF = { type: 'user' as const, assetId: 'user:upload/avatar-source-fixture-0144' };
const REPAIR_HISTORY_REF = { type: 'user' as const, assetId: 'user:upload/avatar-history-0144' };

const REPAIR_ASSET_SOURCES: Record<string, string> = {
  [REPAIR_AVATAR_REF.assetId]: '/assets/avatar-fixture.webp',
  [REPAIR_SOURCE_REF.assetId]: '/assets/avatar-source-fixture.webp',
  [REPAIR_HISTORY_REF.assetId]: '/assets/avatar-history.webp',
};

function createRepairMember(ref: { assetId: string }, name: string, originalImageName: string) {
  return {
    id: ref.assetId,
    assetRef: { ...ref },
    assetId: ref.assetId,
    name,
    originalImageName,
    userImageName: '',
    src: REPAIR_ASSET_SOURCES[ref.assetId],
  };
}

function createRepairExportDriver(): PetSuitePackageExportDriver {
  return {
    async readIndexJson() {
      return JSON.stringify({
        version: 1,
        assets: Object.entries(REPAIR_ASSET_SOURCES).map(([assetId, src]) => ({
          assetId,
          src: `asset://local${src}`,
          mime: 'image/webp',
          size: WEBP_BYTES.byteLength,
          source: 'upload',
        })),
      });
    },
    async readAssetBytes() {
      return WEBP_BYTES;
    },
  };
}

function createContaminatedGalleryPreferences() {
  const base = createEditablePetPreferences();
  const template = base.suiteLibrary.suites[1];
  const ownerGalleryItems = [
    createRepairMember(REPAIR_AVATAR_REF, 'Avatar', 'avatar.png'),
    createRepairMember(REPAIR_SOURCE_REF, 'Avatar source', 'avatar-source.png'),
    createRepairMember(REPAIR_HISTORY_REF, 'Avatar', 'avatar.png'),
  ];

  return sanitizePetPreferences({
    ...base,
    suiteLibrary: {
      activeSuiteId: template.id,
      suites: [
        {
          ...template,
          galleryItems: [...template.galleryItems, ...ownerGalleryItems.map((item) => ({ ...item }))],
        },
        {
          ...template,
          id: 'suite-firefly',
          name: 'Q版流萤',
          provenance: { type: 'user' },
          avatar: {
            schemaVersion: 1,
            assetRef: { ...REPAIR_AVATAR_REF },
            source: {
              assetRef: { ...REPAIR_SOURCE_REF },
              crop: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 },
            },
          },
          galleryItems: ownerGalleryItems.map((item) => ({ ...item })),
        },
      ],
    },
  });
}

describe('pet-suite-package-export suite gallery contamination boundary (ZP-2026-0144)', () => {
  it('drops leaked avatar residue from the reloaded user suite export while the owner suite keeps its candidates', async () => {
    const contaminated = createContaminatedGalleryPreferences();

    // 污染状态下导出的用户套组资产清单会带上流萤的头像。
    const contaminatedArchive = await exportActivePetSuitePackageArchive(
      contaminated,
      createRepairExportDriver(),
      'user-suite',
    );
    const contaminatedBundle = await parsePetSuitePackageArchive(contaminatedArchive!);
    const packageAvatarIds = ['avatar-fixture-0144', 'avatar-source-fixture-0144', 'avatar-history-0144'];
    expect(contaminatedBundle?.manifest.suite.galleryItems.map(item => item.assetRef?.assetId))
      .toEqual(expect.arrayContaining(packageAvatarIds));

    const plan = planSuiteGalleryContaminationRepair(contaminated, [
      {
        evidenceId: 'evidence-avatar',
        contaminatedSuiteId: 'user-suite',
        ownerSuiteId: 'suite-firefly',
        itemId: REPAIR_AVATAR_REF.assetId,
        assetRef: { ...REPAIR_AVATAR_REF },
      },
      {
        evidenceId: 'evidence-source',
        contaminatedSuiteId: 'user-suite',
        ownerSuiteId: 'suite-firefly',
        itemId: REPAIR_SOURCE_REF.assetId,
        assetRef: { ...REPAIR_SOURCE_REF },
      },
      {
        evidenceId: 'evidence-history',
        contaminatedSuiteId: 'user-suite',
        ownerSuiteId: 'suite-firefly',
        itemId: REPAIR_HISTORY_REF.assetId,
        assetRef: { ...REPAIR_HISTORY_REF },
      },
    ]);
    expect(plan.changed).toBe(true);

    // 重新加载路径：sanitize 两次仍不把已删除的残留带回来。
    const reloaded = sanitizePetPreferences(plan.nextPreferences);
    const reloadedAgain = sanitizePetPreferences(reloaded);
    expect(
      reloadedAgain.suiteLibrary.suites
        .find((suite) => suite.id === 'user-suite')!.galleryItems
        .map((item) => item.id),
    ).not.toEqual(expect.arrayContaining([
      REPAIR_AVATAR_REF.assetId,
      REPAIR_SOURCE_REF.assetId,
      REPAIR_HISTORY_REF.assetId,
    ]));

    const repairedArchive = await exportActivePetSuitePackageArchive(
      reloadedAgain,
      createRepairExportDriver(),
      'user-suite',
    );
    const repairedBundle = await parsePetSuitePackageArchive(repairedArchive!);
    expect(repairedBundle?.manifest.suite.galleryItems.filter(item =>
      packageAvatarIds.includes(item.assetRef?.assetId ?? ''))).toEqual([]);

    // 源套组仍可导出当前头像与历史头像候选。
    const ownerArchive = await exportActivePetSuitePackageArchive(
      reloadedAgain,
      createRepairExportDriver(),
      'suite-firefly',
    );
    const ownerBundle = await parsePetSuitePackageArchive(ownerArchive!);
    expect(ownerBundle?.manifest.suite.galleryItems.map(item => item.assetRef?.assetId)).toEqual(packageAvatarIds);
    expect(ownerBundle?.manifest.suite.galleryItems.map(item => item.id)).toEqual(packageAvatarIds.map(id => 'gallery-' + id));
    expect(ownerBundle?.manifest.suite.avatar?.assetRef).toEqual({
      type: 'package',
      assetId: expect.any(String),
    });
  });

  it('hides only the suite-owned avatar-derived assets instead of masking contamination', () => {
    const contaminated = createContaminatedGalleryPreferences();
    const affectedSuite = contaminated.suiteLibrary.suites.find((suite) => suite.id === 'user-suite')!;
    const ownerSuite = contaminated.suiteLibrary.suites.find((suite) => suite.id === 'suite-firefly')!;

    // 受影响的套组没有把该资产用作当前头像，隐藏规则不会掩盖污染。
    expect(createSuiteScopedGalleryItems(affectedSuite).map((item) => item.id)).toEqual(
      expect.arrayContaining([REPAIR_AVATAR_REF.assetId, REPAIR_SOURCE_REF.assetId]),
    );
    // 归属套组按自己的当前头像隐藏成品与裁切源，历史头像候选仍然可见。
    expect(createSuiteScopedGalleryItems(ownerSuite).map((item) => item.id)).toEqual([
      REPAIR_HISTORY_REF.assetId,
    ]);
    const withIdleSource = { ...ownerSuite, appearanceRefs: { idle: REPAIR_SOURCE_REF } };
    expect(createSuiteScopedGalleryItems(withIdleSource).map((item) => item.id)).toEqual([
      REPAIR_SOURCE_REF.assetId,
      REPAIR_HISTORY_REF.assetId,
    ]);
  });
});

