import { resolveAiModelRoute } from '../ai/ai-model-routing';
import type { AiSettingsSnapshot, AiSettingsStore } from '../ai/ai-settings-store';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import { createTauriAssistantClient, type AssistantRoute } from '../assistant/assistant-client';
import { isCompanionMemoryAvailable, readCompanionMemoryForTurn } from '../assistant/companion-memory';
import { createTauriSkillRegistryClient } from '../skills/pet-skill-registry-client';
import type { PetPreferences } from '../state/pet-preferences';
import { DEFAULT_PET_SUITE_ID } from '../state/pet-preferences-types';
import { resolveActiveSuiteCompanionIdentity } from '../state/pet-suite-companion-identity';
import { prepareHostedChatTurn, type HostedChatOrigin } from './hosted-chat';
import { resolveImageUnderstandingRoute } from './pet-chat-ai-routing-state';
import type { PetChatResponderTurnContext } from './pet-chat-reply-controller';

type HostedTurnContext = Required<Pick<PetChatResponderTurnContext, 'suiteId' | 'aiSettings' | 'attachmentProjection' | 'prepareHosted'>>;

/** Freeze the suite and routes at send time, then read the live per-turn context before admission. */
export function captureHostedChatTurnContext(input: {
	origin: HostedChatOrigin;
	aiSettings: AiSettingsSnapshot;
	aiSettingsStore?: AiSettingsStore;
	preferences?: PetPreferences | null;
	installedAssetRegistry?: InstalledAssetRegistry;
	suiteId?: string;
}): HostedTurnContext {
	const { preferences, installedAssetRegistry, origin } = input;
	const suiteId = input.suiteId ?? preferences?.suiteLibrary.activeSuiteId ?? DEFAULT_PET_SUITE_ID;
	const identity = preferences ? resolveActiveSuiteCompanionIdentity(preferences, installedAssetRegistry) : undefined;
	const aiSettings = structuredClone(input.aiSettings);
	const imageAnalysisRoute = resolveImageUnderstandingRoute(input.aiSettingsStore);
	const route = resolveAiModelRoute({
		providerId: aiSettings.providerId,
		modelId: aiSettings.modelId,
		apiFormat: aiSettings.apiFormat,
		model: aiSettings.models?.find((candidate) => candidate.id === aiSettings.modelId),
	});

	return {
		suiteId,
		aiSettings,
		attachmentProjection: !route.vision && imageAnalysisRoute ? 'reference' : 'pixels',
		async prepareHosted(responderInput, text, continuationContext) {
			if (identity && identity.suiteId !== suiteId) throw new Error('桌宠已切换，请重新发送。');
			const [memorySnapshot, skillsSnapshot] = await Promise.all([
				readCompanionMemoryForTurn(suiteId),
				readHostedSkillsSnapshot(suiteId, {
					providerId: route.providerId,
					modelId: route.modelId,
					apiFormat: route.apiFormat,
					baseURL: aiSettings.baseURL,
				}),
			]);
			return prepareHostedChatTurn({
				origin,
				aiSettings,
				suiteId,
				aiPersona: identity?.aiPersona,
				knowledgeSkill: identity?.knowledgeSkill,
				imageAnalysisRoute: imageAnalysisRoute ?? null,
				memorySnapshot,
				memoryClient: null,
				skillsSnapshot,
			}, responderInput, text, continuationContext);
		},
	};
}

async function readHostedSkillsSnapshot(suiteId: string, route: AssistantRoute) {
	if (!isCompanionMemoryAvailable()) return undefined;
	try {
		const capability = await createTauriAssistantClient().capability?.(route);
		if (!capability?.available) return undefined;
		const snapshot = await createTauriSkillRegistryClient().chatSnapshot(suiteId);
		return snapshot?.snapshotId ? snapshot : undefined;
	} catch {
		return undefined;
	}
}
