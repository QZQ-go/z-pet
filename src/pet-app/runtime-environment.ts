export type PlatformOs = "windows" | "mac" | "linux" | "browser";
export type RuntimePerformancePowerModeOverride = "low-power";

function hasTauriRuntimeGlobals(): boolean {
	return Boolean(
		(globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ ||
			(globalThis as { __TAURI__?: unknown }).__TAURI__,
	);
}

export function isTauriRuntime(): boolean {
	return hasTauriRuntimeGlobals();
}

function matchesPlatform(pattern: RegExp): boolean {
	const navigatorRef =
		(globalThis as { navigator?: Navigator }).navigator ??
		(globalThis as { navigator?: { userAgent?: string; platform?: string } })
			.navigator;

	if (!navigatorRef) {
		return false;
	}

	const userAgent = navigatorRef.userAgent || "";
	const platform = navigatorRef.platform || "";
	return pattern.test(userAgent) || pattern.test(platform);
}

function resolveTauriPlatformOs(): PlatformOs {
	if (!hasTauriRuntimeGlobals()) {
		return "browser";
	}

	if (matchesPlatform(/win/i)) {
		return "windows";
	}

	if (matchesPlatform(/mac/i)) {
		return "mac";
	}

	if (matchesPlatform(/linux/i)) {
		return "linux";
	}

	return "browser";
}

export function isWindowsTauriRuntime(): boolean {
	return resolveTauriPlatformOs() === "windows";
}

export function isMacOSTauriRuntime(): boolean {
	return resolveTauriPlatformOs() === "mac";
}

export function isLinuxTauriRuntime(): boolean {
	return resolveTauriPlatformOs() === "linux";
}

export function resolvePlatformOs(): PlatformOs {
	return resolveTauriPlatformOs();
}

export function resolveRuntimePerformancePowerModeOverride(
	location: Pick<Location, "href"> = globalThis.location,
): RuntimePerformancePowerModeOverride | undefined {
	if (!hasTauriRuntimeGlobals()) {
		return undefined;
	}

	try {
		const params = new URL(location.href).searchParams;
		return params.get("zpetPerformancePowerMode") === "low-power"
			? "low-power"
			: undefined;
	} catch {
		return undefined;
	}
}
