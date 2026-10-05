import type { PetActionEffectPreset } from './pet-motion-contract';
import type { PetVisualSlot } from '../asset-store/pet-visual-slots';

/** Frozen pre-migration facts used to prove the V1 source switch is equivalent. */
export interface PetActionTemplateMigrationFixtureItem {
	readonly id: string;
	readonly label: string;
	readonly englishName: string;
	readonly baseSlot: PetVisualSlot;
	readonly effectPresets: readonly PetActionEffectPreset[];
	readonly playbackType: 'once' | 'loop';
	readonly motionCycleMs: number;
	readonly role: 'action-template' | 'system-baseline';
	readonly group: 'healing' | 'mischievous' | 'interaction' | 'work-interruption' | 'system';
	readonly requiresNewArt: boolean;
	readonly runtimeRegistered: boolean;
	readonly deletable: boolean;
	readonly isFallbackAnchor: boolean;
}

type FixtureTuple = readonly [string, string, string, PetVisualSlot, readonly PetActionEffectPreset[], 'once' | 'loop', number, PetActionTemplateMigrationFixtureItem['role'], PetActionTemplateMigrationFixtureItem['group'], boolean, boolean, boolean, boolean];

const FIXTURE_ROWS: readonly FixtureTuple[] = [
	['idle-baseline', '默认待机', 'Idle', 'idle', ['translate-y-bob', 'micro-tilt'], 'loop', 2400, 'system-baseline', 'system', false, false, false, true],
	['soft-breath', '轻呼吸', 'soft breath', 'idle', ['translate-y-bob', 'micro-tilt'], 'loop', 2400, 'action-template', 'healing', false, true, true, false],
	['slow-blink', '慢眨眼', 'slow blink', 'feedback-shy', ['soft-opacity-breath', 'freeze-then-release'], 'loop', 1800, 'action-template', 'healing', false, false, true, false],
	['sleepy-float', '昏昏漂浮', 'sleepy float', 'rest-popsicle', ['translate-y-bob', 'soft-opacity-breath'], 'loop', 2600, 'action-template', 'healing', true, true, true, false],
	['peek-out', '快乐摇摆', 'peek out', 'feedback-head-pat', ['peek-hide-reveal', 'micro-tilt'], 'once', 1500, 'action-template', 'mischievous', true, true, true, false],
	['double-take', '嘿！', 'double take', 'feedback-phone-call', ['alert-pop', 'freeze-then-release'], 'once', 1200, 'action-template', 'mischievous', true, true, true, false],
	['expression-pop', '强调弹出', 'accent expression pop', 'expression', ['alert-pop', 'scale-pulse'], 'once', 1200, 'action-template', 'interaction', false, true, true, false],
	['expression-singing-pop', '轻快歪头弹出', 'bright tilt expression pop', 'expression-singing', ['scale-pulse', 'micro-tilt'], 'once', 1200, 'action-template', 'interaction', false, true, true, false],
	['expression-crying-pop', '停顿歪头弹出', 'pause tilt expression pop', 'expression-crying', ['freeze-then-release', 'micro-tilt'], 'once', 1400, 'action-template', 'interaction', false, true, true, false],
	['expression-angry-pop', '强力回弹歪头', 'strong rebound tilt', 'expression-angry', ['alert-pop', 'micro-tilt'], 'once', 1200, 'action-template', 'interaction', false, true, true, false],
	['smug-tilt', '轻轻歪头', 'gentle tilt', 'feedback-shy', ['micro-tilt', 'scale-pulse'], 'loop', 1400, 'action-template', 'mischievous', true, true, true, false],
	['notice-pop', '注意到你', 'notice pop', 'feedback-head-pat', ['alert-pop', 'translate-y-bob'], 'once', 1100, 'action-template', 'interaction', false, true, true, false],
	['shy-hide', '害羞躲闪', 'shy hide', 'feedback-shy', ['peek-hide-reveal', 'soft-opacity-breath'], 'loop', 1400, 'action-template', 'interaction', false, false, true, false],
	['tiny-wave', '小小挥手', 'tiny wave', 'feedback-phone-call', ['scale-pulse', 'micro-tilt'], 'once', 1300, 'action-template', 'interaction', true, false, true, false],
	['thinking-tilt', '思考歪头', 'thinking tilt', 'feedback-thinking', ['micro-tilt', 'soft-opacity-breath'], 'loop', 1800, 'action-template', 'interaction', false, true, true, false],
	['loading-sway', '加载摇摆', 'loading sway', 'idle', ['translate-y-bob', 'soft-opacity-breath'], 'loop', 2100, 'action-template', 'work-interruption', false, false, true, false],
];

export const PET_ACTION_TEMPLATE_PRE_MIGRATION_FIXTURE: readonly PetActionTemplateMigrationFixtureItem[] = FIXTURE_ROWS.map(([id, label, englishName, baseSlot, effectPresets, playbackType, motionCycleMs, role, group, requiresNewArt, runtimeRegistered, deletable, isFallbackAnchor]) => ({
	id, label, englishName, baseSlot: baseSlot as PetVisualSlot, effectPresets: effectPresets as readonly PetActionEffectPreset[], playbackType: playbackType as 'once' | 'loop', motionCycleMs: motionCycleMs as number, role: role as PetActionTemplateMigrationFixtureItem['role'], group: group as PetActionTemplateMigrationFixtureItem['group'], requiresNewArt: requiresNewArt as boolean, runtimeRegistered: runtimeRegistered as boolean, deletable: deletable as boolean, isFallbackAnchor: isFallbackAnchor as boolean,
})) satisfies readonly PetActionTemplateMigrationFixtureItem[];
