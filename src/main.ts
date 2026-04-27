import "./styles.css";
import { mountPetApp } from "./pet-app";
import { createDefaultPetAppearanceConfig } from "./pet-appearance";
import {
  BUNDLED_SYSTEM_GALLERY_ITEMS,
  DEFAULT_BUNDLED_PET_ASSET_SOURCES,
} from "./pet-bundled-assets";
import { mountPetConsoleApp } from "./pet-console-app";
import { mountPetGalleryPreviewApp } from "./pet-gallery-preview-app";
import { mountPetPlaygroundApp } from "./pet-playground-app";

const app = document.querySelector<HTMLDivElement>("#app");

if (!app) {
	throw new Error("App root #app was not found");
}

void (async () => {
	const view = new URL(window.location.href).searchParams.get("view");

	if (view === "playground") {
		mountPetPlaygroundApp(app);
		return;
	}

	if (view === "gallery-preview") {
		mountPetGalleryPreviewApp(app);
		return;
	}

	const appearance = createDefaultPetAppearanceConfig({
		...DEFAULT_BUNDLED_PET_ASSET_SOURCES,
	});

	if (view === "console") {
		await mountPetConsoleApp(app, {
			appearance,
			bundledGalleryItems: BUNDLED_SYSTEM_GALLERY_ITEMS,
		});

		const params = new URL(window.location.href).searchParams;
		if (params.get("dryRunGanyuSuite") === "1" || params.get("importGanyuSuite") === "1") {
			const { runGanyuSuiteImport } = await import("./pet-ganyu-suite-import");
			const summary = await runGanyuSuiteImport({
				storage: window.localStorage,
				dryRun: params.get("dryRunGanyuSuite") === "1",
				activate: params.get("activateGanyuSuite") === "1",
			});
			console.info(summary);
		}
		return;
	}

	await mountPetApp(app, {
		appearance,
	});
})();
