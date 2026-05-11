type PetAppPreferencesStorage = Pick<Storage, "getItem" | "setItem">;

function createFallbackStorage(): PetAppPreferencesStorage {
	const map = new Map<string, string>();

	return {
		getItem(key: string): string | null {
			return map.get(key) ?? null;
		},
		setItem(key: string, value: string): void {
			map.set(key, value);
		},
	};
}

export function resolvePetAppPreferencesStorage(
	candidate: Storage | undefined,
): PetAppPreferencesStorage {
	if (
		candidate &&
		typeof candidate.getItem === "function" &&
		typeof candidate.setItem === "function"
	) {
		return candidate;
	}

	const globalStorage = window.localStorage;

	if (
		globalStorage &&
		typeof globalStorage.getItem === "function" &&
		typeof globalStorage.setItem === "function"
	) {
		return globalStorage;
	}

	return createFallbackStorage();
}
