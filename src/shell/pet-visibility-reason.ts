import { invoke } from "@tauri-apps/api/core";

export type PetVisibilityReason =
	| "visible"
	| "hidden-by-user"
	| "hidden-by-chat-handoff";

export interface PetVisibilityReasonController {
	readReason(): Promise<PetVisibilityReason>;
	writeReason(reason: PetVisibilityReason): Promise<void>;
	markHiddenByChatHandoff(): Promise<void>;
	clearChatHandoffReason(): Promise<void>;
	showMainPet(): Promise<void>;
}

function isPetVisibilityReason(value: unknown): value is PetVisibilityReason {
	return (
		value === "visible"
		|| value === "hidden-by-user"
		|| value === "hidden-by-chat-handoff"
	);
}

export const tauriPetVisibilityReasonController: PetVisibilityReasonController = {
	async readReason(): Promise<PetVisibilityReason> {
		const reason = await invoke<unknown>("read_pet_visibility_reason");
		return isPetVisibilityReason(reason) ? reason : "visible";
	},
	async writeReason(reason: PetVisibilityReason): Promise<void> {
		await invoke("write_pet_visibility_reason", { reason });
	},
	async markHiddenByChatHandoff(): Promise<void> {
		await invoke("mark_pet_hidden_by_chat_handoff");
	},
	async clearChatHandoffReason(): Promise<void> {
		await invoke("clear_pet_chat_handoff_visibility_reason");
	},
	async showMainPet(): Promise<void> {
		await invoke("show_main_pet_from_presence");
	},
};
