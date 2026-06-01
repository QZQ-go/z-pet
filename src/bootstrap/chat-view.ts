import {
	emitPetChatActionSuggested,
	emitPetChatPresenceFeedback,
} from "../chat/pet-chat-action-events";

export async function mountChatView(root: HTMLElement): Promise<void> {
	const { mountDefaultPetChatApp } = await import("../chat/pet-chat-bootstrap");

	await mountDefaultPetChatApp(root, {
		onPetActionSuggested(event) {
			void emitPetChatActionSuggested(event).catch(() => {});
		},
		onPresenceFeedback(event) {
			void emitPetChatPresenceFeedback(event).catch(() => {});
		},
	});
}
