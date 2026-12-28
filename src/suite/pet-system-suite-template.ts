import { createDefaultPetAiPersona } from '../ai/pet-ai-persona';
import {
  createDefaultPetActionEditorSuiteActionGroups,
  isBuiltInActionEditorActionGroupId,
  type PetActionEditorCreatedActionGroupInput,
  type PetActionEditorSuiteActionGroupInput,
} from './pet-action-editor-model';
import { DEFAULT_PET_REST_CONFIG, DEFAULT_PET_SCHEDULER_CONFIG } from '../runtime/pet-runtime-contract';
import {
  DEFAULT_SYSTEM_ACTION_GROUP_MATERIAL_ASSET_IDS,
  DEFAULT_SYSTEM_ASSET_IDS,
  DEFAULT_SYSTEM_AVATAR_ASSET_ID,
} from '../asset-store/pet-asset-registry';
import { materializePetSuiteActionGroupsV2, projectPetSuiteActionGroupsV2 } from './pet-action-group-v2';
import {
  DEFAULT_PET_SUITE_ID,
  DEFAULT_PET_SUITE_NAME,
  DEFAULT_SYSTEM_SUITE_TEMPLATE_ID,
  DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
  type SuiteAppearanceRefs,
} from './pet-suite-model';
import { DEFAULT_PET_TRIGGER_BINDINGS } from './pet-trigger-bindings';
import type { PetActionGroupMaterialPool, PetGalleryItem, PetSuite } from './pet-suite-model';

export function createDefaultSystemSuiteAppearanceRefs(): SuiteAppearanceRefs {
  return Object.fromEntries(
    Object.entries(DEFAULT_SYSTEM_ASSET_IDS).map(([slot, assetId]) => [
      slot,
      { type: 'system', assetId },
    ]),
  ) as SuiteAppearanceRefs;
}

export function createDefaultSystemSuiteActionGroups(
  options: Parameters<typeof createDefaultPetActionEditorSuiteActionGroups>[0],
): PetActionEditorSuiteActionGroupInput[] {
	const defaultFreeActivityDisplay: Record<string, { name: string; description: string }> = {
		"rest-phone": { name: "玩手机", description: "小 Z 闲下来时看看手机。" },
		"rest-tiptoe": { name: "踮脚张望", description: "小 Z 踮起脚四处张望。" },
		"rest-popsicle": { name: "吃冰棍", description: "小 Z 坐下来吃一支冰棍。" },
	};

  return createDefaultPetActionEditorSuiteActionGroups(options).map((group) => (
    isBuiltInActionEditorActionGroupId(group.id)
      ? {
          ...group,
          ...(defaultFreeActivityDisplay[group.id] ?? {}),
          assetRef: {
            type: 'system',
            assetId: DEFAULT_SYSTEM_ACTION_GROUP_MATERIAL_ASSET_IDS[group.id]?.[0]
              ?? DEFAULT_SYSTEM_ASSET_IDS[group.visualSlot],
          },
        }
      : group
  ));
}

export function createDefaultSystemSuiteActionGroupMaterialPools(): PetActionGroupMaterialPool[] {
  return Object.entries(DEFAULT_SYSTEM_ACTION_GROUP_MATERIAL_ASSET_IDS).map(([actionGroupId, assetIds]) => ({
    actionGroupId,
    coverAssetRef: { type: 'system', assetId: assetIds[0] },
    materialRefs: assetIds.map((assetId) => ({
      assetRef: { type: 'system', assetId },
      enabled: true,
    })),
  }));
}

export function createDefaultSystemSuiteGalleryItems(suiteId = DEFAULT_PET_SUITE_ID): PetGalleryItem[] {
  return Object.entries(DEFAULT_SYSTEM_ASSET_IDS).map(([slot, assetId]) => ({
    id: `${suiteId}-system-${slot}`,
    assetId,
    name: slot,
    originalImageName: `${slot}.webp`,
    userImageName: '',
    src: '',
    suiteId,
  }));
}

export interface SystemSuiteTemplate {
  id: string;
  version: number;
  createWorkingSuite(overrides?: Partial<Pick<PetSuite, 'id' | 'name'>>): PetSuite;
}

export const DEFAULT_SYSTEM_SUITE_TEMPLATE: SystemSuiteTemplate = {
  id: DEFAULT_SYSTEM_SUITE_TEMPLATE_ID,
  version: DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
  createWorkingSuite(overrides = {}) {
    const defaultPersona = createDefaultPetAiPersona();
    // The template owns its avatar through the suite asset ref. Keep the
    // legacy persona field absent so new saves cannot reintroduce a display
    // fallback from persona.identity.avatarSrc.
    const { avatarSrc: _legacyAvatarSrc, ...defaultIdentity } = defaultPersona.identity;
    const templatePersona = {
      ...defaultPersona,
      identity: defaultIdentity,
    };
    const appearanceRefs = createDefaultSystemSuiteAppearanceRefs();
    const actionEditorActionGroupSettings = {};
    // This is editable artwork owned by the 小 Z template. Keeping it out of
    // the global defaults avoids seeding 小 Z into older or imported pets.
    const hoverAssetIds = [
      DEFAULT_SYSTEM_ASSET_IDS['expression-happy'],
      DEFAULT_SYSTEM_ASSET_IDS['expression-confused'],
      DEFAULT_SYSTEM_ASSET_IDS['feedback-shy'],
    ];
    const hoverGroup: PetActionEditorCreatedActionGroupInput = {
      id: 'xiaoz-hover',
      name: '悬停回应',
      description: '鼠标停在小 Z 身上时，她会微笑着歪歪头。',
      stateGroupId: 'user-feedback',
      visualSlot: 'feedback-shy',
      assetRef: { type: 'system', assetId: hoverAssetIds[0] },
      durationMs: 2_000,
      selectedAppliedActionId: 'smug-tilt',
    };
    const createdActionGroups = [hoverGroup];
    const triggerBindings = { ...DEFAULT_PET_TRIGGER_BINDINGS, 'pet-hover': hoverGroup.id };
    const actionGroups = createDefaultSystemSuiteActionGroups({
      actionGroupSettings: actionEditorActionGroupSettings,
      createdActionGroups,
    });
    const actionGroupMaterialPools = createDefaultSystemSuiteActionGroupMaterialPools();
    actionGroupMaterialPools.push({
      actionGroupId: hoverGroup.id,
      coverAssetRef: { type: 'system', assetId: hoverAssetIds[0] },
      materialRefs: hoverAssetIds.map((assetId) => ({ assetRef: { type: 'system', assetId }, enabled: true })),
    });

    return {
      id: overrides.id ?? DEFAULT_PET_SUITE_ID,
      name: overrides.name ?? DEFAULT_PET_SUITE_NAME,
      provenance: {
        type: 'template-seeded',
        templateId: DEFAULT_SYSTEM_SUITE_TEMPLATE_ID,
        templateVersion: DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
      },
      schedulerConfig: { ...DEFAULT_PET_SCHEDULER_CONFIG },
      restConfig: { ...DEFAULT_PET_REST_CONFIG },
      appearanceSources: {},
      appearanceRefs,
      actionEditorActionGroupSettings,
      actionTemplatePlaybackVersion: 2,
      actionGroups,
      actionGroupsV2: materializePetSuiteActionGroupsV2(projectPetSuiteActionGroupsV2({
        provenance: {
          type: 'template-seeded',
          templateId: DEFAULT_SYSTEM_SUITE_TEMPLATE_ID,
          templateVersion: DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
        },
        appearanceRefs,
        actionEditorActionGroupSettings,
        actionGroups,
        actionGroupMaterialPools,
        triggerBindings,
      })),
      createdActionGroups,
      actionGroupMaterialPools,
      removedActionEditorActionGroupIds: [],
      triggerBindings,
      galleryItems: createDefaultSystemSuiteGalleryItems(overrides.id ?? DEFAULT_PET_SUITE_ID),
      avatar: {
        schemaVersion: 1,
        assetRef: { type: 'system', assetId: DEFAULT_SYSTEM_AVATAR_ASSET_ID },
      },
      aiPersona: templatePersona,
    };
  },
};

export const SYSTEM_SUITE_TEMPLATE_REGISTRY = {
  [DEFAULT_SYSTEM_SUITE_TEMPLATE.id]: DEFAULT_SYSTEM_SUITE_TEMPLATE,
} as const satisfies Record<string, SystemSuiteTemplate>;

export function getSystemSuiteTemplate(templateId: string): SystemSuiteTemplate | null {
  return SYSTEM_SUITE_TEMPLATE_REGISTRY[templateId] ?? null;
}

export function createDefaultTemplateSeededSuite(): PetSuite {
  return DEFAULT_SYSTEM_SUITE_TEMPLATE.createWorkingSuite();
}
