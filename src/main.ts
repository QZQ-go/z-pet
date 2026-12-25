import "./styles.css";
import {
	installRendererDiagnostics,
	resolveDiagnosticSurfaceFromView,
	warmNativeRuntimeContext,
} from "./diagnostics/local-diagnostics";
import { resolvePlatformOs } from "./pet-app/runtime-environment";
import { installExternalFileDropGuard } from "./shell/external-file-drop-guard";
import { mountWindowsWindowChrome } from "./shell/windows-window-chrome";

const app = document.querySelector<HTMLDivElement>("#app");

if (!app) {
	throw new Error("App root #app was not found");
}

app.dataset.os = resolvePlatformOs();

type ViewBootstrap = (root: HTMLElement) => Promise<void> | void;

async function loadViewBootstrap(view: string | null): Promise<ViewBootstrap> {
	if (view === "playground") {
		const { mountPlaygroundView } = await import("./bootstrap/playground-view");

		return mountPlaygroundView;
	}

	if (view === "gallery-preview") {
		const { mountGalleryPreviewView } =
			await import("./bootstrap/gallery-preview-view");

		return mountGalleryPreviewView;
	}

	if (view === "chat") {
		const { mountChatView } = await import("./bootstrap/chat-view");

		return mountChatView;
	}

	if (view === "quick-input") {
		const { mountQuickInputView } = await import("./bootstrap/quick-input-view");

		return (root) => {
			void mountQuickInputView(root);
		};
	}

	if (view === "assistant-space") {
		const { mountAssistantSpaceView } = await import("./bootstrap/assistant-space-view");
		return mountAssistantSpaceView;
	}

	if (view === "story") {
		const { mountStoryView } = await import("./bootstrap/story-view");
		return mountStoryView;
	}

	if (view === "chat-transport-smoke") {
		const { mountChatTransportSmokeView } =
			await import("./bootstrap/chat-transport-smoke-view");

		return mountChatTransportSmokeView;
	}

	if (view === "e2e-preferences") {
		const { mountE2ePreferencesView } = await import(
			"./bootstrap/e2e-preferences-view"
		);

		return (root) => {
			void mountE2ePreferencesView(root);
		};
	}

	if (view === "e2e-ai-persistence") {
		const { mountE2eAiPersistenceView } = await import(
			"./bootstrap/e2e-ai-persistence-view"
		);

		return (root) => {
			void mountE2eAiPersistenceView(root);
		};
	}

	if (view === "lab") {
		const { mountLabView } = await import("./bootstrap/lab-view");

		return mountLabView;
	}

	if (view === "console") {
		const { mountConsoleView } = await import("./bootstrap/console-view");

		return mountConsoleView;
	}

	if (view === "console-smoke") {
		const { mountConsoleSmokeView } = await import(
			"./bootstrap/console-smoke-view"
		);

		return (root) => { mountConsoleSmokeView(root); };
	}

	if (view === "pet-resize-editor") {
		const { mountResizeEditorView } = await import("./bootstrap/resize-editor-view");

		return mountResizeEditorView;
	}

	const { mountMainPetView } = await import("./bootstrap/main-pet-view");

	return mountMainPetView;
}

void (async () => {
	const view = new URL(window.location.href).searchParams.get("view");
	if (import.meta.env.DEV && new URL(window.location.href).searchParams.get("windowChrome") === "windows") {
		app.dataset.os = "windows";
	}
	mountWindowsWindowChrome({ root: app, view: view === "console-smoke" ? "console" : view });
	// 宿主关闭了 Tauri 原生 drag-drop handler 让页内 HTML5 拖放可用；外部文件拖入改在这里兜底。
	installExternalFileDropGuard();
	installRendererDiagnostics({
		surface: resolveDiagnosticSurfaceFromView(view),
	});
	// Warm the host runtime context in the background: events recorded before
	// it resolves legitimately miss the run id (ZP-2026-0162 §4.2).
	void warmNativeRuntimeContext();
	const mountView = await loadViewBootstrap(view);

	await mountView(app);
})();
