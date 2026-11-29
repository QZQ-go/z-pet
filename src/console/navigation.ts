import type { ActionEditorPanelState } from "./action-editor-panel";
import { resetActionEditorPickerState } from "./action-editor-panel";
import { resetActionTemplatePanelState } from "./action-editor-assets-state";
import { isPetConsoleSection, type PetConsoleSection } from "./section-contract";

export interface MountConsoleNavigationOptions {
	root: HTMLElement;
	getActiveSection: () => PetConsoleSection;
	setActiveSection: (section: PetConsoleSection) => void;
	setOpenGalleryMenuId: (menuId: string | null) => void;
	setOpenSuiteMenuId: (menuId: string | null) => void;
	setPendingDeleteSuiteId: (suiteId: string | null) => void;
	actionEditorPanelState: ActionEditorPanelState;
	syncMarkup: () => void;
}

export function mountConsoleNavigation({
	root,
	getActiveSection,
	setActiveSection,
	setOpenGalleryMenuId,
	setOpenSuiteMenuId,
	setPendingDeleteSuiteId,
	actionEditorPanelState,
	syncMarkup,
}: MountConsoleNavigationOptions): void {
	const sectionActions = Array.from(
		root.querySelectorAll<HTMLElement>("[data-console-target]"),
	);

	sectionActions.forEach((action) => {
		action.addEventListener("click", () => {
			const target = action.dataset.consoleTarget;

			if (!isPetConsoleSection(target) || target === getActiveSection()) {
				return;
			}

			setActiveSection(target);
			actionEditorPanelState.returnToBlueprint = false;
			setOpenGalleryMenuId(null);
			setOpenSuiteMenuId(null);
			actionEditorPanelState.openActionGroupMenuId = null;
			actionEditorPanelState.openMaterialMenuId = null;
			actionEditorPanelState.activeTriggerToken = null;
			setPendingDeleteSuiteId(null);
			resetActionEditorPickerState(actionEditorPanelState);
			// 直接导航进入的动作模板页不保留蓝图跳转关系与临时视图 / 筛选。
			resetActionTemplatePanelState(actionEditorPanelState);
			if (target === "assets") {
				actionEditorPanelState.activeAssetsPage = "list";
			} else if (target === "action-editor") {
				actionEditorPanelState.activeAssetsPage = "advanced-editor";
			} else if (target === "action-create") {
				actionEditorPanelState.activeAssetsPage = "create-group";
			}
			syncMarkup();
		});
	});
}
