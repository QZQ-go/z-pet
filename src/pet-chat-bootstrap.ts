import type { AiPetEmotionSuggestedEvent } from './ai/ai-chat-events';
import { mountPetChatApp, type PetChatResponder } from './pet-chat-app';

export type PetChatBootstrapMode = 'ai' | 'mock';

export type PetChatResponderFactory = () => Promise<PetChatResponder>;

export interface MountDefaultPetChatAppOptions {
  createResponder?: PetChatResponderFactory;
  onPetEmotionSuggested?: (event: AiPetEmotionSuggestedEvent) => void;
}

export interface MountDefaultPetChatAppResult {
  mode: PetChatBootstrapMode;
}

async function createLazyDefaultPetChatAiResponder(): Promise<PetChatResponder> {
  const { createDefaultPetChatAiResponder } = await import("./pet-chat-ai-responder");

  return createDefaultPetChatAiResponder();
}

export async function mountDefaultPetChatApp(
  root: HTMLElement,
  options: MountDefaultPetChatAppOptions = {},
): Promise<MountDefaultPetChatAppResult> {
  const createResponder = options.createResponder ?? createLazyDefaultPetChatAiResponder;

  try {
    const respond = await createResponder();

    mountPetChatApp(root, {
      respond,
      onPetEmotionSuggested: options.onPetEmotionSuggested,
    });

    return { mode: 'ai' };
  } catch {
    mountPetChatApp(root, {
      onPetEmotionSuggested: options.onPetEmotionSuggested,
    });

    return { mode: 'mock' };
  }
}
