import { clonePetAiPersona } from '../ai/pet-ai-persona';
import { clonePetKnowledgeSkill } from '../ai/pet-knowledge-skill';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import { DEFAULT_PET_REST_CONFIG, DEFAULT_PET_SCHEDULER_CONFIG } from '../runtime/pet-runtime-contract';
import { validatePetActionTemplateDefinitions } from '../runtime/pet-action-template-registry';
import { createDefaultPetActionEditorSuiteActionGroups } from './pet-action-editor-model';
import { clonePetSuiteActionGroupsV2, projectPetActionEditorInputsFromActionGroupsV2 } from './pet-action-group-v2';
import { clonePetActionRoutesV1, derivePetActionRoutesFromLegacy, projectPetTriggerBindingsFromActionRoutes } from './pet-action-routes';
import { migratePetSuiteActionTemplatePlayback } from './pet-action-template-playback-migration';
import { clonePetChatStageProfile } from './pet-chat-stage-profile';
import { clonePetSuiteAvatar } from './pet-suite-avatar';
import {
  cloneActionEditorActionGroupSettings,
  cloneActionEditorSuiteActionGroups,
  cloneActionGroupMaterialPools,
  cloneGalleryItems,
  clonePetActionTemplates,
  cloneSuiteAssetRefs,
} from './pet-suite-clone';
import { sanitizePetSuiteInteractionProfile } from './pet-suite-interaction-profile';
import { sanitizePetSpeechPoseConfig } from './pet-speech-pose';
import { DEFAULT_PET_SUITE_ID, DEFAULT_PET_SUITE_NAME, type PetActionGroupMaterialPool, type PetSuite } from './pet-suite-model';
import { sanitizeSuite } from './pet-suite-normalization';
import type { PetPortableSuite, PetSuitePackage } from './pet-suite-package-dto';
import { isSupportedZpetPackageVersion, ZPET_PACKAGE_FORMAT, ZPET_PACKAGE_VERSION, ZPET_CLIP_PACKAGE_VERSION } from './pet-suite-package-format';
import { sanitizePackageMetadata } from './pet-suite-package-metadata';
import { sanitizePetSuiteProvenance } from './pet-suite-policy';
import { clonePetTriggerBindings, DEFAULT_PET_TRIGGER_BINDINGS } from './pet-trigger-bindings';

// resolvedMaterialSources is derived from the local installed asset registry
// and must not leak into portable suites (export/import roundtrips re-resolve
// on the receiving side).
function stripPortableActionGroupMaterialPools(
  pools: PetActionGroupMaterialPool[],
): PetActionGroupMaterialPool[] {
  return pools.map((pool) => {
    const { resolvedMaterialSources: _resolved, ...portable } =
      pool as PetActionGroupMaterialPool & {
        resolvedMaterialSources?: Partial<Record<string, string>>;
      };
    return portable;
  });
}

export function createPortableSuite(suite: PetSuite): PetPortableSuite {
  suite = migratePetSuiteActionTemplatePlayback(suite);
  const actionGroupsV2Projection = projectPetActionEditorInputsFromActionGroupsV2(suite.actionGroupsV2);
  // Routes are the canonical trigger contract: derive them from the V2
  // groups plus legacy bindings when a suite never stored routes, then
  // project the legacy binding map back out of the routes so multi-entry
  // relations survive the portable roundtrip.
  const actionRoutes = suite.actionRoutes ??
    (suite.actionGroupsV2
      ? derivePetActionRoutesFromLegacy({
          actionGroupsV2: suite.actionGroupsV2,
          triggerBindings: suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS,
        })
      : undefined);
  const triggerBindings = actionRoutes
    ? projectPetTriggerBindingsFromActionRoutes(actionRoutes, suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS)
    : clonePetTriggerBindings(suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS);
  // Only stable references travel; an invalid local config is repaired to
  // "never configured" rather than persisted into a shared package.
  const speechPose = sanitizePetSpeechPoseConfig(suite.speechPose);

  return {
    name: suite.name,
    ...(suite.clips ? { clips: structuredClone(suite.clips) } : {}),
    ...(suite.interactionProfile ? { interactionProfile: sanitizePetSuiteInteractionProfile(suite.interactionProfile) } : {}),
    ...(speechPose ? { speechPose } : {}),
    provenance: suite.provenance ? { ...suite.provenance } : undefined,
    schedulerConfig: { ...(suite.schedulerConfig ?? DEFAULT_PET_SCHEDULER_CONFIG) },
    ...(suite.idleMotionStyle === 'vertical' ? { idleMotionStyle: suite.idleMotionStyle } : {}),
    appearanceSources: { ...suite.appearanceSources },
    appearanceRefs: cloneSuiteAssetRefs(suite.appearanceRefs),
    actionEditorActionGroupSettings: cloneActionEditorActionGroupSettings(suite.actionEditorActionGroupSettings),
    actionTemplatePlaybackVersion: suite.actionTemplatePlaybackVersion,
    actionGroups: cloneActionEditorSuiteActionGroups(actionGroupsV2Projection?.actionGroups ?? suite.actionGroups),
    ...(suite.actionGroupsV2 ? { actionGroupsV2: clonePetSuiteActionGroupsV2(suite.actionGroupsV2) } : {}),
    ...(suite.actionTemplates ? { actionTemplates: clonePetActionTemplates(suite.actionTemplates) } : {}),
    ...(actionRoutes ? { actionRoutes: clonePetActionRoutesV1(actionRoutes) } : {}),
    createdActionGroups: (actionGroupsV2Projection?.createdActionGroups ?? suite.createdActionGroups).map((group) => ({
      ...group,
      ...(group.assetRef ? { assetRef: { ...group.assetRef } } : {}),
    })),
    actionGroupMaterialPools: stripPortableActionGroupMaterialPools(
      cloneActionGroupMaterialPools(
        actionGroupsV2Projection?.actionGroupMaterialPools ??
          suite.actionGroupMaterialPools ??
          [],
      ),
    ),
    removedActionEditorActionGroupIds: [...(actionGroupsV2Projection?.removedActionEditorActionGroupIds ?? suite.removedActionEditorActionGroupIds ?? [])],
    triggerBindings: clonePetTriggerBindings(triggerBindings ?? suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS),
    galleryItems: cloneGalleryItems(suite.galleryItems),
    ...(suite.avatar ? { avatar: clonePetSuiteAvatar(suite.avatar) } : {}),
    ...(suite.aiPersona ? { aiPersona: clonePetAiPersona(suite.aiPersona) } : {}),
    ...(suite.chatStage ? { chatStage: clonePetChatStageProfile(suite.chatStage) } : {}),
    ...(suite.knowledgeSkill ? { knowledgeSkill: clonePetKnowledgeSkill(suite.knowledgeSkill) } : {}),
  };
}

export function sanitizePetSuitePackage(
  value: unknown,
  installedAssetRegistry?: InstalledAssetRegistry,
): PetPortableSuite | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as { format?: unknown; version?: unknown; suite?: unknown };

  if (candidate.format !== ZPET_PACKAGE_FORMAT || !isSupportedZpetPackageVersion(candidate.version)) {
    return null;
  }

  const fallbackSuite: PetSuite = {
    id: DEFAULT_PET_SUITE_ID,
    name: DEFAULT_PET_SUITE_NAME,
    provenance: sanitizePetSuiteProvenance(undefined, DEFAULT_PET_SUITE_ID),
    schedulerConfig: { ...DEFAULT_PET_SCHEDULER_CONFIG },
    restConfig: { ...DEFAULT_PET_REST_CONFIG },
    appearanceSources: {},
    appearanceRefs: {},
    actionEditorActionGroupSettings: {},
    actionGroups: createDefaultPetActionEditorSuiteActionGroups({ actionGroupSettings: {} }),
    createdActionGroups: [],
    actionGroupMaterialPools: [],
    removedActionEditorActionGroupIds: [],
    triggerBindings: { ...DEFAULT_PET_TRIGGER_BINDINGS },
    galleryItems: [],
  };
  const rawSuite = typeof candidate.suite === 'object' && candidate.suite !== null
    ? { id: DEFAULT_PET_SUITE_ID, ...candidate.suite, ownsIdentity: true }
    : candidate.suite;
  if (typeof rawSuite !== 'object' || rawSuite === null) {
    return null;
  }
  const rawActionTemplates = (rawSuite as { actionTemplates?: unknown }).actionTemplates;
  if (rawActionTemplates !== undefined) {
    if (!Array.isArray(rawActionTemplates)
      || validatePetActionTemplateDefinitions(rawActionTemplates).issues.length > 0) {
      return null;
    }
  }
  const sanitizedSuite = sanitizeSuite(
    rawSuite,
    fallbackSuite,
    installedAssetRegistry,
    { backfillDefaultSystemAssets: false },
  );

  if (!sanitizedSuite) return null;
  const bindings = sanitizedSuite.actionGroupsV2?.groups.flatMap(group =>
    group.visual.materialPool.materials.flatMap(item => item.clipRef ? [item.clipRef.id] : [])) ?? [];
  if (candidate.version === ZPET_CLIP_PACKAGE_VERSION) {
    if (!sanitizedSuite.clips || !bindings.length || bindings.some(id =>
      !Object.prototype.hasOwnProperty.call(sanitizedSuite.clips, id))) return null;
  } else if ('clips' in rawSuite || bindings.length) return null;
  return createPortableSuite(sanitizedSuite);
}

export function createSuitePackageForExport(suite: PetSuite): PetSuitePackage {
  const packageName = suite.name.trim() || 'Z-Pet Suite';

  return {
    format: ZPET_PACKAGE_FORMAT,
    version: suite.clips ? ZPET_CLIP_PACKAGE_VERSION : ZPET_PACKAGE_VERSION,
    metadata: sanitizePackageMetadata(suite.packageMetadata) ?? {
      id: createPackageMetadataId(packageName),
      name: packageName,
      author: '',
      version: '',
      description: '',
    },
    suite: createPortableSuite(suite),
  };
}

function createPackageMetadataId(name: string): string {
  const normalizedName = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._~-]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 80);

  return normalizedName || 'zpet-suite';
}
