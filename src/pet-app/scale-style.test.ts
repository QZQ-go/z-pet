// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { resolvePetLayoutContract } from "./layout";
import { applyPetScaleStyle } from "./scale-style";

describe("scale-style", () => {
	it("syncs pet scale and subject frame CSS variables to root and stage", () => {
		const root = document.createElement("div");
		const stage = document.createElement("div");
		const scale = 1.25;
		const { subjectFrameSize } = resolvePetLayoutContract(scale, false);

		applyPetScaleStyle({ root, stage, scale });

		for (const element of [root, stage]) {
			expect(element.style.getPropertyValue("--pet-scale")).toBe("1.25");
			expect(
				element.style.getPropertyValue("--pet-subject-frame-width"),
			).toBe(`${subjectFrameSize.width}px`);
			expect(
				element.style.getPropertyValue("--pet-subject-frame-height"),
			).toBe(`${subjectFrameSize.height}px`);
		}
		expect(root.dataset.petResizeLayoutActive).toBeUndefined();
		expect(root.style.getPropertyValue("--pet-resize-control-allowance-height")).toBe("0px");
	});

	it("marks resize layout active and exposes the control allowance height", () => {
		const root = document.createElement("div");
		const stage = document.createElement("div");
		const scale = 1.25;
		const { subjectFrameSize, controlAllowance } = resolvePetLayoutContract(scale, true);

		applyPetScaleStyle({ root, stage, scale, resizeLayoutActive: true });

		expect(root.dataset.petResizeLayoutActive).toBe("true");
		expect(root.style.getPropertyValue("--pet-resize-control-allowance-height")).toBe(`${controlAllowance.height}px`);
		expect(stage.style.getPropertyValue("--pet-resize-control-allowance-height")).toBe(`${controlAllowance.height}px`);
		expect(stage.style.getPropertyValue("--pet-subject-frame-width")).toBe(`${subjectFrameSize.width}px`);
		expect(stage.style.getPropertyValue("--pet-subject-frame-height")).toBe(`${subjectFrameSize.height}px`);
	});
});
