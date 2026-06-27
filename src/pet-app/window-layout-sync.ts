import {
	areLogicalSizesEqual,
	type PetWindowLayoutMode,
	resolvePetWindowLayout,
	resolvePetWindowLayoutMode,
} from "./layout";
import { MIN_PET_SCALE } from "../state/pet-preferences";
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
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

function recordWindowLayoutDiagnostic(
	category: string,
	message: string,
	error?: unknown,
	payload?: Record<string, string | number | boolean | null>,
): void {
	recordRendererDiagnostic({
		surface: "main",
		category,
		severity: "warn",
		message,
		error,
		payload,
	});
}

export interface SyncPetWindowLayoutOptions {
	petScale: number;
	previousPetScale?: number;
	isEditing: boolean;
	wasEditing: boolean;
	layoutMode?: PetWindowLayoutMode;
	previousLayoutMode?: PetWindowLayoutMode;
	activeResizeCorner: ResizeCorner | null;
}

export interface PetWindowLayoutSyncController {
	syncWindowLayout(options: SyncPetWindowLayoutOptions): Promise<void>;
	setLastAppliedWindowLayout(layout: LogicalSizeValue | null): void;
}

interface CreatePetWindowLayoutSyncControllerOptions {
	windowController: PetWindowController;
	initialWindowPosition?: PhysicalPoint;
	suppressInitialWindowReveal?: boolean;
}

export function createPetWindowLayoutSyncController({
	windowController,
	initialWindowPosition,
	suppressInitialWindowReveal = false,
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
		.catch((error) => {
			recordWindowLayoutDiagnostic(
				"window-position-load-failed",
				"failed to load saved pet window position",
				error,
			);
			return null;
		})
		.then((shellWindowPosition) => {
			initialShellWindowStateResolved = true;
			if (shellWindowPosition) {
				pendingInitialWindowPosition = shellWindowPosition;
				pendingInitialWindowPositionSource = "shell";
			}
			return shellWindowPosition;
		}) ?? Promise.resolve(null);
	let pendingInitialWindowReveal = !suppressInitialWindowReveal;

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
		let hasRecordedObserveFailure = false;

		while (true) {
			const observedLayout = await windowController
				.getWindowOuterSize()
				.catch((error) => {
					if (!hasRecordedObserveFailure) {
						hasRecordedObserveFailure = true;
						recordWindowLayoutDiagnostic(
							"window-size-observe-failed",
							"failed to observe pet window size after layout sync",
							error,
							{
								targetWidth: targetLayout.width,
								targetHeight: targetLayout.height,
							},
						);
					}
					return null;
				});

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
		layoutMode = resolvePetWindowLayoutMode(isEditing),
		previousLayoutMode = resolvePetWindowLayoutMode(wasEditing),
		activeResizeCorner,
	}: SyncPetWindowLayoutOptions): Promise<void> {
		const previousScale = previousPetScale ?? petScale;
		const nextLayout = resolvePetWindowLayout(petScale, isEditing, layoutMode);
		if (isEditing !== wasEditing) {
			void windowController.setMinWindowSize?.(
				isEditing
					? resolvePetWindowLayout(
							MIN_PET_SCALE,
							true,
							"resize-editing",
						)
					: null,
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
							"resize-editing",
						),
						next: resolveSubjectFrameAnchorPoint(
							petScale,
							false,
							resolveResizeAnchorFromActiveCorner(activeResizeCorner),
							layoutMode,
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
							previousLayoutMode,
						),
						next: resolveSubjectFrameAnchorPoint(
							petScale,
							isEditing,
							"top-left",
							layoutMode,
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
							"resize-editing",
						),
						next: resolveSubjectFrameAnchorPoint(
							petScale,
							isEditing,
							resolveResizeAnchorFromActiveCorner(activeResizeCorner),
							layoutMode,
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

		await resizePromise.catch((error) => {
			recordWindowLayoutDiagnostic(
				"window-layout-sync-failed",
				"failed to sync pet window layout",
				error,
				{
					width: nextLayout.width,
					height: nextLayout.height,
					isEditing,
					wasEditing,
					activeResizeCorner,
				},
			);
		});
		if (isEditing !== wasEditing) {
			await waitForObservedWindowLayout(nextLayout);
		}
		await revealInitialWindow().catch((error) => {
			recordWindowLayoutDiagnostic(
				"window-initial-reveal-failed",
				"failed to reveal initial pet window",
				error,
				{
					width: nextLayout.width,
					height: nextLayout.height,
					initialReveal: shouldRevealInitialWindow,
				},
			);
			throw error;
		});
	}

	return {
		syncWindowLayout,
		setLastAppliedWindowLayout,
	};
}
