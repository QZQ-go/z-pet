// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import {
	createNativePetSurfaceFlipFramePlan,
	createNativePetSurfaceIdleFramePlan,
	createNativePetDcompSurfacePlan,
	resolveDcompSurfaceContainDraw,
	resolveNativePetSurfacePosition,
	resolveNativePetSurfaceFrameDurationMs,
	resolveNativePetSurfaceFlipFrameDurationMs,
	resolveNativePetSurfaceSampleSize,
	type NativePetSurfaceFlipFramePose,
	type NativePetSurfaceIdleFramePose,
} from "./native-pet-surface-spike";
import { DEFAULT_PET_IDLE_ANIMATION_POLICY } from "../runtime/pet-performance-profile";

function uniquePoseCount(poses: NativePetSurfaceIdleFramePose[]): number {
	return new Set(
		poses.map((pose) => [
			pose.translateY.toFixed(3),
			pose.rotateDeg.toFixed(3),
			pose.scale.toFixed(4),
		].join("|")),
	).size;
}

function minFlipScaleX(poses: NativePetSurfaceFlipFramePose[]): number {
	return Math.min(...poses.map((pose) => pose.scaleX));
}

describe("native pet surface spike idle frame plan", () => {
	it("centers native frames in physical pixels at the active scale factor", () => {
		expect(resolveNativePetSurfacePosition({
			hostPosition: { x: 100, y: 200 },
			hostSize: { width: 360, height: 480 },
			scaleFactor: 1.5,
			surfaceSize: { width: 320, height: 420 },
		})).toEqual({
			x: 210,
			y: 350,
		});
	});

	it("keeps native frame positions on negative-coordinate displays", () => {
		expect(resolveNativePetSurfacePosition({
			hostPosition: { x: -1720, y: 96 },
			hostSize: { width: 360, height: 480 },
			scaleFactor: 1.25,
			surfaceSize: { width: 320, height: 420 },
		})).toEqual({
			x: -1655,
			y: 186,
		});
	});

	it("falls back to a stable default native frame position without a host size", () => {
		expect(resolveNativePetSurfacePosition({
			hostPosition: null,
			hostSize: null,
			scaleFactor: 2,
			surfaceSize: { width: 320, height: 420 },
		})).toEqual({
			x: 128,
			y: 128,
		});
	});

	it("uses the default low-power idle frame duration without an fps override", () => {
		window.history.replaceState(null, "", "/");
		expect(resolveNativePetSurfaceFrameDurationMs()).toBe(67);
	});

	it("maps a dev fps query override to frame duration", () => {
		window.history.replaceState(null, "", "/?nativePetSurfaceFps=30");
		expect(resolveNativePetSurfaceFrameDurationMs()).toBe(33);

		window.history.replaceState(null, "", "/?nativePetSurfaceFps=24");
		expect(resolveNativePetSurfaceFrameDurationMs()).toBe(42);
	});

	it("keeps flip timing aligned with the WebView transition instead of idle fps overrides", () => {
		window.history.replaceState(null, "", "/?nativePetSurfaceFps=30");

		expect(resolveNativePetSurfaceFlipFrameDurationMs({ frameCount: 36 })).toBe(19);
		expect(resolveNativePetSurfaceFlipFrameDurationMs({
			frameCount: 36,
			frameDurationMs: 33,
		})).toBe(33);
	});

	it("maps a dev size query override to sample size", () => {
		window.history.replaceState(null, "", "/");
		expect(resolveNativePetSurfaceSampleSize()).toBe(320);

		window.history.replaceState(null, "", "/?nativePetSurfaceSize=640");
		expect(resolveNativePetSurfaceSampleSize()).toBe(640);

		window.history.replaceState(null, "", "/?nativePetSurfaceSize=5000");
		expect(resolveNativePetSurfaceSampleSize()).toBe(1024);
	});

	it("samples a multi-frame idle cycle with translate, rotate, and scale poses", () => {
		const plan = createNativePetSurfaceIdleFramePlan({
			naturalWidth: 320,
			naturalHeight: 440,
			sampleSize: 320,
			frameCount: 36,
			policy: DEFAULT_PET_IDLE_ANIMATION_POLICY,
		});

		expect(plan.poses).toHaveLength(36);
		expect(uniquePoseCount(plan.poses)).toBeGreaterThan(20);
		expect(plan.poses.some((pose) => pose.translateY < -3.5)).toBe(true);
		expect(plan.poses.some((pose) => Math.abs(pose.rotateDeg) > 1)).toBe(true);
		expect(plan.poses.some((pose) => pose.scale > 1.01)).toBe(true);
	});

	it("keeps every sampled pose inside one fixed transparent frame size", () => {
		const plan = createNativePetSurfaceIdleFramePlan({
			naturalWidth: 640,
			naturalHeight: 480,
			sampleSize: 320,
			frameCount: 12,
			policy: DEFAULT_PET_IDLE_ANIMATION_POLICY,
		});

		expect(plan.width).toBeGreaterThanOrEqual(plan.drawWidth);
		expect(plan.height).toBeGreaterThanOrEqual(
			plan.drawHeight + DEFAULT_PET_IDLE_ANIMATION_POLICY.translateYPx,
		);
		expect(plan.centerX).toBe(plan.width / 2);
		expect(plan.centerY).toBeGreaterThan(plan.height / 2);
	});
});

describe("native pet surface spike flip frame plan", () => {
	it("samples a flip from front to back through a narrow midline pose", () => {
		const plan = createNativePetSurfaceFlipFramePlan({
			naturalWidth: 320,
			naturalHeight: 440,
			sampleSize: 320,
			frameCount: 36,
		});

		expect(plan.poses).toHaveLength(36);
		expect(plan.poses[0]).toMatchObject({
			image: "front",
			rotationDeg: 0,
			scaleX: 1,
			perspectiveOffsetX: 0,
			shadeOpacity: 0,
			highlightOpacity: 0,
		});
		expect(plan.poses[plan.poses.length - 1]).toMatchObject({
			image: "back",
			rotationDeg: 180,
			scaleX: 1,
		});
		expect(plan.poses.some((pose) => pose.image === "front")).toBe(true);
		expect(plan.poses.some((pose) => pose.image === "back")).toBe(true);
		expect(minFlipScaleX(plan.poses)).toBeLessThan(0.12);
		expect(minFlipScaleX(plan.poses)).toBeGreaterThan(0.07);
		expect(plan.poses.every((pose) => pose.perspectiveOffsetX === 0)).toBe(true);
		expect(uniquePoseCount(plan.poses)).toBeGreaterThan(20);
		expect(plan.poses.some((pose) => pose.shadeOpacity > 0.25)).toBe(true);
		expect(plan.poses.some((pose) => pose.highlightOpacity > 0.12)).toBe(true);
	});

	it("eases the flip with slower endpoints and a faster middle", () => {
		const plan = createNativePetSurfaceFlipFramePlan({
			naturalWidth: 320,
			naturalHeight: 440,
			sampleSize: 320,
			frameCount: 37,
		});
		const rotations = plan.poses.map((pose) => pose.rotationDeg);
		const deltas = rotations.slice(1).map((rotation, index) =>
			rotation - rotations[index]
		);
		const firstDelta = deltas[0];
		const middleDelta = deltas[Math.floor(deltas.length / 2)];
		const lastDelta = deltas[deltas.length - 1];

		expect(firstDelta).toBeLessThan(middleDelta);
		expect(lastDelta).toBeLessThan(middleDelta);
		expect(Math.abs(firstDelta - lastDelta)).toBeLessThan(0.001);
		expect(middleDelta).toBeGreaterThan(firstDelta * 50);
	});

	it("keeps the flip smoke frames in one fixed transparent frame size", () => {
		const plan = createNativePetSurfaceFlipFramePlan({
			naturalWidth: 640,
			naturalHeight: 480,
			sampleSize: 320,
			frameCount: 18,
		});

		expect(plan.width).toBeGreaterThanOrEqual(plan.drawWidth);
		expect(plan.width).toBeGreaterThan(plan.drawWidth + 30);
		expect(plan.height).toBeGreaterThanOrEqual(plan.drawHeight);
		expect(plan.centerX).toBe(plan.width / 2);
		expect(plan.centerY).toBeGreaterThan(plan.height / 2);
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
