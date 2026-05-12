import { describe, expect, it, vi } from "vitest";
import {
	cleanupMountedConsoleSectionInteractions,
	createEmptyMountedConsoleSectionInteractions,
} from "./app-section-interactions";

describe("app-section-interactions", () => {
	it("cleans up mounted section interaction controllers and resets references", () => {
		const mounted = createEmptyMountedConsoleSectionInteractions();
		const dividerPanelCleanup = vi.fn();

		mounted.galleryRootEventsController = new AbortController();
		mounted.suiteRootEventsController = new AbortController();
		mounted.actionEditorPanelRootEventsController = new AbortController();
		mounted.dividerPanelCleanup = dividerPanelCleanup;

		const gallerySignal = mounted.galleryRootEventsController.signal;
		const suiteSignal = mounted.suiteRootEventsController.signal;
		const actionEditorSignal =
			mounted.actionEditorPanelRootEventsController.signal;

		cleanupMountedConsoleSectionInteractions(mounted);

		expect(gallerySignal.aborted).toBe(true);
		expect(suiteSignal.aborted).toBe(true);
		expect(actionEditorSignal.aborted).toBe(true);
		expect(dividerPanelCleanup).toHaveBeenCalledTimes(1);
		expect(mounted).toEqual(createEmptyMountedConsoleSectionInteractions());
	});

	it("allows cleanup to run repeatedly after references are cleared", () => {
		const mounted = createEmptyMountedConsoleSectionInteractions();

		cleanupMountedConsoleSectionInteractions(mounted);
		cleanupMountedConsoleSectionInteractions(mounted);

		expect(mounted).toEqual(createEmptyMountedConsoleSectionInteractions());
	});
});
