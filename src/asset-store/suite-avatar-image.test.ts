import { describe, expect, it } from "vitest";
import { recommendSuiteAvatarCrop } from "./suite-avatar-image";

function scan(width: number, height: number, alpha: (x: number, y: number) => number) {
	const data = new Uint8ClampedArray(width * height * 4);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			data[(y * width + x) * 4 + 3] = alpha(x, y);
		}
	}
	return { data, width, height };
}

describe("automatic suite avatar framing", () => {
	it("frames the upper silhouette of an off-center upright sprite and ignores a stray opaque pixel", () => {
		const sample = scan(100, 160, (x, y) => {
			if (x === 0 && y === 0) return 255;
			if (y >= 40 && y < 80 && x >= 60 && x < 90) return 255;
			if (y >= 80 && y < 140 && x >= 48 && x < 70) return 255;
			return 0;
		});
		const crop = recommendSuiteAvatarCrop(sample, { width: 1000, height: 1600 })!;
		expect(crop.x).toBeCloseTo(0.48);
		expect(crop.y).toBeCloseTo(374 / 1600);
		expect(crop.width).toBeCloseTo(0.52);
		expect(crop.height).toBeCloseTo(520 / 1600);
	});

	it("centers a square around a compact pet low in the canvas and leaves room at its edges", () => {
		const sample = scan(100, 160, (x, y) => x >= 30 && x < 75 && y >= 100 && y < 140 ? 255 : 1);
		const crop = recommendSuiteAvatarCrop(sample, { width: 1000, height: 1600 });
		expect(crop).toEqual({ x: 282 / 1000, y: 957 / 1600, width: 486 / 1000, height: 486 / 1600 });
	});

	it("constrains the crop to a square inside a narrow source", () => {
		const sample = scan(8, 160, () => 255);
		const crop = recommendSuiteAvatarCrop(sample, { width: 80, height: 1600 });
		expect(crop?.x).toBe(0);
		expect(crop?.y).toBe(0);
		expect(crop?.width).toBe(1);
		expect(crop?.height).toBe(80 / 1600);
	});

	it("skips a transparent or faint image", () => {
		const sample = scan(80, 100, () => 47);
		expect(recommendSuiteAvatarCrop(sample, sample)).toBeNull();
	});
});
