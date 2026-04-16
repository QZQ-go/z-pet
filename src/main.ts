import "./styles.css";
import { mountPetApp } from "./pet-app";
import { createDefaultPetAppearanceConfig } from "./pet-appearance";
import {
  BUNDLED_SYSTEM_GALLERY_ITEMS,
  DEFAULT_BUNDLED_PET_ASSET_SOURCES,
} from "./pet-bundled-assets";
import { mountPetConsoleApp } from "./pet-console-app";
import { mountPetGalleryPreviewApp } from "./pet-gallery-preview-app";

const app = document.querySelector<HTMLDivElement>("#app");

if (!app) {
	throw new Error("App root #app was not found");
}

void (async () => {
	const appearance = createDefaultPetAppearanceConfig({
		...DEFAULT_BUNDLED_PET_ASSET_SOURCES,
	});

	const view = new URL(window.location.href).searchParams.get("view");

	if (view === "console") {
		await mountPetConsoleApp(app, {
			appearance,
			bundledGalleryItems: BUNDLED_SYSTEM_GALLERY_ITEMS,
		});
		return;
	}

	if (view === "gallery-preview") {
		mountPetGalleryPreviewApp(app);
		return;
	}

	await mountPetApp(app, {
		appearance,
	});
})();
