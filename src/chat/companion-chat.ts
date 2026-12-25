import type { AiModelSelection } from '../ai/ai-settings-store';
import type { CompanionTarget, HostedChatClient } from './hosted-chat';

/** A new local day may have a different binding. Replacing today's binding
 * or changing accounts requires the user to review the draft first. */
export async function resolveCompanionForSend(
	client: HostedChatClient,
	previous: CompanionTarget,
	selection: AiModelSelection,
): Promise<CompanionTarget> {
	const current = await client.resolveCompanion?.(previous.suiteId);
	if (!current || current.suiteId !== previous.suiteId) throw new Error('companion-target-changed');
	if (current.modelVersion !== previous.modelVersion || (current.modelSelection && (
		current.modelSelection.configurationId !== selection.configurationId
		|| current.modelSelection.modelId !== selection.modelId
	))) throw new Error('hosted-model-selection-changed');
	if (current.companionDay === previous.companionDay && (
		previous.exists !== current.exists || (previous.exists && current.conversationId !== previous.conversationId)
	)) throw new Error('companion-target-changed');
	return current;
}

export function companionSubmission(target: CompanionTarget, modelSelection: AiModelSelection) {
	return {
		suiteId: target.suiteId,
		conversationId: target.conversationId,
		companion: { day: target.companionDay, modelVersion: target.modelVersion, modelSelection },
	};
}
