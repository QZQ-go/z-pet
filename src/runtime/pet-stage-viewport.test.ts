import { describe, expect, it } from "vitest";
import {
	resolvePetStageViewportLayout,
	resolvePetStageViewportProfileLayout,
	type PetStageViewportInput,
	type PetStageViewportProfileTransform,
	type PetStageViewportVisualBounds,
} from "./pet-stage-viewport";

const baseInput = {
	viewportWidth: 480,
	viewportHeight: 520,
	subjectBaseWidth: 320,
	subjectBaseHeight: 440,
	visualBounds: {
		left: 0.2,
		top: 0.1,
		right: 0.8,
		bottom: 0.9,
	},
	visualGeometryStatus: "ready",
	minScale: 0.4,
	maxScale: 1.6,
	fitMode: "contain",
	anchor: "bottom-center",
} satisfies PetStageViewportInput;

type PetStageViewportInputOverrides = Omit<Partial<PetStageViewportInput>, "visualBounds"> & {
	visualBounds?: Partial<PetStageViewportVisualBounds>;
};

function resolveLayout(overrides: PetStageViewportInputOverrides = {}) {
	return resolvePetStageViewportLayout({
		...baseInput,
		...overrides,
		visualBounds: {
			...baseInput.visualBounds,
			...overrides.visualBounds,
		},
	});
}

describe("resolvePetStageViewportLayout", () => {
	it("fits visual bounds by width when width is tighter", () => {
		const layout = resolveLayout({
			viewportWidth: 240,
			viewportHeight: 700,
			maxScale: 2,
		});

		expect(layout.fits).toBe(true);
		expect(layout.isConstrainedBy).toBe("width");
		expect(layout.scale).toBeCloseTo(1.25, 6);
		expect(layout.visualRect.width).toBeCloseTo(layout.availableRect.width, 6);
		expect(layout.overflow).toEqual({ x: false, y: false });
	});

	it("fits visual bounds by height when height is tighter", () => {
		const layout = resolveLayout({
			viewportWidth: 800,
			viewportHeight: 176,
			maxScale: 2,
		});

		expect(layout.fits).toBe(true);
		expect(layout.isConstrainedBy).toBe("height");
		expect(layout.scale).toBeCloseTo(0.5, 6);
		expect(layout.visualRect.height).toBeCloseTo(layout.availableRect.height, 6);
		expect(layout.overflow).toEqual({ x: false, y: false });
	});

	it("uses reserved insets as the available rect for contain fit", () => {
		const layout = resolveLayout({
			viewportWidth: 500,
			viewportHeight: 500,
			reservedInsets: {
				top: 10,
				right: 20,
				bottom: 30,
				left: 40,
			},
		});

		expect(layout.availableRect).toEqual({
			x: 40,
			y: 10,
			width: 440,
			height: 460,
		});
		expect(layout.fits).toBe(true);
		expect(layout.visualRect.x).toBeGreaterThanOrEqual(layout.availableRect.x);
		expect(layout.visualRect.y).toBeGreaterThanOrEqual(layout.availableRect.y);
	});

	it("uses caller-provided visual bounds instead of a chat-specific ratio", () => {
		const narrowVisual = resolveLayout({
			viewportWidth: 240,
			viewportHeight: 2000,
			visualBounds: {
				left: 0.4,
				right: 0.6,
			},
			maxScale: 5,
		});
		const wideVisual = resolveLayout({
			viewportWidth: 240,
			viewportHeight: 2000,
			visualBounds: {
				left: 0.1,
				right: 0.9,
			},
			maxScale: 5,
		});

		expect(narrowVisual.scale).toBeGreaterThan(wideVisual.scale);
		expect(narrowVisual.visualRect.width).toBeCloseTo(240, 6);
		expect(wideVisual.visualRect.width).toBeCloseTo(240, 6);
	});

	it("shrinks scale when a large viewport later becomes small", () => {
		const large = resolveLayout({
			viewportWidth: 900,
			viewportHeight: 760,
			maxScale: 3,
		});
		const small = resolveLayout({
			viewportWidth: 260,
			viewportHeight: 300,
			maxScale: 3,
		});

		expect(large.fits).toBe(true);
		expect(small.fits).toBe(true);
		expect(small.scale).toBeLessThan(large.scale);
		expect(small.visualRect.width).toBeLessThanOrEqual(small.availableRect.width);
		expect(small.visualRect.height).toBeLessThanOrEqual(small.availableRect.height);
	});

	it("caps scale at maxScale without overflowing the visual rect", () => {
		const layout = resolveLayout({
			viewportWidth: 2000,
			viewportHeight: 2000,
			maxScale: 1.2,
		});

		expect(layout.fits).toBe(true);
		expect(layout.isConstrainedBy).toBe("max-scale");
		expect(layout.scale).toBe(1.2);
		expect(layout.overflow).toEqual({ x: false, y: false });
	});

	it("reports unfit instead of silently clipping when minScale cannot fit", () => {
		const layout = resolveLayout({
			viewportWidth: 80,
			viewportHeight: 80,
			minScale: 1,
			maxScale: 2,
		});

		expect(layout.fits).toBe(false);
		expect(layout.isConstrainedBy).toBe("unfit");
		expect(layout.unfitReason).toBe("viewport-too-small");
		expect(layout.overflow.x || layout.overflow.y).toBe(true);
		expect(layout.isBelowMinScale).toBe(false);
	});

	it("keeps report-unfit policy strict when minScale cannot fit", () => {
		const layout = resolveLayout({
			viewportWidth: 80,
			viewportHeight: 80,
			minScale: 1,
			maxScale: 2,
			minScalePolicy: "report-unfit",
		});

		expect(layout.fits).toBe(false);
		expect(layout.isConstrainedBy).toBe("unfit");
		expect(layout.unfitReason).toBe("viewport-too-small");
		expect(layout.isBelowMinScale).toBe(false);
	});

	it("can prefer contain below minScale without visual overflow", () => {
		const layout = resolveLayout({
			viewportWidth: 80,
			viewportHeight: 80,
			minScale: 1,
			maxScale: 2,
			minScalePolicy: "prefer-contain",
		});

		expect(layout.fits).toBe(true);
		expect(layout.unfitReason).toBeUndefined();
		expect(layout.scale).toBeLessThan(1);
		expect(layout.isBelowMinScale).toBe(true);
		expect(layout.isConstrainedBy).toBe("height");
		expect(layout.visualRect.width).toBeLessThanOrEqual(layout.availableRect.width);
		expect(layout.visualRect.height).toBeCloseTo(layout.availableRect.height, 6);
		expect(layout.overflow).toEqual({ x: false, y: false });
	});

	it("does not report overflow for contain fits that only differ by floating point precision", () => {
		const layout = resolvePetStageViewportLayout({
			viewportWidth: 260,
			viewportHeight: 360,
			subjectBaseWidth: 320,
			subjectBaseHeight: 440,
			visualBounds: {
				left: 316 / 1529,
				top: 127 / 2048,
				right: 1203 / 1529,
				bottom: 1981 / 2048,
			},
			visualGeometryStatus: "fallback",
			minScale: 0.62,
			maxScale: 1.6,
			minScalePolicy: "prefer-contain",
			fitMode: "contain",
			anchor: "bottom-center",
			reservedInsets: {
				left: 13,
				right: 13,
				top: 14.4,
				bottom: 57.6,
			},
		});

		expect(layout.fits).toBe(true);
		expect(layout.overflow).toEqual({ x: false, y: false });
		expect(layout.visualRect.y + layout.visualRect.height).toBeCloseTo(
			layout.availableRect.y + layout.availableRect.height,
			6,
		);
	});

	it("reports invalid viewport for non-positive dimensions", () => {
		const layout = resolveLayout({
			viewportWidth: 0,
			viewportHeight: 320,
		});

		expect(layout.fits).toBe(false);
		expect(layout.isConstrainedBy).toBe("unfit");
		expect(layout.unfitReason).toBe("invalid-viewport");
	});

	it("reports invalid visual bounds for reversed or out-of-range bounds", () => {
		const layout = resolveLayout({
			visualBounds: {
				left: 0.8,
				right: 0.2,
			},
		});

		expect(layout.fits).toBe(false);
		expect(layout.isConstrainedBy).toBe("unfit");
		expect(layout.unfitReason).toBe("invalid-visual-bounds");
	});
});

describe("resolvePetStageViewportProfileLayout", () => {
	const identityProfile: PetStageViewportProfileTransform = {
		scaleMultiplier: 1,
		offsetX: 0,
		offsetY: 0,
	};

	function resolveProfileLayout(
		profile: PetStageViewportProfileTransform,
		overrides: PetStageViewportInputOverrides = {},
		minProfileScale?: number,
	) {
		return resolvePetStageViewportProfileLayout({
			...baseInput,
			...overrides,
			visualBounds: {
				...baseInput.visualBounds,
				...overrides.visualBounds,
			},
			profile,
			...(minProfileScale !== undefined ? { minProfileScale } : {}),
		});
	}

	it("preserves the auto layout and reports limits for an identity profile", () => {
		const auto = resolveLayout();
		const { profileFit, ...profiled } = resolveProfileLayout(identityProfile);

		expect(profiled).toEqual(auto);
		expect(profileFit).toMatchObject({ requestedMultiplier: 1, effectiveMultiplier: 1, maxMultiplier: 1, limit: "height" });
	});

	it("scales the subject by the multiplier and keeps it inside the stage", () => {
		// maxScale caps the auto fit while the stage still has contain slack,
		// so the multiplier is the binding constraint after the transform.
		const auto = resolveLayout({ viewportWidth: 2000, viewportHeight: 2000, maxScale: 1 });
		const profiled = resolveProfileLayout(
			{ scaleMultiplier: 1.5, offsetX: 0, offsetY: 0 },
			{ viewportWidth: 2000, viewportHeight: 2000, maxScale: 1 },
		);

		expect(profiled.scale).toBeCloseTo(auto.scale * 1.5, 6);
		expect(profiled.isConstrainedBy).toBe("profile");
		expect(profiled.fits).toBe(true);
		expect(profiled.visualRect.width).toBeLessThanOrEqual(profiled.availableRect.width);
		expect(profiled.visualRect.height).toBeLessThanOrEqual(profiled.availableRect.height);
	});

	it("caps an enlarging profile at the stage contain scale as the hard constraint", () => {
		const profiled = resolveProfileLayout(
			{ scaleMultiplier: 8, offsetX: 0, offsetY: 0 },
			{ viewportWidth: 2000, viewportHeight: 2000 },
		);

		const containScale = Math.min(
			profiled.availableRect.width / (baseInput.subjectBaseWidth * (baseInput.visualBounds.right - baseInput.visualBounds.left)),
			profiled.availableRect.height / (baseInput.subjectBaseHeight * (baseInput.visualBounds.bottom - baseInput.visualBounds.top)),
		);

		expect(containScale).toBeGreaterThan(baseInput.maxScale);
		expect(profiled.scale).toBeCloseTo(containScale, 6);
		expect(profiled.profileFit).toMatchObject({ requestedMultiplier: 8, limit: "height" });
		expect(profiled.fits).toBe(true);
		expect(profiled.visualRect.height).toBeCloseTo(profiled.availableRect.height, 6);
	});

	it("shifts the visual rect by normalized offsets of the available rect", () => {
		// A small maxScale leaves slack on both axes so the offsets are not clamped.
		const auto = resolveLayout({ viewportWidth: 900, viewportHeight: 760, maxScale: 0.5 });
		const profiled = resolveProfileLayout(
			{ scaleMultiplier: 1, offsetX: 0.25, offsetY: -0.3 },
			{ viewportWidth: 900, viewportHeight: 760, maxScale: 0.5 },
		);

		expect(profiled.visualRect.x).toBeCloseTo(
			auto.visualRect.x + 0.25 * auto.availableRect.width,
			6,
		);
		expect(profiled.visualRect.y).toBeCloseTo(
			auto.visualRect.y - 0.3 * auto.availableRect.height,
			6,
		);
		expect(profiled.fits).toBe(true);
	});

	it("clamps extreme offsets so the subject cannot leave the stage", () => {
		const profiled = resolveProfileLayout({ scaleMultiplier: 0.8, offsetX: 5, offsetY: -5 });

		expect(profiled.visualRect.x).toBeCloseTo(
			profiled.availableRect.x + profiled.availableRect.width - profiled.visualRect.width,
			6,
		);
		expect(profiled.visualRect.y).toBeCloseTo(profiled.availableRect.y, 6);
		expect(profiled.overflow).toEqual({ x: false, y: false });
	});

	it("allows a shrinking profile below minScale and reports it", () => {
		const auto = resolveLayout({ viewportWidth: 240, viewportHeight: 700, maxScale: 2 });
		const profiled = resolveProfileLayout(
			{ scaleMultiplier: 0.2, offsetX: 0, offsetY: 0 },
			{ viewportWidth: 240, viewportHeight: 700, maxScale: 2 },
		);

		expect(profiled.scale).toBeCloseTo(auto.scale * 0.2, 6);
		expect(profiled.scale).toBeLessThan(baseInput.minScale);
		expect(profiled.isBelowMinScale).toBe(true);
		expect(profiled.fits).toBe(true);
	});

	it("honors the caller visibility floor when shrinking", () => {
		const profiled = resolveProfileLayout(
			{ scaleMultiplier: 0.1, offsetX: 0, offsetY: 0 },
			{ viewportWidth: 900, viewportHeight: 760, maxScale: 3 },
			0.3,
		);

		expect(profiled.scale).toBeCloseTo(0.3, 6);
		expect(profiled.isBelowMinScale).toBe(true);
	});

	it("never lifts the subject above the stage contain scale through the floor", () => {
		const profiled = resolveProfileLayout(
			{ scaleMultiplier: 0.5, offsetX: 0, offsetY: 0 },
			{ viewportWidth: 80, viewportHeight: 80, minScale: 1, maxScale: 2, minScalePolicy: "prefer-contain" },
			0.6,
		);

		const containScale = Math.min(
			profiled.availableRect.width / (baseInput.subjectBaseWidth * 0.6),
			profiled.availableRect.height / (baseInput.subjectBaseHeight * 0.8),
		);

		expect(profiled.scale).toBeCloseTo(containScale, 6);
		expect(containScale).toBeLessThan(0.6);
	});

	it("returns the unfit auto layout untouched instead of rescuing it", () => {
		const profiled = resolveProfileLayout(
			{ scaleMultiplier: 3, offsetX: 2, offsetY: 2 },
			{ viewportWidth: 80, viewportHeight: 80, minScale: 1, maxScale: 2, minScalePolicy: "report-unfit" },
		);

		expect(profiled.fits).toBe(false);
		expect(profiled.isConstrainedBy).toBe("unfit");
		expect(profiled.unfitReason).toBe("viewport-too-small");
	});
});
