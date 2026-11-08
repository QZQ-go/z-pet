import type { AiTextStreamRunner } from '../ai/ai-gateway';
import { createTauriAiTextStreamRunner } from '../ai/ai-tauri-text-chat-runner';
import { createDefaultPetChatAiResponder, type CreateDefaultPetChatAiResponderInput } from '../chat/pet-chat-ai-responder';
import type { AdventurePurpose } from './adventure/types';

/** Native assistant tools require a suite identity. Story requests deliberately
 * omit it at the transport boundary while keeping the UI/event identity intact. */
export function createStoryTextStreamRunner(run: AiTextStreamRunner): AiTextStreamRunner {
  const runner: AiTextStreamRunner = ({ suiteId: _suiteId, ...request }) => run({ ...request, disablePetActionTools: true });
  runner.usesNativeCredentialBoundary = run.usesNativeCredentialBoundary;
  return runner;
}

export type CreatePetStoryResponderInput = CreateDefaultPetChatAiResponderInput & { purpose?: AdventurePurpose };

export function createPetStoryResponder(input: CreatePetStoryResponderInput = {}) {
  return createDefaultPetChatAiResponder({
    ...input,
    memoryClient: null,
    memorySnapshot: undefined,
    suppressPersona: input.purpose === 'planner' || input.purpose === 'world' || input.suppressPersona,
    runTextStream: createStoryTextStreamRunner(input.runTextStream ?? createTauriAiTextStreamRunner()),
  });
}
