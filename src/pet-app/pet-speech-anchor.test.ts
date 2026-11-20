// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { locatePetSpeechPortrait } from "../asset-store/pet-speech-portrait";
import { loadPetImageForCanvas } from "../asset-store/pet-geometry";
import { readPetSpeechAnchor, setPetSpeechAvatarSource } from "./pet-speech-anchor";

vi.mock("../asset-store/pet-geometry", async (original) => ({
	...(await original<typeof import("../asset-store/pet-geometry")>()),
	loadPetImageForCanvas: vi.fn(),
}));
vi.mock("../asset-store/suite-avatar-image", () => ({ samplePetPortrait: () => ({}) }));
vi.mock("../asset-store/pet-speech-portrait", () => ({ locatePetSpeechPortrait: vi.fn() }));

function mountFace() {
	const root = document.createElement("div");
	root.innerHTML = '<div data-pet-subject-frame><div class="pet-card"><div class="pet-card__face--front"><img class="pet-image" src="/idle.webp"></div></div></div>';
	const image = root.querySelector("img")!;
	Object.defineProperties(image, {
		complete: { value: true }, naturalWidth: { value: 1500 }, naturalHeight: { value: 2000 },
	});
	const rect = new DOMRect(20, 30, 400, 400);
	vi.spyOn(image, "getBoundingClientRect").mockReturnValue(rect);
	vi.spyOn(root.firstElementChild!, "getBoundingClientRect").mockReturnValue(rect);
	return { root, image };
}

function untilMeasured(root: HTMLElement) {
	return new Promise<void>((resolve) => root.addEventListener("pet-speech-anchor-change", () => resolve(), { once: true }));
}

describe("visible sprite speech anchor", () => {
	beforeEach(() => {
		vi.resetAllMocks();
		vi.mocked(loadPetImageForCanvas).mockResolvedValue(document.createElement("img"));
		vi.mocked(locatePetSpeechPortrait).mockReturnValue({ left: 0.2, right: 0.8, y: 0.7 });
	});

	it("projects source points through contain letterboxing and follows resize without decoding again", async () => {
		const { root, image } = mountFace();
		const ready = untilMeasured(root);
		expect(readPetSpeechAnchor(root)).toBeNull();
		await ready;
		expect(readPetSpeechAnchor(root)).toEqual({ left: 130, right: 310, y: 310 });
		vi.mocked(image.getBoundingClientRect).mockReturnValue(new DOMRect(100, 150, 200, 200));
		expect(readPetSpeechAnchor(root)).toEqual({ left: 155, right: 245, y: 290 });
		expect(loadPetImageForCanvas).toHaveBeenCalledTimes(1);
	});

	it("applies a saved avatar crop only when its source matches the current pose", async () => {
		const { root, image } = mountFace();
		const assetRef = { type: "user", assetId: "idle-id" } as const;
		const crop = { x: 0.2, y: 0.4, width: 0.6, height: 0.45 };
		setPetSpeechAvatarSource(root, { schemaVersion: 1, assetRef, source: { assetRef, crop } }, {
			"idle-id": { ...assetRef, src: "/idle.webp", hitTestSrc: "/idle.webp" },
		});
		const idleReady = untilMeasured(root);
		readPetSpeechAnchor(root);
		await idleReady;
		expect(locatePetSpeechPortrait).toHaveBeenLastCalledWith({}, crop);
		image.src = "/other.webp";
		const otherReady = untilMeasured(root);
		expect(readPetSpeechAnchor(root)).toBeNull();
		await otherReady;
		expect(locatePetSpeechPortrait).toHaveBeenLastCalledWith({}, undefined);
	});

	it("falls back to measured foreground bounds when canvas cannot read the image", async () => {
		const { root } = mountFace();
		const bounds = { left: 45, right: 150, top: 200, bottom: 285 };
		for (const [side, value] of Object.entries(bounds)) root.style.setProperty(`--pet-visual-${side}-px`, value + "px");
		vi.mocked(loadPetImageForCanvas).mockRejectedValue(new Error("unsupported canvas"));
		const ready = untilMeasured(root);
		readPetSpeechAnchor(root);
		await ready;
		expect(readPetSpeechAnchor(root)).toEqual({ left: 65, right: 170, y: 272.5 });
	});
});
