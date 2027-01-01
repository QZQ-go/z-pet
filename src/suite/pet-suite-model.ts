import type { PetPackageClip } from './pet-suite-clip-manifest';
import type { PetMaterialClipRef } from "./pet-material-clip";
import type { PetAiPersona } from '../ai/pet-ai-persona';
import type { PetKnowledgeSkill } from '../ai/pet-knowledge-skill';
import type { PetVisualSlot } from '../asset-store/pet-appearance';
import type { PetActionTemplateDefinitionV1 } from '../runtime/pet-action-template-registry';
import type { PetIdleMotionStyle } from '../runtime/pet-idle-motion-style';
import type { PetRuntimeRestConfig, PetSchedulerConfig } from '../runtime/pet-runtime-contract';
import type { PetActionEditorCreatedActionGroupInput, PetActionEditorSuiteActionGroupInput, PetActionGroupSetting } from './pet-action-editor-model';
import type { PetSuiteActionGroupsV2 } from './pet-action-group-v2';
import type { PetActionRoutesV1 } from './pet-action-routes';
import type { PetChatStageProfile } from './pet-chat-stage-profile';
import type { PetSpeechPoseConfig } from './pet-speech-pose';
import type { PetSuitePackageInteractionProfile } from './pet-suite-interaction-profile';
import type { PetSuitePackageMetadata } from './pet-suite-package-metadata';
import type { PetTriggerBindings } from './pet-trigger-bindings';

export interface PetSuiteClip extends Omit<PetPackageClip, 'pages'> {
  /** Internal immutable assets, excluded from portrait/gallery membership. */
  pages: SuiteAssetRef[];
}

export interface PetSuite {
  clips?: Record<string, PetSuiteClip>;
  id: string;
  name: string;
  /** Local timestamp for when this suite was imported into the current app. */
  importedAt?: string;
  /** Local archive identity attested by the install job, never read from or written to a portable package. */
  importedPackageSha256?: string;
  /** Public package metadata retained across package import and re-export. */
  packageMetadata?: PetSuitePackageMetadata;
  interactionProfile?: PetSuitePackageInteractionProfile;
  provenance?: PetSuiteProvenance;
  schedulerConfig?: PetSchedulerConfig;
  idleMotionStyle?: PetIdleMotionStyle;
  restConfig?: PetRuntimeRestConfig;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  appearanceRefs: SuiteAppearanceRefs;
  actionEditorActionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  actionGroups?: PetActionEditorSuiteActionGroupInput[];
  actionGroupsV2?: PetSuiteActionGroupsV2;
  /** Version 2 stores playback in templates, including migrated head-pat loops. */
  actionTemplatePlaybackVersion?: 2;
  actionTemplates?: PetActionTemplateDefinitionV1[];
  actionRoutes?: PetActionRoutesV1;
  /** Suite-owned speaking poses for quick replies; shared with `.zpet` packages. Absent means never configured. */
  speechPose?: PetSpeechPoseConfig;
  /** @deprecated Read-only editor projection. Persist V2 groups instead. */
  createdActionGroups: PetActionEditorCreatedActionGroupInput[];
  /** @deprecated Read-only material-pool projection. Persist V2 pools instead. */
  actionGroupMaterialPools?: PetActionGroupMaterialPool[];
  /** @deprecated Read-only lifecycle projection. Persist V2 lifecycle instead. */
  removedActionEditorActionGroupIds?: string[];
  /** @deprecated Read-only flat trigger projection. Persist `actionRoutes` instead. */
  triggerBindings?: PetTriggerBindings;
  galleryItems: PetGalleryItem[];
  /** Local only. Copied, imported or edited avatar and persona fields own their values, including absence. */
  ownsIdentity?: true;
  avatar?: PetSuiteAvatar;
  aiPersona?: PetAiPersona;
  /** Suite-owned chat companion stage presentation override; shared with `.zpet` packages. */
  chatStage?: PetChatStageProfile;
  /** Suite-owned read-only character knowledge skill; travels with shared packages. */
  knowledgeSkill?: PetKnowledgeSkill;
}

export type PetSuiteProvenance =
  | { type: 'builtin' }
  | { type: 'user' }
  | { type: 'imported'; packageId?: string };

export interface PetSuitePolicy {
  canEdit: boolean;
  canRename: boolean;
  canDelete: boolean;
  canDuplicate: boolean;
  canExport: boolean;
  /** Idle motion is a presentation choice; the bundled pet stores it in the profile. */
  canChooseIdleMotion: boolean;
}

export type SuiteAssetRef =
  | { type: 'system'; assetId: string }
  | { type: 'user'; assetId: string };

export type SuiteAppearanceRefs = Partial<Record<PetVisualSlot, SuiteAssetRef>>;

/**
 * Suite-owned avatar metadata.  The finished square image is the only
 * required display value; source/crop are retained so the editor can be
 * reopened without silently following a later idle-image change.
 */
export interface PetSuiteAvatar<TRef = SuiteAssetRef> {
  schemaVersion: 1;
  assetRef: TRef;
  source?: {
    assetRef: TRef;
    crop: PetSuiteAvatarCrop;
  };
}

export interface PetSuiteAvatarCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PetActionGroupMaterialPool {
  actionGroupId: string;
  coverMaterialId?: string;
  coverAssetRef: SuiteAssetRef | null;
  materialRefs: PetActionGroupMaterialRef[];
}

export interface PetActionGroupMaterialRef {
  /** Stable within this group. Absent only on legacy inputs. */
  materialId?: string;
  clipRef?: PetMaterialClipRef;
  assetRef: SuiteAssetRef;
  enabled: boolean;
  label?: string;
  /** @deprecated Compatibility projection of V2 material metadata. */
  weight?: number;
  /** @deprecated Compatibility projection of V2 material metadata. */
  tags?: string[];
}

export interface PetGalleryItem {
  id: string;
  /** Canonical suite membership identity. `assetId` remains a read-only legacy alias. */
  assetRef?: SuiteAssetRef;
  assetId?: string;
  name: string;
  originalImageName: string;
  userImageName: string;
  src: string;
  suiteId?: string;
}

export const MIN_IDLE_REST_DELAY_MS = 5_000;
export const MAX_IDLE_REST_DELAY_MS = 60_000;
export const MIN_REST_DURATION_MS = 2_000;
export const MAX_REST_DURATION_MS = 20_000;

export const DEFAULT_PET_SUITE_ID = 'default-suite';
export const DEFAULT_PET_SUITE_NAME = '猫娘小Z';

export const SUPPORTED_PET_VISUAL_SLOTS = [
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

export const SUPPORTED_CREATED_ACTION_GROUP_STATE_GROUP_IDS = [
  'idle',
  'free-activity',
  'user-feedback',
  'expression',
  'working',
] as const;
