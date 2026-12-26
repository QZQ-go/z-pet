import type {
	PetActionRouteCompletionV1,
	PetActionRouteSelectionV1,
	PetActionRouteTriggerV1,
	PetActionRoutesV1,
} from './pet-action-routes';
import {
	createPetActionRouteId,
	sanitizePetActionRoutesV1,
} from './pet-action-routes';
import type { PetTriggerBindings, PetTriggerToken } from './pet-trigger-bindings';
import { PET_TRIGGER_TOKENS, DEFAULT_PET_TRIGGER_BINDINGS } from './pet-trigger-bindings';
import type { PetSpeechPoseConfig } from './pet-speech-pose';
import type {
	PetSuitePackageActionGroup,
	PetSuitePackageActionGroupMaterial,
	PetSuitePackageAssetRef,
	PetSuitePackageInteractionProfile,
	PetSuiteActionGroupsV2Portable,
} from './pet-suite-package-manifest';
import type { PetVisualSlot } from '../asset-store/pet-appearance';
import { DEFAULT_PET_SCHEDULER_CONFIG } from '../runtime/pet-runtime-contract';
import type { PetSuitePackageManifest } from './pet-suite-package-manifest';

/**
 * Minimal valid v3 manifest fixture builders for suite-package tests.
 * Every builder returns data that passes `sanitizePetSuitePackageManifest`
 * so tests can focus on the behaviour under assertion.
 */
export interface PetSuitePackageManifestFixtureOptions {
	format?: 'zpet';
	version?: 3;
	metadata?: {
		id?: string;
		name?: string;
		author?: string;
		version?: string;
		description?: string;
	};
	suiteName?: string;
	knowledgeSkill?: PetSuitePackageManifest['suite']['knowledgeSkill'];
	chatStage?: PetSuitePackageManifest['suite']['chatStage'];
	schedulerConfig?: PetSuitePackageManifest['suite']['schedulerConfig'];
	appearanceRefs?: Partial<Record<PetVisualSlot, PetSuitePackageAssetRef>>;
	actionGroups?: PetSuiteActionGroupsV2Portable;
	actionRoutes?: PetActionRoutesV1;
	interactionProfile?: PetSuitePackageInteractionProfile;
	/** Optional speaking pose config; ids must match a declared fixture action group. */
	speechPose?: PetSpeechPoseConfig;
	galleryItems?: Array<{
		id: string;
		name: string;
		originalImageName: string;
		userImageName?: string;
		assetRef: PetSuitePackageAssetRef;
	}>;
	assets?: Record<string, { path: string; mime: 'image/png' | 'image/webp'; size: number }>;
}

export function createPetSuitePackageManifestFixture(
	options: PetSuitePackageManifestFixtureOptions = {},
): PetSuitePackageManifest {
	const metadataName = options.metadata?.name ?? options.suiteName ?? 'Fixture Pet';
	const appearanceRefs = options.appearanceRefs ?? {
		idle: { type: 'package', assetId: 'idle' },
		working: { type: 'system', assetId: 'default-pet/working' },
	};
	const actionGroups = options.actionGroups ?? {
		version: 2,
		groups: [
			createFixtureActionGroup({
				id: 'idle',
				stateGroupId: 'idle',
				slotRef: 'idle',
				materials: [createSingleMaterial({ type: 'package', assetId: 'idle' })],
				source: 'system',
				returnTarget: 'idle',
				durationMs: 5_000,
			}),
		],
	};
	const actionRoutes = options.actionRoutes ??
		createSanitizedFixtureActionRoutes([
			createFixtureActionRoute('pet-click.body', { type: 'single', actionGroupId: 'idle' }, 'previous'),
		]);
	const galleryItems = options.galleryItems?.map((item) => ({
		id: item.id,
		name: item.name,
		originalImageName: item.originalImageName,
		userImageName: item.userImageName ?? '',
		assetRef: item.assetRef,
	})) ?? [];
	const assets = options.assets ?? {
		idle: {
			path: 'assets/idle.webp',
			mime: 'image/webp' as const,
			size: 30,
		},
	};

	return {
		format: options.format ?? 'zpet',
		version: options.version ?? 3,
		metadata: {
			id: options.metadata?.id ?? 'fixture-pet',
			name: metadataName,
			author: options.metadata?.author ?? '',
			version: options.metadata?.version ?? '',
			description: options.metadata?.description ?? '',
		},
		suite: {
			name: options.suiteName ?? metadataName,
			schedulerConfig: options.schedulerConfig ?? { ...DEFAULT_PET_SCHEDULER_CONFIG },
			appearanceRefs,
			actionGroups,
			actionRoutes,
			galleryItems,
			...(options.interactionProfile ? { interactionProfile: options.interactionProfile } : {}),
			...(options.speechPose
				? { speechPose: { ...options.speechPose, actionGroupIds: [...options.speechPose.actionGroupIds] } }
				: {}),
			...(options.knowledgeSkill ? { knowledgeSkill: options.knowledgeSkill } : {}),
			...(options.chatStage ? { chatStage: options.chatStage } : {}),
		},
		assets,
	};
}

export function createSingleMaterial(
	assetRef: PetSuitePackageAssetRef,
	options: {
		id?: string;
		enabled?: boolean;
		label?: string;
		weight?: number;
		tags?: string[];
	} = {},
): PetSuitePackageActionGroupMaterial {
	return {
		id: options.id ?? `mat-${assetRef.assetId}`,
		assetRef,
		enabled: options.enabled ?? true,
		...(options.label ? { label: options.label } : {}),
		...(typeof options.weight === 'number' ? { weight: options.weight } : {}),
		...(options.tags ? { tags: [...options.tags] } : {}),
	};
}

export function createFixtureActionGroup(options: {
	id: string;
	stateGroupId?: PetSuitePackageActionGroupFixtureStateGroupId;
	slotRef?: PetVisualSlot;
	materials: PetSuitePackageActionGroupMaterial[];
	source?: 'system' | 'user' | 'imported';
	lifecycle?: 'active' | 'removed';
	returnTarget?: 'idle' | 'previous';
	durationMs?: number;
}): PetSuitePackageActionGroup {
	return {
		id: options.id,
		source: options.source ?? 'imported',
		lifecycle: { state: options.lifecycle ?? 'active' },
		display: { name: options.id },
		behavior: {
			stateGroupId: options.stateGroupId ?? 'user-feedback',
			trigger: { triggerRef: null },
			motion: { selectedAppliedActionId: null },
			duration: { type: 'fixed', durationMs: options.durationMs ?? 2_000 },
			returnTarget: { type: options.returnTarget ?? 'previous' },
		},
		visual: {
			slotRef: options.slotRef ?? 'feedback-shy',
			materialPool: {
				...(options.materials[0] ? { coverMaterialId: options.materials[0].id } : {}),
				materials: options.materials,
			},
		},
	};
}

export type PetSuitePackageActionGroupFixtureStateGroupId =
	| 'idle'
	| 'free-activity'
	| 'user-feedback'
	| 'expression'
	| 'working';

export function createFixtureActionRoutes(
	bindings: PetTriggerBindings = DEFAULT_PET_TRIGGER_BINDINGS,
	options: {
		actionGroupIdsByToken?: Partial<Record<PetTriggerToken, string[]>>;
	} = {},
): PetActionRoutesV1 {
	const routes = PET_TRIGGER_TOKENS.flatMap((token) => {
		const explicitGroupIds = options.actionGroupIdsByToken?.[token];
		if (explicitGroupIds) {
			if (explicitGroupIds.length === 0) {
				return [];
			}

			return [createFixtureActionRoute(token, { type: 'pool', actionGroupIds: explicitGroupIds, policy: 'shuffle-bag', avoidImmediateRepeat: true }, 'idle')];
		}

		const actionGroupId = bindings[token];
		if (!actionGroupId) {
			return [];
		}

		return [createFixtureActionRoute(token, { type: 'single', actionGroupId }, 'previous')];
	});

	return { version: 1, routes };
}

export function createFixtureActionRoute(
	token: PetTriggerToken,
	selection: PetActionRouteSelectionV1,
	completionTarget: 'idle' | 'previous',
	trigger?: PetActionRouteTriggerV1,
): PetActionRoutesV1['routes'][number] {
	return {
		id: createPetActionRouteId(token),
		trigger: trigger ?? { token },
		selection,
		completion: { type: 'return', target: completionTarget } satisfies PetActionRouteCompletionV1,
	};
}

export function createSanitizedFixtureActionRoutes(routes: PetActionRoutesV1['routes']): PetActionRoutesV1 {
	return sanitizePetActionRoutesV1({ version: 1, routes })!;
}
