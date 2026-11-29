import { describe, expect, it } from "vitest";
import {
	resolvePetVisualCalibration,
	resolvePetVisualRect,
	resolvePetVisualScale,
} from "./pet-visual-scaling";
import type { PetVisualGeometry } from "./pet-geometry";

describe("pet visual scaling", () => {
	it("normalizes square and portrait source canvases to the same visible height", () => {
		const squareGeometry: PetVisualGeometry = {
			imageSize: { width: 1024, height: 1024 },
			bounds: { left: 0.08, top: 0.04, right: 0.92, bottom: 0.96 },
		};
		const portraitGeometry: PetVisualGeometry = {
			imageSize: { width: 1086, height: 1448 },
			bounds: { left: 0.2, top: 0.025, right: 0.8, bottom: 0.975 },
		};
		const subjectSize = { width: 320, height: 440 };

		expect(resolvePetVisualScale(squareGeometry, subjectSize)).toBeCloseTo(1.359, 2);
		expect(resolvePetVisualScale(portraitGeometry, subjectSize)).toBeCloseTo(1, 1);
		expect(resolvePetVisualCalibration(squareGeometry, subjectSize).visibleHeight).toBeCloseTo(400);
		expect(resolvePetVisualCalibration(portraitGeometry, subjectSize).visibleHeight).toBeCloseTo(400);
	});

	it("keeps the bottom-center anchor while allowing a calibrated subject to exceed the frame width", () => {
		const geometry: PetVisualGeometry = {
			imageSize: { width: 1024, height: 1024 },
			bounds: { left: 0.08, top: 0.04, right: 0.92, bottom: 0.96 },
		};
		const subjectSize = { width: 320, height: 440 };
		const scale = resolvePetVisualScale(geometry, subjectSize);
		const rect = resolvePetVisualRect(geometry, subjectSize, scale);

		expect(rect.left).toBeLessThan(0);
		expect(rect.right).toBeGreaterThan(subjectSize.width);
		expect(rect.bottom).toBe(subjectSize.height);
		expect(rect.height).toBeCloseTo(400);
	});
});
