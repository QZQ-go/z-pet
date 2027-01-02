import type { PetActionEditorCreatedActionGroupInput, PetActionEditorSuiteActionGroupInput, PetActionGroupSetting } from '../suite/pet-action-editor-model';
import type { PetSuiteActionGroupsV2 } from '../suite/pet-action-group-v2';
import type { PetActionRoutesV1 } from '../suite/pet-action-routes';
import type { PetAiPersona } from '../ai/pet-ai-persona';
import type { PetVisualSlot } from '../asset-store/pet-appearance';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import type { PetRuntimeRestConfig, PetSchedulerConfig } from '../runtime/pet-runtime-contract';
import type { PetPerformancePowerMode } from '../runtime/pet-performance-profile';
import type { PetIdleMotionStyle } from '../runtime/pet-idle-motion-style';
import type { PetTriggerBindings } from '../suite/pet-trigger-bindings';
import type { PetActionTemplateDefinitionV1 } from '../runtime/pet-action-template-registry';
import type {
  PetActionGroupMaterialPool,
  PetGalleryItem,
  PetSuite,
  PetSuiteAvatar,
  SuiteAppearanceRefs,
} from '../suite/pet-suite-model';

export {
  DEFAULT_PET_SUITE_ID,
  DEFAULT_PET_SUITE_NAME,
  MAX_IDLE_REST_DELAY_MS,
  MAX_REST_DURATION_MS,
  MIN_IDLE_REST_DELAY_MS,
  MIN_REST_DURATION_MS,
  SUPPORTED_CREATED_ACTION_GROUP_STATE_GROUP_IDS,
  SUPPORTED_PET_VISUAL_SLOTS,
} from '../suite/pet-suite-model';
export type {
  PetActionGroupMaterialPool,
  PetActionGroupMaterialRef,
  PetGalleryItem,
  PetSuite,
  PetSuiteAvatar,
  PetSuiteAvatarCrop,
  PetSuitePolicy,
  PetSuiteProvenance,
  SuiteAppearanceRefs,
  SuiteAssetRef,
} from '../suite/pet-suite-model';
export type { PetPortableSuite, PetSuitePackage } from '../suite/pet-suite-package-dto';

export type PetRendererPreference = 'webview';

/**
 * App-scoped UI theme preference（ZP-2026-0097.4）：与 `performancePowerMode`
 * 同级，不落入套组、`.zpet` 包、localAppState 或凭据。
 */
export type PetThemePreference = 'light' | 'dark';

/** App-scoped lifetime for the desktop quick-reply bubble, in whole seconds. */
export type PetReplyBubbleDurationSeconds = number;

export const FREE_ACTIVITY_LINE_CHANCE_PERCENTS = [10, 25, 75, 100] as const;
export type FreeActivityLineChancePercent = typeof FREE_ACTIVITY_LINE_CHANCE_PERCENTS[number];
export const DEFAULT_FREE_ACTIVITY_LINE_CHANCE_PERCENT: FreeActivityLineChancePercent = 25;

export interface PetGlobalShortcuts {
  quickInput: string;
  togglePet: string;
}

export interface PetInteractionSettings {
  touchAi: boolean;
  activityContext: boolean;
}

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
  /** Profile-wide touch bounce controls, shared by every installed suite. */
  touchBounceStrengthPercent: number;
  touchBounceDurationMs: number;
  performancePowerMode: PetPerformancePowerMode;
  rendererPreference: PetRendererPreference;
  themePreference: PetThemePreference;
  replyBubbleDurationSeconds: PetReplyBubbleDurationSeconds;
  /** App-scoped free-activity rest interval shared by every installed suite. */
  freeActivityIntervalSeconds: number;
  /** Profile-wide, independent of explicit authoring previews. */
  actionLinesEnabled?: boolean;
  /** Profile-wide chance of speaking when an automatic activity has matching lines. */
  freeActivityLineChancePercent?: FreeActivityLineChancePercent;
  /** Explicit opt-ins keyed by local suite ID, never part of a shared suite. */
  petInteractions?: Record<string, PetInteractionSettings>;
  /**
   * Profile-local idle motion choice for the bundled pet, whose suite record is
   * read-only. Absent means "follow the official default". Never exported or backed up.
   */
  builtinIdleMotionOverride?: PetIdleMotionStyle;
  /** Profile-local, one-way dismissal of the online suggestions beside owned pets. */
  petRecommendationsDismissed?: boolean;
  /** Application-owned eligibility for the bundled pet's first meeting. */
  firstMeetingPending?: boolean;
  /** Native global keyboard shortcuts, independent of suite packages. */
  globalShortcuts: PetGlobalShortcuts;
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

export type PetPreferencesInput = Omit<PetPreferences, 'schedulerConfig' | 'restConfig' | 'appearanceRefs' | 'actionEditorActionGroupSettings' | 'actionGroups' | 'actionGroupsV2' | 'actionTemplates' | 'actionRoutes' | 'createdActionGroups' | 'actionGroupMaterialPools' | 'removedActionEditorActionGroupIds' | 'triggerBindings' | 'galleryItems' | 'avatar' | 'aiPersona' | 'gallerySystemItemNames' | 'performancePowerMode' | 'rendererPreference' | 'themePreference' | 'replyBubbleDurationSeconds' | 'freeActivityIntervalSeconds' | 'globalShortcuts' | 'suiteLibrary' | 'suiteRecoverySlots' | 'suiteRecoveryCorruptSuiteIds' | 'localAppState' | 'touchBounceStrengthPercent' | 'touchBounceDurationMs'> & {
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
  freeActivityIntervalSeconds?: number;
  globalShortcuts?: PetGlobalShortcuts;
  suiteLibrary?: PetSuiteLibrary;
  suiteRecoverySlots?: Record<string, PetSuiteRecoverySlot>;
  suiteRecoveryCorruptSuiteIds?: string[];
  localAppState?: PetLocalAppState;
  touchBounceStrengthPercent?: number;
  touchBounceDurationMs?: number;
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
export const DEFAULT_FREE_ACTIVITY_INTERVAL_SECONDS = 10;
export const MIN_FREE_ACTIVITY_INTERVAL_SECONDS = 5;
export const MAX_FREE_ACTIVITY_INTERVAL_SECONDS = 60;
export const DEFAULT_GLOBAL_SHORTCUTS: PetGlobalShortcuts = {
  quickInput: 'CommandOrControl+Shift+Space',
  togglePet: 'CommandOrControl+Alt+P',
};
export const WINDOWS_DEFAULT_GLOBAL_SHORTCUTS: PetGlobalShortcuts = {
  quickInput: 'Ctrl+Alt+Space',
  togglePet: 'Ctrl+Alt+P',
};
export const MIN_DIVIDER_PERCENT = 0;
export const MAX_DIVIDER_PERCENT = 100;
export const PREFERENCES_KEY = 'z-pet:preferences';
