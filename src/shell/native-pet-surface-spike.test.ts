// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
	invoke: vi.fn(),
}));

import { invoke } from "@tauri-apps/api/core";
import {
	createBoundedPromiseCache,
	createLatestWinsProjectionCoordinator,
	createNativePetDcompSurfacePlan,
	DEFAULT_DCOMP_FLIP_DURATION_MS,
	openNativePetDcompSurfaceSpike,
	resolveDcompDisplayedFrameSize,
	resolveDcompFlipModeForProjection,
	resolveDcompSurfaceContainDraw,
	resolveNativePetSurfacePosition,
} from "./native-pet-surface-spike";
import {
	PET_FLIP_TRANSITION_MS,
	type PetRuntimeAnimationProjection,
} from "../runtime/pet-runtime-contract";


function createProjection(
	overrides: Partial<PetRuntimeAnimationProjection> = {},
): PetRuntimeAnimationProjection {
	return {
		generation: 1,
		actionId: null,
		visualSlot: "idle",
		fromVisualSlot: "idle",
		frontSrc: "/idle.png",
		backSrc: "/idle.png",
		playbackMode: "loop",
		durationMs: 2400,
		effectPresets: ["translate-y-bob"],
		transition: "static",
		returnTarget: null,
		...overrides,
	};
}


function deferred(): { promise: Promise<void>; resolve: () => void } {
	let resolve!: () => void;
	const promise = new Promise<void>((nextResolve) => {
		resolve = nextResolve;
	});
	return { promise, resolve };
}

describe("latest-wins DComp projection coordinator", () => {
	it("drops a stale projection after async raster work", async () => {
		const firstRaster = deferred();
		const submitted: number[] = [];
		const started: number[] = [];
		const coordinator = createLatestWinsProjectionCoordinator(
			0,
			async (projection, isCurrent) => {
				started.push(projection.generation);
				if (projection.generation === 1) {
					await firstRaster.promise;
				}
				if (isCurrent()) {
					submitted.push(projection.generation);
				}
			},
		);

		coordinator.enqueue(createProjection({ generation: 1 }));
		await Promise.resolve();
		coordinator.enqueue(createProjection({ generation: 2 }));
		firstRaster.resolve();
		await coordinator.waitForIdle();

		expect(started).toEqual([1, 2]);
		expect(submitted).toEqual([2]);
	});

	it("keeps only the newest pending generation during geometry work", async () => {
		const geometry = deferred();
		const submitted: number[] = [];
		const coordinator = createLatestWinsProjectionCoordinator(
			0,
			async (projection, isCurrent) => {
				if (projection.generation === 1) {
					await geometry.promise;
				}
				if (isCurrent()) {
					submitted.push(projection.generation);
				}
			},
		);

		coordinator.enqueue(createProjection({ generation: 1 }));
		await Promise.resolve();
		coordinator.enqueue(createProjection({ generation: 2 }));
		coordinator.enqueue(createProjection({ generation: 3 }));
		geometry.resolve();
		await coordinator.waitForIdle();

		expect(submitted).toEqual([3]);
	});

	it("ignores duplicate and older generations", async () => {
		const submitted: number[] = [];
		const coordinator = createLatestWinsProjectionCoordinator(
			4,
			async (projection) => {
				submitted.push(projection.generation);
			},
		);

		coordinator.enqueue(createProjection({ generation: 4 }));
		coordinator.enqueue(createProjection({ generation: 3 }));
		coordinator.enqueue(createProjection({ generation: 5 }));
		coordinator.enqueue(createProjection({ generation: 5 }));
		await coordinator.waitForIdle();

		expect(submitted).toEqual([5]);
	});

	it("keeps only the newest resize revision for one generation", async () => {
		const firstResize = deferred();
		const submitted: number[] = [];
		let callCount = 0;
		const projection = createProjection({ generation: 7 });
		const coordinator = createLatestWinsProjectionCoordinator(
			7,
			async (_projection, isCurrent) => {
				callCount += 1;
				const call = callCount;
				if (call === 1) {
					await firstResize.promise;
				}
				if (isCurrent()) {
					submitted.push(call);
				}
			},
		);

		coordinator.refresh(projection);
		await Promise.resolve();
		coordinator.refresh(projection);
		firstResize.resolve();
		await coordinator.waitForIdle();

		expect(submitted).toEqual([2]);
	});

	it("invalidates in-flight resize work when disposed", async () => {
		const resize = deferred();
		const submitted: number[] = [];
		const projection = createProjection({ generation: 3 });
		const coordinator = createLatestWinsProjectionCoordinator(
			3,
			async (_projection, isCurrent) => {
				await resize.promise;
				if (isCurrent()) {
					submitted.push(3);
				}
			},
		);

		coordinator.refresh(projection);
		await Promise.resolve();
		coordinator.dispose();
		resize.resolve();
		await coordinator.waitForIdle();

		expect(submitted).toEqual([]);
	});
});


describe("dcomp timing and preparation", () => {
	it("uses the WebView runtime flip duration", () => {
		expect(DEFAULT_DCOMP_FLIP_DURATION_MS).toBe(PET_FLIP_TRANSITION_MS);
	});

	it("deduplicates in-flight work and evicts the least recently used entry", async () => {
		const cache = createBoundedPromiseCache<number>(2);
		let createCount = 0;
		const create = (value: number) => async () => {
			createCount += 1;
			return value;
		};

		const first = cache.getOrCreate("a", create(1));
		const duplicate = cache.getOrCreate("a", create(9));
		expect(duplicate).toBe(first);
		expect(await first).toBe(1);
		expect(await cache.getOrCreate("b", create(2))).toBe(2);
		expect(await cache.getOrCreate("a", create(9))).toBe(1);
		expect(await cache.getOrCreate("c", create(3))).toBe(3);
		expect(await cache.getOrCreate("b", create(4))).toBe(4);
		expect(createCount).toBe(4);
	});

	it("retries preparation after a rejected cache entry", async () => {
		const cache = createBoundedPromiseCache<number>(1);
		await expect(
			cache.getOrCreate("asset", async () => Promise.reject(new Error("decode failed"))),
		).rejects.toThrow("decode failed");
		await expect(cache.getOrCreate("asset", async () => 7)).resolves.toBe(7);
	});
});


describe("dcomp projection mode", () => {
	it("keeps a static projection static", () => {
		expect(resolveDcompFlipModeForProjection(createProjection())).toBe("static");
	});

	it("uses one finite flip for a runtime transition", () => {
		expect(
			resolveDcompFlipModeForProjection(
				createProjection({
					generation: 2,
					visualSlot: "working",
					fromVisualSlot: "idle",
					frontSrc: "/idle.png",
					backSrc: "/working.png",
					playbackMode: "loop",
					transition: "flip",
				}),
			),
		).toBe("once");
	});
});

describe("dcomp displayed frame sizing", () => {
	it("converts the stable subject frame to bounded physical pixels", () => {
		Object.defineProperty(window, "devicePixelRatio", {
			configurable: true,
			value: 1.5,
		});
		const size = resolveDcompDisplayedFrameSize({
			getBoundingClientRect: () => ({ width: 320, height: 440 } as DOMRect),
		});
		expect(size).toEqual({ width: 480, height: 660 });
	});
});

describe("dcomp surface positioning", () => {
	it("keeps the visible sprite centered when vertical breathing headroom grows", () => {
		const position = resolveNativePetSurfacePosition({
			hostPosition: { x: 100, y: 200 },
			hostSize: { width: 300, height: 300 },
			scaleFactor: 1,
			surfaceSize: { width: 208, height: 328 },
		});

		expect(position).toEqual({ x: 146, y: 186 });
		expect(position.y + 328 / 2).toBe(350);
	});

	it("compensates breathing headroom when host size is unavailable", () => {
		expect(
			resolveNativePetSurfacePosition({
				hostPosition: { x: 100, y: 200 },
				scaleFactor: 1,
				surfaceSize: { width: 208, height: 328 },
			}),
		).toEqual({ x: 100, y: 190 });
	});
});


describe("dcomp surface plan", () => {
	it("hugs the front face tightly in static mode", () => {
		const plan = createNativePetDcompSurfacePlan({
			frontWidth: 200,
			frontHeight: 300,
			backWidth: 400,
			backHeight: 150,
			sampleSize: 320,
			flip: false,
		});
		// 联合框 400x300 → scale 320/400；静态 draw 按正面 200x300 缩放。
		expect(plan.drawWidth).toBe(160);
		expect(plan.drawHeight).toBe(240);
		expect(plan.width).toBe(160 + 8);
		expect(plan.height).toBe(240 + 28);
	});

	it("uses the tight union draw box in flip mode", () => {
		const plan = createNativePetDcompSurfacePlan({
			frontWidth: 200,
			frontHeight: 300,
			backWidth: 400,
			backHeight: 150,
			sampleSize: 320,
			frameWidth: 320,
			frameHeight: 320,
			flip: true,
		});
		// 固定外框模式下联合 400x300 → scale 0.8 → draw 320x240；surface 宽高
		// 跟随稳定的 subject frame（320x320）加 padding，不再由动作图的 alpha 边界决定。
		expect(plan.drawWidth).toBe(320);
		expect(plan.drawHeight).toBe(240);
		expect(plan.width).toBe(320 + 8);
		expect(plan.height).toBe(320 + 28);
		expect(plan.centerX).toBe(plan.width / 2);
		expect(plan.centerY).toBe(plan.height / 2);
	});

	it("keeps static and flip geometry identical for equal-sized faces", () => {
		const input = {
			frontWidth: 1529,
			frontHeight: 2048,
			backWidth: 1529,
			backHeight: 2048,
			sampleSize: 238,
		};
		const staticPlan = createNativePetDcompSurfacePlan({
			...input,
			frameWidth: 238,
			frameHeight: 238,
			flip: false,
		});
		const flipPlan = createNativePetDcompSurfacePlan({
			...input,
			frameWidth: 238,
			frameHeight: 238,
			flip: true,
		});

		expect(flipPlan).toEqual(staticPlan);
	});

	it("keeps natural size when already below the sample cap", () => {
		const plan = createNativePetDcompSurfacePlan({
			frontWidth: 100,
			frontHeight: 120,
			backWidth: 80,
			backHeight: 90,
			sampleSize: 320,
			frameWidth: 100,
			frameHeight: 120,
			flip: false,
		});
		expect(plan.width).toBe(108);
		expect(plan.height).toBe(148);
	});
});

describe("dcomp surface contain draw", () => {
	it("preserves each face's aspect ratio inside the union draw box", () => {
		// 联合外接框：宽图 500x300 与高图 300x500 的联合为 500x500。
		const plan = { drawWidth: 500, drawHeight: 500, centerX: 250, centerY: 250 };

		const tall = resolveDcompSurfaceContainDraw({ width: 300, height: 500 }, plan);
		expect(tall).toMatchObject({ width: 300, height: 500, x: 100, y: 0 });

		const wide = resolveDcompSurfaceContainDraw({ width: 500, height: 300 }, plan);
		expect(wide).toMatchObject({ width: 500, height: 300, x: 0, y: 100 });
	});

	it("keeps both faces centered when aspects differ", () => {
		const plan = { drawWidth: 480, drawHeight: 480, centerX: 240, centerY: 240 };

		const tall = resolveDcompSurfaceContainDraw({ width: 200, height: 400 }, plan);
		expect(tall.x + tall.width / 2).toBeCloseTo(plan.centerX);
		expect(tall.y + tall.height / 2).toBeCloseTo(plan.centerY);

		const wide = resolveDcompSurfaceContainDraw({ width: 400, height: 150 }, plan);
		expect(wide.x + wide.width / 2).toBeCloseTo(plan.centerX);
		expect(wide.y + wide.height / 2).toBeCloseTo(plan.centerY);
	});
});

describe("dcomp native content cache upload", () => {
	const mockedInvoke = vi.mocked(invoke);

	function createOpenRequest(contentKey: string) {
		return {
			rendererSessionId: "session",
			generation: 1,
			x: 0,
			y: 0,
			width: 64,
			height: 64,
			frontRgbaBase64: "FRONT",
			backRgbaBase64: "BACK",
			flipDurationMs: 680,
			flipMode: "once" as const,
			contentKey,
		};
	}

	beforeEach(() => {
		mockedInvoke.mockReset();
	});

	it("omits pixel payloads once the same content key was uploaded", async () => {
		mockedInvoke.mockResolvedValue({} as never);
		const request = createOpenRequest("vitest-content-key-reuse");

		await openNativePetDcompSurfaceSpike(request);
		await openNativePetDcompSurfaceSpike(request);

		expect(mockedInvoke).toHaveBeenCalledTimes(2);
		const first = mockedInvoke.mock.calls[0]?.[1] as {
			request: Record<string, unknown>;
		};
		const second = mockedInvoke.mock.calls[1]?.[1] as {
			request: Record<string, unknown>;
		};
		expect(first.request.frontRgbaBase64).toBe("FRONT");
		expect(second.request.frontRgbaBase64).toBe("");
		expect(second.request.backRgbaBase64).toBe("");
		expect(second.request.contentKey).toBe("vitest-content-key-reuse");
	});

	it("resends full pixels after a native content cache miss", async () => {
		mockedInvoke.mockResolvedValue({} as never);
		const request = createOpenRequest("vitest-content-key-miss");
		await openNativePetDcompSurfaceSpike(request);

		mockedInvoke.mockRejectedValueOnce(
			new Error("native pet DComp surface content cache miss"),
		);
		await openNativePetDcompSurfaceSpike(request);

		expect(mockedInvoke).toHaveBeenCalledTimes(3);
		const retry = mockedInvoke.mock.calls[2]?.[1] as {
			request: Record<string, unknown>;
		};
		expect(retry.request.frontRgbaBase64).toBe("FRONT");
		expect(retry.request.backRgbaBase64).toBe("BACK");
	});

	it("does not mark content as uploaded when the open fails", async () => {
		const request = createOpenRequest("vitest-content-key-failure");
		mockedInvoke.mockRejectedValueOnce(new Error("boom"));
		await expect(openNativePetDcompSurfaceSpike(request)).rejects.toThrow("boom");

		mockedInvoke.mockResolvedValue({} as never);
		await openNativePetDcompSurfaceSpike(request);

		const retry = mockedInvoke.mock.calls[1]?.[1] as {
			request: Record<string, unknown>;
		};
		expect(retry.request.frontRgbaBase64).toBe("FRONT");
	});
});
