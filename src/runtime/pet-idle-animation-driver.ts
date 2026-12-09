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
	experiment?: PetIdleAnimationDriverExperiment;
	onExperimentEvent?: (event: Record<string, unknown>) => void;
	phaseOffset?: number;
	documentRef?: Pick<Document, "addEventListener" | "removeEventListener" | "visibilityState">;
	clock?: PetIdleAnimationDriverClock;
}

interface SyncPetIdleAnimationInput {
	mode: PetMode;
	appliedAction: PetAppliedPetAction | null;
	transitioning?: boolean;
}

export type PetIdleAnimationDriverExperiment = "raf" | "waapi" | "frozen";

export interface PetIdleAnimationExperimentSnapshot {
	mode: PetIdleAnimationDriverExperiment;
	active: boolean;
	renderer: PetIdleAnimationDriverExperiment | null;
	starts: number;
	stops: number;
	callbacks: number;
	writes: number;
	targetAnimationCount: number | null;
	policy: PetIdleAnimationPolicy;
}

export interface PetIdleAnimationDriver {
	attach(): void;
	detach(): void;
	sync(input: SyncPetIdleAnimationInput): void;
	setPolicy(policy: PetIdleAnimationPolicy): void;
	setRenderingActive(active: boolean): void;
	getExperimentSnapshot(): PetIdleAnimationExperimentSnapshot | null;
}

const IDLE_MOTION_ATTRIBUTE = "data-pet-idle-motion";
const IDLE_MOTION_MODE_ATTRIBUTE = "data-pet-idle-motion-mode";
const IDLE_TRANSFORM_PROPERTY = "--pet-idle-transform";
const NEUTRAL_TRANSFORM = "translateY(0) rotate(0deg) scale(1)";
const VISIBLE_MOTION_FRAME = '.pet-card__face[data-pet-face-visibility="visible"] .pet-motion-frame';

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

function getIdleTransform(
	policy: PetIdleAnimationPolicy,
	elapsed: number,
	phaseOffset: number,
): string {
	// Start at the neutral once-animation end pose, then inhale smoothly.
	const breatheElapsed = elapsed + phaseOffset * policy.breatheCycleMs;
	const swayElapsed = elapsed + phaseOffset * policy.swayCycleMs;
	const breathe = (1 - Math.cos((breatheElapsed / policy.breatheCycleMs) * Math.PI * 2)) / 2;
	const sway = Math.sin((swayElapsed / policy.swayCycleMs) * Math.PI * 2);
	const translateY = -policy.translateYPx * breathe;
	const scale = 1 + policy.scaleAmplitude * breathe;
	const rotate = policy.rotateDeg * sway;

	return `translateY(${formatCssNumber(translateY)}px) rotate(${formatCssNumber(rotate)}deg) scale(${formatCssNumber(scale)})`;
}

function greatestCommonDivisor(a: number, b: number): number {
	while (b !== 0) {
		[a, b] = [b, a % b];
	}
	return a;
}

function createIdleKeyframes(
	policy: PetIdleAnimationPolicy,
	phaseOffset: number,
): { frames: Keyframe[]; duration: number } {
	const { breatheCycleMs, swayCycleMs, rotateDeg } = policy;
	// Repeat only when both motions have returned to their starting phase.
	const cycleDivisor = greatestCommonDivisor(breatheCycleMs, swayCycleMs);
	const duration = rotateDeg === 0 ? breatheCycleMs : breatheCycleMs / cycleDivisor * swayCycleMs;
	// A 100 ms sampling interval bounds linear interpolation error below 0.005 px
	// and 0.003 degrees for the default policy. Web Animations interpolates between samples.
	const segmentCount = Math.ceil(duration / 100);
	const frames = Array.from({ length: segmentCount + 1 }, (_, index) => ({
		transform: getIdleTransform(policy, index / segmentCount * duration, phaseOffset),
	}));
	return { frames, duration };
}

export function createPetIdleAnimationDriver({
	stage,
	policy,
	experiment,
	onExperimentEvent,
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
	let currentAction: PetAppliedPetAction | null = null;
	let currentTransitioning = false;
	let renderingActive = true;
	let animation: Animation | null = null;
	let animationTarget: HTMLElement | null = null;
	let observedAnimationTarget: HTMLElement | null = null;
	let keyframes: ReturnType<typeof createIdleKeyframes> | undefined;
	let experimentRenderer: PetIdleAnimationDriverExperiment | null = null;
	const counts = experiment ? { starts: 0, stops: 0, callbacks: 0, writes: 0 } : null;

	function clearFrame(): void {
		if (frameHandle === null) {
			return;
		}

		clock.cancelAnimationFrame(frameHandle);
		frameHandle = null;
	}

	function stopDrivers(): void {
		const wasRunning = frameHandle !== null || animation !== null || experimentRenderer !== null;
		const stoppedRenderer = experimentRenderer ?? (frameHandle !== null ? experiment ?? null : null);
		clearFrame();
		animation?.cancel();
		animation = null;
		animationTarget = null;
		experimentRenderer = null;
		if (wasRunning && counts) {
			counts.stops += 1;
			if (stoppedRenderer) reportExperimentEvent("driver-stop", { stoppedRenderer });
		}
	}

	function setInactive(): void {
		stopDrivers();
		stage.removeAttribute(IDLE_MOTION_ATTRIBUTE);
		stage.removeAttribute(IDLE_MOTION_MODE_ATTRIBUTE);
		stage.style.removeProperty(IDLE_TRANSFORM_PROPERTY);
	}

	function recordStart(renderer: PetIdleAnimationDriverExperiment): void {
		if (counts) {
			counts.starts += 1;
			experimentRenderer = renderer;
			reportExperimentEvent("driver-start");
		}
	}

	function reportExperimentEvent(
		event: string,
		extra: Record<string, unknown> = {},
	): void {
		if (!counts) return;
		const snapshot = {
			...counts,
			mode: experiment,
			active: experimentRenderer !== null,
			renderer: experimentRenderer,
			targetAnimationCount: observedAnimationTarget
				? getTargetAnimationCount()
				: null,
			policy: { ...activePolicy },
		};
		onExperimentEvent?.({
			event,
			timestampMs: clock.now(),
			...snapshot,
			visible: renderingActive && isDocumentVisible(documentRef),
			activity: {
				mode: currentMode,
				actionId: currentAction?.reviewActionId ?? null,
				actionLabel: currentAction?.label ?? null,
				triggerType: currentAction?.triggerType ?? null,
				transitioning: currentTransitioning,
			},
			...extra,
		});
	}

	function getTargetAnimationCount(): number | null {
		const animations = observedAnimationTarget?.getAnimations?.();
		if (animations) {
			return animations.filter((item) => item.playState === "running" || item.pending).length;
		}
		return animation ? 1 : null;
	}

	function writeFrame(transform: string): void {
		stage.style.setProperty(IDLE_TRANSFORM_PROPERTY, transform);
		if (counts) counts.writes += 1;
	}

	function ensureWebAnimation(): void {
		const target = stage.querySelector<HTMLElement>(VISIBLE_MOTION_FRAME);
		if (animation && target === animationTarget) return;

		stopDrivers();
		if (!target || typeof target.animate !== "function") return;
		keyframes ??= createIdleKeyframes(activePolicy, phaseOffset);
		animation = target.animate(keyframes.frames, {
			duration: keyframes.duration,
			easing: "linear",
			fill: "both",
			iterations: Infinity,
		});
		animationTarget = target;
		observedAnimationTarget = target;
		recordStart("waapi");
	}

	function tick(timestamp: number): void {
		frameHandle = null;
		if (counts) counts.callbacks += 1;

		if (!attached || !activeRequested || !renderingActive || !isDocumentVisible(documentRef)) {
			return;
		}

		if (timestamp - lastFrameAt >= frameIntervalMs - 0.5) {
			lastFrameAt = timestamp;
			writeFrame(getIdleTransform(activePolicy, timestamp - startedAt, phaseOffset));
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

		if (activePolicy.cadence === "static" || experiment === "frozen") {
			if (experimentRenderer === "frozen") return;
			stopDrivers();
			writeFrame(NEUTRAL_TRANSFORM);
			recordStart("frozen");
			return;
		}

		if (experiment === "waapi") {
			ensureWebAnimation();
			return;
		}

		if (frameHandle !== null) {
			return;
		}

		startedAt = clock.now();
		lastFrameAt = Number.NEGATIVE_INFINITY;
		writeFrame(getIdleTransform(activePolicy, 0, phaseOffset));
		frameHandle = clock.requestAnimationFrame(tick);
		recordStart("raf");
	}

	function handleVisibilityChange(): void {
		if (!isDocumentVisible(documentRef)) {
			if (experiment) {
				setInactive();
			} else {
				clearFrame();
			}
			reportExperimentEvent("visibility", { source: "document" });
			return;
		}

		ensureRunning();
		reportExperimentEvent("visibility", { source: "document" });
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
		sync({ mode, appliedAction, transitioning = false }: SyncPetIdleAnimationInput): void {
			const previousActivity = `${currentMode}:${currentAction?.reviewActionId ?? ""}:${currentTransitioning}`;
			currentMode = mode;
			currentAction = appliedAction;
			currentTransitioning = transitioning;
			const nextActivity = `${currentMode}:${currentAction?.reviewActionId ?? ""}:${currentTransitioning}`;
			if (previousActivity !== nextActivity) reportExperimentEvent("activity");
			activeRequested = activePolicy.enabled && appliedAction === null && !(experiment && transitioning);

			if (!activeRequested) {
				setInactive();
				return;
			}

			ensureRunning();
		},
		setPolicy(policy: PetIdleAnimationPolicy): void {
			activePolicy = policy;
			frameIntervalMs = 1000 / Math.max(1, activePolicy.targetFps);
			keyframes = undefined;

			if (!activePolicy.enabled) {
				setInactive();
				return;
			}

			stopDrivers();
			ensureRunning();
		},
		getExperimentSnapshot(): PetIdleAnimationExperimentSnapshot | null {
			return experiment && counts
				? {
					...counts,
					mode: experiment,
					active: experimentRenderer !== null,
					renderer: experimentRenderer,
					targetAnimationCount: observedAnimationTarget
						? getTargetAnimationCount()
						: null,
					policy: { ...activePolicy },
				}
				: null;
		},
		setRenderingActive(active: boolean): void {
			if (renderingActive === active) {
				return;
			}

			renderingActive = active;

			if (!renderingActive) {
				setInactive();
				reportExperimentEvent("visibility", { source: "shell" });
				return;
			}

			ensureRunning();
			reportExperimentEvent("visibility", { source: "shell" });
		},
	};
}
