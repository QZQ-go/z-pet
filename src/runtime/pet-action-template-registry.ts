import { PET_ACTION_TEMPLATE_BUILTIN_DEFINITIONS } from './pet-action-template-builtin';
import { derivePetActionTemplateGroupFromBaseSlot, PET_ACTION_TEMPLATE_BUILTIN_METADATA } from './pet-action-template-metadata';
import {
	checkRuntimeActionMotionContract,
	PET_ACTION_EFFECT_PRESET_SEMANTICS,
	type PetActionEffectPreset,
	type RuntimeActionMotionContractCheckResult,
	type RuntimeActionMotionContractFailureReason,
} from './pet-motion-contract';
import { isPetVisualSlot, PET_VISUAL_SLOTS, type PetVisualSlot } from '../asset-store/pet-visual-slots';
export type { PetVisualSlot } from '../asset-store/pet-visual-slots';
import {
	PET_ACTION_TEMPLATE_SCHEMA_VERSION,
	type PetActionTemplateDefinitionV1,
	type PetActionTemplatePlaybackType,
	type PetActionTemplateSource,
	type PetActionTemplateTimingPolicy,
} from './pet-action-template-types';
export type {
	PetActionTemplateDefinitionV1,
	PetActionTemplatePlaybackType,
	PetActionTemplateSource,
	PetActionTemplateTimingPolicy,
} from './pet-action-template-types';
export { PET_ACTION_TEMPLATE_SCHEMA_VERSION } from './pet-action-template-types';

/** The first persisted action-template contract. */
export const PET_ACTION_TEMPLATE_MIN_MOTION_CYCLE_MS = 500;
export const PET_ACTION_TEMPLATE_MAX_MOTION_CYCLE_MS = 60_000;

export interface PetActionTemplateRegistryMetadata {
	readonly role: 'action-template' | 'system-baseline';
	readonly group: 'healing' | 'mischievous' | 'interaction' | 'work-interruption' | 'edge-behavior' | 'system';
	readonly requiresNewArt: boolean;
	readonly runtimeRegistered: boolean;
	readonly deletable: boolean;
	readonly isFallbackAnchor: boolean;
	readonly baseAssetSrc?: string;
}

/** Accept the spelling used in some import manifests while storing one canonical value. */
export type PetActionTemplateSourceInput = PetActionTemplateSource | 'built-in';

/**
 * Portable action-template facts. Runtime registration, compatibility and
 * deletion policy belong to the registry entry below and are intentionally not
 * serialized into this shape.
 */
export interface PetActionTemplateRegistryEntry {
	readonly definition: PetActionTemplateDefinitionV1;
	readonly source: PetActionTemplateSource;
	readonly runtimeRegistered: boolean;
	readonly deletable: boolean;
	readonly isFallbackAnchor: boolean;
	/** Non-portable builtin presentation and lifecycle metadata. */
	readonly role?: 'action-template' | 'system-baseline';
	readonly group?: 'healing' | 'mischievous' | 'interaction' | 'work-interruption' | 'edge-behavior' | 'system';
	readonly requiresNewArt?: boolean;
	readonly metadata?: PetActionTemplateRegistryMetadata;
}

export interface PetActionTemplateValidationIssue {
	readonly code:
		| 'invalid-schema-version'
		| 'missing-template'
		| 'not-runtime-registered'
		| 'builtin-id-reserved'
		| 'duplicate-id'
		| 'invalid-id'
		| 'missing-display'
		| 'invalid-display'
		| 'invalid-base-slot'
		| 'missing-effect-presets'
		| 'unknown-effect-preset'
		| 'duplicate-effect-preset'
		| 'invalid-playback-type'
		| 'invalid-timing-policy'
		| 'invalid-motion-cycle'
		| 'runtime-once-unsafe-preset'
		| 'missing-handoff-metadata'
		| 'duration-too-short'
		| 'incompatible-target-slot';
	readonly path: string;
	readonly message: string;
	readonly requiredDurationMs?: number;
}

export interface PetActionTemplateValidationResult {
	/** `ok` is provided for consistency with runtime adapter checks. */
	readonly ok: boolean;
	readonly valid: boolean;
	readonly issues: readonly PetActionTemplateValidationIssue[];
	readonly definition: PetActionTemplateDefinitionV1 | null;
	readonly motionContract: RuntimeActionMotionContractCheckResult | null;
}

export interface PetActionTemplateValidationOptions {
	/** Validate that a template can be used by a particular visual slot. */
	readonly targetSlot?: string;
}

const PET_ACTION_TEMPLATE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/;
const PET_ACTION_EFFECT_PRESET_IDS = Object.keys(
	PET_ACTION_EFFECT_PRESET_SEMANTICS,
) as PetActionEffectPreset[];
const PET_ACTION_EFFECT_PRESET_ID_SET = new Set<string>(PET_ACTION_EFFECT_PRESET_IDS);

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOwn(value: Record<string, unknown>, key: string): boolean {
	return Object.prototype.hasOwnProperty.call(value, key);
}

function isPlaybackType(value: unknown): value is PetActionTemplatePlaybackType {
	return value === 'once' || value === 'loop';
}

function issue(
	code: PetActionTemplateValidationIssue['code'],
	path: string,
	message: string,
	requiredDurationMs?: number,
): PetActionTemplateValidationIssue {
	return {
		code,
		path,
		message,
		...(requiredDurationMs === undefined ? {} : { requiredDurationMs }),
	};
}

function cloneDefinition(definition: PetActionTemplateDefinitionV1): PetActionTemplateDefinitionV1 {
	return {
		schemaVersion: PET_ACTION_TEMPLATE_SCHEMA_VERSION,
		id: definition.id,
		display: {
			label: definition.display.label,
			...(definition.display.englishName === undefined
				? {}
				: { englishName: definition.display.englishName }),
			...(definition.display.description === undefined
				? {}
				: { description: definition.display.description }),
		},
		baseSlot: definition.baseSlot,
		motion: {
			effectPresets: [...definition.motion.effectPresets],
			playbackType: definition.motion.playbackType,
			motionCycleMs: definition.motion.motionCycleMs,
			...(definition.motion.timingPolicy === undefined
				? {}
				: { timingPolicy: definition.motion.timingPolicy }),
		},
		...(definition.notes === undefined ? {} : { notes: definition.notes }),
	};
}

/** Clone a validated definition before putting it into mutable preferences. */
export function clonePetActionTemplateDefinition(
	definition: PetActionTemplateDefinitionV1,
): PetActionTemplateDefinitionV1 {
	return cloneDefinition(definition);
}

export interface PetActionTemplateDraft {
	readonly id: string;
	readonly label: string;
	readonly englishName?: string;
	readonly description?: string;
	readonly baseSlot: PetVisualSlot;
	readonly effectPresets: readonly PetActionEffectPreset[];
	readonly playbackType: PetActionTemplatePlaybackType;
	readonly motionCycleMs: number;
	readonly timingPolicy?: PetActionTemplateTimingPolicy;
	readonly notes?: string;
}

/** Build a user template from the bounded authoring fields exposed by the blueprint editor. */
export function createPetActionTemplateDefinitionFromDraft(
	draft: PetActionTemplateDraft,
): PetActionTemplateDefinitionV1 | null {
	const result = validatePetActionTemplateDefinition({
		schemaVersion: PET_ACTION_TEMPLATE_SCHEMA_VERSION,
		id: draft.id,
		display: {
			label: draft.label,
			...(draft.englishName === undefined ? {} : { englishName: draft.englishName }),
			...(draft.description === undefined ? {} : { description: draft.description }),
		},
		baseSlot: draft.baseSlot,
		motion: {
			effectPresets: draft.effectPresets,
			playbackType: draft.playbackType,
			motionCycleMs: draft.motionCycleMs,
			...(draft.timingPolicy === undefined ? {} : { timingPolicy: draft.timingPolicy }),
		},
		...(draft.notes === undefined ? {} : { notes: draft.notes }),
	});
	return result.definition;
}

/** Copy an existing template while requiring the caller to choose a new stable id. */
export function copyPetActionTemplateDefinition(
	source: PetActionTemplateDefinitionV1,
	patch: Partial<Pick<PetActionTemplateDefinitionV1, 'id' | 'display' | 'notes'>> & {
		readonly existingIds?: Iterable<string>;
		readonly conflictStrategy?: PetActionTemplateIdConflictStrategy;
	},
): PetActionTemplateDefinitionV1 | null {
	const requestedId = patch.id ?? `${source.id}-copy`;
	const conflict = resolvePetActionTemplateIdConflict(
		patch.existingIds ?? [],
		requestedId,
		patch.conflictStrategy ?? 'rename',
	);
	if (!conflict.ok) return null;
	return createPetActionTemplateDefinitionFromDraft({
		id: conflict.id,
		label: patch.display?.label ?? source.display.label,
		englishName: patch.display?.englishName ?? source.display.englishName,
		description: patch.display?.description ?? source.display.description,
		baseSlot: source.baseSlot,
		effectPresets: source.motion.effectPresets,
		playbackType: source.motion.playbackType,
		motionCycleMs: source.motion.motionCycleMs,
		timingPolicy: source.motion.timingPolicy,
		notes: patch.notes ?? source.notes,
	});
}

/** Return all builtin items in the portable V1 schema, including the baseline item. */
export function getBuiltInPetActionTemplateDefinitions(): readonly PetActionTemplateDefinitionV1[] {
	return PET_ACTION_TEMPLATE_BUILTIN_DEFINITIONS.map(cloneDefinition);
}

/** @deprecated Legacy catalog migration is handled by the flat-shape adapter. */
export function createPetActionTemplateDefinitionFromCatalog(definition: {
	id: string; label: string; englishName?: string; description?: string; baseSlot: PetVisualSlot;
	effectPresets: readonly PetActionEffectPreset[]; durationMs: number; playbackType: PetActionTemplatePlaybackType; notes?: string;
}): PetActionTemplateDefinitionV1 {
	return {
		schemaVersion: PET_ACTION_TEMPLATE_SCHEMA_VERSION,
		id: definition.id,
		display: { label: definition.label, ...(definition.englishName === undefined ? {} : { englishName: definition.englishName }), ...(definition.description === undefined ? {} : { description: definition.description }) },
		baseSlot: definition.baseSlot,
		motion: { effectPresets: [...definition.effectPresets], playbackType: definition.playbackType, motionCycleMs: definition.durationMs },
		...(definition.notes === undefined ? {} : { notes: definition.notes }),
	};
}

function normalizeSource(source: PetActionTemplateSourceInput | undefined): PetActionTemplateSource {
	return source === 'built-in' ? 'builtin' : source ?? 'user';
}

/**
 * Validate a V1 definition or untrusted imported JSON. The result is
 * deliberately structured so editors, importers and runtime adapters can
 * display the same failure reasons.
 */
export function validatePetActionTemplateDefinition(
	input: unknown,
	options: PetActionTemplateValidationOptions = {},
): PetActionTemplateValidationResult {
	const issues: PetActionTemplateValidationIssue[] = [];

	if (!isRecord(input)) {
		return {
			ok: false,
			valid: false,
			issues: [issue('invalid-schema-version', 'schemaVersion', 'Action template must be an object.')],
			definition: null,
			motionContract: null,
		};
	}

	if (input.schemaVersion !== PET_ACTION_TEMPLATE_SCHEMA_VERSION) {
		issues.push(
			issue(
				'invalid-schema-version',
				'schemaVersion',
				`Unsupported action template schema version: ${String(input.schemaVersion)}.`,
			),
		);
	}

	const id = typeof input.id === 'string' ? input.id.trim() : '';
	if (!id || !PET_ACTION_TEMPLATE_ID_PATTERN.test(id)) {
		issues.push(
			issue(
				'invalid-id',
				'id',
				'Action template id must start with a letter or number and contain only letters, numbers, ., _, :, /, or -.',
			),
		);
	}

	const display = input.display;
	if (!isRecord(display)) {
		issues.push(issue('missing-display', 'display', 'Action template display metadata is required.'));
	} else {
		if (typeof display.label !== 'string' || display.label.trim().length === 0) {
			issues.push(issue('invalid-display', 'display.label', 'Action template display.label is required.'));
		}
		for (const key of ['englishName', 'description'] as const) {
			if (display[key] !== undefined && typeof display[key] !== 'string') {
				issues.push(issue('invalid-display', `display.${key}`, `display.${key} must be a string when provided.`));
			}
		}
	}

	const baseSlot = input.baseSlot;
	if (!isPetVisualSlot(baseSlot)) {
		issues.push(issue('invalid-base-slot', 'baseSlot', `Unknown base slot: ${String(baseSlot)}.`));
	}

	const motion = input.motion;
	let effectPresets: PetActionEffectPreset[] = [];
	let playbackType: PetActionTemplatePlaybackType | null = null;
	let motionCycleMs: number | null = null;
	let timingPolicy: PetActionTemplateTimingPolicy | undefined;
	if (!isRecord(motion)) {
		issues.push(issue('missing-effect-presets', 'motion', 'Action template motion metadata is required.'));
	} else {
		if (!Array.isArray(motion.effectPresets) || motion.effectPresets.length === 0) {
			issues.push(issue('missing-effect-presets', 'motion.effectPresets', 'At least one motion preset is required.'));
		} else {
			const seen = new Set<string>();
			for (const [index, preset] of motion.effectPresets.entries()) {
				if (typeof preset !== 'string' || !PET_ACTION_EFFECT_PRESET_ID_SET.has(preset)) {
					issues.push(issue('unknown-effect-preset', `motion.effectPresets[${index}]`, `Unknown motion preset: ${String(preset)}.`));
					continue;
				}
				if (seen.has(preset)) {
					issues.push(issue('duplicate-effect-preset', `motion.effectPresets[${index}]`, `Motion preset ${preset} is listed more than once.`));
					continue;
				}
				seen.add(preset);
				effectPresets.push(preset as PetActionEffectPreset);
			}
		}

		if (!isPlaybackType(motion.playbackType)) {
			issues.push(issue('invalid-playback-type', 'motion.playbackType', 'motion.playbackType must be "once" or "loop".'));
		} else {
			playbackType = motion.playbackType;
		}

		if (motion.timingPolicy !== undefined) {
			if (motion.timingPolicy !== 'preset' && motion.timingPolicy !== 'uniform') {
				issues.push(issue('invalid-timing-policy', 'motion.timingPolicy', 'motion.timingPolicy must be "preset" or "uniform".'));
			} else {
				timingPolicy = motion.timingPolicy;
			}
		}

		if (
			typeof motion.motionCycleMs !== 'number'
			|| !Number.isFinite(motion.motionCycleMs)
			|| !Number.isInteger(motion.motionCycleMs)
			|| motion.motionCycleMs < PET_ACTION_TEMPLATE_MIN_MOTION_CYCLE_MS
			|| motion.motionCycleMs > PET_ACTION_TEMPLATE_MAX_MOTION_CYCLE_MS
		) {
			issues.push(issue('invalid-motion-cycle', 'motion.motionCycleMs', `motion.motionCycleMs must be an integer between ${PET_ACTION_TEMPLATE_MIN_MOTION_CYCLE_MS} and ${PET_ACTION_TEMPLATE_MAX_MOTION_CYCLE_MS}.`));
		} else {
			motionCycleMs = motion.motionCycleMs;
		}
	}

	if (input.notes !== undefined && typeof input.notes !== 'string') {
		issues.push(issue('invalid-display', 'notes', 'notes must be a string when provided.'));
	}

	if (
		options.targetSlot !== undefined
		&& !isPetVisualSlot(options.targetSlot)
	) {
		issues.push(issue('incompatible-target-slot', 'targetSlot', `Unknown target slot: ${options.targetSlot}.`));
	}

	let motionContract: RuntimeActionMotionContractCheckResult | null = null;
	if (effectPresets.length > 0 && playbackType !== null && motionCycleMs !== null) {
		motionContract = checkRuntimeActionMotionContract({
			actionId: id || 'invalid-template',
			effectPresets,
			playbackType,
			durationMs: motionCycleMs,
		});

		if (!motionContract.ok) {
			issues.push(
				issue(
					motionContract.reasonCode,
					'motion',
					motionContract.message,
					motionContract.requiredDurationMs,
				),
			);
		}
	}

	const definition =
		issues.length === 0
			? ({
					schemaVersion: PET_ACTION_TEMPLATE_SCHEMA_VERSION,
					id,
					display: {
						label: ((display as Record<string, unknown>).label as string).trim(),
						...((display as Record<string, unknown>).englishName === undefined
							? {}
							: { englishName: ((display as Record<string, unknown>).englishName as string).trim() }),
						...((display as Record<string, unknown>).description === undefined
							? {}
							: { description: ((display as Record<string, unknown>).description as string).trim() }),
					},
					baseSlot: baseSlot as PetVisualSlot,
					motion: {
						effectPresets,
						playbackType: playbackType as PetActionTemplatePlaybackType,
						motionCycleMs: motionCycleMs as number,
						...(timingPolicy === undefined ? {} : { timingPolicy }),
					},
					...(typeof input.notes === 'string' ? { notes: input.notes.trim() } : {}),
				} satisfies PetActionTemplateDefinitionV1)
			: null;

	return {
		ok: issues.length === 0,
		valid: issues.length === 0,
		issues,
		definition,
		motionContract,
	};
}

/** Convert one trusted definition to a clean JSON-compatible V1 value. */
export function sanitizePetActionTemplateDefinition(
	input: unknown,
): PetActionTemplateDefinitionV1 | null {
	const migration = migratePetActionTemplateDefinition(input);
	return migration.ok ? migration.definition : null;
}

export interface PetActionTemplateSanitizeReport {
	readonly definitions: readonly PetActionTemplateDefinitionV1[];
	readonly issues: readonly PetActionTemplateValidationIssue[];
}

/**
 * Validate a suite/package template collection without silently dropping any
 * declared entry. Package boundaries use this report to reject malformed,
 * duplicate, or built-in-id declarations before they reach persistence.
 */
export function validatePetActionTemplateDefinitions(
	inputs: readonly unknown[],
): PetActionTemplateSanitizeReport {
	const definitions: PetActionTemplateDefinitionV1[] = [];
	const issues: PetActionTemplateValidationIssue[] = [];
	const ids = new Set<string>();
	const builtinIds = new Set(
		getBuiltInPetActionTemplateDefinitions().map((definition) => definition.id),
	);

	for (const [index, input] of inputs.entries()) {
		const result = migratePetActionTemplateDefinition(input);
		if (!result.ok) {
			issues.push(...result.issues.map((entry) => ({
				...entry,
				path: `[${index}].${entry.path}`,
			})));
			continue;
		}

		const id = result.definition.id;
		if (ids.has(id)) {
			issues.push(issue(
				'duplicate-id',
				`[${index}].id`,
				`Action template id ${id} is duplicated.`,
			));
			continue;
		}
		if (builtinIds.has(id)) {
			issues.push(issue(
				'builtin-id-reserved',
				`[${index}].id`,
				`Action template id ${id} is reserved for the built-in catalog.`,
			));
			continue;
		}

		ids.add(id);
		definitions.push(result.definition);
	}

	return { definitions, issues };
}

export function sanitizePetActionTemplateDefinitionsWithReport(
	inputs: readonly unknown[],
): PetActionTemplateSanitizeReport {
	const definitions: PetActionTemplateDefinitionV1[] = [];
	const issues: PetActionTemplateValidationIssue[] = [];
	const ids = new Set<string>();
	for (const [index, input] of inputs.entries()) {
		const result = migratePetActionTemplateDefinition(input);
		if (result.ok) {
			if (ids.has(result.definition.id)) {
				issues.push(
					issue(
						'duplicate-id',
						`[${index}].id`,
						`Action template id ${result.definition.id} is duplicated; the first definition wins.`,
					),
				);
				continue;
			}
			ids.add(result.definition.id);
			definitions.push(result.definition);
		} else {
			issues.push(...result.issues);
		}
	}
	return { definitions, issues };
}

/** Sanitize a list of imported/user definitions, dropping invalid entries. */
export function sanitizePetActionTemplateDefinitions(
	inputs: readonly unknown[],
): PetActionTemplateDefinitionV1[] {
	return [...sanitizePetActionTemplateDefinitionsWithReport(inputs).definitions];
}

export type PetActionTemplateMigrationResult =
	| {
			readonly ok: true;
			readonly definition: PetActionTemplateDefinitionV1;
			readonly migratedFrom: number;
			readonly issues: readonly PetActionTemplateValidationIssue[];
	  }
	| {
			readonly ok: false;
			readonly definition: null;
			readonly migratedFrom: number | null;
			readonly issues: readonly PetActionTemplateValidationIssue[];
	  };

/**
 * Migrate the catalog's pre-schema shape (`durationMs`) and validate V1 JSON.
 * Unknown future versions are rejected instead of being silently rewritten.
 */
export function migratePetActionTemplateDefinition(
	input: unknown,
): PetActionTemplateMigrationResult {
	if (!isRecord(input)) {
		return {
			ok: false,
			definition: null,
			migratedFrom: null,
			issues: [issue('invalid-schema-version', 'schemaVersion', 'Action template must be an object.')],
		};
	}

	let candidate: unknown = input;
	let migratedFrom = typeof input.schemaVersion === 'number' ? input.schemaVersion : 0;
	if (input.schemaVersion === undefined && hasOwn(input, 'durationMs')) {
		candidate = {
			schemaVersion: PET_ACTION_TEMPLATE_SCHEMA_VERSION,
			id: input.id,
			display: {
				label: input.label,
				...(input.englishName === undefined ? {} : { englishName: input.englishName }),
				...(input.description === undefined ? {} : { description: input.description }),
			},
			baseSlot: input.baseSlot,
			motion: {
				effectPresets: input.effectPresets,
				playbackType: input.playbackType ?? input.loopMode,
				motionCycleMs: input.durationMs,
			},
			notes: input.notes,
		};
		migratedFrom = 0;
	}

	const validation = validatePetActionTemplateDefinition(candidate);
	if (!validation.ok || !validation.definition) {
		return {
			ok: false,
			definition: null,
			migratedFrom,
			issues: validation.issues,
		};
	}

	return {
		ok: true,
		definition: validation.definition,
		migratedFrom,
		issues: [],
	};
}

export interface PetActionTemplateRejectedDefinition {
	readonly templateId: string;
	readonly issues: readonly PetActionTemplateValidationIssue[];
}

export interface PetActionTemplateRegistry {
	readonly entries: readonly PetActionTemplateRegistryEntry[];
	/** Invalid suite definitions remain diagnosable without entering the playable catalog. */
	readonly rejectedDefinitions: readonly PetActionTemplateRejectedDefinition[];
	get(id: string): PetActionTemplateRegistryEntry | undefined;
	list(options?: { readonly source?: PetActionTemplateSource }): readonly PetActionTemplateRegistryEntry[];
	resolve(id: string): PetActionTemplateResolutionResult;
	validate(
		definition: unknown,
		options?: PetActionTemplateValidationOptions,
	): PetActionTemplateValidationResult;
	adapt(id: string, targetSlot: PetVisualSlot): PetActionTemplateAdaptationResult;
}

export type PetActionTemplateResolutionResult =
	| { readonly ok: true; readonly entry: PetActionTemplateRegistryEntry }
	| {
			readonly ok: false;
			readonly reasonCode: 'missing-template' | 'invalid-template';
			readonly templateId: string;
			readonly issues: readonly PetActionTemplateValidationIssue[];
	  };

export type PetActionTemplateAdaptationFailureReason =
	| 'missing-template'
	| 'invalid-template'
	| 'not-runtime-registered'
	| 'incompatible-target-slot'
	| RuntimeActionMotionContractFailureReason;

export type PetActionTemplateAdaptationResult =
	| {
			readonly ok: true;
			readonly template: PetActionTemplateRegistryEntry;
			readonly targetSlot: PetVisualSlot;
			readonly compatibility: RuntimeActionMotionContractCheckResult;
	  }
	| {
			readonly ok: false;
			readonly reasonCode: PetActionTemplateAdaptationFailureReason;
			readonly templateId: string;
			readonly issues: readonly PetActionTemplateValidationIssue[];
	  };

function adaptationFailureReason(
	issues: readonly PetActionTemplateValidationIssue[],
): PetActionTemplateAdaptationFailureReason {
	const firstIssue = issues[0];
	switch (firstIssue?.code) {
		case 'incompatible-target-slot':
		case 'runtime-once-unsafe-preset':
		case 'missing-handoff-metadata':
		case 'duration-too-short':
			return firstIssue.code;
		default:
			return 'invalid-template';
	}
}

function createRegistry(
	entries: readonly PetActionTemplateRegistryEntry[],
	rejectedDefinitions: readonly PetActionTemplateRejectedDefinition[] = [],
): PetActionTemplateRegistry {
	const clonedEntries = entries.map((entry) => ({
		...entry,
		definition: cloneDefinition(entry.definition),
	}));
	const byId = new Map(clonedEntries.map((entry) => [entry.definition.id, entry]));
	const rejected = rejectedDefinitions
		.filter((item) => !byId.has(item.templateId))
		.map((item) => ({ ...item, issues: item.issues.map((issue) => ({ ...issue })) }));
	const rejectedById = new Map(rejected.map((item) => [item.templateId, item]));
	function resolve(id: string): PetActionTemplateResolutionResult {
		const entry = byId.get(id);
		if (entry) return { ok: true, entry };
		const invalid = rejectedById.get(id);
		return invalid
			? { ok: false, reasonCode: 'invalid-template', templateId: id, issues: invalid.issues }
			: {
				ok: false,
				reasonCode: 'missing-template',
				templateId: id,
				issues: [issue('missing-template', 'id', `Action template ${id} is not registered.`)],
			};
	}
	return {
		entries: clonedEntries,
		rejectedDefinitions: rejected,
		get: (id) => byId.get(id),
		list: (options) =>
			options?.source
				? clonedEntries.filter((entry) => entry.source === options.source)
				: clonedEntries,
		resolve,
		validate: (definition, options) => validatePetActionTemplateDefinition(definition, options),
		adapt: (id, targetSlot) => {
			const resolution = resolve(id);
			if (!resolution.ok) {
				return {
					...resolution,
					reasonCode: resolution.reasonCode === 'invalid-template'
						? adaptationFailureReason(resolution.issues)
						: resolution.reasonCode,
				};
			}
			const entry = resolution.entry;
			if (!entry.runtimeRegistered) {
				return {
					ok: false,
					reasonCode: 'not-runtime-registered',
					templateId: id,
					issues: [issue('not-runtime-registered', 'entry.runtimeRegistered', `Action template ${id} is not registered for runtime playback.`)],
				};
			}
			// baseSlot records the source posture; it does not constrain target slots.
			const validation = validatePetActionTemplateDefinition(entry.definition, { targetSlot });
			if (!validation.ok || !validation.motionContract || !validation.definition) {
				return {
					ok: false,
					reasonCode: adaptationFailureReason(validation.issues),
					templateId: id,
					issues: validation.issues,
				};
			}
			return {
				ok: true,
				template: entry,
				targetSlot,
				compatibility: validation.motionContract,
			};
		},
	};
}

/** Build registry entries for the existing catalog using the new V1 schema. */
export function getBuiltInPetActionTemplateEntries(): readonly PetActionTemplateRegistryEntry[] {
	return getBuiltInPetActionTemplateDefinitions().map((definition) => {
		const metadata = PET_ACTION_TEMPLATE_BUILTIN_METADATA[definition.id as keyof typeof PET_ACTION_TEMPLATE_BUILTIN_METADATA];
		if (!metadata) throw new Error(`Missing builtin action-template metadata for ${definition.id}.`);
		return {
			definition,
			source: 'builtin',
			runtimeRegistered: metadata.runtimeRegistered,
			deletable: metadata.deletable,
			isFallbackAnchor: metadata.isFallbackAnchor,
			role: metadata.role,
			group: metadata.group,
			requiresNewArt: metadata.requiresNewArt,
			metadata: {
				role: metadata.role,
				group: metadata.group,
				requiresNewArt: metadata.requiresNewArt,
				runtimeRegistered: metadata.runtimeRegistered,
				deletable: metadata.deletable,
				isFallbackAnchor: metadata.isFallbackAnchor,
				baseAssetSrc: PET_VISUAL_SLOTS[definition.baseSlot].assetSrc,
			},
		};
	});
}

export interface PetActionTemplateRegistryOptions {
	readonly builtInEntries?: readonly PetActionTemplateRegistryEntry[];
	readonly userTemplates?: readonly unknown[];
	readonly importedTemplates?: readonly unknown[];
}

/**
 * Create one immutable registry for built-in and suite-owned templates. The
 * array overload remains available for callers that already have trusted
 * registry entries; options are convenient at state/package boundaries where
 * user and imported values are still untrusted JSON.
 */
export function createPetActionTemplateRegistry(
	entries?: readonly PetActionTemplateRegistryEntry[],
): PetActionTemplateRegistry;
export function createPetActionTemplateRegistry(
	options?: PetActionTemplateRegistryOptions,
): PetActionTemplateRegistry;
export function createPetActionTemplateRegistry(
	entriesOrOptions: readonly PetActionTemplateRegistryEntry[] | PetActionTemplateRegistryOptions = getBuiltInPetActionTemplateEntries(),
): PetActionTemplateRegistry {
	if (Array.isArray(entriesOrOptions)) {
		return createRegistry(entriesOrOptions);
	}
	const options = entriesOrOptions as PetActionTemplateRegistryOptions;

	const entries = [...(options.builtInEntries ?? getBuiltInPetActionTemplateEntries())];
	const ids = new Set(entries.map((entry) => entry.definition.id));
	const rejected = new Map<string, PetActionTemplateRejectedDefinition>();
	for (const [source, templates] of [
		['user', options.userTemplates],
		['imported', options.importedTemplates],
	] as const) {
		for (const input of templates ?? []) {
			const migration = migratePetActionTemplateDefinition(input);
			if (!migration.ok) {
				const id = isRecord(input) && typeof input.id === 'string' ? input.id.trim() : '';
				if (id && !ids.has(id) && !rejected.has(id)) {
					rejected.set(id, { templateId: id, issues: migration.issues });
				}
				continue;
			}
			// Built-ins are reserved and duplicate suite IDs keep their first valid definition.
			if (ids.has(migration.definition.id)) continue;
			ids.add(migration.definition.id);
			const group = derivePetActionTemplateGroupFromBaseSlot(migration.definition.baseSlot);
			entries.push({
				definition: migration.definition,
				source,
				runtimeRegistered: true,
				deletable: true,
				isFallbackAnchor: false,
				role: 'action-template',
				group,
				requiresNewArt: false,
				metadata: {
					role: 'action-template',
					group,
					requiresNewArt: false,
					runtimeRegistered: true,
					deletable: true,
					isFallbackAnchor: false,
					baseAssetSrc: PET_VISUAL_SLOTS[migration.definition.baseSlot].assetSrc,
				},
			});
		}
	}
	return createRegistry(entries, [...rejected.values()]);
}

export type PetActionTemplateIdConflictStrategy = 'reject' | 'replace' | 'rename';

export type PetActionTemplateIdConflictResult =
	| { readonly ok: true; readonly id: string; readonly renamedFrom?: string }
	| { readonly ok: false; readonly reasonCode: 'id-conflict' };

/** Resolve a requested id without mutating a registry. */
export function resolvePetActionTemplateIdConflict(
	existingIds: Iterable<string>,
	requestedId: string,
	strategy: PetActionTemplateIdConflictStrategy = 'reject',
): PetActionTemplateIdConflictResult {
	const ids = new Set(existingIds);
	if (!ids.has(requestedId)) {
		return { ok: true, id: requestedId };
	}
	if (strategy === 'reject') {
		return { ok: false, reasonCode: 'id-conflict' };
	}
	if (strategy === 'replace') {
		return { ok: true, id: requestedId };
	}
	let suffix = 2;
	let candidate = `${requestedId}-${suffix}`;
	while (ids.has(candidate)) {
		suffix += 1;
		candidate = `${requestedId}-${suffix}`;
	}
	return { ok: true, id: candidate, renamedFrom: requestedId };
}

export interface PetActionTemplateRegistrationInput {
	readonly definition: unknown;
	readonly source?: PetActionTemplateSourceInput;
	readonly runtimeRegistered?: boolean;
	readonly deletable?: boolean;
	readonly isFallbackAnchor?: boolean;
}

export type PetActionTemplateRegistrationResult =
	| {
			readonly ok: true;
			readonly registry: PetActionTemplateRegistry;
			readonly entry: PetActionTemplateRegistryEntry;
			readonly renamedFrom?: string;
	  }
	| {
			readonly ok: false;
			readonly registry: PetActionTemplateRegistry;
			readonly reasonCode: 'invalid-definition' | 'id-conflict' | 'builtin-id-reserved';
			readonly issues: readonly PetActionTemplateValidationIssue[];
	  };

export function registerPetActionTemplate(
	registry: PetActionTemplateRegistry,
	input: PetActionTemplateRegistrationInput,
	options: { readonly conflictStrategy?: PetActionTemplateIdConflictStrategy } = {},
): PetActionTemplateRegistrationResult {
	const migration = migratePetActionTemplateDefinition(input.definition);
	if (!migration.ok) {
		return {
			ok: false,
			registry,
			reasonCode: 'invalid-definition',
			issues: migration.issues,
		};
	}

	const source = normalizeSource(input.source);
	const strategy = options.conflictStrategy ?? 'reject';
	const existing = registry.get(migration.definition.id);
	if (existing && strategy === 'reject') {
		return {
			ok: false,
			registry,
			reasonCode: 'id-conflict',
			issues: [],
		};
	}
	if (
		existing
		&& ((source !== 'builtin' && existing.source === 'builtin')
			|| (source === 'builtin' && existing.source !== 'builtin'))
	) {
		return {
			ok: false,
			registry,
			reasonCode: 'builtin-id-reserved',
			issues: [],
		};
	}

	const resolvedId = resolvePetActionTemplateIdConflict(
		registry.entries.map((entry) => entry.definition.id),
		migration.definition.id,
		strategy,
	);
	if (!resolvedId.ok) {
		return { ok: false, registry, reasonCode: 'id-conflict', issues: [] };
	}

	const definition =
		resolvedId.id === migration.definition.id
			? migration.definition
			: { ...migration.definition, id: resolvedId.id };
	const group = derivePetActionTemplateGroupFromBaseSlot(definition.baseSlot);
	const runtimeRegistered = input.runtimeRegistered ?? true;
	const deletable = input.deletable ?? source !== 'builtin';
	const isFallbackAnchor = input.isFallbackAnchor ?? false;
	const entry: PetActionTemplateRegistryEntry = {
		definition,
		source,
		runtimeRegistered,
		deletable,
		isFallbackAnchor,
		role: 'action-template',
		group,
		requiresNewArt: false,
		metadata: {
			role: 'action-template',
			group,
			requiresNewArt: false,
			runtimeRegistered,
			deletable,
			isFallbackAnchor,
			baseAssetSrc: PET_VISUAL_SLOTS[definition.baseSlot].assetSrc,
		},
	};
	const nextEntries = registry.entries.filter((candidate) => candidate.definition.id !== definition.id);
	return {
		ok: true,
		registry: createRegistry([...nextEntries, entry], registry.rejectedDefinitions),
		entry,
		...(resolvedId.renamedFrom === undefined ? {} : { renamedFrom: resolvedId.renamedFrom }),
	};
}

export type PetActionTemplateDeleteStrategy = 'reject-if-referenced' | 'clear-references';

export interface PetActionTemplateDeletionResult {
	readonly ok: boolean;
	readonly registry: PetActionTemplateRegistry;
	readonly reasonCode: 'template-not-found' | 'builtin-protected' | 'template-in-use' | null;
	readonly templateId: string;
	readonly references: readonly (string | null)[];
	readonly clearedReferenceCount: number;
}

/**
 * Apply the deletion policy to selected template ids. Callers can map their
 * action-group records to this flat list and write the returned references back
 * without leaving a dangling selectedAppliedActionId.
 */
export function resolvePetActionTemplateDeletion(
	registry: PetActionTemplateRegistry,
	templateId: string,
	references: readonly (string | null)[],
	options: { readonly strategy?: PetActionTemplateDeleteStrategy } = {},
): PetActionTemplateDeletionResult {
	const template = registry.get(templateId);
	if (!template) {
		return {
			ok: false,
			registry,
			reasonCode: 'template-not-found',
			templateId,
			references: [...references],
			clearedReferenceCount: 0,
		};
	}
	if (!template.deletable || template.isFallbackAnchor || template.source === 'builtin') {
		return {
			ok: false,
			registry,
			reasonCode: 'builtin-protected',
			templateId,
			references: [...references],
			clearedReferenceCount: 0,
		};
	}
	const referenceCount = references.filter((reference) => reference === templateId).length;
	const strategy = options.strategy ?? 'reject-if-referenced';
	if (referenceCount > 0 && strategy === 'reject-if-referenced') {
		return {
			ok: false,
			registry,
			reasonCode: 'template-in-use',
			templateId,
			references: [...references],
			clearedReferenceCount: 0,
		};
	}
	const nextReferences = references.map((reference) => (reference === templateId ? null : reference));
	return {
		ok: true,
		registry: createRegistry(registry.entries.filter((entry) => entry.definition.id !== templateId), registry.rejectedDefinitions),
		reasonCode: null,
		templateId,
		references: nextReferences,
		clearedReferenceCount: referenceCount,
	};
}

export function clearDeletedPetActionTemplateReferences<T extends { readonly selectedAppliedActionId: string | null }>(
	references: readonly T[],
	templateId: string,
): T[] {
	return references.map((reference) =>
		reference.selectedAppliedActionId === templateId
			? { ...reference, selectedAppliedActionId: null }
			: { ...reference },
	);
}
