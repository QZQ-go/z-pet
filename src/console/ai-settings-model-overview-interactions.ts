import { openPetChatWindow } from "../shell/pet-chat-window";
import type { ConsoleAiSettingsStateController, ConsoleAiSettingsPage } from "./ai-settings-state";
import type { PetConsoleToastController } from "./pet-console-toast";
import { createSelectMenuController } from "./select-menu";
import { bindComposingTextInput, restoreTextInputSelection } from "../text-input";

export function mountAiModelOverviewInteractions({ root, signal, syncMarkup, toastController, setAiSettingsPage,
	setAiModelSearchQuery, setAiModelServiceFilter, setAiModelConfigurationFilter }: {
	root: HTMLElement;
	signal: AbortSignal;
	syncMarkup: () => void;
	toastController: PetConsoleToastController;
	setAiSettingsPage: ConsoleAiSettingsStateController["setAiSettingsPage"];
	setAiModelSearchQuery: ConsoleAiSettingsStateController["setAiModelSearchQuery"];
	setAiModelServiceFilter: ConsoleAiSettingsStateController["setAiModelServiceFilter"];
	setAiModelConfigurationFilter: ConsoleAiSettingsStateController["setAiModelConfigurationFilter"];
}): void {
	root.querySelectorAll<HTMLButtonElement>("[data-ai-settings-page-open]").forEach((button) => {
		button.addEventListener("click", () => {
			const page = button.dataset.aiSettingsPageOpen as ConsoleAiSettingsPage;
			if (["models", "connections", "advanced"].includes(page)) {
				setAiSettingsPage(page);
				syncMarkup();
			}
		}, { signal });
	});
	const modelSearch = root.querySelector<HTMLInputElement>("[data-ai-model-search]");
	if (modelSearch) {
		bindComposingTextInput(modelSearch, {
			signal,
			onCommit: (input, selection) => {
				setAiModelSearchQuery(input.value);
				syncMarkup();
				const nextSearch = root.querySelector<HTMLInputElement>("[data-ai-model-search]");
				if (nextSearch) restoreTextInputSelection(nextSearch, selection);
			},
		});
	}
	root.querySelector<HTMLButtonElement>("[data-ai-model-clear-filters]")?.addEventListener("click", () => {
		setAiModelSearchQuery(""); setAiModelServiceFilter(null); setAiModelConfigurationFilter(null);
		syncMarkup();
		root.querySelector<HTMLInputElement>("[data-ai-model-search]")?.focus({ preventScroll: true });
	}, { signal });
	const menus = Array.from(root.querySelectorAll<HTMLElement>("[data-ai-model-filter-menu], [data-ai-model-add-menu]"));
	const controller = createSelectMenuController({ menus, signal, dismissOnOutsidePointerDown: true, dismissOnScroll: true });
	for (const menu of menus) {
		const name = menu.dataset.aiModelFilterMenu;
		const select = name ? root.querySelector<HTMLSelectElement>(`[data-ai-model-filter="${name}"]`)
			: root.querySelector<HTMLSelectElement>("[data-ai-model-add-select]");
		controller.mountSelectMenu({ menu, select });
		select?.addEventListener("change", () => {
			if (name === "service") setAiModelServiceFilter(select.value || null);
			else if (name === "connection") setAiModelConfigurationFilter(select.value || null);
			else {
				const target = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-ai-model-add]")).find((button) => button.dataset.configurationId === select.value);
				target?.click();
				return;
			}
			syncMarkup();
		}, { signal });
	}
	root.querySelectorAll<HTMLButtonElement>('[data-ai-model-action="chat"]').forEach((button) => {
		button.addEventListener("click", () => {
			void openPetChatWindow({ configurationId: button.dataset.configurationId, modelId: button.dataset.modelId }).catch(() => {
				if (signal.aborted) return;
				toastController.show({
					title: "聊天入口未能送达",
					message: "请重新点击模型开始聊天，并确认聊天窗口中的模型。",
				});
			});
		}, { signal });
	});
}

interface AiOverviewUiPosition {
	scrollTop: number;
	focus: { kind: "search" | "filter" | "add" | "action" | "page"; value?: string; configurationId?: string; modelId?: string; start?: number | null; end?: number | null } | null;
}

export function captureAiOverviewUiPosition(root: HTMLElement): AiOverviewUiPosition | null {
	if (!root.querySelector('[data-console-workspace="ai"]')) return null;
	const active = root.ownerDocument.activeElement;
	let focus: AiOverviewUiPosition["focus"] = null;
	if (active instanceof HTMLInputElement && active.hasAttribute("data-ai-model-search")) {
		focus = { kind: "search", start: active.selectionStart, end: active.selectionEnd };
	} else if (active instanceof HTMLElement) {
		const filter = active.closest<HTMLElement>("[data-ai-model-filter-menu]");
		if (filter) focus = { kind: "filter", value: filter.dataset.aiModelFilterMenu };
		else if (active.closest("[data-ai-model-add-menu], [data-ai-model-add]")) focus = { kind: "add" };
		else if (active.dataset.aiModelAction) focus = { kind: "action", value: active.dataset.aiModelAction, configurationId: active.dataset.configurationId, modelId: active.dataset.modelId };
		else if (active.dataset.aiSettingsPageOpen) focus = { kind: "page", value: active.dataset.aiSettingsPageOpen };
	}
	return { scrollTop: root.querySelector<HTMLElement>("[data-console-main-scroll]")?.scrollTop ?? 0, focus };
}

export function restoreAiOverviewUiPosition(root: HTMLElement, position: AiOverviewUiPosition | null): void {
	if (!position || !root.querySelector('[data-console-workspace="ai"]')) return;
	const main = root.querySelector<HTMLElement>("[data-console-main-scroll]");
	if (main) main.scrollTop = position.scrollTop;
	if (!position.focus || root.querySelector('[role="dialog"]')) return;
	const focus = position.focus;
	const candidates = Array.from(root.querySelectorAll<HTMLElement>("[data-ai-model-search], [data-select-menu-trigger], [data-ai-model-add], [data-ai-model-action], [data-ai-settings-page-open]"));
	let target = candidates.find((candidate) => {
		if (focus.kind === "search") return candidate.hasAttribute("data-ai-model-search");
		if (focus.kind === "filter") return candidate.closest<HTMLElement>("[data-ai-model-filter-menu]")?.dataset.aiModelFilterMenu === focus.value;
		if (focus.kind === "add") return !!candidate.closest("[data-ai-model-add-menu]") || (candidate.hasAttribute("data-ai-model-add") && !candidate.hidden);
		if (focus.kind === "page") return candidate.dataset.aiSettingsPageOpen === focus.value;
		return candidate.dataset.aiModelAction === focus.value && candidate.dataset.configurationId === focus.configurationId && candidate.dataset.modelId === focus.modelId;
	});
	if (!target || (target instanceof HTMLButtonElement && target.disabled)) target = root.querySelector<HTMLInputElement>("[data-ai-model-search]") ?? undefined;
	target?.focus({ preventScroll: true });
	if (target instanceof HTMLInputElement && focus.kind === "search" && focus.start != null) target.setSelectionRange(focus.start, focus.end ?? focus.start);
}
