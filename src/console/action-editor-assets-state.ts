import type {
  CustomActionGroupDraft,
  PetActionEditorActionGroupFilter,
} from "./action-editor";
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
}

export function createDefaultActionEditorPanelState(storage?: Pick<Storage, "getItem">): ActionEditorPanelState {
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
    blueprintWorkspaceState: createDefaultActionWorkflowWorkspaceState(storage),
  };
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
