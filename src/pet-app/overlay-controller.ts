import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import type { PetRuntime } from "../runtime/pet-runtime";
import {
	getPetOverlayWorkArea,
	readPetOverlayPlacement,
	renewPetOverlayInputLease,
	syncPetOverlayWorkArea,
	writePetOverlayPlacement,
} from "../shell/pet-overlay-window";
import type { LogicalPointValue, PetWindowController } from "../shell/pet-window";
import type { PetControlSurface } from "./control-surface";
import { PET_IDLE_SAFE_INSET_PX, resolvePetLayoutContract } from "./layout";
import { startOverlayIdleRendererExperiment } from "./overlay-idle-animation-experiment";
import { startOverlayLeaseFreezeFixture } from "./overlay-lease-freeze-fixture";
import { resolvePetOverlayViewportPoint } from "./window-mode";

const LEASE_RENEWAL_INTERVAL_MS = 500;
const CURSOR_POLL_INTERVAL_MS = 25;
const WORK_AREA_REFRESH_INTERVAL_MS = 1_000;
const CROSS_DISPLAY_SYNC_INTERVAL_MS = 100;

interface OverlayControllerOptions {
	stage: HTMLElement;
	initialPetScale: number;
	onAnchorChanged(): void;
}

interface OverlayInputOptions {
	root: HTMLElement;
	windowController: PetWindowController;
	runtime: Pick<PetRuntime, "syncInteractivityFromCursor" | "setIdleAnimationRendererForExperiment">;
	controlSurface: Pick<PetControlSurface, "hasActivePointerGesture" | "rebaseOverlayDrag" | "cancelOverlayGesture">;
	interactiveOverlays: Set<HTMLElement>;
	releaseInteraction(): Promise<unknown>;
}

export async function createPetOverlayController({
	stage,
	initialPetScale,
	onAnchorChanged,
}: OverlayControllerOptions) {
	const sessionId = window.__zpetPetOverlaySessionId;
	if (typeof sessionId !== "number" || !Number.isSafeInteger(sessionId)) {
		throw new Error("Pet overlay session was not injected by the host");
	}
	let workArea = await getPetOverlayWorkArea(sessionId);
	const savedPlacement = await readPetOverlayPlacement(workArea.sessionId);
	const initialLayout = resolvePetLayoutContract(initialPetScale, false, "idle");
	const matchesMonitor = savedPlacement?.monitorName === workArea.monitorName
		&& savedPlacement.monitorPosition.x === workArea.monitorPosition.x
		&& savedPlacement.monitorPosition.y === workArea.monitorPosition.y;
	let anchor = matchesMonitor && savedPlacement ? savedPlacement.anchor : {
		x: Math.max(0, (workArea.size.width - initialLayout.subjectFrameSize.width) / 2),
		y: Math.max(0, workArea.size.height - initialLayout.subjectFrameSize.height - PET_IDLE_SAFE_INSET_PX),
	};
	const lifetime = new AbortController();
	let stopInput: (() => void) | undefined;

	function setAnchor(next: LogicalPointValue): void {
		if (lifetime.signal.aborted) return;
		const maxX = Math.max(0, Math.min(workArea.size.width, window.innerWidth) - stage.offsetWidth);
		const maxY = Math.max(0, Math.min(workArea.size.height, window.innerHeight) - stage.offsetHeight);
		anchor = {
			x: Math.max(0, Math.min(maxX, next.x)),
			y: Math.max(0, Math.min(maxY, next.y)),
		};
		stage.style.setProperty("--pet-overlay-pet-x", `${anchor.x}px`);
		stage.style.setProperty("--pet-overlay-pet-y", `${anchor.y}px`);
		stage.toggleAttribute("data-pet-overlay-bottom-edge", maxY - anchor.y < PET_IDLE_SAFE_INSET_PX);
		onAnchorChanged();
	}

	function onResize(): void {
		setAnchor(anchor);
	}

	function saveAnchor(): void {
		if (lifetime.signal.aborted) return;
		void writePetOverlayPlacement(workArea.sessionId, workArea.monitorName, workArea.monitorPosition, anchor)
			.catch((error) => recordOverlayWarning(
				"pet-overlay-placement-save-failed", "failed to save pet overlay placement", error,
			));
	}

	onResize();
	window.addEventListener("resize", onResize);
	window.addEventListener("beforeunload", dispose, { once: true });

	function dispose(): void {
		lifetime.abort();
		window.removeEventListener("resize", onResize);
		stopInput?.();
		void renewPetOverlayInputLease(workArea.sessionId, false).catch(() => {
			// The host can have invalidated the page session during unload.
		});
	}

	function startInput({
		root, windowController, runtime, controlSurface, interactiveOverlays, releaseInteraction,
	}: OverlayInputOptions) {
		if (lifetime.signal.aborted) return;
		let hostVisible = true;
		let visibilityRevision = 0;
		let requestedInteractive = false;
		let lastCursorSampleAt = -Infinity;
		let cursorPollRunning = false;
		let crossDisplaySyncAt = 0;
		let geometryRefreshRunning = false;
		let geometryQueue = Promise.resolve();

		const overlayVisible = () =>
			!lifetime.signal.aborted && hostVisible && document.visibilityState !== "hidden";
		const leaseRenewalAllowed = startOverlayLeaseFreezeFixture(() => {
			recordRendererDiagnostic({
				surface: "main",
				category: "pet-overlay-lease-frozen",
				severity: "warn",
				message: "pet overlay lease renewal frozen by the dev lease-freeze fixture",
				payload: { freezeAfterMs: Number(import.meta.env.VITE_ZPET_OVERLAY_LEASE_FREEZE_MS) },
			});
		}, lifetime.signal);

		windowController.setInteractive = async (interactive) => {
			requestedInteractive = interactive;
			if (lifetime.signal.aborted || (interactive && !overlayVisible()) || !leaseRenewalAllowed()) return;
			await renewPetOverlayInputLease(workArea.sessionId, interactive);
		};

		function renewLease(): void {
			// A running timer alone is not proof that hit testing is still responsive.
			if (!requestedInteractive || !leaseRenewalAllowed() || !overlayVisible()) return;
			if (performance.now() - lastCursorSampleAt > LEASE_RENEWAL_INTERVAL_MS) return;
			void renewPetOverlayInputLease(workArea.sessionId, true).catch((error) => recordOverlayWarning(
				"pet-overlay-input-lease-failed", "pet overlay input lease renewal failed", error,
			));
		}

		function refreshOverlayWorkArea(
			followCursor: boolean,
			cursor?: Awaited<ReturnType<PetWindowController["getCursorPosition"]>>,
		): Promise<LogicalPointValue | null> {
			const operation = geometryQueue.then(async () => {
				if (lifetime.signal.aborted) return null;
				const previousWorkArea = workArea;
				const previousAnchor = anchor;
				const nextWorkArea = await syncPetOverlayWorkArea(previousWorkArea.sessionId, followCursor);
				if (lifetime.signal.aborted) return null;
				workArea = nextWorkArea;
				const changedDisplay = nextWorkArea.monitorPosition.x !== previousWorkArea.monitorPosition.x
					|| nextWorkArea.monitorPosition.y !== previousWorkArea.monitorPosition.y;
				const geometryChanged = changedDisplay
					|| nextWorkArea.origin.x !== previousWorkArea.origin.x
					|| nextWorkArea.origin.y !== previousWorkArea.origin.y
					|| nextWorkArea.size.width !== previousWorkArea.size.width
					|| nextWorkArea.size.height !== previousWorkArea.size.height
					|| nextWorkArea.scaleFactor !== previousWorkArea.scaleFactor;
				let resolvedCursor = cursor;
				if (geometryChanged
					&& (controlSurface.hasActivePointerGesture() || (followCursor && changedDisplay))) {
					resolvedCursor = await windowController.getCursorPosition();
				}
				if (lifetime.signal.aborted) return null;
				const point = resolvedCursor ? resolvePetOverlayViewportPoint(resolvedCursor, nextWorkArea) : null;
				if (geometryChanged) {
					const dragRebased = point && controlSurface.hasActivePointerGesture()
						&& controlSurface.rebaseOverlayDrag(point);
					if (!dragRebased) {
						setAnchor({
							x: previousWorkArea.origin.x + previousAnchor.x - nextWorkArea.origin.x,
							y: previousWorkArea.origin.y + previousAnchor.y - nextWorkArea.origin.y,
						});
					}
				}
				return point;
			});
			geometryQueue = operation.then(() => undefined, () => undefined);
			return operation;
		}

		async function pollCursor(): Promise<void> {
			if (cursorPollRunning || !overlayVisible()) return;
			cursorPollRunning = true;
			const revision = visibilityRevision;
			try {
				const cursor = await windowController.getCursorPosition();
				if (revision !== visibilityRevision || !overlayVisible()) return;
				let point = resolvePetOverlayViewportPoint(cursor, workArea);
				if (!point) {
					if (requestedInteractive) await releaseInteraction();
					return;
				}
				const cursorOutsideOverlay = point.x < 0 || point.y < 0
					|| point.x >= window.innerWidth || point.y >= window.innerHeight;
				if (cursorOutsideOverlay && controlSurface.hasActivePointerGesture()
					&& Date.now() - crossDisplaySyncAt >= CROSS_DISPLAY_SYNC_INTERVAL_MS) {
					crossDisplaySyncAt = Date.now();
					point = await refreshOverlayWorkArea(true, cursor);
				}
				if (point && revision === visibilityRevision && overlayVisible()) {
					await runtime.syncInteractivityFromCursor(point);
					if (revision === visibilityRevision) lastCursorSampleAt = performance.now();
				}
			} catch {
				// No valid cursor sample. Let the host expire the previous lease.
				lastCursorSampleAt = -Infinity;
			} finally {
				cursorPollRunning = false;
			}
		}

		function pauseSampling(): void {
			visibilityRevision += 1;
			lastCursorSampleAt = -Infinity;
		}

		function handleVisibilityChange(): void {
			if (document.visibilityState === "hidden") {
				pauseSampling();
				controlSurface.cancelOverlayGesture();
				return;
			}
			void pollCursor();
		}

		const leaseTimer = window.setInterval(renewLease, LEASE_RENEWAL_INTERVAL_MS);
		const geometryTimer = window.setInterval(() => {
			if (geometryRefreshRunning || !overlayVisible()) return;
			geometryRefreshRunning = true;
			void refreshOverlayWorkArea(false)
				.catch((error) => recordOverlayWarning(
					"pet-overlay-geometry-refresh-failed", "failed to refresh pet overlay work-area geometry", error,
				))
				.finally(() => { geometryRefreshRunning = false; });
		}, WORK_AREA_REFRESH_INTERVAL_MS);
		const cursorTimer = window.setInterval(() => { void pollCursor(); }, CURSOR_POLL_INTERVAL_MS);
		const stopIdleRendererExperiment = startOverlayIdleRendererExperiment(
			(renderer) => runtime.setIdleAnimationRendererForExperiment(renderer), root, interactiveOverlays,
		);
		document.addEventListener("visibilitychange", handleVisibilityChange);

		stopInput = () => {
			pauseSampling();
			window.clearInterval(leaseTimer);
			window.clearInterval(geometryTimer);
			window.clearInterval(cursorTimer);
			stopIdleRendererExperiment();
			document.removeEventListener("visibilitychange", handleVisibilityChange);
		};

		return {
			setHostVisible(visible: boolean): void {
				hostVisible = visible;
				if (!visible) pauseSampling();
			},
		};
	}

	return {
		position: { getAnchor: () => ({ ...anchor }), setAnchor, saveAnchor },
		startInput,
	};
}

function recordOverlayWarning(category: string, message: string, error: unknown): void {
	recordRendererDiagnostic({ surface: "main", severity: "warn", category, message, error });
}
