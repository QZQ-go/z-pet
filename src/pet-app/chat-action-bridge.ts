import { listenToPetChatActionSuggestions } from "../chat/pet-chat-action-events";
import { dispatchPetChatActionSuggestedToRuntime } from "../chat/pet-chat-action-runtime-adapter";
import type {
	PetRuntimeAvailableActionGroupMode,
	PetRuntimeCommand,
} from "../runtime/pet-runtime-contract";

type PlayActionGroupCommand = Extract<
	PetRuntimeCommand,
	{ type: "play-action-group" }
>;

interface AttachPetChatActionRuntimeBridgeOptions {
	getAvailableActionTokens(): readonly PetRuntimeAvailableActionGroupMode[];
	dispatchRuntimeCommand(command: PlayActionGroupCommand): Promise<void>;
}

export function attachPetChatActionRuntimeBridge({
	getAvailableActionTokens,
	dispatchRuntimeCommand,
}: AttachPetChatActionRuntimeBridgeOptions): void {
	void listenToPetChatActionSuggestions((event) => {
		void dispatchPetChatActionSuggestedToRuntime(event, {
			availableActionTokens: getAvailableActionTokens(),
			dispatchRuntimeCommand,
		}).catch(() => {});
	}).catch(() => {});
}
