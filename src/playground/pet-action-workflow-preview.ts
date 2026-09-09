import { createDefaultPetAppearanceConfig } from '../asset-store/pet-appearance';
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from '../asset-store/pet-bundled-assets';
import { createPetImageManager } from '../asset-store/pet-image-manager';
import { PET_STAGE_BASE_HEIGHT_PX, PET_STAGE_BASE_WIDTH_PX } from '../pet-app/layout';
import { createPetRuntimeProjection } from '../pet-app/runtime-projection';
import { createPetRuntime } from '../runtime/pet-runtime';
import type { PetRuntimeAnimationProjection } from '../runtime/pet-runtime-contract';
import { createPetState } from '../runtime/pet-state';
import { renderPetSubjectStage } from '../runtime/pet-stage';
import { resolvePetStageViewportLayout } from '../runtime/pet-stage-viewport';
import { applySavedAppearanceSources } from '../state/pet-appearance-preferences';
import { DEFAULT_SYSTEM_SUITE_TEMPLATE } from '../state/pet-system-suite-template';
import { DEFAULT_PET_TRIGGER_BINDINGS, sanitizePetTriggerBindings } from '../state/pet-trigger-bindings';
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
	const triggerBindings = sanitizePetTriggerBindings(suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS);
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
		appearance: applySavedAppearanceSources(createDefaultPetAppearanceConfig(DEFAULT_BUNDLED_PET_ASSET_SOURCES), appearanceSources),
		projection: createPetRuntimeProjection(inputs),
		viewModel: createPetActionOrchestrationWorkflowViewModel({ suiteName: suite.name, model, triggerBindings }),
	};
}

export type WorkflowPreviewPhase = 'idle' | 'trigger' | 'action' | 'hold' | 'fallback' | 'error';

export interface WorkflowPreviewState {
	phase: WorkflowPreviewPhase;
	paused: boolean;
	chain: PetActionWorkflowChain | null;
	lastChain: PetActionWorkflowChain | null;
	message: string | null;
}

export const WORKFLOW_PREVIEW_PHASE_LABELS: Record<WorkflowPreviewPhase, string> = {
	idle: '静息', trigger: '翻牌入场', action: '动作执行', hold: '姿态保持', fallback: '回到静息', error: '试演失败',
};

export function mountActionWorkflowPreview(
	host: HTMLElement,
	data: ReturnType<typeof createActionWorkflowPreviewData>,
	onChange: (state: WorkflowPreviewState) => void,
) {
	const imageManager = createPetImageManager({ appearance: data.appearance });
	const idleSrc = imageManager.resolveSnapshot('idle').src;
	host.innerHTML = renderPetSubjectStage({
		visualSnapshot: { mode: 'idle', frontAssetSrc: idleSrc, backAssetSrc: idleSrc },
		label: `${data.viewModel.suiteName}试演`,
	});
	const stage = host.querySelector<HTMLElement>('.pet-stage')!;
	const card = host.querySelector<HTMLElement>('.pet-card')!;
	let state: WorkflowPreviewState = { phase: 'idle', paused: false, chain: null, lastChain: null, message: null };
	let currentProjection: PetRuntimeAnimationProjection | null = null;
	let pendingChain: PetActionWorkflowChain | null = null;
	let transitionPending = false;
	let mounted = false;
	let disposed = false;
	let requestGeneration = 0;

	const emit = (): void => { if (!disposed) onChange({ ...state }); };
	const settle = (): void => {
		if (!mounted || disposed || state.phase === 'error') return;
		if (currentProjection?.visualSlot === 'idle') {
				state = { ...state, phase: 'idle', paused: false, chain: null };
			emit();
			const next = pendingChain;
			pendingChain = null;
			if (next) start(next);
		} else if (state.chain) {
			state = { ...state, phase: currentProjection?.actionId ? 'action' : 'hold' };
			emit();
		}
	};

	const runtime = createPetRuntime({
		stage, card,
		frontFace: host.querySelector<HTMLElement>('.pet-card__face--front')!,
		backFace: host.querySelector<HTMLElement>('.pet-card__face--back')!,
		state: createPetState(),
		imageManager,
		controlSurface: {
			hasActivePointerGesture: () => false, isContextMenuOpen: () => false,
			isResizeEditing: () => false, consumeSuppressedClick: () => false,
			syncPointerProtection: () => {},
		},
		hitTester: { isInteractiveAt: async () => false },
		windowController: {
			setInteractive: async () => {}, getCursorPosition: async () => null,
			getWindowOuterPosition: async () => null, getScaleFactor: async () => 1,
		},
		...data.projection,
		freeActivityActionGroups: [],
		triggerBindings: { ...data.projection.triggerBindings, 'scheduler.free-activity': null },
		enableCardClickFeedback: false,
		onAnimationProjectionChanged(projection) {
			currentProjection = projection;
			if (!mounted || disposed || state.phase === 'error') return;
			if (projection.transition === 'flip') {
				transitionPending = true;
				state = { ...state, phase: projection.visualSlot === 'idle' ? 'fallback' : 'trigger' };
				emit();
			} else if (!transitionPending) {
				settle();
			}
		},
		onVisualTransitionComplete() {
			transitionPending = false;
			settle();
		},
	});
	mounted = true;
	runtime.attach();

	function fail(message: string): void {
		pendingChain = null;
		requestGeneration += 1;
		state = { ...state, phase: 'error', paused: false, chain: null, message };
		void runtime.dispatch({ type: currentProjection?.visualSlot === 'working' ? 'toggle-working' : 'interrupt-rest-cycle' });
		emit();
	}

	function start(chain: PetActionWorkflowChain): void {
		const group = data.projection.actionGroups.find((candidate) => candidate.id === chain.action.id);
		if ((!chain.trigger.bound && !chain.previewOnly) || !group || chain.action.enabledCount === 0) {
			fail('该线路没有可用动作素材');
			return;
		}
		const generation = ++requestGeneration;
		void runtime.dispatch({
			type: 'update-selected-applied-actions',
			selectedAppliedActionIds: { [group.slot]: group.summary.runtimeSelectedAppliedActionId },
		});
		state = { phase: 'trigger', paused: false, chain, lastChain: chain, message: null };
		emit();
		if (group.slot === 'idle') {
			state = { ...state, phase: 'idle', chain: null };
			emit();
			return;
		}
		void runtime.dispatch(group.slot === 'working'
			? { type: 'toggle-working' }
			: { type: 'play-action-group', actionToken: group.slot, actionGroupId: group.id })
			.then((result) => {
				if (disposed || generation !== requestGeneration) return;
				if (result.status !== 'accepted') fail('该动作暂时无法试演');
			}).catch(() => {
				if (!disposed && generation === requestGeneration) fail('动作试演失败');
			});
	}

	function stop(): void {
		if (state.paused) void runtime.dispatch({ type: 'set-preview-paused', paused: false });
		pendingChain = null;
		requestGeneration += 1;
		if (currentProjection?.visualSlot !== 'idle') {
			void runtime.dispatch({ type: currentProjection?.visualSlot === 'working' ? 'toggle-working' : 'interrupt-rest-cycle' });
		} else if (!transitionPending) {
				state = { ...state, phase: 'idle', paused: false, chain: null, message: null };
			emit();
		}
	}

	function togglePause(): void {
		if (!state.chain || state.phase === 'error' || state.phase === 'idle') return;
		const paused = !state.paused;
		state = { ...state, paused };
		void runtime.dispatch({ type: 'set-preview-paused', paused });
		emit();
	}

	function play(chain: PetActionWorkflowChain): void {
		if (disposed) return;
		if (state.phase === 'error') state = { ...state, phase: 'idle', message: null };
		if (transitionPending || currentProjection?.visualSlot !== 'idle') {
			stop();
			pendingChain = chain;
		} else {
			start(chain);
		}
	}

	function fit(): void {
		const rect = host.getBoundingClientRect();
		if (!rect.width || !rect.height) return;
		const layout = resolvePetStageViewportLayout({
			viewportWidth: rect.width, viewportHeight: rect.height,
			subjectBaseWidth: PET_STAGE_BASE_WIDTH_PX, subjectBaseHeight: PET_STAGE_BASE_HEIGHT_PX,
			visualBounds: { left: 0, top: 0, right: 1, bottom: 1 },
			minScale: 0.1, maxScale: 1.2, minScalePolicy: 'prefer-contain',
			fitMode: 'contain', anchor: 'bottom-center',
			reservedInsets: { left: 24, right: 24, top: 20, bottom: 16 },
		});
		stage.style.setProperty('--pet-scale', String(layout.scale));
		stage.style.setProperty('--pet-subject-frame-width', `${layout.subjectFrameWidth}px`);
		stage.style.setProperty('--pet-subject-frame-height', `${layout.subjectFrameHeight}px`);
		stage.style.left = `${layout.offsetX}px`;
		stage.style.top = `${layout.offsetY}px`;
	}

	function onVisibilityChange(): void {
		const visible = document.visibilityState !== 'hidden';
		if (!visible) stop();
		runtime.setRenderingActive(visible);
	}
	const onImageError = (): void => { if (!disposed) fail('素材加载失败'); };
	const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
	resizeObserver?.observe(host);
	window.addEventListener('resize', fit);
	document.addEventListener('visibilitychange', onVisibilityChange);
	host.addEventListener('error', onImageError, true);
	fit();
	emit();

	return {
			play, stop, togglePause,
		playAction(action: PetActionWorkflowActionGroup) {
			play({
				id: `preview-action-${action.id}`,
				previewOnly: true,
				trigger: { id: 'manual-preview', name: '动作试演', source: '手动', bound: false },
				action,
				fallback: action.fallback,
			});
		},
		replay() { if (state.lastChain) play(state.lastChain); },
		destroy() {
			disposed = true;
			requestGeneration += 1;
			pendingChain = null;
			resizeObserver?.disconnect();
			window.removeEventListener('resize', fit);
			document.removeEventListener('visibilitychange', onVisibilityChange);
			host.removeEventListener('error', onImageError, true);
			runtime.detach();
			host.replaceChildren();
		},
	};
}
