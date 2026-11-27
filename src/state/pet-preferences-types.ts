import type { PetActionEditorCreatedActionGroupInput, PetActionEditorSuiteActionGroupInput, PetActionGroupSetting } from '../suite/pet-action-editor-model';
import type { PetSuiteActionGroupsV2 } from '../suite/pet-action-group-v2';
import type { PetActionRoutesV1 } from '../suite/pet-action-routes';
import type { PetAiPersona } from '../ai/pet-ai-persona';
import type { PetKnowledgeSkill } from '../ai/pet-knowledge-skill';
import type { PetChatStageProfile } from './pet-chat-stage-profile';
import type { PetVisualSlot } from '../asset-store/pet-appearance';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import type { PetRuntimeRestConfig, PetSchedulerConfig } from '../runtime/pet-runtime-contract';
import type { PetIdleMotionStyle } from '../runtime/pet-idle-motion-style';
import type { PetPerformancePowerMode } from '../runtime/pet-performance-profile';
import type { PetTriggerBindings } from './pet-trigger-bindings';
import type { PetActionTemplateDefinitionV1 } from '../runtime/pet-action-template-registry';
import type { PetSuitePackageMetadata } from '../suite/pet-suite-package-metadata';
import type { PetSuitePackageInteractionProfile } from '../suite/pet-suite-interaction-profile';

export type PetRendererPreference = 'webview';

/**
 * App-scoped UI theme preference（ZP-2026-0097.4）：与 `performancePowerMode`
 * 同级，不落入套组、`.zpet` 包、localAppState 或凭据。
 */
export type PetThemePreference = 'light' | 'dark';

/** App-scoped lifetime for the desktop quick-reply bubble, in whole seconds. */
export type PetReplyBubbleDurationSeconds = number;

export interface PetPreferences {
  petScale: number;
  schedulerConfig?: PetSchedulerConfig;
  restConfig: PetRuntimeRestConfig;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  appearanceRefs: SuiteAppearanceRefs;
  /** @deprecated Read-only editor projection. Persist V2 behavior instead. */
  actionEditorActionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  /** @deprecated Read-only editor projection. Persist `actionGroupsV2` instead. */
  actionGroups?: PetActionEditorSuiteActionGroupInput[];
  actionGroupsV2?: PetSuiteActionGroupsV2;
  actionTemplatePlaybackVersion?: 2;
  /** Suite-owned user/imported action templates. Built-ins stay in the runtime catalog. */
  actionTemplates?: PetActionTemplateDefinitionV1[];
  actionRoutes?: PetActionRoutesV1;
  /** @deprecated Read-only editor projection. Persist V2 groups instead. */
  createdActionGroups: PetActionEditorCreatedActionGroupInput[];
  /** @deprecated Read-only material-pool projection. Persist V2 pools instead. */
  actionGroupMaterialPools?: PetActionGroupMaterialPool[];
  /** @deprecated Read-only lifecycle projection. Persist V2 lifecycle instead. */
  removedActionEditorActionGroupIds?: string[];
  /** @deprecated Read-only flat trigger projection. Persist `actionRoutes` instead. */
  triggerBindings: PetTriggerBindings;
  galleryItems: PetGalleryItem[];
  avatar?: PetSuiteAvatar;
  aiPersona?: PetAiPersona;
  gallerySystemItemNames: Record<string, string>;
  dividerPercent: number;
  performancePowerMode: PetPerformancePowerMode;
  rendererPreference: PetRendererPreference;
  themePreference: PetThemePreference;
  replyBubbleDurationSeconds: PetReplyBubbleDurationSeconds;
  suiteLibrary: PetSuiteLibrary;
  /** One local, non-exported recovery snapshot per suite. */
  suiteRecoverySlots: Record<string, PetSuiteRecoverySlot>;
  /** Target suite ids whose persisted recovery slot failed structural validation. */
  suiteRecoveryCorruptSuiteIds: string[];
  localAppState: PetLocalAppState;
}

export interface PetSuiteRecoverySlot {
	suite: PetSuite;
	savedAt: string;
}

export interface PetSuite {
  id: string;
  name: string;
  /** Local timestamp for when this suite was imported into the current app. */
  importedAt?: string;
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
  /** @deprecated Read-only editor projection. Persist V2 groups instead. */
  createdActionGroups: PetActionEditorCreatedActionGroupInput[];
  /** @deprecated Read-only material-pool projection. Persist V2 pools instead. */
  actionGroupMaterialPools?: PetActionGroupMaterialPool[];
  /** @deprecated Read-only lifecycle projection. Persist V2 lifecycle instead. */
  removedActionEditorActionGroupIds?: string[];
  /** @deprecated Read-only flat trigger projection. Persist `actionRoutes` instead. */
  triggerBindings?: PetTriggerBindings;
  galleryItems: PetGalleryItem[];
  avatar?: PetSuiteAvatar;
  aiPersona?: PetAiPersona;
  /** Suite-owned chat companion stage presentation override; shared with `.zpet` packages. */
  chatStage?: PetChatStageProfile;
  /** Suite-owned read-only character knowledge skill; travels with shared packages. */
  knowledgeSkill?: PetKnowledgeSkill;
}

export type PetSuiteProvenance =
  | { type: 'template-seeded'; templateId: string; templateVersion: number }
  | { type: 'user' }
  | { type: 'imported'; packageId?: string };

export interface PetSuitePolicy {
  canEdit: boolean;
  canRename: boolean;
  canDelete: boolean;
  canDuplicate: boolean;
  canExport: boolean;
  canResetFromTemplate: boolean;
  resetTemplateId?: string;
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
  coverAssetRef: SuiteAssetRef | null;
  materialRefs: PetActionGroupMaterialRef[];
}

export interface PetActionGroupMaterialRef {
  assetRef: SuiteAssetRef;
  enabled: boolean;
  label?: string;
  /** @deprecated Compatibility projection of V2 material metadata. */
  weight?: number;
  /** @deprecated Compatibility projection of V2 material metadata. */
  tags?: string[];
}

export interface PetSuiteLibrary {
  activeSuiteId: string;
  suites: PetSuite[];
}

export interface PetLocalAppState {
  petScale: number;
  galleryItems: PetGalleryItem[];
  gallerySystemItemNames: Record<string, string>;
  dividerPercent: number;
  petWindowPosition?: PetWindowPosition;
}

export interface PetWindowPosition {
  x: number;
  y: number;
}

export interface PetSuitePackage {
  format: 'zpet';
  version: 3;
  metadata: PetSuitePackageMetadata;
  suite: PetPortableSuite;
}

export interface PetPortableSuite {
  name: string;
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

export type PetPreferencesInput = Omit<PetPreferences, 'schedulerConfig' | 'restConfig' | 'appearanceRefs' | 'actionEditorActionGroupSettings' | 'actionGroups' | 'actionGroupsV2' | 'actionTemplates' | 'actionRoutes' | 'createdActionGroups' | 'actionGroupMaterialPools' | 'removedActionEditorActionGroupIds' | 'triggerBindings' | 'galleryItems' | 'avatar' | 'aiPersona' | 'gallerySystemItemNames' | 'performancePowerMode' | 'rendererPreference' | 'themePreference' | 'replyBubbleDurationSeconds' | 'suiteLibrary' | 'suiteRecoverySlots' | 'suiteRecoveryCorruptSuiteIds' | 'localAppState'> & {
  schedulerConfig?: PetSchedulerConfig;
  restConfig?: PetRuntimeRestConfig;
  appearanceRefs?: SuiteAppearanceRefs;
  actionEditorActionGroupSettings?: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  actionGroups?: PetActionEditorSuiteActionGroupInput[];
  actionGroupsV2?: PetSuiteActionGroupsV2;
  actionTemplates?: PetActionTemplateDefinitionV1[];
  actionRoutes?: PetActionRoutesV1;
  /** @deprecated Compatibility adapter input; edit V2 groups instead. */
  createdActionGroups?: PetActionEditorCreatedActionGroupInput[];
  /** @deprecated Compatibility adapter input; edit V2 pools instead. */
  actionGroupMaterialPools?: PetActionGroupMaterialPool[];
  /** @deprecated Compatibility adapter input; edit V2 lifecycle instead. */
  removedActionEditorActionGroupIds?: string[];
  /** @deprecated Compatibility adapter input; edit routes instead. */
  triggerBindings?: PetTriggerBindings;
  galleryItems?: PetGalleryItem[];
  avatar?: PetSuiteAvatar;
  aiPersona?: PetAiPersona;
  gallerySystemItemNames?: Record<string, string>;
  performancePowerMode?: PetPerformancePowerMode;
  rendererPreference?: PetRendererPreference;
  themePreference?: PetThemePreference;
  replyBubbleDurationSeconds?: PetReplyBubbleDurationSeconds;
  suiteLibrary?: PetSuiteLibrary;
  suiteRecoverySlots?: Record<string, PetSuiteRecoverySlot>;
  suiteRecoveryCorruptSuiteIds?: string[];
  localAppState?: PetLocalAppState;
  installedAssetRegistry?: InstalledAssetRegistry;
};

export interface PetPreferencesLoadOptions {
  installedAssetRegistry?: InstalledAssetRegistry;
  onDiagnostic?: (event: PetPreferencesDiagnosticEvent) => void;
}

export type PetPreferencesDiagnosticEvent =
  | {
      category: 'preferences-storage-read';
      message: string;
      reason: string;
      payload?: Record<string, string | number | boolean | null>;
    }
  | {
      category: 'preferences-storage-write';
      message: string;
      reason: string;
      payload?: Record<string, string | number | boolean | null>;
    };

export interface ImportPetSuitePackageOptions {
  installedAssetRegistry?: InstalledAssetRegistry;
  trustImportedPersona?: boolean;
  /** Only the reviewed import flow sets this after the user inspects the package lore. */
  trustImportedKnowledgeSkill?: boolean;
  /**
   * Stable suite identity planned before side effects (ZP-2026-0153). Install
   * jobs persist it so retries and recovery never invent a new identity.
   */
  suiteId?: string;
  /** Explicitly replace this suite; plain imports never use this path. */
  replaceSuiteId?: string;
}

export const DEFAULT_PET_SCALE = 1;
export const MIN_PET_SCALE = 0.5;
export const MAX_PET_SCALE = 2;
export const DEFAULT_DIVIDER_PERCENT = 50;
export const DEFAULT_PERFORMANCE_POWER_MODE: PetPerformancePowerMode = 'default';
export const DEFAULT_PET_RENDERER_PREFERENCE: PetRendererPreference = 'webview';
export const DEFAULT_PET_THEME_PREFERENCE: PetThemePreference = 'light';
export const DEFAULT_PET_REPLY_BUBBLE_DURATION_SECONDS: PetReplyBubbleDurationSeconds = 5;
export const MIN_PET_REPLY_BUBBLE_DURATION_SECONDS = 3;
export const MAX_PET_REPLY_BUBBLE_DURATION_SECONDS = 15;
export const MIN_DIVIDER_PERCENT = 0;
export const MAX_DIVIDER_PERCENT = 100;
export const MIN_IDLE_REST_DELAY_MS = 5_000;
export const MAX_IDLE_REST_DELAY_MS = 60_000;
export const MIN_REST_DURATION_MS = 2_000;
export const MAX_REST_DURATION_MS = 20_000;
export const DEFAULT_PET_SUITE_ID = 'default-suite';
export const DEFAULT_PET_SUITE_NAME = '猫娘小Z';
export const DEFAULT_SYSTEM_SUITE_TEMPLATE_ID = 'default-pet';
// v4 的差异是默认 persona 的猫娘口癖密度提升：tone 明确"喵"是常用口癖、活泼时句尾
// 带"～"，示例台词 5 条全部带"喵"、多数带"～"。v3 的差异是模板携带的默认
// persona 按 ZP-2026-0142 重做（身份只写是谁与外貌、关系独立、coreTraits 改可观察
// 倾向、口癖清空、示例台词 4 条）；独立的 speechStyle.catchphrases 字段其后由
// ZP-2026-0143 删除。与 v2 一样，版本只声明模板内容代次；
// 已存在的 working suite 不会被静默改写，需要显式迁移或用户执行恢复默认。
export const DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION = 4;
export const PREFERENCES_KEY = 'z-pet:preferences';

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
