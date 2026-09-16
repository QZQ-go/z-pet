import type { PetConsoleSection } from "./panels";

const LAYOUT_STORAGE_KEY = "z-pet:console-layout:v1";
const OVERLAY_MAX_WIDTH = 959;

export interface ConsoleWindowShellSnapshot {
	sidebarCollapsed: boolean;
	sidebarOverlay: boolean;
}

function isAuthoringSection(section: PetConsoleSection): boolean {
	return ["blueprint", "assets", "action-editor", "action-create"].includes(section);
}

export function renderConsoleWindowToolbar(
	section: PetConsoleSection,
	state: ConsoleWindowShellSnapshot,
): string {
	const toggleLabel = state.sidebarCollapsed ? "展开导航栏" : "折叠导航栏";
	return `
		<div class="pet-console-window-toolbar" data-console-window-toolbar data-tauri-drag-region="false" role="group" aria-label="窗口导航">
			<button class="pet-ui-icon-button pet-console-window-toolbar__toggle" type="button" data-console-sidebar-toggle data-tauri-drag-region="false" aria-controls="pet-console-sidebar" aria-expanded="${!state.sidebarCollapsed}" aria-label="${toggleLabel}" title="${toggleLabel}">
				<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3.5" y="4" width="13" height="12" rx="2.4"/><path d="M8 4.5v11"/></svg>
			</button>
		</div>
		${section === "blueprint" ? '<div class="pet-console-blueprint-titlebar"><span class="pet-console-window-title" aria-hidden="true">交互蓝图</span><div class="pet-console-blueprint-toolbar" data-console-blueprint-toolbar data-tauri-drag-region="false"></div></div>' : ""}
	`.trim();
}

/** Window-local navigation and layout; never changes or remounts the workspace. */
export function createConsoleWindowShell({
	root,
	storage,
	initialSection,
}: {
	root: HTMLElement;
	storage: Pick<Storage, "getItem" | "setItem">;
	initialSection: PetConsoleSection;
}) {
	let normalCollapsed = false;
	let authoringCollapsed = true;
	try {
		const saved = JSON.parse(storage.getItem(LAYOUT_STORAGE_KEY) ?? "null");
		if (typeof saved?.normalCollapsed === "boolean") normalCollapsed = saved.normalCollapsed;
	} catch { /* Layout preferences must not block opening the console. */ }
	let section = initialSection;
	let overlay = window.innerWidth <= OVERLAY_MAX_WIDTH;
	let overlayOpen = false;
	let renderedCollapsed: boolean | undefined;

	function getSnapshot(): ConsoleWindowShellSnapshot {
		return {
			sidebarCollapsed: overlay ? !overlayOpen : isAuthoringSection(section) ? authoringCollapsed : normalCollapsed,
			sidebarOverlay: overlay,
		};
	}

	function sync(): void {
		const state = getSnapshot();
		const shell = root.querySelector<HTMLElement>(".pet-console-shell");
		const sidebar = root.querySelector<HTMLElement>("#pet-console-sidebar");
		const main = root.querySelector<HTMLElement>("[data-console-main-scroll]");
		const toggle = root.querySelector<HTMLButtonElement>("[data-console-sidebar-toggle]");
		if (state.sidebarCollapsed && sidebar?.contains(document.activeElement)) toggle?.focus();
		shell?.setAttribute("data-console-sidebar-collapsed", String(state.sidebarCollapsed));
		shell?.setAttribute("data-console-sidebar-overlay", String(overlay));
		sidebar?.setAttribute("aria-hidden", String(state.sidebarCollapsed));
		sidebar?.toggleAttribute("inert", state.sidebarCollapsed);
		main?.toggleAttribute("inert", overlay && overlayOpen);
		root.querySelector<HTMLElement>("[data-console-blueprint-toolbar]")?.toggleAttribute("inert", overlay && overlayOpen);
		if (overlay && overlayOpen) main?.setAttribute("aria-hidden", "true");
		else main?.removeAttribute("aria-hidden");
		toggle?.setAttribute("aria-expanded", String(!state.sidebarCollapsed));
		const label = state.sidebarCollapsed ? "展开导航栏" : "折叠导航栏";
		toggle?.setAttribute("aria-label", label);
		toggle?.setAttribute("title", label);
		renderedCollapsed = state.sidebarCollapsed;
	}

	function dismissOverlay(): void {
		overlayOpen = false;
		sync();
		root.querySelector<HTMLButtonElement>("[data-console-sidebar-toggle]")?.focus();
	}

	function handleClick(event: MouseEvent): void {
		if (!(event.target instanceof Element)) return;
		if (event.target.closest("[data-console-sidebar-dismiss]")) {
			dismissOverlay();
			return;
		}
		if (overlay && overlayOpen && event.target.closest("#pet-console-sidebar [data-console-target]")) {
			dismissOverlay();
			return;
		}
		if (!event.target.closest("[data-console-sidebar-toggle]")) return;
		if (overlay) {
			overlayOpen = !overlayOpen;
		} else {
			if (isAuthoringSection(section)) {
				authoringCollapsed = !authoringCollapsed;
			} else {
				normalCollapsed = !normalCollapsed;
				try {
					storage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify({ normalCollapsed }));
				} catch { /* Keep the choice for this window if storage is unavailable. */ }
			}
		}
		sync();
		if (overlay && overlayOpen) {
			root.querySelector<HTMLElement>('#pet-console-sidebar [aria-current="page"]')?.focus();
		}
	}

	function handleKeydown(event: KeyboardEvent): void {
		if (!overlay || !overlayOpen) return;
		if (event.key === "Escape") {
			event.preventDefault();
			event.stopPropagation();
			dismissOverlay();
		} else if (event.key === "Tab") {
			const items = Array.from(root.querySelectorAll<HTMLElement>("[data-console-sidebar-toggle], #pet-console-sidebar button:not(:disabled)"));
			const first = items[0];
			const last = items[items.length - 1];
			if (event.shiftKey && document.activeElement === first) {
				event.preventDefault(); last?.focus();
			} else if (!event.shiftKey && document.activeElement === last) {
				event.preventDefault(); first?.focus();
			}
		}
	}

	function handleResize(): void {
		const nextOverlay = window.innerWidth <= OVERLAY_MAX_WIDTH;
		if (overlay === nextOverlay) return;
		overlay = nextOverlay;
		overlayOpen = false;
		sync();
	}

	root.addEventListener("click", handleClick);
	root.addEventListener("keydown", handleKeydown);
	window.addEventListener("resize", handleResize);
	return {
		getSnapshot,
		setSection(nextSection: PetConsoleSection) {
			if (nextSection === section) return;
			// Each new authoring visit starts with the canvas fully available.
			// Internal editors share only the current visit's manual choice.
			if (!isAuthoringSection(section) && isAuthoringSection(nextSection)) authoringCollapsed = true;
			section = nextSection;
			overlayOpen = false;
		},
		syncAfterRender() {
			const shell = root.querySelector<HTMLElement>(".pet-console-shell");
			if (shell && !overlay && renderedCollapsed !== undefined && renderedCollapsed !== getSnapshot().sidebarCollapsed) {
				shell.setAttribute("data-console-sidebar-collapsed", String(renderedCollapsed));
				// Establish the previous width before animating a route-driven fold.
				void shell.getBoundingClientRect();
			}
			sync();
		},
		destroy() {
			root.removeEventListener("click", handleClick);
			root.removeEventListener("keydown", handleKeydown);
			window.removeEventListener("resize", handleResize);
		},
	};
}
