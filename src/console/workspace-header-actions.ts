import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

export interface ConsoleWorkspaceHeaderAction {
	label: string;
	title?: string;
	icon?: "gear" | "back" | null;
	attributes?: Record<string, string | null | undefined>;
	ariaExpanded?: boolean;
	ariaControls?: string;
}

export interface ConsoleWorkspaceHeaderMenuAction extends ConsoleWorkspaceHeaderAction {
	menuId: string;
	menuDataAttribute: string;
	menuItemsMarkup: string;
}

export interface ConsoleFloatingAction {
	label: string;
	title?: string | null;
	attributes?: Record<string, string | null | undefined>;
	as?: "button" | "label";
	childrenMarkup?: string;
	extraClassName?: string;
}

function renderAttributes(
	attributes: Record<string, string | null | undefined> = {},
): string {
	return Object.entries(attributes)
		.map(([name, value]) => {
			const escapedName = escapeHtml(name);
			if (value === null || value === undefined) {
				return ` ${escapedName}`;
			}

			return ` ${escapedName}="${escapeHtml(value)}"`;
		})
		.join("");
}

function renderHeaderActionIcon(icon: "gear" | "back" | null = "gear"): string {
	if (icon === null) {
		return "";
	}
	if (icon === "back") {
		return `<span class="pet-console-workspace-actions__back-icon" aria-hidden="true">&#8592;</span>`;
	}

	return `<span class="pet-console-workspace-actions__gear" aria-hidden="true">⚙</span>`;
}

function renderPlusIcon(): string {
	return `<span class="pet-console-floating-action__plus" aria-hidden="true"></span>`;
}

export function renderConsoleWorkspaceHeaderAction({
	label,
	title = label,
	icon = "gear",
	attributes,
	ariaExpanded,
	ariaControls,
}: ConsoleWorkspaceHeaderAction): string {
	// 页头文字操作 = 共享 ghost 状态 + header-pill 密度；图标入口保持 menu trigger。
	const buttonClass = icon === null
		? PET_CONSOLE_UI_CLASSES.buttonGhostHeaderPill
		: PET_CONSOLE_UI_CLASSES.button;
	const menuTriggerClass = icon === null ? "" : ` ${PET_CONSOLE_UI_CLASSES.menuTrigger}`;
	const expandedAttribute = ariaExpanded === undefined
		? ""
		: ` aria-expanded="${ariaExpanded ? "true" : "false"}"`;
	const controlsAttribute = ariaControls
		? ` aria-controls="${escapeHtml(ariaControls)}"`
		: "";

	return `
		<button
			class="${buttonClass}${menuTriggerClass} pet-console-workspace-actions__trigger${icon === null ? " pet-console-workspace-actions__trigger--text" : ""}"
			type="button"
			aria-label="${escapeHtml(label)}"
			title="${escapeHtml(title)}"
			${controlsAttribute}${expandedAttribute}${renderAttributes(attributes)}
		>
			${icon === null ? `<span class="pet-console-workspace-actions__label">${escapeHtml(label)}</span>` : renderHeaderActionIcon(icon)}
		</button>
	`.trim();
}

export function renderConsoleFloatingAction({
	label,
	title,
	attributes,
	as = "button",
	childrenMarkup = "",
	extraClassName = "",
}: ConsoleFloatingAction): string {
	const className = [
		"pet-console-floating-action",
		extraClassName,
	]
		.filter(Boolean)
		.join(" ");
	const titleAttribute = title === null
		? ""
		: ` title="${escapeHtml(title ?? label)}"`;
	const commonAttributes = `class="${className}" aria-label="${escapeHtml(label)}"${titleAttribute}${renderAttributes(attributes)}`;

	if (as === "label") {
		return `<label ${commonAttributes}>${renderPlusIcon()}${childrenMarkup}</label>`;
	}

	return `<button ${commonAttributes} type="button">${renderPlusIcon()}${childrenMarkup}</button>`;
}

export function renderConsoleWorkspaceHeaderMenuAction({
	label,
	title = label,
	icon = "gear",
	attributes,
	ariaExpanded = false,
	menuId,
	menuDataAttribute,
	menuItemsMarkup,
}: ConsoleWorkspaceHeaderMenuAction): string {
	return `
		<div class="pet-console-workspace-actions" data-console-workspace-actions>
			${renderConsoleWorkspaceHeaderAction({
				label,
				title,
				icon,
				attributes: {
					...attributes,
					"aria-haspopup": "menu",
				},
				ariaExpanded,
				ariaControls: menuId,
			})}
			<div
				class="${PET_CONSOLE_UI_CLASSES.menu} pet-console-workspace-actions__menu"
				id="${escapeHtml(menuId)}"
				${escapeHtml(menuDataAttribute)}
				role="menu"
				${ariaExpanded ? "" : "hidden"}
			>
				${menuItemsMarkup}
			</div>
		</div>
	`.trim();
}
