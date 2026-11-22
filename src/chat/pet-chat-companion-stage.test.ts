// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import { loadPetPreferences } from "../state/pet-preferences";
import { createPetStageDiagnosticsStore } from "../runtime/pet-stage-diagnostics";
import {
	mountPetChatCompanionStage,
	resolvePetChatCompanionStageFit,
	resolvePetChatStageRecommendedOffsetY,
	resolvePetChatStageVisualBounds,
} from "./pet-chat-companion-stage";
import { PET_CHAT_COMPANION_STAGE_READY_EVENT } from "../shell/pet-chat-handoff";
import * as petGeometry from '../asset-store/pet-geometry';

function createTestAppearance() {
	return createDefaultPetAppearanceConfig({
		idle: "/pet-idle.webp",
		working: "/pet-working.webp",
		"free-activity": "/pet-rest-phone.webp",
		"feedback-head-pat": "/pet-feedback-head-pat.webp",
		"feedback-shy": "/pet-feedback-shy.webp",
		"feedback-phone-call": "/pet-feedback-phone-call.webp",
		"feedback-thinking": "/pet-feedback-thinking.webp",
		expression: "/pet-expression.webp",
		"expression-singing": "/pet-expression-singing.webp",
		"expression-crying": "/pet-expression-crying.webp",
		"expression-angry": "/pet-expression-angry.webp",
		"expression-happy": "/pet-expression-happy.webp",
		"expression-sleepy": "/pet-expression-sleepy.webp",
		"expression-smug": "/pet-expression-smug.webp",
		"expression-confused": "/pet-expression-confused.webp",
	});
}

describe("pet-chat-companion-stage", () => {
	const mountainIdle = resolvePetChatStageVisualBounds({
		imageSize: { width: 1500, height: 2000 },
		bounds: { left: 212 / 1500, top: 920 / 2000, right: 1291 / 1500, bottom: 1872 / 2000 },
	});

	function fitMountain(scaleMultiplier: number, containerWidth = 260, containerHeight = 430) {
		return resolvePetChatCompanionStageFit({
			containerWidth, containerHeight,
			visualBounds: mountainIdle,
			visualGeometryStatus: "ready",
			chatStage: { schemaVersion: 1, scaleMultiplier, offsetX: 0, offsetY: 0 },
		})!;
	}

	it("reports identical width across clamped requests and restores the requested scale in a larger stage", () => {
		for (const requestedMultiplier of [1, 1.5, 2]) {
			const fit = fitMountain(requestedMultiplier);
			expect(fit.layout.visualRect.width).toBeCloseTo(234);
			expect(fit.layout.profileFit).toMatchObject({ requestedMultiplier, effectiveMultiplier: 1, limit: "width" });
			expect(fit.layout.profileFit?.allowedOffsetX.max).toBeCloseTo(0);
		}
		expect(fitMountain(2, 1200, 1400).layout.profileFit?.effectiveMultiplier).toBe(2);
		expect(fitMountain(0.5, 260, 430).layout.visualRect.width).toBeCloseTo(117);
		const compact = fitMountain(0.5, 110, 420);
		expect(compact.scale).toBeCloseTo(0.36);
		expect(compact.layout.profileFit?.limit).toBe("visibility");
	});

	it("uses 40% of vertical slack and reduces travel for a tall action", () => {
		const fit = fitMountain(1);
		const recommended = resolvePetChatStageRecommendedOffsetY(fit, mountainIdle, mountainIdle.top)!;
		expect(recommended).toBeCloseTo(-0.184, 3);
		const limited = resolvePetChatStageRecommendedOffsetY(fit, mountainIdle, 0.28)!;
		expect(limited).toBeGreaterThan(recommended);
		expect(limited).toBeLessThanOrEqual(0);
		expect(resolvePetChatStageRecommendedOffsetY(fit, mountainIdle, 0.1)).toBe(0);
		const hidden = fitMountain(1, 50, 50);
		expect(resolvePetChatStageRecommendedOffsetY(hidden, mountainIdle, 0.28)).toBeUndefined();
	});

	it('keeps the original fallback fit if transparent bounds cannot be resolved', async () => {
		const load = vi.spyOn(petGeometry, 'loadPetVisualGeometry').mockResolvedValue(null);
		const host = document.createElement('div');
		vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 500));
		const controller = await mountPetChatCompanionStage(host, { snapshot: { appearance: createTestAppearance(), preferences: loadPetPreferences({ getItem: () => null }) } });
		await Promise.resolve();
		expect(controller?.getLayout()).toEqual(resolvePetChatCompanionStageFit({ containerWidth: 300, containerHeight: 500 })?.layout);
		controller?.destroy();
		load.mockRestore();
	});

	it("projects square and wide image alpha bounds through object-fit before fitting the subject", () => {
		const square = resolvePetChatStageVisualBounds({ imageSize: { width: 1024, height: 1024 }, bounds: { left: 0.25, top: 0.1, right: 0.75, bottom: 0.9 } });
		expect(square.left).toBe(0.25);
		expect(square.top).toBeCloseTo((60 + 32) / 440);
		expect(square.bottom).toBeCloseTo((60 + 288) / 440);
		const wide = resolvePetChatStageVisualBounds({ imageSize: { width: 2048, height: 1024 }, bounds: { left: 0, top: 0, right: 1, bottom: 1 } });
		expect(wide.top).toBeCloseTo(140 / 440);
		expect(wide.bottom).toBeCloseTo(300 / 440);
		const fit = resolvePetChatCompanionStageFit({ containerWidth: 300, containerHeight: 500, visualBounds: square, visualGeometryStatus: 'ready' })!;
		expect(fit.layout.visualRect.height).toBeCloseTo(256 * fit.scale);
		expect(fit.floor.visualBottom).toBeCloseTo(fit.layout.offsetY + square.bottom * 440 * fit.scale);
	});

	it("fits the embedded pet frame to the available chat rail stage area", () => {
		const containerHeight = 820;
		const fit = resolvePetChatCompanionStageFit({
			containerWidth: 640,
			containerHeight,
		});

		expect(fit?.scale).toBeCloseTo(1.6, 3);
		expect(fit).toMatchObject({
			scale: fit?.scale,
			subjectFrameWidth: 512,
			subjectFrameHeight: 704,
			layout: fit?.layout,
			stageMode: "full",
		});
		expect(fit?.layout.isConstrainedBy).toBe("max-scale");
		expect(fit).toBeDefined();
		if (!fit) {
			return;
		}
		const visualBottom = fit.layout.visualRect.y + fit.layout.visualRect.height;
		const visualCenterX = fit.layout.visualRect.x + fit.layout.visualRect.width / 2;

		expect(fit.floor.visualBottom).toBeCloseTo(visualBottom, 6);
		expect(fit.floor.centerX).toBeCloseTo(visualCenterX, 6);
		expect(fit.floor.top).toBeLessThan(fit.floor.visualBottom);
		expect(fit.floor.height).toBeGreaterThan(0);
		expect(fit.floor.top + fit.floor.height).toBeCloseTo(containerHeight - 6, 0);

		expect(resolvePetChatCompanionStageFit({
			containerWidth: 0,
			containerHeight: 820,
		})).toBeUndefined();
	});

	it("shrinks the embedded pet frame when the rail stage becomes smaller after a wide state", () => {
		const wideFit = resolvePetChatCompanionStageFit({
			containerWidth: 760,
			containerHeight: 720,
		});
		const narrowFit = resolvePetChatCompanionStageFit({
			containerWidth: 260,
			containerHeight: 360,
		});

		expect(wideFit?.scale).toBeGreaterThan(narrowFit?.scale ?? 0);
		expect(narrowFit?.layout.fits).toBe(true);
		expect(narrowFit?.layout.overflow).toEqual({ x: false, y: false });
		expect(narrowFit?.layout.visualRect.width).toBeLessThanOrEqual(narrowFit?.layout.availableRect.width ?? 0);
		expect(narrowFit?.layout.visualRect.height).toBeLessThanOrEqual(narrowFit?.layout.availableRect.height ?? 0);
	});

	it("uses compact contain fit instead of projecting a clipped minScale layout", () => {
		const fit = resolvePetChatCompanionStageFit({
			containerWidth: 220,
			containerHeight: 220,
		});

		expect(fit).not.toBeUndefined();
		expect(fit?.layout.fits).toBe(true);
		expect(fit?.layout.unfitReason).toBeUndefined();
		expect(fit?.layout.isBelowMinScale).toBe(true);
		expect(fit?.stageMode).toBe("compact");
		expect(fit?.scale).toBeLessThan(0.62);
		expect(fit?.layout.overflow).toEqual({ x: false, y: false });
	});

	it("marks the rail stage hidden when even compact presence is too small", () => {
		const fit = resolvePetChatCompanionStageFit({
			containerWidth: 48,
			containerHeight: 48,
		});

		expect(fit).not.toBeUndefined();
		expect(fit?.layout.fits).toBe(true);
		expect(fit?.layout.isBelowMinScale).toBe(true);
		expect(fit?.stageMode).toBe("hidden");
	});

	it("uses the real asset visual bounds as the auto fit baseline", () => {
		const fallbackFit = resolvePetChatCompanionStageFit({
			containerWidth: 640,
			containerHeight: 820,
		});
		const tightBoundsFit = resolvePetChatCompanionStageFit({
			containerWidth: 640,
			containerHeight: 820,
			visualBounds: { left: 0.4, top: 0.3, right: 0.6, bottom: 0.7 },
			visualGeometryStatus: "ready",
		});

		expect(tightBoundsFit?.layout.visualGeometryStatus).toBe("ready");
		// Smaller visible content means more stage room per subject unit, but
		// both layouts still cap at the chat maxScale on this wide container.
		expect(tightBoundsFit?.scale).toBe(fallbackFit?.scale);
		expect(tightBoundsFit?.subjectFrameWidth).toBe(fallbackFit?.subjectFrameWidth);
		expect(tightBoundsFit?.layout.fits).toBe(true);
	});

	it("applies the suite chat stage profile on top of the automatic fit", () => {
		const autoFit = resolvePetChatCompanionStageFit({
			containerWidth: 640,
			containerHeight: 820,
		});
		const profiledFit = resolvePetChatCompanionStageFit({
			containerWidth: 640,
			containerHeight: 820,
			chatStage: { schemaVersion: 1, scaleMultiplier: 1.3, offsetX: 0, offsetY: 0 },
		});

		// The multiplier may exceed the auto maxScale, but the stage available
		// rect remains the hard constraint.
		expect(profiledFit?.scale).toBeGreaterThan(autoFit?.scale ?? 0);
		expect(profiledFit?.layout.profileFit?.limit).toBe("height");
		expect(profiledFit?.layout.fits).toBe(true);
		expect(profiledFit?.layout.visualRect.width).toBeLessThanOrEqual(
			profiledFit?.layout.availableRect.width ?? 0,
		);
		expect(profiledFit?.layout.visualRect.height).toBeLessThanOrEqual(
			profiledFit?.layout.availableRect.height ?? 0,
		);
	});

	it("keeps the floored pet visually anchored after a profile offset", () => {
		const fit = resolvePetChatCompanionStageFit({
			containerWidth: 640,
			containerHeight: 820,
			chatStage: { schemaVersion: 1, scaleMultiplier: 0.9, offsetX: 0.15, offsetY: -0.05 },
		});

		expect(fit?.layout.fits).toBe(true);
		expect(fit?.stageMode).toBe("full");
		// The floor follows the final visual rect, not the auto fit one.
		expect(fit?.floor.centerX).toBeCloseTo(
			(fit?.layout.visualRect.x ?? 0) + (fit?.layout.visualRect.width ?? 0) / 2,
			6,
		);
		expect(fit?.floor.visualBottom).toBeCloseTo(
			(fit?.layout.visualRect.y ?? 0) + (fit?.layout.visualRect.height ?? 0),
			6,
		);
	});

	it("switches to compact mode when a profile shrinks the subject below minScale", () => {
		const fit = resolvePetChatCompanionStageFit({
			containerWidth: 640,
			containerHeight: 820,
			chatStage: { schemaVersion: 1, scaleMultiplier: 0.35, offsetX: 0, offsetY: 0 },
		});

		expect(fit?.scale).toBeLessThan(0.62);
		expect(fit?.layout.isBelowMinScale).toBe(true);
		expect(fit?.stageMode).toBe("compact");
		expect(fit?.layout.fits).toBe(true);
	});

	it("clamps a profile so the subject never leaves the stage or hides it", () => {
		const fit = resolvePetChatCompanionStageFit({
			containerWidth: 640,
			containerHeight: 820,
			chatStage: { schemaVersion: 1, scaleMultiplier: 2, offsetX: 1, offsetY: -1 },
		});

		expect(fit?.layout.fits).toBe(true);
		expect(fit?.layout.overflow).toEqual({ x: false, y: false });
		expect(fit?.stageMode).not.toBe("hidden");
		expect(fit?.layout.visualRect.x).toBeGreaterThanOrEqual((fit?.layout.availableRect.x ?? 0) - 0.001);
		expect(fit?.layout.visualRect.y).toBeGreaterThanOrEqual((fit?.layout.availableRect.y ?? 0) - 0.001);
	});

	it("mounts an embedded pet stage and emits companion ready", async () => {
		const host = document.createElement("aside");
		const emit = vi.fn(async () => undefined);
		const storage = {
			getItem: vi.fn(() => null),
		};
		vi.spyOn(host, "getBoundingClientRect").mockReturnValue({
			x: 0,
			y: 0,
			top: 0,
			right: 640,
			bottom: 820,
			left: 0,
			width: 640,
			height: 820,
			toJSON: () => ({}),
		} as DOMRect);

		const controller = await mountPetChatCompanionStage(host, {
			emit,
			snapshot: {
				handoffId: "handoff-1",
				appearance: createTestAppearance(),
				preferences: loadPetPreferences(storage),
				petScale: 0.8,
			},
		});

		expect(controller).not.toBeNull();
		expect(host.dataset.companionStageStatus).toBe("ready");
		const stage = host.querySelector<HTMLElement>(".pet-stage--embedded");
		expect(stage).not.toBeNull();
		expect(stage?.style.getPropertyValue("--pet-scale")).toBe("1.600");
		expect(stage?.style.getPropertyValue("--pet-subject-frame-width")).toBe("512px");
		expect(stage?.style.getPropertyValue("--pet-subject-frame-height")).toBe("704px");
		expect(stage?.style.getPropertyValue("--pet-stage-offset-x")).toMatch(/px$/);
		expect(stage?.style.getPropertyValue("--pet-stage-offset-y")).toMatch(/px$/);
		expect(host.style.getPropertyValue("--pet-chat-companion-floor-x")).toMatch(/px$/);
		expect(host.style.getPropertyValue("--pet-chat-companion-floor-y")).toMatch(/px$/);
		expect(host.style.getPropertyValue("--pet-chat-companion-floor-height")).toMatch(/px$/);
		expect(host.style.getPropertyValue("--pet-chat-companion-visual-bottom")).toMatch(/px$/);
		expect(host.querySelector(".pet-card__face--front .pet-image")?.getAttribute("src")).toBe("/pet-idle.webp");
		expect(host.querySelector(".pet-context-menu")).toBeNull();
		expect(host.querySelector(".pet-resize-overlay")).toBeNull();
		expect(emit).toHaveBeenCalledWith(PET_CHAT_COMPANION_STAGE_READY_EVENT, {
			handoffId: "handoff-1",
			sourceWindow: "pet-chat",
			targetWindow: "main",
			stage: "companion",
			supports: ["idle", "thinking", "emotion", "action", "error"],
		});

		controller?.destroy();
		expect(host.dataset.companionStageStatus).toBe("destroyed");
		expect(host.innerHTML).toBe("");
	});

	it("applies the active suite chat stage profile when mounting the stage", async () => {
		const host = document.createElement("aside");
		const emit = vi.fn(async () => undefined);
		const storage = {
			getItem: vi.fn(() => null),
		};
		const preferences = loadPetPreferences(storage);
		const activeSuite = preferences.suiteLibrary.suites.find(
			(suite) => suite.id === preferences.suiteLibrary.activeSuiteId,
		);
		expect(activeSuite).toBeDefined();
		activeSuite!.chatStage = { schemaVersion: 1, scaleMultiplier: 1.3, offsetX: 0, offsetY: 0 };

		vi.spyOn(host, "getBoundingClientRect").mockReturnValue({
			x: 0,
			y: 0,
			top: 0,
			right: 640,
			bottom: 820,
			left: 0,
			width: 640,
			height: 820,
			toJSON: () => ({}),
		} as DOMRect);

		const controller = await mountPetChatCompanionStage(host, {
			emit,
			snapshot: {
				appearance: createTestAppearance(),
				preferences,
			},
		});

		const stage = host.querySelector<HTMLElement>(".pet-stage--embedded");
		expect(stage).not.toBeNull();
		// The multiplier lifts the subject past the auto maxScale (1.6) but is
		// clamped by the stage available rect.
		expect(Number(stage?.style.getPropertyValue("--pet-scale"))).toBeCloseTo(1.8437, 2);
		expect(Number(stage?.style.getPropertyValue("--pet-scale"))).toBeGreaterThan(1.6);

		controller?.destroy();
	});

	it("updates stage mode when the mounted stage becomes too small for full stage", async () => {
		const shell = document.createElement("aside");
		shell.setAttribute("data-chat-companion-stage", "");
		const host = document.createElement("div");
		host.setAttribute("data-chat-companion-stage-runtime", "");
		shell.append(host);
		const emit = vi.fn(async () => undefined);
		const storage = {
			getItem: vi.fn(() => null),
		};
		let hostRect = {
			x: 0,
			y: 0,
			top: 0,
			right: 640,
			bottom: 820,
			left: 0,
			width: 640,
			height: 820,
			toJSON: () => ({}),
		} as DOMRect;
		vi.spyOn(host, "getBoundingClientRect").mockImplementation(() => hostRect);

		const controller = await mountPetChatCompanionStage(host, {
			emit,
			snapshot: {
				handoffId: "handoff-1",
				appearance: createTestAppearance(),
				preferences: loadPetPreferences(storage),
				petScale: 0.8,
			},
		});

		const stage = host.querySelector<HTMLElement>(".pet-stage--embedded");
		expect(stage?.style.getPropertyValue("--pet-scale")).toBe("1.600");
		expect(shell.getAttribute("data-chat-companion-stage-mode")).toBe("full");

		hostRect = {
			x: 0,
			y: 0,
			top: 0,
			right: 220,
			bottom: 220,
			left: 0,
			width: 220,
			height: 220,
			toJSON: () => ({}),
		} as DOMRect;
		window.dispatchEvent(new Event("resize"));

		expect(Number(stage?.style.getPropertyValue("--pet-scale"))).toBeLessThan(0.62);
		expect(shell.getAttribute("data-pet-stage-fit-status")).toBe("fit");
		expect(shell.getAttribute("data-pet-stage-fit-below-min-scale")).toBe("true");
		expect(shell.getAttribute("data-chat-companion-stage-mode")).toBe("compact");

		hostRect = {
			x: 0,
			y: 0,
			top: 0,
			right: 48,
			bottom: 48,
			left: 0,
			width: 48,
			height: 48,
			toJSON: () => ({}),
		} as DOMRect;
		window.dispatchEvent(new Event("resize"));

		expect(shell.getAttribute("data-chat-companion-stage-mode")).toBe("hidden");

		controller?.destroy();
	});

	it("refits the pet and floor when the rail stage becomes visible again", async () => {
		const load = vi.spyOn(petGeometry, 'loadPetVisualGeometry').mockResolvedValue(null);
		const shell = document.createElement("aside");
		shell.setAttribute("data-chat-companion-stage", "");
		const host = document.createElement("div");
		host.setAttribute("data-chat-companion-stage-runtime", "");
		shell.append(host);
		let height = 400;
		vi.spyOn(host, "getBoundingClientRect").mockImplementation(() => new DOMRect(14, 9, 248, height));
		vi.spyOn(shell, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 276, 620));
		const controller = await mountPetChatCompanionStage(host, {
			snapshot: {
				appearance: createTestAppearance(),
				preferences: loadPetPreferences({ getItem: () => null }),
			},
		});
		await Promise.resolve();
		const beforeFloorY = shell.style.getPropertyValue("--pet-chat-companion-floor-y");

		height = 595;
		controller?.refreshLayout();
		const expected = resolvePetChatCompanionStageFit({ containerWidth: 248, containerHeight: 595 });
		const stage = host.querySelector<HTMLElement>(".pet-stage");
		expect(controller?.getLayout()).toEqual(expected?.layout);
		expect(stage?.style.getPropertyValue("--pet-scale")).toBe(expected?.scale.toFixed(3));
		expect(shell.style.getPropertyValue("--pet-chat-companion-floor-y"))
			.toBe(`${((expected?.floor.top ?? 0) + 9).toFixed(3)}px`);
		expect(shell.style.getPropertyValue("--pet-chat-companion-floor-y")).not.toBe(beforeFloorY);

		controller?.destroy();
		load.mockRestore();
	});

	it("exports recent debug stage diagnostics without sensitive payloads", async () => {
		const host = document.createElement("aside");
		const emit = vi.fn(async () => undefined);
		const storage = {
			getItem: vi.fn((key: string) => key === "z-pet.debugStage" ? "1" : null),
		};
		const diagnosticsStore = createPetStageDiagnosticsStore();
		vi.spyOn(host, "getBoundingClientRect").mockReturnValue({
			x: 0,
			y: 0,
			top: 0,
			right: 640,
			bottom: 820,
			left: 0,
			width: 640,
			height: 820,
			toJSON: () => ({}),
		} as DOMRect);
		const controller = await mountPetChatCompanionStage(host, {
			emit,
			stageDiagnosticsStore: diagnosticsStore,
			isStageDebugEnabled: () => true,
			snapshot: {
				handoffId: "handoff-1",
				appearance: createTestAppearance(),
				preferences: loadPetPreferences(storage),
				petScale: 0.8,
			},
		});

		const diagnostic = controller?.copyStageDiagnostics() ?? "";
		const parsed = JSON.parse(diagnostic);

		expect(parsed.kind).toBe("pet-stage-diagnostics");
		expect(parsed.entries.length).toBeGreaterThan(0);
		expect(parsed.entries[0]).toMatchObject({
			surface: "chat-rail-stage",
			reason: "mount",
		});
		expect(diagnostic).not.toContain("asset://");
		expect(diagnostic).not.toContain("data:image");
		expect(diagnostic).not.toContain("/Users/");
		expect(diagnostic).not.toContain("sk-secret");

		controller?.destroy();
	});

	it("marks the host as missing when no snapshot is available", async () => {
		const host = document.createElement("aside");
		const emit = vi.fn(async () => undefined);

		await expect(mountPetChatCompanionStage(host, { emit })).resolves.toBeNull();

		expect(host.dataset.companionStageStatus).toBe("missing");
		expect(emit).not.toHaveBeenCalled();
	});
});
