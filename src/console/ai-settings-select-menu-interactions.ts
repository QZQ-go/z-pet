export interface AiSettingsSelectMenuController {
	closeSelectMenus: (exceptMenu?: HTMLElement) => void;
	mountSelectMenu: (options: {
		menu: HTMLElement | null;
		select: HTMLSelectElement | null;
		onBeforeOpen?: () => void;
		onSelect?: (option: HTMLButtonElement) => void;
	}) => void;
}

export function createAiSettingsSelectMenuController({
	modelSelectMenus,
	defaultModelMenu,
}: {
	modelSelectMenus: readonly HTMLElement[];
	defaultModelMenu: HTMLElement | null;
}): AiSettingsSelectMenuController {
	const closeSelectMenu = (menu: HTMLElement): void => {
		menu.querySelector<HTMLButtonElement>("[data-ai-select-menu-trigger]")
			?.setAttribute("aria-expanded", "false");
		const list = menu.querySelector<HTMLElement>(".pet-ui-select-menu__list");
		if (list) {
			list.hidden = true;
		}
	};

	const closeSelectMenus = (exceptMenu?: HTMLElement): void => {
		[...modelSelectMenus, ...(defaultModelMenu ? [defaultModelMenu] : [])]
			.filter((menu) => menu !== exceptMenu)
			.forEach(closeSelectMenu);
	};

	const setSelectMenuOpen = (menu: HTMLElement, isOpen: boolean): void => {
		const trigger = menu.querySelector<HTMLButtonElement>("[data-ai-select-menu-trigger]");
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

	const mountSelectMenu: AiSettingsSelectMenuController["mountSelectMenu"] = ({
		menu,
		select,
		onBeforeOpen,
		onSelect,
	}): void => {
		if (!menu || !select) {
			return;
		}

		const trigger = menu.querySelector<HTMLButtonElement>("[data-ai-select-menu-trigger]");
		const options = Array.from(
			menu.querySelectorAll<HTMLButtonElement>("[data-ai-select-menu-option]"),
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
				const value = option.dataset.aiSelectMenuValue;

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
