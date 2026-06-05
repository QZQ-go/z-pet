import { mountPetResizeEditorApp } from "../resize-editor/app";

export function mountResizeEditorView(root: HTMLElement): Promise<void> {
	return mountPetResizeEditorApp(root);
}
