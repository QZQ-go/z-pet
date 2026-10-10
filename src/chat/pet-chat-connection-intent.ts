/**
 * Non-sensitive handoff data used by an explicit "start chat" connection
 * entry. Credentials and model settings stay in the local persistence layer;
 * only configuration and optional model identities cross the window boundary.
 */
export interface PetChatConnectionIntent {
	intentId: string;
	configurationId: string;
	modelId?: string;
}

export type PetChatConnectionIntentStatus =
	| "applied"
	| "needs-model"
	| "busy"
	| "unavailable"
	| "cancelled"
	| "superseded";

export interface PetChatConnectionSelection {
	configurationId: string;
	modelId: string;
}

export interface PetChatConnectionIntentResult {
	intentId: string;
	status: PetChatConnectionIntentStatus;
	selection?: PetChatConnectionSelection;
	message?: string;
}

export const PET_CHAT_CONNECTION_INTENT_EVENT = "z-pet://chat/connection-intent";
/** Sent by the chat view after its event listeners are installed. */
export const PET_CHAT_CONNECTION_READY_EVENT = "z-pet://chat/connection-ready";
/** Receipt confirms the view has queued the intent, before domain validation. */
export const PET_CHAT_CONNECTION_RECEIVED_EVENT = "z-pet://chat/connection-received";
export const PET_CHAT_CONNECTION_INTENT_ID_QUERY_PARAM = "connectionIntentId";
export const PET_CHAT_CONNECTION_CONFIGURATION_ID_QUERY_PARAM = "configurationId";
export const PET_CHAT_CONNECTION_MODEL_ID_QUERY_PARAM = "modelId";

const MAX_IDENTIFIER_LENGTH = 8_192;
const MAX_INTENT_ID_LENGTH = 128;

function isIdentifier(value: unknown): value is string {
	return typeof value === "string" && value.trim().length > 0 && value.length <= MAX_IDENTIFIER_LENGTH;
}

/** Runtime guard for values crossing the Tauri/browser event boundary. */
export function isPetChatConnectionIntent(value: unknown): value is PetChatConnectionIntent {
	if (!value || typeof value !== "object") {
		return false;
	}
	const candidate = value as Record<string, unknown>;
	return isIdentifier(candidate.intentId)
		&& candidate.intentId.length <= MAX_INTENT_ID_LENGTH
		&& isIdentifier(candidate.configurationId)
		&& (candidate.modelId === undefined || isIdentifier(candidate.modelId));
}

/** Parses an untrusted event payload without throwing. */
export function parsePetChatConnectionIntent(value: unknown): PetChatConnectionIntent | undefined {
	return isPetChatConnectionIntent(value)
		? {
				intentId: value.intentId.trim(),
				configurationId: value.configurationId.trim(),
				...(value.modelId !== undefined ? { modelId: value.modelId.trim() } : {}),
			}
		: undefined;
}

export function createPetChatConnectionIntent(
	configurationId: string,
	intentId = createPetChatConnectionIntentId(),
	modelId?: string,
): PetChatConnectionIntent {
	const normalizedConfigurationId = configurationId.trim();
	const normalizedIntentId = intentId.trim();
	const normalizedModelId = modelId?.trim();
	if (!isIdentifier(normalizedConfigurationId) || !isIdentifier(normalizedIntentId) || normalizedIntentId.length > MAX_INTENT_ID_LENGTH
		|| (modelId !== undefined && !isIdentifier(normalizedModelId))) {
		throw new Error("A connection intent requires non-empty identifiers");
	}
	return {
		intentId: normalizedIntentId,
		configurationId: normalizedConfigurationId,
		...(normalizedModelId !== undefined ? { modelId: normalizedModelId } : {}),
	};
}

export function createPetChatConnectionIntentId(): string {
	if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
		return crypto.randomUUID();
	}
	return `connection-intent-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** Reads the split, non-sensitive URL parameters used for cold-start routing. */
export function parsePetChatConnectionIntentFromUrl(
	url: string | URL = typeof window === "undefined" ? "http://localhost/" : window.location.href,
): PetChatConnectionIntent | undefined {
	let parsedUrl: URL;
	try {
		parsedUrl = typeof url === "string" ? new URL(url, "http://localhost/") : url;
	} catch {
		return undefined;
	}
	return parsePetChatConnectionIntent({
		intentId: parsedUrl.searchParams.get(PET_CHAT_CONNECTION_INTENT_ID_QUERY_PARAM),
		configurationId: parsedUrl.searchParams.get(PET_CHAT_CONNECTION_CONFIGURATION_ID_QUERY_PARAM),
		modelId: parsedUrl.searchParams.get(PET_CHAT_CONNECTION_MODEL_ID_QUERY_PARAM) ?? undefined,
	});
}

export function isPetChatConnectionIntentResult(value: unknown): value is PetChatConnectionIntentResult {
	if (!value || typeof value !== "object") {
		return false;
	}
	const candidate = value as Record<string, unknown>;
	const statuses: readonly PetChatConnectionIntentStatus[] = [
		"applied",
		"needs-model",
		"busy",
		"unavailable",
		"cancelled",
		"superseded",
	];
	if (!isIdentifier(candidate.intentId) || candidate.intentId.length > MAX_INTENT_ID_LENGTH || !statuses.includes(candidate.status as PetChatConnectionIntentStatus)) {
		return false;
	}
	if (candidate.message !== undefined && typeof candidate.message !== "string") {
		return false;
	}
	if (candidate.selection !== undefined) {
		if (!candidate.selection || typeof candidate.selection !== "object") {
			return false;
		}
		const selection = candidate.selection as Record<string, unknown>;
		if (!isIdentifier(selection.configurationId) || !isIdentifier(selection.modelId)) {
			return false;
		}
	}
	return true;
}

export function parsePetChatConnectionIntentResult(value: unknown): PetChatConnectionIntentResult | undefined {
	if (!isPetChatConnectionIntentResult(value)) {
		return undefined;
	}
	return {
		intentId: value.intentId.trim(),
		status: value.status,
		...(value.selection
			? {
					selection: {
						configurationId: value.selection.configurationId.trim(),
						modelId: value.selection.modelId.trim(),
					},
				}
			: {}),
		...(value.message !== undefined ? { message: value.message } : {}),
	};
}
