import type { PetActionEditorActionGroup } from '../suite/pet-action-editor-model';
import type { PetAppearanceConfig } from '../asset-store/pet-appearance';
import { resolvePetFeedbackTarget } from './pet-feedback-target';
import type { PetHitTester } from './pet-hit-test';
import { createPetImageManager, type PetResolvedAppearanceSnapshot } from '../asset-store/pet-image-manager';
import { createPetMotionLifecycle } from './pet-motion-lifecycle';
import { createPetOrchestrator, type PetTransitionPlan } from './pet-orchestrator';
import { clampDividerPercent, DEFAULT_DIVIDER_PERCENT } from '../state/pet-preferences';
import {
  DEFAULT_PET_REST_CONFIG,
  PET_FEEDBACK_DURATION_MS,
	type PetRuntimeAvailableActionGroupMode,
	type PetRuntimeClickFeedbackDurationOverrides,
	type PetRuntimeClickFeedbackMode,
	type PetRuntimeCommand,
  type PetRuntimeFreeActivityActionGroups,
  type PetRuntimeRestConfig,
  type PetRuntimeRestDurationOverrides,
  type PetRuntimeRestMode,
  type PetRuntimeTriggerBindings,
  type PetRuntimeTriggerToken,
} from './pet-runtime-contract';
import { createPetRuntimeRenderer } from './pet-runtime-renderer';
import { createPetScheduler, type PetSchedulerRestTargetCandidate } from './pet-scheduler';
import { getPetModeClass, isRestMode, isTemporaryMode, type PetMode, type PetState } from './pet-state';
import type { PetWindowController } from '../shell/pet-window';

interface PetRuntimeControlSurface {
  hasActivePointerGesture(): boolean;
  isContextMenuOpen(): boolean;
  isResizeEditing(): boolean;
  consumeSuppressedClick(): boolean;
  syncPointerProtection(pointer: { x: number; y: number; cursorInsidePet: boolean }): void;
}

interface CreatePetRuntimeOptions {
  stage: HTMLElement;
  card: HTMLElement;
  image?: HTMLImageElement;
  frontFace?: HTMLElement;
  backFace?: HTMLElement;
  controlSurface: PetRuntimeControlSurface;
  hitTester: PetHitTester;
  windowController: Pick<PetWindowController, 'setInteractive' | 'getCursorPosition' | 'getWindowOuterPosition' | 'getScaleFactor'>;
  state: PetState;
  appearance?: PetAppearanceConfig;
  imageManager?: Pick<ReturnType<typeof createPetImageManager>, 'updateAppearance' | 'resolveSnapshot'>;
  restConfig?: PetRuntimeRestConfig;
  restDurationOverrides?: PetRuntimeRestDurationOverrides;
  feedbackDurationOverrides?: PetRuntimeClickFeedbackDurationOverrides;
	selectedAppliedActionIds?: Partial<Record<PetMode, string | null>>;
	triggerBindings?: PetRuntimeTriggerBindings;
	freeActivityActionGroups?: PetActionEditorActionGroup[];
	availableActionGroupModes?: readonly PetRuntimeAvailableActionGroupMode[];
	dividerPercent?: number;
  onModeChanged?: (mode: PetMode) => void;
  random?: () => number;
}

export interface PetRuntime {
  attach(): void;
  dispatch(command: PetRuntimeCommand): Promise<void>;
  syncInteractivityFromCursor(): Promise<void>;
}

export function createPetRuntime({
  stage,
  card,
  image,
  frontFace,
  backFace,
  controlSurface,
  hitTester,
  windowController,
  state: initialState,
  appearance,
  imageManager: providedImageManager,
  restConfig: initialRestConfig = DEFAULT_PET_REST_CONFIG,
  restDurationOverrides: initialRestDurationOverrides = {},
  feedbackDurationOverrides: initialFeedbackDurationOverrides = {},
	selectedAppliedActionIds: initialSelectedAppliedActionIds = {},
	triggerBindings: initialTriggerBindings,
	freeActivityActionGroups: initialFreeActivityActionGroups,
	availableActionGroupModes: initialAvailableActionGroupModes,
	dividerPercent: initialDividerPercent = DEFAULT_DIVIDER_PERCENT,
  onModeChanged,
  random = Math.random,
}: CreatePetRuntimeOptions): PetRuntime {
	let state = initialState;
	let isInteractive: boolean | null = null;
	let cursorPollInFlight = false;
	let feedbackReturnTimeoutId: number | null = null;
	let contextMenuPoseReturnTimeoutId: number | null = null;
  let dividerPercent = clampDividerPercent(initialDividerPercent);
  let restDurationOverrides = { ...initialRestDurationOverrides };
  let feedbackDurationOverrides = { ...initialFeedbackDurationOverrides };
  let freeActivityActionGroups = [...(initialFreeActivityActionGroups ?? [])];
  let selectedAppliedActionIds = { ...initialSelectedAppliedActionIds };
  let triggerBindings = createRuntimeTriggerBindings(initialTriggerBindings);
  let availableActionGroupModes = initialAvailableActionGroupModes
    ? createAvailableActionGroupModeSet(initialAvailableActionGroupModes)
    : null;
  let activeFreeActivityActionGroup: PetActionEditorActionGroup | null = null;
  let activeClickFeedbackTimer:
		| {
			mode: PetRuntimeClickFeedbackMode;
			startedAtMs: number;
		}
		| null = null;
	const imageManager = providedImageManager ?? (appearance ? createPetImageManager({ appearance }) : null);
	const orchestrator = createPetOrchestrator({
		initialMode: initialState.mode,
		selectedAppliedActionIds: initialSelectedAppliedActionIds,
	});
	let renderedAppliedAction = orchestrator.getCurrentAppliedAction();
	let renderer: ReturnType<typeof createPetRuntimeRenderer>;

	function resolveSnapshot(slot: PetMode = state.mode): PetResolvedAppearanceSnapshot | null {
		const activeActionGroup = activeFreeActivityActionGroup;
		const activeVisual = activeActionGroup?.resolvedVisual;

		if (
			activeActionGroup &&
			activeVisual &&
			activeActionGroup.slot === slot &&
			state.mode === slot
		) {
			return {
				slot,
				assetKey: activeVisual.assetKey,
				src: activeVisual.src,
				hitTestSrc: activeVisual.hitTestSrc,
			};
		}

		if (!imageManager) {
			return null;
		}

		return imageManager.resolveSnapshot(slot) ?? null;
	}

	const motionLifecycle = createPetMotionLifecycle({
		onAppliedActionComplete(appliedAction) {
			if (!isTemporaryMode(state.mode) || appliedAction.mode !== state.mode) {
				return;
			}

			if (
				appliedAction.mode === 'feedback-phone-call'
				&& controlSurface.isContextMenuOpen()
			) {
				renderedAppliedAction = null;
				motionLifecycle.syncAppliedAction(renderedAppliedAction);
				renderer.render({
					mode: state.mode,
					visualSlot: state.mode,
					animateFlip: false,
					from: state.mode,
					appliedAction: renderedAppliedAction,
				});
				return;
			}

			const currentAppliedAction = renderedAppliedAction;

			if (currentAppliedAction?.reviewActionId !== appliedAction.reviewActionId) {
				return;
			}

			renderedAppliedAction = null;
			motionLifecycle.syncAppliedAction(renderedAppliedAction);
			renderer.render({
				mode: state.mode,
				visualSlot: state.mode,
				animateFlip: false,
				from: state.mode,
				appliedAction: renderedAppliedAction,
			});
		},
	});

	renderer = createPetRuntimeRenderer({
		stage,
		card,
		image,
		frontFace,
		backFace,
		getModeClass: (mode) => getPetModeClass({ mode }),
		resolveSnapshot,
		getCurrentMode: () => state.mode,
		resolveLivePlaybackMode: motionLifecycle.resolveLivePlaybackMode,
	});

  function isRestCycleEligible(): boolean {
    if (state.mode !== 'idle') {
      return false;
    }

    return !(controlSurface.hasActivePointerGesture() || controlSurface.isContextMenuOpen() || controlSurface.isResizeEditing());
  }

	function applyTransitionPlan(plan: PetTransitionPlan): void {
		state = { mode: plan.to };
		if (!isRestMode(plan.to)) {
			activeFreeActivityActionGroup = null;
		}
		renderedAppliedAction = plan.appliedAction;
		motionLifecycle.syncAppliedAction(renderedAppliedAction);
		onModeChanged?.(state.mode);
		renderer.render({
			mode: state.mode,
			visualSlot: plan.visualSlot,
			animateFlip: plan.animateFlip,
			from: plan.from,
			appliedAction: renderedAppliedAction,
		});
	}

	function createSchedulerRestTargetCandidates(
		groups: PetRuntimeFreeActivityActionGroups,
	): PetSchedulerRestTargetCandidate[] {
		return groups
			.filter((group) => isRestMode(group.slot))
			.map((group) => ({
				target: group.slot as PetRuntimeRestMode,
				actionGroupId: group.id,
			}));
	}

	function resolveFreeActivityActionGroup(
		actionGroupId: string | undefined,
		target: PetRuntimeRestMode,
	): PetActionEditorActionGroup | null {
		if (!actionGroupId) {
			return null;
		}

		return freeActivityActionGroups.find(
			(group) => group.id === actionGroupId && group.slot === target,
		) ?? null;
	}

	function prepareFreeActivityTransition({
		actionGroupId,
		target,
	}: {
		actionGroupId?: string;
		target: PetRuntimeRestMode;
	}): void {
		const actionGroup = resolveFreeActivityActionGroup(actionGroupId, target);
		activeFreeActivityActionGroup = actionGroup;

		if (typeof orchestrator.updateSelectedAppliedActionIds === 'function') {
			orchestrator.updateSelectedAppliedActionIds({
				[target]: actionGroup?.summary.runtimeSelectedAppliedActionId ?? selectedAppliedActionIds[target] ?? null,
			});
		}
	}

  const scheduler = createPetScheduler({
    getMode: () => orchestrator.getMode(),
    getRestDurationOverrideMs: (mode) =>
      activeFreeActivityActionGroup?.slot === mode
        ? activeFreeActivityActionGroup.editable.durationMs
        : restDurationOverrides[mode],
    isEligibleForRest: () => isRestCycleEligible(),
    onIntent(intent) {
      if (intent.type === 'request-enter-rest') {
        prepareFreeActivityTransition({
          actionGroupId: intent.actionGroupId,
          target: intent.target,
        });
      }

      const plan = orchestrator.handleIntent(
        intent.type === 'request-enter-rest'
          ? { type: 'scheduler-enter-rest', target: intent.target }
          : { type: 'scheduler-return' },
      );

      applyTransitionPlan(plan);
      scheduler.refresh();
    },
    random,
    restConfig: initialRestConfig,
    restTargetCandidates:
      initialFreeActivityActionGroups === undefined
        ? undefined
        : createSchedulerRestTargetCandidates(freeActivityActionGroups),
  });

	function clearFeedbackReturnTimeout(): void {
    if (feedbackReturnTimeoutId === null) {
			activeClickFeedbackTimer = null;
      return;
     }

     window.clearTimeout(feedbackReturnTimeoutId);
     feedbackReturnTimeoutId = null;
		activeClickFeedbackTimer = null;
   }

  function clearContextMenuPoseReturnTimeout(): void {
    if (contextMenuPoseReturnTimeoutId === null) {
      return;
    }

    window.clearTimeout(contextMenuPoseReturnTimeoutId);
    contextMenuPoseReturnTimeoutId = null;
  }

	async function setInteractiveState(nextInteractive: boolean): Promise<void> {
    if (nextInteractive === isInteractive) {
      return;
    }

    isInteractive = nextInteractive;
    await windowController.setInteractive(nextInteractive);
  }

  async function syncInteractivityFromCursor(): Promise<void> {
    if (cursorPollInFlight) {
      return;
    }

    cursorPollInFlight = true;

    try {
      if (controlSurface.hasActivePointerGesture()) {
        await setInteractiveState(true);
        return;
      }

      const [cursorPosition, windowOuterPosition, scaleFactor] = await Promise.all([
        windowController.getCursorPosition(),
        windowController.getWindowOuterPosition(),
        windowController.getScaleFactor(),
      ]);

      if (!cursorPosition || !windowOuterPosition) {
        return;
      }

      const viewportPoint = {
        x: (cursorPosition.x - windowOuterPosition.x) / scaleFactor,
        y: (cursorPosition.y - windowOuterPosition.y) / scaleFactor,
      };

      const cursorInsidePet = await hitTester.isInteractiveAt({
        mode: state.mode,
        cardRect: card.getBoundingClientRect(),
        point: viewportPoint,
      });

      if (controlSurface.isContextMenuOpen()) {
        controlSurface.syncPointerProtection({
          x: viewportPoint.x,
          y: viewportPoint.y,
          cursorInsidePet,
        });
        await setInteractiveState(true);
        return;
      }

      await setInteractiveState(cursorInsidePet);
    } finally {
      cursorPollInFlight = false;
    }
  }

	function isClickFeedbackMode(mode: PetMode): mode is PetRuntimeClickFeedbackMode {
		return mode === 'feedback-head-pat' || mode === 'feedback-shy' || mode === 'feedback-phone-call';
	}

	function createAvailableActionGroupModeSet(
		modes: readonly PetRuntimeAvailableActionGroupMode[],
	): Set<PetMode> {
		return new Set<PetMode>(['idle', ...modes]);
	}

	function isActionGroupModeAvailable(mode: PetMode): boolean {
		return availableActionGroupModes === null || availableActionGroupModes.has(mode);
	}

	function createRuntimeTriggerBindings(
		bindings: PetRuntimeTriggerBindings | undefined,
	): PetRuntimeTriggerBindings {
		return {
			'pet-click.head': bindings ? bindings['pet-click.head'] : 'feedback-head-pat',
			'pet-click.body': bindings ? bindings['pet-click.body'] : 'feedback-shy',
			'context-menu.feedback': bindings ? bindings['context-menu.feedback'] : 'feedback-phone-call',
		};
	}

	function resolveRuntimeTrigger(
		triggerToken: PetRuntimeTriggerToken,
	): PetRuntimeTriggerBindings[PetRuntimeTriggerToken] {
		const actionToken = triggerBindings[triggerToken];

		if (!actionToken || !isActionGroupModeAvailable(actionToken)) {
			return null;
		}

		return actionToken;
	}

	function returnUnavailableCurrentModeToIdle(): void {
		if (state.mode === 'idle' || isActionGroupModeAvailable(state.mode)) {
			return;
		}

		clearFeedbackReturnTimeout();
		clearContextMenuPoseReturnTimeout();
		activeFreeActivityActionGroup = null;
		scheduler.interrupt();
		applyTransitionPlan(orchestrator.handleIntent({ type: 'scheduler-return' }));
		scheduler.refresh();
	}

	function resolveClickFeedbackDurationMs(mode: PetRuntimeClickFeedbackMode): number {
		return feedbackDurationOverrides[mode] ?? PET_FEEDBACK_DURATION_MS;
	}

	function scheduleClickFeedbackReturn(
		mode: PetRuntimeClickFeedbackMode,
		timerState: { mode: PetRuntimeClickFeedbackMode; startedAtMs: number } = {
			mode,
			startedAtMs: Date.now(),
		},
	): void {
		const elapsedMs = Math.max(0, Date.now() - timerState.startedAtMs);
		const remainingMs = Math.max(0, resolveClickFeedbackDurationMs(mode) - elapsedMs);

		activeClickFeedbackTimer = timerState;
		feedbackReturnTimeoutId = window.setTimeout(() => {
			feedbackReturnTimeoutId = null;
			activeClickFeedbackTimer = null;
			applyTransitionPlan(orchestrator.handleIntent({ type: 'scheduler-return' }));
			scheduler.refresh();
		}, remainingMs);
	}

	function scheduleActionGroupReturn(delayMs: number = PET_FEEDBACK_DURATION_MS): void {
		clearFeedbackReturnTimeout();
		feedbackReturnTimeoutId = window.setTimeout(() => {
			feedbackReturnTimeoutId = null;
			activeClickFeedbackTimer = null;
			applyTransitionPlan(orchestrator.handleIntent({ type: 'scheduler-return' }));
			scheduler.refresh();
		}, delayMs);
	}

	function rescheduleActiveClickFeedbackReturn(): void {
		if (activeClickFeedbackTimer === null || !isClickFeedbackMode(state.mode)) {
			return;
		}

		if (feedbackReturnTimeoutId !== null) {
			window.clearTimeout(feedbackReturnTimeoutId);
			feedbackReturnTimeoutId = null;
		}

		scheduleClickFeedbackReturn(activeClickFeedbackTimer.mode, activeClickFeedbackTimer);
	}

	function applyTriggeredActionGroup(target: PetRuntimeTriggerBindings[PetRuntimeTriggerToken]): void {
		if (!target) {
			return;
		}

		applyTransitionPlan(orchestrator.handleIntent(
			isClickFeedbackMode(target)
				? { type: 'user-feedback', target }
				: { type: 'play-action-group', target },
		));
	}

	function handleCardClick(event: MouseEvent): void {
    if (controlSurface.isResizeEditing() || controlSurface.hasActivePointerGesture()) {
      event.preventDefault();
      return;
    }

    if (controlSurface.consumeSuppressedClick()) {
      event.preventDefault();
      return;
    }

		const triggerToken = resolvePetFeedbackTarget({
			cardRect: card.getBoundingClientRect(),
			clientY: event.clientY,
			dividerPercent,
		});
		const target = resolveRuntimeTrigger(triggerToken);

		if (!target) {
			event.preventDefault();
			return;
		}

		clearFeedbackReturnTimeout();
		clearContextMenuPoseReturnTimeout();
		scheduler.interrupt();

		applyTriggeredActionGroup(target);
		if (isClickFeedbackMode(target)) {
			scheduleClickFeedbackReturn(target);
		}
    scheduler.refresh();
  }

	motionLifecycle.syncAppliedAction(renderedAppliedAction);
	renderer.render({
		mode: state.mode,
		visualSlot: state.mode,
		animateFlip: false,
		from: state.mode,
		appliedAction: renderedAppliedAction,
	});
	onModeChanged?.(state.mode);

	const runtime: PetRuntime = {
		attach(): void {
			card.addEventListener('click', handleCardClick);
			scheduler.refresh();
		},
		dispatch(command: PetRuntimeCommand): Promise<void> {
      if (command.type === 'set-interactive') {
        return setInteractiveState(command.interactive);
      }

      if (command.type === 'interrupt-rest-cycle') {
        clearFeedbackReturnTimeout();
        clearContextMenuPoseReturnTimeout();
        activeFreeActivityActionGroup = null;
        const shouldReturn = isTemporaryMode(state.mode);
        scheduler.interrupt();

        if (shouldReturn) {
          applyTransitionPlan(orchestrator.handleIntent({ type: 'scheduler-return' }));
        }

        return Promise.resolve();
      }

			if (command.type === 'refresh-rest-cycle') {
        clearFeedbackReturnTimeout();
        clearContextMenuPoseReturnTimeout();
        activeFreeActivityActionGroup = null;
        const wasTemporaryMode = isTemporaryMode(state.mode);
        scheduler.interrupt();

        if (wasTemporaryMode) {
          applyTransitionPlan(orchestrator.handleIntent({ type: 'scheduler-return' }));
        }

        scheduler.refresh();
        void syncInteractivityFromCursor();

				return Promise.resolve();
			}

			if (command.type === 'refresh-interactivity') {
				return runtime.syncInteractivityFromCursor();
			}

			if (command.type === 'open-context-menu-pose') {
				const target = resolveRuntimeTrigger('context-menu.feedback');

				if (!target) {
					return Promise.resolve();
				}

        clearFeedbackReturnTimeout();
        clearContextMenuPoseReturnTimeout();
        scheduler.interrupt();
        applyTriggeredActionGroup(target);
        return Promise.resolve();
      }

      if (command.type === 'close-context-menu-pose') {
        clearContextMenuPoseReturnTimeout();
        contextMenuPoseReturnTimeoutId = window.setTimeout(() => {
          contextMenuPoseReturnTimeoutId = null;
          applyTransitionPlan(orchestrator.handleIntent({ type: 'scheduler-return' }));
          scheduler.refresh();
          void syncInteractivityFromCursor();
        }, command.delayMs);
        return Promise.resolve();
      }

      if (command.type === 'update-rest-config') {
        clearFeedbackReturnTimeout();
        clearContextMenuPoseReturnTimeout();
        scheduler.updateConfig(command.restConfig);
        return Promise.resolve();
      }

		if (command.type === 'update-rest-duration-overrides') {
			restDurationOverrides = Object.fromEntries(
				Object.entries(command.restDurationOverrides).filter(
					([, durationMs]) => typeof durationMs === 'number' && Number.isFinite(durationMs),
				),
			) as PetRuntimeRestDurationOverrides;
			scheduler.rescheduleActiveRestReturn();
			return Promise.resolve();
		}

		if (command.type === 'update-feedback-duration-overrides') {
			feedbackDurationOverrides = Object.fromEntries(
				Object.entries(command.feedbackDurationOverrides).filter(
					([, durationMs]) => typeof durationMs === 'number' && Number.isFinite(durationMs),
				),
			) as PetRuntimeClickFeedbackDurationOverrides;
			rescheduleActiveClickFeedbackReturn();
			return Promise.resolve();
		}

		if (command.type === 'update-selected-applied-actions') {
			selectedAppliedActionIds = {
				...selectedAppliedActionIds,
				...command.selectedAppliedActionIds,
			};
			orchestrator.updateSelectedAppliedActionIds(command.selectedAppliedActionIds);
			return Promise.resolve();
		}

		if (command.type === 'update-trigger-bindings') {
			triggerBindings = createRuntimeTriggerBindings(command.triggerBindings);
			return Promise.resolve();
		}

		if (command.type === 'update-free-activity-action-groups') {
			freeActivityActionGroups = [...command.freeActivityActionGroups];
			let clearedActiveFreeActivityActionGroup = false;

			if (
				activeFreeActivityActionGroup &&
				!freeActivityActionGroups.some(
					(group) =>
						group.id === activeFreeActivityActionGroup?.id &&
						group.slot === activeFreeActivityActionGroup.slot,
				)
			) {
				activeFreeActivityActionGroup = null;
				clearedActiveFreeActivityActionGroup = true;
			}

			const shouldReturnUnavailableRestMode =
				isRestMode(state.mode) &&
				!freeActivityActionGroups.some((group) => group.slot === state.mode);

			scheduler.updateRestTargetCandidates(createSchedulerRestTargetCandidates(freeActivityActionGroups));

			if (shouldReturnUnavailableRestMode) {
				activeFreeActivityActionGroup = null;
				scheduler.interrupt();
				applyTransitionPlan(orchestrator.handleIntent({ type: 'scheduler-return' }));
				scheduler.refresh();
				return Promise.resolve();
			}

			if (clearedActiveFreeActivityActionGroup) {
				scheduler.rescheduleActiveRestReturn();
			}

			return Promise.resolve();
		}

		if (command.type === 'update-available-action-group-modes') {
			availableActionGroupModes = createAvailableActionGroupModeSet(command.availableActionGroupModes);
			returnUnavailableCurrentModeToIdle();
			return Promise.resolve();
		}

		if (command.type === 'play-action-group') {
			if (!isActionGroupModeAvailable(command.actionToken)) {
				return Promise.resolve();
			}

			clearFeedbackReturnTimeout();
			clearContextMenuPoseReturnTimeout();
			scheduler.interrupt();
			applyTransitionPlan(orchestrator.handleIntent({
				type: 'play-action-group',
				target: command.actionToken,
			}));
			if (isTemporaryMode(command.actionToken)) {
				scheduleActionGroupReturn();
			}
			return Promise.resolve();
		}

      if (command.type === 'update-divider-percent') {
        dividerPercent = clampDividerPercent(command.dividerPercent);
        return Promise.resolve();
      }

		if (command.type === 'update-appearance') {
			imageManager?.updateAppearance(command.appearance);
			motionLifecycle.syncAppliedAction(renderedAppliedAction);
			renderer.render({
				mode: state.mode,
				visualSlot: state.mode,
				animateFlip: false,
				from: state.mode,
				appliedAction: renderedAppliedAction,
			});
			return Promise.resolve();
		}

		return runtime.syncInteractivityFromCursor();
	    },
	    syncInteractivityFromCursor,
	  };

	return runtime;
}
