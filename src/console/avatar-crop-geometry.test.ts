import { describe, expect, it } from "vitest";
import {
	createAvatarCrop,
	moveAvatarCrop,
	normalizeAvatarCrop,
	resizeAvatarCrop,
	scaleAvatarCrop,
} from "./avatar-crop-geometry";

describe("avatar crop geometry", () => {
	it("starts with the full short side visible and centers the square", () => {
		const crop = createAvatarCrop({ width: 1200, height: 800 });

		expect(crop).toEqual({ x: 200, y: 0, size: 800 });
		expect(normalizeAvatarCrop(crop, { width: 1200, height: 800 })).toEqual({
			x: 1 / 6,
			y: 0,
			width: 2 / 3,
			height: 1,
		});
	});

	it("restores a saved crop without forcing normalized width and height to match", () => {
		const crop = createAvatarCrop({ width: 800, height: 1200 }, {
			x: 0.25,
			y: 1 / 6,
			width: 0.5,
			height: 1 / 3,
		});

		expect(crop).toEqual({ x: 200, y: 200, size: 400 });
	});

	it("uses the recommendation for an empty or stale crop, and preserves a valid manual framing", () => {
		const image = { width: 800, height: 1200 };
		const recommended = { x: 0.125, y: 0, width: 0.75, height: 0.5 };
		const saved = { x: 0.25, y: 1 / 6, width: 0.5, height: 1 / 3 };
		const invalid = { ...saved, height: 0.5 };
		expect(createAvatarCrop(image, undefined, recommended)).toEqual({ x: 100, y: 0, size: 600 });
		expect(createAvatarCrop(image, invalid, recommended)).toEqual(createAvatarCrop(image, recommended));
		expect(createAvatarCrop(image, saved, recommended)).toEqual({ x: 200, y: 200, size: 400 });
	});

	it("moves and clamps the frame to the source image", () => {
		const image = { width: 1000, height: 700 };
		const crop = { x: 250, y: 100, size: 500 };

		expect(moveAvatarCrop(crop, image, 900, -500)).toEqual({ x: 500, y: 0, size: 500 });
	});

	it("resizes from a corner while keeping the opposite corner fixed", () => {
		const image = { width: 1000, height: 800 };
		const crop = { x: 200, y: 100, size: 400 };

		expect(resizeAvatarCrop(crop, image, "se", 100, 60)).toEqual({ x: 200, y: 100, size: 480 });
		expect(resizeAvatarCrop(crop, image, "nw", -100, -60)).toEqual({ x: 120, y: 20, size: 480 });
	});

	it("scales around the current center and never exceeds the short side", () => {
		const image = { width: 1000, height: 600 };
		const crop = scaleAvatarCrop({ x: 300, y: 100, size: 300 }, image, 900);

		expect(crop).toEqual({ x: 150, y: 0, size: 600 });
	});
});
