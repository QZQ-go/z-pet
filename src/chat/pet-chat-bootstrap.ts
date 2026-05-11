import type { AiPetActionSuggestedEvent, AiPetEmotionSuggestedEvent } from "../ai/ai-chat-events";
import { mountPetChatApp, type PetChatResponder } from "./pet-chat-app";
import {
	createStoragePetChatHistoryStore,
	type PetChatHistoryStore,
} from "./pet-chat-history-store";

export type PetChatBootstrapMode = "ai" | "mock";

export type PetChatResponderFactory = () => Promise<PetChatResponder>;

export interface MountDefaultPetChatAppOptions {
	createResponder?: PetChatResponderFactory;
	onPetEmotionSuggested?: (event: AiPetEmotionSuggestedEvent) => void;
	onPetActionSuggested?: (event: AiPetActionSuggestedEvent) => void;
	chatHistoryStore?: PetChatHistoryStore;
}

export interface MountDefaultPetChatAppResult {
	mode: PetChatBootstrapMode;
}

async function createLazyDefaultPetChatAiResponder(): Promise<PetChatResponder> {
	const { createDefaultPetChatAiResponder } = await import(
		"./pet-chat-ai-responder"
	);

	return createDefaultPetChatAiResponder();
}

function createDefaultChatHistoryStore(): PetChatHistoryStore | undefined {
	if (typeof window === "undefined") {
		return undefined;
	}

	try {
		return createStoragePetChatHistoryStore(window.localStorage);
	} catch {
		return undefined;
	}
}

export async function mountDefaultPetChatApp(
	root: HTMLElement,
	options: MountDefaultPetChatAppOptions = {},
): Promise<MountDefaultPetChatAppResult> {
	const createResponder =
		options.createResponder ?? createLazyDefaultPetChatAiResponder;
	const chatHistoryStore =
		options.chatHistoryStore ?? createDefaultChatHistoryStore();

	try {
		const respond = await createResponder();

		mountPetChatApp(root, {
			respond,
			onPetEmotionSuggested: options.onPetEmotionSuggested,
			onPetActionSuggested: options.onPetActionSuggested,
			chatHistoryStore,
		});

		return { mode: "ai" };
	} catch {
		mountPetChatApp(root, {
			onPetEmotionSuggested: options.onPetEmotionSuggested,
			onPetActionSuggested: options.onPetActionSuggested,
			chatHistoryStore,
		});

		return { mode: "mock" };
	}
}
