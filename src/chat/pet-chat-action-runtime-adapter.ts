import type { AiPetEmotion } from '../ai/ai-chat-events';
import {
	dispatchPetActionIntent,
	PET_ACTION_DISPATCHER_ACTION_TOKENS,
	type PetActionDispatcherActionToken,
	type PetActionDispatchResult,
} from '../ai/pet-action-dispatcher';
import type { PetRuntimeCommand } from '../runtime/pet-runtime-contract';

type PlayActionGroupCommand = Extract<PetRuntimeCommand, { type: 'play-action-group' }>;

const FALLBACK_ACTION_TOKENS_BY_EMOTION: Record<AiPetEmotion, readonly PetActionDispatcherActionToken[]> = {
	happy: ['expression-happy', 'expression', 'expression-singing'],
	sad: ['expression-crying', 'expression'],
	shy: ['feedback-shy', 'expression'],
	confused: ['expression-confused', 'expression', 'expression-angry'],
	sleepy: ['expression-sleepy', 'rest-looking', 'rest-phone'],
	neutral: ['expression'],
};

export interface DispatchPetChatActionSuggestedToRuntimeOptions {
	availableActionTokens?: readonly string[];
	dispatchRuntimeCommand(command: PlayActionGroupCommand): Promise<void>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

function getIntentFromSuggestedEvent(event: unknown): unknown {
	if (!isRecord(event) || event.type !== 'pet-action-suggested') {
		return undefined;
	}

	return event.intent;
}

function resolveFallbackActionToken(
	emotion: AiPetEmotion,
	availableActionTokens: readonly string[] | undefined,
): PetActionDispatcherActionToken | undefined {
	const availableActionTokenSet = new Set(availableActionTokens ?? PET_ACTION_DISPATCHER_ACTION_TOKENS);

	return FALLBACK_ACTION_TOKENS_BY_EMOTION[emotion].find((actionToken) =>
		availableActionTokenSet.has(actionToken),
	);
}

export async function dispatchPetChatActionSuggestedToRuntime(
	event: unknown,
	options: DispatchPetChatActionSuggestedToRuntimeOptions,
): Promise<PetActionDispatchResult> {
	let acceptedActionToken: PetActionDispatcherActionToken | undefined;
	const result = dispatchPetActionIntent(getIntentFromSuggestedEvent(event), {
		availableActionTokens: options.availableActionTokens,
		onActionAccepted(actionToken) {
			acceptedActionToken = actionToken;
		},
	});

	if (result.status === 'accepted' && acceptedActionToken) {
		await options.dispatchRuntimeCommand({
			type: 'play-action-group',
			actionToken: acceptedActionToken,
		});
	}

	if (result.status === 'fallback-emotion') {
		const fallbackActionToken = resolveFallbackActionToken(result.emotion, options.availableActionTokens);
		if (fallbackActionToken) {
			await options.dispatchRuntimeCommand({
				type: 'play-action-group',
				actionToken: fallbackActionToken,
			});
		}
	}

	return result;
}
