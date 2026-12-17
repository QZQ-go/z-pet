import { invoke } from "@tauri-apps/api/core";
import type { LogicalPointValue, LogicalSizeValue } from "./pet-window";

export interface PetOverlayWorkArea {
	sessionId: number;
	monitorName: string | null;
	monitorPosition: { x: number; y: number };
	origin: LogicalPointValue;
	size: LogicalSizeValue;
	scaleFactor: number;
}

export interface PetOverlayPlacement {
	monitorName: string | null;
	monitorPosition: { x: number; y: number };
	anchor: LogicalPointValue;
}

export function getPetOverlayWorkArea(sessionId: number): Promise<PetOverlayWorkArea> {
	return invoke("get_pet_overlay_work_area", { sessionId });
}

export function syncPetOverlayWorkArea(
	sessionId: number,
	followCursor: boolean,
): Promise<PetOverlayWorkArea> {
	return invoke("sync_pet_overlay_work_area", { sessionId, followCursor });
}

export function readPetOverlayPlacement(
	sessionId: number,
): Promise<PetOverlayPlacement | null> {
	return invoke("read_pet_overlay_placement", { sessionId });
}

export function writePetOverlayPlacement(
	sessionId: number,
	monitorName: string | null,
	monitorPosition: { x: number; y: number },
	anchor: LogicalPointValue,
): Promise<void> {
	return invoke("write_pet_overlay_placement", {
		sessionId,
		monitorName,
		monitorPosition,
		anchor,
	});
}

export function renewPetOverlayInputLease(
	sessionId: number,
	interactive: boolean,
): Promise<void> {
	return invoke("renew_pet_overlay_input_lease", { sessionId, interactive });
}
