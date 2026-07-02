import { describe, expect, it } from "vitest";
import {
	resolvePetRendererBackendFromConfig,
	shouldSuppressInitialWindowRevealForPetRendererFromConfig,
} from "./pet-renderer-backend";

describe("pet renderer backend", () => {
	it("keeps the default renderer on WebView", () => {
		expect(resolvePetRendererBackendFromConfig({
			dev: true,
			isWindowsTauri: true,
		})).toBe("webview");
	});

	it("allows the Windows native layered backend only from an explicit dev request", () => {
		expect(resolvePetRendererBackendFromConfig({
			dev: true,
			isWindowsTauri: true,
			nativeLayeredRequested: true,
		})).toBe("windows-native-layered");
	});

	it("allows the Windows native layered backend from the experimental renderer preference", () => {
		expect(resolvePetRendererBackendFromConfig({
			dev: true,
			isWindowsTauri: true,
			rendererPreference: "windows-native-layered-experimental",
		})).toBe("windows-native-layered");
	});

	it("allows the experimental renderer preference in packaged Windows runtime", () => {
		expect(resolvePetRendererBackendFromConfig({
			dev: false,
			isWindowsTauri: true,
			rendererPreference: "windows-native-layered-experimental",
		})).toBe("windows-native-layered");
	});

	it("keeps dev-only native layered requests out of packaged runtime", () => {
		expect(resolvePetRendererBackendFromConfig({
			dev: false,
			isWindowsTauri: true,
			nativeLayeredRequested: true,
		})).toBe("webview");
	});

	it("ignores native layered requests outside Windows Tauri runtime", () => {
		expect(resolvePetRendererBackendFromConfig({
			dev: true,
			isWindowsTauri: false,
			nativeLayeredRequested: true,
		})).toBe("webview");
		expect(resolvePetRendererBackendFromConfig({
			dev: true,
			isWindowsTauri: false,
			rendererPreference: "windows-native-layered-experimental",
		})).toBe("webview");
	});

	it("does not treat the low-power performance profile as a renderer switch", () => {
		expect(resolvePetRendererBackendFromConfig({
			dev: true,
			isWindowsTauri: true,
			performancePowerMode: "low-power",
		})).toBe("webview");
	});

	it("suppresses initial WebView reveal for the explicit experimental native renderer preference", () => {
		expect(shouldSuppressInitialWindowRevealForPetRendererFromConfig({
			dev: false,
			isWindowsTauri: true,
			rendererPreference: "windows-native-layered-experimental",
		})).toBe(true);
	});
});
