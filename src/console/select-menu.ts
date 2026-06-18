import { escapeHtml } from "./rendering";

export interface SelectMenuController {
	closeSelectMenus: (exceptMenu?: HTMLElement) => void;
	mountSelectMenu: (options: {
		menu: HTMLElement | null;
		select: HTMLSelectElement | null;
		onBeforeOpen?: () => void;
		onSelect?: (option: HTMLButtonElement) => void;
	}) => void;
}

export function createSelectMenuController({
	menus,
}: {
	menus: readonly HTMLElement[];
}): SelectMenuController {
	const closeSelectMenu = (menu: HTMLElement): void => {
		menu.querySelector<HTMLButtonElement>("[data-select-menu-trigger], [data-ai-select-menu-trigger]")
			?.setAttribute("aria-expanded", "false");
		const list = menu.querySelector<HTMLElement>(".pet-ui-select-menu__list");
		if (list) {
			list.hidden = true;
		}
	};

	const closeSelectMenus = (exceptMenu?: HTMLElement): void => {
		menus
			.filter((menu) => menu !== exceptMenu)
			.forEach(closeSelectMenu);
	};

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
		if (!menu || !select) {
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

		trigger.addEventListener("click", () => {
			const nextOpen = trigger.getAttribute("aria-expanded") !== "true";

			if (nextOpen) {
				onBeforeOpen?.();
			}

			setSelectMenuOpen(menu, nextOpen);
		});
		trigger.addEventListener("keydown", (event) => {
			if (event.key !== "ArrowDown" && event.key !== "Enter" && event.key !== " ") {
				return;
			}

			event.preventDefault();
			onBeforeOpen?.();
			setSelectMenuOpen(menu, true);
			options.find((option) => option.getAttribute("aria-selected") === "true")
				?.focus();
		});

		options.forEach((option) => {
			option.addEventListener("click", () => {
				const value = option.dataset.selectMenuValue ?? option.dataset.aiSelectMenuValue;

				if (!value) {
					return;
				}

				select.value = value;
				select.dispatchEvent(new Event("change", { bubbles: true }));
				onSelect?.(option);
				closeSelectMenu(menu);
			});
			option.addEventListener("keydown", (event) => {
				if (event.key === "Escape") {
					event.preventDefault();
					closeSelectMenu(menu);
					trigger.focus();
				}
			});
		});
	};

	return {
		closeSelectMenus,
		mountSelectMenu,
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
}: {
	options: readonly { value: string; label: string }[];
	currentValue: string;
	ariaLabel: string;
	menuAttribute: string;
	className?: string;
}): string {
	const currentOption =
		options.find((option) => option.value === currentValue) ?? options[0];
	const optionMarkup = options
		.map((option) => {
			const escapedValue = escapeHtml(option.value);
			return `
				<button class="pet-ui-select-menu__option" type="button" role="option" aria-selected="${option.value === currentOption?.value ? "true" : "false"}" data-select-menu-option data-select-menu-value="${escapedValue}">
					<span>${escapeHtml(option.label)}</span>
				</button>
			`;
		})
		.join("");
	const classes = ["pet-ui-select-menu", "pet-ui-select-menu--compact", className]
		.filter(Boolean)
		.join(" ");

	return `
		<div class="${classes}" ${menuAttribute}>
			<button class="pet-ui-select-menu__trigger" type="button" aria-haspopup="listbox" aria-expanded="false" data-select-menu-trigger>
				<span>${escapeHtml(currentOption?.label ?? "")}</span>
			</button>
			<div class="pet-ui-select-menu__list" role="listbox" aria-label="${escapeHtml(ariaLabel)}" hidden>
				${optionMarkup}
			</div>
		</div>
	`;
}
