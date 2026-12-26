import { describe, expect, it, vi } from "vitest";
import {
	cleanupMountedConsoleSectionInteractions,
	createEmptyMountedConsoleSectionInteractions,
	describeSpeechPoseUpdate,
	resolveNextSpeechPose,
} from "./app-section-interactions";

describe("resolveNextSpeechPose", () => {
	it("adds a member with the default frequency and keeps insertion order without duplicates", () => {
		const first = resolveNextSpeechPose(undefined, { actionGroupId: "a", member: true });
		expect(first).toEqual({ version: 1, actionGroupIds: ["a"], frequency: "reply" });
		const second = resolveNextSpeechPose(first, { actionGroupId: "b", member: true });
		expect(second).toEqual({ version: 1, actionGroupIds: ["a", "b"], frequency: "reply" });
		expect(resolveNextSpeechPose(second, { actionGroupId: "a", member: true })).toBe(second);
		expect(resolveNextSpeechPose({ version: 1, actionGroupIds: ["a", "a"], frequency: "reply" }, { actionGroupId: "a", member: true }))
			.toEqual({ version: 1, actionGroupIds: ["a"], frequency: "reply" });
	});

	it("removes a member and keeps the explicit unbound config when the list becomes empty", () => {
		const current = { version: 1 as const, actionGroupIds: ["a", "b"], frequency: "paragraph" as const };
		expect(resolveNextSpeechPose(current, { actionGroupId: "a", member: false }))
			.toEqual({ version: 1, actionGroupIds: ["b"], frequency: "paragraph" });
		const lastRemoved = resolveNextSpeechPose({ ...current, actionGroupIds: ["b"] }, { actionGroupId: "b", member: false });
		expect(lastRemoved).toEqual({ version: 1, actionGroupIds: [], frequency: "paragraph" });
		expect(resolveNextSpeechPose(lastRemoved, { actionGroupId: "b", member: false })).toBe(lastRemoved);
		// The contract always yields a config for a membership change; the UI only offers
		// "退出说话池" on members, so this path is not reachable from a never-configured suite.
		expect(resolveNextSpeechPose(undefined, { actionGroupId: "b", member: false }))
			.toEqual({ version: 1, actionGroupIds: [], frequency: "reply" });
	});

	it("changes the frequency only when a config already exists", () => {
		expect(resolveNextSpeechPose(undefined, { frequency: "paragraph" })).toBeUndefined();
		const current = { version: 1 as const, actionGroupIds: ["a"], frequency: "reply" as const };
		expect(resolveNextSpeechPose(current, { frequency: "paragraph" })).toEqual({ ...current, frequency: "paragraph" });
		expect(resolveNextSpeechPose(current, { frequency: "reply" })).toBe(current);
		expect(resolveNextSpeechPose({ version: 1, actionGroupIds: [], frequency: "reply" }, { frequency: "paragraph" }))
			.toEqual({ version: 1, actionGroupIds: [], frequency: "paragraph" });
	});

	it("describes the saved change for the toast", () => {
		expect(describeSpeechPoseUpdate({ actionGroupId: "a", member: true })).toBe("已加入快捷回复说话池");
		expect(describeSpeechPoseUpdate({ actionGroupId: "a", member: false })).toBe("已退出快捷回复说话池");
		expect(describeSpeechPoseUpdate({ frequency: "paragraph" })).toBe("每个自然段重新选");
	});
});

describe("app-section-interactions", () => {
	it("cleans up mounted section interaction controllers and resets references", () => {
		const mounted = createEmptyMountedConsoleSectionInteractions();
		const dividerPanelCleanup = vi.fn();
		const traitsPanelCleanup = vi.fn();
		const actionTemplatesCleanup = vi.fn();

		mounted.galleryRootEventsController = new AbortController();
		mounted.suiteRootEventsController = new AbortController();
		mounted.actionEditorPanelRootEventsController = new AbortController();
		mounted.dividerPanelCleanup = dividerPanelCleanup;
		mounted.traitsPanelCleanup = traitsPanelCleanup;
		mounted.actionTemplatesCleanup = actionTemplatesCleanup;

		const gallerySignal = mounted.galleryRootEventsController.signal;
		const suiteSignal = mounted.suiteRootEventsController.signal;
		const actionEditorSignal =
			mounted.actionEditorPanelRootEventsController.signal;

		cleanupMountedConsoleSectionInteractions(mounted);

		expect(gallerySignal.aborted).toBe(true);
		expect(suiteSignal.aborted).toBe(true);
		expect(actionEditorSignal.aborted).toBe(true);
		expect(dividerPanelCleanup).toHaveBeenCalledTimes(1);
		expect(traitsPanelCleanup).toHaveBeenCalledTimes(1);
		expect(actionTemplatesCleanup).toHaveBeenCalledTimes(1);
		expect(mounted).toEqual(createEmptyMountedConsoleSectionInteractions());
	});

	it("allows cleanup to run repeatedly after references are cleared", () => {
		const mounted = createEmptyMountedConsoleSectionInteractions();

		cleanupMountedConsoleSectionInteractions(mounted);
		cleanupMountedConsoleSectionInteractions(mounted);

		expect(mounted).toEqual(createEmptyMountedConsoleSectionInteractions());
	});
});
