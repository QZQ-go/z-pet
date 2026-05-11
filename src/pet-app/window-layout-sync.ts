import {
	areLogicalSizesEqual,
	resolvePetWindowLayout,
} from "../pet-layout";
import { MIN_PET_SCALE } from "../state/pet-preferences";
import type {
	LogicalSizeValue,
	PetWindowController,
	PhysicalPoint,
} from "../shell/pet-window";
import type { ResizeCorner } from "./control-surface";
import {
	resolveCenteredSubjectFrameAnchorPoint,
	resolveFallbackWindowPosition,
	resolveResizeAnchorFromActiveCorner,
	resolveSubjectFrameAnchorPoint,
} from "./window-layout";

type InitialWindowPositionSource = "legacy" | "shell";

export interface SyncPetWindowLayoutOptions {
	petScale: number;
	isEditing: boolean;
	wasEditing: boolean;
	activeResizeCorner: ResizeCorner | null;
}

export interface PetWindowLayoutSyncController {
	syncWindowLayout(options: SyncPetWindowLayoutOptions): void;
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

	function syncWindowLayout({
		petScale,
		isEditing,
		wasEditing,
		activeResizeCorner,
	}: SyncPetWindowLayoutOptions): void {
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
				void revealInitialWindow().catch(() => {});
			}
			return;
		}

		const previousLayout = lastAppliedWindowLayout;
		lastAppliedWindowLayout = nextLayout;

		const resizePromise =
			isEditing &&
			activeResizeCorner &&
			previousLayout &&
			windowController.syncWindowSizeKeepingPoint
				? windowController.syncWindowSizeKeepingPoint(nextLayout, {
						current: resolveCenteredSubjectFrameAnchorPoint(
							previousLayout,
							petScale,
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

		void resizePromise
			.catch(() => {})
			.then(revealInitialWindow);
	}

	return {
		syncWindowLayout,
		setLastAppliedWindowLayout,
	};
}
