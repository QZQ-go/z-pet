// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import {
	createNativePetSurfaceIdleFramePlan,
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

describe("native pet surface spike idle frame plan", () => {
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
