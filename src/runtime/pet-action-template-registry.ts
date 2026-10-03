import {
	PET_ACTION_REVIEW_BASE_SLOTS,
	PET_ACTION_REVIEW_CANONICAL_ITEMS,
	type PetActionReviewCanonicalItem,
	type PetActionReviewDefinition,
} from './pet-action-template-catalog';
import {
	checkRuntimeActionMotionContract,
	getRequiredMotionDurationMsForPresets,
	PET_ACTION_EFFECT_PRESET_SEMANTICS,
	type PetActionEffectPreset,
	type RuntimeActionMotionContractCheckResult,
} from './pet-motion-contract';
import type { PetVisualSlot } from '../asset-store/pet-appearance';

/** The first persisted action-template contract. */
export const PET_ACTION_TEMPLATE_SCHEMA_VERSION = 1 as const;

export type PetActionTemplateSource = 'builtin' | 'user' | 'imported';

/** Accept the spelling used in some import manifests while storing one canonical value. */
export type PetActionTemplateSourceInput = PetActionTemplateSource | 'built-in';

export type PetActionTemplatePlaybackType = 'once' | 'loop';

/**
 * Portable action-template facts. Runtime registration, compatibility and
 * deletion policy belong to the registry entry below and are intentionally not
 * serialized into this shape.
 */
export interface PetActionTemplateDefinitionV1 {
	readonly schemaVersion: typeof PET_ACTION_TEMPLATE_SCHEMA_VERSION;
	readonly id: string;
	readonly display: {
		readonly label: string;
		readonly englishName?: string;
		readonly description?: string;
	};
	readonly baseSlot: PetVisualSlot;
	readonly motion: {
		readonly effectPresets: readonly PetActionEffectPreset[];
		readonly playbackType: PetActionTemplatePlaybackType;
		readonly motionCycleMs: number;
	};
	readonly notes?: string;
}

export interface PetActionTemplateRegistryEntry {
	readonly definition: PetActionTemplateDefinitionV1;
	readonly source: PetActionTemplateSource;
	readonly runtimeRegistered: boolean;
	readonly deletable: boolean;
	readonly isFallbackAnchor: boolean;
}

export interface PetActionTemplateValidationIssue {
	readonly code:
	| 'invalid-schema-version'
		| 'duplicate-id'
		| 'invalid-id'
		| 'missing-display'
		| 'invalid-display'
		| 'invalid-base-slot'
		| 'missing-effect-presets'
		| 'unknown-effect-preset'
		| 'duplicate-effect-preset'
		| 'invalid-playback-type'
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
	/** Set this only for callers that intentionally require a slot-local template. */
	readonly requireMatchingBaseSlot?: boolean;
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

function isPetVisualSlot(value: unknown): value is PetVisualSlot {
	return typeof value === 'string' && hasOwn(PET_ACTION_REVIEW_BASE_SLOTS, value);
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

function createDefinitionFromReviewItem(
	item: PetActionReviewCanonicalItem,
): PetActionTemplateDefinitionV1 {
	return {
		schemaVersion: PET_ACTION_TEMPLATE_SCHEMA_VERSION,
		id: item.id,
		display: {
			label: item.label,
			englishName: item.englishName,
			description: item.description,
		},
		baseSlot: item.baseSlot,
		motion: {
			effectPresets: [...item.effectPresets],
			playbackType: item.playbackType,
			motionCycleMs: item.durationMs,
		},
		notes: item.notes,
	};
}

function createDefinitionFromReviewDefinition(
	definition: PetActionReviewDefinition,
): PetActionTemplateDefinitionV1 {
	return createDefinitionFromReviewItem({
		...definition,
		role: 'action-template',
		runtimeRegistered: true,
		deletable: true,
		isFallbackAnchor: false,
		group: definition.group,
	});
}

/** Return all catalog items in the portable V1 schema, including the baseline item. */
export function getBuiltInPetActionTemplateDefinitions(): readonly PetActionTemplateDefinitionV1[] {
	return PET_ACTION_REVIEW_CANONICAL_ITEMS.map(createDefinitionFromReviewItem);
}

/** Convert the old catalog definition shape without carrying catalog-only fields into V1. */
export function createPetActionTemplateDefinitionFromCatalog(
	definition: PetActionReviewDefinition,
): PetActionTemplateDefinitionV1 {
	return createDefinitionFromReviewDefinition(definition);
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

		if (
			typeof motion.motionCycleMs !== 'number'
			|| !Number.isFinite(motion.motionCycleMs)
			|| !Number.isInteger(motion.motionCycleMs)
			|| motion.motionCycleMs <= 0
		) {
			issues.push(issue('invalid-motion-cycle', 'motion.motionCycleMs', 'motion.motionCycleMs must be a positive integer.'));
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
	} else if (
		options.requireMatchingBaseSlot
		&& options.targetSlot !== undefined
		&& isPetVisualSlot(options.targetSlot)
		&& isPetVisualSlot(baseSlot)
		&& options.targetSlot !== baseSlot
	) {
		issues.push(issue('incompatible-target-slot', 'targetSlot', `Template base slot ${baseSlot} cannot be used for target slot ${options.targetSlot}.`));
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
		} else {
			const requiredDurationMs = getRequiredMotionDurationMsForPresets(effectPresets);
			if (motionCycleMs < requiredDurationMs) {
				issues.push(
					issue(
						'duration-too-short',
						'motion.motionCycleMs',
						`Template motion cycle ${motionCycleMs}ms is shorter than required motion duration ${requiredDurationMs}ms.`,
						requiredDurationMs,
					),
				);
			}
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

export interface PetActionTemplateRegistry {
	readonly entries: readonly PetActionTemplateRegistryEntry[];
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
	| { readonly ok: false; readonly reasonCode: 'missing-template'; readonly templateId: string };

export type PetActionTemplateAdaptationResult =
	| {
			readonly ok: true;
			readonly template: PetActionTemplateRegistryEntry;
			readonly targetSlot: PetVisualSlot;
			readonly compatibility: RuntimeActionMotionContractCheckResult;
	  }
	| {
			readonly ok: false;
			readonly reasonCode:
				| 'missing-template'
				| 'invalid-template'
				| 'not-runtime-registered'
				| 'incompatible-target-slot';
			readonly templateId: string;
			readonly issues: readonly PetActionTemplateValidationIssue[];
	  };

function createRegistry(entries: readonly PetActionTemplateRegistryEntry[]): PetActionTemplateRegistry {
	const clonedEntries = entries.map((entry) => ({
		...entry,
		definition: cloneDefinition(entry.definition),
	}));
	const byId = new Map(clonedEntries.map((entry) => [entry.definition.id, entry]));
	return {
		entries: clonedEntries,
		get: (id) => byId.get(id),
		list: (options) =>
			options?.source
				? clonedEntries.filter((entry) => entry.source === options.source)
				: clonedEntries,
		resolve: (id) => {
			const entry = byId.get(id);
			return entry
				? { ok: true, entry }
				: { ok: false, reasonCode: 'missing-template', templateId: id };
		},
		validate: (definition, options) => validatePetActionTemplateDefinition(definition, options),
		adapt: (id, targetSlot) => {
			const entry = byId.get(id);
			if (!entry) {
				return {
					ok: false,
					reasonCode: 'missing-template',
					templateId: id,
					issues: [issue('invalid-id', 'id', `Action template ${id} is not registered.`)],
				};
			}
			if (!entry.runtimeRegistered) {
				return {
					ok: false,
					reasonCode: 'not-runtime-registered',
					templateId: id,
					issues: [
						issue(
							'invalid-schema-version',
							'entry.runtimeRegistered',
							`Action template ${id} is not registered for runtime playback.`,
						),
					],
				};
			}
			const validation = validatePetActionTemplateDefinition(entry.definition);
			if (!validation.ok || !validation.motionContract || !validation.definition) {
				return {
					ok: false,
					reasonCode: 'invalid-template',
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
	const canonicalById = new Map(
		PET_ACTION_REVIEW_CANONICAL_ITEMS.map((item) => [item.id, item]),
	);
	return getBuiltInPetActionTemplateDefinitions().map((definition) => {
		const item = canonicalById.get(definition.id);
		return {
			definition,
			source: 'builtin',
			runtimeRegistered: item?.runtimeRegistered ?? false,
			deletable: item?.deletable ?? false,
			isFallbackAnchor: item?.isFallbackAnchor ?? false,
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

	let registry = createRegistry(
		options.builtInEntries ?? getBuiltInPetActionTemplateEntries(),
	);
	for (const [source, templates] of [
		['user', options.userTemplates],
		['imported', options.importedTemplates],
	] as const) {
		for (const definition of templates ?? []) {
			const result = registerPetActionTemplate(registry, { definition, source });
			if (result.ok) registry = result.registry;
		}
	}
	return registry;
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
	const entry: PetActionTemplateRegistryEntry = {
		definition,
		source,
		runtimeRegistered: input.runtimeRegistered ?? true,
		deletable: input.deletable ?? source !== 'builtin',
		isFallbackAnchor: input.isFallbackAnchor ?? false,
	};
	const nextEntries = registry.entries.filter((candidate) => candidate.definition.id !== definition.id);
	return {
		ok: true,
		registry: createRegistry([...nextEntries, entry]),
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
		registry: createRegistry(registry.entries.filter((entry) => entry.definition.id !== templateId)),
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
