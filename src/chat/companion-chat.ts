import type { AiModelSelection } from '../ai/ai-settings-store';
import type { CompanionTarget, HostedChatClient } from './hosted-chat';

/** The main chat is bound per suite; a new local day does not change the binding
 * (ZP-2026-0225). A rebound or deleted main chat, or changed accounts, requires
 * the user to review the draft first. Two unbound targets may differ in their
 * host-issued candidate id: the caller then adopts the newer candidate. */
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
	if (previous.exists !== current.exists || (current.exists && current.conversationId !== previous.conversationId)) {
		throw new Error('companion-target-changed');
	}
	return current;
}

export function companionSubmission(target: CompanionTarget, modelSelection: AiModelSelection) {
	return {
		suiteId: target.suiteId,
		conversationId: target.conversationId,
		companion: { modelVersion: target.modelVersion, modelSelection },
	};
}
