import { createDefaultPetAppearanceConfig } from '../asset-store/pet-appearance';
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from '../asset-store/pet-bundled-assets';
import { createPetRuntimeProjection } from '../pet-app/runtime-projection';
import { createActionPreviewSession, type ActionPreviewRequest } from '../runtime/action-preview-session';
import { DEFAULT_PET_SCHEDULER_CONFIG, type PetRuntimePlaybackEvent } from '../runtime/pet-runtime-contract';
import type { PetPerformanceProfile } from '../runtime/pet-performance-profile';
import { applySavedAppearanceSources } from '../state/pet-appearance-preferences';
import { createDesktopPetActionEditorModel } from '../suite/pet-action-editor-model';
import {
	resolveActionGroupAssetSources,
	resolveActionGroupMaterialPoolSources,
	resolveSuiteAppearanceSources,
} from '../suite/pet-suite-asset-resolver';
import type { PetSuite } from '../suite/pet-suite-model';
import { resolveSuiteAvatarIdleSource } from '../suite/resolve-suite-avatar-src';
import { DEFAULT_SYSTEM_SUITE_TEMPLATE } from '../suite/pet-system-suite-template';
import { DEFAULT_PET_TRIGGER_BINDINGS, sanitizePetTriggerBindings } from '../suite/pet-trigger-bindings';
import { createPetActionOrchestrationWorkflowViewModel, type PetActionWorkflowActionGroup, type PetActionWorkflowChain } from './pet-action-orchestration-workflow-view-model';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';

export function createActionWorkflowPreviewData(
	suite: PetSuite = DEFAULT_SYSTEM_SUITE_TEMPLATE.createWorkingSuite(),
	installedAssetRegistry: InstalledAssetRegistry = {},
	performanceProfile?: PetPerformanceProfile,
) {
	const appearanceSources = resolveSuiteAppearanceSources({
		appearanceRefs: suite.appearanceRefs,
		appearanceSources: suite.appearanceSources,
		installedAssetRegistry,
	});
	if (suite.clips && !suite.appearanceRefs.idle && !appearanceSources.idle) {
		const idle = resolveSuiteAvatarIdleSource(suite, installedAssetRegistry);
		if (idle) appearanceSources.idle = idle.src;
	}
	const actionGroups = resolveActionGroupAssetSources(suite.actionGroups ?? [], installedAssetRegistry);
	const createdActionGroups = resolveActionGroupAssetSources(suite.createdActionGroups, installedAssetRegistry);
	const actionGroupMaterialPools = resolveActionGroupMaterialPoolSources(
		suite.actionGroupMaterialPools ?? [],
		installedAssetRegistry,
	);
	const triggerBindings = sanitizePetTriggerBindings(suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS);
	const inputs = {
		...suite,
		suiteId: suite.id,
		installedAssetRegistry,
		actionGroups,
		createdActionGroups,
		appearanceSources,
		actionGroupMaterialPools,
		triggerBindings,
	};
	const model = createDesktopPetActionEditorModel({
		...inputs,
		actionGroupSettings: suite.actionEditorActionGroupSettings,
	});
	return {
		performanceProfile,
		idleMotionStyle: suite.idleMotionStyle,
		schedulerConfig: { ...(suite.schedulerConfig ?? DEFAULT_PET_SCHEDULER_CONFIG) },
		appearance: applySavedAppearanceSources(createDefaultPetAppearanceConfig(DEFAULT_BUNDLED_PET_ASSET_SOURCES), appearanceSources),
		projection: createPetRuntimeProjection(inputs),
		viewModel: createPetActionOrchestrationWorkflowViewModel({
			suiteName: suite.name,
			model,
			triggerBindings,
			actionRoutes: suite.actionRoutes,
			speechPose: suite.speechPose,
		}),
	};
}

/** A material trial pins the exact candidate within the draft's compiled group.
 * It never enters the canvas route queue or the desktop scheduler. */
export function mountActionMaterialPreview(
	host: HTMLElement,
	data: ReturnType<typeof createActionWorkflowPreviewData>,
	target: { actionGroupId: string; materialId: string; clipId?: string },
	onPlaybackEvent: (event: PetRuntimePlaybackEvent) => void,
	onError: (message: string) => void,
) {
	const session = createActionPreviewSession({
		host,
		appearance: data.appearance,
		projection: data.projection,
		performanceProfile: data.performanceProfile,
		idleMotionStyle: data.idleMotionStyle,
		label: `${data.viewModel.suiteName}素材试演`,
		onPlaybackEvent,
		onStateChange(next) {
			if (next.phase === 'error') onError(next.message ?? '素材试演失败');
		},
	});
	return {
		play(presentation: 'clip' | 'static') {
			session.play({
				id: JSON.stringify([target.actionGroupId, target.materialId, presentation, target.clipId]),
				actionGroupId: target.actionGroupId,
				materialId: target.materialId,
				presentation,
				...(presentation === 'clip' ? { clipId: target.clipId, playbackMode: 'once' } : {}),
				loopHold: 'group-duration',
			});
		},
		replay: session.replay,
		stop: session.stop,
		destroy: session.destroy,
	};
}

export type WorkflowPreviewPhase = 'idle' | 'trigger' | 'action' | 'hold' | 'fallback' | 'error';

export interface WorkflowPreviewState {
	phase: WorkflowPreviewPhase;
	chain: PetActionWorkflowChain | null;
	lastChain: PetActionWorkflowChain | null;
	message: string | null;
}

export const WORKFLOW_PREVIEW_PHASE_LABELS: Record<WorkflowPreviewPhase, string> = {
	idle: '静息', trigger: '翻牌入场', action: '动作执行', hold: '姿态保持', fallback: '回到静息', error: '试演失败',
};

interface WorkflowPreviewRequest extends ActionPreviewRequest {
	chain: PetActionWorkflowChain;
}

export function mountActionWorkflowPreview(
	host: HTMLElement,
	data: ReturnType<typeof createActionWorkflowPreviewData>,
	onChange: (state: WorkflowPreviewState) => void,
) {
	const session = createActionPreviewSession<WorkflowPreviewRequest>({
		host,
		appearance: data.appearance,
		projection: data.projection,
		performanceProfile: data.performanceProfile,
		idleMotionStyle: data.idleMotionStyle,
		label: `${data.viewModel.suiteName}试演`,
		isRequestPlayable: (request) => request.chain.trigger.bound || Boolean(request.chain.previewOnly),
		messages: {
			unavailable: '该线路没有可用动作素材',
			dispatchRejected: '该动作暂时无法试演',
			dispatchFailed: '动作试演失败',
			imageError: '素材加载失败',
		},
		onStateChange: (next) => {
			onChange({
				phase: next.phase,
				chain: next.request?.chain ?? null,
				lastChain: next.lastRequest?.chain ?? null,
				message: next.message,
			});
		},
	});
	const playChain = (chain: PetActionWorkflowChain): void => {
		const group = data.projection.actionGroups.find((candidate) => candidate.id === chain.action.id);
		session.play({
			id: chain.id,
			actionGroupId: chain.action.id,
			playbackMode: group?.summary.previewRuntimePlaybackType ?? 'once',
			// The blueprint is an authoring view of the runtime, so a looping
			// action still has to land back on the hub: keep the runtime's loop
			// motion but let the action group hold end it, like a real trigger.
			loopHold: 'group-duration',
			chain,
		});
	};
	return {
		play: playChain,
		stop() { session.stop(); },
		playAction(action: PetActionWorkflowActionGroup) {
			playChain({
				id: `preview-action-${action.id}`,
				previewOnly: true,
				trigger: { id: 'manual-preview', name: '动作试演', source: '手动', bound: false },
				action,
				fallback: action.fallback,
			});
		},
		replay() { session.replay(); },
		destroy() { session.destroy(); },
	};
}
