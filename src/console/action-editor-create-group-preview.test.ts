// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PET_FLIP_TRANSITION_MS } from "../runtime/pet-runtime-contract";
import { createDesktopPetActionEditorModel } from "../suite/pet-action-editor-model";
import type { PetActionTemplateDefinitionV1 } from "../runtime/pet-action-template-registry";
import { createPetPerformanceProfile, type PetPerformanceProfile } from "../runtime/pet-performance-profile";
import { renderCustomActionGroupForm, type CustomActionGroupDraft } from "./action-editor-custom-group-form";
import { mountActionEditorCreateGroupPreview } from "./action-editor-create-group-preview";
import { createTestAppearance } from "./test-helpers";

let controller: AbortController;
beforeEach(() => { vi.useFakeTimers(); controller = new AbortController(); });
afterEach(() => { controller.abort(); vi.useRealTimers(); document.body.replaceChildren(); });

function mountPreview(playbackType: "once" | "loop", performanceProfile?: PetPerformanceProfile) {
	const template: PetActionTemplateDefinitionV1 = {
		schemaVersion: 1, id: "user/authoring-preview", display: { label: "试演模板" }, baseSlot: "free-activity",
		motion: { effectPresets: playbackType === "loop" ? ["micro-tilt", "soft-opacity-breath"] : ["micro-tilt"], playbackType, motionCycleMs: 2400 },
	};
	const draft: CustomActionGroupDraft = {
		name: "试演草稿", description: "预览动作组", stateGroupId: "free-activity", visualSlot: "free-activity", imageItemId: null,
		imageSrc: "/draft.webp", durationMs: 5000, selectedAppliedActionId: template.id,
	};
	const root = document.createElement("div");
	root.innerHTML = renderCustomActionGroupForm({
		actionGroups: createDesktopPetActionEditorModel({ appearanceSources: {}, actionGroupSettings: {} }).actionGroups,
		actionGroupSettings: {}, imageItems: [], draft, actionTemplates: [template],
	});
	document.body.append(root);
	const form = root.querySelector("form")!;
	mountActionEditorCreateGroupPreview({
		form, signal: controller.signal, appearance: createTestAppearance(),
		performanceProfile,
		getDraft: () => draft, getActionTemplates: () => [template],
	});
	const host = form.querySelector<HTMLElement>("[data-action-editor-create-group-preview-host]")!;
	return { form, host, draft, stage: () => host.querySelector<HTMLElement>(".pet-stage")! };
}

describe("action group authoring preview session", () => {
	it("plays the custom definition through its cycle, hold and fallback without saving the draft", () => {
		const { form, stage, draft } = mountPreview("once");
		const before = structuredClone(draft);
		expect(form.dataset.actionEditorCreateGroupPreviewPhase).toBe("trigger");
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(form.dataset.actionEditorCreateGroupPreviewPhase).toBe("action");
		expect(stage().dataset.petAppliedActionId).toBe("user/authoring-preview");
		expect(stage().dataset.petEffectPresets).toBe("micro-tilt");
		expect(stage().dataset.petMotionCycleMs).toBe("2400");
		expect(stage().querySelector('img[src="/draft.webp"]')).not.toBeNull();
		vi.advanceTimersByTime(2400);
		expect(form.dataset.actionEditorCreateGroupPreviewPhase).toBe("hold");
		vi.advanceTimersByTime(5000 - 2400 - PET_FLIP_TRANSITION_MS);
		expect(form.dataset.actionEditorCreateGroupPreviewPhase).toBe("fallback");
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(form.dataset.actionEditorCreateGroupPreviewPhase).toBe("idle");
		expect(stage().classList.contains("pet--idle")).toBe(true);
		expect(draft).toEqual(before);
	});

	it("stops a looping draft, replays changed controls and destroys the session on leaving the editor", () => {
		const { form, host, draft, stage } = mountPreview("loop");
		vi.advanceTimersByTime(20_000);
		expect(form.dataset.actionEditorCreateGroupPreviewPhase).toBe("action");
		expect(stage().dataset.petEffectPresets).toBe("micro-tilt soft-opacity-breath");
		form.querySelector<HTMLButtonElement>("[data-action-editor-create-group-preview-stop]")!.click();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(form.dataset.actionEditorCreateGroupPreviewPhase).toBe("idle");
		draft.imageSrc = "/updated-draft.webp";
		form.querySelector<HTMLButtonElement>("[data-action-editor-create-group-preview-play]")!.click();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(form.dataset.actionEditorCreateGroupPreviewPhase).toBe("action");
		expect(stage().querySelector('img[src="/updated-draft.webp"]')).not.toBeNull();
		controller.abort();
		expect(host.childElementCount).toBe(0);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("applies the host low-power policy to an authored loop without changing its definition", () => {
		const { form, stage } = mountPreview("loop", createPetPerformanceProfile("mac", { powerMode: "low-power" }));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(form.dataset.actionEditorCreateGroupPreviewPhase).toBe("action");
		expect(stage().dataset.petPlaybackMode).toBe("loop");
		expect(stage().dataset.petEffectPresets).toBe("micro-tilt");
		expect(stage().dataset.petMotionCycleMs).toBe("2400");
	});
});
