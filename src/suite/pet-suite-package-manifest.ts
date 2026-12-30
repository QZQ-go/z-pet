import { listPackagePortraitRefs } from './pet-suite-package-bundle';
import {
  InvalidPackage,
  measureClips,
  readManifest,
  readPackageActionGroupText,
  rejectDuplicateKeys,
  type PetPackageClip,
} from './pet-suite-clip-manifest';
import type { PetMaterialClipRef } from './pet-material-clip';
import type {
	PetActionGroupDisplayV2,
	PetActionGroupDurationV2,
	PetActionGroupLifecycleV2,
	PetActionGroupMotionV2,
	PetActionGroupReturnTargetV2,
	PetActionGroupTriggerV2,
	PetSuiteActionGroupV2,
} from './pet-action-group-v2';
import { sanitizePetAiPersona } from '../ai/pet-ai-persona';
import { sanitizeOptionalPetKnowledgeSkill } from '../ai/pet-knowledge-skill';
import { normalizePetIdleMotionStyle } from '../runtime/pet-idle-motion-style';
import { sanitizePetChatStageProfile } from './pet-chat-stage-profile';
import type { PetVisualSlot } from '../asset-store/pet-appearance';
import type { PetPortableSuite } from './pet-suite-package-dto';
import type { PetSuiteAvatar, SuiteAssetRef } from './pet-suite-model';
import { sanitizeSchedulerConfig, sanitizeSuiteAssetRefs } from './pet-suite-sanitizers';
import {
	PET_TRIGGER_TOKENS,
	type PetTriggerToken,
} from './pet-trigger-bindings';
import type { PetActionRoutesV1 } from './pet-action-routes';
import { sanitizePetActionRoutesV1 } from './pet-action-routes';
import { BUILT_IN_ASSET_REGISTRY } from '../asset-store/pet-asset-registry';
import { sanitizePetSuiteProvenance } from './pet-suite-policy';
import {
  isSupportedZpetPackageVersion,
  ZPET_PACKAGE_FORMAT,
  ZPET_PACKAGE_LIMITS,
  ZPET_PACKAGE_VERSION,
} from './pet-suite-package-format';
import {
  validatePetActionTemplateDefinitions,
  type PetActionTemplateValidationIssue,
  type PetActionTemplateDefinitionV1,
} from '../runtime/pet-action-template-registry';
import { HATCH_INTERACTION_CONTRACT, validateHatchInteractionProfile } from '../hatch/hatch-interaction-contract';
import { sanitizePackageMetadata, type PetSuitePackageMetadata } from './pet-suite-package-metadata';
export { sanitizePackageMetadata, type PetSuitePackageMetadata } from './pet-suite-package-metadata';
import { sanitizePetSuiteInteractionProfile, type PetSuitePackageInteractionProfile } from './pet-suite-interaction-profile';
export type { PetSuitePackageInteractionProfile } from './pet-suite-interaction-profile';
import { sanitizePetSpeechPoseConfig, type PetSpeechPoseConfig } from './pet-speech-pose';
export type { PetSpeechPoseConfig } from './pet-speech-pose';

export type PetSuitePackageAssetMime = 'image/png' | 'image/webp';

export type PetSuitePackageAssetRef = SuiteAssetRef | {
  type: 'package';
  assetId: string;
};

export type PetSuitePackageAppearanceRefs = Partial<Record<PetVisualSlot, PetSuitePackageAssetRef>>;
export type PetSuitePackageAvatar = PetSuiteAvatar<PetSuitePackageAssetRef>;

export interface PetSuitePackageManifestGalleryItem {
  id: string;
  name: string;
  originalImageName: string;
  userImageName: string;
  assetRef?: PetSuitePackageAssetRef;
}

/**
 * Canonical V2 action group in portable form: same contract as the local
 * `PetSuiteActionGroupsV2`, but material refs may only be `package` or
 * `system` — never local user ids, resolved srcs or suite ids.
 */
export interface PetSuitePackageActionGroupMaterial {
  clipRef?: PetMaterialClipRef;
  id: string;
  assetRef: PetSuitePackageAssetRef;
  enabled: boolean;
  label?: string;
  weight?: number;
  tags?: string[];
}

export interface PetSuitePackageActionGroup
  extends Omit<PetSuiteActionGroupV2, 'visual'> {
  visual: {
    slotRef: PetVisualSlot;
    materialPool: {
      coverMaterialId?: string;
      materials: PetSuitePackageActionGroupMaterial[];
    };
  };
}

export interface PetSuiteActionGroupsV2Portable {
  version: 2;
  groups: PetSuitePackageActionGroup[];
}

/**
 * Bounded authoring summary carried by hatch-generated packages so install
 * previews can show where the interaction bindings came from (ZP-2026-0083).
 * The routes themselves live in `actionRoutes`; this block only records the
 * origin and the constraints the author applied.
 */
export interface PetSuitePackageManifestAsset {
  path: string;
  mime: PetSuitePackageAssetMime;
  size: number;
}

export type PetSuitePackageManifestAssets = Record<string, PetSuitePackageManifestAsset>;

export interface PetSuitePackageManifestSuite
  extends Omit<
    PetPortableSuite,
    | 'clips'
    | 'restConfig'
    | 'appearanceSources'
    | 'appearanceRefs'
    | 'actionEditorActionGroupSettings'
    | 'actionGroups'
    | 'actionGroupsV2'
    | 'actionTemplates'
    | 'actionRoutes'
    | 'createdActionGroups'
    | 'actionGroupMaterialPools'
    | 'removedActionEditorActionGroupIds'
    | 'triggerBindings'
    | 'galleryItems'
    | 'avatar'
  > {
  clips?: Record<string, PetPackageClip>;
  appearanceRefs: PetSuitePackageAppearanceRefs;
  actionGroups: PetSuiteActionGroupsV2Portable;
  actionTemplates?: PetActionTemplateDefinitionV1[];
  actionRoutes: PetActionRoutesV1;
  galleryItems: PetSuitePackageManifestGalleryItem[];
  avatar?: PetSuitePackageAvatar;
  interactionProfile?: PetSuitePackageInteractionProfile;
  /** Optional speaking pose references; absent means never configured. */
  speechPose?: PetSpeechPoseConfig;
}

export interface PetSuitePackageManifest {
  format: 'zpet';
  version: 3 | 4;
  metadata: PetSuitePackageMetadata;
  suite: PetSuitePackageManifestSuite;
  assets: PetSuitePackageManifestAssets;
}

/**
 * Machine-readable classification of a manifest the importer refused. The
 * import surface maps these to actionable failure reasons (legacy packages
 * point at the ops conversion script instead of silently projecting).
 */
export type PetSuitePackageManifestIssue =
  | { code: 'unsupported-format'; format: unknown }
  | { code: 'unsupported-version'; version: unknown }
  | { code: 'invalid-json' }
  | { code: 'invalid-manifest' }
  | { code: 'invalid-action-text'; path: string; actionGroupId?: string; materialId?: string }
  | { code: 'missing-action-routes' }
  | { code: 'route-unknown-token'; routeId: string }
  | { code: 'route-invalid'; routeId: string }
  | { code: 'route-dangling-group'; routeId: string; actionGroupId: string }
  | { code: 'material-missing-ref'; actionGroupId: string; materialId: string }
  | { code: 'invalid-interaction-profile'; fields?: readonly string[] }
  | { code: 'invalid-speech-pose' }
  | { code: 'speech-pose-unknown-action-group'; actionGroupId: string }
  | { code: 'invalid-action-templates'; issues: readonly PetActionTemplateValidationIssue[] };

const PACKAGE_ASSET_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~-]*$/;
// Keep the archive root case-sensitive. isMatchingPackageAssetMime checks
// the file extension case-insensitively after the path has been validated.
const PACKAGE_ASSET_PATH_PATTERN = /^assets\/[A-Za-z0-9][A-Za-z0-9._~/-]*$/;
const URL_PROTOCOL_PATTERN = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const SUPPORTED_VISUAL_SLOTS = [
  'idle',
  'working',
  'free-activity',
  'feedback-head-pat',
  'feedback-shy',
  'feedback-phone-call',
  'feedback-thinking',
  'expression',
  'expression-singing',
  'expression-crying',
  'expression-angry',
  'expression-happy',
  'expression-sleepy',
  'expression-smug',
  'expression-confused',
] as const satisfies readonly PetVisualSlot[];
const ACTION_GROUP_V2_STATE_GROUP_IDS = ['idle', 'free-activity', 'user-feedback', 'expression', 'working'];

export function parsePetSuitePackageManifestJson(json: string): PetSuitePackageManifest | null {
  try {
    rejectDuplicateKeys(json);
    return sanitizePetSuitePackageManifest(JSON.parse(json));
  } catch {
    return null;
  }
}

/**
 * Best-effort classification used when a package was refused. Reports
 * action text locations from the manifest parser and common compatibility
 * problems from the header and route/group relations.
 */
export function diagnosePetSuitePackageManifest(json: string): PetSuitePackageManifestIssue | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { code: 'invalid-json' };
  }

  if (typeof parsed !== 'object' || parsed === null) {
    return { code: 'invalid-manifest' };
  }

  const candidate = parsed as { format?: unknown; version?: unknown; suite?: unknown };
  if (candidate.format !== ZPET_PACKAGE_FORMAT) {
    return { code: 'unsupported-format', format: candidate.format };
  }
  if (!isSupportedZpetPackageVersion(candidate.version)) {
    return { code: 'unsupported-version', version: candidate.version };
  }

  const suite = candidate.suite;
  if (typeof suite !== 'object' || suite === null) {
    return { code: 'invalid-manifest' };
  }

  try {
    if (candidate.version === 4) readManifest(structuredClone(parsed) as Record<string, unknown>, sanitizeStillManifest);
    else sanitizeStillManifest(parsed);
  } catch (error) {
    if (error instanceof InvalidPackage && error.code === 'invalid-action-text') {
      return { code: error.code, path: error.path, ...error.location };
    }
  }

  const suiteCandidate = suite as {
    actionGroups?: { groups?: Array<{ id?: unknown; stateGroupId?: unknown }> };
    actionRoutes?: { routes?: unknown };
    actionTemplates?: unknown;
    interactionProfile?: unknown;
    speechPose?: unknown;
  };
  if (suiteCandidate.interactionProfile !== undefined) {
    const profile = suiteCandidate.interactionProfile;
    if (typeof profile !== 'object' || profile === null || Array.isArray(profile)) {
      return { code: 'invalid-interaction-profile' };
    }
    const profileWithoutOrigin = { ...(profile as Record<string, unknown>) };
    delete profileWithoutOrigin.origin;
    if (Object.keys(profileWithoutOrigin).length > 0 && !validateHatchInteractionProfile(profileWithoutOrigin)) {
      const fields = Object.keys(profile as Record<string, unknown>).filter((key) =>
        !HATCH_INTERACTION_CONTRACT.keys.includes(key) && key !== 'origin',
      );
      return { code: 'invalid-interaction-profile', ...(fields.length > 0 ? { fields } : {}) };
    }
  }
  // A declared speaking pose must be a valid config: an unknown frequency or a
  // wrong version is refused instead of silently changing the selection rate.
  if (suiteCandidate.speechPose !== undefined && !sanitizePetSpeechPoseConfig(suiteCandidate.speechPose)) {
    return { code: 'invalid-speech-pose' };
  }
  if (suiteCandidate.actionTemplates !== undefined) {
    if (!Array.isArray(suiteCandidate.actionTemplates)) {
      return { code: 'invalid-action-templates', issues: [] };
    }
    const templateReport = validatePetActionTemplateDefinitions(suiteCandidate.actionTemplates);
    if (templateReport.issues.length > 0) {
      return { code: 'invalid-action-templates', issues: templateReport.issues };
    }
  }
  if (suiteCandidate.actionRoutes === undefined) {
    return { code: 'missing-action-routes' };
  }

  const groups = Array.isArray(suiteCandidate.actionGroups?.groups)
    ? suiteCandidate.actionGroups.groups.filter((group) => group && typeof group === 'object')
    : [];
  const groupIds = new Set(
    groups
      .flatMap((group) => (typeof group.id === 'string' ? [group.id] : [])),
  );
  const interactionProfile = suiteCandidate.interactionProfile;
  if (typeof interactionProfile === 'object' && interactionProfile !== null && !Array.isArray(interactionProfile)) {
    const freeActivityIds = (interactionProfile as Record<string, unknown>).freeActivity;
    if (Array.isArray(freeActivityIds)) {
      const freeActivityGroupIds = new Set(
        groups
          .filter((group) => group.stateGroupId === 'free-activity')
          .flatMap((group) => typeof group.id === 'string' ? [group.id] : []),
      );
      if (freeActivityIds.some((groupId) => typeof groupId !== 'string' || !freeActivityGroupIds.has(groupId))) {
        return { code: 'invalid-interaction-profile', fields: ['freeActivity'] };
      }
    }
  }
  // Routes refuse dangling targets, so speaking candidates do too: the
  // sanitized config is what the importer would keep, so judge its ids.
  const speechPose = sanitizePetSpeechPoseConfig(suiteCandidate.speechPose);
  if (speechPose) {
    const danglingActionGroupId = speechPose.actionGroupIds.find((actionGroupId) => !groupIds.has(actionGroupId));
    if (danglingActionGroupId !== undefined) {
      return { code: 'speech-pose-unknown-action-group', actionGroupId: danglingActionGroupId };
    }
  }
  const rawRoutes = Array.isArray(suiteCandidate.actionRoutes?.routes) ? suiteCandidate.actionRoutes.routes : [];
  for (const rawRoute of rawRoutes) {
    if (typeof rawRoute !== 'object' || rawRoute === null) {
      continue;
    }

    const route = rawRoute as {
      id?: unknown;
      trigger?: { token?: unknown };
      selection?: { type?: unknown; actionGroupId?: unknown; actionGroupIds?: unknown };
    };
    const routeId = typeof route.id === 'string' ? route.id : '(unknown route)';
    const token = route.trigger?.token;
    if (typeof token !== 'string' || !PET_TRIGGER_TOKENS.includes(token as PetTriggerToken)) {
      return { code: 'route-unknown-token', routeId };
    }

    if (route.selection?.type === 'single') {
      const actionGroupId = route.selection.actionGroupId;
      if (typeof actionGroupId !== 'string' || !groupIds.has(actionGroupId)) {
        return { code: 'route-dangling-group', routeId, actionGroupId: String(actionGroupId) };
      }
      continue;
    }

    if (route.selection?.type === 'pool') {
      const actionGroupIds = route.selection.actionGroupIds;
      if (!Array.isArray(actionGroupIds) || actionGroupIds.length === 0) {
        return { code: 'route-invalid', routeId };
      }
      for (const actionGroupId of actionGroupIds) {
        if (typeof actionGroupId !== 'string' || !groupIds.has(actionGroupId)) {
          return { code: 'route-dangling-group', routeId, actionGroupId: String(actionGroupId) };
        }
      }
    }
  }

  return { code: 'invalid-manifest' };
}

export function serializePetSuitePackageManifest(manifest: PetSuitePackageManifest): string {
  return JSON.stringify(manifest, null, 2);
}

export function sanitizePetSuitePackageManifest(value: unknown): PetSuitePackageManifest | null {
  try {
    if (typeof value === 'object' && value && 'version' in value && value.version === 4) {
      // The shared parser temporarily separates bindings from the v3 fields.
      // Never mutate an installed bundle or the editor's live object.
      const { manifest, clips } = readManifest(structuredClone(value), sanitizeStillManifest);
      measureClips(manifest, clips, new Set(listPackagePortraitRefs(manifest)), null);
      return manifest;
    }
    return sanitizeStillManifest(value);
  } catch {
    return null;
  }
}

function sanitizeStillManifest(value: unknown): PetSuitePackageManifest | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as { format?: unknown; version?: unknown; metadata?: unknown; suite?: unknown; assets?: unknown };
  if (candidate.format !== ZPET_PACKAGE_FORMAT || candidate.version !== ZPET_PACKAGE_VERSION) {
    return null;
  }

  const metadata = sanitizePackageMetadata(candidate.metadata);
  if (!metadata) {
    return null;
  }

  const assets = sanitizeManifestAssets(candidate.assets);
  if (!assets) {
    return null;
  }

  const suite = sanitizeManifestSuite(candidate.suite, assets);
  if (!suite) {
    return null;
  }

  return {
    format: ZPET_PACKAGE_FORMAT,
    version: ZPET_PACKAGE_VERSION,
    metadata,
    suite,
    assets,
  };
}

function sanitizeManifestSuite(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageManifestSuite | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  // Clip payloads require v4. Never normalize a video declaration into a still-only v3 suite.
  if ('clips' in value) return null;
  const candidate = value as Partial<PetSuitePackageManifestSuite>;
  if (candidate.actionTemplatePlaybackVersion !== undefined && candidate.actionTemplatePlaybackVersion !== 2) {
    return null;
  }
  const appearanceRefs = sanitizeManifestAppearanceRefs(candidate.appearanceRefs, assets);
  if (!appearanceRefs) {
    return null;
  }

  const actionGroups = sanitizeManifestActionGroupsV2(candidate.actionGroups, assets);
  if (!actionGroups) {
    return null;
  }

  if (candidate.actionTemplates !== undefined && !Array.isArray(candidate.actionTemplates)) {
    return null;
  }
  const actionTemplates = Array.isArray(candidate.actionTemplates)
    ? validatePetActionTemplateDefinitions(candidate.actionTemplates)
    : { definitions: [], issues: [] };
  if (actionTemplates.issues.length > 0) {
    return null;
  }

  const actionRoutes = sanitizeManifestActionRoutes(candidate.actionRoutes, actionGroups);
  if (!actionRoutes) {
    return null;
  }

  const galleryItems = sanitizeManifestGalleryItems(candidate.galleryItems, assets);
  if (!galleryItems) {
    return null;
  }

  const sanitizedPersona = candidate.aiPersona === undefined
    ? undefined
    : sanitizePetAiPersona(candidate.aiPersona);

  // A declared but invalid knowledge skill refuses the whole manifest
  // instead of silently dropping what the package author intended.
  const knowledgeSkill = sanitizeOptionalPetKnowledgeSkill(candidate.knowledgeSkill);
  if (candidate.knowledgeSkill !== undefined && !knowledgeSkill) {
    return null;
  }

  const avatar = sanitizeManifestAvatar(candidate.avatar, assets);
  if (candidate.avatar !== undefined && !avatar) return null;

  // Interaction profile is bounded by the shared Hatch contract. A malformed
  // profile must fail package validation so an unknown provenance token cannot
  // be presented as a trusted install summary.
  const interactionProfile = sanitizePetSuiteInteractionProfile(candidate.interactionProfile);
  if (candidate.interactionProfile !== undefined && !interactionProfile) {
    return null;
  }

  // Speaking poses are optional and only carry stable references. A declared
  // but invalid config is refused like a malformed interaction profile, and a
  // candidate that points at an undeclared action group is refused like a
  // dangling route target instead of being silently pruned.
  const speechPose = sanitizePetSpeechPoseConfig(candidate.speechPose);
  if (candidate.speechPose !== undefined && !speechPose) {
    return null;
  }
  if (speechPose) {
    const declaredGroupIds = new Set(actionGroups.groups.map((group) => group.id));
    if (speechPose.actionGroupIds.some((actionGroupId) => !declaredGroupIds.has(actionGroupId))) {
      return null;
    }
  }

  // A declared but structurally invalid chat stage profile falls back to the
  // identity default instead of refusing the package: it is a shareable
  // presentation preference, not package lore.
  const chatStage = sanitizePetChatStageProfile(candidate.chatStage);
  const idleMotionStyle = normalizePetIdleMotionStyle(candidate.idleMotionStyle);

  return {
    name: typeof candidate.name === 'string' && candidate.name.trim().length > 0
      ? candidate.name.trim()
      : 'Imported Pet',
    ...(candidate.provenance === undefined
      ? {}
      : { provenance: sanitizePetSuiteProvenance(candidate.provenance, 'portable-suite') }),
    schedulerConfig: sanitizeSchedulerConfig(candidate.schedulerConfig),
    ...(idleMotionStyle === 'vertical' ? { idleMotionStyle } : {}),
    ...(candidate.actionTemplatePlaybackVersion === 2 ? { actionTemplatePlaybackVersion: 2 as const } : {}),
    appearanceRefs,
    actionGroups,
    ...(actionTemplates.definitions.length > 0 ? { actionTemplates: [...actionTemplates.definitions] } : {}),
    actionRoutes,
    galleryItems,
    ...(avatar ? { avatar } : {}),
    ...(interactionProfile ? { interactionProfile } : {}),
    ...(speechPose ? { speechPose } : {}),
    ...(sanitizedPersona ? { aiPersona: sanitizedPersona } : {}),
    ...(chatStage ? { chatStage } : {}),
    ...(knowledgeSkill ? { knowledgeSkill } : {}),
  };
}

function sanitizeManifestAvatar(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageAvatar | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const candidate = value as Partial<PetSuitePackageAvatar>;
  if (candidate.schemaVersion !== 1) return undefined;
  const assetRef = sanitizeManifestActionAssetRef(candidate.assetRef, assets);
  if (!assetRef) return undefined;
  if (candidate.source === undefined) return { schemaVersion: 1, assetRef };
  if (!candidate.source || typeof candidate.source !== 'object') return undefined;
  const sourceRef = sanitizeManifestActionAssetRef(candidate.source.assetRef, assets);
  const crop = candidate.source.crop;
  if (!sourceRef || !crop || typeof crop !== 'object') return undefined;
  const { x, y, width, height } = crop as unknown as Record<string, unknown>;
  if (![x, y, width, height].every((entry) => typeof entry === 'number' && Number.isFinite(entry))) {
    return undefined;
  }
  const nx = x as number;
  const ny = y as number;
  const nwidth = width as number;
  const nheight = height as number;
  if (nx < 0 || ny < 0 || nwidth <= 0 || nheight <= 0 || nx + nwidth > 1 + Number.EPSILON || ny + nheight > 1 + Number.EPSILON) {
    return undefined;
  }
  return { schemaVersion: 1, assetRef, source: { assetRef: sourceRef, crop: { x: nx, y: ny, width: nwidth, height: nheight } } };
}

function sanitizeManifestActionGroupsV2(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
): PetSuiteActionGroupsV2Portable | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as { version?: unknown; groups?: unknown };
  if (candidate.version !== 2 || !Array.isArray(candidate.groups)) {
    return null;
  }

  const seenGroupIds = new Set<string>();
  const groups = candidate.groups.reduce<PetSuitePackageActionGroup[] | null>((nextGroups, groupCandidate, index) => {
    if (nextGroups === null) {
      return null;
    }

    const group = sanitizeManifestActionGroup(groupCandidate, assets, `suite.actionGroups.groups[${index}]`);
    if (!group || seenGroupIds.has(group.id)) {
      return null;
    }

    seenGroupIds.add(group.id);
    nextGroups.push(group);
    return nextGroups;
  }, []);

  return groups ? { version: 2, groups } : null;
}

function sanitizeManifestActionGroup(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
  path: string,
): PetSuitePackageActionGroup | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as Partial<PetSuiteActionGroupV2>;
  const id = typeof candidate.id === 'string' ? candidate.id.trim() : '';
  const source = candidate.source;
  const lifecycle = sanitizeManifestActionGroupLifecycle(candidate.lifecycle);
  const behavior = sanitizeManifestActionGroupBehavior(candidate.behavior);
  const visual = sanitizeManifestActionGroupVisual(candidate.visual, assets);

  if (
    id.length === 0 ||
    (source !== 'system' && source !== 'user' && source !== 'imported') ||
    !lifecycle ||
    !behavior ||
    !visual
  ) {
    return null;
  }

  const display = typeof candidate.display === 'object' && candidate.display !== null
    ? candidate.display as PetActionGroupDisplayV2
    : {};
  return {
    id,
    source,
    lifecycle,
    display: {
      ...(typeof display.name === 'string' && display.name.trim().length > 0 ? { name: display.name.trim() } : {}),
      ...(typeof display.description === 'string' && display.description.trim().length > 0 ? { description: display.description.trim() } : {}),
    },
    ...readPackageActionGroupText(value as Record<string, unknown>, visual.materialPool.materials, {}, path),
    behavior,
    visual,
  };
}

function sanitizeManifestActionGroupLifecycle(value: unknown): PetActionGroupLifecycleV2 | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const state = (value as Partial<PetActionGroupLifecycleV2>).state;
  return state === 'active' || state === 'removed' ? { state } : null;
}

function sanitizeManifestActionGroupBehavior(value: unknown): PetSuiteActionGroupV2['behavior'] | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as Partial<PetSuiteActionGroupV2['behavior']>;
  const stateGroupId = candidate.stateGroupId;
  const trigger = sanitizeManifestActionGroupTrigger(candidate.trigger);
  const motion = sanitizeManifestActionGroupMotion(candidate.motion);
  const duration = sanitizeManifestActionGroupDuration(candidate.duration);
  const returnTarget = sanitizeManifestActionGroupReturnTarget(candidate.returnTarget);

  if (
    typeof stateGroupId !== 'string' ||
    !ACTION_GROUP_V2_STATE_GROUP_IDS.includes(stateGroupId) ||
    !trigger ||
    !motion ||
    !duration ||
    !returnTarget
  ) {
    return null;
  }

  return {
    stateGroupId: stateGroupId as PetSuiteActionGroupV2['behavior']['stateGroupId'],
    trigger,
    motion,
    duration,
    returnTarget,
  };
}

function sanitizeManifestActionGroupTrigger(value: unknown): PetActionGroupTriggerV2 | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as Partial<PetActionGroupTriggerV2>;
  if (
    candidate.triggerRef !== null &&
    (typeof candidate.triggerRef !== 'string' || !PET_TRIGGER_TOKENS.includes(candidate.triggerRef as PetTriggerToken))
  ) {
    return null;
  }

  const eligibilityRef = typeof candidate.eligibilityRef === 'string'
    ? candidate.eligibilityRef.trim()
    : '';

  return {
    triggerRef: candidate.triggerRef,
    ...(eligibilityRef.length > 0 ? { eligibilityRef } : {}),
  };
}

function sanitizeManifestActionGroupMotion(value: unknown): PetActionGroupMotionV2 | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const selectedAppliedActionId = (value as Partial<PetActionGroupMotionV2>).selectedAppliedActionId;
  return selectedAppliedActionId === null || typeof selectedAppliedActionId === 'string'
    ? { selectedAppliedActionId }
    : null;
}

function sanitizeManifestActionGroupDuration(value: unknown): PetActionGroupDurationV2 | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as Partial<PetActionGroupDurationV2>;
  if (
    candidate.type !== 'fixed' ||
    typeof candidate.durationMs !== 'number' ||
    !Number.isFinite(candidate.durationMs) ||
    candidate.durationMs < 0
  ) {
    return null;
  }

  return {
    type: 'fixed',
    durationMs: Math.max(0, Math.round(candidate.durationMs)),
  };
}

function sanitizeManifestActionGroupReturnTarget(value: unknown): PetActionGroupReturnTargetV2 | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const type = (value as Partial<PetActionGroupReturnTargetV2>).type;
  return type === 'idle' || type === 'previous' ? { type } : null;
}

function sanitizeManifestActionGroupVisual(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageActionGroup['visual'] | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as Partial<PetSuitePackageActionGroup['visual']>;
  const slotRef = candidate.slotRef;
  if (typeof slotRef !== 'string' || !SUPPORTED_VISUAL_SLOTS.includes(slotRef as PetVisualSlot)) {
    return null;
  }

  const materialPool = candidate.materialPool;
  if (typeof materialPool !== 'object' || materialPool === null || !Array.isArray(materialPool.materials)) {
    return null;
  }

  const seenMaterialIds = new Set<string>();
  const materials = materialPool.materials.reduce<PetSuitePackageActionGroupMaterial[] | null>((nextMaterials, materialCandidate) => {
    if (nextMaterials === null) {
      return null;
    }

    const material = sanitizeManifestActionGroupMaterial(materialCandidate, assets);
    if (!material || seenMaterialIds.has(material.id)) {
      return null;
    }

    seenMaterialIds.add(material.id);
    nextMaterials.push(material);
    return nextMaterials;
  }, []);

  if (!materials) {
    return null;
  }

  const coverMaterialId = typeof materialPool.coverMaterialId === 'string'
    ? materialPool.coverMaterialId.trim()
    : '';

  return {
    slotRef: slotRef as PetVisualSlot,
    materialPool: {
      ...(coverMaterialId.length > 0 && seenMaterialIds.has(coverMaterialId)
        ? { coverMaterialId }
        : {}),
      materials,
    },
  };
}

function sanitizeManifestActionGroupMaterial(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageActionGroupMaterial | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  if ('clipRef' in value) return null;
  const candidate = value as Partial<PetSuitePackageActionGroupMaterial>;
  const id = typeof candidate.id === 'string' ? candidate.id.trim() : '';
  const assetRef = sanitizeManifestActionAssetRef(candidate.assetRef, assets);
  if (id.length === 0 || !assetRef || typeof candidate.enabled !== 'boolean') {
    return null;
  }

  const label = typeof candidate.label === 'string' ? candidate.label.trim() : '';
  const weight = typeof candidate.weight === 'number' && Number.isFinite(candidate.weight)
    ? Math.max(0, candidate.weight)
    : undefined;
  const tags = Array.isArray(candidate.tags)
    ? candidate.tags
        .filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0)
        .map((tag) => tag.trim())
    : undefined;

  return {
    id,
    assetRef,
    enabled: candidate.enabled,
    ...(label.length > 0 ? { label } : {}),
    ...(weight !== undefined ? { weight } : {}),
    ...(tags && tags.length > 0 ? { tags } : {}),
  };
}

/**
 * Strict route validation for v3 manifests: the sanitized routes must
 * survive 1:1 (no silently dropped routes) and every selection target
 * must reference a declared action group.
 */
function sanitizeManifestActionRoutes(
  value: unknown,
  actionGroups: PetSuiteActionGroupsV2Portable,
): PetActionRoutesV1 | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as { version?: unknown; routes?: unknown };
  if (candidate.version !== 1 || !Array.isArray(candidate.routes)) {
    return null;
  }

  const actionRoutes = sanitizePetActionRoutesV1(candidate);
  if (!actionRoutes || actionRoutes.routes.length !== candidate.routes.length) {
    return null;
  }

  const groupIds = new Set(actionGroups.groups.map((group) => group.id));
  const everyTargetDeclared = actionRoutes.routes.every((route) => {
    const actionGroupIds = route.selection.type === 'single'
      ? [route.selection.actionGroupId]
      : route.selection.actionGroupIds;
    return actionGroupIds.every((actionGroupId) => groupIds.has(actionGroupId));
  });

  return everyTargetDeclared ? actionRoutes : null;
}

function sanitizeManifestGalleryItems(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageManifestGalleryItem[] | null {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.reduce<PetSuitePackageManifestGalleryItem[] | null>((items, item) => {
    if (items === null) {
      return null;
    }

    const hasRawAssetRef = typeof item === 'object'
      && item !== null
      && Object.prototype.hasOwnProperty.call(item, 'assetRef');
    const sanitizedItem = sanitizeManifestGalleryItem(item, assets);
    if (!sanitizedItem) {
      return hasRawAssetRef ? null : items;
    }

    items.push(sanitizedItem);
    return items;
  }, []);
}

function sanitizeManifestGalleryItem(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageManifestGalleryItem | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as Partial<PetSuitePackageManifestGalleryItem>;
  const id = typeof candidate.id === 'string' ? candidate.id.trim() : '';
  const name = typeof candidate.name === 'string' ? candidate.name.trim() : '';
  const originalImageName = typeof candidate.originalImageName === 'string' ? candidate.originalImageName.trim() : '';
  const userImageName = typeof candidate.userImageName === 'string' ? candidate.userImageName.trim() : '';
  const assetRef = sanitizeManifestGalleryAssetRef(candidate.assetRef, assets);

  if (id.length === 0 || name.length === 0 || originalImageName.length === 0 || !assetRef) {
    return null;
  }

  return {
    id,
    name,
    originalImageName,
    userImageName,
    assetRef,
  };
}

function sanitizeManifestGalleryAssetRef(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageAssetRef | undefined {
  const ref = sanitizeManifestAppearanceRef(value);
  if (!ref) {
    return undefined;
  }

  if (ref.type === 'package' && !assets[ref.assetId]) {
    return undefined;
  }

  return ref;
}

function sanitizeManifestAppearanceRefs(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageAppearanceRefs | null {
  if (typeof value !== 'object' || value === null) {
    return {};
  }

  const candidate = value as Partial<Record<PetVisualSlot, unknown>>;
  return SUPPORTED_VISUAL_SLOTS.reduce<PetSuitePackageAppearanceRefs | null>((refs, slot) => {
    if (refs === null) {
      return null;
    }

    const rawRef = candidate[slot];
    if (rawRef === undefined) {
      return refs;
    }

    const ref = sanitizeManifestAppearanceRef(rawRef);
    if (!ref) {
      return null;
    }

    if (ref.type === 'package' && !assets[ref.assetId]) {
      return null;
    }

    refs[slot] = ref;
    return refs;
  }, {});
}

function sanitizeManifestAppearanceRef(value: unknown): PetSuitePackageAssetRef | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  const candidate = value as Partial<PetSuitePackageAssetRef>;
  if (candidate.type === 'package') {
    const assetId = typeof candidate.assetId === 'string' ? candidate.assetId.trim() : '';
    return isSafePackageAssetId(assetId) ? { type: 'package', assetId } : undefined;
  }

  if (candidate.type === 'system') {
    const assetId = typeof candidate.assetId === 'string' ? candidate.assetId.trim() : '';
    if (!BUILT_IN_ASSET_REGISTRY[assetId]) {
      return undefined;
    }
    return sanitizeSuiteAssetRefs({ idle: { type: 'system', assetId } }).idle;
  }

  return undefined;
}

function sanitizeManifestActionAssetRef(
  value: unknown,
  assets: PetSuitePackageManifestAssets,
): PetSuitePackageAssetRef | undefined {
  const ref = sanitizeManifestAppearanceRef(value);
  if (!ref) {
    return undefined;
  }

  if (ref.type === 'package' && !assets[ref.assetId]) {
    return undefined;
  }

  return ref;
}

function sanitizeManifestAssets(value: unknown): PetSuitePackageManifestAssets | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }

  return Object.entries(value as Record<string, unknown>).reduce<PetSuitePackageManifestAssets | null>((assets, [rawAssetId, rawAsset]) => {
    if (assets === null) {
      return null;
    }

    const assetId = rawAssetId.trim();
    const asset = sanitizeManifestAsset(rawAsset);
    if (!isSafePackageAssetId(assetId) || !asset) {
      return null;
    }

    assets[assetId] = asset;
    return assets;
  }, {});
}

function sanitizeManifestAsset(value: unknown): PetSuitePackageManifestAsset | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as Partial<PetSuitePackageManifestAsset>;
  const path = typeof candidate.path === 'string' ? candidate.path.trim() : '';

  if (!isSafePackageAssetPath(path)) {
    return null;
  }

  if (candidate.mime !== 'image/png' && candidate.mime !== 'image/webp') {
    return null;
  }

  if (!isMatchingPackageAssetMime(path, candidate.mime)) {
    return null;
  }

  if (typeof candidate.size !== 'number' || !Number.isFinite(candidate.size)) {
    return null;
  }

  const size = Math.round(candidate.size);
  if (size <= 0) {
    return null;
  }

  return {
    path,
    mime: candidate.mime,
    size,
  };
}

function isSafePackageAssetId(assetId: string): boolean {
  if (assetId.length === 0 || assetId.length > ZPET_PACKAGE_LIMITS.assetIdMaxLength) {
    return false;
  }

  return PACKAGE_ASSET_ID_PATTERN.test(assetId);
}

function isSafePackageAssetPath(path: string): boolean {
  if (path.length === 0 || path.length > ZPET_PACKAGE_LIMITS.pathMaxLength || path.includes('\0')) {
    return false;
  }

  if (
    path.startsWith('/')
    || URL_PROTOCOL_PATTERN.test(path)
    || path.includes('\\')
    || path.split('/').some((segment) => segment.length === 0 || segment === '.' || segment === '..')
  ) {
    return false;
  }

  return PACKAGE_ASSET_PATH_PATTERN.test(path);
}

function isMatchingPackageAssetMime(path: string, mime: PetSuitePackageAssetMime): boolean {
  const normalizedPath = path.toLowerCase();

  if (normalizedPath.endsWith('.png')) {
    return mime === 'image/png';
  }

  return mime === 'image/webp';
}
