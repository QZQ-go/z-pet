import {
	listenToPetChatActionSuggestions,
	listenToPetChatPresenceFeedback,
} from "../chat/pet-chat-action-events";
import {
	dispatchPetChatActionSuggestedToRuntime,
	dispatchPetChatPresenceFeedbackToRuntime,
} from "../chat/pet-chat-action-runtime-adapter";
import type {
	PetRuntimeAvailableActionGroupMode,
	PetRuntimeCommand,
	PetRuntimeTriggerBindings,
} from "../runtime/pet-runtime-contract";

const ASSISTANT_EMOJI_ACTION_COOLDOWN_MS = 3_000;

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
	let lastAssistantEmojiActionAtMs: number | undefined;

	void listenToPetChatActionSuggestions((event) => {
		void dispatchPetChatActionSuggestedToRuntime(event, {
			availableActionTokens: getAvailableActionTokens(),
			triggerBindings: getTriggerBindings(),
			assistantEmojiCooldownMs: ASSISTANT_EMOJI_ACTION_COOLDOWN_MS,
			getLastAssistantEmojiActionAtMs: () => lastAssistantEmojiActionAtMs,
			setLastAssistantEmojiActionAtMs: (value) => {
				lastAssistantEmojiActionAtMs = value;
			},
			dispatchRuntimeCommand,
		}).catch(() => {});
	}).catch(() => {});

	void listenToPetChatPresenceFeedback((event) => {
		void dispatchPetChatPresenceFeedbackToRuntime(event, {
			availableActionTokens: getAvailableActionTokens(),
			triggerBindings: getTriggerBindings(),
			dispatchRuntimeCommand,
		}).catch(() => {});
	}).catch(() => {});
}
