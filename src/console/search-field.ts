import { Search } from "lucide";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

/**
 * 共享搜索框放大镜图标（lucide Search），与 ui-primitives.css 的
 * .pet-ui-search-field / .pet-ui-search-field__icon 槽位配对：尺寸与位置由
 * --pet-ui-search-field-* 变量控制，SVG 自身不携带宽高。
 */
export function renderPetUiSearchFieldIcon({
	className,
	attributes,
}: {
	className?: string;
	attributes?: string;
} = {}): string {
	const classes = className
		? `${PET_CONSOLE_UI_CLASSES.searchFieldIcon} ${className}`
		: PET_CONSOLE_UI_CLASSES.searchFieldIcon;
	const nodes = Search
		.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).map(([key, value]) => `${key}="${escapeHtml(String(value))}"`).join(" ")} />`)
		.join("");
	return `<svg class="${classes}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${attributes ? ` ${attributes}` : ""}>${nodes}</svg>`;
}
