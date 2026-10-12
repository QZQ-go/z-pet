import { createDefaultPetAppearanceConfig } from '../asset-store/pet-appearance';
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from '../asset-store/pet-bundled-assets';
import { createPetRuntimeProjection } from '../pet-app/runtime-projection';
import { createActionPreviewSession, type ActionPreviewRequest } from '../runtime/action-preview-session';
import type { PetPerformanceProfile } from '../runtime/pet-performance-profile';
import { applySavedAppearanceSources } from '../state/pet-appearance-preferences';
import { DEFAULT_SYSTEM_SUITE_TEMPLATE } from '../state/pet-system-suite-template';
import { DEFAULT_PET_TRIGGER_BINDINGS, sanitizePetTriggerBindings } from '../state/pet-trigger-bindings';
import { projectPetTriggerBindingsFromActionRoutes, sanitizePetActionRoutesV1 } from '../suite/pet-action-routes';
import type { PetSuite } from '../state/pet-preferences-types';
import { createDesktopPetActionEditorModel } from '../suite/pet-action-editor-model';
import {
	resolveActionGroupAssetSources,
	resolveActionGroupMaterialPoolSources,
	resolveSuiteAppearanceSources,
} from '../suite/pet-suite-asset-resolver';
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
	const actionGroups = resolveActionGroupAssetSources(suite.actionGroups ?? [], installedAssetRegistry);
	const createdActionGroups = resolveActionGroupAssetSources(suite.createdActionGroups, installedAssetRegistry);
	const actionGroupMaterialPools = resolveActionGroupMaterialPoolSources(
		suite.actionGroupMaterialPools ?? [],
		installedAssetRegistry,
	);
	const storedActionRoutes = sanitizePetActionRoutesV1(suite.actionRoutes);
	const triggerBindings = storedActionRoutes
		? projectPetTriggerBindingsFromActionRoutes(
			storedActionRoutes,
			sanitizePetTriggerBindings(suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS),
		)
		: sanitizePetTriggerBindings(suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS);
	const inputs = {
		...suite,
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
		appearance: applySavedAppearanceSources(createDefaultPetAppearanceConfig(DEFAULT_BUNDLED_PET_ASSET_SOURCES), appearanceSources),
		projection: createPetRuntimeProjection(inputs),
		viewModel: createPetActionOrchestrationWorkflowViewModel({
			suiteName: suite.name,
			model,
			triggerBindings,
			...(storedActionRoutes ? { actionRoutes: storedActionRoutes } : {}),
		}),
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
