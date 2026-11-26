import { openPetChatWindow } from "../shell/pet-chat-window";
import type { ConsoleAiSettingsStateController, ConsoleAiSettingsPage } from "./ai-settings-state";
import type { PetConsoleToastController } from "./pet-console-toast";
import type { AiModelThinkingIntensity, AiSettingsStore } from "../ai/ai-settings-store";
import { createSelectMenuController } from "./select-menu";
import { fitSelectMenuWithinContainer } from "./select-menu-fit";
import { bindComposingTextInput, restoreTextInputSelection } from "../text-input";

export function mountAiModelOverviewInteractions({ root, signal, syncMarkup, toastController, setAiSettingsPage,
	setAiModelSearchQuery, setAiModelServiceFilter, setAiModelConfigurationFilter, aiSettingsStore }: {
	root: HTMLElement;
	signal: AbortSignal;
	aiSettingsStore?: AiSettingsStore;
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
	const closeModelMenus = (restoreFocus = false): void => {
		root.querySelectorAll<HTMLElement>(".pet-ai-model-more").forEach((container) => {
			const trigger = container.querySelector<HTMLButtonElement>("[data-ai-model-more]");
			const menu = container.querySelector<HTMLElement>('[role="menu"]');
			if (menu && !menu.hidden) {
				menu.hidden = true;
				trigger?.setAttribute("aria-expanded", "false");
				if (restoreFocus) trigger?.focus();
			}
		});
	};
	// 模型服务组头的凭据存储说明弹层：与行内更多菜单同一套开合与关闭规则。
	const credentialInfoTrigger = root.querySelector<HTMLButtonElement>("[data-ai-credential-info-trigger]");
	const credentialInfoPopover = root.querySelector<HTMLElement>("[data-ai-credential-info-popover]");
	const closeCredentialInfo = (restoreFocus = false): void => {
		if (!credentialInfoPopover || credentialInfoPopover.hidden) return;
		credentialInfoPopover.hidden = true;
		credentialInfoTrigger?.setAttribute("aria-expanded", "false");
		if (restoreFocus) credentialInfoTrigger?.focus();
	};
	if (credentialInfoTrigger && credentialInfoPopover) {
		credentialInfoTrigger.addEventListener("click", () => {
			const opening = credentialInfoPopover.hidden;
			closeModelMenus();
			credentialInfoPopover.hidden = !opening;
			credentialInfoTrigger.setAttribute("aria-expanded", String(opening));
			if (opening) {
				const anchor = credentialInfoTrigger.getBoundingClientRect();
				const bounds = credentialInfoPopover.getBoundingClientRect();
				credentialInfoPopover.style.position = "fixed";
				credentialInfoPopover.style.left = `${Math.max(8, Math.min(anchor.right - bounds.width, window.innerWidth - bounds.width - 8))}px`;
				credentialInfoPopover.style.top = `${anchor.bottom + bounds.height + 8 <= window.innerHeight ? anchor.bottom + 4 : Math.max(8, anchor.top - bounds.height - 4)}px`;
				credentialInfoPopover.style.right = "auto";
			}
		}, { signal });
	}
	root.querySelectorAll<HTMLButtonElement>("[data-ai-model-more]").forEach((button) => {
		button.addEventListener("keydown", (event) => {
			if (event.key === "ArrowDown" || event.key === "ArrowUp") {
				event.preventDefault();
				if (button.getAttribute("aria-expanded") !== "true") button.click();
			}
		}, { signal });
		button.addEventListener("click", () => {
			const menu = button.parentElement?.querySelector<HTMLElement>('[role="menu"]');
			if (!menu) return;
			const opening = menu.hidden;
			closeModelMenus();
			closeCredentialInfo();
			menu.hidden = !opening;
			button.setAttribute("aria-expanded", String(opening));
			if (opening) {
				const anchor = button.getBoundingClientRect();
				const bounds = menu.getBoundingClientRect();
				menu.style.position = "fixed";
				menu.style.left = `${Math.max(8, Math.min(anchor.right - bounds.width, window.innerWidth - bounds.width - 8))}px`;
				menu.style.top = `${anchor.bottom + bounds.height + 8 <= window.innerHeight ? anchor.bottom + 4 : Math.max(8, anchor.top - bounds.height - 4)}px`;
				menu.style.right = "auto";
				menu.querySelector<HTMLButtonElement>("button")?.focus();
			}
		}, { signal });
	});
	root.addEventListener("keydown", (event) => {
		if (event.key === "Escape" && root.querySelector('[data-ai-model-more][aria-expanded="true"]')) {
			event.preventDefault(); closeModelMenus(true);
		} else if (event.key === "Escape" && credentialInfoPopover && !credentialInfoPopover.hidden) {
			event.preventDefault(); closeCredentialInfo(true);
		}
		if (event.key === "Tab") { closeModelMenus(); closeCredentialInfo(); }
	}, { signal });
	root.ownerDocument.addEventListener("pointerdown", (event) => {
		if (event.target instanceof Element && !event.target.closest(".pet-ai-model-more")) closeModelMenus();
		if (event.target instanceof Element && !event.target.closest("[data-ai-credential-info]")) closeCredentialInfo();
	}, { signal });
	root.querySelector("[data-console-main-scroll]")?.addEventListener("scroll", () => { closeModelMenus(); closeCredentialInfo(); }, { signal });
	const closeServices = (): void => {
		setAiSettingsPage("models"); syncMarkup();
		root.querySelector<HTMLButtonElement>("[data-ai-manage-services]")?.focus();
	};
	root.querySelectorAll<HTMLButtonElement>("[data-ai-services-close]").forEach((button) => button.addEventListener("click", closeServices, { signal }));
	const services = root.querySelector<HTMLElement>('[data-ai-services-dialog] [role="dialog"]');
	if (services) {
		services.querySelector<HTMLButtonElement>("[data-ai-services-close]")?.focus();
		services.addEventListener("keydown", (event) => {
			if (event.key === "Escape") {
				if (services.querySelector('[aria-expanded="true"]')) return;
				event.preventDefault(); closeServices();
			}
			if (event.key === "Tab") {
				const focusable = Array.from(services.querySelectorAll<HTMLElement>('button:not(:disabled), select:not(:disabled), input:not(:disabled), [tabindex="0"]')).filter((element) => !element.hidden && !element.closest("[hidden]"));
				const first = focusable[0], last = focusable[focusable.length - 1];
				if (event.shiftKey && (document.activeElement === first || !services.contains(document.activeElement))) { event.preventDefault(); last?.focus(); }
				else if (!event.shiftKey && (document.activeElement === last || !services.contains(document.activeElement))) { event.preventDefault(); first?.focus(); }
			}
		}, { signal });
	}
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
	const filterMenus = Array.from(root.querySelectorAll<HTMLElement>("[data-ai-model-filter-menu]"));
	const thinkingMenus = Array.from(root.querySelectorAll<HTMLElement>("[data-ai-model-thinking-menu]"));
	const controller = createSelectMenuController({ menus: [...filterMenus, ...thinkingMenus], signal, dismissOnOutsidePointerDown: true, dismissOnScroll: true });
	for (const menu of filterMenus) {
		const name = menu.dataset.aiModelFilterMenu;
		const select = root.querySelector<HTMLSelectElement>(`[data-ai-model-filter="${name}"]`);
		controller.mountSelectMenu({
			menu,
			select,
			// 供应商 / 来源筛选位于主滚动域顶部：不拟合时列表会越出视口底部，而滚动又会收起菜单。
			onBeforeOpen: () => fitSelectMenuWithinContainer(menu, menu.closest<HTMLElement>("[data-console-main-scroll]")),
		});
		select?.addEventListener("change", () => {
			if (name === "service") setAiModelServiceFilter(select.value || null);
			else if (name === "connection") setAiModelConfigurationFilter(select.value || null);
			syncMarkup();
		}, { signal });
	}
	for (const menu of thinkingMenus) {
		const select = menu.parentElement?.querySelector<HTMLSelectElement>("[data-ai-model-thinking-select]") ?? null;
		controller.mountSelectMenu({
			menu,
			select,
			onBeforeOpen: () => fitSelectMenuWithinContainer(menu, menu.closest<HTMLElement>("[data-console-main-scroll]")),
		});
		select?.addEventListener("change", () => {
			const selected = select.value;
			if (!isAiModelThinkingIntensity(selected) || !aiSettingsStore) return;
			const row = menu.closest<HTMLElement>("[data-ai-model-thinking]");
			const configurationId = row?.dataset.configurationId;
			const modelId = row?.dataset.modelId;
			const configuration = configurationId
				? aiSettingsStore.getConfigurations().find((candidate) => candidate.id === configurationId)
				: undefined;
			if (!configuration || !modelId || !configuration.models.some((model) => model.id === modelId && (model.added ?? model.enabled))) return;
			aiSettingsStore.saveConfiguration({
				...configuration,
				models: configuration.models.map((model) => model.id === modelId ? { ...model, thinkingIntensity: selected } : model),
			});
			void Promise.resolve(aiSettingsStore.flush?.()).catch(() => toastController.show({
				title: "思考强度未能保存",
				message: "本机设置写入失败，请检查存储后重试。",
			}));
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

function isAiModelThinkingIntensity(value: string): value is AiModelThinkingIntensity {
	return value === "auto" || value === "off" || value === "light" || value === "high" || value === "max";
}

interface AiOverviewUiPosition {
	scrollTop: number;
	focus: { kind: "search" | "filter" | "thinking" | "add" | "action" | "page"; value?: string; configurationId?: string; modelId?: string; start?: number | null; end?: number | null } | null;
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
		else {
			const thinkingMenu = active.closest<HTMLElement>("[data-ai-model-thinking-menu]");
			const thinkingRow = thinkingMenu?.closest<HTMLElement>("[data-ai-model-thinking]");
			if (thinkingRow?.dataset.configurationId && thinkingRow.dataset.modelId) {
				focus = { kind: "thinking", configurationId: thinkingRow.dataset.configurationId, modelId: thinkingRow.dataset.modelId };
			}
		}
		if (!focus && active.closest("[data-ai-add-model], [data-ai-model-add]")) focus = { kind: "add" };
		else if (!focus && active.dataset.aiModelAction) focus = { kind: "action", value: active.dataset.aiModelAction, configurationId: active.dataset.configurationId, modelId: active.dataset.modelId };
		else if (!focus && active.dataset.aiSettingsPageOpen) focus = { kind: "page", value: active.dataset.aiSettingsPageOpen };
	}
	return { scrollTop: root.querySelector<HTMLElement>("[data-console-main-scroll]")?.scrollTop ?? 0, focus };
}

export function restoreAiOverviewUiPosition(root: HTMLElement, position: AiOverviewUiPosition | null): void {
	if (!position || !root.querySelector('[data-console-workspace="ai"]')) return;
	const main = root.querySelector<HTMLElement>("[data-console-main-scroll]");
	if (main) main.scrollTop = position.scrollTop;
	if (!position.focus || root.querySelector('[role="dialog"]')) return;
	const focus = position.focus;
	const candidates = Array.from(root.querySelectorAll<HTMLElement>("[data-ai-model-search], [data-select-menu-trigger], [data-ai-add-model], [data-ai-model-add], [data-ai-model-action], [data-ai-settings-page-open]"));
	let target = candidates.find((candidate) => {
		if (focus.kind === "search") return candidate.hasAttribute("data-ai-model-search");
		if (focus.kind === "filter") return candidate.closest<HTMLElement>("[data-ai-model-filter-menu]")?.dataset.aiModelFilterMenu === focus.value;
		if (focus.kind === "thinking") {
			const row = candidate.closest<HTMLElement>("[data-ai-model-thinking]");
			return row !== null && row.dataset.configurationId === focus.configurationId && row.dataset.modelId === focus.modelId;
		}
		if (focus.kind === "add") return candidate.hasAttribute("data-ai-add-model") || (candidate.hasAttribute("data-ai-model-add") && !candidate.hidden);
		if (focus.kind === "page") return candidate.dataset.aiSettingsPageOpen === focus.value;
		return candidate.dataset.aiModelAction === focus.value && candidate.dataset.configurationId === focus.configurationId && candidate.dataset.modelId === focus.modelId;
	});
	if (!target || (target instanceof HTMLButtonElement && target.disabled)) target = root.querySelector<HTMLInputElement>("[data-ai-model-search]") ?? undefined;
	target?.focus({ preventScroll: true });
	if (target instanceof HTMLInputElement && focus.kind === "search" && focus.start != null) target.setSelectionRange(focus.start, focus.end ?? focus.start);
}
