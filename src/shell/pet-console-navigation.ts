import type { OpenPetConsoleWindowOptions } from "./pet-console-window";

export const PET_CONSOLE_NAVIGATE_EVENT = "pet-console:navigate-section";

export interface PetConsoleNavigateEventPayload {
	section: NonNullable<OpenPetConsoleWindowOptions["section"]>;
	actionGroupId?: string;
	stateGroupId?: string;
	/** ZP-2026-0086：AI 面板以首启向导形态打开（无配置体验路径）。 */
	aiSetup?: OpenPetConsoleWindowOptions["aiSetup"];
	aiConfigurationId?: string;
}
