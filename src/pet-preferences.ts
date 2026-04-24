import type { PetVisualSlot } from './pet-appearance';
import { getAppliedPetActionsForMode } from './pet-applied-actions';
import { getRequiredMotionDurationMsForPresets } from './pet-motion-contract';
import {
  DEFAULT_PET_REST_CONFIG,
  type PetRuntimeRestConfig,
} from './pet-runtime-contract';
import type {
  PetActionGroupSetting,
  PetTerminalCreatedActionGroupInput,
} from './pet-terminal-model';

export interface PetPreferences {
  petScale: number;
  restConfig: PetRuntimeRestConfig;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  terminalActionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  createdActionGroups: PetTerminalCreatedActionGroupInput[];
  galleryItems: PetGalleryItem[];
  gallerySystemItemNames: Record<string, string>;
  dividerPercent: number;
}

export interface PetGalleryItem {
  id: string;
  name: string;
  originalImageName: string;
  userImageName: string;
  src: string;
}

export type PetPreferencesInput = Omit<PetPreferences, 'terminalActionGroupSettings' | 'createdActionGroups' | 'galleryItems' | 'gallerySystemItemNames'> & {
  terminalActionGroupSettings?: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  createdActionGroups?: PetTerminalCreatedActionGroupInput[];
  galleryItems?: PetGalleryItem[];
  gallerySystemItemNames?: Record<string, string>;
};

interface PetPreferencesCandidate {
  petScale?: unknown;
  restConfig?: unknown;
  appearanceSources?: unknown;
  terminalActionGroupSettings?: unknown;
  createdActionGroups?: unknown;
  galleryItems?: unknown;
  gallerySystemItemNames?: unknown;
  dividerPercent?: unknown;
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
const DEFAULT_TERMINAL_ACTION_GROUP_DURATION_MS = 5_000;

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
] as const satisfies readonly PetVisualSlot[];

const SUPPORTED_CREATED_ACTION_GROUP_STATE_GROUP_IDS = [
  'idle',
  'free-activity',
  'user-feedback',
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

    if (typeof source === 'string' && source.length > 0) {
      sources[slot] = source;
    }

    return sources;
  }, {});
}

function sanitizeTerminalActionGroupSetting(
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
			? DEFAULT_TERMINAL_ACTION_GROUP_DURATION_MS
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

export function sanitizeTerminalActionGroupSettings(
  value: unknown,
): Partial<Record<PetVisualSlot, PetActionGroupSetting>> {
  if (typeof value !== 'object' || value === null) {
    return {};
  }

  const candidate = value as Partial<Record<PetVisualSlot, unknown>>;

	return SUPPORTED_PET_VISUAL_SLOTS.reduce<Partial<Record<PetVisualSlot, PetActionGroupSetting>>>((settings, slot) => {
		const sanitizedSetting = sanitizeTerminalActionGroupSetting(candidate[slot], slot);

		if (sanitizedSetting) {
			settings[slot] = sanitizedSetting;
		}

    return settings;
  }, {});
}

function sanitizeCreatedActionGroup(
	value: unknown,
): PetTerminalCreatedActionGroupInput | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}

	const candidate = value as Partial<PetTerminalCreatedActionGroupInput>;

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

	if (candidate.selectedAppliedActionId !== null && typeof candidate.selectedAppliedActionId !== 'string') {
		return undefined;
	}

	const visualSlot = candidate.visualSlot as PetVisualSlot;
	const selectedAppliedActionId = candidate.selectedAppliedActionId;
	const resolvedSelectedAppliedActionId = typeof selectedAppliedActionId === 'string'
		&& getAppliedPetActionsForMode(visualSlot).some((action) => action.reviewActionId === selectedAppliedActionId)
		? selectedAppliedActionId
		: null;
	const requiredMotionDurationMs = resolveRequiredMotionDurationMs(visualSlot, resolvedSelectedAppliedActionId);

	return {
		id: candidate.id,
		stateGroupId: candidate.stateGroupId,
		visualSlot,
		durationMs: Math.max(Math.round(candidate.durationMs), requiredMotionDurationMs),
		selectedAppliedActionId: resolvedSelectedAppliedActionId,
	};
}

export function sanitizeCreatedActionGroups(value: unknown): PetTerminalCreatedActionGroupInput[] {
	if (!Array.isArray(value)) {
		return [];
	}

	return value.reduce<PetTerminalCreatedActionGroupInput[]>((groups, candidate) => {
		const sanitizedGroup = sanitizeCreatedActionGroup(candidate);

		if (sanitizedGroup) {
			groups.push(sanitizedGroup);
		}

		return groups;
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
      entry.src.length === 0
    ) {
      return items;
    }

    items.push({
      id: entry.id,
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

export function loadPetPreferences(storage: Pick<Storage, 'getItem'>): PetPreferences {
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
      terminalActionGroupSettings?: unknown;
      createdActionGroups?: unknown;
      galleryItems?: unknown;
      gallerySystemItemNames?: unknown;
      dividerPercent?: unknown;
    };

    return sanitizePetPreferences({
      petScale: parsed.petScale,
      restConfig: parsed.restConfig ?? {
        idleRestDelayMs: parsed.idleRestDelayMs,
        restDurationMs: parsed.restDurationMs,
      },
      appearanceSources: parsed.appearanceSources,
      terminalActionGroupSettings: parsed.terminalActionGroupSettings,
      createdActionGroups: parsed.createdActionGroups,
      galleryItems: parsed.galleryItems,
      gallerySystemItemNames: parsed.gallerySystemItemNames,
      dividerPercent: parsed.dividerPercent,
    });
  } catch {
    return createDefaultPetPreferences();
  }
}

export function sanitizePetPreferences(preferences: PetPreferencesCandidate): PetPreferences {
  return {
    petScale: clampPetScale(preferences.petScale),
    restConfig: sanitizeRestConfig(preferences.restConfig),
    appearanceSources: sanitizeAppearanceSources(preferences.appearanceSources),
    terminalActionGroupSettings: sanitizeTerminalActionGroupSettings(preferences.terminalActionGroupSettings),
    createdActionGroups: sanitizeCreatedActionGroups(preferences.createdActionGroups),
    galleryItems: sanitizeGalleryItems(preferences.galleryItems),
    gallerySystemItemNames: sanitizeGallerySystemItemNames(preferences.gallerySystemItemNames),
    dividerPercent: clampDividerPercent(preferences.dividerPercent),
  };
}

export function savePetPreferences(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  preferences: PetPreferencesInput,
): void {
  const sanitizedPreferences = sanitizePetPreferences({
    ...preferences,
    createdActionGroups: preferences.createdActionGroups ?? loadPetPreferences(storage).createdActionGroups,
  });

  try {
    storage.setItem(PREFERENCES_KEY, JSON.stringify(sanitizedPreferences));
  } catch {
    // Persisting preferences is best-effort; runtime state should still update.
  }
}

function createDefaultPetPreferences(): PetPreferences {
  return {
    petScale: DEFAULT_PET_SCALE,
    restConfig: { ...DEFAULT_PET_REST_CONFIG },
    appearanceSources: {},
    terminalActionGroupSettings: {},
    createdActionGroups: [],
    galleryItems: [],
    gallerySystemItemNames: {},
    dividerPercent: DEFAULT_DIVIDER_PERCENT,
  };
}
