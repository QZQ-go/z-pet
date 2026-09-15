import type { AiTextStreamRunner } from '../ai/ai-gateway';
import { createTauriAiTextStreamRunner } from '../ai/ai-tauri-text-chat-runner';
import { createDefaultPetChatAiResponder, type CreateDefaultPetChatAiResponderInput } from '../chat/pet-chat-ai-responder';

/** Native assistant tools require a suite identity. Story requests deliberately
 * omit it at the transport boundary while keeping the UI/event identity intact. */
export function createStoryTextStreamRunner(run: AiTextStreamRunner): AiTextStreamRunner {
  return ({ suiteId: _suiteId, ...request }) => run({ ...request, disablePetActionTools: true });
}

export function createPetStoryResponder(input: CreateDefaultPetChatAiResponderInput = {}) {
  return createDefaultPetChatAiResponder({
    ...input,
    runTextStream: createStoryTextStreamRunner(input.runTextStream ?? createTauriAiTextStreamRunner()),
  });
}
