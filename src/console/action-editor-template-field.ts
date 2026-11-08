import type { PetActionEditorActionGroupSummary } from "../suite/pet-action-editor-model";
import { escapeHtml } from "./rendering";
import { renderActionEditorSelectField } from "./action-editor-select-field";
import type { SelectMenuOption } from "./select-menu";

/**
 * 动作模板字段的共享形态（ZP-2026-0108 Wave D）：高级动作编辑卡与素材池 Inspector
 * 曾各自维护一份模板 option 列表，现在统一在这里生成，保证原生代理的分组、空值、
 * 禁用语义与共享紧凑菜单一一对应。
 *
 * 已失效的选中模板继续以禁用项保留（原生 option[disabled] + 菜单内 disabled 行），
 * 既让 trigger 标签如实显示「不可用：xxx」，也不会被重新选中。
 */
type ActionEditorTemplateFieldOption = SelectMenuOption & {
	nativeAttributes?: string;
};

export function resolveActionEditorTemplateFieldOptions(
	summary: PetActionEditorActionGroupSummary,
): {
	nativeOptions: string;
	menuOptions: SelectMenuOption[];
	currentValue: string;
} {
	const selectedId = summary.selectedAppliedActionId;
	const hasExplicitUnavailableTemplate =
		selectedId !== null &&
		selectedId.length > 0 &&
		!summary.availableAppliedActions.some((action) => action.id === selectedId);
	const options: ActionEditorTemplateFieldOption[] = [];

	if (summary.usesSystemDefault) {
		options.push({ value: "", label: "默认待机" });
	}

	if (hasExplicitUnavailableTemplate) {
		options.push({
			value: selectedId,
			label: `不可用：${selectedId}`,
			disabled: true,
			nativeAttributes: 'data-action-editor-unavailable-template="true"',
		});
	}

	const candidateGroups = summary.templateCandidateGroups ?? [];

	if (summary.availableAppliedActions.length === 0) {
		// 占位项不可选择：没有候选模板时字段整体停留在当前状态。
		if (!options.some((option) => option.value === "")) {
			options.push({
				value: "",
				label: "该动作组尚未注册模板",
				disabled: true,
			});
		}
	} else if (candidateGroups.length === 0) {
		options.push(
			...summary.availableAppliedActions.map((action) => ({
				value: action.id,
				label: action.label,
			})),
		);
	} else {
		options.push(
			...candidateGroups.flatMap((group) =>
				group.options.map((option) => ({
					value: option.id,
					label: option.label,
					group: group.label,
				})),
			),
		);
	}

	let previousGroup: string | undefined;
	const nativeOptions = options
		.map((option) => {
			const selected =
				option.value === selectedId ||
				(option.value === "" && summary.usesSystemDefault && selectedId === null);
			const optionMarkup = `<option value="${escapeHtml(option.value)}"${selected ? " selected" : ""}${option.disabled ? " disabled" : ""}${option.nativeAttributes ? ` ${option.nativeAttributes}` : ""}>${escapeHtml(option.label)}</option>`;
			const groupOpen =
				option.group && option.group !== previousGroup
					? `<optgroup label="${escapeHtml(option.group)}">`
					: "";
			const groupClose =
				previousGroup && option.group !== previousGroup ? "</optgroup>" : "";
			previousGroup = option.group;
			return `${groupClose}${groupOpen}${optionMarkup}`;
		})
		.join("");
	const trailingGroupClose = previousGroup ? "</optgroup>" : "";

	return {
		nativeOptions: `${nativeOptions}${trailingGroupClose}`,
		menuOptions: options.map(({ value, label, group, disabled }) => ({
			value,
			label,
			...(group ? { group } : {}),
			...(disabled ? { disabled } : {}),
		})),
		currentValue: selectedId ?? "",
	};
}

export function renderActionEditorActionTemplateField({
	actionGroupId,
	summary,
	disabled,
}: {
	actionGroupId: string;
	summary: PetActionEditorActionGroupSummary;
	disabled: boolean;
}): string {
	const { nativeOptions, menuOptions, currentValue } =
		resolveActionEditorTemplateFieldOptions(summary);
	const escapedActionGroupId = escapeHtml(actionGroupId);

	return renderActionEditorSelectField({
		selectAttributes: `id="action-editor-action-template-${escapedActionGroupId}" data-action-editor-action-template="${escapedActionGroupId}"`,
		selectClassName: "pet-action-editor-action-card__select",
		nativeOptions,
		menuOptions,
		currentValue,
		ariaLabel: "动作模板",
		menuAttribute: `data-action-editor-action-template-menu="${escapedActionGroupId}"`,
		menuClassName: "pet-action-editor-select-menu",
		fieldClassName: "pet-action-editor-action-template-field",
		triggerId: `action-editor-action-template-${escapedActionGroupId}-trigger`,
		disabled,
	});
}
