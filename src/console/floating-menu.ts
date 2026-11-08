const MENU_VIEWPORT_MARGIN = 8;
const MENU_TRIGGER_OFFSET = 6;

/** 菜单挂在滚动容器外、按视口定位；重开或关闭时移除内联位置。 */
export function clearFloatingMenuPosition(menu: HTMLElement): void {
	menu.style.removeProperty("left");
	menu.style.removeProperty("top");
}

export function positionFloatingMenu(trigger: HTMLElement, menu: HTMLElement): void {
	const triggerRect = trigger.getBoundingClientRect();
	const menuRect = menu.getBoundingClientRect();
	const viewportWidth =
		window.innerWidth || document.documentElement.clientWidth || 0;
	const viewportHeight =
		window.innerHeight || document.documentElement.clientHeight || 0;
	const menuWidth = menuRect.width || menu.offsetWidth;
	const menuHeight = menuRect.height || menu.offsetHeight;

	const maxLeft = Math.max(
		MENU_VIEWPORT_MARGIN,
		viewportWidth - menuWidth - MENU_VIEWPORT_MARGIN,
	);
	const left = clamp(
		triggerRect.right - menuWidth,
		MENU_VIEWPORT_MARGIN,
		maxLeft,
	);

	const preferredTop = triggerRect.bottom + MENU_TRIGGER_OFFSET;
	const topAbove = triggerRect.top - menuHeight - MENU_TRIGGER_OFFSET;
	const maxTop = Math.max(
		MENU_VIEWPORT_MARGIN,
		viewportHeight - menuHeight - MENU_VIEWPORT_MARGIN,
	);
	const top =
		preferredTop > maxTop && topAbove >= MENU_VIEWPORT_MARGIN
			? topAbove
			: clamp(preferredTop, MENU_VIEWPORT_MARGIN, maxTop);

	menu.style.left = `${Math.round(left)}px`;
	menu.style.top = `${Math.round(top)}px`;
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(Math.max(value, min), max);
}
