import type { createPetImageManager } from "../asset-store/pet-image-manager";
import type { PetControlSurface } from "./control-surface";
import type { PetHitTester } from "../runtime/pet-hit-test";
import { createPetRuntime, type PetRuntime } from "../runtime/pet-runtime";
import type { PetPerformanceProfile } from "../runtime/pet-performance-profile";
import type { PetMode, PetState } from "../runtime/pet-state";
import type { PetPreferences } from "../state/pet-preferences";
import { getActiveSuite } from "../state/pet-preferences-service-state";
import { resolvePetRuntimeSchedulerConfig } from "../state/pet-preferences-projection";
import { resolveSuiteIdleMotionStyle } from "../state/pet-builtin-idle-motion";
import { resolvePetTouchBouncePreferences } from "../state/pet-touch-bounce-preferences";
import type { PetWindowController } from "../shell/pet-window";
import type { MountedPetAppElements } from "./mounted-elements";
import type { PetRuntimeProjection } from "./runtime-projection";
import {
	resolveClickFeedbackDurationOverrides,
	resolveRestDurationOverrides,
} from "./runtime-projection";

type PetImageManager = ReturnType<typeof createPetImageManager>;

const PET_OVERLAY_HIT_EXTEND_SELECTOR = "[data-pet-overlay-hit-extend]";

function isOverlayVisible(element: HTMLElement): boolean {
	return !element.hidden && element.style.visibility !== "hidden"
		&& element.getAttribute("aria-hidden") !== "true";
}

function hitCircularControls(
	host: HTMLElement,
	point: { x: number; y: number },
	visible: boolean,
): boolean {
	let inside = false;
	for (const button of host.querySelectorAll<HTMLButtonElement>("button[data-action]")) {
		let hit = false;
		if (visible && isOverlayVisible(button)) {
			const rect = button.getBoundingClientRect();
			const radius = Math.min(rect.width, rect.height) / 2;
			hit = radius > 0 && Math.hypot(
				point.x - (rect.left + rect.width / 2),
				point.y - (rect.top + rect.height / 2),
			) <= radius;
		}
		button.toggleAttribute("data-pet-overlay-hover", hit);
		inside ||= hit;
	}
	return inside;
}

/**
 * Geometry hit test for registered interactive overlays. Marked descendants
 * (data-pet-overlay-hit-extend) join the host's own rect — the reply bubble's
 * close badge rides the bubble's outer corner outside the host box but must
 * stay clickable instead of letting the transparent window click through.
 */
export function createInteractiveOverlayHitTest(
	getInteractiveOverlays?: () => readonly HTMLElement[],
): (point: { x: number; y: number }) => boolean {
	return (point) => {
		let insideOverlay = false;
		for (const element of getInteractiveOverlays?.() ?? []) {
			const visible = isOverlayVisible(element);
			let inside = false;
			if (element.dataset.petOverlayHit === "controls") {
				// The menu spans the pet and both columns. Only the discs receive clicks.
				inside = hitCircularControls(element, point, visible);
				insideOverlay ||= inside;
			} else if (visible) {
				const regions = [element, ...element.querySelectorAll<HTMLElement>(PET_OVERLAY_HIT_EXTEND_SELECTOR)];
				for (const region of regions) {
					const rect = region.getBoundingClientRect();
					if (point.x >= rect.left && point.x <= rect.right
						&& point.y >= rect.top && point.y <= rect.bottom) {
						if (region.dataset.petOverlayHit === "pill") {
							const radius = rect.height / 2;
							const x = Math.max(rect.left + radius, Math.min(point.x, rect.right - radius));
							if (Math.hypot(point.x - x, point.y - rect.top - radius) > radius) continue;
						}
						inside = true;
						// Reading pauses the guide. Only its marked buttons take clicks.
						if (region === element && element.dataset.petOverlayHit === "children") continue;
						insideOverlay = true;
						break;
					}
				}
			}
			// A background macOS WebView may not receive DOM hover events.
			element.toggleAttribute("data-pet-overlay-hover", inside);
		}
		return insideOverlay;
	};
}

interface CreateMountedPetRuntimeOptions {
	elements: Pick<
		MountedPetAppElements,
		"stage" | "card" | "frontFace" | "backFace" | "contextMenu" | "hoverActions"
	>;
	windowController: PetWindowController;
	state: PetState;
	imageManager: PetImageManager;
	initialPreferences: PetPreferences;
	initialRuntimeProjection: PetRuntimeProjection;
	enableHover?: boolean;
	enableClips?: boolean;
	performanceProfile: PetPerformanceProfile;
	resolveIdleAnimationRenderer: NonNullable<Parameters<typeof createPetRuntime>[0]["resolveIdleAnimationRenderer"]>;
	getControlSurface: () => PetControlSurface;
	getActiveHitTester: () => PetHitTester;
	getInteractiveOverlays?: () => readonly HTMLElement[];
	onModeChanged: (mode: PetMode) => void;
	onPlaybackEvent?: Parameters<typeof createPetRuntime>[0]["onPlaybackEvent"];
	onVisualTransitionComplete?: (mode: PetMode) => void;
	onAnimationProjectionChanged?: Parameters<typeof createPetRuntime>[0]["onAnimationProjectionChanged"];
}

export function createMountedPetRuntime({
	elements,
	windowController,
	state,
	imageManager,
	initialPreferences,
	initialRuntimeProjection,
	enableHover,
	enableClips,
	performanceProfile,
	resolveIdleAnimationRenderer,
	getControlSurface,
	getActiveHitTester,
	getInteractiveOverlays,
	onModeChanged,
	onPlaybackEvent,
	onVisualTransitionComplete,
	onAnimationProjectionChanged,
}: CreateMountedPetRuntimeOptions): PetRuntime {
	return createPetRuntime({
		clipSource: initialRuntimeProjection.clipSource,
		enableHover,
		enableClips,
		stage: elements.stage,
		card: elements.card,
		frontFace: elements.frontFace ?? undefined,
		backFace: elements.backFace ?? undefined,
		controlSurface: {
			hasActivePointerGesture: () =>
				getControlSurface().hasActivePointerGesture(),
			isContextMenuOpen: () => getControlSurface().isContextMenuOpen(),
			isResizeEditing: () => getControlSurface().isResizeEditing(),
			sampleHoverQuickActions: (sample) => getControlSurface().sampleHoverQuickActions(sample),
			cancelHoverQuickActions: (blockUntilPointerExit) =>
				getControlSurface().cancelHoverQuickActions(blockUntilPointerExit),
			disposeHoverQuickActions: () => getControlSurface().disposeHoverQuickActions(),
			canShowHoverQuickActions: () => getControlSurface().canShowHoverQuickActions(),
			consumeSuppressedClick: () => getControlSurface().consumeSuppressedClick(),
			isResizeInteractiveAt: (pointer) =>
				getControlSurface().isResizeInteractiveAt(pointer),
			syncPointerProtection: (pointer) =>
				getControlSurface().syncPointerProtection(pointer),
			isInteractiveOverlayAt: createInteractiveOverlayHitTest(() => [
				elements.contextMenu,
				elements.hoverActions,
				...(getInteractiveOverlays?.() ?? []),
			]),
		},
		hitTester: {
			async prepare(snapshot) {
				return getActiveHitTester().prepare?.(snapshot) ?? true;
			},
			isInteractiveAt(args) {
				return getActiveHitTester().isInteractiveAt(args);
			},
			get isInteractiveAtSettled() {
				const tester = getActiveHitTester();
				return tester.isInteractiveAtSettled?.bind(tester);
			},
			invalidate(reason) {
				getActiveHitTester().invalidate?.(reason);
			},
		},
		windowController,
		state,
		imageManager,
		schedulerConfig: resolvePetRuntimeSchedulerConfig(initialPreferences),
		restDurationOverrides: resolveRestDurationOverrides(
			initialPreferences.actionEditorActionGroupSettings,
		),
		feedbackDurationOverrides: resolveClickFeedbackDurationOverrides(
			initialPreferences.actionEditorActionGroupSettings,
		),
		selectedAppliedActionIds:
			initialRuntimeProjection.selectedAppliedActionIds,
		templateDefinitions: initialRuntimeProjection.actionTemplates,
		triggerBindings: initialRuntimeProjection.triggerBindings,
		actionGroups: initialRuntimeProjection.runtimeActionGroups,
		freeActivityActionGroups:
			initialRuntimeProjection.runtimeFreeActivityActionGroups,
		availableActionGroupModes:
			initialRuntimeProjection.availableActionGroupModes,
		availableActionCapabilities:
			initialRuntimeProjection.availableActionCapabilities,
		dividerPercent: initialPreferences.dividerPercent,
		touchBounce: resolvePetTouchBouncePreferences(initialPreferences),
		performanceProfile,
		resolveIdleAnimationRenderer,
		idleMotionStyle: resolveSuiteIdleMotionStyle(getActiveSuite(initialPreferences), initialPreferences),
		onModeChanged,
		onPlaybackEvent,
		onVisualTransitionComplete,
		onAnimationProjectionChanged,
	});
}
