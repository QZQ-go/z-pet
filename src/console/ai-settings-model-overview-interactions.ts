import type { ConsoleAiSettingsStateController, ConsoleAiSettingsPage } from "./ai-settings-state";
import type { PetConsoleToastController } from "./pet-console-toast";
import type { AiModelThinkingIntensity, AiSettingsStore } from "../ai/ai-settings-store";
import { getAiModelReasoningToggleOptions, getAiModelThinkingBudgetRange, isAiModelReasoningIntensitySupported, isAiThinkingBudgetInRange } from "../ai/ai-model-reasoning-capabilities";
import { getAiConnectionApiFormat } from "../ai/ai-connection-diagnostic";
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

	const modelList = root.querySelector<HTMLElement>("[data-ai-model-list][data-sorting-enabled='true']");
	if (modelList && aiSettingsStore) {
		let draggedKey: string | null = null;
		const announceAndFocus = (selection: { configurationId: string; modelId: string }, position: number, total: number): void => {
			const selectedRow = Array.from(modelList.querySelectorAll<HTMLElement>("[data-ai-model-row]")).find((row) =>
				row.dataset.configurationId === selection.configurationId && row.dataset.modelId === selection.modelId);
			const modelName = selectedRow?.querySelector("strong")?.textContent?.trim() || selection.modelId;
			syncMarkup();
			const announcement = root.querySelector<HTMLElement>("[data-ai-model-reorder-announcement]");
			if (announcement) announcement.textContent = `${modelName} 已移动到第 ${position} 项，共 ${total} 项。`;
			const handle = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-ai-model-reorder-handle]")).find((candidate) =>
				candidate.dataset.configurationId === selection.configurationId && candidate.dataset.modelId === selection.modelId);
			handle?.focus({ preventScroll: true });
		};
		const move = (sourceIndex: number, targetIndex: number): void => {
			const order = aiSettingsStore.getModelPoolOrder();
			if (sourceIndex < 0 || targetIndex < 0 || sourceIndex >= order.length || targetIndex >= order.length || sourceIndex === targetIndex) return;
			const next = [...order];
			const [selection] = next.splice(sourceIndex, 1);
			next.splice(targetIndex, 0, selection);
			aiSettingsStore.setModelPoolOrder(next);
			const total = next.length;
			void Promise.resolve(aiSettingsStore.flush?.()).then(() => {
				announceAndFocus(selection, targetIndex + 1, total);
			}).catch(async () => {
				let refreshed = false;
				try {
					await aiSettingsStore.refresh?.();
					refreshed = true;
				} catch {
					// Keep the current in-memory order when canonical settings cannot be reloaded.
				}
				if (refreshed) syncMarkup();
				toastController.show({ title: "模型顺序未能保存", message: "本机 AI 设置写入失败，请检查存储后重试。" });
			});
		};
		const rowIndex = (row: HTMLElement): number => {
			const selection = aiSettingsStore.getModelPoolOrder();
			return selection.findIndex((item) => item.configurationId === row.dataset.configurationId && item.modelId === row.dataset.modelId);
		};
		modelList.addEventListener("keydown", (event) => {
			const handle = event.target instanceof HTMLElement ? event.target.closest<HTMLButtonElement>("[data-ai-model-reorder-handle]") : null;
			if (!handle) return;
			if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
			event.preventDefault();
			const row = handle.closest<HTMLElement>("[data-ai-model-row]");
			if (!row) return;
			const source = rowIndex(row);
			move(source, source + (event.key === "ArrowUp" ? -1 : 1));
		}, { signal });
		modelList.addEventListener("dragstart", (event) => {
			const target = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-ai-model-reorder-handle]") : null;
			if (!target || !event.dataTransfer) {
				event.preventDefault();
				return;
			}
			const row = target.closest<HTMLElement>("[data-ai-model-row]");
			if (!row) { event.preventDefault(); return; }
			draggedKey = JSON.stringify([row.dataset.configurationId, row.dataset.modelId]);
			event.dataTransfer.effectAllowed = "move";
			event.dataTransfer.setData("text/plain", draggedKey);
			row.classList.add("is-reordering");
		}, { signal });
		modelList.addEventListener("dragover", (event) => {
			const row = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-ai-model-row]") : null;
			if (!draggedKey || !row || !event.dataTransfer) return;
			event.preventDefault();
			event.dataTransfer.dropEffect = "move";
		}, { signal });
		modelList.addEventListener("drop", (event) => {
			const row = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-ai-model-row]") : null;
			if (!draggedKey || !row) return;
			event.preventDefault();
			const [configurationId, modelId] = JSON.parse(draggedKey) as [string, string];
			const order = aiSettingsStore.getModelPoolOrder();
			const source = order.findIndex((item) => item.configurationId === configurationId && item.modelId === modelId);
			const targetRow = rowIndex(row);
			if (source < 0 || targetRow < 0 || source === targetRow) return;
			const bounds = row.getBoundingClientRect();
			const afterTarget = event.clientY > bounds.top + bounds.height / 2;
			let insertionIndex = targetRow + (afterTarget ? 1 : 0);
			if (source < insertionIndex) insertionIndex -= 1;
			move(source, insertionIndex);
		}, { signal });
		modelList.addEventListener("dragend", () => {
			draggedKey = null;
			modelList.querySelectorAll(".is-reordering").forEach((row) => row.classList.remove("is-reordering"));
		}, { signal });
	}
	// 模型服务组头的凭据存储说明弹层：开合、Escape / Tab 关闭、外点与滚动收起。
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
	root.addEventListener("keydown", (event) => {
		if (event.key === "Escape" && credentialInfoPopover && !credentialInfoPopover.hidden) {
			event.preventDefault(); closeCredentialInfo(true);
		}
		if (event.key === "Tab") closeCredentialInfo();
	}, { signal });
	root.ownerDocument.addEventListener("pointerdown", (event) => {
		if (event.target instanceof Element && !event.target.closest("[data-ai-credential-info]")) closeCredentialInfo();
	}, { signal });
	root.querySelector("[data-console-main-scroll]")?.addEventListener("scroll", () => closeCredentialInfo(), { signal });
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
			// 服务商 / 来源筛选位于主滚动域顶部：不拟合时列表会越出视口底部，而滚动又会收起菜单。
			onBeforeOpen: () => fitSelectMenuWithinContainer(menu, menu.closest<HTMLElement>("[data-console-main-scroll]")),
		});
		select?.addEventListener("change", () => {
			if (name === "service") setAiModelServiceFilter(select.value || null);
			else if (name === "connection") setAiModelConfigurationFilter(select.value || null);
			syncMarkup();
		}, { signal });
	}
	function reasoningTarget(element: HTMLElement) {
		const row = element.closest<HTMLElement>("[data-ai-model-thinking]");
		const configuration = aiSettingsStore?.getConfigurations().find((candidate) => candidate.id === row?.dataset.configurationId);
		const model = configuration?.models.find((candidate) => candidate.id === row?.dataset.modelId && (candidate.added ?? candidate.enabled));
		if (!configuration || !model) return undefined;
		return {
			configuration, model,
			route: {
				providerId: configuration.providerId,
				servicePresetId: configuration.servicePresetId,
				modelId: model.id,
				apiFormat: getAiConnectionApiFormat(configuration.providerId, model.id, configuration.apiFormat, model),
				baseURL: configuration.baseURL,
				model,
			},
		};
	}

	function saveReasoning(target: NonNullable<ReturnType<typeof reasoningTarget>>, choice: Partial<typeof target.model>) {
		const { configuration, model } = target;
		aiSettingsStore?.saveConfiguration({
			...configuration,
			models: configuration.models.map((candidate) => candidate.id === model.id ? { ...candidate, ...choice } : candidate),
		});
		void Promise.resolve(aiSettingsStore?.flush?.()).catch(async (error) => {
			let refreshed = false;
			try {
				await aiSettingsStore?.refresh?.();
				refreshed = true;
			} catch {
				// Keep the in-memory value visible when the canonical store is also unreadable.
			}
			if (refreshed) syncMarkup();
			toastController.show({ title: "思考设置未能保存", message: reasoningSaveFailureMessage(error) });
		});
	}

	for (const menu of thinkingMenus) {
		const select = menu.parentElement?.querySelector<HTMLSelectElement>("[data-ai-model-thinking-select]") ?? null;
		controller.mountSelectMenu({
			menu, select,
			onBeforeOpen: () => fitSelectMenuWithinContainer(menu, menu.closest<HTMLElement>("[data-console-main-scroll]")),
		});
		select?.addEventListener("change", () => {
			const target = reasoningTarget(menu);
			if (!target) return;
			const value = select.value;
			if (select.dataset.aiModelThinkingSelect === "toggle") {
				if ((value === "auto" || value === "on" || value === "off")
					&& getAiModelReasoningToggleOptions(target.route).some((option) => option.value === value)) {
					saveReasoning(target, { thinkingToggle: value === "auto" ? undefined : value });
				}
			} else if (isAiModelThinkingIntensity(value) && isAiModelReasoningIntensitySupported(target.route, value)) {
				saveReasoning(target, { thinkingIntensity: value });
			}
		}, { signal });
	}

	root.querySelectorAll<HTMLInputElement>("[data-ai-model-budget]").forEach((input) => {
		input.addEventListener("change", () => {
			const target = reasoningTarget(input);
			if (!target) return;
			const range = getAiModelThinkingBudgetRange(target.route);
			const value = input.value === "" ? undefined : Number(input.value);
			if (!range || input.validity.badInput || (value !== undefined && !isAiThinkingBudgetInRange(value, range))) {
				input.setCustomValidity("请输入当前模型支持范围内的整数预算。");
				input.reportValidity();
				return;
			}
			input.setCustomValidity("");
			saveReasoning(target, { thinkingBudgetTokens: value });
		}, { signal });
	});
}

function isAiModelThinkingIntensity(value: string): value is AiModelThinkingIntensity {
	return value === "auto" || value === "off" || value === "light" || value === "minimal"
		|| value === "medium" || value === "high" || value === "xhigh" || value === "max";
}

function reasoningSaveFailureMessage(error: unknown): string {
	const code = typeof error === "string" ? error : error instanceof Error ? error.message : "";
	if (code === "settings-too-large") {
		return "本机 AI 设置文件超过支持大小限制，原有设置已保留。";
	}
	if (code === "settings-write-conflict") {
		return "另一窗口刚保存了新设置，已重新载入；请再试一次。";
	}
	if (code.startsWith("settings-read-") || code === "settings-file-missing") {
		return "本机设置文件无法安全读取，未覆盖原文件。请检查文件后重试。";
	}
	const failure = code.match(/^settings-write-(directory|read|temporary-create|temporary-write|file-sync|commit)-(permission-denied|storage-full|read-only|not-found|already-exists|io-error)$/);
	if (!failure) return "本机设置未能写入，原有设置已保留。请检查存储后重试。";

	const stages: Record<string, string> = {
		directory: "准备设置目录",
		read: "检查当前设置",
		"temporary-create": "创建临时文件",
		"temporary-write": "写入临时文件",
		"file-sync": "同步临时文件",
		commit: "提交设置文件",
	};
	const reasons: Record<string, string> = {
		"permission-denied": "权限不足",
		"storage-full": "磁盘空间不足",
		"read-only": "文件系统只读",
		"not-found": "目标目录不存在",
		"already-exists": "临时文件冲突",
		"io-error": "系统 I/O 错误",
	};
	const stage = stages[failure[1]];
	const reason = reasons[failure[2]];
	return `${stage}失败（${reason}），原有设置已保留。`;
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
			const thinkingMenu = active.closest<HTMLElement>("[data-ai-model-thinking-menu], [data-ai-model-budget]");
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
	const candidates = Array.from(root.querySelectorAll<HTMLElement>("[data-ai-model-search], [data-select-menu-trigger], [data-ai-model-budget], [data-ai-add-model], [data-ai-model-add], [data-ai-model-action], [data-ai-settings-page-open]"));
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
