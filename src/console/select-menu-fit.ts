/**
 * 共享选择菜单弹层拟合（ZP-2026-0108 各 surface 的 fit* 逻辑收敛）：按「可用容器 ∩ 视口」的
 * 空间决定向下 / 向上展开并限高，并写入 `--pet-ui-select-menu-list-max-height`。
 *
 * 容器通常是主滚动域（`[data-console-main-scroll]`）、二级窗口 body 或 inspector 滚动域；
 * `container` 为 null 时退化为只按视口计算。消费者在 `mountSelectMenu` 的 `onBeforeOpen`
 * 里调用本函数，并在自身样式里提供 `.<菜单类>.is-opening-up .pet-ui-select-menu__list`
 * 上翻规则——两者缺一都会让弹层在容器下缘被裁掉或根本不上翻。
 */
export function fitSelectMenuWithinContainer(
	menu: HTMLElement,
	container: HTMLElement | null,
): void {
	const list = menu.querySelector<HTMLElement>(".pet-ui-select-menu__list");
	if (!list) return;
	const bounds = container?.getBoundingClientRect() ?? null;
	const anchor = menu.getBoundingClientRect();
	const bottomLimit = Math.min(bounds?.bottom ?? window.innerHeight, window.innerHeight);
	const topLimit = Math.max(bounds?.top ?? 0, 0);
	const below = Math.max(0, bottomLimit - anchor.bottom - 6);
	const above = Math.max(0, Math.min(anchor.top, window.innerHeight) - topLimit - 6);
	const wasHidden = list.hidden;
	// 先临时展开才能量到真实内容高度。
	list.hidden = false;
	const preferredHeight = Math.min(220, list.scrollHeight);
	list.hidden = wasHidden;
	const openingUp = below < preferredHeight && above > below;
	menu.classList.toggle("is-opening-up", openingUp);
	menu.style.setProperty(
		"--pet-ui-select-menu-list-max-height",
		`${Math.min(220, openingUp ? above : below)}px`,
	);
}
