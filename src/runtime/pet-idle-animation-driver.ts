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
	phaseOffset?: number;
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
	setPolicy(policy: PetIdleAnimationPolicy): void;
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

function normalizePhaseOffset(value: number | undefined): number {
	if (value === undefined || !Number.isFinite(value)) {
		return 0;
	}

	const phase = value % 1;
	return phase < 0 ? phase + 1 : phase;
}

export function createPetIdleAnimationDriver({
	stage,
	policy,
	phaseOffset: requestedPhaseOffset,
	documentRef = typeof document === "undefined" ? undefined : document,
	clock = createDefaultClock(),
}: CreatePetIdleAnimationDriverOptions): PetIdleAnimationDriver {
	let activePolicy = policy;
	const phaseOffset = normalizePhaseOffset(requestedPhaseOffset);
	let frameIntervalMs = 1000 / Math.max(1, activePolicy.targetFps);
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
		if (activePolicy.cadence === "static") {
			stage.style.setProperty(
				"--pet-idle-transform",
				"translateY(0) rotate(0deg) scale(1)",
			);
			return;
		}

		// Start at the neutral once-animation end pose, then inhale smoothly.
		const breatheElapsed = elapsed + phaseOffset * activePolicy.breatheCycleMs;
		const swayElapsed = elapsed + phaseOffset * activePolicy.swayCycleMs;
		const breathe = (1 - Math.cos((breatheElapsed / activePolicy.breatheCycleMs) * Math.PI * 2)) / 2;
		const sway = Math.sin((swayElapsed / activePolicy.swayCycleMs) * Math.PI * 2);
		const translateY = -activePolicy.translateYPx * breathe;
		const scale = 1 + activePolicy.scaleAmplitude * breathe;
		const rotate = activePolicy.rotateDeg * sway;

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
			!activePolicy.enabled ||
			!isDocumentVisible(documentRef)
		) {
			return;
		}

		stage.setAttribute(IDLE_MOTION_ATTRIBUTE, "active");
		stage.setAttribute(IDLE_MOTION_MODE_ATTRIBUTE, currentMode);

		if (activePolicy.cadence === "static") {
			clearFrame();
			writeFrame(clock.now());
			return;
		}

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
			activeRequested = activePolicy.enabled && appliedAction === null;

			if (!activeRequested) {
				setInactive();
				return;
			}

			ensureRunning();
		},
		setPolicy(policy: PetIdleAnimationPolicy): void {
			activePolicy = policy;
			frameIntervalMs = 1000 / Math.max(1, activePolicy.targetFps);

			if (!activePolicy.enabled) {
				setInactive();
				return;
			}

			clearFrame();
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
