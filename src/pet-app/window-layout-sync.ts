import {
	areLogicalSizesEqual,
	type PetLayoutContract,
	resolvePetLayoutContract,
	type PetWindowLayoutMode,
	resolvePetWindowLayout,
	resolvePetWindowLayoutMode,
} from "./layout";
import { MIN_PET_SCALE } from "../state/pet-preferences";
import type { PetVisualCalibration } from "../asset-store/pet-visual-scaling";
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
	layoutContract?: PetLayoutContract;
}

export interface PetWindowLayoutSyncController {
	syncWindowLayout(options: SyncPetWindowLayoutOptions): Promise<void>;
	setLastAppliedWindowLayout(layout: LogicalSizeValue | null): void;
	isWindowPositionReady(): boolean;
	waitForPendingLayout(): Promise<void>;
}

interface CreatePetWindowLayoutSyncControllerOptions {
	windowController: PetWindowController;
	initialWindowPosition?: PhysicalPoint;
	suppressInitialWindowReveal?: boolean;
	suppressWindowGeometryWrites?: boolean;
	getVisualCalibration?: () => PetVisualCalibration | undefined;
}

export function createPetWindowLayoutSyncController({
	windowController,
	initialWindowPosition,
	suppressInitialWindowReveal = false,
	suppressWindowGeometryWrites = false,
	getVisualCalibration = () => undefined,
}: CreatePetWindowLayoutSyncControllerOptions): PetWindowLayoutSyncController {
	let lastAppliedWindowLayout: LogicalSizeValue | null = null;
	let lastAppliedContract: PetLayoutContract | null = null;
	let hasCustomLayout = false;
	let pendingSync: Promise<void> | null = null;
	let pendingMenuSyncCount = 0;
	let pendingInitialWindowPosition = initialWindowPosition
		? { ...initialWindowPosition }
		: null;
	let initialShellWindowStatePromise: Promise<PhysicalPoint | null> | null = null;
	let pendingInitialWindowReveal = !suppressInitialWindowReveal;
	let initialWindowPositionReady = suppressInitialWindowReveal;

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
		layoutContract,
	}: SyncPetWindowLayoutOptions): Promise<void> {
		if (suppressWindowGeometryWrites) {
			lastAppliedWindowLayout = null;
			lastAppliedContract = layoutContract ?? resolvePetLayoutContract(
				petScale,
				isEditing,
				layoutMode,
				getVisualCalibration(),
			);
			hasCustomLayout = Boolean(layoutContract);
			pendingInitialWindowReveal = false;
			initialWindowPositionReady = true;
			return;
		}
		const previousScale = previousPetScale ?? petScale;
		const calibration = getVisualCalibration();
		const nextContract = layoutContract ?? resolvePetLayoutContract(petScale, isEditing, layoutMode, calibration);
		const nextLayout = nextContract.windowSize;
		windowController.setWindowPlacementLayout?.(nextContract);
		// Snapshot the saved placement before native layout writes emit move events.
		// Resolve it using the actual pet geometry, not the hidden bootstrap size.
		initialShellWindowStatePromise ??= (windowController
			.loadSavedWindowOuterPosition?.(nextContract, initialWindowPosition) ?? Promise.resolve(null))
			.catch((error) => {
				recordWindowLayoutDiagnostic(
					"window-position-load-failed",
					"failed to load saved pet window position",
					error,
				);
				return null;
			});

		// Calibration and the independent scale editor update the native size
		// outside this queue. Recover the idle offset before the first expansion.
		const previousContract = layoutContract && !hasCustomLayout && lastAppliedContract
			&& !areLogicalSizesEqual(lastAppliedWindowLayout, lastAppliedContract.windowSize)
			? resolvePetLayoutContract(previousScale, wasEditing, previousLayoutMode, calibration)
			: lastAppliedContract;
		const keepSubjectPoint = Boolean(layoutContract || hasCustomLayout);
		const subjectOffsetChanged = previousContract && (
			previousContract.subjectFrameOffset.x !== nextContract.subjectFrameOffset.x ||
			previousContract.subjectFrameOffset.y !== nextContract.subjectFrameOffset.y
		);
		lastAppliedContract = nextContract;
		hasCustomLayout = Boolean(layoutContract);
		if (isEditing !== wasEditing) {
			void windowController.setMinWindowSize?.(
				isEditing
					? resolvePetWindowLayout(
							MIN_PET_SCALE,
							true,
							"resize-editing",
							calibration,
						)
					: null,
			);
		}
		const shouldRevealInitialWindow = !isEditing && pendingInitialWindowReveal;
		if (shouldRevealInitialWindow) {
			pendingInitialWindowReveal = false;
		}

		const revealInitialWindow = async (): Promise<void> => {
			const shellWindowPosition = await initialShellWindowStatePromise;
			if (shouldRevealInitialWindow && shellWindowPosition) {
				pendingInitialWindowPosition = shellWindowPosition;
			}
			const initialPosition = shouldRevealInitialWindow
				? pendingInitialWindowPosition
				: null;
			if (shouldRevealInitialWindow) {
				pendingInitialWindowPosition = null;
			}
			lastAppliedWindowLayout = nextLayout;
			if (initialPosition) {
				await windowController.setWindowOuterPosition?.(initialPosition);
				// Enrich legacy coordinates and rebase a relative recovery to this desktop.
				await windowController.saveWindowOuterPosition?.(initialPosition);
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
				initialWindowPositionReady = true;
			}
		};

		if (areLogicalSizesEqual(lastAppliedWindowLayout, nextLayout) && !(keepSubjectPoint && subjectOffsetChanged)) {
			if (shouldRevealInitialWindow) {
				await revealInitialWindow();
			}
			return;
		}

		const previousLayout = lastAppliedWindowLayout;
		lastAppliedWindowLayout = nextLayout;

		const resizePromise =
			keepSubjectPoint && previousContract && windowController.syncWindowSizeKeepingPoint
				? windowController.syncWindowSizeKeepingPoint(nextLayout, {
					current: previousContract.subjectFrameOffset,
					next: nextContract.subjectFrameOffset,
				})
				: wasEditing &&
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
							calibration,
						),
						next: resolveSubjectFrameAnchorPoint(
							petScale,
							false,
							resolveResizeAnchorFromActiveCorner(activeResizeCorner),
							layoutMode,
							calibration,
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
							calibration,
						),
						next: resolveSubjectFrameAnchorPoint(
							petScale,
							isEditing,
							"top-left",
							layoutMode,
							calibration,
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
							calibration,
						),
						next: resolveSubjectFrameAnchorPoint(
							petScale,
							isEditing,
							resolveResizeAnchorFromActiveCorner(activeResizeCorner),
							layoutMode,
							calibration,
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
		syncWindowLayout(options) {
			// Serialize startup and menu frame writes, including restoration.
			// Ordinary live resize previews retain their existing path.
			const serialize = Boolean(!initialWindowPositionReady || options.layoutContract || hasCustomLayout || pendingMenuSyncCount);
			if (serialize) pendingMenuSyncCount += 1;
			const operation = serialize && pendingSync
				? pendingSync.catch(() => {}).then(() => syncWindowLayout(options))
				: syncWindowLayout(options);
			pendingSync = operation;
			void operation.finally(() => {
				if (serialize) pendingMenuSyncCount -= 1;
				if (pendingSync === operation) pendingSync = null;
			}).catch(() => {});
			return operation;
		},
		setLastAppliedWindowLayout,
		isWindowPositionReady: () => initialWindowPositionReady,
		waitForPendingLayout: () => pendingSync ?? Promise.resolve(),
	};
}
