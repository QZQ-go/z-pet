import { createDefaultPetAiPersona } from '../ai/pet-ai-persona';
import {
  createDefaultPetActionEditorSuiteActionGroups,
  isBuiltInActionEditorActionGroupId,
  type PetActionEditorSuiteActionGroupInput,
} from '../suite/pet-action-editor-model';
import { DEFAULT_PET_REST_CONFIG, DEFAULT_PET_SCHEDULER_CONFIG } from '../runtime/pet-runtime-contract';
import {
  DEFAULT_SYSTEM_ACTION_GROUP_MATERIAL_ASSET_IDS,
  DEFAULT_SYSTEM_ASSET_IDS,
  DEFAULT_SYSTEM_AVATAR_ASSET_ID,
} from '../asset-store/pet-asset-registry';
import { materializePetSuiteActionGroupsV2, projectPetSuiteActionGroupsV2 } from '../suite/pet-action-group-v2';
import {
  DEFAULT_PET_SUITE_ID,
  DEFAULT_PET_SUITE_NAME,
  DEFAULT_SYSTEM_SUITE_TEMPLATE_ID,
  DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
  type SuiteAppearanceRefs,
} from './pet-preferences-types';
import { DEFAULT_PET_TRIGGER_BINDINGS } from './pet-trigger-bindings';
import type { PetActionGroupMaterialPool, PetGalleryItem, PetSuite } from './pet-preferences-types';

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
    const actionGroups = createDefaultSystemSuiteActionGroups({
      actionGroupSettings: actionEditorActionGroupSettings,
    });
    const actionGroupMaterialPools = createDefaultSystemSuiteActionGroupMaterialPools();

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
        triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
      })),
      createdActionGroups: [],
      actionGroupMaterialPools,
      removedActionEditorActionGroupIds: [],
      triggerBindings: { ...DEFAULT_PET_TRIGGER_BINDINGS },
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
