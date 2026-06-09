import { isWindowsTauriRuntime } from "./runtime-environment";

export type PetResizeStrategy =
	| "main-window-corner-handles"
	| "windows-resize-editor";

export function resolvePetResizeStrategy(): PetResizeStrategy {
	return isWindowsTauriRuntime()
		? "windows-resize-editor"
		: "main-window-corner-handles";
}

