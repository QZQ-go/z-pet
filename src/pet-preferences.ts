import type {
  PetActionEditorAssetRef,
  PetActionEditorCreatedActionGroupInput,
  PetActionEditorSuiteActionGroupInput,
  PetActionGroupSetting,
} from './pet-action-editor-model';
import {
  createDefaultPetActionEditorSuiteActionGroups,
  getPetActionEditorActionGroupDefinition,
  isBuiltInActionEditorActionGroupId,
  isRemovableBuiltInActionEditorActionGroupId,
} from './pet-action-editor-model';
import {
  clonePetAiPersona,
  createDefaultPetAiPersona,
  type PetAiPersona,
  sanitizePetAiPersona,
} from './pet-ai-persona';
import type { PetVisualSlot } from './pet-appearance';
import {
	adaptAppliedPetActionForMode,
	getAppliedPetActionsForMode,
	getFreeActivityActionTemplateCatalog,
} from './pet-applied-actions';
import type { InstalledAssetRegistry } from './pet-asset-registry';
import { getRequiredMotionDurationMsForPresets } from './pet-motion-contract';
import {
  DEFAULT_PET_REST_CONFIG,
  type PetRuntimeRestConfig,
} from './pet-runtime-contract';
import {
  resolveActionGroupAssetSources,
  resolveSuiteAppearanceSources,
} from './pet-suite-asset-resolver';

export interface PetPreferences {
  petScale: number;
  restConfig: PetRuntimeRestConfig;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  appearanceRefs: SuiteAppearanceRefs;
  actionEditorActionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  actionGroups?: PetActionEditorSuiteActionGroupInput[];
  createdActionGroups: PetActionEditorCreatedActionGroupInput[];
  removedActionEditorActionGroupIds?: string[];
  galleryItems: PetGalleryItem[];
  aiPersona?: PetAiPersona;
  gallerySystemItemNames: Record<string, string>;
  dividerPercent: number;
  suiteLibrary: PetSuiteLibrary;
  localAppState: PetLocalAppState;
}

export interface PetSuite {
  id: string;
  name: string;
  restConfig: PetRuntimeRestConfig;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  appearanceRefs: SuiteAppearanceRefs;
  actionEditorActionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  actionGroups?: PetActionEditorSuiteActionGroupInput[];
  createdActionGroups: PetActionEditorCreatedActionGroupInput[];
  removedActionEditorActionGroupIds?: string[];
  galleryItems: PetGalleryItem[];
  aiPersona?: PetAiPersona;
}

export type SuiteAssetRef =
  | { type: 'system'; assetId: string }
  | { type: 'user'; assetId: string };

export type SuiteAppearanceRefs = Partial<Record<PetVisualSlot, SuiteAssetRef>>;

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
  format: 'z-pet-suite';
  version: 1;
  suite: PetPortableSuite;
}

export interface PetPortableSuite {
  name: string;
  restConfig: PetRuntimeRestConfig;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  appearanceRefs: SuiteAppearanceRefs;
  actionEditorActionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  actionGroups?: PetActionEditorSuiteActionGroupInput[];
  createdActionGroups: PetActionEditorCreatedActionGroupInput[];
  removedActionEditorActionGroupIds?: string[];
  galleryItems: PetGalleryItem[];
  aiPersona?: PetAiPersona;
}

export interface PetGalleryItem {
  id: string;
  assetId?: string;
  name: string;
  originalImageName: string;
  userImageName: string;
  src: string;
  suiteId?: string;
}

export type PetPreferencesInput = Omit<PetPreferences, 'appearanceRefs' | 'actionEditorActionGroupSettings' | 'actionGroups' | 'createdActionGroups' | 'removedActionEditorActionGroupIds' | 'galleryItems' | 'aiPersona' | 'gallerySystemItemNames' | 'suiteLibrary' | 'localAppState'> & {
  appearanceRefs?: SuiteAppearanceRefs;
  actionEditorActionGroupSettings?: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  actionGroups?: PetActionEditorSuiteActionGroupInput[];
  createdActionGroups?: PetActionEditorCreatedActionGroupInput[];
  removedActionEditorActionGroupIds?: string[];
  galleryItems?: PetGalleryItem[];
  aiPersona?: PetAiPersona;
  gallerySystemItemNames?: Record<string, string>;
  suiteLibrary?: PetSuiteLibrary;
  localAppState?: PetLocalAppState;
  installedAssetRegistry?: InstalledAssetRegistry;
};

interface PetPreferencesCandidate {
  petScale?: unknown;
  restConfig?: unknown;
  appearanceSources?: unknown;
  appearanceRefs?: unknown;
  actionEditorActionGroupSettings?: unknown;
  actionGroups?: unknown;
  createdActionGroups?: unknown;
  removedActionEditorActionGroupIds?: unknown;
  galleryItems?: unknown;
  aiPersona?: unknown;
  gallerySystemItemNames?: unknown;
  dividerPercent?: unknown;
  suiteLibrary?: unknown;
  localAppState?: unknown;
  installedAssetRegistry?: InstalledAssetRegistry;
}

export interface PetPreferencesLoadOptions {
  installedAssetRegistry?: InstalledAssetRegistry;
}

export interface ImportPetSuitePackageOptions {
  installedAssetRegistry?: InstalledAssetRegistry;
  trustImportedPersona?: boolean;
}

export const DEFAULT_PET_SCALE = 1;
export const MIN_PET_SCALE = 0.5;
export const MAX_PET_SCALE = 2;
export const DEFAULT_DIVIDER_PERCENT = 50;
export const MIN_DIVIDER_PERCENT = 0;
export const MAX_DIVIDER_PERCENT = 100;
export const MIN_IDLE_REST_DELAY_MS = 5_000;
export const MAX_IDLE_REST_DELAY_MS = 60_000;
export const MIN_REST_DURATION_MS = 2_000;
export const MAX_REST_DURATION_MS = 20_000;
export const DEFAULT_PET_SUITE_ID = 'default-suite';
export const DEFAULT_PET_SUITE_NAME = 'Default Pet';
const DEFAULT_ACTION_EDITOR_ACTION_GROUP_DURATION_MS = 5_000;
const LEGACY_ACTION_EDITOR_ACTION_GROUP_SETTINGS_KEYS = [
  ['ter', 'minalActionGroupSettings'].join(''),
  ['action', 'Studio', 'ActionGroupSettings'].join(''),
];
const RETIRED_BUILT_IN_SUITE_IDS = new Set(['built-in-ganyu-suite']);
const RETIRED_BUILT_IN_SUITE_NAMES = new Set(['Q版甘雨']);

export const PREFERENCES_KEY = 'z-pet:preferences';

const SUPPORTED_PET_VISUAL_SLOTS = [
  'idle',
  'working',
  'rest-phone',
  'rest-tiptoe',
  'rest-popsicle',
  'rest-looking',
  'feedback-head-pat',
  'feedback-shy',
  'feedback-phone-call',
  'expression',
  'expression-singing',
  'expression-crying',
  'expression-angry',
  'expression-happy',
  'expression-sleepy',
  'expression-smug',
  'expression-confused',
] as const satisfies readonly PetVisualSlot[];

const SUPPORTED_CREATED_ACTION_GROUP_STATE_GROUP_IDS = [
  'idle',
  'free-activity',
  'user-feedback',
  'expression',
  'working',
] as const;

interface ClampPetScaleOptions {
  max?: number;
}

export function clampPetScale(value: unknown, options: ClampPetScaleOptions = {}): number {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return DEFAULT_PET_SCALE;
  }

  const effectiveMax = typeof options.max === 'number' && Number.isFinite(options.max)
    ? Math.min(MAX_PET_SCALE, Math.max(MIN_PET_SCALE, options.max))
    : MAX_PET_SCALE;

  return Math.min(effectiveMax, Math.max(MIN_PET_SCALE, value));
}

export function clampIdleRestDelayMs(value: unknown): number {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return DEFAULT_PET_REST_CONFIG.idleRestDelayMs;
  }

  return Math.min(MAX_IDLE_REST_DELAY_MS, Math.max(MIN_IDLE_REST_DELAY_MS, Math.round(value)));
}

export function clampRestDurationMs(value: unknown): number {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return DEFAULT_PET_REST_CONFIG.restDurationMs;
  }

  return Math.min(MAX_REST_DURATION_MS, Math.max(MIN_REST_DURATION_MS, Math.round(value)));
}

export function clampDividerPercent(value: unknown): number {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return DEFAULT_DIVIDER_PERCENT;
  }

  return Math.min(MAX_DIVIDER_PERCENT, Math.max(MIN_DIVIDER_PERCENT, Math.round(value)));
}

export function sanitizePetWindowPosition(value: unknown): PetWindowPosition | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  const candidate = value as Partial<PetWindowPosition>;

  if (
    typeof candidate.x !== 'number' ||
    typeof candidate.y !== 'number' ||
    !Number.isFinite(candidate.x) ||
    !Number.isFinite(candidate.y) ||
    Math.abs(candidate.x) > 100_000 ||
    Math.abs(candidate.y) > 100_000
  ) {
    return undefined;
  }

  return {
    x: Math.round(candidate.x),
    y: Math.round(candidate.y),
  };
}

export function sanitizeRestConfig(value: unknown): PetRuntimeRestConfig {
  const parsed = typeof value === 'object' && value !== null
    ? value as Partial<PetRuntimeRestConfig>
    : {};

  return {
    idleRestDelayMs: clampIdleRestDelayMs(parsed.idleRestDelayMs),
    idleRestDelayJitterMs: DEFAULT_PET_REST_CONFIG.idleRestDelayJitterMs,
    restDurationMs: clampRestDurationMs(parsed.restDurationMs),
    restDurationJitterMs: DEFAULT_PET_REST_CONFIG.restDurationJitterMs,
  };
}

export function sanitizeAppearanceSources(value: unknown): Partial<Record<PetVisualSlot, string>> {
  if (typeof value !== 'object' || value === null) {
    return {};
  }

  const candidate = value as Partial<Record<PetVisualSlot, unknown>>;
  return SUPPORTED_PET_VISUAL_SLOTS.reduce<Partial<Record<PetVisualSlot, string>>>((sources, slot) => {
    const source = candidate[slot];

    if (
      typeof source === 'string' &&
      isSafePetImageSource(source) &&
      !isRetiredBundledDefaultImageSource(source)
    ) {
      sources[slot] = source;
    }

    return sources;
  }, {});
}

export function sanitizeSuiteAssetRefs(value: unknown): SuiteAppearanceRefs {
  if (typeof value !== 'object' || value === null) {
    return {};
  }

  const candidate = value as Partial<Record<PetVisualSlot, unknown>>;
  return SUPPORTED_PET_VISUAL_SLOTS.reduce<SuiteAppearanceRefs>((refs, slot) => {
    const ref = sanitizeSuiteAssetRef(candidate[slot]);

    if (ref) {
      refs[slot] = ref;
    }

    return refs;
  }, {});
}

export function sanitizeSuiteAssetRef(value: unknown): SuiteAssetRef | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  const candidate = value as Partial<SuiteAssetRef>;

  if (
    (candidate.type !== 'system' && candidate.type !== 'user') ||
    typeof candidate.assetId !== 'string' ||
    !isSafeSuiteAssetId(candidate.assetId)
  ) {
    return undefined;
  }

  return {
    type: candidate.type,
    assetId: candidate.assetId.trim(),
  };
}

function isSafeSuiteAssetId(assetId: string): boolean {
  const normalizedAssetId = assetId.trim();

  if (normalizedAssetId.length === 0 || normalizedAssetId.length > 256) {
    return false;
  }

  if (normalizedAssetId.includes('://') || normalizedAssetId.includes('..')) {
    return false;
  }

  if (Array.from(normalizedAssetId).some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint < 32 || codePoint === 127;
  })) {
    return false;
  }

  return /^[A-Za-z0-9][A-Za-z0-9._~:@/-]*$/.test(normalizedAssetId);
}

function isSafePetImageSource(source: string): boolean {
  if (source.length === 0 || source.length > 2_000_000 || source.includes('"') || source.includes("'") || source.includes('<') || source.includes('>')) {
    return false;
  }

  if (Array.from(source).some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint < 32 || codePoint === 127;
  })) {
    return false;
  }

  if (/^data:image\/(?:png|jpeg|jpg|gif|webp|avif|svg\+xml);base64,[a-z0-9+/=_-]+$/iu.test(source)) {
    return true;
  }

  if (isSafeTauriAssetImageSource(source)) {
    return true;
  }

  return /^\/[A-Za-z0-9._~!$&()*+,;=:@%/-]+\.(?:png|jpe?g|gif|webp|avif|svg)$/iu.test(source);
}

function isSafeTauriAssetImageSource(source: string): boolean {
  try {
    const url = new URL(source);
    if (
      url.username.length > 0 ||
      url.password.length > 0 ||
      url.port.length > 0 ||
      url.search.length > 0 ||
      url.hash.length > 0
    ) {
      return false;
    }

    if (url.protocol === 'asset:' && !['', 'local', 'localhost'].includes(url.hostname)) {
      return false;
    }

    if (url.protocol !== 'asset:' && !(url.protocol === 'http:' && url.hostname === 'asset.localhost')) {
      return false;
    }

    return isSafeInstalledAssetStorePath(url.hostname, url.pathname);
  } catch {
    return false;
  }
}

function isSafeInstalledAssetStorePath(hostname: string, pathname: string): boolean {
  let segments: string[];
  try {
    segments = decodeURIComponent(pathname).split('/').filter(Boolean);
  } catch {
    return false;
  }

  if (segments.some((segment) => segment.length === 0 || segment === '.' || segment === '..' || segment.includes('\\'))) {
    return false;
  }

  const storeSegments = hostname === 'local'
    ? segments
    : segments.includes('pet-images')
      ? segments.slice(segments.lastIndexOf('pet-images') + 1)
      : segments;

  return isSafeInstalledAssetRelativePath(storeSegments);
}

function isSafeInstalledAssetRelativePath(segments: string[]): boolean {
  if (segments.length === 2 && segments[0] === 'uploads') {
    return isSafeInstalledAssetFileName(segments[1]);
  }

  return segments.length === 3 &&
    segments[0] === 'imported' &&
    isSafeInstalledAssetPathFragment(segments[1]) &&
    isSafeInstalledAssetFileName(segments[2]);
}

function isSafeInstalledAssetFileName(fileName: string): boolean {
  const dotIndex = fileName.lastIndexOf('.');
  if (dotIndex <= 0) {
    return false;
  }

  const baseName = fileName.slice(0, dotIndex);
  const extension = fileName.slice(dotIndex + 1).toLowerCase();
  return isSafeInstalledAssetPathFragment(baseName) && (extension === 'png' || extension === 'webp');
}

function isSafeInstalledAssetPathFragment(value: string): boolean {
  return value.length > 0 && value.length <= 128 && /^[A-Za-z0-9][A-Za-z0-9._~-]*$/.test(value);
}

function isRetiredBundledDefaultImageSource(source: string): boolean {
  const imagePath = source.split(/[?#]/, 1)[0] ?? source;
  const fileName = imagePath.split('/').pop() ?? '';

  return /^pet-(?:idle|working|rest-(?:phone|tiptoe|popsicle|looking)|feedback-(?:greeting|head-pat|phone-call|shy))(?:[-.][A-Za-z0-9_-]+)?\.webp$/i.test(fileName) ||
    /^pet-gallery-qxiaowu-[A-Za-z0-9-]+(?:[-.][A-Za-z0-9_-]+)?\.webp$/i.test(fileName);
}

function cloneSuiteAssetRefs(refs: SuiteAppearanceRefs): SuiteAppearanceRefs {
  return SUPPORTED_PET_VISUAL_SLOTS.reduce<SuiteAppearanceRefs>((clonedRefs, slot) => {
    const ref = refs[slot];

    if (ref) {
      clonedRefs[slot] = { ...ref };
    }

    return clonedRefs;
  }, {});
}

function cloneActionEditorAssetRef(ref: PetActionEditorAssetRef | undefined): PetActionEditorAssetRef | undefined {
  return ref ? { ...ref } : undefined;
}

function cloneActionEditorActionGroupSettings(
  settings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
): Partial<Record<PetVisualSlot, PetActionGroupSetting>> {
  return SUPPORTED_PET_VISUAL_SLOTS.reduce<Partial<Record<PetVisualSlot, PetActionGroupSetting>>>((clonedSettings, slot) => {
    const setting = settings[slot];

    if (setting) {
      clonedSettings[slot] = { ...setting };
    }

    return clonedSettings;
  }, {});
}

function cloneActionEditorSuiteActionGroups(
  actionGroups: PetActionEditorSuiteActionGroupInput[] | undefined,
): PetActionEditorSuiteActionGroupInput[] {
  return (actionGroups ?? []).map((group) => ({
    ...group,
    ...(group.assetRef ? { assetRef: cloneActionEditorAssetRef(group.assetRef) } : {}),
  }));
}

export function resolveActionEditorActionGroupSettingsValue(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  const candidate = value as {
    actionEditorActionGroupSettings?: unknown;
  } & Record<string, unknown>;

  if (candidate.actionEditorActionGroupSettings !== undefined) {
    return candidate.actionEditorActionGroupSettings;
  }

  for (const key of LEGACY_ACTION_EDITOR_ACTION_GROUP_SETTINGS_KEYS) {
    if (candidate[key] !== undefined) {
      return candidate[key];
    }
  }

  return undefined;
}

function sanitizeActionEditorActionGroupSetting(
	value: unknown,
	slot: PetVisualSlot,
): PetActionGroupSetting | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}

	const candidate = value as Partial<PetActionGroupSetting> & { actionType?: unknown };
	const runtimeActions = getAppliedPetActionsForMode(slot);
	const runtimeDefaultAppliedActionId = runtimeActions[0]?.reviewActionId ?? null;
	const hasLegacyActionType = typeof candidate.actionType === 'string';
	const hasStoredSelectedAppliedActionId = typeof candidate.selectedAppliedActionId === 'string';
	const durationMs = typeof candidate.durationMs === 'number' && Number.isFinite(candidate.durationMs)
		? hasStoredSelectedAppliedActionId
			? Math.min(MAX_REST_DURATION_MS, Math.max(0, Math.round(candidate.durationMs)))
			: clampRestDurationMs(candidate.durationMs)
		: hasLegacyActionType && runtimeDefaultAppliedActionId !== null
			? DEFAULT_ACTION_EDITOR_ACTION_GROUP_DURATION_MS
			: undefined;

	if (durationMs === undefined) {
		return undefined;
	}

	const selectedAppliedActionId = hasStoredSelectedAppliedActionId
		? candidate.selectedAppliedActionId
		: null;
	const storedSelectedAppliedActionId = typeof selectedAppliedActionId === 'string'
		? selectedAppliedActionId
		: null;
	const resolvedSelectedAppliedActionId = storedSelectedAppliedActionId !== null
		? runtimeActions.some((action) => action.reviewActionId === storedSelectedAppliedActionId)
			? storedSelectedAppliedActionId
			: runtimeDefaultAppliedActionId
		: hasLegacyActionType
			? runtimeDefaultAppliedActionId
			: null;
	const requiredMotionDurationMs = resolveRequiredMotionDurationMs(slot, resolvedSelectedAppliedActionId);

	return {
		durationMs: Math.max(durationMs, requiredMotionDurationMs),
		selectedAppliedActionId: resolvedSelectedAppliedActionId,
	};
}

function resolveRequiredMotionDurationMs(slot: PetVisualSlot, selectedAppliedActionId: string | null): number {
	if (selectedAppliedActionId === null) {
		return 0;
	}

	const action = getAppliedPetActionsForMode(slot).find(
		(candidate) => candidate.reviewActionId === selectedAppliedActionId,
	);

	return action ? getRequiredMotionDurationMsForPresets(action.effectPresets) : 0;
}

function resolveCreatedActionGroupRequiredMotionDurationMs(
	slot: PetVisualSlot,
	selectedAppliedActionId: string | null,
): number {
	if (selectedAppliedActionId === null) {
		return 0;
	}

	const action = adaptAppliedPetActionForMode(selectedAppliedActionId, slot);

	return action ? getRequiredMotionDurationMsForPresets(action.effectPresets) : 0;
}

export function sanitizeActionEditorActionGroupSettings(
  value: unknown,
): Partial<Record<PetVisualSlot, PetActionGroupSetting>> {
  if (typeof value !== 'object' || value === null) {
    return {};
  }

  const candidate = value as Partial<Record<PetVisualSlot, unknown>>;

	return SUPPORTED_PET_VISUAL_SLOTS.reduce<Partial<Record<PetVisualSlot, PetActionGroupSetting>>>((settings, slot) => {
		const sanitizedSetting = sanitizeActionEditorActionGroupSetting(candidate[slot], slot);

		if (sanitizedSetting) {
			settings[slot] = sanitizedSetting;
		}

    return settings;
  }, {});
}

function sanitizeCreatedActionGroup(
	value: unknown,
): PetActionEditorCreatedActionGroupInput | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}

	const candidate = value as Partial<PetActionEditorCreatedActionGroupInput>;

	if (
		typeof candidate.id !== 'string' ||
		candidate.id.length === 0 ||
		typeof candidate.stateGroupId !== 'string' ||
		!SUPPORTED_CREATED_ACTION_GROUP_STATE_GROUP_IDS.includes(candidate.stateGroupId as typeof SUPPORTED_CREATED_ACTION_GROUP_STATE_GROUP_IDS[number]) ||
		typeof candidate.visualSlot !== 'string' ||
		!SUPPORTED_PET_VISUAL_SLOTS.includes(candidate.visualSlot as typeof SUPPORTED_PET_VISUAL_SLOTS[number]) ||
		typeof candidate.durationMs !== 'number' ||
		!Number.isFinite(candidate.durationMs)
	) {
		return undefined;
	}

	if (
		candidate.name !== undefined &&
		(typeof candidate.name !== 'string' || candidate.name.trim().length === 0)
	) {
		return undefined;
	}

	if (
		candidate.imageSrc !== undefined &&
		(typeof candidate.imageSrc !== 'string' || !isSafePetImageSource(candidate.imageSrc))
	) {
		return undefined;
	}

	if (candidate.selectedAppliedActionId !== null && typeof candidate.selectedAppliedActionId !== 'string') {
		return undefined;
	}

	const visualSlot = candidate.visualSlot as PetVisualSlot;
	const selectedAppliedActionId = candidate.selectedAppliedActionId;
	const resolvedSelectedAppliedActionId = typeof selectedAppliedActionId === 'string'
		&& getFreeActivityActionTemplateCatalog().some((action) => action.reviewActionId === selectedAppliedActionId)
		? selectedAppliedActionId
		: null;
	const requiredMotionDurationMs = resolveCreatedActionGroupRequiredMotionDurationMs(visualSlot, resolvedSelectedAppliedActionId);
	const assetRef = sanitizeSuiteAssetRef(candidate.assetRef);

	return {
		id: candidate.id,
		...(typeof candidate.name === 'string' ? { name: candidate.name.trim() } : {}),
		stateGroupId: candidate.stateGroupId,
		visualSlot,
		...(assetRef ? { assetRef } : {}),
		...(typeof candidate.imageSrc === 'string' ? { imageSrc: candidate.imageSrc } : {}),
		durationMs: Math.max(Math.round(candidate.durationMs), requiredMotionDurationMs),
		selectedAppliedActionId: resolvedSelectedAppliedActionId,
	};
}

export function sanitizeCreatedActionGroups(value: unknown): PetActionEditorCreatedActionGroupInput[] {
	if (!Array.isArray(value)) {
		return [];
	}

	return value.reduce<PetActionEditorCreatedActionGroupInput[]>((groups, candidate) => {
		const sanitizedGroup = sanitizeCreatedActionGroup(candidate);

		if (sanitizedGroup) {
			groups.push(sanitizedGroup);
		}

		return groups;
	}, []);
}

function sanitizeActionEditorSuiteActionGroup(
	value: unknown,
): PetActionEditorSuiteActionGroupInput | undefined {
	const sanitizedGroup = sanitizeCreatedActionGroup(value);

	if (!sanitizedGroup) {
		return undefined;
	}

	if (isBuiltInActionEditorActionGroupId(sanitizedGroup.id)) {
		const definition = getPetActionEditorActionGroupDefinition(sanitizedGroup.id);

		if (
			definition.behaviorState !== sanitizedGroup.stateGroupId ||
			definition.visualSlot !== sanitizedGroup.visualSlot
		) {
			return undefined;
		}

		return sanitizedGroup;
	}

	const candidate = value as Partial<PetActionEditorSuiteActionGroupInput>;

	if (candidate.source !== 'user') {
		return undefined;
	}

	return {
		...sanitizedGroup,
		source: 'user',
	};
}

export function sanitizeActionEditorSuiteActionGroups(
	value: unknown,
	fallback: PetActionEditorSuiteActionGroupInput[],
): PetActionEditorSuiteActionGroupInput[] {
	if (!Array.isArray(value)) {
		return fallback.map((group) => ({ ...group }));
	}

	const seenIds = new Set<string>();
	const sanitizedGroups = value.reduce<PetActionEditorSuiteActionGroupInput[]>((groups, candidate) => {
		const sanitizedGroup = sanitizeActionEditorSuiteActionGroup(candidate);

		if (!sanitizedGroup || seenIds.has(sanitizedGroup.id)) {
			return groups;
		}

		seenIds.add(sanitizedGroup.id);
		groups.push(sanitizedGroup);
		return groups;
	}, []);

	if (!sanitizedGroups.some((group) => group.id === 'idle')) {
		const idleGroup = fallback.find((group) => group.id === 'idle');
		if (idleGroup) {
			sanitizedGroups.unshift({ ...idleGroup });
		}
	}

	return sanitizedGroups;
}

export function sanitizeRemovedActionEditorActionGroupIds(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const seenIds = new Set<string>();

  return value.reduce<string[]>((ids, candidate) => {
    if (typeof candidate !== 'string') {
      return ids;
    }

    const id = candidate.trim();

    if (!isRemovableBuiltInActionEditorActionGroupId(id) || seenIds.has(id)) {
      return ids;
    }

    seenIds.add(id);
    ids.push(id);
    return ids;
  }, []);
}

export function sanitizeGalleryItems(value: unknown): PetGalleryItem[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.reduce<PetGalleryItem[]>((items, candidate) => {
    if (typeof candidate !== 'object' || candidate === null) {
      return items;
    }

    const entry = candidate as Partial<PetGalleryItem>;

    if (
      typeof entry.id !== 'string' ||
      entry.id.length === 0 ||
      typeof entry.src !== 'string' ||
      !isSafePetImageSource(entry.src)
    ) {
      return items;
    }

    items.push({
      id: entry.id,
      ...(typeof entry.assetId === 'string' && isSafeSuiteAssetId(entry.assetId)
        ? { assetId: entry.assetId.trim() }
        : {}),
      name: typeof entry.name === 'string' && entry.name.length > 0
        ? entry.name
        : 'Uploaded image',
      originalImageName: typeof entry.originalImageName === 'string' && entry.originalImageName.length > 0
        ? entry.originalImageName
        : typeof entry.name === 'string' && entry.name.length > 0
          ? entry.name
          : 'Uploaded image',
      userImageName: typeof entry.userImageName === 'string'
        ? entry.userImageName
        : '',
      src: entry.src,
      ...(typeof entry.suiteId === 'string' && entry.suiteId.trim().length > 0
        ? { suiteId: entry.suiteId.trim() }
        : {}),
    });

    return items;
  }, []);
}

function cloneGalleryItems(galleryItems: PetGalleryItem[]): PetGalleryItem[] {
  return galleryItems.map((item) => ({ ...item }));
}

function normalizeSuiteGalleryItems(galleryItems: unknown, suiteId: string): PetGalleryItem[] {
  return sanitizeGalleryItems(galleryItems).map((item) => ({
    ...item,
    suiteId,
  }));
}

export function sanitizeGallerySystemItemNames(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null) {
    return {};
  }

  return Object.entries(value).reduce<Record<string, string>>((names, [itemId, rawName]) => {
    if (typeof rawName !== 'string') {
      return names;
    }

    const normalizedItemId = itemId.trim();
    const normalizedName = rawName.trim();

    if (normalizedItemId.length === 0 || normalizedName.length === 0) {
      return names;
    }

    names[normalizedItemId] = normalizedName;
    return names;
  }, {});
}

function createFallbackSuite(preferences: PetPreferencesCandidate): PetSuite {
  const appearanceSources = sanitizeAppearanceSources(preferences.appearanceSources);
  const appearanceRefs = sanitizeSuiteAssetRefs(preferences.appearanceRefs);
  const actionEditorActionGroupSettings = sanitizeActionEditorActionGroupSettings(resolveActionEditorActionGroupSettingsValue(preferences));
  const createdActionGroups = resolveActionGroupAssetSources(
    sanitizeCreatedActionGroups(preferences.createdActionGroups),
    preferences.installedAssetRegistry,
  );
  const removedActionEditorActionGroupIds = sanitizeRemovedActionEditorActionGroupIds(preferences.removedActionEditorActionGroupIds);
  const fallbackActionGroups = createDefaultPetActionEditorSuiteActionGroups({
    actionGroupSettings: actionEditorActionGroupSettings,
    createdActionGroups,
    removedActionEditorActionGroupIds,
  });

  return {
    id: DEFAULT_PET_SUITE_ID,
    name: DEFAULT_PET_SUITE_NAME,
    restConfig: sanitizeRestConfig(preferences.restConfig),
    appearanceSources: resolveSuiteAppearanceSources({
      appearanceRefs,
      appearanceSources,
      installedAssetRegistry: preferences.installedAssetRegistry,
    }),
    appearanceRefs,
    actionEditorActionGroupSettings,
    actionGroups: resolveActionGroupAssetSources(
      sanitizeActionEditorSuiteActionGroups(preferences.actionGroups, fallbackActionGroups),
      preferences.installedAssetRegistry,
    ),
    createdActionGroups,
    removedActionEditorActionGroupIds,
    galleryItems: [],
    aiPersona: sanitizePetAiPersona(preferences.aiPersona),
  };
}

function hasRetiredBuiltInAssetReference(value: unknown): boolean {
  if (typeof value === 'string') {
    return value.includes('pet-gallery-ganyu');
  }

  if (Array.isArray(value)) {
    return value.some((entry) => hasRetiredBuiltInAssetReference(entry));
  }

  if (typeof value === 'object' && value !== null) {
    return Object.values(value).some((entry) => hasRetiredBuiltInAssetReference(entry));
  }

  return false;
}

function hasUserSuiteAssetReference(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  return Object.values(value).some((entry) => {
    if (typeof entry !== 'object' || entry === null) {
      return false;
    }

    const candidate = entry as Partial<SuiteAssetRef>;
    return candidate.type === 'user' && typeof candidate.assetId === 'string';
  });
}

function isRetiredBuiltInSuiteCandidate(candidate: Partial<PetSuite>, id: string): boolean {
  const name = typeof candidate.name === 'string' ? candidate.name.trim() : '';

  return RETIRED_BUILT_IN_SUITE_IDS.has(id)
    || (RETIRED_BUILT_IN_SUITE_NAMES.has(name) && !hasUserSuiteAssetReference(candidate.appearanceRefs))
    || hasRetiredBuiltInAssetReference(candidate.appearanceSources);
}

function sanitizeSuite(
  value: unknown,
  fallback: PetSuite,
  installedAssetRegistry?: InstalledAssetRegistry,
): PetSuite | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  const candidate = value as Partial<PetSuite>;
  const id = typeof candidate.id === 'string' && candidate.id.trim().length > 0
    ? candidate.id.trim()
    : '';

  if (id.length === 0) {
    return undefined;
  }

  if (isRetiredBuiltInSuiteCandidate(candidate, id)) {
    return undefined;
  }

  const appearanceSources = sanitizeAppearanceSources(candidate.appearanceSources);
  const appearanceRefs = sanitizeSuiteAssetRefs(candidate.appearanceRefs);
  const galleryItems = sanitizeGalleryItems(candidate.galleryItems);
  const actionEditorActionGroupSettings = sanitizeActionEditorActionGroupSettings(resolveActionEditorActionGroupSettingsValue(candidate));
  const createdActionGroups = resolveActionGroupAssetSources(
    sanitizeCreatedActionGroups(candidate.createdActionGroups),
    installedAssetRegistry,
  );
  const removedActionEditorActionGroupIds = sanitizeRemovedActionEditorActionGroupIds(candidate.removedActionEditorActionGroupIds);
  const fallbackActionGroups = createDefaultPetActionEditorSuiteActionGroups({
    actionGroupSettings: actionEditorActionGroupSettings,
    createdActionGroups,
    removedActionEditorActionGroupIds,
  });

  return {
    id,
    name: typeof candidate.name === 'string' && candidate.name.trim().length > 0
      ? candidate.name.trim()
      : fallback.name,
    restConfig: sanitizeRestConfig(candidate.restConfig),
    appearanceSources: resolveSuiteAppearanceSources({
      appearanceRefs,
      appearanceSources,
      installedAssetRegistry,
    }),
    appearanceRefs,
    actionEditorActionGroupSettings,
    actionGroups: resolveActionGroupAssetSources(
      sanitizeActionEditorSuiteActionGroups(candidate.actionGroups, fallbackActionGroups),
      installedAssetRegistry,
    ),
    createdActionGroups,
    removedActionEditorActionGroupIds,
    galleryItems: galleryItems.length > 0
      ? galleryItems
      : cloneGalleryItems(fallback.galleryItems),
    aiPersona: sanitizePetAiPersona(candidate.aiPersona ?? fallback.aiPersona),
  };
}

function attachLegacyGalleryItemsToSuites(
  suiteLibrary: PetSuiteLibrary,
  legacyGalleryItems: PetGalleryItem[],
): PetSuiteLibrary {
  return {
    ...suiteLibrary,
    suites: suiteLibrary.suites.map((suite) => {
      const suiteGalleryItems = suite.galleryItems;
      const existingIds = new Set(suiteGalleryItems.map((item) => item.id));
      const migratedItems = legacyGalleryItems.reduce<PetGalleryItem[]>((items, item) => {
        if (existingIds.has(item.id)) {
          return items;
        }

        if (item.suiteId === suite.id || (!item.suiteId && suite.id === DEFAULT_PET_SUITE_ID)) {
          items.push({ ...item });
          existingIds.add(item.id);
        }

        return items;
      }, []);

      return {
        ...suite,
        galleryItems: [
          ...cloneGalleryItems(suiteGalleryItems),
          ...migratedItems,
        ],
      };
    }),
  };
}

function sanitizeSuiteLibrary(
  value: unknown,
  fallbackSuite: PetSuite,
  installedAssetRegistry?: InstalledAssetRegistry,
): PetSuiteLibrary {
  if (typeof value !== 'object' || value === null) {
    return {
      activeSuiteId: fallbackSuite.id,
      suites: [fallbackSuite],
    };
  }

  const candidate = value as { activeSuiteId?: unknown; suites?: unknown };
  const seenSuiteIds = new Set<string>();
  const suites = Array.isArray(candidate.suites)
    ? candidate.suites.reduce<PetSuite[]>((sanitizedSuites, suiteCandidate) => {
        const suite = sanitizeSuite(suiteCandidate, fallbackSuite, installedAssetRegistry);

        if (suite && !seenSuiteIds.has(suite.id)) {
          sanitizedSuites.push(suite);
          seenSuiteIds.add(suite.id);
        }

        return sanitizedSuites;
      }, [])
    : [];
  const effectiveSuites = suites.length > 0 ? suites : [fallbackSuite];
  const requestedActiveSuiteId = typeof candidate.activeSuiteId === 'string'
    ? candidate.activeSuiteId.trim()
    : '';
  const activeSuiteId = effectiveSuites.some((suite) => suite.id === requestedActiveSuiteId)
    ? requestedActiveSuiteId
    : effectiveSuites[0].id;

  return {
    activeSuiteId,
    suites: effectiveSuites,
  };
}

function sanitizeLocalAppState(value: unknown, fallback: PetLocalAppState): PetLocalAppState {
  if (typeof value !== 'object' || value === null) {
    return fallback;
  }

  const candidate = value as Partial<PetLocalAppState>;
  const petWindowPosition = sanitizePetWindowPosition(candidate.petWindowPosition ?? fallback.petWindowPosition);

  return {
    petScale: clampPetScale(candidate.petScale),
    galleryItems: sanitizeGalleryItems(candidate.galleryItems),
    gallerySystemItemNames: sanitizeGallerySystemItemNames(candidate.gallerySystemItemNames),
    dividerPercent: clampDividerPercent(candidate.dividerPercent),
    ...(petWindowPosition ? { petWindowPosition } : {}),
  };
}

export function loadPetPreferences(
  storage: Pick<Storage, 'getItem'>,
  options: PetPreferencesLoadOptions = {},
): PetPreferences {
  const rawValue = storage.getItem(PREFERENCES_KEY);

  if (!rawValue) {
    return createDefaultPetPreferences();
  }

  try {
    const parsed = JSON.parse(rawValue) as {
      petScale?: unknown;
      restConfig?: unknown;
      idleRestDelayMs?: unknown;
      restDurationMs?: unknown;
      appearanceSources?: unknown;
      appearanceRefs?: unknown;
      actionEditorActionGroupSettings?: unknown;
      actionGroups?: unknown;
      createdActionGroups?: unknown;
      removedActionEditorActionGroupIds?: unknown;
      galleryItems?: unknown;
      aiPersona?: unknown;
      gallerySystemItemNames?: unknown;
      dividerPercent?: unknown;
      suiteLibrary?: unknown;
      localAppState?: unknown;
    };

    return sanitizePetPreferences({
      petScale: parsed.petScale,
      restConfig: parsed.restConfig ?? {
        idleRestDelayMs: parsed.idleRestDelayMs,
        restDurationMs: parsed.restDurationMs,
      },
      appearanceSources: parsed.appearanceSources,
      appearanceRefs: parsed.appearanceRefs,
      actionEditorActionGroupSettings: resolveActionEditorActionGroupSettingsValue(parsed),
      actionGroups: parsed.actionGroups,
      createdActionGroups: parsed.createdActionGroups,
      removedActionEditorActionGroupIds: parsed.removedActionEditorActionGroupIds,
      galleryItems: parsed.galleryItems,
      aiPersona: parsed.aiPersona,
      gallerySystemItemNames: parsed.gallerySystemItemNames,
      dividerPercent: parsed.dividerPercent,
      suiteLibrary: parsed.suiteLibrary,
      localAppState: parsed.localAppState,
      installedAssetRegistry: options.installedAssetRegistry,
    });
  } catch {
    return createDefaultPetPreferences();
  }
}

export function sanitizePetPreferences(preferences: PetPreferencesCandidate): PetPreferences {
  const fallbackSuite = createFallbackSuite(preferences);
  const localAppState = sanitizeLocalAppState(preferences.localAppState, {
    petScale: clampPetScale(preferences.petScale),
    galleryItems: sanitizeGalleryItems(preferences.galleryItems),
    gallerySystemItemNames: sanitizeGallerySystemItemNames(preferences.gallerySystemItemNames),
    dividerPercent: clampDividerPercent(preferences.dividerPercent),
  });
  const legacyGalleryItems = [
    ...sanitizeGalleryItems(preferences.galleryItems),
    ...localAppState.galleryItems,
  ];
  const suiteLibrary = attachLegacyGalleryItemsToSuites(
    sanitizeSuiteLibrary(preferences.suiteLibrary, fallbackSuite, preferences.installedAssetRegistry),
    legacyGalleryItems,
  );
  const activeSuite = suiteLibrary.suites.find((suite) => suite.id === suiteLibrary.activeSuiteId) ?? suiteLibrary.suites[0];
  const activeSuiteGalleryItems = cloneGalleryItems(activeSuite.galleryItems);
  const projectedLocalAppState = {
    ...localAppState,
    galleryItems: cloneGalleryItems(activeSuiteGalleryItems),
  };

  return {
    petScale: projectedLocalAppState.petScale,
    restConfig: { ...activeSuite.restConfig },
    appearanceSources: { ...activeSuite.appearanceSources },
    appearanceRefs: cloneSuiteAssetRefs(activeSuite.appearanceRefs),
    actionEditorActionGroupSettings: cloneActionEditorActionGroupSettings(activeSuite.actionEditorActionGroupSettings),
    actionGroups: cloneActionEditorSuiteActionGroups(activeSuite.actionGroups),
    createdActionGroups: activeSuite.createdActionGroups.map((group) => ({ ...group })),
    removedActionEditorActionGroupIds: [...(activeSuite.removedActionEditorActionGroupIds ?? [])],
    galleryItems: cloneGalleryItems(activeSuiteGalleryItems),
    aiPersona: clonePetAiPersona(activeSuite.aiPersona ?? createDefaultPetAiPersona()),
    gallerySystemItemNames: { ...projectedLocalAppState.gallerySystemItemNames },
    dividerPercent: projectedLocalAppState.dividerPercent,
    suiteLibrary,
    localAppState: projectedLocalAppState,
  };
}

export function savePetPreferences(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  preferences: PetPreferencesInput,
): void {
  const currentPreferences = loadPetPreferences(storage, {
    installedAssetRegistry: preferences.installedAssetRegistry,
  });
  const createdActionGroups = preferences.createdActionGroups ?? currentPreferences.createdActionGroups;
  const removedActionEditorActionGroupIds = preferences.removedActionEditorActionGroupIds ?? currentPreferences.removedActionEditorActionGroupIds ?? [];
  const sanitizedPreferences = sanitizePetPreferences({
    ...preferences,
    createdActionGroups,
    removedActionEditorActionGroupIds,
    suiteLibrary: synchronizeSuiteLibraryInput(preferences, createdActionGroups, removedActionEditorActionGroupIds),
    localAppState: synchronizeLocalAppStateInput(preferences, currentPreferences.localAppState),
  });

  try {
    storage.setItem(PREFERENCES_KEY, JSON.stringify(sanitizedPreferences));
  } catch {
    // Persisting preferences is best-effort; runtime state should still update.
  }
}

export function exportActivePetSuitePackage(preferences: PetPreferences): PetSuitePackage {
  const activeSuite = preferences.suiteLibrary.suites.find((suite) => suite.id === preferences.suiteLibrary.activeSuiteId)
    ?? preferences.suiteLibrary.suites[0]
    ?? createFallbackSuite(preferences);

  return {
    format: 'z-pet-suite',
    version: 1,
    suite: createPortableSuite(activeSuite),
  };
}

export function importPetSuitePackage(
  preferences: PetPreferences,
  suitePackage: unknown,
  options: ImportPetSuitePackageOptions = {},
): PetPreferences | null {
  const portableSuite = sanitizePetSuitePackage(suitePackage, options.installedAssetRegistry);

  if (!portableSuite) {
    return null;
  }

  const importedSuite: PetSuite = {
    id: createNextImportedSuiteId(preferences.suiteLibrary.suites),
    ...portableSuite,
    aiPersona: options.trustImportedPersona
      ? portableSuite.aiPersona
      : createDefaultPetAiPersona(),
    galleryItems: cloneGalleryItems(portableSuite.galleryItems),
  };

  return sanitizePetPreferences({
    ...preferences,
    suiteLibrary: {
      activeSuiteId: preferences.suiteLibrary.activeSuiteId,
      suites: [
        ...preferences.suiteLibrary.suites,
        importedSuite,
      ],
    },
    localAppState: preferences.localAppState,
  });
}

function createPortableSuite(suite: PetSuite): PetPortableSuite {
  return {
    name: suite.name,
    restConfig: { ...suite.restConfig },
    appearanceSources: { ...suite.appearanceSources },
    appearanceRefs: cloneSuiteAssetRefs(suite.appearanceRefs),
    actionEditorActionGroupSettings: cloneActionEditorActionGroupSettings(suite.actionEditorActionGroupSettings),
    actionGroups: cloneActionEditorSuiteActionGroups(suite.actionGroups),
    createdActionGroups: suite.createdActionGroups.map((group) => ({
      ...group,
      ...(group.assetRef ? { assetRef: cloneActionEditorAssetRef(group.assetRef) } : {}),
    })),
    removedActionEditorActionGroupIds: [...(suite.removedActionEditorActionGroupIds ?? [])],
    galleryItems: cloneGalleryItems(suite.galleryItems),
    aiPersona: clonePetAiPersona(suite.aiPersona ?? createDefaultPetAiPersona()),
  };
}

function sanitizePetSuitePackage(
  value: unknown,
  installedAssetRegistry?: InstalledAssetRegistry,
): PetPortableSuite | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = value as { format?: unknown; version?: unknown; suite?: unknown };

  if (candidate.format !== 'z-pet-suite' || candidate.version !== 1) {
    return null;
  }

  const fallbackSuite: PetSuite = {
    id: DEFAULT_PET_SUITE_ID,
    name: DEFAULT_PET_SUITE_NAME,
    restConfig: DEFAULT_PET_REST_CONFIG,
    appearanceSources: {},
    appearanceRefs: {},
    actionEditorActionGroupSettings: {},
    actionGroups: createDefaultPetActionEditorSuiteActionGroups({ actionGroupSettings: {} }),
    createdActionGroups: [],
    removedActionEditorActionGroupIds: [],
    galleryItems: [],
    aiPersona: createDefaultPetAiPersona(),
  };
  const sanitizedSuite = sanitizeSuite(
    typeof candidate.suite === 'object' && candidate.suite !== null
      ? { id: DEFAULT_PET_SUITE_ID, ...candidate.suite }
      : candidate.suite,
    fallbackSuite,
    installedAssetRegistry,
  );

  return sanitizedSuite ? createPortableSuite(sanitizedSuite) : null;
}

function createNextImportedSuiteId(suites: PetSuite[]): string {
  const existingIds = new Set(suites.map((suite) => suite.id));

  for (let index = 1; ; index += 1) {
    const suiteId = `suite-${index}`;

    if (!existingIds.has(suiteId)) {
      return suiteId;
    }
  }
}

function synchronizeSuiteLibraryInput(
  preferences: PetPreferencesInput,
  createdActionGroups: PetActionEditorCreatedActionGroupInput[],
  removedActionEditorActionGroupIds: string[],
): PetSuiteLibrary | undefined {
  if (!preferences.suiteLibrary) {
    return undefined;
  }

  return {
    ...preferences.suiteLibrary,
    suites: preferences.suiteLibrary.suites.map((suite) =>
      suite.id === preferences.suiteLibrary?.activeSuiteId
        ? (() => {
            const actionEditorActionGroupSettings = preferences.actionEditorActionGroupSettings ?? {};
            const fallbackActionGroups = createDefaultPetActionEditorSuiteActionGroups({
              actionGroupSettings: actionEditorActionGroupSettings,
              createdActionGroups,
              removedActionEditorActionGroupIds,
            });

            return {
            ...suite,
            restConfig: preferences.restConfig,
            appearanceSources: preferences.appearanceSources,
            appearanceRefs: preferences.appearanceRefs ?? suite.appearanceRefs,
            actionEditorActionGroupSettings,
            actionGroups: sanitizeActionEditorSuiteActionGroups(preferences.actionGroups, fallbackActionGroups),
            createdActionGroups,
            removedActionEditorActionGroupIds,
            galleryItems: normalizeSuiteGalleryItems(suite.galleryItems, suite.id),
            aiPersona: sanitizePetAiPersona(preferences.aiPersona ?? suite.aiPersona),
          };
        })()
        : suite,
    ),
  };
}

function synchronizeLocalAppStateInput(
  preferences: PetPreferencesInput,
  fallbackLocalAppState?: PetLocalAppState,
): PetLocalAppState | undefined {
  const localAppState = preferences.localAppState ?? fallbackLocalAppState;

  if (!localAppState) {
    return undefined;
  }

  return {
    ...localAppState,
    petScale: preferences.petScale,
    galleryItems: localAppState.galleryItems,
    gallerySystemItemNames: preferences.gallerySystemItemNames ?? {},
    dividerPercent: preferences.dividerPercent,
  };
}

function createDefaultPetPreferences(): PetPreferences {
  return sanitizePetPreferences({});
}
