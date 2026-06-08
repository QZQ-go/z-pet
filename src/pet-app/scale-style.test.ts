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

	it("separates the resize canvas size from the preview subject size", () => {
		const root = document.createElement("div");
		const stage = document.createElement("div");
		const previewScale = 0.75;
		const canvasScale = 1.5;
		const { subjectFrameSize: previewFrameSize } = resolvePetLayoutContract(
			previewScale,
			true,
		);
		const { subjectFrameSize: canvasFrameSize } = resolvePetLayoutContract(
			canvasScale,
			true,
		);

		applyPetScaleStyle({
			root,
			stage,
			scale: previewScale,
			resizeLayoutActive: true,
			resizeCanvasScale: canvasScale,
		});

		expect(stage.style.getPropertyValue("--pet-subject-frame-width")).toBe(
			`${previewFrameSize.width}px`,
		);
		expect(stage.style.getPropertyValue("--pet-subject-frame-height")).toBe(
			`${previewFrameSize.height}px`,
		);
		expect(
			stage.style.getPropertyValue("--pet-resize-canvas-frame-width"),
		).toBe(`${canvasFrameSize.width}px`);
		expect(
			stage.style.getPropertyValue("--pet-resize-canvas-frame-height"),
		).toBe(`${canvasFrameSize.height}px`);
		expect(stage.style.getPropertyValue("--pet-resize-preview-offset-x")).toBe(
			"120px",
		);
		expect(
			stage.style.getPropertyValue("--pet-resize-preview-anchor-offset-y"),
		).toBe("330px");
	});

	it("can anchor resize previews to the entered bottom edge", () => {
		const root = document.createElement("div");
		const stage = document.createElement("div");

		applyPetScaleStyle({
			root,
			stage,
			scale: 0.75,
			resizeLayoutActive: true,
			resizePreviewAnchorScale: 1,
		});

		expect(
			stage.style.getPropertyValue("--pet-resize-preview-anchor-offset-y"),
		).toBe("110px");

		applyPetScaleStyle({
			root,
			stage,
			scale: 1.25,
			resizeLayoutActive: true,
			resizePreviewAnchorScale: 1,
		});

		expect(
			stage.style.getPropertyValue("--pet-resize-preview-anchor-offset-y"),
		).toBe("-110px");
	});

	it("clears the resize preview anchor offset outside resize layout", () => {
		const root = document.createElement("div");
		const stage = document.createElement("div");

		applyPetScaleStyle({
			root,
			stage,
			scale: 0.75,
			resizeLayoutActive: false,
			resizePreviewAnchorScale: 1,
		});

		expect(
			stage.style.getPropertyValue("--pet-resize-preview-anchor-offset-y"),
		).toBe("0px");
	});
});
