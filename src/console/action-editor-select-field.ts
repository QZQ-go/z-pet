import { escapeHtml } from "./rendering";
import { renderSelectMenu, type SelectMenuOption } from "./select-menu";
import { fitSelectMenuWithinContainer } from "./select-menu-fit";

/**
 * 弹层位于页面滚动域内：按「滚动域 ∩ 视口」的可用空间决定向下 / 向上展开并限高。
 * 与 control-console 的其它滚动容器保持同一策略（ZP-2026-0108 Wave C / D）。
 */
export function fitActionEditorSelectMenu(menu: HTMLElement): void {
	fitSelectMenuWithinContainer(
		menu,
		menu.closest<HTMLElement>("[data-console-main-scroll]"),
	);
}

/**
 * 动作编辑子流程统一选择器形态（ZP-2026-0108 Wave D）：隐藏原生 select 作状态代理，
 * 保留值、optgroup、disabled 与 change / 保存链路；可视控件为共享
 * pet-ui-select-menu--compact。代理由相对定位容器承载，避免绝对定位代理坐标扩大滚动范围。
 * 弹层展开方向由消费者在 onBeforeOpen 中按容器可用空间决定。
 */
export function renderActionEditorSelectField({
	selectAttributes,
	nativeOptions,
	menuOptions,
	currentValue,
	ariaLabel,
	menuAttribute,
	selectClassName = "",
	menuClassName = "",
	fieldClassName = "",
	disabled = false,
	triggerId,
}: {
	selectAttributes: string;
	nativeOptions: string;
	menuOptions: readonly SelectMenuOption[];
	currentValue: string;
	ariaLabel: string;
	menuAttribute: string;
	selectClassName?: string;
	menuClassName?: string;
	fieldClassName?: string;
	disabled?: boolean;
	triggerId?: string;
}): string {
	const selectClasses = [
		"pet-ui-select",
		"pet-ui-native-select-proxy",
		selectClassName,
	]
		.filter(Boolean)
		.join(" ");
	const fieldClasses = ["pet-action-editor-select-field", fieldClassName]
		.filter(Boolean)
		.join(" ");

	return `
		<div class="${fieldClasses}">
			<select class="${selectClasses}" ${selectAttributes} aria-label="${escapeHtml(ariaLabel)}" aria-hidden="true" tabindex="-1"${disabled ? " disabled" : ""}>
				${nativeOptions}
			</select>
			${renderSelectMenu({
				options: menuOptions,
				currentValue,
				ariaLabel,
				menuAttribute,
				className: menuClassName,
				disabled,
				...(triggerId ? { id: triggerId } : {}),
			})}
		</div>
	`.trim();
}
