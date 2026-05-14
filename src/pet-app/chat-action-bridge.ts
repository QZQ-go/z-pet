import { listenToPetChatActionSuggestions } from "../chat/pet-chat-action-events";
import { dispatchPetChatActionSuggestedToRuntime } from "../chat/pet-chat-action-runtime-adapter";
import type {
	PetRuntimeAvailableActionGroupMode,
	PetRuntimeCommand,
	PetRuntimeTriggerBindings,
} from "../runtime/pet-runtime-contract";

type PlayActionGroupCommand = Extract<
	PetRuntimeCommand,
	{ type: "play-action-group" }
>;

interface AttachPetChatActionRuntimeBridgeOptions {
	getAvailableActionTokens(): readonly PetRuntimeAvailableActionGroupMode[];
	getTriggerBindings(): PetRuntimeTriggerBindings;
	dispatchRuntimeCommand(command: PlayActionGroupCommand): Promise<void>;
}

export function attachPetChatActionRuntimeBridge({
	getAvailableActionTokens,
	getTriggerBindings,
	dispatchRuntimeCommand,
}: AttachPetChatActionRuntimeBridgeOptions): void {
	void listenToPetChatActionSuggestions((event) => {
		void dispatchPetChatActionSuggestedToRuntime(event, {
			availableActionTokens: getAvailableActionTokens(),
			triggerBindings: getTriggerBindings(),
			dispatchRuntimeCommand,
		}).catch(() => {});
	}).catch(() => {});
}
