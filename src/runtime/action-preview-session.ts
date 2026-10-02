import type { PetAppearanceConfig } from '../asset-store/pet-appearance';
import { createPetImageManager } from '../asset-store/pet-image-manager';
import { PET_STAGE_BASE_HEIGHT_PX, PET_STAGE_BASE_WIDTH_PX } from '../pet-app/layout';
import type { PetRuntimeProjection } from '../pet-app/runtime-projection';
import type { PetActionEditorActionGroup } from '../suite/pet-action-editor-model';
import { createPetRuntime } from './pet-runtime';
import type { PetRuntimeAnimationProjection } from './pet-runtime-contract';
import { createPetState, isTemporaryMode } from './pet-state';
import { renderPetSubjectStage } from './pet-stage';
import { resolvePetStageViewportLayout } from './pet-stage-viewport';

/**
 * Loop previews must outlive the projected action group's hold window: the
 * runtime auto-returns temporary visual slots once `editable.durationMs`
 * elapses. The session swaps in a preview-only copy with an extended hold and
 * restores the projected groups on stop, failure, replay and destroy, so the
 * override never leaks into the host projection or persisted suite state.
 * The value stays far below the 2^31-1 `setTimeout` ceiling.
 */
const ACTION_PREVIEW_LOOP_HOLD_MS = 86_400_000;

export type ActionPreviewPlaybackMode = 'once' | 'loop';

export type ActionPreviewPhase = 'idle' | 'trigger' | 'action' | 'hold' | 'fallback' | 'error';

export interface ActionPreviewRequest {
	/** Host identity of the playback request; `replay()` repeats the last accepted one. */
	id: string;
	/** Runtime action group to perform (`PetRuntimeProjection.actionGroups[].id`). */
	actionGroupId: string;
	/**
	 * Playback semantics handed to the runtime preview override. `once` leaves
	 * completion to the runtime motion lifecycle plus the action group hold;
	 * `loop` keeps the applied action playing until an explicit `stop()`, a
	 * hidden page or `destroy()`. Defaults to `once`.
	 */
	playbackMode?: ActionPreviewPlaybackMode;
}

export interface ActionPreviewSessionState<TRequest extends ActionPreviewRequest = ActionPreviewRequest> {
	phase: ActionPreviewPhase;
	request: TRequest | null;
	lastRequest: TRequest | null;
	message: string | null;
}

export interface ActionPreviewSessionMessages {
	unavailable: string;
	dispatchRejected: string;
	dispatchFailed: string;
	imageError: string;
}

export interface ActionPreviewSessionOptions<TRequest extends ActionPreviewRequest = ActionPreviewRequest> {
	host: HTMLElement;
	appearance: PetAppearanceConfig;
	projection: PetRuntimeProjection;
	label?: string;
	/**
	 * Host gate evaluated before the runtime play command. Return false to fail
	 * with `messages.unavailable`, e.g. for routes that are neither bound to a
	 * trigger nor explicitly marked as preview-only by the host.
	 */
	isRequestPlayable?: (request: TRequest, actionGroup: PetActionEditorActionGroup) => boolean;
	/**
	 * Preview-only action group override and the extension seam for example
	 * material / template previews (动作模板展览页 Phase B): hosts may substitute
	 * an in-memory group while the current suite has no configured material.
	 * The replacement is dispatched to the isolated runtime only and restored on
	 * stop, failure, replay and destroy; it never writes the host projection,
	 * preferences or suite state.
	 */
	resolveActionGroup?: (request: TRequest, actionGroup: PetActionEditorActionGroup) => PetActionEditorActionGroup | undefined;
	messages?: Partial<ActionPreviewSessionMessages>;
	onStateChange?: (state: ActionPreviewSessionState<TRequest>) => void;
}

export interface ActionPreviewSession<TRequest extends ActionPreviewRequest = ActionPreviewRequest> {
	play(request: TRequest): void;
	stop(): void;
	replay(): void;
	destroy(): void;
	getState(): ActionPreviewSessionState<TRequest>;
}

const DEFAULT_ACTION_PREVIEW_MESSAGES: ActionPreviewSessionMessages = {
	unavailable: '该动作暂无可用素材，无法试演',
	dispatchRejected: '该动作暂时无法试演',
	dispatchFailed: '动作试演失败',
	imageError: '素材加载失败',
};

export function createActionPreviewSession<TRequest extends ActionPreviewRequest = ActionPreviewRequest>({
	host,
	appearance,
	projection,
	label,
	isRequestPlayable: requestGate,
	resolveActionGroup,
	messages: messageOverrides,
	onStateChange,
}: ActionPreviewSessionOptions<TRequest>): ActionPreviewSession<TRequest> {
	const messages: ActionPreviewSessionMessages = { ...DEFAULT_ACTION_PREVIEW_MESSAGES, ...messageOverrides };
	const isRequestPlayable = requestGate ?? (() => true);
	const imageManager = createPetImageManager({ appearance });
	const idleSrc = imageManager.resolveSnapshot('idle').src;
	host.innerHTML = renderPetSubjectStage({
		visualSnapshot: { mode: 'idle', frontAssetSrc: idleSrc, backAssetSrc: idleSrc },
		label,
	});
	const stage = host.querySelector<HTMLElement>('.pet-stage')!;
	const card = host.querySelector<HTMLElement>('.pet-card')!;
	let state: ActionPreviewSessionState<TRequest> = { phase: 'idle', request: null, lastRequest: null, message: null };
	let currentProjection: PetRuntimeAnimationProjection | null = null;
	let pendingRequest: TRequest | null = null;
	let transitionPending = false;
	let mounted = false;
	let disposed = false;
	let requestGeneration = 0;
	let previewActionGroupsOverridden = false;

	const emit = (): void => { if (!disposed) onStateChange?.({ ...state }); };
	const settle = (): void => {
		if (!mounted || disposed || state.phase === 'error') return;
		if (currentProjection?.visualSlot === 'idle') {
			state = { ...state, phase: 'idle', request: null };
			emit();
			const next = pendingRequest;
			pendingRequest = null;
			if (next) start(next);
		} else if (state.request) {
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
		...projection,
		freeActivityActionGroups: [],
		triggerBindings: { ...projection.triggerBindings, 'scheduler.free-activity': null },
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

	function applyPreviewActionGroups(group: PetActionEditorActionGroup): void {
		previewActionGroupsOverridden = true;
		void runtime.dispatch({
			type: 'update-action-groups',
			actionGroups: projection.actionGroups.map((candidate) => candidate.slot === group.slot ? group : candidate),
		});
	}

	function restorePreviewActionGroups(): void {
		if (!previewActionGroupsOverridden) return;
		previewActionGroupsOverridden = false;
		void runtime.dispatch({ type: 'update-action-groups', actionGroups: projection.actionGroups });
	}

	function fail(message: string): void {
		pendingRequest = null;
		requestGeneration += 1;
		restorePreviewActionGroups();
		state = { ...state, phase: 'error', request: null, message };
		void runtime.dispatch({ type: currentProjection?.visualSlot === 'working' ? 'toggle-working' : 'interrupt-rest-cycle' });
		emit();
	}

	function start(request: TRequest): void {
		const projectedGroup = projection.actionGroups.find((candidate) => candidate.id === request.actionGroupId);
		if (
			!projectedGroup
			|| (projectedGroup.materialPool?.enabledMaterials.length ?? 0) === 0
			|| !isRequestPlayable(request, projectedGroup)
		) {
			fail(messages.unavailable);
			return;
		}
		const playbackMode = request.playbackMode ?? 'once';
		const generation = ++requestGeneration;
		restorePreviewActionGroups();
		const resolvedGroup = resolveActionGroup?.(request, projectedGroup) ?? projectedGroup;
		const group = playbackMode === 'loop' && isTemporaryMode(resolvedGroup.slot)
			? { ...resolvedGroup, editable: { ...resolvedGroup.editable, durationMs: ACTION_PREVIEW_LOOP_HOLD_MS } }
			: resolvedGroup;
		if (group !== projectedGroup) applyPreviewActionGroups(group);
		void runtime.dispatch({
			type: 'update-selected-applied-actions',
			selectedAppliedActionIds: { [group.slot]: group.summary.runtimeSelectedAppliedActionId },
		});
		state = { phase: 'trigger', request, lastRequest: request, message: null };
		emit();
		if (group.slot === 'idle') {
			state = { ...state, phase: 'idle', request: null };
			emit();
			return;
		}
		void runtime.dispatch(group.slot === 'working'
			? { type: 'toggle-working' }
			: { type: 'play-action-group', actionToken: group.slot, actionGroupId: group.id, previewPlaybackMode: playbackMode })
			.then((result) => {
				if (disposed || generation !== requestGeneration) return;
				if (result.status !== 'accepted') fail(messages.dispatchRejected);
			}).catch(() => {
				if (!disposed && generation === requestGeneration) fail(messages.dispatchFailed);
			});
	}

	function stop(): void {
		pendingRequest = null;
		requestGeneration += 1;
		restorePreviewActionGroups();
		if (currentProjection?.visualSlot !== 'idle') {
			void runtime.dispatch({ type: currentProjection?.visualSlot === 'working' ? 'toggle-working' : 'interrupt-rest-cycle' });
		} else if (!transitionPending) {
			state = { ...state, phase: 'idle', request: null, message: null };
			emit();
		}
	}

	function play(request: TRequest): void {
		if (disposed) return;
		if (state.phase === 'error') state = { ...state, phase: 'idle', message: null };
		if (transitionPending || currentProjection?.visualSlot !== 'idle') {
			stop();
			pendingRequest = request;
		} else {
			start(request);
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
	const onImageError = (): void => { if (!disposed) fail(messages.imageError); };
	const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
	resizeObserver?.observe(host);
	window.addEventListener('resize', fit);
	document.addEventListener('visibilitychange', onVisibilityChange);
	host.addEventListener('error', onImageError, true);
	fit();
	emit();

	return {
		play, stop,
		replay() { if (state.lastRequest) play(state.lastRequest); },
		destroy() {
			disposed = true;
			requestGeneration += 1;
			pendingRequest = null;
			restorePreviewActionGroups();
			resizeObserver?.disconnect();
			window.removeEventListener('resize', fit);
			document.removeEventListener('visibilitychange', onVisibilityChange);
			host.removeEventListener('error', onImageError, true);
			runtime.detach();
			host.replaceChildren();
		},
		getState() { return { ...state }; },
	};
}
