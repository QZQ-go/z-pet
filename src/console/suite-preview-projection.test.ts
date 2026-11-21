import { describe, expect, it } from "vitest";
import type { PetVisualGeometry } from "../asset-store/pet-geometry";
import { DEFAULT_PET_IDLE_ANIMATION_POLICY as idle } from "../runtime/pet-performance-profile";
import {
	resolveSuitePreviewImageRect,
	SUITE_PREVIEW_MAX_COMPOSITION_OFFSET_RATIO,
	SUITE_PREVIEW_MAX_VISIBLE_PIXEL_RATIO,
} from "./suite-preview-projection";

const stageSize = { width: 310, height: 260 };

function createGeometry(
	width: number, height: number, left: number, top: number, right: number, bottom: number,
): PetVisualGeometry {
	return {
		imageSize: { width, height },
		bounds: { left: left / width, top: top / height, right: right / width, bottom: bottom / height },
	};
}

function visibleEdges(geometry: PetVisualGeometry) {
	const { bounds } = geometry;
	const image = resolveSuitePreviewImageRect(stageSize, geometry, idle)!;
	return {
		left: image.left + image.width * bounds.left,
		right: image.left + image.width * bounds.right,
		top: image.top + image.height * bounds.top,
		bottom: image.top + image.height * bounds.bottom,
	};
}

describe("resolveSuitePreviewImageRect", () => {
	it("fits the same outline identically on different transparent canvases", () => {
		const regular = visibleEdges(createGeometry(150, 200, 21, 92, 129, 187));
		const asymmetric = visibleEdges(createGeometry(338, 130, 221, 10, 329, 105));
		expect(asymmetric.left).toBeCloseTo(regular.left);
		expect(asymmetric.right).toBeCloseTo(regular.right);
		expect(asymmetric.top).toBeCloseTo(regular.top);
		expect(asymmetric.bottom).toBeCloseTo(regular.bottom);
	});

	it.each([
		["near square", createGeometry(150, 200, 21, 92, 129, 187)],
		["tall", createGeometry(150, 200, 46, 17, 104, 195)],
		["wide", createGeometry(150, 200, 7, 112, 143, 171)],
	])("centers a %s subject and reserves both motion axes", (_name, geometry) => {
		const { left, right, top, bottom } = visibleEdges(geometry);
		const centerX = stageSize.width / 2;
		const centerY = stageSize.height / 2;
		expect((left + right) / 2).toBeCloseTo(centerX);
		expect((top + bottom) / 2).toBeCloseTo(centerY);

		for (const angle of [-idle.rotateDeg, idle.rotateDeg]) {
			const radians = angle * Math.PI / 180;
			const scale = 1 + idle.scaleAmplitude;
			for (const x of [left, right]) {
				for (const y of [top, bottom]) {
					const dx = scale * (x - centerX);
					const dy = scale * (y - centerY);
					const movedX = centerX + dx * Math.cos(radians) - dy * Math.sin(radians);
					const movedY = centerY + dx * Math.sin(radians) + dy * Math.cos(radians);
					expect(movedX).toBeGreaterThanOrEqual(0);
					expect(movedX).toBeLessThanOrEqual(stageSize.width);
					expect(movedY - idle.translateYPx).toBeGreaterThanOrEqual(0);
					expect(movedY).toBeLessThanOrEqual(stageSize.height);
				}
			}
		}
	});

	it("scales dense mascots down by alpha coverage while preserving their center", () => {
		const geometry = {
			...createGeometry(100, 100, 10, 10, 90, 90),
			visiblePixelRatio: 0.6,
		};
		const normalRect = resolveSuitePreviewImageRect(stageSize, { ...geometry, visiblePixelRatio: undefined }, idle)!;
		const normalCoverage = normalRect.width * (geometry.bounds.right - geometry.bounds.left)
			* normalRect.height * (geometry.bounds.bottom - geometry.bounds.top)
			* geometry.visiblePixelRatio
			/ (stageSize.width * stageSize.height);
		const rect = resolveSuitePreviewImageRect(stageSize, geometry, idle)!;
		expect(rect.width / geometry.imageSize.width).toBeCloseTo(
			(normalRect.width / geometry.imageSize.width)
				* Math.sqrt(SUITE_PREVIEW_MAX_VISIBLE_PIXEL_RATIO / normalCoverage),
		);
		expect(rect.left + rect.width * (geometry.bounds.left + geometry.bounds.right) / 2).toBeCloseTo(stageSize.width / 2);
		expect(rect.top + rect.height * (geometry.bounds.top + geometry.bounds.bottom) / 2).toBeCloseTo(stageSize.height / 2);
		expect(
			rect.width * (geometry.bounds.right - geometry.bounds.left)
				* rect.height * (geometry.bounds.bottom - geometry.bounds.top)
				* geometry.visiblePixelRatio! / (stageSize.width * stageSize.height),
		)
			.toBeCloseTo(SUITE_PREVIEW_MAX_VISIBLE_PIXEL_RATIO);
	});

	it("scales dense compact silhouettes while preserving their canvas composition", () => {
		const geometry = {
			imageSize: { width: 1500, height: 2000 },
			bounds: {
				left: 0.14133333333333334,
				top: 0.46,
				right: 0.8606666666666667,
				bottom: 0.936,
			},
			visiblePixelRatio: 0.2880663333333333,
		};
		const normalRect = resolveSuitePreviewImageRect(
			stageSize,
			{ ...geometry, visiblePixelRatio: undefined },
			idle,
		)!;
		const rect = resolveSuitePreviewImageRect(stageSize, geometry, idle)!;

		expect(rect.width / normalRect.width).toBeLessThan(0.6);
		expect(rect.left + rect.width * (geometry.bounds.left + geometry.bounds.right) / 2)
			.toBeCloseTo(stageSize.width / 2);
		const visibleCenterY = rect.top + rect.height * (geometry.bounds.top + geometry.bounds.bottom) / 2;
		expect(visibleCenterY).toBeCloseTo(
			stageSize.height / 2 + stageSize.height * SUITE_PREVIEW_MAX_COMPOSITION_OFFSET_RATIO,
		);
	});

	it("keeps a lightly filled full-body mascot at its normal contained size", () => {
		const geometry = { ...createGeometry(100, 200, 40, 20, 60, 180), visiblePixelRatio: 0.08 };
		const normalRect = resolveSuitePreviewImageRect(stageSize, { ...geometry, visiblePixelRatio: undefined }, idle)!;
		const rect = resolveSuitePreviewImageRect(stageSize, geometry, idle)!;

		expect(rect).toEqual(normalRect);
	});

	it("keeps dense portrait pets at their regular contained size", () => {
		const geometry = { ...createGeometry(1024, 1024, 254.5, 42, 769.5, 982), visiblePixelRatio: 0.4936893203883495 };
		const normalRect = resolveSuitePreviewImageRect(stageSize, { ...geometry, visiblePixelRatio: undefined }, idle)!;
		const rect = resolveSuitePreviewImageRect(stageSize, geometry, idle)!;

		expect(rect).toEqual(normalRect);
	});
});
