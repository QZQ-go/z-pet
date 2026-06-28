import { invoke } from "@tauri-apps/api/core";

export type PetVisibilityReason =
	| "visible"
	| "hidden-by-user"
	| "hidden-by-chat-handoff";

export type PetPresenceTarget = "desktop" | "chatDocked";

export interface PetPresenceSnapshot {
	activePresence: PetPresenceTarget;
	visibilityReason: PetVisibilityReason;
	mainWindowVisible: boolean | null;
	chatWindowOpen: boolean;
	chatPresenceFolded: boolean;
	nativeDesktopRendererVisible: boolean;
}

export interface PetVisibilityReasonController {
	readReason(): Promise<PetVisibilityReason>;
	readPresenceSnapshot(): Promise<PetPresenceSnapshot>;
	writeReason(reason: PetVisibilityReason): Promise<void>;
	markHiddenByChatHandoff(): Promise<void>;
	clearChatHandoffReason(): Promise<void>;
	showMainPet(): Promise<void>;
	writeNativeDesktopRendererPresence(visible: boolean): Promise<void>;
}

function isPetVisibilityReason(value: unknown): value is PetVisibilityReason {
	return (
		value === "visible"
		|| value === "hidden-by-user"
		|| value === "hidden-by-chat-handoff"
	);
}

function isPetPresenceTarget(value: unknown): value is PetPresenceTarget {
	return value === "desktop" || value === "chatDocked";
}

function normalizePetPresenceSnapshot(value: unknown): PetPresenceSnapshot {
	if (typeof value !== "object" || value === null) {
		return {
			activePresence: "desktop",
			visibilityReason: "visible",
			mainWindowVisible: null,
			chatWindowOpen: false,
			chatPresenceFolded: false,
			nativeDesktopRendererVisible: false,
		};
	}

	const candidate = value as Partial<Record<keyof PetPresenceSnapshot, unknown>>;
	const activePresence = isPetPresenceTarget(candidate.activePresence)
		? candidate.activePresence
		: "desktop";
	const visibilityReason = isPetVisibilityReason(candidate.visibilityReason)
		? candidate.visibilityReason
		: "visible";
	const mainWindowVisible = typeof candidate.mainWindowVisible === "boolean"
		? candidate.mainWindowVisible
		: null;

	return {
		activePresence,
		visibilityReason,
		mainWindowVisible,
		chatWindowOpen: candidate.chatWindowOpen === true,
		chatPresenceFolded: candidate.chatPresenceFolded === true,
		nativeDesktopRendererVisible: candidate.nativeDesktopRendererVisible === true,
	};
}

export const tauriPetVisibilityReasonController: PetVisibilityReasonController = {
	async readReason(): Promise<PetVisibilityReason> {
		const reason = await invoke<unknown>("read_pet_visibility_reason");
		return isPetVisibilityReason(reason) ? reason : "visible";
	},
	async readPresenceSnapshot(): Promise<PetPresenceSnapshot> {
		return normalizePetPresenceSnapshot(
			await invoke<unknown>("read_pet_presence_snapshot"),
		);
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
	async writeNativeDesktopRendererPresence(visible: boolean): Promise<void> {
		await invoke("write_native_desktop_renderer_presence", { visible });
	},
};
