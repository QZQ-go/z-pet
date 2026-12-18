// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { adaptAppliedPetActionForMode } from "./pet-applied-actions";
import { createPetIdleAnimationDriver } from "./pet-idle-animation-driver";
import { DEFAULT_PET_IDLE_ANIMATION_POLICY } from "./pet-performance-profile";

function createClock() {
	let now = 0;
	let nextHandle = 1;
	const callbacks = new Map<number, FrameRequestCallback>();

	return {
		get now() {
			return now;
		},
		set now(value: number) {
			now = value;
		},
		requestAnimationFrame: vi.fn((callback: FrameRequestCallback) => {
			const handle = nextHandle;
			nextHandle += 1;
			callbacks.set(handle, callback);
			return handle;
		}),
		cancelAnimationFrame: vi.fn((handle: number) => {
			callbacks.delete(handle);
		}),
		flushFrame(timestamp: number) {
			const [handle, callback] = callbacks.entries().next().value ?? [];
			if (!handle || !callback) {
				return;
			}

			callbacks.delete(handle);
			callback(timestamp);
		},
		hasPendingFrame() {
			return callbacks.size > 0;
		},
	};
}

describe("pet idle animation driver", () => {
	it("starts the working handoff at neutral and immediately moves into breathing and sway", () => {
		const stage = document.createElement("div");
		const clock = createClock();
		const driver = createPetIdleAnimationDriver({
			stage,
			policy: DEFAULT_PET_IDLE_ANIMATION_POLICY,
			clock: {
				now: () => clock.now,
				requestAnimationFrame: clock.requestAnimationFrame,
				cancelAnimationFrame: clock.cancelAnimationFrame,
			},
		});
		driver.attach();
		driver.sync({ mode: "working", appliedAction: adaptAppliedPetActionForMode("expression-angry-pop", "working") });
		clock.now = 980;
		driver.sync({ mode: "working", appliedAction: null });
		expect(stage.style.getPropertyValue("--pet-idle-transform")).toBe("translateY(0px) rotate(0deg) scale(1)");
		clock.flushFrame(996);
		expect(stage.style.getPropertyValue("--pet-idle-transform")).not.toBe("translateY(0px) rotate(0deg) scale(1)");
		clock.flushFrame(980 + DEFAULT_PET_IDLE_ANIMATION_POLICY.breatheCycleMs / 2);
		expect(stage.style.getPropertyValue("--pet-idle-transform")).toContain("translateY(-4px)");
		expect(stage.style.getPropertyValue("--pet-idle-transform")).toContain("scale(1.018)");
		driver.detach();
	});

	it("supports a preview phase offset while preserving the base idle profile", () => {
		const stage = document.createElement("div");
		const clock = createClock();
		const driver = createPetIdleAnimationDriver({
			stage,
			policy: DEFAULT_PET_IDLE_ANIMATION_POLICY,
			phaseOffset: 0.25,
			clock: {
				now: () => clock.now,
				requestAnimationFrame: clock.requestAnimationFrame,
				cancelAnimationFrame: clock.cancelAnimationFrame,
			},
		});
		driver.sync({ mode: "idle", appliedAction: null });
		driver.attach();
		expect(stage.style.getPropertyValue("--pet-idle-transform")).toBe(
			"translateY(-2px) rotate(1.6deg) scale(1.009)",
		);
		clock.flushFrame(DEFAULT_PET_IDLE_ANIMATION_POLICY.breatheCycleMs / 4);
		expect(stage.style.getPropertyValue("--pet-idle-transform")).toContain("translateY(-4px)");
		expect(stage.style.getPropertyValue("--pet-idle-transform")).toContain("scale(1.018)");
		driver.detach();
	});

	it("activates continuous idle motion and writes motion CSS variables", () => {
		const stage = document.createElement("div");
		const clock = createClock();
		const driver = createPetIdleAnimationDriver({
			stage,
			policy: { ...DEFAULT_PET_IDLE_ANIMATION_POLICY, targetFps: 30 },
			clock: {
				now: () => clock.now,
				requestAnimationFrame: clock.requestAnimationFrame,
				cancelAnimationFrame: clock.cancelAnimationFrame,
			},
		});

		driver.sync({ mode: "idle", appliedAction: null });
		driver.attach();

		expect(stage.dataset.petIdleMotion).toBe("active");
		expect(stage.dataset.petIdleMotionMode).toBe("idle");
		expect(stage.style.getPropertyValue("--pet-idle-transform")).toContain("scale(");
		expect(clock.requestAnimationFrame).toHaveBeenCalledTimes(1);

		clock.flushFrame(34);

		expect(stage.style.getPropertyValue("--pet-idle-transform")).toContain("translateY(");
		expect(clock.hasPendingFrame()).toBe(true);
	});

	it("labels the 30 fps rAF comparison arm and applies its frame interval", () => {
		const stage = document.createElement("div");
		const clock = createClock();
		const driver = createPetIdleAnimationDriver({
			stage,
			policy: { ...DEFAULT_PET_IDLE_ANIMATION_POLICY, targetFps: 30 },
			experiment: "raf30",
			clock: {
				now: () => clock.now,
				requestAnimationFrame: clock.requestAnimationFrame,
				cancelAnimationFrame: clock.cancelAnimationFrame,
			},
		});

		driver.sync({ mode: "idle", appliedAction: null });
		driver.attach();
		clock.flushFrame(16);
		clock.flushFrame(34);
		const thirtyFourMsTransform = stage.style.getPropertyValue("--pet-idle-transform");
		clock.flushFrame(50);
		expect(stage.style.getPropertyValue("--pet-idle-transform")).not.toBe(thirtyFourMsTransform);
		expect(driver.getExperimentSnapshot()).toMatchObject({
			mode: "raf30",
			renderer: "raf",
			policy: { targetFps: 30 },
		});
		driver.detach();
	});

	it("falls back to one rAF loop when the WAAPI target is unavailable", () => {
		const stage = document.createElement("div");
		const clock = createClock();
		const driver = createPetIdleAnimationDriver({
			stage,
			policy: DEFAULT_PET_IDLE_ANIMATION_POLICY,
			preferredRenderer: "waapi",
			clock: {
				now: () => clock.now,
				requestAnimationFrame: clock.requestAnimationFrame,
				cancelAnimationFrame: clock.cancelAnimationFrame,
			},
		});

		driver.sync({ mode: "idle", appliedAction: null });
		driver.attach();

		expect(stage.dataset.petIdleDriver).toBe("raf");
		expect(clock.hasPendingFrame()).toBe(true);
		driver.sync({ mode: "idle", appliedAction: null });
		expect(clock.requestAnimationFrame).toHaveBeenCalledTimes(1);
		clock.flushFrame(17);
		expect(clock.hasPendingFrame()).toBe(true);
		driver.detach();
	});

	it.each(["missing", "throws"] as const)("falls back to rAF when target.animate %s", (failure) => {
		const stage = document.createElement("div");
		stage.innerHTML = '<div class="pet-card__face" data-pet-face-visibility="visible"><div class="pet-motion-frame"></div></div>';
		const target = stage.querySelector<HTMLElement>(".pet-motion-frame")!;
		if (failure === "throws") {
			Object.defineProperty(target, "animate", {
				value: vi.fn(() => { throw new Error("unsupported animation"); }),
			});
		}
		const clock = createClock();
		const driver = createPetIdleAnimationDriver({
			stage,
			policy: DEFAULT_PET_IDLE_ANIMATION_POLICY,
			preferredRenderer: "waapi",
			clock: {
				now: () => clock.now,
				requestAnimationFrame: clock.requestAnimationFrame,
				cancelAnimationFrame: clock.cancelAnimationFrame,
			},
		});

		driver.sync({ mode: "idle", appliedAction: null });
		driver.attach();

		expect(stage.dataset.petIdleDriver).toBe("raf");
		expect(clock.hasPendingFrame()).toBe(true);
		driver.detach();
	});

	it("cancels and recreates one production WAAPI animation across visibility and profile changes", () => {
		const stage = document.createElement("div");
		stage.innerHTML = '<div class="pet-card__face" data-pet-face-visibility="visible"><div class="pet-motion-frame"></div></div>';
		const target = stage.querySelector<HTMLElement>(".pet-motion-frame")!;
		let activeAnimations = 0;
		const cancel = vi.fn(() => { activeAnimations = 0; });
		const animate = vi.fn(() => {
			activeAnimations += 1;
			return { cancel } as unknown as Animation;
		});
		Object.defineProperty(target, "animate", { value: animate });
		Object.defineProperty(target, "getAnimations", {
			value: () => Array.from({ length: activeAnimations }, () => ({ playState: "running" as AnimationPlayState })),
		});
		const documentRef = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState });
		const clock = createClock();
		const driver = createPetIdleAnimationDriver({
			stage,
			policy: DEFAULT_PET_IDLE_ANIMATION_POLICY,
			preferredRenderer: "waapi",
			documentRef,
			clock: {
				now: () => clock.now,
				requestAnimationFrame: clock.requestAnimationFrame,
				cancelAnimationFrame: clock.cancelAnimationFrame,
			},
		});

		driver.sync({ mode: "idle", appliedAction: null });
		driver.attach();
		driver.sync({ mode: "idle", appliedAction: null });
		expect(animate).toHaveBeenCalledTimes(1);
		expect(activeAnimations).toBe(1);

		documentRef.visibilityState = "hidden";
		documentRef.dispatchEvent(new Event("visibilitychange"));
		expect(cancel).toHaveBeenCalledTimes(1);
		expect(activeAnimations).toBe(0);
		documentRef.visibilityState = "visible";
		documentRef.dispatchEvent(new Event("visibilitychange"));
		expect(animate).toHaveBeenCalledTimes(2);
		expect(activeAnimations).toBe(1);

		driver.setPolicy(DEFAULT_PET_IDLE_ANIMATION_POLICY, "raf");
		expect(cancel).toHaveBeenCalledTimes(2);
		expect(stage.dataset.petIdleDriver).toBe("raf");
		expect(clock.hasPendingFrame()).toBe(true);
		driver.setPolicy(DEFAULT_PET_IDLE_ANIMATION_POLICY, "waapi");
		expect(animate).toHaveBeenCalledTimes(3);
		expect(activeAnimations).toBe(1);
		expect(clock.hasPendingFrame()).toBe(false);
		driver.detach();
		expect(cancel).toHaveBeenCalledTimes(3);
	});

	it("stops and clears motion state while an applied action owns motion", () => {
		const stage = document.createElement("div");
		const clock = createClock();
		const driver = createPetIdleAnimationDriver({
			stage,
			policy: DEFAULT_PET_IDLE_ANIMATION_POLICY,
			clock: {
				now: () => clock.now,
				requestAnimationFrame: clock.requestAnimationFrame,
				cancelAnimationFrame: clock.cancelAnimationFrame,
			},
		});

		driver.attach();
		driver.sync({ mode: "idle", appliedAction: null });
		const appliedAction = adaptAppliedPetActionForMode("happy-sway", "feedback-head-pat");

		if (!appliedAction) {
			throw new Error("Expected test applied action to resolve");
		}

		driver.sync({ mode: "feedback-head-pat", appliedAction });

		expect(stage.hasAttribute("data-pet-idle-motion")).toBe(false);
		expect(stage.style.getPropertyValue("--pet-idle-transform")).toBe("");
		expect(clock.cancelAnimationFrame).toHaveBeenCalled();
	});

	it("clears animation frames on detach", () => {
		const stage = document.createElement("div");
		const clock = createClock();
		const driver = createPetIdleAnimationDriver({
			stage,
			policy: DEFAULT_PET_IDLE_ANIMATION_POLICY,
			clock: {
				now: () => clock.now,
				requestAnimationFrame: clock.requestAnimationFrame,
				cancelAnimationFrame: clock.cancelAnimationFrame,
			},
		});

		driver.sync({ mode: "idle", appliedAction: null });
		driver.attach();
		driver.detach();

		expect(stage.hasAttribute("data-pet-idle-motion")).toBe(false);
		expect(clock.cancelAnimationFrame).toHaveBeenCalled();
	});

	it("pauses and resumes idle frames from the shell rendering-active signal", () => {
		const stage = document.createElement("div");
		const clock = createClock();
		const driver = createPetIdleAnimationDriver({
			stage,
			policy: DEFAULT_PET_IDLE_ANIMATION_POLICY,
			clock: {
				now: () => clock.now,
				requestAnimationFrame: clock.requestAnimationFrame,
				cancelAnimationFrame: clock.cancelAnimationFrame,
			},
		});

		driver.sync({ mode: "idle", appliedAction: null });
		driver.attach();
		driver.setRenderingActive(false);

		expect(stage.hasAttribute("data-pet-idle-motion")).toBe(false);
		expect(clock.cancelAnimationFrame).toHaveBeenCalled();
		expect(clock.hasPendingFrame()).toBe(false);

		clock.now = 120;
		driver.setRenderingActive(true);

		expect(stage.dataset.petIdleMotion).toBe("active");
		expect(stage.style.getPropertyValue("--pet-idle-transform")).toContain("scale(");
		expect(clock.hasPendingFrame()).toBe(true);
	});

	it("updates the active idle policy without detaching the driver", () => {
		const stage = document.createElement("div");
		const clock = createClock();
		const driver = createPetIdleAnimationDriver({
			stage,
			policy: { ...DEFAULT_PET_IDLE_ANIMATION_POLICY, translateYPx: 4 },
			clock: {
				now: () => clock.now,
				requestAnimationFrame: clock.requestAnimationFrame,
				cancelAnimationFrame: clock.cancelAnimationFrame,
			},
		});

		driver.sync({ mode: "idle", appliedAction: null });
		driver.attach();
		driver.setPolicy({
			...DEFAULT_PET_IDLE_ANIMATION_POLICY,
			translateYPx: 1,
			targetFps: 15,
		});

		expect(clock.cancelAnimationFrame).toHaveBeenCalled();
		expect(stage.style.getPropertyValue("--pet-idle-transform")).toContain(
			"translateY(",
		);
		expect(clock.hasPendingFrame()).toBe(true);
	});

	it("writes a static idle pose once without keeping a frame loop", () => {
		const stage = document.createElement("div");
		const clock = createClock();
		const driver = createPetIdleAnimationDriver({
			stage,
			policy: {
				...DEFAULT_PET_IDLE_ANIMATION_POLICY,
				cadence: "static",
				targetFps: 1,
			},
			clock: {
				now: () => clock.now,
				requestAnimationFrame: clock.requestAnimationFrame,
				cancelAnimationFrame: clock.cancelAnimationFrame,
			},
		});

		driver.sync({ mode: "idle", appliedAction: null });
		driver.attach();

		expect(stage.dataset.petIdleMotion).toBe("active");
		expect(stage.style.getPropertyValue("--pet-idle-transform")).toBe(
			"translateY(0) rotate(0deg) scale(1)",
		);
		expect(clock.requestAnimationFrame).not.toHaveBeenCalled();
		expect(clock.hasPendingFrame()).toBe(false);
	});

	it.each(["raf", "frozen"] as const)("measures %s callbacks and writes independently", (experiment) => {
		const stage = document.createElement("div");
		const clock = createClock();
		const driver = createPetIdleAnimationDriver({
			stage,
			experiment,
			policy: { ...DEFAULT_PET_IDLE_ANIMATION_POLICY, targetFps: 30 },
			clock: {
				now: () => clock.now,
				requestAnimationFrame: clock.requestAnimationFrame,
				cancelAnimationFrame: clock.cancelAnimationFrame,
			},
		});
		driver.sync({ mode: "idle", appliedAction: null });
		driver.attach();
		driver.sync({ mode: "idle", appliedAction: null });
		clock.flushFrame(17);
		clock.flushFrame(34);
		clock.flushFrame(51);

		expect(driver.getExperimentSnapshot()).toMatchObject({
			mode: experiment,
			renderer: experiment,
			active: true,
			starts: 1,
			callbacks: experiment === "raf" ? 3 : 0,
			writes: experiment === "raf" ? 3 : 1,
		});
		driver.detach();
		expect(driver.getExperimentSnapshot()).toMatchObject({
			active: false,
			renderer: null,
			starts: 1,
		});
	});

	it("reports idle-driver lifecycle events with cumulative counts and animation instance state", () => {
		const stage = document.createElement("div");
		stage.innerHTML = '<div class="pet-card__face" data-pet-face-visibility="visible"><div class="pet-motion-frame"></div></div>';
		const target = stage.querySelector<HTMLElement>(".pet-motion-frame")!;
		let animationCount = 0;
		const cancel = vi.fn(() => { animationCount = 0; });
		Object.defineProperty(target, "animate", {
			value: vi.fn(() => {
				animationCount = 2;
				return { cancel };
			}),
		});
		Object.defineProperty(target, "getAnimations", {
			value: vi.fn(() => Array.from({ length: animationCount }, () => ({ playState: "running" as AnimationPlayState }))),
		});
		const events: Record<string, unknown>[] = [];
		const driver = createPetIdleAnimationDriver({
			stage,
			policy: DEFAULT_PET_IDLE_ANIMATION_POLICY,
			experiment: "waapi",
			onExperimentEvent: (event) => events.push(event),
		});

		driver.sync({ mode: "idle", appliedAction: null });
		driver.attach();
		const action = adaptAppliedPetActionForMode("happy-sway", "free-activity");
		driver.sync({ mode: "free-activity", appliedAction: action });
		driver.sync({ mode: "idle", appliedAction: null });

		expect(events.map((event) => event.event)).toEqual([
			"driver-start", "activity", "driver-stop", "activity", "driver-start",
		]);
		expect(events[0]).toMatchObject({
			active: true,
			renderer: "waapi",
			starts: 1,
			stops: 0,
			targetAnimationCount: 2,
			visible: true,
		});
		expect(events[1]).toMatchObject({
			activity: {
				mode: "free-activity",
				actionId: "happy-sway",
				actionLabel: "快乐摇摆",
				triggerType: "automatic",
			},
		});
		expect(cancel).toHaveBeenCalledTimes(1);
		driver.setRenderingActive(false);
		expect(events[6]).toMatchObject({
			event: "visibility",
			visible: false,
			active: false,
			renderer: null,
			starts: 2,
			stops: 2,
			targetAnimationCount: 0,
		});
		driver.setRenderingActive(true);
		expect(events[8]).toMatchObject({
			event: "visibility",
			visible: true,
			active: true,
			renderer: "waapi",
			starts: 3,
			stops: 2,
			targetAnimationCount: 2,
		});
		driver.detach();
	});
});
