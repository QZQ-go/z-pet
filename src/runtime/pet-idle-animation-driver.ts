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
	preferredRenderer?: PetIdleAnimationRenderer;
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

export type PetIdleAnimationRenderer = "raf" | "waapi";
export type PetIdleAnimationDriverExperiment = PetIdleAnimationRenderer | "raf30" | "frozen";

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
	setPolicy(policy: PetIdleAnimationPolicy, preferredRenderer?: PetIdleAnimationRenderer): void;
	setRenderingActive(active: boolean): void;
	getExperimentSnapshot(): PetIdleAnimationExperimentSnapshot | null;
}

const IDLE_MOTION_ATTRIBUTE = "data-pet-idle-motion";
const IDLE_MOTION_MODE_ATTRIBUTE = "data-pet-idle-motion-mode";
const IDLE_MOTION_DRIVER_ATTRIBUTE = "data-pet-idle-driver";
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
	preferredRenderer: initialPreferredRenderer = "raf",
	onExperimentEvent,
	phaseOffset: requestedPhaseOffset,
	documentRef = typeof document === "undefined" ? undefined : document,
	clock = createDefaultClock(),
}: CreatePetIdleAnimationDriverOptions): PetIdleAnimationDriver {
	let activePolicy = policy;
	let preferredRenderer = initialPreferredRenderer;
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
	let lastWaapiAttemptTarget: HTMLElement | null | undefined;
	let observedAnimationTarget: HTMLElement | null = null;
	let keyframes: ReturnType<typeof createIdleKeyframes> | undefined;
	let currentRenderer: PetIdleAnimationDriverExperiment | null = null;
	const counts = experiment ? { starts: 0, stops: 0, callbacks: 0, writes: 0 } : null;

	function clearFrame(): void {
		if (frameHandle === null) {
			return;
		}

		clock.cancelAnimationFrame(frameHandle);
		frameHandle = null;
	}

	function stopDrivers(): void {
		const stoppedRenderer = currentRenderer;
		clearFrame();
		animation?.cancel();
		animation = null;
		animationTarget = null;
		currentRenderer = null;
		stage.removeAttribute(IDLE_MOTION_DRIVER_ATTRIBUTE);
		stage.style.removeProperty(IDLE_TRANSFORM_PROPERTY);
		if (stoppedRenderer && counts) {
			counts.stops += 1;
			if (onExperimentEvent) reportExperimentEvent("driver-stop", { stoppedRenderer });
		}
	}

	function setInactive(): void {
		stopDrivers();
		stage.removeAttribute(IDLE_MOTION_ATTRIBUTE);
		stage.removeAttribute(IDLE_MOTION_MODE_ATTRIBUTE);
	}

	function recordStart(renderer: PetIdleAnimationDriverExperiment): void {
		currentRenderer = renderer;
		stage.setAttribute(IDLE_MOTION_DRIVER_ATTRIBUTE, renderer);
		if (counts) {
			counts.starts += 1;
			reportExperimentEvent("driver-start");
		}
	}

	function isWaapiPreferred(): boolean {
		return (experiment ?? preferredRenderer) === "waapi";
	}

	function reportExperimentEvent(
		event: string,
		extra: Record<string, unknown> = {},
	): void {
		if (!onExperimentEvent || !counts) return;
		const snapshot = {
			...counts,
			mode: experiment,
			active: currentRenderer !== null,
			renderer: currentRenderer,
			targetAnimationCount: observedAnimationTarget
				? getTargetAnimationCount()
				: null,
			policy: { ...activePolicy },
		};
		onExperimentEvent({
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
		if (currentRenderer === "raf" && lastWaapiAttemptTarget === target) return;

		stopDrivers();
		lastWaapiAttemptTarget = target;
		if (target && typeof target.animate === "function") {
			keyframes ??= createIdleKeyframes(activePolicy, phaseOffset);
			try {
				animation = target.animate(keyframes.frames, {
					duration: keyframes.duration,
					easing: "linear",
					fill: "both",
					iterations: Infinity,
				});
			} catch {
				// An unsupported animation falls through to the existing frame loop.
			}
			if (animation) {
				animationTarget = target;
				observedAnimationTarget = target;
				recordStart("waapi");
				return;
			}
		}

		startRaf();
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

	function startRaf(): void {
		if (frameHandle !== null) return;
		startedAt = clock.now();
		lastFrameAt = Number.NEGATIVE_INFINITY;
		writeFrame(getIdleTransform(activePolicy, 0, phaseOffset));
		frameHandle = clock.requestAnimationFrame(tick);
		recordStart("raf");
	}

	function ensureRunning(): void {
		if (
			!attached ||
			!activeRequested ||
			!renderingActive ||
			!activePolicy.enabled ||
			(currentTransitioning && isWaapiPreferred()) ||
			!isDocumentVisible(documentRef)
		) {
			return;
		}

		stage.setAttribute(IDLE_MOTION_ATTRIBUTE, "active");
		stage.setAttribute(IDLE_MOTION_MODE_ATTRIBUTE, currentMode);

		if (activePolicy.cadence === "static" || experiment === "frozen") {
			if (currentRenderer === "frozen") return;
			stopDrivers();
			writeFrame(NEUTRAL_TRANSFORM);
			recordStart("frozen");
			return;
		}

		if (isWaapiPreferred()) {
			ensureWebAnimation();
			return;
		}

		if (currentRenderer === "raf" && frameHandle !== null) return;
		stopDrivers();
		startRaf();
	}

	function handleVisibilityChange(): void {
		if (!isDocumentVisible(documentRef)) {
			setInactive();
			if (onExperimentEvent) reportExperimentEvent("visibility", { source: "document" });
			return;
		}

		ensureRunning();
		if (onExperimentEvent) reportExperimentEvent("visibility", { source: "document" });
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
			const previousMode = currentMode;
			currentMode = mode;
			if (onExperimentEvent) {
				const activityChanged = previousMode !== mode
					|| (currentAction?.reviewActionId ?? "") !== (appliedAction?.reviewActionId ?? "")
					|| currentTransitioning !== transitioning;
				currentAction = appliedAction;
				if (activityChanged) {
					currentTransitioning = transitioning;
					reportExperimentEvent("activity");
				}
			}
			currentTransitioning = transitioning;
			activeRequested = appliedAction === null;

			if (!activeRequested || !activePolicy.enabled || (currentTransitioning && isWaapiPreferred())) {
				setInactive();
				return;
			}

			ensureRunning();
		},
		setPolicy(policy: PetIdleAnimationPolicy, nextPreferredRenderer?: PetIdleAnimationRenderer): void {
			activePolicy = policy;
			if (nextPreferredRenderer) preferredRenderer = nextPreferredRenderer;
			frameIntervalMs = 1000 / Math.max(1, activePolicy.targetFps);
			keyframes = undefined;
			lastWaapiAttemptTarget = undefined;

			if (!activePolicy.enabled || (currentTransitioning && isWaapiPreferred())) {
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
					active: currentRenderer !== null,
					renderer: currentRenderer,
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
				if (onExperimentEvent) reportExperimentEvent("visibility", { source: "shell" });
				return;
			}

			ensureRunning();
			if (onExperimentEvent) reportExperimentEvent("visibility", { source: "shell" });
		},
	};
}
