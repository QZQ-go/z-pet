import {
	areLogicalSizesEqual,
	resolvePetWindowLayout,
} from "./layout";
import { MIN_PET_SCALE } from "../state/pet-preferences";
import type {
	LogicalSizeValue,
	PetWindowController,
	PhysicalPoint,
} from "../shell/pet-window";
import type { ResizeCorner } from "./control-surface";
import {
	resolveFallbackWindowPosition,
	resolveResizeAnchorFromActiveCorner,
	resolveSubjectFrameAnchorPoint,
} from "./window-layout";

type InitialWindowPositionSource = "legacy" | "shell";
const WINDOW_LAYOUT_SETTLE_POLL_INTERVAL_MS = 16;
const WINDOW_LAYOUT_SETTLE_TIMEOUT_MS = 200;

export interface SyncPetWindowLayoutOptions {
	petScale: number;
	previousPetScale?: number;
	isEditing: boolean;
	wasEditing: boolean;
	activeResizeCorner: ResizeCorner | null;
}

export interface PetWindowLayoutSyncController {
	syncWindowLayout(options: SyncPetWindowLayoutOptions): Promise<void>;
	setLastAppliedWindowLayout(layout: LogicalSizeValue | null): void;
}

interface CreatePetWindowLayoutSyncControllerOptions {
	windowController: PetWindowController;
	initialWindowPosition?: PhysicalPoint;
}

export function createPetWindowLayoutSyncController({
	windowController,
	initialWindowPosition,
}: CreatePetWindowLayoutSyncControllerOptions): PetWindowLayoutSyncController {
	let lastAppliedWindowLayout: LogicalSizeValue | null = null;
	let pendingInitialWindowPosition = initialWindowPosition
		? { ...initialWindowPosition }
		: null;
	let pendingInitialWindowPositionSource: InitialWindowPositionSource | null =
		initialWindowPosition ? "legacy" : null;
	let initialShellWindowStateResolved = false;
	const initialShellWindowStatePromise = (windowController
		.loadSavedWindowOuterPosition?.() ?? Promise.resolve(null))
		.catch(() => null)
		.then((shellWindowPosition) => {
			initialShellWindowStateResolved = true;
			if (shellWindowPosition) {
				pendingInitialWindowPosition = shellWindowPosition;
				pendingInitialWindowPositionSource = "shell";
			}
			return shellWindowPosition;
		}) ?? Promise.resolve(null);
	let pendingInitialWindowReveal = true;

	function setLastAppliedWindowLayout(layout: LogicalSizeValue | null): void {
		lastAppliedWindowLayout = layout;
	}

	function delay(ms: number): Promise<void> {
		return new Promise((resolve) => {
			window.setTimeout(resolve, ms);
		});
	}

	async function waitForObservedWindowLayout(
		targetLayout: LogicalSizeValue,
	): Promise<void> {
		if (!windowController.getWindowOuterSize) {
			return;
		}

		const deadline = Date.now() + WINDOW_LAYOUT_SETTLE_TIMEOUT_MS;

		while (true) {
			const observedLayout = await windowController.getWindowOuterSize().catch(
				() => null,
			);

			if (areLogicalSizesEqual(observedLayout, targetLayout)) {
				return;
			}

			if (Date.now() >= deadline) {
				return;
			}

			await delay(WINDOW_LAYOUT_SETTLE_POLL_INTERVAL_MS);
		}
	}

	async function syncWindowLayout({
		petScale,
		previousPetScale,
		isEditing,
		wasEditing,
		activeResizeCorner,
	}: SyncPetWindowLayoutOptions): Promise<void> {
		const previousScale = previousPetScale ?? petScale;
		const nextLayout = resolvePetWindowLayout(petScale, isEditing);
		if (isEditing !== wasEditing) {
			void windowController.setMinWindowSize?.(
				isEditing ? resolvePetWindowLayout(MIN_PET_SCALE, true) : null,
			);
		}
		const shouldRevealInitialWindow = !isEditing && pendingInitialWindowReveal;
		if (shouldRevealInitialWindow) {
			pendingInitialWindowReveal = false;
		}

		const revealInitialWindow = async (): Promise<void> => {
			if (!initialShellWindowStateResolved) {
				await initialShellWindowStatePromise;
			}
			const initialPosition = shouldRevealInitialWindow
				? pendingInitialWindowPosition
				: null;
			const shouldMigrateInitialPosition =
				shouldRevealInitialWindow &&
				pendingInitialWindowPositionSource === "legacy";
			if (shouldRevealInitialWindow) {
				pendingInitialWindowPosition = null;
				pendingInitialWindowPositionSource = null;
			}
			lastAppliedWindowLayout = nextLayout;
			if (initialPosition) {
				if (shouldMigrateInitialPosition) {
					await windowController.saveWindowOuterPosition?.(initialPosition);
				}
				await windowController.setWindowOuterPosition?.(initialPosition);
			} else if (shouldRevealInitialWindow) {
				const fallbackWindowPosition = resolveFallbackWindowPosition(nextLayout);
				if (fallbackWindowPosition) {
					await windowController.setWindowOuterPosition?.(
						fallbackWindowPosition,
					);
					await windowController.saveWindowOuterPosition?.(
						fallbackWindowPosition,
					);
				} else {
					await windowController.centerWindow?.();
				}
			}
			if (shouldRevealInitialWindow) {
				await windowController.showWindow?.();
			}
		};

		if (areLogicalSizesEqual(lastAppliedWindowLayout, nextLayout)) {
			if (shouldRevealInitialWindow) {
				await revealInitialWindow();
			}
			return;
		}

		const previousLayout = lastAppliedWindowLayout;
		lastAppliedWindowLayout = nextLayout;

		const resizePromise =
			wasEditing &&
			!isEditing &&
			activeResizeCorner &&
			previousLayout &&
			windowController.syncWindowSizeKeepingPoint
				? windowController.syncWindowSizeKeepingPoint(nextLayout, {
						current: resolveSubjectFrameAnchorPoint(
							previousScale,
							true,
							resolveResizeAnchorFromActiveCorner(activeResizeCorner),
						),
						next: resolveSubjectFrameAnchorPoint(
							petScale,
							false,
							resolveResizeAnchorFromActiveCorner(activeResizeCorner),
						),
					})
				: isEditing !== wasEditing &&
			previousLayout &&
			windowController.syncWindowSizeKeepingPoint
				? windowController.syncWindowSizeKeepingPoint(nextLayout, {
						current: resolveSubjectFrameAnchorPoint(
							previousScale,
							wasEditing,
							"top-left",
						),
						next: resolveSubjectFrameAnchorPoint(
							petScale,
							isEditing,
							"top-left",
						),
					})
				: isEditing &&
			activeResizeCorner &&
			previousLayout &&
			windowController.syncWindowSizeKeepingPoint
				? windowController.syncWindowSizeKeepingPoint(nextLayout, {
						current: resolveSubjectFrameAnchorPoint(
							previousScale,
							true,
							resolveResizeAnchorFromActiveCorner(activeResizeCorner),
						),
						next: resolveSubjectFrameAnchorPoint(
							petScale,
							isEditing,
							resolveResizeAnchorFromActiveCorner(activeResizeCorner),
						),
					})
				: isEditing &&
						activeResizeCorner &&
						windowController.syncWindowSizeKeepingAnchor
					? windowController.syncWindowSizeKeepingAnchor(
							nextLayout,
							resolveResizeAnchorFromActiveCorner(activeResizeCorner),
						)
					: (windowController.syncWindowSizeKeepingCenter?.(nextLayout) ??
						windowController.syncWindowSizeKeepingBottomCenter(nextLayout));

		await resizePromise.catch(() => {});
		if (isEditing !== wasEditing) {
			await waitForObservedWindowLayout(nextLayout);
		}
		await revealInitialWindow();
	}

	return {
		syncWindowLayout,
		setLastAppliedWindowLayout,
	};
}
