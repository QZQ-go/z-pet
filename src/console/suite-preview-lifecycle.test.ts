// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PetAssetGeometrySnapshot } from "../asset-store/pet-asset-geometry";
import { DEFAULT_PET_IDLE_ANIMATION_POLICY } from "../runtime/pet-performance-profile";
import { renderConsolePetPreviewStage } from "./pet-preview-stage";
import {
	mountSuitePreviewMotion,
	resolveSuitePreviewPhase,
	SUITE_PREVIEW_MOTION_STATE_ATTRIBUTE,
	SUITE_PREVIEW_STAGE_ATTRIBUTE,
	type SuitePreviewMotionOptions,
} from "./suite-preview-lifecycle";

const mountedControllers: Array<{ disconnect: () => void }> = [];
let nextAnimationFrameId = 1;

class FakeIntersectionObserver {
	static instances: FakeIntersectionObserver[] = [];

	readonly observed = new Set<Element>();
	readonly root: Element | null;
	disconnected = false;

	constructor(
		private readonly callback: IntersectionObserverCallback,
		options?: IntersectionObserverInit,
	) {
		this.root = (options?.root as Element | null) ?? null;
		FakeIntersectionObserver.instances.push(this);
	}

	observe(target: Element): void {
		this.observed.add(target);
	}

	unobserve(target: Element): void {
		this.observed.delete(target);
	}

	disconnect(): void {
		this.disconnected = true;
		this.observed.clear();
	}

	takeRecords(): IntersectionObserverEntry[] {
		return [];
	}

	emit(target: Element, isIntersecting: boolean): void {
		this.callback(
			[{ target, isIntersecting } as unknown as IntersectionObserverEntry],
			this as unknown as IntersectionObserver,
		);
	}
}

interface StubMotionQuery {
	matches: boolean;
	media: string;
	addEventListener: (type: string, listener: () => void) => void;
	removeEventListener: (type: string, listener: () => void) => void;
	setMatches: (matches: boolean) => void;
}

function stubReducedMotionQuery(initialMatches: boolean): StubMotionQuery {
	const listeners = new Set<() => void>();
	const query: StubMotionQuery = {
		matches: initialMatches,
		media: "(prefers-reduced-motion: reduce)",
		addEventListener: (_type, listener) => {
			listeners.add(listener);
		},
		removeEventListener: (_type, listener) => {
			listeners.delete(listener);
		},
		setMatches: (matches) => {
			query.matches = matches;
			listeners.forEach((listener) => listener());
		},
	};

	vi.stubGlobal("matchMedia", () => query);
	return query;
}

function renderStageMarkup(suiteId: string): string {
	return renderConsolePetPreviewStage({
		slot: "idle",
		name: `${suiteId} 静息状态预览`,
		previewSrc: `data:image/png;base64,${suiteId}`,
		stageClassName: "pet-console-suite-card__preview-stage",
		stageAttributes: {
			[SUITE_PREVIEW_STAGE_ATTRIBUTE]: suiteId,
			[SUITE_PREVIEW_MOTION_STATE_ATTRIBUTE]: "paused",
		},
		imageClassName: "pet-console-suite-card__preview-image",
	});
}

function mountSuiteCards(suiteIds: readonly string[]): HTMLElement {
	const root = document.createElement("div");
	const main = document.createElement("div");
	main.setAttribute("data-console-main-scroll", "");
	const list = document.createElement("div");
	main.append(list);
	root.append(main);

	suiteIds.forEach((suiteId) => {
		const card = document.createElement("article");
		card.innerHTML = renderStageMarkup(suiteId);
		list.append(card);
	});

	document.body.append(root);
	return root;
}

function getStage(root: HTMLElement, suiteId: string): HTMLElement {
	const stage = root.querySelector<HTMLElement>(
		`[${SUITE_PREVIEW_STAGE_ATTRIBUTE}="${suiteId}"]`,
	);
	if (!stage) {
		throw new Error(`Missing preview stage for ${suiteId}`);
	}
	return stage;
}

function markImageReady(stage: HTMLElement, naturalWidth = 320): HTMLImageElement {
	const image = stage.querySelector("img");
	if (!image) {
		throw new Error("Missing preview image");
	}

	Object.defineProperty(image, "complete", { configurable: true, value: true });
	Object.defineProperty(image, "naturalWidth", {
		configurable: true,
		value: naturalWidth,
	});
	return image;
}

function isPlaying(stage: HTMLElement): boolean {
	return stage.getAttribute("data-pet-idle-motion") === "active";
}

let documentVisibility: DocumentVisibilityState = "visible";

function setDocumentVisibility(next: DocumentVisibilityState): void {
	documentVisibility = next;
	document.dispatchEvent(new Event("visibilitychange"));
}

function mountDefault(
	root: HTMLElement,
	options: Partial<Pick<SuitePreviewMotionOptions, "performancePowerMode" | "resolveGeometry">> = {},
) {
	const controller = new AbortController();
	const mounted = mountSuitePreviewMotion({
		root,
		signal: controller.signal,
		performancePowerMode: options.performancePowerMode ?? "default",
		idleAnimationPolicy: DEFAULT_PET_IDLE_ANIMATION_POLICY,
		resolveGeometry: options.resolveGeometry,
	});
	mountedControllers.push(mounted);
	return { abort: () => controller.abort(), ...mounted };
}

function currentObserver(): FakeIntersectionObserver {
	const instances = FakeIntersectionObserver.instances;
	const observer = instances[instances.length - 1];
	if (!observer) {
		throw new Error("Expected an IntersectionObserver instance");
	}
	return observer;
}

describe("resolveSuitePreviewPhase", () => {
	it("derives a stable phase inside one cycle per suite identity", () => {
		const phase = resolveSuitePreviewPhase("suite-bunny");

		expect(phase).toBe(resolveSuitePreviewPhase("suite-bunny"));
		expect(phase).toBeGreaterThanOrEqual(0);
		expect(phase).toBeLessThan(1);
		expect(resolveSuitePreviewPhase("suite-fox")).not.toBe(phase);
	});
});

describe("mountSuitePreviewMotion", () => {
	beforeEach(() => {
		documentVisibility = "visible";
		Object.defineProperty(document, "visibilityState", {
			configurable: true,
			get: () => documentVisibility,
		});
		FakeIntersectionObserver.instances = [];
		nextAnimationFrameId = 1;
		vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
		vi.stubGlobal("requestAnimationFrame", () => nextAnimationFrameId++);
		vi.stubGlobal("cancelAnimationFrame", vi.fn());
	});

	afterEach(() => {
		mountedControllers.splice(0).forEach((controller) => controller.disconnect());
		document.body.replaceChildren();
		vi.unstubAllGlobals();
	});

	it("uses the main pet idle driver only after the card is visible", () => {
		const root = mountSuiteCards(["suite-a"]);
		const stage = getStage(root, "suite-a");
		markImageReady(stage);
		mountDefault(root);

		expect(stage.getAttribute(SUITE_PREVIEW_MOTION_STATE_ATTRIBUTE)).toBe("paused");
		expect(isPlaying(stage)).toBe(false);

		currentObserver().emit(stage, false);
		expect(isPlaying(stage)).toBe(false);

		currentObserver().emit(stage, true);

		expect(isPlaying(stage)).toBe(true);
		expect(stage.getAttribute("data-pet-idle-motion-mode")).toBe("idle");
		expect(stage.hasAttribute("data-pet-effect-presets")).toBe(false);
		expect(stage.style.getPropertyValue("--pet-idle-transform")).toContain("translateY(");
		expect(stage.getAttribute(SUITE_PREVIEW_MOTION_STATE_ATTRIBUTE)).toBe("active");
	});

	it("observes the console scroll container and off-screen cards stay static", () => {
		const root = mountSuiteCards(["suite-a", "suite-b"]);
		const first = getStage(root, "suite-a");
		const second = getStage(root, "suite-b");
		markImageReady(first);
		markImageReady(second);
		mountDefault(root);

		expect(currentObserver().root).toBe(
			root.querySelector("[data-console-main-scroll]"),
		);

		currentObserver().emit(first, true);
		expect(isPlaying(first)).toBe(true);
		expect(isPlaying(second)).toBe(false);
	});

	it.each([12, 30])(
		"keeps the active animation count fixed at five with %i suites",
		(suiteCount) => {
			const suiteIds = Array.from({ length: suiteCount }, (_, index) => `suite-${index + 1}`);
			const root = mountSuiteCards(suiteIds);
			const stages = suiteIds.map((suiteId) => getStage(root, suiteId));
			stages.forEach((stage) => markImageReady(stage));
			mountDefault(root);

			const observer = currentObserver();
			expect(observer.observed.size).toBe(suiteCount);
			stages.slice(0, 5).forEach((stage) => observer.emit(stage, true));

			expect(stages.filter(isPlaying)).toHaveLength(5);
			expect(stages.slice(5).every((stage) => !isPlaying(stage))).toBe(true);
		},
	);

	it("starts each suite at a stable, distinct idle phase", () => {
		const root = mountSuiteCards(["suite-a", "suite-b"]);
		const first = getStage(root, "suite-a");
		const second = getStage(root, "suite-b");
		markImageReady(first);
		markImageReady(second);
		mountDefault(root);

		currentObserver().emit(first, true);
		currentObserver().emit(second, true);

		const firstPose = first.style.getPropertyValue("--pet-idle-transform");
		expect(firstPose).not.toBe(second.style.getPropertyValue("--pet-idle-transform"));
		currentObserver().emit(first, false);
		currentObserver().emit(first, true);
		expect(first.style.getPropertyValue("--pet-idle-transform")).toBe(firstPose);
	});

	it("pauses when the card scrolls out of view and resumes when it returns", () => {
		const root = mountSuiteCards(["suite-a"]);
		const stage = getStage(root, "suite-a");
		markImageReady(stage);
		mountDefault(root);
		currentObserver().emit(stage, true);
		expect(isPlaying(stage)).toBe(true);

		currentObserver().emit(stage, false);

		expect(isPlaying(stage)).toBe(false);
		expect(stage.getAttribute("data-pet-idle-motion")).toBeNull();
		expect(stage.getAttribute(SUITE_PREVIEW_MOTION_STATE_ATTRIBUTE)).toBe("paused");
		expect(stage.style.getPropertyValue("--pet-idle-transform")).toBe("");

		currentObserver().emit(stage, true);
		expect(isPlaying(stage)).toBe(true);
	});

	it("pauses while the console document is hidden and resumes when visible", () => {
		const root = mountSuiteCards(["suite-a"]);
		const stage = getStage(root, "suite-a");
		markImageReady(stage);
		mountDefault(root);
		currentObserver().emit(stage, true);
		expect(isPlaying(stage)).toBe(true);

		setDocumentVisibility("hidden");
		expect(isPlaying(stage)).toBe(false);

		setDocumentVisibility("visible");
		expect(isPlaying(stage)).toBe(true);
	});

	it("falls back to static in low-power mode", () => {
		const root = mountSuiteCards(["suite-a"]);
		const stage = getStage(root, "suite-a");
		markImageReady(stage);
		mountDefault(root, { performancePowerMode: "low-power" });

		currentObserver().emit(stage, true);

		expect(isPlaying(stage)).toBe(false);
		expect(stage.getAttribute(SUITE_PREVIEW_MOTION_STATE_ATTRIBUTE)).toBe("paused");
	});

	it("follows prefers-reduced-motion changes", () => {
		const query = stubReducedMotionQuery(true);
		const root = mountSuiteCards(["suite-a"]);
		const stage = getStage(root, "suite-a");
		markImageReady(stage);
		mountDefault(root);

		currentObserver().emit(stage, true);
		expect(isPlaying(stage)).toBe(false);

		query.setMatches(false);
		expect(isPlaying(stage)).toBe(true);

		query.setMatches(true);
		expect(isPlaying(stage)).toBe(false);
	});

	it("keeps a failed preview image static instead of looping forever", () => {
		const root = mountSuiteCards(["suite-a"]);
		const stage = getStage(root, "suite-a");
		markImageReady(stage, 0);
		mountDefault(root);

		currentObserver().emit(stage, true);

		expect(isPlaying(stage)).toBe(false);
	});

	it("waits for a deferred image load before playing", () => {
		const root = mountSuiteCards(["suite-a"]);
		const stage = getStage(root, "suite-a");
		const image = stage.querySelector("img");
		if (!image) {
			throw new Error("Missing preview image");
		}
		Object.defineProperty(image, "complete", { configurable: true, value: false });
		Object.defineProperty(image, "naturalWidth", { configurable: true, value: 0 });
		mountDefault(root);

		currentObserver().emit(stage, true);
		expect(isPlaying(stage)).toBe(false);

		Object.defineProperty(image, "naturalWidth", { configurable: true, value: 256 });
		image.dispatchEvent(new Event("load"));

		expect(isPlaying(stage)).toBe(true);
	});

	it("centers the displayed image in reduced motion and ignores results after remount", async () => {
		stubReducedMotionQuery(true);
		const root = mountSuiteCards(["suite-a"]);
		const stage = getStage(root, "suite-a");
		const image = markImageReady(stage, 150);
		Object.defineProperty(image, "naturalHeight", { value: 200 });
		Object.defineProperty(stage, "clientWidth", { value: 310 });
		Object.defineProperty(stage, "clientHeight", { value: 260 });
		const imageUrl = image.getAttribute("src")!;
		const snapshot: PetAssetGeometrySnapshot = {
			status: "ready",
			imageUrl,
			alphaThreshold: 96,
			source: "computed",
			geometry: {
				imageSize: { width: 150, height: 200 },
				bounds: { left: 0.14, right: 0.86, top: 0.46, bottom: 0.935 },
			},
		};
		let completeFirst!: (geometry: PetAssetGeometrySnapshot) => void;
		const firstMeasurement = new Promise<PetAssetGeometrySnapshot>((resolve) => { completeFirst = resolve; });
		const first = mountDefault(root, { resolveGeometry: () => firstMeasurement });
		currentObserver().emit(stage, true);
		first.abort();

		const resolveGeometry = vi.fn().mockResolvedValue(snapshot);
		mountDefault(root, { resolveGeometry });
		expect(resolveGeometry).not.toHaveBeenCalled();
		completeFirst(snapshot);
		await firstMeasurement;
		expect(image.style.getPropertyValue("--pet-suite-preview-width")).toBe("");

		currentObserver().emit(stage, true);
		await vi.waitFor(() => expect(image.style.getPropertyValue("--pet-suite-preview-width")).not.toBe(""));
		expect(resolveGeometry).toHaveBeenCalledWith(imageUrl, { width: 150, height: 200 });
		expect(isPlaying(stage)).toBe(false);
		expect(stage.style.getPropertyValue("--pet-idle-transform")).toBe("");
	});

	it("releases observers, listeners and playback state on unmount", () => {
		const root = mountSuiteCards(["suite-a"]);
		const stage = getStage(root, "suite-a");
		markImageReady(stage);
		const mounted = mountDefault(root);
		currentObserver().emit(stage, true);
		expect(isPlaying(stage)).toBe(true);

		mounted.abort();

		expect(currentObserver().disconnected).toBe(true);
		expect(isPlaying(stage)).toBe(false);
		expect(stage.getAttribute(SUITE_PREVIEW_MOTION_STATE_ATTRIBUTE)).toBe("paused");
		expect(stage.style.getPropertyValue("--pet-idle-transform")).toBe("");
	});

	it("ignores stale callbacks from a previous controller", () => {
		const root = mountSuiteCards(["suite-a"]);
		const stage = getStage(root, "suite-a");
		markImageReady(stage);
		const previous = mountDefault(root);
		const previousObserver = currentObserver();
		previous.abort();

		mountDefault(root);
		previousObserver.emit(stage, true);

		expect(isPlaying(stage)).toBe(false);

		currentObserver().emit(stage, true);
		expect(isPlaying(stage)).toBe(true);
	});

	it("keeps the static preview when intersection observation is unavailable", () => {
		const root = mountSuiteCards(["suite-a"]);
		const stage = getStage(root, "suite-a");
		markImageReady(stage);
		vi.stubGlobal("IntersectionObserver", undefined);

		expect(() => mountDefault(root)).not.toThrow();

		expect(isPlaying(stage)).toBe(false);
		expect(stage.getAttribute(SUITE_PREVIEW_MOTION_STATE_ATTRIBUTE)).toBe("paused");
	});
});
