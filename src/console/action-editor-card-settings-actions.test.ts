// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { createPetPerformanceProfile } from "../runtime/pet-performance-profile";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import { updateActiveSuite } from "../state/pet-preferences-service-state";
import { syncActionEditorActionGroupPanel } from "./action-editor-card-settings-actions";
import { createTestAppearance } from "./test-helpers";

describe("action editor local preview redraw", () => {
	it.each(["default", "low-power"] as const)("preserves %s effects and authored timing during a panel redraw", (powerMode) => {
		const templateId = "user/slow-loop";
		const groupId = "created-slow-loop";
		const preferences = updateActiveSuite(createDefaultPetPreferences(), {
			actionTemplates: [{
				schemaVersion: 1, id: templateId, display: { label: "Slow loop" }, baseSlot: "rest-phone",
				motion: { effectPresets: ["micro-tilt", "soft-opacity-breath"], playbackType: "loop", motionCycleMs: 3400, timingPolicy: "uniform" },
			}],
			createdActionGroups: [{
				id: groupId, name: "Slow group", stateGroupId: "free-activity", visualSlot: "rest-phone",
				imageSrc: "/slow-loop.webp", durationMs: 8000, selectedAppliedActionId: templateId,
			}],
		});
		const root = document.createElement("div");
		root.innerHTML = `<div data-action-editor-preview-trigger="${groupId}"><div class="pet-console-asset-card__preview-wrap"></div></div>`;
		const lifecycle = { clear: vi.fn(), arm: vi.fn() };
		syncActionEditorActionGroupPanel({
			root, actionEditorOncePreviewLifecycle: lifecycle, appearanceConfig: createTestAppearance(),
			preferences, actionGroupId: groupId,
			performanceProfile: createPetPerformanceProfile("mac", { powerMode }),
		});
		const stage = root.querySelector<HTMLElement>(".pet-stage")!;
		expect(stage.dataset.petPlaybackMode).toBe("loop");
		expect(stage.dataset.petAppliedActionId).toBe(templateId);
		expect(stage.dataset.petEffectPresets).toBe(powerMode === "low-power" ? "micro-tilt" : "micro-tilt soft-opacity-breath");
		expect(stage.style.getPropertyValue("--pet-action-motion-cycle")).toBe("3400ms");
		expect(lifecycle.clear).toHaveBeenCalledOnce();
		expect(lifecycle.arm).toHaveBeenCalledOnce();
	});
});
