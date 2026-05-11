export function isWindowsTauriRuntime(): boolean {
	if (typeof window === "undefined" || typeof navigator === "undefined") {
		return false;
	}

	const tauriRuntimePresent =
		"__TAURI_INTERNALS__" in window || "__TAURI__" in window;
	if (!tauriRuntimePresent) {
		return false;
	}

	const userAgent = navigator.userAgent || "";
	const platform = navigator.platform || "";
	return /win/i.test(userAgent) || /win/i.test(platform);
}
