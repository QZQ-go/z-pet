// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import { loadPetPreferences } from "../state/pet-preferences";
import { createPetStageDiagnosticsStore } from "../runtime/pet-stage-diagnostics";
import {
	mountPetChatCompanionStage,
	resolvePetChatCompanionStageFit,
} from "./pet-chat-companion-stage";
import { PET_CHAT_COMPANION_STAGE_READY_EVENT } from "../shell/pet-chat-handoff";

function createTestAppearance() {
	return createDefaultPetAppearanceConfig({
		idle: "/pet-idle.webp",
		working: "/pet-working.webp",
		"rest-phone": "/pet-rest-phone.webp",
		"rest-tiptoe": "/pet-rest-tiptoe.webp",
		"rest-popsicle": "/pet-rest-popsicle.webp",
		"rest-looking": "/pet-rest-looking.webp",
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
