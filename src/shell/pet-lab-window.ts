import { openPetConsoleWindow } from "./pet-console-window";

export const PET_LAB_WINDOW_LABEL = "pet-console";

export async function openPetLabWindow(): Promise<void> {
	await openPetConsoleWindow({ section: "lab" });
}
