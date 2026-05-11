import { emitPetChatActionSuggested } from "../pet-chat-action-events";

export async function mountChatView(root: HTMLElement): Promise<void> {
	const { mountDefaultPetChatApp } = await import("../pet-chat-bootstrap");

	await mountDefaultPetChatApp(root, {
		onPetActionSuggested(event) {
			void emitPetChatActionSuggested(event).catch(() => {});
		},
	});
}
