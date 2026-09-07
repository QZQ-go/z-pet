import type { OpenPetConsoleWindowOptions } from "./pet-console-window";

export const PET_CONSOLE_NAVIGATE_EVENT = "pet-console:navigate-section";

export interface PetConsoleNavigateEventPayload {
	section: NonNullable<OpenPetConsoleWindowOptions["section"]>;
	actionGroupId?: string;
	stateGroupId?: string;
}
