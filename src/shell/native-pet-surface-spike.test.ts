// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import {
	createNativePetDcompSurfacePlan,
	resolveDcompFlipModeForProjection,
	resolveDcompSurfaceContainDraw,
} from "./native-pet-surface-spike";
import type { PetRuntimeAnimationProjection } from "../runtime/pet-runtime-contract";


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
		expect(plan.height).toBe(240 + 8);
	});

	it("expands to the rotated diagonal in flip mode", () => {
		const plan = createNativePetDcompSurfacePlan({
			frontWidth: 200,
			frontHeight: 300,
			backWidth: 400,
			backHeight: 150,
			sampleSize: 320,
			flip: true,
		});
		// 联合 400x300 → scale 0.8 → draw 320x240；对角线 = hypot(320,240)=400。
		expect(plan.drawWidth).toBe(320);
		expect(plan.drawHeight).toBe(240);
		expect(plan.width).toBe(Math.ceil(400 * 1.15) + 8);
		expect(plan.height).toBe(240 + 8);
		expect(plan.centerX).toBe(plan.width / 2);
		expect(plan.centerY).toBe(plan.height / 2);
	});

	it("keeps natural size when already below the sample cap", () => {
		const plan = createNativePetDcompSurfacePlan({
			frontWidth: 100,
			frontHeight: 120,
			backWidth: 80,
			backHeight: 90,
			sampleSize: 320,
			flip: false,
		});
		expect(plan.width).toBe(108);
		expect(plan.height).toBe(128);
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
