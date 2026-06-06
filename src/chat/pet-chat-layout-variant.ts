import type { PetChatLayoutVariant } from './pet-chat-layout';

export const PET_CHAT_LAYOUT_QUERY_PARAM = 'chatLayout';
export const PET_CHAT_LAYOUT_STORAGE_KEY = 'z-pet:chat-layout-variant';
export const DEFAULT_PET_CHAT_LAYOUT_VARIANT: PetChatLayoutVariant = 'rail-stage';
export const PET_CHAT_LAYOUT_VARIANTS: readonly PetChatLayoutVariant[] = [
	'classic',
	'rail-stage',
];

interface PetChatLayoutVariantStorage {
	getItem(key: string): string | null;
	setItem?(key: string, value: string): void;
}

export interface ResolvePetChatLayoutVariantInput {
	search?: string;
	storage?: PetChatLayoutVariantStorage | null;
}

export function isPetChatLayoutVariant(value: string | null | undefined): value is PetChatLayoutVariant {
	return PET_CHAT_LAYOUT_VARIANTS.includes(value as PetChatLayoutVariant);
}

export function resolvePetChatLayoutVariant(input: ResolvePetChatLayoutVariantInput = {}): PetChatLayoutVariant {
	const storage = input.storage === undefined ? readBrowserLocalStorage() : input.storage;
	const search = input.search ?? readBrowserLocationSearch();
	const queryValue = new URLSearchParams(search).get(PET_CHAT_LAYOUT_QUERY_PARAM);

	if (queryValue !== null) {
		if (isPetChatLayoutVariant(queryValue)) {
			persistPetChatLayoutVariant(storage, queryValue);
			return queryValue;
		}

		return DEFAULT_PET_CHAT_LAYOUT_VARIANT;
	}

	try {
		const storedValue = storage?.getItem(PET_CHAT_LAYOUT_STORAGE_KEY);
		return isPetChatLayoutVariant(storedValue)
			? storedValue
			: DEFAULT_PET_CHAT_LAYOUT_VARIANT;
	} catch {
		return DEFAULT_PET_CHAT_LAYOUT_VARIANT;
	}
}

function persistPetChatLayoutVariant(
	storage: PetChatLayoutVariantStorage | null | undefined,
	variant: PetChatLayoutVariant,
): void {
	try {
		storage?.setItem?.(PET_CHAT_LAYOUT_STORAGE_KEY, variant);
	} catch {
		// Layout selection is a dev convenience; storage failures should not affect chat mounting.
	}
}

function readBrowserLocationSearch(): string {
	return typeof globalThis.location?.search === 'string'
		? globalThis.location.search
		: '';
}

function readBrowserLocalStorage(): PetChatLayoutVariantStorage | null {
	try {
		return globalThis.localStorage ?? null;
	} catch {
		return null;
	}
}
