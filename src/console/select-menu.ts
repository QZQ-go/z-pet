import { escapeHtml } from "./rendering";

export type SelectMenuOption = {
	value: string;
	label: string;
	// 可选分组标题（对应原生 optgroup label）；同组选项需连续排列，
	// 分组变化时输出一行不可选择的 .pet-ui-select-menu__group-label，
	// 它不参与键盘选中序列；空字符串分组与未分组选项不输出标题行。
	group?: string;
	// 对应原生 option[disabled]：保留在菜单里展示（例如已失效的选中项），
	// 但不参与点击与键盘选中序列。
	disabled?: boolean;
};

export interface SelectMenuController {
	closeSelectMenus: (exceptMenu?: HTMLElement) => void;
	dispose: () => void;
	mountSelectMenu: (options: {
		menu: HTMLElement | null;
		select: HTMLSelectElement | null;
		onBeforeOpen?: () => void;
		onSelect?: (option: HTMLButtonElement) => void;
	}) => void;
}

export function createSelectMenuController({
	menus,
	signal,
	dismissOnOutsidePointerDown = false,
	dismissOnScroll = false,
}: {
	menus: readonly HTMLElement[];
	signal?: AbortSignal;
	dismissOnOutsidePointerDown?: boolean;
	dismissOnScroll?: boolean;
}): SelectMenuController {
	const events = new AbortController();
	const dispose = (): void => {
		closeSelectMenus();
		events.abort();
		signal?.removeEventListener("abort", dispose);
	};
	const closeSelectMenu = (menu: HTMLElement): void => {
		const trigger = menu.querySelector<HTMLButtonElement>("[data-select-menu-trigger], [data-ai-select-menu-trigger]");
		const list = menu.querySelector<HTMLElement>(".pet-ui-select-menu__list");
		const hadOptionFocus = list?.contains(menu.ownerDocument.activeElement);
		trigger?.setAttribute("aria-expanded", "false");
		if (list) {
			list.hidden = true;
		}
		if (hadOptionFocus && trigger?.isConnected && !trigger.disabled && !trigger.closest("[hidden], [inert]")) {
			trigger.focus({ preventScroll: true });
		}
	};

	const closeSelectMenus = (exceptMenu?: HTMLElement): void => {
		menus
			.filter((menu) => menu !== exceptMenu)
			.forEach(closeSelectMenu);
	};
	if (signal?.aborted) {
		events.abort();
	} else {
		signal?.addEventListener("abort", dispose, { once: true });
	}

	const documents = new Set(menus.map((menu) => menu.ownerDocument));
	documents.forEach((document) => {
		if (dismissOnOutsidePointerDown) {
			document.addEventListener("pointerdown", (event) => {
				if (event.target instanceof Node && menus.some((menu) => menu.contains(event.target as Node))) {
					return;
				}
				closeSelectMenus();
			}, { signal: events.signal });
		}
		if (dismissOnScroll) {
			const closeOnScroll = (event: Event): void => {
				// Scrolling a long option list must not dismiss the list itself.
				if (event.target instanceof Element && event.target.closest(".pet-ui-select-menu__list")) {
					return;
				}
				closeSelectMenus();
			};
			document.addEventListener("scroll", closeOnScroll, { capture: true, signal: events.signal });
			document.addEventListener("wheel", closeOnScroll, { passive: true, signal: events.signal });
		}
	});

	const setSelectMenuOpen = (menu: HTMLElement, isOpen: boolean): void => {
		const trigger = menu.querySelector<HTMLButtonElement>(
			"[data-select-menu-trigger], [data-ai-select-menu-trigger]",
		);
		const list = menu.querySelector<HTMLElement>(".pet-ui-select-menu__list");

		if (!trigger || !list) {
			return;
		}

		if (isOpen) {
			closeSelectMenus(menu);
		}

		trigger.setAttribute("aria-expanded", isOpen ? "true" : "false");
		list.hidden = !isOpen;
	};

	const mountSelectMenu: SelectMenuController["mountSelectMenu"] = ({
		menu,
		select,
		onBeforeOpen,
		onSelect,
	}): void => {
		if (!menu || !select || events.signal.aborted) {
			return;
		}

		const trigger = menu.querySelector<HTMLButtonElement>(
			"[data-select-menu-trigger], [data-ai-select-menu-trigger]",
		);
		const options = Array.from(
			menu.querySelectorAll<HTMLButtonElement>(
				"[data-select-menu-option], [data-ai-select-menu-option]",
			),
		);

		if (!trigger) {
			return;
		}
		const sync = (): void => syncSelectMenuFromSelect({ menu, select });
		const focusTrigger = (): void => trigger.focus({ preventScroll: true });
		const focusOption = (option: HTMLButtonElement | undefined): void => {
			if (!option) return;
			option.focus({ preventScroll: true });
			const list = menu.querySelector<HTMLElement>(".pet-ui-select-menu__list");
			if (!list) return;
			const listRect = list.getBoundingClientRect();
			const optionRect = option.getBoundingClientRect();
			if (listRect.height <= 0) return;
			const top = listRect.top + list.clientTop;
			const bottom = listRect.bottom - list.clientTop;
			const offset = optionRect.top < top ? optionRect.top - top
				: optionRect.bottom > bottom ? optionRect.bottom - bottom : 0;
			if (offset) list.scrollTop = Math.max(0, list.scrollTop + offset);
		};
		const open = (focus: "selected" | "first" | "last"): void => {
			sync();
			if (trigger.disabled) return;
			onBeforeOpen?.();
			setSelectMenuOpen(menu, true);
			const enabledOptions = options.filter((option) => !option.disabled);
			const focusedOption = focus === "first" ? enabledOptions[0]
				: focus === "last" ? enabledOptions[enabledOptions.length - 1]
					: enabledOptions.find((option) => option.getAttribute("aria-selected") === "true") ?? enabledOptions[0];
			focusOption(focusedOption);
		};
		const selectOption = (option: HTMLButtonElement): void => {
			const value = option.dataset.selectMenuValue ?? option.dataset.aiSelectMenuValue;
			if (value === undefined || select.disabled || option.disabled) return;

			// Consumers may replace the DOM during change; close and restore focus first.
			closeSelectMenu(menu);
			focusTrigger();
			if (value === select.value) return;
			select.value = value;
			sync();
			select.dispatchEvent(new Event("change", { bubbles: true }));
			onSelect?.(option);
		};
		const dismissForKey = (event: KeyboardEvent): boolean => {
			if (event.key !== "Escape" && event.key !== "Tab") return false;
			if (trigger.getAttribute("aria-expanded") !== "true") return false;
			closeSelectMenu(menu);
			focusTrigger();
			if (event.key === "Escape") {
				event.preventDefault();
				event.stopPropagation();
			}
			return true;
		};
		sync();
		select.addEventListener("change", sync, { signal: events.signal });

		trigger.addEventListener("click", () => {
			if (trigger.getAttribute("aria-expanded") === "true") {
				closeSelectMenu(menu);
				focusTrigger();
			} else {
				open("selected");
			}
		}, { signal: events.signal });
		trigger.addEventListener("keydown", (event) => {
			if (dismissForKey(event)) return;
			if (!["ArrowDown", "ArrowUp", "Home", "End", "Enter", " "].includes(event.key)) {
				return;
			}

			event.preventDefault();
			event.stopPropagation();
			open(event.key === "Home" ? "first" : event.key === "End" ? "last" : "selected");
		}, { signal: events.signal });

		options.forEach((option) => {
			option.addEventListener("click", () => selectOption(option), { signal: events.signal });
			option.addEventListener("keydown", (event) => {
				if (dismissForKey(event)) return;
				if (event.key === "Enter" || event.key === " ") {
					event.preventDefault();
					event.stopPropagation();
					selectOption(option);
					return;
				}
				const enabledOptions = options.filter((candidate) => !candidate.disabled);
				const index = enabledOptions.indexOf(option);
				const next = event.key === "Home" ? 0 : event.key === "End" ? enabledOptions.length - 1
					: event.key === "ArrowDown" ? (index + 1) % enabledOptions.length
						: event.key === "ArrowUp" ? (index + enabledOptions.length - 1) % enabledOptions.length : -1;
				if (next >= 0) {
					event.preventDefault();
					event.stopPropagation();
					focusOption(enabledOptions[next]);
				}
			}, { signal: events.signal });
		});
	};

	return {
		closeSelectMenus,
		mountSelectMenu,
		dispose,
	};
}

export function syncSelectMenuFromSelect({
	menu,
	select,
}: {
	menu: HTMLElement | null;
	select: HTMLSelectElement | null;
}): void {
	if (!menu || !select) {
		return;
	}

	const selectedValue = select.value;
	const selectedOption = Array.from(select.options).find(
		(option) => option.value === selectedValue,
	);
	const triggerLabel = menu.querySelector<HTMLElement>(".pet-ui-select-menu__trigger span");
	const trigger = menu.querySelector<HTMLButtonElement>("[data-select-menu-trigger], [data-ai-select-menu-trigger]");
	if (trigger) {
		trigger.disabled = select.disabled;
		if (menu.dataset.selectMenuAriaLabel !== undefined) {
			trigger.setAttribute("aria-label", `${menu.dataset.selectMenuAriaLabel}: ${selectedOption?.textContent?.trim() ?? ""}`);
		}
		if (select.disabled) {
			trigger.setAttribute("aria-expanded", "false");
			const list = menu.querySelector<HTMLElement>(".pet-ui-select-menu__list");
			if (list) list.hidden = true;
		}
	}

	if (triggerLabel) {
		triggerLabel.textContent = selectedOption?.textContent?.trim() ?? "";
	}

	menu
		.querySelectorAll<HTMLButtonElement>("[data-select-menu-option], [data-ai-select-menu-option]")
		.forEach((option) => {
			const value = option.dataset.selectMenuValue ?? option.dataset.aiSelectMenuValue;
			option.setAttribute("aria-selected", value === selectedValue ? "true" : "false");
		});
}

export function renderSelectMenu({
	options,
	currentValue,
	ariaLabel,
	menuAttribute,
	className = "",
	disabled = false,
	ariaDescribedby,
	id,
}: {
	options: readonly SelectMenuOption[];
	currentValue: string;
	ariaLabel: string;
	menuAttribute: string;
	className?: string;
	disabled?: boolean;
	ariaDescribedby?: string;
	id?: string;
}): string {
	const currentOption =
		options.find((option) => option.value === currentValue) ?? options[0];
	let previousGroup: string | undefined;
	const optionMarkup = options
		.map((option) => {
			const groupLabel = option.group && option.group !== previousGroup
				? `<div class="pet-ui-select-menu__group-label" aria-hidden="true">${escapeHtml(option.group)}</div>`
				: "";
			previousGroup = option.group;
			const escapedValue = escapeHtml(option.value);
			return `${groupLabel}
				<button class="pet-ui-select-menu__option" type="button" role="option" aria-selected="${option.value === currentOption?.value ? "true" : "false"}" data-select-menu-option data-select-menu-value="${escapedValue}"${option.disabled ? " disabled" : ""}>
					<span>${escapeHtml(option.label)}</span>
				</button>
			`;
		})
		.join("");
	const classes = ["pet-ui-select-menu", "pet-ui-select-menu--compact", className]
		.filter(Boolean)
		.join(" ");

	return `
		<div class="${classes}" ${menuAttribute} data-select-menu-aria-label="${escapeHtml(ariaLabel)}">
			<button class="pet-ui-select-menu__trigger" type="button" aria-haspopup="listbox" aria-expanded="false" aria-label="${escapeHtml(`${ariaLabel}: ${currentOption?.label ?? ""}`)}"${id ? ` id="${escapeHtml(id)}"` : ""}${ariaDescribedby ? ` aria-describedby="${escapeHtml(ariaDescribedby)}"` : ""}${disabled ? " disabled" : ""} data-select-menu-trigger>
				<span>${escapeHtml(currentOption?.label ?? "")}</span>
			</button>
			<div class="pet-ui-select-menu__list" role="listbox" aria-label="${escapeHtml(ariaLabel)}" hidden>
				${optionMarkup}
			</div>
		</div>
	`;
}
