export function isTauriRuntime(): boolean {
	if (typeof window === "undefined") {
		return false;
	}

	return "__TAURI_INTERNALS__" in window || "__TAURI__" in window;
}

export function isWindowsTauriRuntime(): boolean {
	if (typeof window === "undefined" || typeof navigator === "undefined") {
		return false;
	}

	if (!isTauriRuntime()) {
		return false;
	}

	const userAgent = navigator.userAgent || "";
	const platform = navigator.platform || "";
	return /win/i.test(userAgent) || /win/i.test(platform);
}
