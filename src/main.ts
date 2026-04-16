import "./styles.css";
import petIdleUrl from "./assets/pet-idle.webp";
import petFeedbackHeadPatUrl from "./assets/pet-feedback-head-pat.webp";
import petFeedbackPhoneCallUrl from "./assets/pet-feedback-phone-call.webp";
import petFeedbackShyUrl from "./assets/pet-feedback-shy.webp";
import petRestLookingUrl from "./assets/pet-rest-looking.webp";
import petRestPhoneUrl from "./assets/pet-rest-phone.webp";
import petRestPopsicleUrl from "./assets/pet-rest-popsicle.webp";
import petRestTiptoeUrl from "./assets/pet-rest-tiptoe.webp";
import petWorkingUrl from "./assets/pet-working.webp";
import { mountPetApp } from "./pet-app";
import { createDefaultPetAppearanceConfig } from "./pet-appearance";
import { mountPetConsoleApp } from "./pet-console-app";
import { mountPetGalleryPreviewApp } from "./pet-gallery-preview-app";

const app = document.querySelector<HTMLDivElement>("#app");

if (!app) {
	throw new Error("App root #app was not found");
}

void (async () => {
	const appearance = createDefaultPetAppearanceConfig({
		idle: petIdleUrl,
		working: petWorkingUrl,
		"rest-phone": petRestPhoneUrl,
		"rest-tiptoe": petRestTiptoeUrl,
		"rest-popsicle": petRestPopsicleUrl,
		"rest-looking": petRestLookingUrl,
		"feedback-head-pat": petFeedbackHeadPatUrl,
		"feedback-shy": petFeedbackShyUrl,
		"feedback-phone-call": petFeedbackPhoneCallUrl,
	});

	const view = new URL(window.location.href).searchParams.get("view");

	if (view === "console") {
		await mountPetConsoleApp(app, {
			appearance,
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
