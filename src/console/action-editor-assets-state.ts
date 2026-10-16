import type {
  CustomActionGroupDraft,
  PetActionEditorActionGroupFilter,
} from "./action-editor";
import type {
  ActionTemplatesStateFilter,
  ActionTemplatesViewMode,
} from "./action-templates-page";
import type { PetActionEditorStateGroupId } from "../suite/pet-action-editor-model";
import {
  createDefaultActionWorkflowWorkspaceState,
  type ActionWorkflowWorkspaceState,
} from "../playground/pet-playground-action-orchestration-workflow-demo";

export type PetActionEditorAssetsPage =
  | "list"
  | "advanced-editor"
  | "picker"
  | "material-manager"
  | "create-group"
  | "create-group-picker";

export interface ActionEditorBlueprintSelection {
  actionGroupId: string;
  stateGroupId: PetActionEditorStateGroupId;
}

/** 动作模板页的进入来源：直接导航，或从交互蓝图跳转。 */
export type PetConsoleActionTemplateSource = "console" | "blueprint";

export interface ActionTemplatePanelState {
  /** 进入页面时聚焦的模板 / 动作组；null 表示交给页面默认选择。 */
  initialTemplateId: string | null;
  initialActionGroupId: string | null;
  source: PetConsoleActionTemplateSource;
  /** 从交互蓝图跳入时为 true；直接 sidebar 进入必须为 false。 */
  fromBlueprint: boolean;
  /** 临时视图 / 筛选，仅作为页面初始值，页面内部自行继续维护。 */
  viewMode: ActionTemplatesViewMode;
  stateFilter: ActionTemplatesStateFilter;
}

export function createDefaultActionTemplatePanelState(): ActionTemplatePanelState {
  return {
    initialTemplateId: null,
    initialActionGroupId: null,
    source: "console",
    fromBlueprint: false,
    viewMode: "current-suite",
    stateFilter: "all",
  };
}

export interface ActionEditorPanelState {
  activeAssetsPage: PetActionEditorAssetsPage;
  activePickerActionGroupId: string | null;
  activePickerReturnPage: "list" | "advanced-editor";
  activeMaterialManagerActionGroupId: string | null;
  activeMaterialManagerReturnPage: "list" | "advanced-editor";
  activeActionGroupFilter: PetActionEditorActionGroupFilter;
  activeActionGroupPage: number;
  pickerSearchQuery: string;
  pickerCurrentItemId: string | null;
  customActionGroupDraft: CustomActionGroupDraft | null;
  openActionGroupMenuId: string | null;
  openMaterialMenuId: string | null;
  activePreviewActionGroupId: string | null;
  activePreviewMaterialId: string | null;
  activeTriggerToken: string | null;
  returnToBlueprint: boolean;
  blueprintWorkspaceState: ActionWorkflowWorkspaceState;
  actionTemplateState: ActionTemplatePanelState;
}

export function createDefaultActionEditorPanelState(): ActionEditorPanelState {
  return {
    activeAssetsPage: "list",
    activePickerActionGroupId: null,
    activePickerReturnPage: "list",
    activeMaterialManagerActionGroupId: null,
    activeMaterialManagerReturnPage: "list",
    activeActionGroupFilter: "all",
    activeActionGroupPage: 1,
    pickerSearchQuery: "",
    pickerCurrentItemId: null,
    customActionGroupDraft: null,
    openActionGroupMenuId: null,
    openMaterialMenuId: null,
    activePreviewActionGroupId: null,
    activePreviewMaterialId: null,
    activeTriggerToken: null,
    returnToBlueprint: false,
    blueprintWorkspaceState: createDefaultActionWorkflowWorkspaceState(),
    actionTemplateState: createDefaultActionTemplatePanelState(),
  };
}

export function resetActionTemplatePanelState(
  state: ActionEditorPanelState,
): void {
  state.actionTemplateState = createDefaultActionTemplatePanelState();
}

export function resetActionEditorPickerState(
  state: ActionEditorPanelState,
): void {
  state.activePickerActionGroupId = null;
  state.activeMaterialManagerActionGroupId = null;
  state.pickerSearchQuery = "";
  state.pickerCurrentItemId = null;
  state.openMaterialMenuId = null;
}
