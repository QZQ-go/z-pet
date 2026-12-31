import { createSystemSuiteClips } from './pet-system-suite-clips';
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

// Free activities are clip-only in the default template. The still image is
// the idle pose: it is the clip entry/return anchor and the safe fallback when
// a clip cannot play, not a second performance of the same action.
const CLIP_ONLY_FREE_ACTIVITY_GROUP_IDS = new Set([
  'rest-phone',
  'rest-tiptoe',
  'rest-popsicle',
  'xiaoz-sleep',
  'xiaoz-stretch',
  'xiaoz-butterfly',
]);

function createClipOnlyFreeActivityAssetRef() {
  return { type: 'system' as const, assetId: DEFAULT_SYSTEM_ASSET_IDS.idle };
}

export function createDefaultSystemSuiteActionGroups(
  options: Parameters<typeof createDefaultPetActionEditorSuiteActionGroups>[0],
): PetActionEditorSuiteActionGroupInput[] {
	const defaultFreeActivityDisplay: Record<string, { name: string; description: string }> = {
		"rest-phone": { name: "玩手机", description: "小 Z 从背后掏出手机，走到沙发边坐下刷手机。" },
		"rest-tiptoe": { name: "踮脚张望", description: "小 Z 踮起脚四处张望。" },
		"rest-popsicle": { name: "吃冰棍", description: "小 Z 从背后掏出一支冰棍，咬一口被冰得发抖。" },
	};

  return createDefaultPetActionEditorSuiteActionGroups(options).map((group) => (
    isBuiltInActionEditorActionGroupId(group.id)
      ? {
          ...group,
          ...(defaultFreeActivityDisplay[group.id] ?? {}),
          assetRef: CLIP_ONLY_FREE_ACTIVITY_GROUP_IDS.has(group.id)
            ? createClipOnlyFreeActivityAssetRef()
            : {
                type: 'system',
                assetId: DEFAULT_SYSTEM_ACTION_GROUP_MATERIAL_ASSET_IDS[group.id]?.[0]
                  ?? DEFAULT_SYSTEM_ASSET_IDS[group.visualSlot],
              },
        }
      : group
  ));
}

export function createDefaultSystemSuiteActionGroupMaterialPools(): PetActionGroupMaterialPool[] {
  return Object.entries(DEFAULT_SYSTEM_ACTION_GROUP_MATERIAL_ASSET_IDS).map(([actionGroupId, assetIds]) => {
    const clipOnly = CLIP_ONLY_FREE_ACTIVITY_GROUP_IDS.has(actionGroupId);
    return {
      actionGroupId,
      coverAssetRef: clipOnly
        ? createClipOnlyFreeActivityAssetRef()
        : { type: 'system', assetId: assetIds[0] },
      materialRefs: clipOnly
        ? [{ assetRef: createClipOnlyFreeActivityAssetRef(), enabled: true }]
        : assetIds.map((assetId) => ({
            assetRef: { type: 'system', assetId },
            enabled: true,
          })),
    };
  });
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
    // Only seeding and an explicit reset create these bindings. The generic
    // pool factory is also used to repair older suites and must stay static.
    const idleClips = [
      { id: 'sleep', name: '打瞌睡', description: '小 Z 困得闭上眼睛，打起了瞌睡。', motion: 'sleepy-float' },
      { id: 'stretch', name: '伸懒腰', description: '小 Z 举起双手伸了个懒腰。', motion: 'soft-breath' },
    ];
    const butterflyGroup: PetActionEditorCreatedActionGroupInput = {
      id: 'xiaoz-butterfly',
      name: '扑蝴蝶',
      description: '小 Z 追着蝴蝶跑了一圈。',
      stateGroupId: 'free-activity',
      visualSlot: 'free-activity',
      assetRef: createClipOnlyFreeActivityAssetRef(),
      durationMs: DEFAULT_PET_REST_CONFIG.restDurationMs,
      selectedAppliedActionId: 'soft-breath',
    };
    const createdActionGroups: PetActionEditorCreatedActionGroupInput[] = [
      ...idleClips.map(({ id, name, description, motion }): PetActionEditorCreatedActionGroupInput => ({
        id: 'xiaoz-' + id, name, description, stateGroupId: 'free-activity', visualSlot: 'free-activity',
        assetRef: createClipOnlyFreeActivityAssetRef(),
        durationMs: DEFAULT_PET_REST_CONFIG.restDurationMs,
        selectedAppliedActionId: motion,
      })),
      butterflyGroup,
      hoverGroup,
    ];
    const triggerBindings = { ...DEFAULT_PET_TRIGGER_BINDINGS, 'pet-hover': hoverGroup.id };
    const actionGroups = createDefaultSystemSuiteActionGroups({
      actionGroupSettings: actionEditorActionGroupSettings,
      createdActionGroups,
    });
    const actionGroupMaterialPools = createDefaultSystemSuiteActionGroupMaterialPools();
    for (const [actionGroupId, clipId] of [
      ['rest-phone', 'phone'],
      ['rest-tiptoe', 'look'],
      ['rest-popsicle', 'ice'],
    ] as const) {
      const pool = actionGroupMaterialPools.find(candidate => candidate.actionGroupId === actionGroupId)!;
      pool.materialRefs[0].clipRef = { id: clipId, enabled: true };
      // Keep the other portraits editable without drawing a still in the default round.
      for (const alternate of pool.materialRefs.slice(1)) alternate.enabled = false;
    }
    for (const { id } of idleClips) {
      const actionGroupId = 'xiaoz-' + id;
      const assetRef = createClipOnlyFreeActivityAssetRef();
      actionGroupMaterialPools.push({
        actionGroupId, coverAssetRef: assetRef, coverMaterialId: actionGroupId,
        materialRefs: [{ materialId: actionGroupId, assetRef, enabled: true, clipRef: { id, enabled: true } }],
      });
    }
    const butterflyAssetRef = butterflyGroup.assetRef!;
    actionGroupMaterialPools.push({
      actionGroupId: butterflyGroup.id,
      coverAssetRef: butterflyAssetRef,
      materialRefs: [{
        materialId: butterflyGroup.id,
        assetRef: butterflyAssetRef,
        enabled: true,
        clipRef: { id: 'butterfly', enabled: true },
      }],
    });
    actionGroupMaterialPools.push({
      actionGroupId: hoverGroup.id,
      coverAssetRef: { type: 'system', assetId: hoverAssetIds[0] },
      materialRefs: hoverAssetIds.map((assetId) => ({ assetRef: { type: 'system', assetId }, enabled: true })),
    });

    const actionGroupsV2 = materializePetSuiteActionGroupsV2(projectPetSuiteActionGroupsV2({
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
    }));
    const firstMaterialId = (id: string) => actionGroupsV2.groups.find((group) => group.id === id)
      ?.visual.materialPool.materials[0]?.id;
    const iceMaterialId = firstMaterialId('rest-popsicle');
    const phoneMaterialId = firstMaterialId('rest-phone');
    const butterflyMaterialId = firstMaterialId('xiaoz-butterfly');
    const headPatMaterialId = firstMaterialId('feedback-head-pat');
    const seededTextGroups = actionGroupsV2.groups.map((group) => {
      if (group.id === 'rest-phone' && phoneMaterialId) {
        return {
          ...group,
          descriptions: [
            { materialId: phoneMaterialId, clipId: 'phone', cues: [
              { atMs: 800, description: '小 Z 从背后掏出手机，低头看了一眼。' },
              { atMs: 2500, description: '小 Z 端着手机向右走，走向画面右侧的白色小沙发。' },
              { atMs: 4800, description: '小 Z 在沙发前坐下，窝进沙发里。' },
              { atMs: 7000, description: '小 Z 刷着手机被逗笑，开心地晃着双腿。' },
            ] },
          ],
          lines: [
            { trigger: 'scheduler.free-activity' as const, materialId: phoneMaterialId, clipId: 'phone', cues: [
              { atMs: 800, text: '看看有什么好玩的～' },
              { atMs: 4800, text: '这个沙发好软。' },
              { atMs: 7000, text: '嘿嘿，太好笑了。' },
            ] },
          ],
        };
      }
      if (group.id === 'rest-popsicle' && iceMaterialId) {
        return {
          ...group,
          descriptions: [
            { materialId: iceMaterialId, clipId: 'ice', cues: [
              { atMs: 400, description: '小 Z 把手绕到身后，抽出一支巧克力冰棍。' },
              { atMs: 900, description: '小 Z 咬了一口，保持着咬冰棍的姿势定住。' },
              { atMs: 2000, description: '小 Z 还愣在原地，眼睛睁得大大的。' },
              { atMs: 2800, description: '小 Z 才眯起眼睛，轻轻缩了缩肩膀。' },
              { atMs: 3800, description: '小 Z 小声打了个寒颤，身体轻轻晃了晃。' },
              { atMs: 4600, description: '小 Z 闭着眼睛，忍不住笑了。' },
            ] },
          ],
          lines: [
            { trigger: 'scheduler.free-activity' as const, materialId: iceMaterialId, clipId: 'ice', cues: [
              { atMs: 2800, text: '好冷……' },
            ] },
          ],
        };
      }
      if (group.id === 'xiaoz-butterfly' && butterflyMaterialId) {
        return {
          ...group,
          descriptions: [{ materialId: butterflyMaterialId, clipId: 'butterfly', cues: [
            { atMs: 1000, description: '小 Z 抬头看见一只蝴蝶。' },
            { atMs: 3000, description: '小 Z 正在追蝴蝶。' },
            { atMs: 8000, description: '小 Z 没扑到蝴蝶，委屈地坐在地上。' },
          ] }],
          lines: [{ trigger: 'scheduler.free-activity' as const, materialId: butterflyMaterialId, clipId: 'butterfly', cues: [
            { atMs: 1000, text: '哇，有一只蝴蝶～' },
            { atMs: 8000, text: '呜呜...' },
          ] }],
        };
      }
      if (group.id === 'feedback-head-pat' && headPatMaterialId) {
        return {
          ...group,
          lines: [
            { trigger: 'pet-click.head' as const, touch: 'single' as const, materialId: headPatMaterialId, text: '轻一点，发带要歪啦。' },
            { trigger: 'pet-click.head' as const, touch: 'repeat' as const, materialId: headPatMaterialId, text: '……怎么停了？' },
          ],
        };
      }
      return group;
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
      clips: createSystemSuiteClips(),
      actionGroups,
      actionGroupsV2: { version: 2, groups: seededTextGroups },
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
