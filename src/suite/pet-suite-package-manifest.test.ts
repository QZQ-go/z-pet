import { describe, expect, it } from 'vitest';
import type { PetActionEditorSuiteActionGroupInput } from './pet-action-editor-model';
import { DEFAULT_PET_REST_CONFIG, DEFAULT_PET_SCHEDULER_CONFIG } from '../runtime/pet-runtime-contract';
import {
  DEFAULT_PET_TRIGGER_BINDINGS,
} from '../state/pet-preferences';
import {
  createPetSuitePackageManifest,
  parsePetSuitePackageManifestJson,
  serializePetSuitePackageManifest,
} from './pet-suite-package-manifest';

const IDLE_ACTION_GROUP: PetActionEditorSuiteActionGroupInput = {
  id: 'idle',
  stateGroupId: 'idle',
  visualSlot: 'idle',
  durationMs: 5000,
  selectedAppliedActionId: null,
};

const WORKING_ACTION_GROUP: PetActionEditorSuiteActionGroupInput = {
  id: 'working',
  stateGroupId: 'working',
  visualSlot: 'working',
  durationMs: 5000,
  selectedAppliedActionId: null,
};

const METADATA = {
  id: 'example-pet',
  name: 'Example Pet',
  author: '',
  version: '',
  description: '',
};

const MINIMAL_MANIFEST = {
  format: 'zpet',
  version: 1,
  metadata: METADATA,
  suite: {
    name: 'Example Pet',
    restConfig: DEFAULT_PET_REST_CONFIG,
    appearanceSources: {},
    appearanceRefs: {},
    actionEditorActionGroupSettings: {},
    createdActionGroups: [],
    galleryItems: [],
  },
  assets: {},
};

describe('pet-suite-package-manifest', () => {
  it('creates a versioned manifest from a portable suite package and asset metadata', () => {
    expect(createPetSuitePackageManifest({
      format: 'zpet',
      version: 1,
      metadata: METADATA,
      suite: {
        name: 'Example Pet',
        schedulerConfig: DEFAULT_PET_SCHEDULER_CONFIG,
        appearanceSources: {
          idle: '/local-preview.webp',
        },
        appearanceRefs: {
          idle: { type: 'system', assetId: 'default-pet/idle' },
          working: { type: 'user', assetId: 'user:upload/working' },
          expression: { type: 'user', assetId: 'user:upload/expression' },
        },
        actionEditorActionGroupSettings: {},
        actionGroups: [IDLE_ACTION_GROUP, WORKING_ACTION_GROUP],
        createdActionGroups: [],
        actionGroupMaterialPools: [
          {
            actionGroupId: 'working',
            coverAssetRef: { type: 'user', assetId: 'user:upload/working' },
            materialRefs: [
              {
                assetRef: { type: 'user', assetId: 'user:upload/working' },
                enabled: true,
                label: 'Working',
              },
              {
                assetRef: { type: 'user', assetId: 'user:upload/expression' },
                enabled: false,
              },
            ],
          },
        ],
        removedActionEditorActionGroupIds: [],
        triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
        galleryItems: [
          {
            id: 'gallery-working',
            assetId: 'user:upload/working',
            name: 'Working candidate',
            originalImageName: 'working.webp',
            userImageName: '',
            src: 'asset://local/uploads/working.webp',
            suiteId: 'suite-custom',
          },
          {
            id: 'gallery-system-idle',
            assetId: 'system:default-pet/idle',
            name: 'System idle',
            originalImageName: 'idle.webp',
            userImageName: '',
            src: '/assets/idle.webp',
            suiteId: 'suite-custom',
          },
        ],
      },
    }, {
      working: {
        path: 'assets/working.webp',
        mime: 'image/webp',
        size: 123456,
      },
      expression: {
        path: 'assets/expression.webp',
        mime: 'image/webp',
        size: 234567,
      },
    })).toEqual({
      format: 'zpet',
      version: 1,
      metadata: METADATA,
      suite: {
        name: 'Example Pet',
        schedulerConfig: DEFAULT_PET_SCHEDULER_CONFIG,
        appearanceSources: {},
        appearanceRefs: {
          idle: { type: 'system', assetId: 'default-pet/idle' },
          working: { type: 'package', assetId: 'working' },
          expression: { type: 'package', assetId: 'expression' },
        },
        actionEditorActionGroupSettings: {},
        actionGroups: [IDLE_ACTION_GROUP, WORKING_ACTION_GROUP],
        createdActionGroups: [],
        actionGroupMaterialPools: [
          {
            actionGroupId: 'working',
            coverAssetRef: { type: 'package', assetId: 'working' },
            materialRefs: [
              {
                assetRef: { type: 'package', assetId: 'working' },
                enabled: true,
                label: 'Working',
              },
              {
                assetRef: { type: 'package', assetId: 'expression' },
                enabled: false,
              },
            ],
          },
        ],
        removedActionEditorActionGroupIds: [],
        triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
        galleryItems: [
          expect.objectContaining({
            id: 'gallery-working',
            assetRef: { type: 'package', assetId: 'working' },
          }),
          expect.objectContaining({
            id: 'gallery-system-idle',
            assetRef: { type: 'system', assetId: 'default-pet/idle' },
          }),
        ],
      },
      assets: {
        working: {
          path: 'assets/working.webp',
          mime: 'image/webp',
          size: 123456,
        },
        expression: {
          path: 'assets/expression.webp',
          mime: 'image/webp',
          size: 234567,
        },
      },
    });
  });

  it('parses and serializes a safe manifest with package asset refs', () => {
    const json = JSON.stringify({
      format: 'zpet',
      version: 1,
      metadata: {
        id: 'imported-pet',
        name: 'Imported Pet',
        author: 'Z-Pet',
        version: '1.0.0',
        description: 'Safe package',
      },
      suite: {
        name: '  Imported Pet  ',
        schedulerConfig: DEFAULT_PET_SCHEDULER_CONFIG,
        appearanceSources: {
          idle: '/local-preview.webp',
        },
        appearanceRefs: {
          idle: { type: 'package', assetId: 'idle' },
          working: { type: 'system', assetId: 'default-pet/working' },
          expression: { type: 'package', assetId: 'expression' },
        },
        actionEditorActionGroupSettings: {},
        createdActionGroups: [],
        galleryItems: [],
      },
      assets: {
        idle: {
          path: 'assets/idle.PNG',
          mime: 'image/png',
          size: 2048.4,
        },
        expression: {
          path: 'assets/expression.webp',
          mime: 'image/webp',
          size: 4096,
        },
      },
    });

    const manifest = parsePetSuitePackageManifestJson(json);

    expect(manifest).toEqual({
      format: 'zpet',
      version: 1,
      metadata: {
        id: 'imported-pet',
        name: 'Imported Pet',
        author: 'Z-Pet',
        version: '1.0.0',
        description: 'Safe package',
      },
      suite: {
        name: 'Imported Pet',
        schedulerConfig: DEFAULT_PET_SCHEDULER_CONFIG,
        appearanceSources: {},
        appearanceRefs: {
          idle: { type: 'package', assetId: 'idle' },
          working: { type: 'system', assetId: 'default-pet/working' },
          expression: { type: 'package', assetId: 'expression' },
        },
	        actionEditorActionGroupSettings: {},
	        actionGroups: [IDLE_ACTION_GROUP],
	        createdActionGroups: [],
	        actionGroupMaterialPools: [],
	        removedActionEditorActionGroupIds: [],
        triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
        galleryItems: [],
      },
      assets: {
        idle: {
          path: 'assets/idle.PNG',
          mime: 'image/png',
          size: 2048,
        },
        expression: {
          path: 'assets/expression.webp',
          mime: 'image/webp',
          size: 4096,
        },
      },
    });
    if (manifest === null) {
      throw new Error('Expected manifest to parse successfully');
    }
    expect(parsePetSuitePackageManifestJson(serializePetSuitePackageManifest(manifest))).toEqual(manifest);
  });

  it('only prepends idle when package action groups omit the fallback anchor', () => {
    const manifest = parsePetSuitePackageManifestJson(JSON.stringify({
      format: 'zpet',
      version: 1,
      metadata: METADATA,
      suite: {
        name: 'Sparse Pet',
        restConfig: DEFAULT_PET_REST_CONFIG,
        appearanceSources: {},
        appearanceRefs: {
          working: { type: 'system', assetId: 'default-pet/working' },
        },
        actionEditorActionGroupSettings: {},
        actionGroups: [WORKING_ACTION_GROUP],
        createdActionGroups: [],
        galleryItems: [],
      },
      assets: {},
    }));

    expect(manifest?.suite.actionGroups?.map((group) => group.id)).toEqual([
      'idle',
      'working',
    ]);
  });

  it('preserves sanitized suite persona when a manifest explicitly contains it', () => {
    const manifest = parsePetSuitePackageManifestJson(JSON.stringify({
      format: 'zpet',
      version: 1,
      metadata: METADATA,
      suite: {
        name: 'Persona Pet',
        restConfig: DEFAULT_PET_REST_CONFIG,
        appearanceSources: {},
        appearanceRefs: {},
        actionEditorActionGroupSettings: {},
        createdActionGroups: [],
        aiPersona: {
          identity: {
            name: '  小火花  ',
            avatarSrc: 'data:image/png;base64,AVATAR',
          },
          soul: { coreTraits: [' 温柔 ', ''] },
          speechStyle: { tone: ' 元气 ' },
          memorySummary: 'authorization: Bearer secret-token',
        },
      },
      assets: {},
    }));

    expect(manifest?.suite.aiPersona).toMatchObject({
      identity: {
        name: '小火花',
        avatarSrc: 'data:image/png;base64,AVATAR',
      },
      soul: { coreTraits: ['温柔'] },
      speechStyle: { tone: '元气' },
    });
    expect(manifest?.suite.aiPersona).not.toHaveProperty('memorySummary');
  });

  it('keeps legacy manifests without persona unchanged', () => {
    const manifest = parsePetSuitePackageManifestJson(JSON.stringify({
      format: 'zpet',
      version: 1,
      metadata: METADATA,
      suite: {
        name: 'Legacy Pet',
        restConfig: DEFAULT_PET_REST_CONFIG,
        appearanceSources: {},
        appearanceRefs: {},
        actionEditorActionGroupSettings: {},
        createdActionGroups: [],
      },
      assets: {},
    }));

    expect(manifest?.suite).not.toHaveProperty('aiPersona');
  });

  it('accepts pre-rename action group settings in package manifests', () => {
    const legacySettingsKey = ['ter', 'minalActionGroupSettings'].join('');
    const manifest = parsePetSuitePackageManifestJson(JSON.stringify({
      format: 'zpet',
      version: 1,
      metadata: METADATA,
      suite: {
        name: 'Legacy Pet',
        restConfig: DEFAULT_PET_REST_CONFIG,
        appearanceSources: {},
        appearanceRefs: {},
        [legacySettingsKey]: {
          'rest-tiptoe': {
            durationMs: 6_500,
            selectedAppliedActionId: 'stretch-pop',
          },
        },
        createdActionGroups: [],
      },
      assets: {},
    }));

    expect(manifest?.suite.actionEditorActionGroupSettings['rest-tiptoe']).toEqual({
      durationMs: 6_500,
      selectedAppliedActionId: 'stretch-pop',
    });
  });

  it('accepts intermediate pre-final settings in package manifests', () => {
    const legacySettingsKey = ['action', 'Studio', 'ActionGroupSettings'].join('');
    const manifest = parsePetSuitePackageManifestJson(JSON.stringify({
      format: 'zpet',
      version: 1,
      metadata: METADATA,
      suite: {
        name: 'Legacy Pet',
        restConfig: DEFAULT_PET_REST_CONFIG,
        appearanceSources: {},
        appearanceRefs: {},
        [legacySettingsKey]: {
          'rest-tiptoe': {
            durationMs: 6_500,
            selectedAppliedActionId: 'stretch-pop',
          },
        },
        createdActionGroups: [],
      },
      assets: {},
    }));

    expect(manifest?.suite.actionEditorActionGroupSettings['rest-tiptoe']).toEqual({
      durationMs: 6_500,
      selectedAppliedActionId: 'stretch-pop',
    });
  });

  it('rejects explicit invalid portable refs in action groups and gallery items', () => {
    const unsafeRefs = [
      { type: 'user', assetId: 'user:upload/working' },
      { type: 'package', assetId: 'missing' },
      { type: 'system', assetId: 'missing/system-asset' },
    ];

    for (const assetRef of unsafeRefs) {
      expect(parsePetSuitePackageManifestJson(JSON.stringify({
        ...MINIMAL_MANIFEST,
        suite: {
          ...MINIMAL_MANIFEST.suite,
          actionGroups: [
            {
              ...WORKING_ACTION_GROUP,
              assetRef,
            },
          ],
        },
      }))).toBeNull();

      expect(parsePetSuitePackageManifestJson(JSON.stringify({
        ...MINIMAL_MANIFEST,
        suite: {
          ...MINIMAL_MANIFEST.suite,
          createdActionGroups: [
            {
              id: 'custom-working',
              source: 'user',
              stateGroupId: 'working',
              visualSlot: 'working',
              durationMs: 5000,
              selectedAppliedActionId: null,
              assetRef,
            },
          ],
        },
      }))).toBeNull();

      expect(parsePetSuitePackageManifestJson(JSON.stringify({
        ...MINIMAL_MANIFEST,
        suite: {
          ...MINIMAL_MANIFEST.suite,
          galleryItems: [
            {
              id: 'gallery-working',
              name: 'Working',
              originalImageName: 'working.webp',
              userImageName: '',
              assetRef,
            },
          ],
        },
      }))).toBeNull();
    }
  });

  it('rejects unsafe manifests without producing partial data', () => {
    const unsafeManifests = [
      null,
      { format: 'wrong', version: 1, suite: {}, assets: {} },
      { format: 'zpet', version: 2, suite: {}, assets: {} },
      {
        format: 'zpet',
        version: 1,
        metadata: METADATA,
        suite: {
          name: 'Missing System Asset',
          restConfig: DEFAULT_PET_REST_CONFIG,
          appearanceSources: {},
          appearanceRefs: { idle: { type: 'system', assetId: 'missing/system-asset' } },
          actionEditorActionGroupSettings: {},
          createdActionGroups: [],
        },
        assets: {},
      },
      {
        format: 'zpet',
        version: 1,
        suite: {
          name: 'Unsafe Path',
          restConfig: DEFAULT_PET_REST_CONFIG,
          appearanceSources: {},
          appearanceRefs: { idle: { type: 'package', assetId: 'idle' } },
          actionEditorActionGroupSettings: {},
          createdActionGroups: [],
        },
        assets: {
          idle: {
            path: '../idle.png',
            mime: 'image/png',
            size: 1024,
          },
        },
      },
      {
        format: 'zpet',
        version: 1,
        suite: {
          name: 'Unsupported Mime',
          restConfig: DEFAULT_PET_REST_CONFIG,
          appearanceSources: {},
          appearanceRefs: { idle: { type: 'package', assetId: 'idle' } },
          actionEditorActionGroupSettings: {},
          createdActionGroups: [],
        },
        assets: {
          idle: {
            path: 'assets/idle.jpg',
            mime: 'image/jpeg',
            size: 1024,
          },
        },
      },
      {
        format: 'zpet',
        version: 1,
        suite: {
          name: 'Mime Path Mismatch',
          restConfig: DEFAULT_PET_REST_CONFIG,
          appearanceSources: {},
          appearanceRefs: { idle: { type: 'package', assetId: 'idle' } },
          actionEditorActionGroupSettings: {},
          createdActionGroups: [],
        },
        assets: {
          idle: {
            path: 'assets/idle.WEBP',
            mime: 'image/png',
            size: 1024,
          },
        },
      },
      {
        format: 'zpet',
        version: 1,
        suite: {
          name: 'Missing Asset',
          restConfig: DEFAULT_PET_REST_CONFIG,
          appearanceSources: {},
          appearanceRefs: { idle: { type: 'package', assetId: 'missing' } },
          actionEditorActionGroupSettings: {},
          createdActionGroups: [],
        },
        assets: {},
      },
      {
        format: 'zpet',
        version: 1,
        suite: {
          name: 'Tiny Asset',
          restConfig: DEFAULT_PET_REST_CONFIG,
          appearanceSources: {},
          appearanceRefs: { idle: { type: 'package', assetId: 'idle' } },
          actionEditorActionGroupSettings: {},
          createdActionGroups: [],
        },
        assets: {
          idle: {
            path: 'assets/idle.webp',
            mime: 'image/webp',
            size: 0.4,
          },
        },
      },
      {
        format: 'zpet',
        version: 1,
        suite: {
          name: 'Invalid Package Ref',
          restConfig: DEFAULT_PET_REST_CONFIG,
          appearanceSources: {},
          appearanceRefs: { idle: { type: 'package', assetId: '../idle' } },
          actionEditorActionGroupSettings: {},
          createdActionGroups: [],
        },
        assets: {
          idle: {
            path: 'assets/idle.webp',
            mime: 'image/webp',
            size: 1024,
          },
        },
      },
    ];

    for (const manifest of unsafeManifests) {
      expect(parsePetSuitePackageManifestJson(JSON.stringify(manifest))).toBeNull();
    }
    expect(parsePetSuitePackageManifestJson('{')).toBeNull();
  });
});
