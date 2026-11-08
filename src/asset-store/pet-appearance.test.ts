import { describe, expect, it } from "vitest";
import {
	createDefaultPetAppearanceConfig,
	listPetAssets,
	type PetAppearanceConfig,
	replacePetAssetSource,
	replacePetSlotBinding,
	resolveAssetForSlot,
} from "./pet-appearance";

function createTestAppearance() {
	return createDefaultPetAppearanceConfig({
		idle: "/idle.webp",
		working: "/working.webp",
		"free-activity": "/rest-phone.webp",
		"feedback-head-pat": "/feedback-head-pat.webp",
		"feedback-shy": "/feedback-shy.webp",
		"feedback-phone-call": "/feedback-phone-call.webp",
		expression: "/expression.webp",
		"expression-singing": "/expression-singing.webp",
		"expression-crying": "/expression-crying.webp",
		"expression-angry": "/expression-angry.webp",
	});
}

describe("pet-appearance", () => {
	it("resolves a slot to the bound asset entry", () => {
		const appearance = createTestAppearance();

		expect(resolveAssetForSlot(appearance, "working")).toEqual({
			key: "working",
			src: "/working.webp",
			hitTestSrc: "/working.webp",
		});
	});

	it("falls back to the display source when hit test source is omitted", () => {
		const appearance = createTestAppearance();

		expect(resolveAssetForSlot(appearance, "free-activity").hitTestSrc).toBe(
			"/rest-phone.webp",
		);
	});

	it("lists the registered assets for management surfaces", () => {
		const appearance = createTestAppearance();

		expect(listPetAssets(appearance).map((asset) => asset.key)).toEqual([
			"idle",
			"working",
			"free-activity",
			"feedback-head-pat",
			"feedback-shy",
			"feedback-phone-call",
			"feedback-thinking",
			"expression",
			"expression-singing",
			"expression-crying",
			"expression-angry",
			"expression-happy",
			"expression-sleepy",
			"expression-smug",
			"expression-confused",
		]);
	});

	it("registers the free-activity, phone-call, and expression slots", () => {
		const appearance = createTestAppearance();

		expect(resolveAssetForSlot(appearance, "free-activity").src).toBe(
			"/rest-phone.webp",
		);
		expect(resolveAssetForSlot(appearance, "feedback-phone-call").src).toBe(
			"/feedback-phone-call.webp",
		);
		expect(resolveAssetForSlot(appearance, "expression").src).toBe(
			"/expression.webp",
		);
		expect(resolveAssetForSlot(appearance, "expression-singing").src).toBe(
			"/expression-singing.webp",
		);
		expect(resolveAssetForSlot(appearance, "expression-crying").src).toBe(
			"/expression-crying.webp",
		);
		expect(resolveAssetForSlot(appearance, "expression-angry").src).toBe(
			"/expression-angry.webp",
		);
	});

	it("rebinds a visual slot to a different asset key", () => {
		const appearance = replacePetSlotBinding(
			createTestAppearance(),
			"working",
			"idle",
		);

		expect(resolveAssetForSlot(appearance, "working")).toEqual({
			key: "idle",
			src: "/idle.webp",
			hitTestSrc: "/idle.webp",
		});
	});

	it("updates a registered asset source without changing its key", () => {
		const appearance = replacePetAssetSource(createTestAppearance(), "idle", {
			src: "/idle-v2.webp",
			hitTestSrc: "/idle-mask.webp",
		});

		expect(resolveAssetForSlot(appearance, "idle")).toEqual({
			key: "idle",
			src: "/idle-v2.webp",
			hitTestSrc: "/idle-mask.webp",
		});
	});

	it("fails fast when a slot binding is missing", () => {
		const appearance = {
			...createTestAppearance(),
			slotBindings: {
				idle: "idle",
				"free-activity": "rest-phone",
			},
		} as PetAppearanceConfig;

		expect(() => resolveAssetForSlot(appearance, "working")).toThrow(
			'slot binding for "working"',
		);
	});

	it("fails fast when a slot points to an unknown asset key", () => {
		const appearance = createTestAppearance();
		appearance.slotBindings.working = "missing";

		expect(() => resolveAssetForSlot(appearance, "working")).toThrow(
			'references missing asset "missing"',
		);
	});
});
