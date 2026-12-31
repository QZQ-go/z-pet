import { loadPetVisualGeometry } from '../asset-store/pet-geometry';
import { PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD } from '../asset-store/pet-asset-geometry';
import { applyPetVisualTransform, resolvePetVisualScale } from '../asset-store/pet-visual-scaling';
import type { PetAppearanceConfig } from '../asset-store/pet-appearance';
import { createPetImageManager } from '../asset-store/pet-image-manager';
import { PET_STAGE_BASE_HEIGHT_PX, PET_STAGE_BASE_WIDTH_PX } from './pet-runtime-contract';
import type { PetRuntimeProjection } from './pet-runtime-projection';
import type { PetRuntimeActionGroup } from './pet-runtime-contract';
import { createPetRuntime } from './pet-runtime';
import type { PetPerformanceProfile } from './pet-performance-profile';
import type { PetIdleMotionStyle } from './pet-idle-motion-style';
import {
	PET_PRESENCE_HEARTBEAT_INTERVAL_MS,
	type PetRuntimeActionGroupMode,
	type PetRuntimePlaybackEvent,
	type PetRuntimeAnimationProjection,
} from './pet-runtime-contract';
import { createPetState, isTemporaryMode } from './pet-state';
import { renderPetSubjectStage } from './pet-stage';
import { resolvePetStageViewportLayout } from './pet-stage-viewport';

export type ActionPreviewPlaybackMode = 'once' | 'loop';

export type ActionPreviewPhase = 'idle' | 'trigger' | 'action' | 'hold' | 'fallback' | 'error';

export interface ActionPreviewRequest {
	/** Host identity of the playback request; `replay()` repeats the last accepted one. */
	id: string;
	/** Runtime action group to perform (`PetRuntimeProjection.actionGroups[].id`). */
	actionGroupId: string;
	/** Pin the resolved group's material. Null and omission preserve ordinary selection. */
	materialId?: string | null;
	/** A requested clip must still belong to the pinned material. */
	clipId?: string;
	presentation?: 'clip' | 'static';
	/**
	 * Playback semantics handed to the runtime preview override. `once` leaves
	 * completion to the runtime motion lifecycle plus the action group hold;
	 * `loop` keeps the applied action looping. Loops ride the runtime
	 * presence-lease channel (see `beginLoopPresence`), so the projected action
	 * group hold and the host projection stay untouched. Defaults to the
	 * resolved group's runtime playback type.
	 */
	playbackMode?: ActionPreviewPlaybackMode;
	/**
	 * How a `loop` request leaves the action once it is running. `until-stop`
	 * (default) renews the runtime presence lease until an explicit `stop()`, a
	 * hidden page or `destroy()`. `group-duration` skips the lease so the
	 * runtime's own temporary-mode return fires at the resolved action group
	 * hold — the same fallback a real click-feedback trigger takes — which keeps
	 * authoring previews from landing on an action node that plays forever.
	 */
	loopHold?: 'until-stop' | 'group-duration';
	/** Start a clip trial at this decoded millisecond. Replay keeps the same origin. */
	startAtMs?: number;
}

export interface ActionPreviewSessionState<TRequest extends ActionPreviewRequest = ActionPreviewRequest> {
	phase: ActionPreviewPhase;
	request: TRequest | null;
	lastRequest: TRequest | null;
	message: string | null;
}

export interface ActionPreviewSessionMessages {
	unavailable: string;
	materialUnavailable: string;
	idleUnavailable: string;
	dispatchRejected: string;
	dispatchFailed: string;
	imageError: string;
}

export interface ActionPreviewSessionOptions<TRequest extends ActionPreviewRequest = ActionPreviewRequest> {
	host: HTMLElement;
	appearance: PetAppearanceConfig;
	projection: PetRuntimeProjection;
	performanceProfile?: PetPerformanceProfile;
	idleMotionStyle?: PetIdleMotionStyle;
	label?: string;
	/**
	 * Host gate evaluated before the runtime play command. Return false to fail
	 * with `messages.unavailable`, e.g. for routes that are neither bound to a
	 * trigger nor explicitly marked as preview-only by the host.
	 */
	isRequestPlayable?: (request: TRequest, actionGroup: PetRuntimeActionGroup) => boolean;
	/**
	 * Preview-only action group override and the extension seam for example
	 * material / template previews (动作模板展览页 Phase B): hosts may substitute
	 * an in-memory group while the current suite has no configured material.
	 * The replacement is dispatched to the isolated runtime only and restored on
	 * idle fallback, stop, failure, replay and destroy; it never writes the host projection,
	 * preferences or suite state.
	 */
	resolveActionGroup?: (request: TRequest, actionGroup: PetRuntimeActionGroup) => PetRuntimeActionGroup | undefined;
	messages?: Partial<ActionPreviewSessionMessages>;
	onPlaybackEvent?: (event: PetRuntimePlaybackEvent) => void;
	onStateChange?: (state: ActionPreviewSessionState<TRequest>) => void;
}

export interface ActionPreviewSession<TRequest extends ActionPreviewRequest = ActionPreviewRequest> {
	play(request: TRequest): void;
	stop(): void;
	replay(): void;
	/** Seek pauses playback and pins the decoded frame until resumed. */
	seek(atMs: number): void;
	pause(): void;
	resume(): void;
	isPaused(): boolean;
	/** Update the isolated preview appearance without changing host state. */
	updateAppearance(appearance: PetAppearanceConfig): void;
	setIdleMotionStyle(style: PetIdleMotionStyle | undefined): void;
	destroy(): void;
	getState(): ActionPreviewSessionState<TRequest>;
}

const DEFAULT_ACTION_PREVIEW_MESSAGES: ActionPreviewSessionMessages = {
	unavailable: '该动作暂无可用素材，无法试演',
	materialUnavailable: '指定的动作素材不可用，无法试演',
	idleUnavailable: '待机模板暂不支持试演',
	dispatchRejected: '该动作暂时无法试演',
	dispatchFailed: '动作试演失败',
	imageError: '素材加载失败',
};

/**
 * Host-level loop state. Loop previews hold the runtime action group open
 * through the contract's presence lease: `play-action-group` carries a
 * session-owned `presenceLeaseId` next to `previewPlaybackMode: 'loop'`, and
 * the heartbeat renews that lease at the documented cadence so the runtime's
 * own lease timer — never a falsified action-group duration — decides how
 * long the loop survives. An explicit `stop()` releases the lease with
 * `stop-action-group`; if renewals ever stop, the runtime's lease timeout
 * returns the pet to idle on its own.
 *
 * Requests carrying `loopHold: 'group-duration'` deliberately skip this
 * channel, so the runtime applies its normal temporary-mode return at the
 * projected action group hold instead.
 */
interface ActiveLoopPresence {
	actionToken: PetRuntimeActionGroupMode;
	actionGroupId: string;
	presenceLeaseId: string;
	generation: number;
}

export function createActionPreviewSession<TRequest extends ActionPreviewRequest = ActionPreviewRequest>({
	host,
	appearance,
	projection,
	performanceProfile,
	idleMotionStyle,
	label,
	isRequestPlayable: requestGate,
	resolveActionGroup,
	messages: messageOverrides,
	onPlaybackEvent,
	onStateChange,
}: ActionPreviewSessionOptions<TRequest>): ActionPreviewSession<TRequest> {
	const messages: ActionPreviewSessionMessages = { ...DEFAULT_ACTION_PREVIEW_MESSAGES, ...messageOverrides };
	const isRequestPlayable = requestGate ?? (() => true);
	const imageManager = createPetImageManager({ appearance });
	// Keep authoring previews responsive to their host's in-memory projection
	// edits while dispatching only the compiled runtime DTO into the isolated
	// runtime.
	const previewActionGroups: PetRuntimeActionGroup[] = projection.actionGroups.flatMap((group): PetRuntimeActionGroup[] => {
		const compiled = projection.runtimeActionGroups.find((candidate) => candidate.id === group.id);
		return compiled ? [{ ...compiled, ...group }] : [];
	});
	const previewFreeActivityActionGroups = previewActionGroups.filter(
		(group) => group.summary.stateGroupId === 'free-activity',
	);
	const idleSrc = imageManager.resolveSnapshot('idle').src;
	host.innerHTML = renderPetSubjectStage({
		visualSnapshot: { mode: 'idle', frontAssetSrc: idleSrc, backAssetSrc: idleSrc },
		label,
	});
	const stage = host.querySelector<HTMLElement>('.pet-stage')!;
	const card = host.querySelector<HTMLElement>('.pet-card')!;
	let state: ActionPreviewSessionState<TRequest> = { phase: 'idle', request: null, lastRequest: null, message: null };
	let currentProjection: PetRuntimeAnimationProjection | null = null;
	let pendingRequest: { request: TRequest; prepared?: PetRuntimeActionGroup } | null = null;
	let transitionPending = false;
	let clipPhase: 'preparing' | 'visible' | undefined;
	let paused = false;
	let pendingSeek: number | undefined;
	let mounted = false;
	let disposed = false;
	let requestGeneration = 0;
	let previewActionGroupsOverridden = false;
	let activeLoopPresence: ActiveLoopPresence | null = null;
	let loopHeartbeatId: number | null = null;

	function stopLoopPresence(): void {
		if (loopHeartbeatId !== null) {
			window.clearInterval(loopHeartbeatId);
			loopHeartbeatId = null;
		}
		activeLoopPresence = null;
	}

	function beginLoopPresence(
		actionToken: PetRuntimeActionGroupMode,
		actionGroupId: string,
		generation: number,
	): string {
		stopLoopPresence();
		const presenceLeaseId = `action-preview-loop:${actionGroupId}:${generation}`;
		activeLoopPresence = { actionToken, actionGroupId, presenceLeaseId, generation };
		loopHeartbeatId = window.setInterval(() => {
			const loop = activeLoopPresence;
			if (disposed || !loop || loop.generation !== requestGeneration) {
				stopLoopPresence();
				return;
			}
			void runtime.dispatch({
				type: 'renew-action-group-presence',
				actionToken: loop.actionToken,
				actionGroupId: loop.actionGroupId,
				presenceLeaseId: loop.presenceLeaseId,
			});
		}, PET_PRESENCE_HEARTBEAT_INTERVAL_MS);
		return presenceLeaseId;
	}

	const emit = (): void => { if (!disposed) onStateChange?.({ ...state }); };
	const settle = (): void => {
		if (!mounted || disposed || state.phase === 'error') return;
		if (currentProjection?.visualSlot === 'idle') {
			stopLoopPresence();
			restorePreviewActionGroups();
			state = { ...state, phase: 'idle', request: null };
			emit();
			const next = pendingRequest;
			pendingRequest = null;
			if (next) start(next.request, next.prepared);
		} else if (state.request) {
			state = { ...state, phase: clipPhase === 'preparing' ? 'trigger'
				: clipPhase === 'visible' || currentProjection?.actionId ? 'action' : 'hold' };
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
		actionGroups: previewActionGroups,
		freeActivityActionGroups: previewFreeActivityActionGroups,
		performanceProfile,
		idleMotionStyle,
		templateDefinitions: projection.actionTemplates,
		triggerBindings: { ...projection.triggerBindings, 'scheduler.free-activity': null },
		enableCardClickFeedback: false,
		onPlaybackEvent(event) {
			if (event.type === 'started') {
				clipPhase = event.selection.kind === 'clip-candidate' ? 'preparing' : undefined;
			} else if (event.type === 'visible') {
				clipPhase = event.presentation === 'clip' ? 'visible' : undefined;
				// Scrubbing may begin before the first page has decoded or during
				// the incoming flip. Only the latest target belongs to this request.
				const player = runtime.getPreviewClip();
				if (player && pendingSeek !== undefined && pendingSeek !== event.atMs) {
					player.seek(pendingSeek);
					if (!paused) player.resume();
				} else if (player && paused) player.pause();
				pendingSeek = undefined;
				if (!player) paused = false;
				if (event.reason && state.request?.presentation === 'clip') {
					state = { ...state, message: event.reason === 'idle-mismatch'
						? '静息图已更换，改用代表图' : event.reason === 'restricted'
						? '本机限制动态播放，改用代表图' : '短片资源不可用，改用代表图' };
					// A cached fallback reports visibility once the still timer is armed,
					// after the transition and projection callbacks have already run.
					if (!transitionPending) settle();
				}
			} else if (event.type === 'finished') {
				clipPhase = undefined;
				paused = false;
				pendingSeek = undefined;
				if (event.outcome === 'failed') {
					state = { ...state, phase: 'error', request: null, message: messages.dispatchFailed };
					emit();
				}
			}
			onPlaybackEvent?.(event);
		},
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
			// Static renders report synchronously, before publishing their new
			// projection. Let that projection settle them instead of the old one.
			if (!transitionPending) return;
			transitionPending = false;
			settle();
		},
	});
	mounted = true;
	runtime.attach();

	function applyPreviewActionGroups(group: PetRuntimeActionGroup): void {
		previewActionGroupsOverridden = true;
		const actionGroups = previewActionGroups.map((candidate) => candidate.id === group.id ? group : candidate);
		void runtime.dispatch({
			type: 'update-action-groups',
			actionGroups,
		});
		if (group.summary.stateGroupId === 'free-activity') {
			void runtime.dispatch({
				type: 'update-free-activity-action-groups',
				freeActivityActionGroups: actionGroups.filter((candidate) => candidate.summary.stateGroupId === 'free-activity'),
			});
		}
	}

	function restorePreviewActionGroups(): void {
		if (!previewActionGroupsOverridden) return;
		previewActionGroupsOverridden = false;
		void runtime.dispatch({ type: 'update-action-groups', actionGroups: previewActionGroups });
		void runtime.dispatch({
			type: 'update-free-activity-action-groups',
			freeActivityActionGroups: previewFreeActivityActionGroups,
		});
	}

	function fail(message: string): void {
		pendingRequest = null;
		requestGeneration += 1;
		stopLoopPresence();
		restorePreviewActionGroups();
		state = { ...state, phase: 'error', request: null, message };
		void runtime.dispatch({ type: currentProjection?.visualSlot === 'working' ? 'toggle-working' : 'interrupt-rest-cycle' });
		emit();
	}

	function resolvePreviewGroup(request: TRequest): PetRuntimeActionGroup | string {
		const projectedGroup = previewActionGroups.find((candidate) => candidate.id === request.actionGroupId);
		// The resolver seam may substitute an in-memory group (for example a
		// catalog sample asset) when the projected pool has no material, so
		// material sufficiency is judged on the resolved group.
		let group: PetRuntimeActionGroup;
		try {
			if (!projectedGroup || !isRequestPlayable(request, projectedGroup)) return messages.unavailable;
			group = resolveActionGroup?.(request, projectedGroup) ?? projectedGroup;
		} catch {
			return messages.dispatchFailed;
		}
		if (request.materialId != null) {
			const playable = group.materialPool.enabledMaterials.find((material) =>
				material.id === request.materialId && material.enabled && material.src);
			if (!playable || (request.clipId !== undefined && playable.clipRef?.id !== request.clipId)
				|| (request.presentation === 'clip' && !playable.clipRef?.enabled)) return messages.materialUnavailable;
		} else if (request.presentation === 'clip' || request.clipId !== undefined) {
			return messages.materialUnavailable;
		}
		return group;
	}

	function start(request: TRequest, prepared?: PetRuntimeActionGroup): void {
		const group = prepared ?? resolvePreviewGroup(request);
		if (typeof group === 'string') return fail(group);
		// Idle is a fallback anchor driven by the base idle animation. The
		// orchestrator deliberately has no idle applied action to preview.
		if (group.slot === 'idle') {
			fail(messages.idleUnavailable);
			return;
		}
		const hasPlayableMaterial = group.materialPool.enabledMaterials.some((material) => material.src)
			|| (group.materialPool.usesLegacySingleMaterial && Boolean(group.resolvedVisual?.src));
		if (!hasPlayableMaterial) {
			fail(messages.unavailable);
			return;
		}
		const generation = ++requestGeneration;
		stopLoopPresence();
		restorePreviewActionGroups();
		if (!previewActionGroups.includes(group)) applyPreviewActionGroups(group);
		void runtime.dispatch({
			type: 'update-selected-applied-actions',
			selectedAppliedActionIds: { [group.slot]: group.summary.runtimeSelectedAppliedActionId },
		});
		state = { phase: 'trigger', request, lastRequest: request, message: null };
		emit();
		const slot = group.slot;
		const playbackMode = request.playbackMode ?? group.summary.previewRuntimePlaybackType ?? 'once';
		// Temporary slots auto-return once `editable.durationMs` elapses. A
		// loop keeps its slot open through a presence lease that the heartbeat
		// renews; the projected hold itself is never rewritten. Hosts that ask
		// for a bounded loop omit the lease so that same temporary-mode return
		// ends the preview at the action group hold.
		const pinnedClip = request.presentation !== 'static' && group.materialPool.enabledMaterials.some(
			material => material.id === request.materialId && material.clipRef?.enabled);
		const holdsLoopUntilStop = !pinnedClip && (request.loopHold ?? 'until-stop') === 'until-stop';
		const presenceLeaseId = playbackMode === 'loop' && holdsLoopUntilStop && isTemporaryMode(slot)
			? beginLoopPresence(slot, group.id, generation)
			: undefined;
		// Decode the requested page before revealing this face. A scrub during
		// the outgoing flip takes precedence over the saved replay origin.
		const startAtMs = pendingSeek ?? request.startAtMs;
		void runtime.dispatch({
			type: 'play-action-group',
			actionToken: slot,
			actionGroupId: group.id,
			...(request.materialId != null ? { materialId: request.materialId } : {}),
			...(request.presentation ? { previewPresentation: request.presentation } : {}),
			...(pinnedClip && startAtMs !== undefined ? { previewStartAtMs: startAtMs } : {}),
			...(request.clipId ? { clipId: request.clipId } : {}),
			previewPlaybackMode: playbackMode,
			...(presenceLeaseId !== undefined ? { presenceLeaseId } : {}),
		}).then((result) => {
			if (disposed || generation !== requestGeneration) return;
			if (result.status !== 'accepted') {
				fail(result.reason === 'unavailable-material' ? messages.materialUnavailable : messages.dispatchRejected);
			}
		}).catch(() => {
			if (!disposed && generation === requestGeneration) fail(messages.dispatchFailed);
		});
	}

	function stop(): void {
		pendingRequest = null;
		paused = false;
		pendingSeek = undefined;
		requestGeneration += 1;
		const loop = activeLoopPresence;
		stopLoopPresence();
		const settleStoppedPlayback = (): void => {
			if (currentProjection?.visualSlot !== 'idle') {
				void runtime.dispatch({ type: currentProjection?.visualSlot === 'working' ? 'toggle-working' : 'interrupt-rest-cycle' });
			} else if (!transitionPending) {
				state = { ...state, phase: 'idle', request: null, message: null };
				emit();
			}
		};
		if (loop) {
			// Explicit loop stop: release the leased action group through the
			// runtime's own stop command, then restore any preview override.
			void runtime.dispatch({
				type: 'stop-action-group',
				actionToken: loop.actionToken,
				actionGroupId: loop.actionGroupId,
				presenceLeaseId: loop.presenceLeaseId,
			}).then((result) => {
				if (disposed) return;
				if (result.status !== 'accepted') settleStoppedPlayback();
			}).catch(() => {
				if (!disposed) settleStoppedPlayback();
			});
			restorePreviewActionGroups();
			return;
		}
		restorePreviewActionGroups();
		settleStoppedPlayback();
	}

	function play(request: TRequest): void {
		if (disposed) return;
		if (state.phase === 'error') state = { ...state, phase: 'idle', message: null };
		if (transitionPending || currentProjection?.visualSlot !== 'idle') {
			// Validate a pin before releasing the current preview or its loop lease.
			// Carry a host-provided override through the flip without resolving twice.
			const prepared = request.materialId != null ? resolvePreviewGroup(request) : undefined;
			if (typeof prepared === 'string') {
				state = { ...state, message: prepared };
				emit();
				return;
			}
			stop();
			if (transitionPending || currentProjection?.visualSlot !== 'idle') pendingRequest = { request, prepared };
			else start(request, prepared);
		} else {
			start(request);
		}
	}

	// Clip alignment is relative to the calibrated desktop stage. A preview's
	// default contain box would shift the feet on both sides of an idle clip.
	// Read portrait geometry on load/resize only, never from individual frames.
	function calibrateImage(image: HTMLImageElement) {
		const src = image.getAttribute('src');
		if (!projection.clipSource || !src || !image.complete || !image.naturalWidth) return;
		const idle = imageManager.resolveSnapshot('idle').src;
		const threshold = PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD;
		void Promise.all([loadPetVisualGeometry(idle, threshold), loadPetVisualGeometry(src, threshold)])
			.then(([base, geometry]) => {
				if (!base || !geometry || disposed || image.getAttribute('src') !== src
					|| imageManager.resolveSnapshot('idle').src !== idle) return;
				const {width, height} = card.getBoundingClientRect();
				if (width && height) applyPetVisualTransform(image, geometry, {width, height},
					resolvePetVisualScale(base, {width: PET_STAGE_BASE_WIDTH_PX, height: PET_STAGE_BASE_HEIGHT_PX}));
			});
	}
	function onImageLoad(event: Event) {
		if (event.target instanceof HTMLImageElement) calibrateImage(event.target);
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
		if (projection.clipSource) card.querySelectorAll<HTMLImageElement>('.pet-image').forEach(calibrateImage);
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
	host.addEventListener('load', onImageLoad, true);
	fit();
	emit();

	return {
		play, stop,
		replay() { if (state.lastRequest) play(state.lastRequest); },
		seek(atMs) {
			if (disposed || !Number.isFinite(atMs) || (!clipPhase && !pendingRequest)) return;
			paused = true;
			const player = runtime.getPreviewClip();
			if (player) player.seek(atMs);
			else pendingSeek = atMs;
		},
		pause() {
			if (disposed || (!clipPhase && !pendingRequest)) return;
			paused = true;
			runtime.getPreviewClip()?.pause();
		},
		resume() {
			if (disposed || !paused) return;
			paused = false;
			runtime.getPreviewClip()?.resume();
		},
		isPaused: () => !disposed && paused,
		updateAppearance(nextAppearance: PetAppearanceConfig) {
			if (disposed) return;
			void runtime.dispatch({ type: 'update-appearance', appearance: nextAppearance });
		},
		setIdleMotionStyle(style) {
			if (!disposed) runtime.setIdleMotionStyle(style);
		},
		destroy() {
			disposed = true;
			requestGeneration += 1;
			pendingRequest = null;
			stopLoopPresence();
			restorePreviewActionGroups();
			resizeObserver?.disconnect();
			window.removeEventListener('resize', fit);
			document.removeEventListener('visibilitychange', onVisibilityChange);
			host.removeEventListener('error', onImageError, true);
			host.removeEventListener('load', onImageLoad, true);
			runtime.detach();
			host.replaceChildren();
		},
		getState() { return { ...state }; },
	};
}
