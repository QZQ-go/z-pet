import {
	dispatchPetActionIntent,
	type PetActionDispatcherActionToken,
	type PetActionDispatchResult,
} from './pet-action-dispatcher';
import type { PetRuntimeCommand } from './pet-runtime-contract';

type PlayActionGroupCommand = Extract<PetRuntimeCommand, { type: 'play-action-group' }>;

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

	return result;
}
