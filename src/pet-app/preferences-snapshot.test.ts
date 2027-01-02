// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from "../asset-store/pet-bundled-assets";
import { createPetImageManager, type PetResolvedAppearanceSnapshot } from "../asset-store/pet-image-manager";
import { DEFAULT_PET_PERFORMANCE_PROFILE, type PetPerformanceProfile } from "../runtime/pet-performance-profile";
import type { PetRuntime } from "../runtime/pet-runtime";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import type { PetPreferences } from "../state/pet-preferences";
import { createPetAppPreferencesSnapshotController } from "./preferences-snapshot";

const imageLoadCalls: string[] = [];
let originalCreateElement: typeof document.createElement;
let canvasContext: {
	drawImage: ReturnType<typeof vi.fn>;
	getImageData: ReturnType<typeof vi.fn>;
};

class MockImage {
	naturalWidth = 2;
	naturalHeight = 2;

	set src(value: string) {
		imageLoadCalls.push(value);
	}

	async decode(): Promise<void> {}
}

function createPreferencesSnapshotController(
	initialPreferences: PetPreferences,
	getVisualCalibrationKey: (snapshot: PetResolvedAppearanceSnapshot) => string =
		(snapshot) => snapshot.src,
) {
	const baseAppearance = createDefaultPetAppearanceConfig({
		...DEFAULT_BUNDLED_PET_ASSET_SOURCES,
		idle: "/idle.webp",
	});
	const imageManager = createPetImageManager({ appearance: baseAppearance });
	const runtime = {
		dispatch: vi.fn(async () => undefined),
		setPerformanceProfile: vi.fn(),
	} as unknown as PetRuntime;
	const refreshVisualBounds = vi.fn();
	const refreshVisualCalibration = vi.fn();
	const syncPerformanceProfile = vi.fn();
	const resolvePerformanceProfile = vi.fn(
		(preferences: PetPreferences) => ({
			...DEFAULT_PET_PERFORMANCE_PROFILE,
			powerMode: preferences.performancePowerMode,
		}) as PetPerformanceProfile,
	);
	const controller = createPetAppPreferencesSnapshotController({
		baseAppearance,
		initialPreferences,
		imageManager,
		runtime,
		resolvePerformanceProfile,
		syncPerformanceProfile,
		maxPetScale: 2,
		getCurrentEffectivePetScale: () => 1,
		getCurrentMode: () => "idle",
		isResizeEditing: () => false,
		onPetScaleChange: vi.fn(),
		refreshVisualBounds,
		refreshVisualCalibration,
		getVisualCalibrationKey,
	});

	return {
		controller,
		imageManager,
		runtime,
		refreshVisualBounds,
		refreshVisualCalibration,
		resolvePerformanceProfile,
		syncPerformanceProfile,
	};
}

describe("pet app preferences snapshot controller", () => {
	beforeEach(() => {
		imageLoadCalls.length = 0;
		originalCreateElement = document.createElement.bind(document);
		vi.stubGlobal("Image", MockImage);
		canvasContext = {
			drawImage: vi.fn(),
			getImageData: vi.fn(() => {
				const data = new Uint8ClampedArray(2 * 2 * 4);
				const alpha = imageLoadCalls[imageLoadCalls.length - 1] === "/new-idle.webp" ? 0 : 255;
				for (let index = 3; index < data.length; index += 4) {
					data[index] = alpha;
				}
				return { data };
			}),
		};
		vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
			if (tagName !== "canvas") {
				return originalCreateElement(tagName);
			}

			return {
				width: 0,
				height: 0,
				getContext: () => canvasContext,
			} as unknown as HTMLCanvasElement;
		});
	});

	it("refreshes the live speaking pool when only its members or frequency change", () => {
		const initial = createDefaultPetPreferences();
		const { controller } = createPreferencesSnapshotController(initial);
		const read = () => controller.getActiveRuntimeProjection().quickReplySpeechPose;
		expect(read().candidates[0]?.actionGroupId).toBe("system:quick-reply-narration");
		const edit = (actionGroupIds: string[], frequency: "paragraph" | "reply") => {
			const next = structuredClone(initial);
			next.suiteLibrary.suites[0].speechPose = { version: 1, actionGroupIds, frequency };
			controller.applySnapshot(next);
		};
		edit(["rest-phone"], "reply");
		expect(read().candidates.map(candidate => candidate.actionGroupId)).toEqual(["rest-phone"]);
		edit(["rest-phone"], "paragraph");
		expect(read().frequency).toBe("paragraph");
		edit([], "paragraph");
		expect(read().candidates).toEqual([]);
	});

	it("uses the profile-wide interval for runtime scheduling and keeps suite jitter", () => {
		const preferences = createDefaultPetPreferences();
		preferences.freeActivityIntervalSeconds = 28;
		preferences.schedulerConfig = { freeActivityDelayMs: 13_000, freeActivityDelayJitterMs: 3_000 };
		const { controller, runtime } = createPreferencesSnapshotController(preferences);

		expect(controller.getActiveSchedulerConfig()).toEqual({
			freeActivityDelayMs: 28_000,
			freeActivityDelayJitterMs: 3_000,
		});

		controller.applySnapshot({ ...preferences, freeActivityIntervalSeconds: 41 });
		expect(controller.getActiveSchedulerConfig()).toEqual({
			freeActivityDelayMs: 41_000,
			freeActivityDelayJitterMs: 3_000,
		});
		expect(runtime.dispatch).toHaveBeenCalledWith(expect.objectContaining({
			type: "commit-snapshot",
			snapshot: expect.objectContaining({ schedulerConfig: controller.getActiveSchedulerConfig() }),
		}));
	});

	it("feeds the bundled pet's profile-level idle motion choice to the runtime snapshot", () => {
		const preferences = createDefaultPetPreferences();
		expect(preferences.suiteLibrary.suites[0].idleMotionStyle).toBe("vertical");
		const { controller, runtime } = createPreferencesSnapshotController(preferences);
		const dispatch = vi.mocked(runtime.dispatch);
		const lastIdleMotionStyle = () => {
			const styles = dispatch.mock.calls
				.filter(([command]) => command.type === "commit-snapshot")
				.map(([command]) => (command.type === "commit-snapshot" ? command.snapshot.idleMotionStyle : undefined));
			return styles[styles.length - 1];
		};

		controller.applySnapshot({ ...preferences, builtinIdleMotionOverride: "sway" });
		expect(lastIdleMotionStyle()).toBe("sway");
		// A user suite keeps reading its own field even while a profile override exists.
		const user = { ...preferences.suiteLibrary.suites[0], id: "user-suite", provenance: { type: "user" as const }, idleMotionStyle: "vertical" as const };
		controller.applySnapshot({
			...preferences,
			suiteLibrary: { activeSuiteId: user.id, suites: [preferences.suiteLibrary.suites[0], user] },
		});
		expect(lastIdleMotionStyle()).toBe("vertical");
	});

	it("forwards touch bounce settings through the runtime snapshot without rebuilding the action projection", () => {
		const preferences = createDefaultPetPreferences();
		const { controller, runtime, refreshVisualBounds } = createPreferencesSnapshotController(preferences);
		const initialProjection = controller.getActiveRuntimeProjection();

		controller.applySnapshot({ ...preferences, touchBounceStrengthPercent: 175, touchBounceDurationMs: 180 });
		expect(runtime.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({
			type: "commit-snapshot",
			snapshot: expect.objectContaining({ touchBounce: { strengthPercent: 175, durationMs: 180 } }),
		}));
		expect(controller.getActiveRuntimeProjection()).toBe(initialProjection);
		expect(refreshVisualBounds).not.toHaveBeenCalled();
		expect(runtime.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ touchBounceOnly: true }));
	});

	it.each([
		{ dividerPercent: 55 },
		{ freeActivityIntervalSeconds: 42 },
		{ builtinIdleMotionOverride: "sway" as const },
		{ performancePowerMode: "low-power" as const },
		{ petScale: 0.8 },
		{ appearanceSources: { idle: "/new-idle.webp" } },
	])("sends the complete runtime snapshot when light bounce and %o both change", (change) => {
		const preferences = createDefaultPetPreferences();
		const { controller, runtime } = createPreferencesSnapshotController(preferences);
		controller.applySnapshot({ ...preferences, ...change, touchBounceStrengthPercent: 175 });
		const [command] = vi.mocked(runtime.dispatch).mock.lastCall!;
		expect(command.type).toBe("commit-snapshot");
		expect(command).not.toHaveProperty("touchBounceOnly");
	});

	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		document.body.replaceChildren();
	});

	it("keeps projection, appearance, calibration, and alpha raster work untouched for bubble and route changes", async () => {
		const initialPreferences = createDefaultPetPreferences();
		const harness = createPreferencesSnapshotController(initialPreferences);
		const initialProjection = harness.controller.getActiveRuntimeProjection();
		const initialHitTester = harness.controller.getActiveHitTester();
		const imageManagerUpdate = vi.spyOn(harness.imageManager, "updateAppearance");
		const hitArgs = {
			mode: "idle" as const,
			cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
			point: { x: 1, y: 1 },
		};

		expect(await initialHitTester.isInteractiveAt(hitArgs)).toBe(true);
		expect(imageLoadCalls).toEqual(["/idle.webp"]);

		harness.controller.applySnapshot({
			...initialPreferences,
			replyBubbleDurationSeconds: initialPreferences.replyBubbleDurationSeconds + 1,
		});
		expect(harness.controller.getActiveRuntimeProjection()).toBe(initialProjection);
		expect(harness.controller.getActiveHitTester()).toBe(initialHitTester);
		expect(imageManagerUpdate).not.toHaveBeenCalled();
		expect(harness.refreshVisualCalibration).not.toHaveBeenCalled();
		expect(harness.refreshVisualBounds).not.toHaveBeenCalled();
		expect(await initialHitTester.isInteractiveAt(hitArgs)).toBe(true);
		expect(imageLoadCalls).toEqual(["/idle.webp"]);

		const routePreferences: PetPreferences = {
			...initialPreferences,
			actionRoutes: {
				version: 1,
				routes: [{
					id: "test-route",
					trigger: { token: "pet-click.body" },
					selection: { type: "single", actionGroupId: "missing-group" },
					completion: { type: "return", target: "idle" },
				}],
			},
		};
		harness.controller.applySnapshot(routePreferences);

		const routeProjection = harness.controller.getActiveRuntimeProjection();
		expect(routeProjection).not.toBe(initialProjection);
		expect(routeProjection.actionRouteDiagnostics).toContainEqual(
			expect.objectContaining({ routeId: "test-route" }),
		);
		expect(imageManagerUpdate).not.toHaveBeenCalled();
		expect(harness.refreshVisualCalibration).not.toHaveBeenCalled();
		expect(await initialHitTester.isInteractiveAt(hitArgs)).toBe(true);
		expect(imageLoadCalls).toEqual(["/idle.webp"]);
	});

	it("updates the appearance and recalibrates only when the idle image changes", async () => {
		const initialPreferences = createDefaultPetPreferences();
		const harness = createPreferencesSnapshotController(initialPreferences);
		const initialHitTester = harness.controller.getActiveHitTester();
		const imageManagerUpdate = vi.spyOn(harness.imageManager, "updateAppearance");
		const hitArgs = {
			mode: "idle" as const,
			cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
			point: { x: 1, y: 1 },
		};

		expect(await initialHitTester.isInteractiveAt(hitArgs)).toBe(true);
		harness.controller.applySnapshot({
			...initialPreferences,
			appearanceSources: {
				...initialPreferences.appearanceSources,
				idle: "/new-idle.webp",
			},
		});

		expect(harness.imageManager.resolveSnapshot("idle").src).toBe("/new-idle.webp");
		expect(imageManagerUpdate).toHaveBeenCalledTimes(1);
		expect(harness.refreshVisualCalibration).toHaveBeenCalledTimes(1);
		expect(harness.controller.getActiveHitTester()).toBe(initialHitTester);
		expect(await initialHitTester.isInteractiveAt(hitArgs)).toBe(false);
		expect(imageLoadCalls).toEqual(["/idle.webp", "/new-idle.webp"]);
	});

	it("recalibrates when the idle asset geometry identity changes at the same source", () => {
		const initialPreferences = createDefaultPetPreferences();
		let geometryIdentity = 1;
		const harness = createPreferencesSnapshotController(
			initialPreferences,
			(snapshot) => JSON.stringify([snapshot.src, geometryIdentity]),
		);
		const initialProjection = harness.controller.getActiveRuntimeProjection();
		const imageManagerUpdate = vi.spyOn(harness.imageManager, "updateAppearance");

		geometryIdentity = 2;
		harness.controller.applySnapshot(initialPreferences);

		expect(harness.controller.getActiveRuntimeProjection()).toBe(initialProjection);
		expect(imageManagerUpdate).not.toHaveBeenCalled();
		expect(harness.refreshVisualCalibration).toHaveBeenCalledTimes(1);
	});

	it("uses the last active suite image for rendering and hit testing", async () => {
		const initialPreferences = createDefaultPetPreferences();
		const baseSuite = initialPreferences.suiteLibrary.suites[0];
		const suiteA = {
			...baseSuite,
			id: "suite-a",
			provenance: { type: "user" as const },
			appearanceRefs: {},
		};
		const suiteB = {
			...baseSuite,
			id: "suite-b",
			provenance: { type: "user" as const },
			appearanceRefs: {},
		};
		const harness = createPreferencesSnapshotController(initialPreferences);
		const hitTester = harness.controller.getActiveHitTester();
		const hitArgs = {
			mode: "idle" as const,
			cardRect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
			point: { x: 1, y: 1 },
		};

		harness.controller.applySnapshot({
			...initialPreferences,
			appearanceSources: { ...initialPreferences.appearanceSources, idle: "/suite-a.webp" },
			suiteLibrary: { activeSuiteId: suiteA.id, suites: [suiteA, suiteB] },
		});
		harness.controller.applySnapshot({
			...initialPreferences,
			appearanceSources: { ...initialPreferences.appearanceSources, idle: "/new-idle.webp" },
			suiteLibrary: { activeSuiteId: suiteB.id, suites: [suiteA, suiteB] },
		});

		expect(harness.imageManager.resolveSnapshot("idle").src).toBe("/new-idle.webp");
		expect(harness.controller.getActiveHitTester()).toBe(hitTester);
		expect(await hitTester.isInteractiveAt(hitArgs)).toBe(false);
		expect(imageLoadCalls).toEqual(["/new-idle.webp"]);
	});
});
