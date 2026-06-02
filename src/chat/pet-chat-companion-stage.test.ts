// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import { loadPetPreferences } from "../state/pet-preferences";
import { mountPetChatCompanionStage } from "./pet-chat-companion-stage";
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
	it("mounts an embedded pet stage and emits companion ready", async () => {
		const host = document.createElement("aside");
		const emit = vi.fn(async () => undefined);
		const storage = {
			getItem: vi.fn(() => null),
		};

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
		expect(host.querySelector(".pet-stage--embedded")).not.toBeNull();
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

	it("marks the host as missing when no snapshot is available", async () => {
		const host = document.createElement("aside");
		const emit = vi.fn(async () => undefined);

		await expect(mountPetChatCompanionStage(host, { emit })).resolves.toBeNull();

		expect(host.dataset.companionStageStatus).toBe("missing");
		expect(emit).not.toHaveBeenCalled();
	});
});
