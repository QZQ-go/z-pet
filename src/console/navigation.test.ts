// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { createDefaultActionEditorPanelState } from "./action-editor-panel";
import {
	createDefaultActionTemplatePanelState,
	type ActionTemplatePanelState,
} from "./action-editor-assets-state";
import type { PetConsoleSection } from "./section-contract";
import { mountConsoleNavigation } from "./navigation";

describe("console navigation", () => {
	it("switches sections and clears transient panel state", () => {
		const root = document.createElement("div");
		root.innerHTML = `
			<button type="button" data-console-target="assets">Assets</button>
			<button type="button" data-console-target="action-editor">Action Editor</button>
			<button type="button" data-console-target="action-create">Create Action</button>
			<button type="button" data-console-target="action-templates">Action Templates</button>
			<button type="button" data-console-target="gallery">Gallery</button>
		`;
		let activeSection: PetConsoleSection = "gallery";
		let openGalleryMenuId: string | null = "gallery-1";
		let openSuiteMenuId: string | null = "suite-1";
		let pendingDeleteSuiteId: string | null = "suite-1";
		const actionEditorPanelState = createDefaultActionEditorPanelState();
		actionEditorPanelState.activeAssetsPage = "picker";
		actionEditorPanelState.activePickerActionGroupId = "rest-phone";
		actionEditorPanelState.pickerSearchQuery = "phone";
		actionEditorPanelState.pickerCurrentItemId = "gallery-1";
		actionEditorPanelState.openActionGroupMenuId = "rest-phone";
		actionEditorPanelState.activeTriggerToken = "pet-click.head";
		const blueprintTemplateState: ActionTemplatePanelState = {
			...createDefaultActionTemplatePanelState(),
			initialTemplateId: "rest-phone-loop",
			initialActionGroupId: "rest-phone",
			source: "blueprint",
			fromBlueprint: true,
			viewMode: "current-suite",
			stateFilter: "free-activity",
		};
		actionEditorPanelState.actionTemplateState = blueprintTemplateState;
		const syncMarkup = vi.fn();

		mountConsoleNavigation({
			root,
			getActiveSection: () => activeSection,
			setActiveSection: (nextSection) => {
				activeSection = nextSection;
			},
			setOpenGalleryMenuId: (menuId) => {
				openGalleryMenuId = menuId;
			},
			setOpenSuiteMenuId: (menuId) => {
				openSuiteMenuId = menuId;
			},
			setPendingDeleteSuiteId: (suiteId) => {
				pendingDeleteSuiteId = suiteId;
			},
			actionEditorPanelState,
			syncMarkup,
		});

		root.querySelector<HTMLElement>('[data-console-target="assets"]')?.click();

		expect(activeSection).toBe("assets");
		expect(openGalleryMenuId).toBeNull();
		expect(openSuiteMenuId).toBeNull();
		expect(pendingDeleteSuiteId).toBeNull();
		expect(actionEditorPanelState.openActionGroupMenuId).toBeNull();
		expect(actionEditorPanelState.activeTriggerToken).toBeNull();
		expect(actionEditorPanelState.activeAssetsPage).toBe("list");
		expect(actionEditorPanelState.activePickerActionGroupId).toBeNull();
		expect(actionEditorPanelState.pickerSearchQuery).toBe("");
		expect(actionEditorPanelState.pickerCurrentItemId).toBeNull();
		// 直接导航清空动作模板页的蓝图跳转关系与临时视图 / 筛选。
		expect(actionEditorPanelState.actionTemplateState).toEqual(
			createDefaultActionTemplatePanelState(),
		);
		expect(syncMarkup).toHaveBeenCalledTimes(1);

		actionEditorPanelState.activeAssetsPage = "picker";
		actionEditorPanelState.activePickerActionGroupId = "rest-phone";
		actionEditorPanelState.actionTemplateState = blueprintTemplateState;

		root
			.querySelector<HTMLElement>('[data-console-target="action-editor"]')
			?.click();

		expect(activeSection).toBe("action-editor");
		expect(actionEditorPanelState.activeAssetsPage).toBe("advanced-editor");
		expect(actionEditorPanelState.activePickerActionGroupId).toBeNull();
		expect(syncMarkup).toHaveBeenCalledTimes(2);

		root
			.querySelector<HTMLElement>('[data-console-target="action-create"]')
			?.click();

		expect(activeSection).toBe("action-create");
		expect(actionEditorPanelState.activeAssetsPage).toBe("create-group");
		expect(syncMarkup).toHaveBeenCalledTimes(3);

		root
			.querySelector<HTMLElement>('[data-console-target="action-templates"]')
			?.click();

		expect(activeSection).toBe("action-templates");
		expect(actionEditorPanelState.actionTemplateState.fromBlueprint).toBe(false);
		expect(syncMarkup).toHaveBeenCalledTimes(4);
	});

	it("ignores invalid or already active targets", () => {
		const root = document.createElement("div");
		root.innerHTML = `
			<button type="button" data-console-target="gallery">Gallery</button>
			<button type="button" data-console-target="unknown">Unknown</button>
		`;
		let activeSection: PetConsoleSection = "gallery";
		const actionEditorPanelState = createDefaultActionEditorPanelState();
		const syncMarkup = vi.fn();

		mountConsoleNavigation({
			root,
			getActiveSection: () => activeSection,
			setActiveSection: (nextSection) => {
				activeSection = nextSection;
			},
			setOpenGalleryMenuId: vi.fn(),
			setOpenSuiteMenuId: vi.fn(),
			setPendingDeleteSuiteId: vi.fn(),
			actionEditorPanelState,
			syncMarkup,
		});

		root.querySelector<HTMLElement>('[data-console-target="gallery"]')?.click();
		root.querySelector<HTMLElement>('[data-console-target="unknown"]')?.click();

		expect(activeSection).toBe("gallery");
		expect(syncMarkup).not.toHaveBeenCalled();
	});
});
