import type { PetAppliedPetAction } from "./pet-applied-actions";
import type { PetIdleAnimationPolicy } from "./pet-performance-profile";
import type { PetMode } from "./pet-state";

interface PetIdleAnimationDriverClock {
	now: () => number;
	requestAnimationFrame: (callback: FrameRequestCallback) => number;
	cancelAnimationFrame: (handle: number) => void;
}

interface CreatePetIdleAnimationDriverOptions {
	stage: HTMLElement;
	policy: PetIdleAnimationPolicy;
	documentRef?: Pick<Document, "addEventListener" | "removeEventListener" | "visibilityState">;
	clock?: PetIdleAnimationDriverClock;
}

interface SyncPetIdleAnimationInput {
	mode: PetMode;
	appliedAction: PetAppliedPetAction | null;
}

export interface PetIdleAnimationDriver {
	attach(): void;
	detach(): void;
	sync(input: SyncPetIdleAnimationInput): void;
	setRenderingActive(active: boolean): void;
}

const IDLE_MOTION_ATTRIBUTE = "data-pet-idle-motion";
const IDLE_MOTION_MODE_ATTRIBUTE = "data-pet-idle-motion-mode";

function createDefaultClock(): PetIdleAnimationDriverClock {
	return {
		now: () => performance.now(),
		requestAnimationFrame: (callback) => window.requestAnimationFrame(callback),
		cancelAnimationFrame: (handle) => window.cancelAnimationFrame(handle),
	};
}

function isDocumentVisible(
	documentRef: CreatePetIdleAnimationDriverOptions["documentRef"],
): boolean {
	return !documentRef || documentRef.visibilityState !== "hidden";
}

function formatCssNumber(value: number): string {
	if (Math.abs(value) < 0.0001) {
		return "0";
	}

	return value.toFixed(4).replace(/\.?0+$/, "");
}

export function createPetIdleAnimationDriver({
	stage,
	policy,
	documentRef = typeof document === "undefined" ? undefined : document,
	clock = createDefaultClock(),
}: CreatePetIdleAnimationDriverOptions): PetIdleAnimationDriver {
	const frameIntervalMs = 1000 / Math.max(1, policy.targetFps);
	let attached = false;
	let activeRequested = false;
	let frameHandle: number | null = null;
	let lastFrameAt = Number.NEGATIVE_INFINITY;
	let startedAt = clock.now();
	let currentMode: PetMode = "idle";
	let renderingActive = true;

	function clearFrame(): void {
		if (frameHandle === null) {
			return;
		}

		clock.cancelAnimationFrame(frameHandle);
		frameHandle = null;
	}

	function clearMotionVars(): void {
		stage.style.removeProperty("--pet-idle-transform");
	}

	function setInactive(): void {
		clearFrame();
		stage.removeAttribute(IDLE_MOTION_ATTRIBUTE);
		stage.removeAttribute(IDLE_MOTION_MODE_ATTRIBUTE);
		clearMotionVars();
	}

	function writeFrame(timestamp: number): void {
		const elapsed = timestamp - startedAt;
		const breathe = Math.sin((elapsed / policy.breatheCycleMs) * Math.PI * 2);
		const sway = Math.sin((elapsed / policy.swayCycleMs) * Math.PI * 2);
		const translateY = -policy.translateYPx * ((breathe + 1) / 2);
		const scale = 1 + policy.scaleAmplitude * ((breathe + 1) / 2);
		const rotate = policy.rotateDeg * sway;

		stage.style.setProperty(
			"--pet-idle-transform",
			`translateY(${formatCssNumber(translateY)}px) rotate(${formatCssNumber(rotate)}deg) scale(${formatCssNumber(scale)})`,
		);
	}

	function tick(timestamp: number): void {
		frameHandle = null;

		if (!attached || !activeRequested || !renderingActive || !isDocumentVisible(documentRef)) {
			return;
		}

		if (timestamp - lastFrameAt >= frameIntervalMs - 0.5) {
			lastFrameAt = timestamp;
			writeFrame(timestamp);
		}

		frameHandle = clock.requestAnimationFrame(tick);
	}

	function ensureRunning(): void {
		if (
			!attached ||
			!activeRequested ||
			!renderingActive ||
			!policy.enabled ||
			!isDocumentVisible(documentRef)
		) {
			return;
		}

		stage.setAttribute(IDLE_MOTION_ATTRIBUTE, "active");
		stage.setAttribute(IDLE_MOTION_MODE_ATTRIBUTE, currentMode);

		if (frameHandle !== null) {
			return;
		}

		startedAt = clock.now();
		lastFrameAt = Number.NEGATIVE_INFINITY;
		writeFrame(startedAt);
		frameHandle = clock.requestAnimationFrame(tick);
	}

	function handleVisibilityChange(): void {
		if (!isDocumentVisible(documentRef)) {
			clearFrame();
			return;
		}

		ensureRunning();
	}

	return {
		attach(): void {
			if (attached) {
				return;
			}

			attached = true;
			documentRef?.addEventListener("visibilitychange", handleVisibilityChange);
			ensureRunning();
		},
		detach(): void {
			if (!attached) {
				return;
			}

			attached = false;
			documentRef?.removeEventListener("visibilitychange", handleVisibilityChange);
			setInactive();
		},
		sync({ mode, appliedAction }: SyncPetIdleAnimationInput): void {
			currentMode = mode;
			activeRequested = policy.enabled && appliedAction === null;

			if (!activeRequested) {
				setInactive();
				return;
			}

			ensureRunning();
		},
		setRenderingActive(active: boolean): void {
			if (renderingActive === active) {
				return;
			}

			renderingActive = active;

			if (!renderingActive) {
				setInactive();
				return;
			}

			ensureRunning();
		},
	};
}
