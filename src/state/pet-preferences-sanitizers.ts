import type { PetPerformancePowerMode } from '../runtime/pet-performance-profile';
import {
  DEFAULT_DIVIDER_PERCENT,
  DEFAULT_PERFORMANCE_POWER_MODE,
  DEFAULT_PET_SCALE,
  DEFAULT_PET_THEME_PREFERENCE,
  DEFAULT_PET_REPLY_BUBBLE_DURATION_SECONDS,
  DEFAULT_FREE_ACTIVITY_INTERVAL_SECONDS,
  MAX_FREE_ACTIVITY_INTERVAL_SECONDS,
  MIN_FREE_ACTIVITY_INTERVAL_SECONDS,
  DEFAULT_GLOBAL_SHORTCUTS,
  WINDOWS_DEFAULT_GLOBAL_SHORTCUTS,
  MAX_DIVIDER_PERCENT,
  MAX_PET_REPLY_BUBBLE_DURATION_SECONDS,
  MAX_PET_SCALE,
  MIN_DIVIDER_PERCENT,
  MIN_PET_REPLY_BUBBLE_DURATION_SECONDS,
  MIN_PET_SCALE,
  type PetGlobalShortcuts,
  type PetRendererPreference,
  type PetThemePreference,
  type PetWindowPosition,
} from './pet-preferences-types';

export {
  clampIdleRestDelayMs,
  clampRestDurationMs,
  resolveActionEditorActionGroupSettingsValue,
  sanitizeActionEditorActionGroupSettings,
  sanitizeActionEditorSuiteActionGroups,
  sanitizeActionGroupMaterialPools,
  sanitizeAppearanceSources,
  sanitizeCreatedActionGroups,
  sanitizeGalleryItems,
  sanitizeRemovedActionEditorActionGroupIds,
  sanitizeRestConfig,
  sanitizeSchedulerConfig,
  sanitizeSuiteAssetRef,
  sanitizeSuiteAssetRefs,
} from '../suite/pet-suite-sanitizers';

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

export function clampFreeActivityIntervalSeconds(value: unknown, fallback = DEFAULT_FREE_ACTIVITY_INTERVAL_SECONDS): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(MAX_FREE_ACTIVITY_INTERVAL_SECONDS, Math.max(MIN_FREE_ACTIVITY_INTERVAL_SECONDS, Math.round(value)));
}

export function sanitizeGlobalShortcuts(value: unknown): PetGlobalShortcuts {
  const defaults = createDefaultGlobalShortcuts();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return defaults;
  const candidate = value as Record<string, unknown>;
  const sanitize = (shortcut: unknown, fallback: string): string =>
    typeof shortcut === 'string' && shortcut.length > 0 && shortcut.length <= 100 && /^[A-Za-z0-9+]+$/.test(shortcut)
      ? shortcut
      : fallback;
  return {
    quickInput: sanitize(candidate.quickInput, defaults.quickInput),
    togglePet: sanitize(candidate.togglePet, defaults.togglePet),
  };
}

export function createDefaultGlobalShortcuts(): PetGlobalShortcuts {
  return /win/i.test(`${globalThis.navigator?.userAgent ?? ''} ${globalThis.navigator?.platform ?? ''}`)
    ? { ...WINDOWS_DEFAULT_GLOBAL_SHORTCUTS }
    : { ...DEFAULT_GLOBAL_SHORTCUTS };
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
