function createFallbackStorage(): Pick<Storage, "getItem" | "setItem"> {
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

export function resolveConsolePreferencesStorage(
	candidate: Storage | undefined,
): Pick<Storage, "getItem" | "setItem"> {
	if (
		candidate &&
		typeof candidate.getItem === "function" &&
		typeof candidate.setItem === "function"
	) {
		return candidate;
	}

	if (
		window.localStorage &&
		typeof window.localStorage.getItem === "function"
	) {
		return window.localStorage;
	}

	return createFallbackStorage();
}
