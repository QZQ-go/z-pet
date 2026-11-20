import { describe, expect, it } from "vitest";
import { locatePetSpeechPortrait } from "./pet-speech-portrait";

function sprite(width: number, height: number) {
	const data = new Uint8ClampedArray(width * height * 4);
	function paint(x: number, y: number, w: number, h: number, lightness = 220) {
		for (let row = y; row < y + h; row++) {
			for (let col = x; col < x + w; col++) {
				data.set([lightness, lightness, lightness, 255], (row * width + col) * 4);
			}
		}
	}
	return { width, height, data, paint };
}

describe("speech portrait", () => {
	it("tracks a compact mascot's changing eye line below a large transparent margin", () => {
		const pet = sprite(120, 160);
		pet.paint(20, 86, 80, 62);
		pet.paint(57, 48, 3, 3); // detached thought mark
		for (const eyeRow of [109, 123]) {
			pet.paint(20, 86, 80, 62);
			pet.paint(32, eyeRow, 13, 2, 20);
			pet.paint(73, eyeRow, 13, 2, 20);
			const anchor = locatePetSpeechPortrait(pet)!;
			expect(anchor.y * pet.height).toBeGreaterThanOrEqual(eyeRow);
			expect(anchor.y * pet.height).toBeLessThan(eyeRow + 9);
			expect(anchor.left * pet.width).toBe(20);
			expect(anchor.right * pet.width).toBe(100);
		}
	});

	it("isolates the head of a tall upright sprite with a wider skirt", () => {
		const pet = sprite(120, 160);
		pet.paint(38, 10, 44, 43);
		pet.paint(45, 53, 30, 70);
		pet.paint(24, 95, 72, 28);
		pet.paint(48, 123, 23, 25);
		pet.paint(46, 36, 6, 2, 15);
		pet.paint(67, 36, 6, 2, 15);
		const anchor = locatePetSpeechPortrait(pet)!;
		expect(anchor.y * pet.height).toBeLessThan(50);
		expect(anchor.left * pet.width).toBe(38);
		expect(anchor.right * pet.width).toBe(82);
	});

	it("uses an authored portrait when a side-facing figure's face is off center", () => {
		const pet = sprite(120, 160);
		pet.paint(10, 10, 100, 130);
		pet.paint(77, 113, 8, 3, 20);
		pet.paint(94, 113, 8, 3, 20);
		const crop = { x: 70 / 120, y: 90 / 160, width: 40 / 120, height: 40 / 160 };
		const anchor = locatePetSpeechPortrait(pet, crop)!;
		expect(anchor.left * pet.width).toBe(70);
		expect(anchor.y * pet.height).toBeGreaterThan(111);
		expect(anchor.y * pet.height).toBeLessThan(120);
	});

	it("returns no anchor for a transparent frame", () => {
		expect(locatePetSpeechPortrait(sprite(16, 16))).toBeNull();
	});
});
