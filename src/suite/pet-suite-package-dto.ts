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
import type { PetSuitePackageInteractionProfile } from './pet-suite-interaction-profile';
import type { PetSuitePackageMetadata } from './pet-suite-package-metadata';
import type { PetSpeechPoseConfig } from './pet-speech-pose';
import type { PetActionGroupMaterialPool, PetGalleryItem, PetSuiteAvatar, PetSuiteClip, PetSuiteProvenance, SuiteAppearanceRefs } from './pet-suite-model';
import type { PetTriggerBindings } from './pet-trigger-bindings';

/** Compatibility DTO for the inline preferences import/export adapter. */
export interface PetSuitePackage {
  format: 'zpet';
  version: 3 | 4;
  metadata: PetSuitePackageMetadata;
  suite: PetPortableSuite;
}

export interface PetPortableSuite {
  clips?: Record<string, PetSuiteClip>;
  name: string;
  interactionProfile?: PetSuitePackageInteractionProfile;
  /** Suite-owned speaking poses; absent means never configured. Older clients drop the unknown field. */
  speechPose?: PetSpeechPoseConfig;
  provenance?: PetSuiteProvenance;
  schedulerConfig?: PetSchedulerConfig;
  idleMotionStyle?: PetIdleMotionStyle;
  restConfig?: PetRuntimeRestConfig;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  appearanceRefs: SuiteAppearanceRefs;
  actionEditorActionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  actionGroups?: PetActionEditorSuiteActionGroupInput[];
  actionGroupsV2?: PetSuiteActionGroupsV2;
  actionTemplatePlaybackVersion?: 2;
  actionTemplates?: PetActionTemplateDefinitionV1[];
  actionRoutes?: PetActionRoutesV1;
  /** @deprecated Compatibility adapter for older package consumers. */
  createdActionGroups: PetActionEditorCreatedActionGroupInput[];
  /** @deprecated Compatibility adapter for older package consumers. */
  actionGroupMaterialPools?: PetActionGroupMaterialPool[];
  /** @deprecated Compatibility adapter for older package consumers. */
  removedActionEditorActionGroupIds?: string[];
  /** @deprecated Compatibility adapter for older package consumers. */
  triggerBindings?: PetTriggerBindings;
  galleryItems: PetGalleryItem[];
  avatar?: PetSuiteAvatar;
  aiPersona?: PetAiPersona;
  chatStage?: PetChatStageProfile;
  knowledgeSkill?: PetKnowledgeSkill;
}
