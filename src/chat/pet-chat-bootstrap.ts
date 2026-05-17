import type { AiPetActionSuggestedEvent, AiPetEmotionSuggestedEvent } from "../ai/ai-chat-events";
import { createDefaultPetAiPersona } from "../ai/pet-ai-persona";
import { resolveAiModelRoute } from "../ai/ai-model-routing";
import {
	createDefaultAiSettingsSnapshot,
	createStorageAiSettingsStore,
	type AiSettingsStore,
} from "../ai/ai-settings-store";
import { mountPetChatApp, type PetChatResponder, type PetChatRouteCapability } from "./pet-chat-app";
import {
	createStoragePetChatHistoryStore,
	type PetChatHistoryStore,
} from "./pet-chat-history-store";
import { loadPetPreferences } from "../state/pet-preferences";

export type PetChatBootstrapMode = "ai" | "mock";

export type PetChatResponderFactory = () => Promise<PetChatResponder>;

export interface MountDefaultPetChatAppOptions {
	createResponder?: PetChatResponderFactory;
	routeCapability?: PetChatRouteCapability;
	aiSettingsStore?: AiSettingsStore;
	onPetEmotionSuggested?: (event: AiPetEmotionSuggestedEvent) => void;
	onPetActionSuggested?: (event: AiPetActionSuggestedEvent) => void;
	chatHistoryStore?: PetChatHistoryStore;
	petPreferencesStorage?: Pick<Storage, "getItem">;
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

function resolveDefaultAiSettingsSnapshot(options: MountDefaultPetChatAppOptions) {
	if (options.aiSettingsStore) {
		return options.aiSettingsStore.getSnapshot();
	}

	return typeof window === "undefined"
		? createDefaultAiSettingsSnapshot()
		: createStorageAiSettingsStore(window.localStorage).getSnapshot();
}

function resolveDefaultPetPreferencesStorage(
	storage: Pick<Storage, "getItem"> | undefined,
): Pick<Storage, "getItem"> | undefined {
	if (storage) {
		return storage;
	}

	if (typeof window === "undefined") {
		return undefined;
	}

	return window.localStorage;
}

function resolveDefaultCompanionIdentity(options: MountDefaultPetChatAppOptions) {
	const fallbackPersona = createDefaultPetAiPersona();
	const storage = resolveDefaultPetPreferencesStorage(options.petPreferencesStorage);

	if (!storage) {
		return {
			name: fallbackPersona.identity.name,
			avatarSrc: fallbackPersona.identity.avatarSrc,
		};
	}

	try {
		const preferences = loadPetPreferences(storage);
		const activeSuite =
			preferences.suiteLibrary.suites.find(
				(suite) => suite.id === preferences.suiteLibrary.activeSuiteId,
			) ?? preferences.suiteLibrary.suites[0];
		const aiPersona = preferences.aiPersona ?? activeSuite?.aiPersona ?? fallbackPersona;

		return {
			name: aiPersona.identity.name || activeSuite?.name || fallbackPersona.identity.name,
			avatarSrc: aiPersona.identity.avatarSrc || fallbackPersona.identity.avatarSrc,
		};
	} catch {
		return {
			name: fallbackPersona.identity.name,
			avatarSrc: fallbackPersona.identity.avatarSrc,
		};
	}
}

function resolveDefaultRouteCapability(options: MountDefaultPetChatAppOptions): PetChatRouteCapability {
	if (options.routeCapability) {
		return options.routeCapability;
	}

	if (options.aiSettingsStore) {
		const aiSettings = resolveDefaultAiSettingsSnapshot(options);
		const route = resolveAiModelRoute(aiSettings.providerId, aiSettings.modelId, aiSettings.apiFormat);

		return route.toolCalls ? "pet-actions" : "text-only";
	}

	if (options.createResponder) {
		return "pet-actions";
	}

	const aiSettings = resolveDefaultAiSettingsSnapshot(options);
	const route = resolveAiModelRoute(aiSettings.providerId, aiSettings.modelId, aiSettings.apiFormat);

	return route.toolCalls ? "pet-actions" : "text-only";
}

export async function mountDefaultPetChatApp(
	root: HTMLElement,
	options: MountDefaultPetChatAppOptions = {},
): Promise<MountDefaultPetChatAppResult> {
	const createResponder =
		options.createResponder ?? createLazyDefaultPetChatAiResponder;
	const chatHistoryStore =
		options.chatHistoryStore ?? createDefaultChatHistoryStore();
	const aiSettings = resolveDefaultAiSettingsSnapshot(options);
	const routeCapability = resolveDefaultRouteCapability(options);
	const companionIdentity = resolveDefaultCompanionIdentity(options);

	try {
		const respond = await createResponder();

		mountPetChatApp(root, {
			respond,
			routeCapability,
			modelLabel: aiSettings.modelId,
			companionIdentity,
			onPetEmotionSuggested: options.onPetEmotionSuggested,
			onPetActionSuggested: options.onPetActionSuggested,
			chatHistoryStore,
		});

		return { mode: "ai" };
	} catch {
		mountPetChatApp(root, {
			routeCapability: "text-only",
			companionIdentity,
			onPetEmotionSuggested: options.onPetEmotionSuggested,
			onPetActionSuggested: options.onPetActionSuggested,
			chatHistoryStore,
		});

		return { mode: "mock" };
	}
}
