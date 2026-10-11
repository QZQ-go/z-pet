import { mountPetResizeEditorApp } from "../resize-editor/app";
import { mountPetTheme } from "../pet-theme";
import { bootstrapPetPreferences } from "../state/pet-preferences-bootstrap";

export async function mountResizeEditorView(root: HTMLElement): Promise<void> {
	// ZP-2026-0097.4：theme-only bootstrap（不动领域状态/提交权限）；失败保持默认浅色。
	let disposeThemeSession: (() => void) | undefined;
	try {
		const bootstrap = await bootstrapPetPreferences();
		if (bootstrap.status === "ready") {
			const { service } = bootstrap;
			const unmountPetTheme = mountPetTheme(service);
			disposeThemeSession = () => {
				unmountPetTheme();
				service.unmount();
			};
		}
	} catch {
		// canonical 读取失败维持默认主题，不阻断 resize editor。
	}

	if (disposeThemeSession) {
		window.addEventListener("beforeunload", disposeThemeSession, { once: true });
	}

	await mountPetResizeEditorApp(root);
}
