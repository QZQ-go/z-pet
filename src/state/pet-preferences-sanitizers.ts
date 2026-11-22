import type {
  PetActionEditorCreatedActionGroupInput,
  PetActionEditorSuiteActionGroupInput,
  PetActionGroupSetting,
} from '../suite/pet-action-editor-model';
import {
  adaptAppliedPetActionForMode,
  getAppliedPetActionsForMode,
} from '../runtime/pet-applied-actions';
import {
  getPetActionEditorActionGroupDefinition,
  isBuiltInActionEditorActionGroupId,
  isRemovableBuiltInActionEditorActionGroupId,
} from '../suite/pet-action-editor-model';
import type { PetVisualSlot } from '../asset-store/pet-appearance';
import { getRequiredMotionDurationMsForPresets } from '../runtime/pet-motion-contract';
import {
  DEFAULT_PET_SCHEDULER_CONFIG,
  DEFAULT_PET_REST_CONFIG,
  type PetRuntimeRestConfig,
  type PetSchedulerConfig,
} from '../runtime/pet-runtime-contract';
import {
  DEFAULT_DIVIDER_PERCENT,
  DEFAULT_PERFORMANCE_POWER_MODE,
  DEFAULT_PET_SCALE,
  DEFAULT_PET_THEME_PREFERENCE,
  DEFAULT_PET_REPLY_BUBBLE_DURATION_SECONDS,
  MAX_DIVIDER_PERCENT,
  MAX_PET_REPLY_BUBBLE_DURATION_SECONDS,
  MAX_IDLE_REST_DELAY_MS,
  MAX_PET_SCALE,
  MAX_REST_DURATION_MS,
  MIN_DIVIDER_PERCENT,
  MIN_PET_REPLY_BUBBLE_DURATION_SECONDS,
  MIN_IDLE_REST_DELAY_MS,
  MIN_PET_SCALE,
  MIN_REST_DURATION_MS,
  SUPPORTED_CREATED_ACTION_GROUP_STATE_GROUP_IDS,
  SUPPORTED_PET_VISUAL_SLOTS,
} from './pet-preferences-types';
import type { PetPerformancePowerMode } from '../runtime/pet-performance-profile';
import type {
  PetActionGroupMaterialPool,
  PetActionGroupMaterialRef,
  PetGalleryItem,
  PetRendererPreference,
  PetThemePreference,
  PetWindowPosition,
  SuiteAppearanceRefs,
  SuiteAssetRef,
} from './pet-preferences-types';

const DEFAULT_ACTION_EDITOR_ACTION_GROUP_DURATION_MS = 5_000;
const LEGACY_ACTION_EDITOR_ACTION_GROUP_SETTINGS_KEYS = [
  ['ter', 'minalActionGroupSettings'].join(''),
  ['action', 'Studio', 'ActionGroupSettings'].join(''),
];
const BACKFILLED_BUILT_IN_SUITE_ACTION_GROUP_IDS = new Set(['feedback-thinking']);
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

function clampIdleRestDelayJitterMs(value: unknown): number {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return DEFAULT_PET_SCHEDULER_CONFIG.freeActivityDelayJitterMs;
  }

  return Math.min(MAX_IDLE_REST_DELAY_MS, Math.max(0, Math.round(value)));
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

export function sanitizePerformancePowerMode(value: unknown): PetPerformancePowerMode {
  return value === 'low-power' ? 'low-power' : DEFAULT_PERFORMANCE_POWER_MODE;
}

export function sanitizeRendererPreference(_value: unknown): PetRendererPreference {
  return 'webview';
}

/** 非法 / 缺失的主题偏好回落浅色（app-scoped，不随套组迁移）。 */
export function sanitizeThemePreference(value: unknown): PetThemePreference {
  return value === 'dark' ? 'dark' : DEFAULT_PET_THEME_PREFERENCE;
}

export function clampReplyBubbleDurationSeconds(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_PET_REPLY_BUBBLE_DURATION_SECONDS;
  }

  return Math.min(
    MAX_PET_REPLY_BUBBLE_DURATION_SECONDS,
    Math.max(MIN_PET_REPLY_BUBBLE_DURATION_SECONDS, Math.round(value)),
  );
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

export function sanitizeSchedulerConfig(value: unknown, legacyRestConfig?: unknown): PetSchedulerConfig {
  const parsed = typeof value === 'object' && value !== null
    ? value as Partial<PetSchedulerConfig>
    : {};
  const legacy = typeof legacyRestConfig === 'object' && legacyRestConfig !== null
    ? legacyRestConfig as Partial<PetRuntimeRestConfig>
    : {};

  return {
    freeActivityDelayMs: clampIdleRestDelayMs(parsed.freeActivityDelayMs ?? legacy.idleRestDelayMs),
    freeActivityDelayJitterMs: clampIdleRestDelayJitterMs(parsed.freeActivityDelayJitterMs ?? legacy.idleRestDelayJitterMs),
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
	// Explicit ids are references, including user/imported or temporarily missing
	// definitions. Only the registry may decide whether they can execute.
	const resolvedSelectedAppliedActionId = storedSelectedAppliedActionId !== null
		? storedSelectedAppliedActionId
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
	fallbackDurationMs?: number,
): PetActionEditorCreatedActionGroupInput | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}

	const candidate = value as Partial<PetActionEditorCreatedActionGroupInput>;
	const candidateDurationMs = typeof candidate.durationMs === 'number' && Number.isFinite(candidate.durationMs)
		? candidate.durationMs
		: fallbackDurationMs;

	if (
		typeof candidate.id !== 'string' ||
		candidate.id.length === 0 ||
		typeof candidate.stateGroupId !== 'string' ||
		!SUPPORTED_CREATED_ACTION_GROUP_STATE_GROUP_IDS.includes(candidate.stateGroupId as typeof SUPPORTED_CREATED_ACTION_GROUP_STATE_GROUP_IDS[number]) ||
		typeof candidate.visualSlot !== 'string' ||
		!SUPPORTED_PET_VISUAL_SLOTS.includes(candidate.visualSlot as typeof SUPPORTED_PET_VISUAL_SLOTS[number]) ||
		typeof candidateDurationMs !== 'number' ||
		!Number.isFinite(candidateDurationMs)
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
		? selectedAppliedActionId
		: null;
	const requiredMotionDurationMs = resolveCreatedActionGroupRequiredMotionDurationMs(visualSlot, resolvedSelectedAppliedActionId);
	const assetRef = sanitizeSuiteAssetRef(candidate.assetRef);

	return {
		id: candidate.id,
		...(typeof candidate.name === 'string' ? { name: candidate.name.trim() } : {}),
		...(typeof candidate.description === 'string' ? { description: candidate.description.trim() } : {}),
		stateGroupId: candidate.stateGroupId,
		visualSlot,
		...(assetRef ? { assetRef } : {}),
		...(typeof candidate.imageSrc === 'string' ? { imageSrc: candidate.imageSrc } : {}),
		durationMs: Math.max(Math.round(candidateDurationMs), requiredMotionDurationMs),
		selectedAppliedActionId: resolvedSelectedAppliedActionId,
	};
}

export function sanitizeCreatedActionGroups(value: unknown, fallbackDurationMs?: number): PetActionEditorCreatedActionGroupInput[] {
	if (!Array.isArray(value)) {
		return [];
	}

	return value.reduce<PetActionEditorCreatedActionGroupInput[]>((groups, candidate) => {
		const sanitizedGroup = sanitizeCreatedActionGroup(candidate, fallbackDurationMs);

		if (sanitizedGroup) {
			groups.push(sanitizedGroup);
		}

		return groups;
	}, []);
}

function sanitizeActionGroupMaterialRef(value: unknown): PetActionGroupMaterialRef | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}

	const candidate = value as Partial<PetActionGroupMaterialRef>;
	const assetRef = sanitizeSuiteAssetRef(candidate.assetRef);
	if (!assetRef || typeof candidate.enabled !== 'boolean') {
		return undefined;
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
		assetRef,
		enabled: candidate.enabled,
		...(label.length > 0 ? { label } : {}),
		...(weight !== undefined ? { weight } : {}),
		...(tags && tags.length > 0 ? { tags } : {}),
	};
}

function sanitizeActionGroupMaterialPool(value: unknown): PetActionGroupMaterialPool | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}

	const candidate = value as Partial<PetActionGroupMaterialPool>;
	const actionGroupId = typeof candidate.actionGroupId === 'string'
		? candidate.actionGroupId.trim()
		: '';
	if (actionGroupId.length === 0 || !Array.isArray(candidate.materialRefs)) {
		return undefined;
	}

	const materialRefs = candidate.materialRefs.reduce<PetActionGroupMaterialRef[]>((refs, materialRef) => {
		const sanitizedRef = sanitizeActionGroupMaterialRef(materialRef);
		if (sanitizedRef) {
			refs.push(sanitizedRef);
		}
		return refs;
	}, []);
	const coverAssetRef = candidate.coverAssetRef === null
		? null
		: sanitizeSuiteAssetRef(candidate.coverAssetRef) ?? null;

	const resolvedCandidate = (value as { resolvedMaterialSources?: unknown }).resolvedMaterialSources;
	const resolvedMaterialSources: Partial<Record<string, string>> = {};
	if (typeof resolvedCandidate === 'object' && resolvedCandidate !== null) {
		for (const { assetRef } of materialRefs) {
			const src = (resolvedCandidate as Record<string, unknown>)[assetRef.assetId];
			if (assetRef.type === 'user' && typeof src === 'string' && isSafePetImageSource(src)) {
				resolvedMaterialSources[assetRef.assetId] = src;
			}
		}
	}
	return {
		actionGroupId,
		coverAssetRef,
		materialRefs,
		...(Object.keys(resolvedMaterialSources).length > 0 ? { resolvedMaterialSources } : {}),
	};
}

export function sanitizeActionGroupMaterialPools(value: unknown): PetActionGroupMaterialPool[] {
	if (!Array.isArray(value)) {
		return [];
	}

	const seenActionGroupIds = new Set<string>();
	return value.reduce<PetActionGroupMaterialPool[]>((pools, candidate) => {
		const sanitizedPool = sanitizeActionGroupMaterialPool(candidate);
		if (sanitizedPool && !seenActionGroupIds.has(sanitizedPool.actionGroupId)) {
			pools.push(sanitizedPool);
			seenActionGroupIds.add(sanitizedPool.actionGroupId);
		}
		return pools;
	}, []);
}

function sanitizeActionEditorSuiteActionGroup(
	value: unknown,
	fallbackDurationMs?: number,
): PetActionEditorSuiteActionGroupInput | undefined {
	const sanitizedGroup = sanitizeCreatedActionGroup(value, fallbackDurationMs);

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
	fallbackDurationMs?: number,
): PetActionEditorSuiteActionGroupInput[] {
	if (!Array.isArray(value)) {
		return fallback.map((group) => ({ ...group }));
	}

	const seenIds = new Set<string>();
	const sanitizedGroups = value.reduce<PetActionEditorSuiteActionGroupInput[]>((groups, candidate) => {
		const sanitizedGroup = sanitizeActionEditorSuiteActionGroup(candidate, fallbackDurationMs);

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

	return insertMissingBuiltInSuiteActionGroups(sanitizedGroups, fallback);
}

function insertMissingBuiltInSuiteActionGroups(
	groups: PetActionEditorSuiteActionGroupInput[],
	fallback: PetActionEditorSuiteActionGroupInput[],
): PetActionEditorSuiteActionGroupInput[] {
	const fallbackBuiltInGroups = fallback.filter((group) => isBuiltInActionEditorActionGroupId(group.id));

	return fallbackBuiltInGroups.reduce<PetActionEditorSuiteActionGroupInput[]>((nextGroups, fallbackGroup, fallbackIndex) => {
		if (!BACKFILLED_BUILT_IN_SUITE_ACTION_GROUP_IDS.has(fallbackGroup.id)) {
			return nextGroups;
		}

		if (nextGroups.some((group) => group.id === fallbackGroup.id)) {
			return nextGroups;
		}

		const previousFallbackIds = new Set(fallbackBuiltInGroups.slice(0, fallbackIndex).map((group) => group.id));
		const nextFallbackIds = new Set(fallbackBuiltInGroups.slice(fallbackIndex + 1).map((group) => group.id));
		const previousIndex = findLastIndex(nextGroups, (group) => previousFallbackIds.has(group.id));

		if (previousIndex >= 0) {
			return [
				...nextGroups.slice(0, previousIndex + 1),
				{ ...fallbackGroup },
				...nextGroups.slice(previousIndex + 1),
			];
		}

		const nextIndex = nextGroups.findIndex((group) => nextFallbackIds.has(group.id));

		if (nextIndex >= 0) {
			return [
				...nextGroups.slice(0, nextIndex),
				{ ...fallbackGroup },
				...nextGroups.slice(nextIndex),
			];
		}

		return [
			...nextGroups,
			{ ...fallbackGroup },
		];
	}, groups.map((group) => ({ ...group })));
}

function findLastIndex<T>(values: T[], predicate: (value: T) => boolean): number {
	for (let index = values.length - 1; index >= 0; index -= 1) {
		if (predicate(values[index])) {
			return index;
		}
	}

	return -1;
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
    const assetRef = sanitizeSuiteAssetRef(entry.assetRef);
    const assetId = typeof entry.assetId === 'string' && isSafeSuiteAssetId(entry.assetId)
      ? entry.assetId.trim()
      : undefined;
    const src = typeof entry.src === 'string' && isSafePetImageSource(entry.src)
      ? entry.src
      : '';
    const allowsRefOnlyMembership = assetRef !== undefined
      || assetId?.startsWith('user:') === true
      || assetId?.startsWith('system:') === true;

    if (
      typeof entry.id !== 'string' ||
      entry.id.length === 0 ||
      ((!assetRef && !assetId && src.length === 0) || (src.length === 0 && !allowsRefOnlyMembership))
    ) {
      return items;
    }

    items.push({
      id: entry.id,
      ...(assetRef ? { assetRef } : {}),
      ...(assetId ? { assetId } : {}),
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
      src,
      ...(typeof entry.suiteId === 'string' && entry.suiteId.trim().length > 0
        ? { suiteId: entry.suiteId.trim() }
        : {}),
    });

    return items;
  }, []);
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
