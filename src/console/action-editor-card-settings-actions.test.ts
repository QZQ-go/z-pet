// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { createPetPerformanceProfile } from "../runtime/pet-performance-profile";
import { createEditablePetPreferences } from "../state/editable-pet-test-fixture";
import {
	getActiveSuite,
	setActiveSuiteInPreferences,
	updateActiveSuite,
} from "../state/pet-preferences-service-state";
import type { PetPreferencesMutationPlan } from "../state/pet-preferences-repository-service";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import type { PetPreferences, PetSuite } from "../state/pet-preferences-types";
import {
	createPersistCreatedActionGroup,
	syncActionEditorActionGroupPanel,
} from "./action-editor-card-settings-actions";
import { createTestAppearance } from "./test-helpers";

describe("action editor local preview redraw", () => {
	it.each(["default", "low-power"] as const)("preserves %s effects and authored timing during a panel redraw", (powerMode) => {
		const templateId = "user/slow-loop";
		const groupId = "created-slow-loop";
		const preferences = updateActiveSuite(createEditablePetPreferences(), {
			actionTemplates: [{
				schemaVersion: 1, id: templateId, display: { label: "Slow loop" }, baseSlot: "free-activity",
				motion: { effectPresets: ["micro-tilt", "soft-opacity-breath"], playbackType: "loop", motionCycleMs: 3400, timingPolicy: "uniform" },
			}],
			createdActionGroups: [{
				id: groupId, name: "Slow group", stateGroupId: "free-activity", visualSlot: "free-activity",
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

describe("created action group plan binds the captured suite (ZP-2026-0151 R1)", () => {
	it("writes captured created groups to the suite that was active when the plan started", async () => {
		const preferences = updateActiveSuite(createEditablePetPreferences(), {
			createdActionGroups: [{
				id: "created-a", name: "分组 A", stateGroupId: "free-activity", visualSlot: "free-activity",
				imageSrc: "/a.webp", durationMs: 8000, selectedAppliedActionId: null,
			}],
		});
		const targetSuiteId = preferences.suiteLibrary.activeSuiteId;
		const otherSuite: PetSuite = {
			...getActiveSuite(preferences),
			id: "second-suite",
			name: "第二套组",
			galleryItems: [],
			createdActionGroups: [],
		};
		const withOtherSuite: PetPreferences = {
			...preferences,
			suiteLibrary: {
				activeSuiteId: targetSuiteId,
				suites: [...preferences.suiteLibrary.suites, otherSuite],
			},
		};
		// CAS 冲突后重算看到的 snapshot：另一窗口已把 active 切到 second-suite。
		const switched = setActiveSuiteInPreferences(withOtherSuite, "second-suite");

		let submitted: PetPreferencesMutationPlan | undefined;
		const preferencesService = {
			submitPlan: vi.fn(async (plan: PetPreferencesMutationPlan) => {
				submitted = plan;
				return { status: "committed" as const, snapshot: plan.recompute(switched) };
			}),
		} as unknown as PetPreferencesOperations;

		const persist = createPersistCreatedActionGroup({
			preferencesService,
			applyLocalPreferenceUpdate: (update) => update(),
			getPreferences: () => withOtherSuite,
		});
		const outcome = await persist("created-a", (group) => ({ ...group, name: "改名后的分组 A" }));

		expect(outcome?.status).toBe("committed");
		expect(submitted?.targetSuiteId).toBe(targetSuiteId);
		const snapshot = outcome!.status === "committed" || outcome!.status === "unchanged"
			? outcome!.snapshot
			: null;
		expect(snapshot).not.toBeNull();
		const targetSuite = snapshot!.suiteLibrary.suites.find((suite) => suite.id === targetSuiteId)!;
		expect(targetSuite.createdActionGroups.map((group) => group.name)).toEqual(["改名后的分组 A"]);
		const other = snapshot!.suiteLibrary.suites.find((suite) => suite.id === "second-suite")!;
		expect(other.createdActionGroups).toEqual([]);
		expect(snapshot!.suiteLibrary.activeSuiteId).toBe("second-suite");
	});
});
