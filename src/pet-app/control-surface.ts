import type { PetAppearanceConfig } from "../pet-appearance";
import { createAppearancePreviewSources } from "../state/pet-appearance-preferences";
import {
	createPetControlSurface,
	type PetControlSurface,
	type ResizeCorner,
} from "../pet-control-surface";
import type { PetRuntimeCommand } from "../runtime/pet-runtime-contract";
import type { PetPreferencesService } from "../state/pet-preferences-service";
import type { PetWindowController } from "../shell/pet-window";
import { openPetChatWindow } from "../shell/pet-chat-window";
import { openPetConsoleWindow } from "../shell/pet-console-window";
import type { MountedPetAppElements } from "./mounted-elements";

export type { ResizeCorner } from "../pet-control-surface";

interface CreateMountedPetControlSurfaceOptions {
	elements: MountedPetAppElements;
	getActiveAppearance: () => PetAppearanceConfig;
	initialPetScale: number;
	maxPetScale: number;
	preferencesService: PetPreferencesService;
	windowController: PetWindowController;
	applyPetScale: (scale: number) => void;
	syncWindowLayout: (layout: {
		petScale: number;
		previousPetScale: number;
		isEditing: boolean;
		wasEditing: boolean;
		activeResizeCorner: ResizeCorner | null;
	}) => void;
	dispatchRuntimeCommand: (command: PetRuntimeCommand) => void | Promise<void>;
}

export function createMountedPetControlSurface({
	elements,
	getActiveAppearance,
	initialPetScale,
	maxPetScale,
	preferencesService,
	windowController,
	applyPetScale,
	syncWindowLayout,
	dispatchRuntimeCommand,
}: CreateMountedPetControlSurfaceOptions): PetControlSurface {
	return createPetControlSurface({
		card: elements.card,
		contextMenu: elements.contextMenu,
		chatAction: elements.chatAction,
		resizeAction: elements.resizeAction,
		settingsAction: elements.settingsAction,
		closeWindowAction: elements.closeWindowAction,
		resizeOverlay: elements.resizeOverlay,
		resizeScaleLabel: elements.resizeScaleLabel,
		saveResizeAction: elements.saveResizeAction,
		cancelResizeAction: elements.cancelResizeAction,
		resizeHandles: elements.resizeHandles,
		settingsPanel: elements.settingsPanel ?? undefined,
		closeSettingsAction: elements.closeSettingsAction ?? undefined,
		resetSettingsAction: elements.resetSettingsAction ?? undefined,
		idleRestDelayInput: elements.idleRestDelayInput ?? undefined,
		idleRestDelayOutput: elements.idleRestDelayOutput ?? undefined,
		restDurationInput: elements.restDurationInput ?? undefined,
		restDurationOutput: elements.restDurationOutput ?? undefined,
		appearancePreviews: elements.appearancePreviews,
		appearanceStatusTexts: elements.appearanceStatusTexts,
		appearanceInputs: elements.appearanceInputs,
		appearanceResetActions: elements.appearanceResetActions,
		initialPetScale,
		resolveAppearancePreviewSources() {
			return createAppearancePreviewSources(getActiveAppearance());
		},
		maxPetScale,
		preferencesService,
		windowController,
		applyPetScale,
		syncWindowLayout,
		openChatWindow() {
			return openPetChatWindow();
		},
		openSettingsWindow() {
			return openPetConsoleWindow();
		},
		dispatchRuntimeCommand,
	});
}
