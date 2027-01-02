import { escapeHtml } from '../console/rendering';
import {
	createSelectMenuController,
	renderSelectMenu,
	type SelectMenuController,
	type SelectMenuOption,
} from '../console/select-menu';
import { clampRestDurationMs } from '../state/pet-preferences';
import {
	SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
	type PetTriggerToken,
} from '../state/pet-trigger-bindings';
import type { PetActionEditorStateGroupId } from '../suite/pet-action-editor-model';
import {
	PET_SPEECH_POSE_FREQUENCIES,
	PET_SPEECH_POSE_FREQUENCY_LABELS,
	type PetSpeechPoseFrequency,
} from '../suite/pet-speech-pose';
import {
	PET_ACTION_WORKFLOW_TRIGGER_OPTIONS,
	type PetActionWorkflowActionGroup,
	type PetActionWorkflowBindableActionGroup,
	type PetActionWorkflowChain as WorkflowChain,
	type PetActionWorkflowStateGroup as WorkflowStateGroup,
	type PetActionWorkflowTriggerSourceKey,
} from './pet-action-orchestration-workflow-view-model';
import type { createActionWorkflowPreviewData } from './pet-action-workflow-preview';
import {
	ACTION_WORKFLOW_BEHAVIOR_EVENT,
	ACTION_WORKFLOW_EDIT_CLIP_EVENT,
	ACTION_WORKFLOW_LINES_EVENT,
	ACTION_WORKFLOW_LINE_TRIAL_EVENT,
	ACTION_WORKFLOW_SPEECH_POSE_EVENT,
	ACTION_WORKFLOW_TRIGGER_EVENT,
} from './pet-action-workflow-events';
import {
	mountActionLineEditor,
	renderActionLineEditor,
	type ActionLineEditorOptions,
	type ActionTextChange,
	type ActionTextSaveResult,
} from './pet-action-line-editor';
import type { PetActionLine } from '../suite/pet-action-lines';

type ActionWorkflowWorkspaceData = ReturnType<typeof createActionWorkflowPreviewData>;

export interface ActionWorkflowBehaviorUpdateDetail {
	actionGroupId: string;
	actionName: string;
	kind: 'duration' | 'template' | 'display';
	patch: { durationMs?: number; selectedAppliedActionId?: string | null; name?: string; description?: string };
	phase: 'preview' | 'commit';
	corrected?: boolean;
	templateLabel?: string;
}

export interface ActionWorkflowTriggerUpdateDetail {
	actionGroupId: string | null;
	previousToken: PetTriggerToken | null;
	nextToken: PetTriggerToken | null;
	nextActionGroupId: string | null;
	label: string;
	operation?: 'bind' | 'unbind';
}

/**
 * 快捷回复说话池（ZP-2026-0229）的保存请求：套组 `speechPose` 字段而非触发 token。
 * 成员变更携带 `actionGroupId` + `member`；频率变更只携带 `frequency`，一次派发只有一种。
 */
export interface ActionWorkflowSpeechPoseUpdateDetail {
	actionGroupId?: string;
	member?: boolean;
	frequency?: PetSpeechPoseFrequency;
}

export interface ActionWorkflowLinesUpdateDetail extends ActionTextChange {
	actionGroupId: string;
	/** The console attaches its queued write before the event returns. */
	saving?: Promise<ActionTextSaveResult>;
}

export interface ActionWorkflowEditClipDetail {
	actionGroupId: string;
	materialId: string;
}

export interface ActionWorkflowLineTrialDetail {
	actionGroupId: string;
	line: PetActionLine;
	cueIndex?: number;
}

function formatMotionDuration(durationMs: number | null): string {
	if (durationMs === null) return '—';
	return `${Math.round(durationMs / 100) / 10} 秒`;
}

function renderSummaryRow(label: string, value: string, meta?: string): string {
	return `<li class="pet-ui-list-row">
		<span class="pet-ui-list-row__copy"><span class="pet-ui-list-row__title">${escapeHtml(label)}</span>${meta ? `<span class="pet-ui-list-row__meta">${escapeHtml(meta)}</span>` : ''}</span>
		<span class="pet-ui-list-row__value">${escapeHtml(value)}</span>
	</li>`;
}

function resolveRepairDirection(action: PetActionWorkflowActionGroup): string | null {
	if (action.templateFailureReason) {
		return '请在动作编辑中选择与当前姿态兼容的已注册模板。';
	}
	if (action.templateId === null) {
		return '请在动作编辑中选择一个已注册动作模板。';
	}
	if (action.enabledCount === 0) {
		return '请进入“管理素材”启用至少一张可用素材，再试演动作。';
	}
	return null;
}

/**
 * 选中动作的异常修复指引。模板回退、缺模板、无可用素材是 inspector 里唯一需要
 * 抢占顶部位置的信息，因此单独导出，由调用方紧跟标题渲染。
 */
export function renderBlueprintActionRepairHint(action: PetActionWorkflowActionGroup): string {
	const repairDirection = resolveRepairDirection(action);
	if (!repairDirection) return '';

	const title = action.templateFailureReason
		? '模板暂时回退'
		: action.enabledCount === 0 ? '当前没有可试演素材' : '尚未选择动作模板';
	return `<p class="pet-action-workflow__inspector-repair" role="status" data-action-workflow-inspector-repair><strong>${escapeHtml(title)}</strong><span>${escapeHtml(repairDirection)}</span></p>`;
}

/** 仅异常态在标题区标记；`兼容当前姿态` / `系统默认` 属于常态，不重复强调。 */
export function renderBlueprintActionTemplateBadge(action: PetActionWorkflowActionGroup): string {
	if (action.templateCompatibility !== 'fallback') return '';
	return '<span class="pet-ui-tag pet-action-workflow__chip" data-tone="warning">模板回退</span>';
}

/**
 * Render the secondary, read-only action metadata used by the blueprint inspector.
 *
 * 触发入口由行为参数的触发方式选择器承担，模板与停留时长同样由行为参数展示，
 * 所以这段只保留别处看不到的派生事实（回落目标、播放类型、模板与姿态槽位、
 * 动效与绑定 token），并整体折叠进 disclosure，避免在功能控件之前重复陈述。
 */
export function renderBlueprintActionInspectorInfo(
	action: PetActionWorkflowActionGroup,
	editable: boolean,
): string {
	// 可编辑时播放类型已由行为参数只读展示，折叠区不再重复；standalone 审阅帧的
	// 行为参数只保留模板与时长，因此仍需在这里给出播放类型。
	const playbackRow = editable && action.playbackLabel
		? ''
		: renderSummaryRow('播放类型', action.playbackLabel ?? '未注册');
	const rows = [
		renderSummaryRow('回落目标', action.fallback),
		playbackRow,
		renderSummaryRow('动效组成', action.effectSummary ? '已配置动效' : '暂无动效信息'),
		renderSummaryRow('模板 id', action.templateId ?? '—'),
		renderSummaryRow('基础姿态槽位', action.templateBaseSlot ?? '—'),
		renderSummaryRow('所需动作时长', formatMotionDuration(action.requiredMotionDurationMs)),
		action.triggerTokens.length > 0
			? renderSummaryRow('触发绑定', `${action.triggerTokens.length} 个`, action.triggerTokens.join(' · '))
			: renderSummaryRow('触发绑定', '未连接'),
		action.effectSummary ? renderSummaryRow('动效 token', action.effectSummary) : '',
	].join('');

	return `
		<details class="pet-ui-disclosure pet-action-workflow__inspector-info pet-action-workflow__blueprint-action-inspector" aria-label="动作信息" data-action-workflow-blueprint-action-inspector>
			<summary class="pet-ui-disclosure__summary">动作信息</summary>
			<ul class="pet-action-workflow__summary-rows">${rows}</ul>
		</details>
	`.trim();
}

function renderMaterialThumb(material: PetActionWorkflowActionGroup['materials'][number], actionName: string, index: number): string {
	const materialName = material.name || `素材 ${index + 1}`;
	const label = `${actionName} · ${materialName}${material.isCover ? ' · 封面' : ''}${material.enabled ? '' : ' · 已禁用'}`;
	return `<button class="pet-action-workflow__material-thumb${material.enabled ? '' : ' is-disabled'}" type="button" data-action-workflow-preview-material="${escapeHtml(material.src ?? '')}" data-action-workflow-preview-material-label="${escapeHtml(label)}" aria-label="预览${escapeHtml(label)}" title="${escapeHtml(label)}"${material.src ? '' : ' disabled'}>${material.src ? `<img src="${escapeHtml(material.src)}" alt="${escapeHtml(label)}" />` : '<span class="pet-action-workflow__material-missing" aria-hidden="true">无图</span>'}${material.isCover ? '<small class="pet-action-workflow__material-badge pet-action-workflow__material-badge--cover" aria-hidden="true">封面</small>' : ''}${material.enabled ? '' : '<small class="pet-action-workflow__material-badge pet-action-workflow__material-badge--disabled" aria-hidden="true">已禁用</small>'}</button>`;
}

function renderInspectorMaterialCard(material: PetActionWorkflowActionGroup['materials'][number], actionName: string, index: number): string {
	return `<li class="pet-action-workflow__material-item">${renderMaterialThumb(material, actionName, index)}</li>`;
}

export function renderMaterialPreviewOverlay(): string {
	return `<div class="pet-action-workflow__material-preview" data-action-workflow-material-preview hidden role="dialog" aria-modal="true" aria-label="动作素材预览"><div class="pet-action-workflow__material-preview-backdrop" data-action-workflow-material-preview-close></div><figure class="pet-action-workflow__material-preview-dialog"><button class="pet-ui-icon-button" type="button" title="关闭预览" aria-label="关闭预览" data-action-workflow-material-preview-close>×</button><img data-action-workflow-material-preview-image alt="" /><figcaption data-action-workflow-material-preview-label></figcaption></figure></div>`;
}

function renderInspectorEmptyMaterials(): string {
	return `<li class="pet-ui-list-row pet-action-workflow__material-empty">
		<span class="pet-ui-list-row__copy">
			<span class="pet-ui-list-row__title">暂无动作素材</span>
		</span>
	</li>`;
}

function formatDurationControlLabel(durationMs: number): string {
	return `${Math.round(durationMs / 100) / 10} 秒`;
}

const TRIGGER_SOURCE_GROUP_LABELS: Record<PetActionWorkflowTriggerSourceKey, string> = {
	user: '用户互动',
	scheduler: '调度器',
	ai: 'AI 聊天',
};

function renderTriggerSourceOptgroup(
	sourceKey: PetActionWorkflowTriggerSourceKey,
	selectedToken: PetTriggerToken | null,
): string {
	const options = PET_ACTION_WORKFLOW_TRIGGER_OPTIONS.filter((option) => option.sourceKey === sourceKey);
	if (options.length === 0) {
		return '';
	}

	return `<optgroup label="${TRIGGER_SOURCE_GROUP_LABELS[sourceKey]}">${options.map((option) => `<option value="${option.token}"${option.token === selectedToken ? ' selected' : ''}>${option.label}</option>`).join('')}</optgroup>`;
}

function triggerSelectMenuOptions(action: PetActionWorkflowActionGroup, token: PetTriggerToken | null): SelectMenuOption[] {
	const sourceOptions = (sourceKey: PetActionWorkflowTriggerSourceKey): SelectMenuOption[] =>
		PET_ACTION_WORKFLOW_TRIGGER_OPTIONS
			.filter((option) => option.sourceKey === sourceKey)
			.map((option) => ({
				value: option.token,
				label: option.label,
				group: TRIGGER_SOURCE_GROUP_LABELS[sourceKey],
			}));
	return [
		{ value: '', label: token ? '解除此触发' : action.triggerTokens.length ? '添加触发' : '无触发' },
		...sourceOptions('user'),
		...(action.stateGroupId === 'free-activity' ? sourceOptions('scheduler') : []),
		...sourceOptions('ai'),
	];
}

function renderTemplateOptionGroups(action: PetActionWorkflowActionGroup): string {
	const selectedTemplateId = action.selectedAppliedActionId;
	const hasSelectedOption = selectedTemplateId !== null
		&& selectedTemplateId.length > 0
		&& !action.templateOptions.some((option) => option.id === selectedTemplateId);
	const unavailableOption = hasSelectedOption
		? `<option value="${escapeHtml(selectedTemplateId)}" selected disabled data-action-workflow-unavailable-template="true">不可用：${escapeHtml(selectedTemplateId)}</option>`
		: '';

	if (action.templateOptionGroups.length === 0) {
		return unavailableOption + action.templateOptions
			.map((option) => `<option value="${escapeHtml(option.id)}"${option.id === action.selectedAppliedActionId ? ' selected' : ''}>${escapeHtml(option.label)}</option>`)
			.join('');
	}

	return unavailableOption + action.templateOptionGroups
		.map((group) => `<optgroup label="${escapeHtml(group.label)}">${group.options
			.map((option) => `<option value="${escapeHtml(option.id)}"${option.id === action.selectedAppliedActionId ? ' selected' : ''}>${escapeHtml(option.label)}</option>`)
			.join('')}</optgroup>`)
		.join('');
}

/**
 * 模板菜单选项与原生代理一致（空值 = 默认待机 + 分组候选）；已失效的选中模板
 * 只保留在原生代理里作禁用展示，不进入菜单，避免重新选中不可用模板。
 */
function templateSelectMenuOptions(action: PetActionWorkflowActionGroup): SelectMenuOption[] {
	const templateOptions = action.templateOptionGroups.length === 0
		? action.templateOptions.map((option) => ({ value: option.id, label: option.label }))
		: action.templateOptionGroups.flatMap((group) =>
			group.options.map((option) => ({ value: option.id, label: option.label, group: group.label })),
		);
	return [
		...(action.usesSystemDefault ? [{ value: '', label: '默认待机' }] : []),
		...templateOptions,
	];
}

/**
 * Inspector 可编辑选择器的统一形态：隐藏原生 select 作状态代理（保留 optgroup、
 * 空值、disabled 与 change 链路），可视控件为共享 pet-ui-select-menu--compact。
 * 代理由相对定位容器承载，避免绝对定位代理坐标扩大 inspector 滚动范围。
 */
function renderInspectorSelectField({
	selectAttributes,
	nativeOptions,
	menuOptions,
	currentValue,
	ariaLabel,
	menuAttribute,
	disabled = false,
}: {
	selectAttributes: string;
	nativeOptions: string;
	menuOptions: readonly SelectMenuOption[];
	currentValue: string;
	ariaLabel: string;
	menuAttribute: string;
	disabled?: boolean;
}): string {
	return `
		<div class="pet-action-workflow__select-field">
			<select class="pet-ui-select pet-ui-native-select-proxy" ${selectAttributes} aria-label="${escapeHtml(ariaLabel)}" aria-hidden="true" tabindex="-1"${disabled ? ' disabled' : ''}>
				${nativeOptions}
			</select>
			${renderSelectMenu({
				options: menuOptions,
				currentValue,
				ariaLabel,
				menuAttribute,
				className: 'pet-action-workflow__select-menu',
				disabled,
			})}
		</div>
	`;
}

/** 不可编辑时的动作模板纯展示：禁用菜单 trigger，不会打开任何弹层。 */
function renderTemplateDisplayMenu(action: PetActionWorkflowActionGroup): string {
	return renderSelectMenu({
		options: [{ value: action.template, label: action.template }],
		currentValue: action.template,
		ariaLabel: '动作模板',
		menuAttribute: `data-action-workflow-template-display="${action.id}"`,
		className: 'pet-action-workflow__select-menu',
		disabled: true,
	});
}

function resolveSpeechPoolCandidateLabel(data: ActionWorkflowWorkspaceData, actionGroupId: string): string {
	return data.viewModel.stateGroups
		.flatMap((group) => group.actions)
		.find((candidate) => candidate.id === actionGroupId)?.name ?? '已移除的动作组';
}

/**
 * 快捷回复说话池（ZP-2026-0229）：套组字段而非触发 token，所以在触发方式下方单列
 * 一张卡：标题行右侧是加入 / 退出开关；是成员时再展开候选顺序、选择频率与待机回退提示。
 * 只读帧保留禁用态而不是隐藏，便于核对当前套组的说话配置。
 */
function renderInspectorSpeechPoolSection(
	data: ActionWorkflowWorkspaceData,
	action: PetActionWorkflowActionGroup,
	editable: boolean,
): string {
	if (!action.canBindToTriggers) return '';
	const speechPose = data.viewModel.speechPose;
	const member = action.speakingPoolMember;
	const toggle = `<button type="button" class="pet-ui-button pet-ui-button--ghost pet-action-workflow__speech-pool-toggle" data-action-workflow-speech-pool="${escapeHtml(action.id)}" data-member="${member}" aria-label="${member ? '退出快捷回复说话池' : '加入快捷回复说话池'}"${editable ? '' : ' disabled'}>${member ? '退出说话池' : '加入说话池'}</button>`;
	if (!member || !speechPose) {
		return `
			<div class="pet-ui-field pet-action-workflow__speech-pool" data-action-workflow-speech-pool-section>
				<div class="pet-ui-field__header pet-action-workflow__speech-pool-header">
					<span class="pet-ui-field__title">快捷回复说话池</span>
					${toggle}
				</div>
			</div>
		`;
	}
	const candidates = speechPose.actionGroupIds.map((candidateId) => {
		const current = candidateId === action.id;
		return `<li class="pet-ui-list-row pet-action-workflow__speech-pool-candidate${current ? ' is-current' : ''}"${current ? ' aria-current="true"' : ''}><span class="pet-ui-list-row__copy"><span class="pet-ui-list-row__title">${escapeHtml(resolveSpeechPoolCandidateLabel(data, candidateId))}</span>${current ? '<span class="pet-ui-list-row__meta">当前</span>' : ''}</span></li>`;
	}).join('');
	return `
		<div class="pet-ui-field pet-action-workflow__speech-pool" data-action-workflow-speech-pool-section>
			<div class="pet-ui-field__header pet-action-workflow__speech-pool-header">
				<span class="pet-ui-field__title">快捷回复说话池</span>
				${toggle}
			</div>
			<ol class="pet-action-workflow__speech-pool-candidates" aria-label="说话候选顺序">${candidates}</ol>
			<div class="pet-ui-field__copy pet-action-workflow__speech-pool-frequency">
				<span class="pet-ui-field__title">选择频率</span>
				${renderInspectorSelectField({
					selectAttributes: 'data-action-workflow-speech-pose-frequency',
					nativeOptions: PET_SPEECH_POSE_FREQUENCIES.map((frequency) => `<option value="${frequency}"${frequency === speechPose.frequency ? ' selected' : ''}>${PET_SPEECH_POSE_FREQUENCY_LABELS[frequency]}</option>`).join(''),
					menuOptions: PET_SPEECH_POSE_FREQUENCIES.map((frequency) => ({ value: frequency, label: PET_SPEECH_POSE_FREQUENCY_LABELS[frequency] })),
					currentValue: speechPose.frequency,
					ariaLabel: '说话姿态选择频率',
					menuAttribute: 'data-action-workflow-select-menu="speech-pose-frequency" data-action-workflow-speech-pose-frequency-menu',
					disabled: !editable,
				})}
			</div>
			<span class="pet-ui-field__hint">表情段落优先用 AI 表情；没有可用说话动作时回到待机。</span>
		</div>
	`;
}

function renderInspectorBehaviorSection(data: ActionWorkflowWorkspaceData, action: PetActionWorkflowActionGroup, editable: boolean): string {
	const hasClip = action.lineMaterials?.some(material => material.enabled && material.clipEnabled);
	if (!editable) {
		return `
			<section class="pet-action-workflow__inspector-section" aria-label="行为参数">
				<h4>行为参数</h4>
				<label class="pet-ui-field">
					<div class="pet-ui-field__header">
						<span class="pet-ui-field__title">${hasClip ? '静图模板' : '动作模板'}</span>
					</div>
					${renderTemplateDisplayMenu(action)}
				</label>
				<label class="pet-ui-field">
					<div class="pet-ui-field__header">
						<span class="pet-ui-field__title">${hasClip ? '静图时长' : '时长'}</span>
					</div>
					<input class="pet-ui-text-input" value="${action.duration}" readonly />
				</label>
				${renderInspectorSpeechPoolSection(data, action, editable)}
				</section>
		`;
	}

	const durationControl = action.canEditDuration
		? `<input type="range" min="2000" max="20000" step="500" value="${action.durationMs}" data-action-workflow-duration="${action.id}" aria-label="停留时长" />`
		: `<input class="pet-ui-text-input" value="${action.duration}" readonly />`;
	const durationOutput = action.canEditDuration
		? `<output data-action-workflow-duration-output="${action.id}">${action.duration}</output>`
		: '';
	const templateOptionGroups = renderTemplateOptionGroups(action);
	const hasExplicitUnavailableTemplate = action.selectedAppliedActionId !== null
		&& action.selectedAppliedActionId.length > 0
		&& !action.templateOptions.some((option) => option.id === action.selectedAppliedActionId);
	const templateMenuOptions = templateSelectMenuOptions(action);
	const templateControl = action.canEditTemplate && (action.templateOptions.length > 0 || hasExplicitUnavailableTemplate)
		? renderInspectorSelectField({
			selectAttributes: `data-action-workflow-template="${action.id}"`,
			nativeOptions: `${action.usesSystemDefault ? `<option value=""${action.selectedAppliedActionId === null ? ' selected' : ''}>默认待机</option>` : ''}${templateOptionGroups}`,
			menuOptions: templateMenuOptions,
			currentValue: action.selectedAppliedActionId ?? '',
			ariaLabel: '动作模板',
			menuAttribute: `data-action-workflow-select-menu="template" data-action-workflow-template-menu="${action.id}"`,
			disabled: templateMenuOptions.length === 0,
		})
		: renderTemplateDisplayMenu(action);
	const triggerControl = action.canBindToTriggers
		? [...action.triggerTokens, null].map((token) => renderInspectorSelectField({
			selectAttributes: `data-action-workflow-trigger="${action.id}" data-action-workflow-trigger-current="${token ?? ''}"`,
			nativeOptions: `<option value=""${token === null ? ' selected' : ''}>${token ? '解除此触发' : action.triggerTokens.length ? '添加触发' : '无触发'}</option>
				${renderTriggerSourceOptgroup('user', token)}
				${action.stateGroupId === 'free-activity' ? renderTriggerSourceOptgroup('scheduler', token) : ''}
				${renderTriggerSourceOptgroup('ai', token)}`,
			menuOptions: triggerSelectMenuOptions(action, token),
			currentValue: token ?? '',
			ariaLabel: token ? '触发方式' : '添加触发',
			menuAttribute: `data-action-workflow-select-menu="trigger:${token ?? ''}" data-action-workflow-trigger-menu="${action.id}" data-action-workflow-trigger-menu-current="${token ?? ''}"`,
		})).join('')
		: `<span class="pet-ui-field__hint">这个动作组暂不支持触发绑定。</span>`;

	return `
		<section class="pet-action-workflow__inspector-section" aria-label="行为参数">
			<h4>行为参数</h4>
			<label class="pet-ui-field">
				<div class="pet-ui-field__header">
					<span class="pet-ui-field__title">${hasClip ? '静图停留时长' : '停留时长'}</span>
					${durationOutput}
				</div>
				${durationControl}
				${action.triggerTokens.includes('pet-hover') ? '<span class="pet-ui-field__hint">鼠标移开后结束悬停，不受停留时长限制。</span>' : ''}
			</label>
			<label class="pet-ui-field">
				<div class="pet-ui-field__header">
					<span class="pet-ui-field__title">${hasClip ? '静图模板' : '动作模板'}</span>
				</div>
				${templateControl}
				${action.canEditTemplate && action.templateHint ? `<span class="pet-ui-field__hint">${action.templateHint}</span>` : ''}
			</label>
			<label class="pet-ui-field">
				<div class="pet-ui-field__header">
					<span class="pet-ui-field__title">触发方式</span>
				</div>
				${triggerControl}
			</label>
			${renderInspectorSpeechPoolSection(data, action, editable)}
			${action.playbackLabel ? `
				<label class="pet-ui-field">
					<div class="pet-ui-field__header">
						<span class="pet-ui-field__title">播放类型</span>
					</div>
					<output>${action.playbackLabel}</output>
					<span class="pet-ui-field__hint">播放类型由当前动作模板决定，不在这里单独修改。</span>
				</label>
			` : ''}
			</section>
	`;
}

function lineEditorOptions(action: PetActionWorkflowActionGroup, editable: boolean, showClipTimeline: boolean): ActionLineEditorOptions {
	return {
		action, editable, showClipTimeline,
		select(name, index, label, value, options) {
			return renderInspectorSelectField({
				selectAttributes: `data-action-${name}="${index}"`,
				nativeOptions: options.map(option => `<option value="${escapeHtml(option.value)}"${option.value === value ? ' selected' : ''}>${escapeHtml(option.label)}</option>`).join(''),
				menuOptions: options,
				currentValue: value,
				ariaLabel: label,
				menuAttribute: `data-action-workflow-select-menu="${name}-${index}"`,
				disabled: !editable,
			});
		},
	};
}

function renderInspectorTriggerBinding(
	data: ActionWorkflowWorkspaceData,
	group: WorkflowStateGroup,
	chain: WorkflowChain,
	editable: boolean,
): string {
	const token = chain.trigger.token;
	if (!token) {
		return '';
	}

	if (token === 'scheduler.free-activity') {
		return `
			<section class="pet-action-workflow__inspector-section" aria-label="触发绑定">
				<h4>触发绑定</h4>
				<p class="pet-action-workflow__bind-hint">绑定后，自由活动状态组的全部动作参与空闲随机播放。</p>
				<div class="pet-action-workflow__inspector-actions">
					<button type="button" class="pet-ui-button pet-ui-button--primary" data-action-workflow-bind-pool="${token}"${editable ? '' : ' disabled'}>绑定随机活动池</button>
				</div>
			</section>
		`;
	}

	const orderedCandidates = [
		...data.viewModel.bindableActionGroups.filter((candidate) => candidate.stateGroupId === group.id),
		...data.viewModel.bindableActionGroups.filter((candidate) => candidate.stateGroupId !== group.id),
	];
	if (orderedCandidates.length === 0) {
		return `
			<section class="pet-action-workflow__inspector-section" aria-label="触发绑定">
				<h4>触发绑定</h4>
				<p class="pet-action-workflow__bind-hint">当前套组没有可绑定的动作组。</p>
			</section>
		`;
	}

	const defaultSelectedId = orderedCandidates[0]?.id ?? null;
	const candidatesByStateGroup = new Map<PetActionEditorStateGroupId, PetActionWorkflowBindableActionGroup[]>();
	for (const candidate of orderedCandidates) {
		const list = candidatesByStateGroup.get(candidate.stateGroupId) ?? [];
		list.push(candidate);
		candidatesByStateGroup.set(candidate.stateGroupId, list);
	}

	return `
		<section class="pet-action-workflow__inspector-section" aria-label="触发绑定">
			<h4>触发绑定</h4>
			<label class="pet-ui-field">
				<div class="pet-ui-field__header">
					<span class="pet-ui-field__title">目标动作组</span>
				</div>
				${renderInspectorSelectField({
					selectAttributes: 'data-action-workflow-bind-target',
					nativeOptions: [...candidatesByStateGroup.values()].map((candidatesInGroup) => `
						<optgroup label="${candidatesInGroup[0]?.stateGroupLabel ?? ''}">
							${candidatesInGroup.map((candidate) => `<option value="${escapeHtml(candidate.id)}"${candidate.id === defaultSelectedId ? ' selected' : ''}>${escapeHtml(candidate.name)}</option>`).join('')}
						</optgroup>
					`).join(''),
					menuOptions: [...candidatesByStateGroup.values()].flatMap((candidatesInGroup) =>
						candidatesInGroup.map((candidate) => ({
							value: candidate.id,
							label: candidate.name,
							group: candidatesInGroup[0]?.stateGroupLabel ?? '',
						})),
					),
					currentValue: defaultSelectedId ?? '',
					ariaLabel: '目标动作组',
					menuAttribute: 'data-action-workflow-select-menu="bind-target" data-action-workflow-bind-target-menu',
					disabled: !editable,
				})}
				<span class="pet-ui-field__hint">绑定后由该动作组响应「${chain.trigger.name}」，原绑定动作组自动解绑。</span>
			</label>
			<div class="pet-action-workflow__inspector-actions">
				<button type="button" class="pet-ui-button pet-ui-button--primary" data-action-workflow-bind-trigger="${token}"${editable ? '' : ' disabled'}>绑定触发</button>
			</div>
		</section>
	`;
}

/**
 * 未连接动作的头部异常标记。已绑定动作的触发入口由行为参数的触发方式选择器
 * 承接，未绑定触发由绑定区自身说明，头部不再逐入口重复；「未连接」在画布节点上
 * 不显示状态 chip（仅 warning / danger 显示），是唯一仍提供增量信息的标记。
 */
function renderInspectorDisconnectedChip(chains: WorkflowChain[], isUnboundAction: boolean): string {
	if (isUnboundAction || chains.length > 0) return '';
	return `<ul class="pet-action-workflow__inspector-triggers" aria-label="动作状态" data-action-workflow-inspector-triggers><li><span class="pet-ui-tag pet-action-workflow__chip" data-tone="neutral">未连接</span></li></ul>`;
}

export function renderInspector(
	data: ActionWorkflowWorkspaceData,
	group: WorkflowStateGroup,
	action: PetActionWorkflowActionGroup,
	editable: boolean,
	showClipTimeline = editable,
): string {
	const chains = group.chains.filter((chain) => chain.action.id === action.id);
	const isUnboundAction = !group.actions.some((candidate) => candidate.id === action.id);
	const selectedNode = isUnboundAction ? 'trigger' : 'action';

	return `
		<aside class="pet-action-workflow__inspector" aria-label="所选对象属性" data-action-workflow-inspector data-action-workflow-selected="${selectedNode}">
			<header class="pet-action-workflow__inspector-header">
				<div>
					<h3>${escapeHtml(isUnboundAction ? chains[0]?.trigger.name ?? action.name : action.name)}</h3>
					${renderInspectorDisconnectedChip(chains, isUnboundAction)}
				</div>
				<div class="pet-action-workflow__inspector-chips">
					${isUnboundAction ? '' : renderBlueprintActionTemplateBadge(action)}
					<button type="button" class="pet-ui-icon-button" aria-label="关闭属性" title="关闭属性" data-action-workflow-inspector-close>×</button>
					${editable && !isUnboundAction && action.canDelete ? `<details class="pet-action-workflow__action-menu" data-action-workflow-action-menu><summary class="pet-ui-menu-trigger" aria-label="动作组更多操作" title="动作组更多操作">⋯</summary><div class="pet-ui-menu"><button class="pet-ui-menu__item pet-ui-menu__item--danger" type="button" data-destructive="true" data-action-workflow-delete="${action.id}">删除动作组</button></div></details>` : ''}
				</div>
			</header>
			${isUnboundAction ? renderInspectorTriggerBinding(data, group, chains[0], editable) : `
				${renderBlueprintActionRepairHint(action)}
				<section class="pet-action-workflow__inspector-section" aria-label="动作素材">
					<div class="pet-action-workflow__section-heading"><h4>动作素材 · ${action.enabledCount} / ${action.materialCount} 启用</h4>${editable ? `<button type="button" class="pet-ui-button pet-ui-button--ghost" data-action-workflow-edit-assets="${action.id}">管理素材</button>` : ''}</div>
					<ul class="pet-action-workflow__material-list">
						${action.materials.length > 0 ? action.materials.map((material, index) => renderInspectorMaterialCard(material, action.name, index)).join('') : renderInspectorEmptyMaterials()}
					</ul>
				</section>
				${renderActionLineEditor(lineEditorOptions(action, editable, showClipTimeline))}
				${editable ? `<details class="pet-action-workflow__inspector-section pet-action-workflow__action-display-editor" data-action-workflow-display-editor>
					<summary>基本资料</summary>
					<label class="pet-action-workflow__display-field" for="action-workflow-display-name-${escapeHtml(action.id)}">动作组名称
						<input id="action-workflow-display-name-${escapeHtml(action.id)}" class="pet-ui-input" data-action-workflow-display-name="${escapeHtml(action.id)}" value="${escapeHtml(action.name)}" maxlength="80" />
					</label>
					<label class="pet-action-workflow__display-field" for="action-workflow-display-description-${escapeHtml(action.id)}">描述
						<textarea id="action-workflow-display-description-${escapeHtml(action.id)}" class="pet-ui-input" data-action-workflow-display-description="${escapeHtml(action.id)}" rows="2" maxlength="240">${escapeHtml(action.description)}</textarea>
						<span class="pet-ui-field__hint">启用桌宠互动后，聊天可以用这段公开描述理解刚才的动作。</span>
					</label>
					<div class="pet-action-workflow__display-actions">
						<button type="button" class="pet-ui-button pet-ui-button--ghost" data-action-workflow-display-cancel>取消</button>
						<button type="button" class="pet-ui-button pet-ui-button--primary" data-action-workflow-display-save="${escapeHtml(action.id)}">保存</button>
					</div>
				</details>` : ''}
				${renderInspectorBehaviorSection(data, action, editable)}
				${renderBlueprintActionInspectorInfo(action, editable)}
				<div class="pet-action-workflow__inspector-actions" role="toolbar" aria-label="动作操作">
					<button type="button" class="pet-ui-button pet-ui-button--primary" data-action-workflow-preview-action="${action.id}"${action.enabledCount > 0 ? '' : ' disabled title="没有启用素材"'}>试演动作</button>
						<button type="button" class="pet-ui-button pet-ui-button--ghost" data-action-workflow-view-template="${action.id}">查看动作模板</button>
				</div>
			`}
		</aside>
	`;
}

export function inspectorAction(group: WorkflowStateGroup, selectedId: string): PetActionWorkflowActionGroup | undefined {
	return group.actions.find((action) => action.id === selectedId)
		?? group.chains.find((chain) => chain.action.id === selectedId)?.action;
}

/** Bind the selected action's editable controls to the workspace's existing events. */
export function createBlueprintInspectorControls(
	host: HTMLElement,
	inspectorHost: HTMLElement,
	data: ActionWorkflowWorkspaceData,
	editable: boolean,
	currentGroup: () => WorkflowStateGroup,
	showClipTimeline = editable,
) {
	// Inspector 内的自绘选择菜单随选中对象重绘重建：每次重绘先 dispose 上一批
	// controller（连带 document 级外点 / 滚动监听），再为新 DOM 重新挂载。
	let inspectorSelectMenus: SelectMenuController | null = null;
	let lineEditorCleanup: (() => void) | null = null;
	const disposeInspectorSelectMenus = (): void => {
		inspectorSelectMenus?.dispose();
		inspectorSelectMenus = null;
	};
	const disposeLineEditor = (): void => {
		lineEditorCleanup?.();
		lineEditorCleanup = null;
	};
	// 弹层位于 overflow:auto 的 inspector 卡片内，按卡片可视空间决定向下 / 向上展开并限高。
	const fitInspectorSelectMenu = (menu: HTMLElement): void => {
		const list = menu.querySelector<HTMLElement>('.pet-ui-select-menu__list');
		if (!list) return;
		const bounds = inspectorHost.getBoundingClientRect();
		const anchor = menu.getBoundingClientRect();
		// 卡片本身常常高于视口：可用空间取「卡片 ∩ 视口」；锚点超出视口时按视口收口，
		// 避免焦点恢复等无鼠标路径下弹层向视口外溢出。
		const below = Math.max(0, Math.min(bounds.bottom, window.innerHeight) - anchor.bottom - 6);
		const above = Math.max(0, Math.min(anchor.top, window.innerHeight) - Math.max(bounds.top, 0) - 6);
		const wasHidden = list.hidden;
		list.hidden = false;
		const preferredHeight = Math.min(220, list.scrollHeight);
		list.hidden = wasHidden;
		const openingUp = below < preferredHeight && above > below;
		menu.classList.toggle('is-opening-up', openingUp);
		menu.style.setProperty('--pet-ui-select-menu-list-max-height', `${Math.min(220, openingUp ? above : below)}px`);
	};
	const mountInspectorSelectMenus = (): void => {
		disposeInspectorSelectMenus();
		const menus = Array.from(inspectorHost.querySelectorAll<HTMLElement>('[data-action-workflow-select-menu]'));
		if (menus.length === 0) return;
		inspectorSelectMenus = createSelectMenuController({
			menus,
			dismissOnOutsidePointerDown: true,
			dismissOnScroll: true,
		});
		for (const menu of menus) {
			inspectorSelectMenus.mountSelectMenu({
				menu,
				select: menu.closest('.pet-action-workflow__select-field')?.querySelector<HTMLSelectElement>('select') ?? null,
				onBeforeOpen: () => fitInspectorSelectMenu(menu),
			});
		}
	};

	const mountLineEditor = (): void => {
		const editor = inspectorHost.querySelector<HTMLElement>('[data-action-line-editor]');
		const action = currentGroup().actions.find(item => item.id === editor?.dataset.actionLineEditor);
		if (!editor || !action) return;
		const actionGroupId = action.id;
		lineEditorCleanup = mountActionLineEditor(editor, lineEditorOptions(action, editable, showClipTimeline), {
			refreshMenus: mountInspectorSelectMenus,
			onSave(change) {
				const detail: ActionWorkflowLinesUpdateDetail = { actionGroupId, ...change };
				host.dispatchEvent(new CustomEvent(ACTION_WORKFLOW_LINES_EVENT, { bubbles: true, detail }));
				return detail.saving ?? Promise.resolve('error');
			},
			onTrial(line, cueIndex) {
				host.dispatchEvent(new CustomEvent<ActionWorkflowLineTrialDetail>(ACTION_WORKFLOW_LINE_TRIAL_EVENT, {
					bubbles: true, detail: { actionGroupId, line, cueIndex },
				}));
			},
			onEditClip(opener, materialId) {
				opener.dispatchEvent(new CustomEvent<ActionWorkflowEditClipDetail>(ACTION_WORKFLOW_EDIT_CLIP_EVENT, {
					bubbles: true, detail: { actionGroupId, materialId },
				}));
			},
		});
	};

	const renderSelection = (group: WorkflowStateGroup, action: PetActionWorkflowActionGroup | undefined): void => {
		// 重绘替换整个 inspector DOM；焦点落在自绘菜单内时记录菜单键，重绘后回到同一控件。
		const focusedMenuKey = document.activeElement instanceof HTMLElement && inspectorHost.contains(document.activeElement)
			? document.activeElement.closest<HTMLElement>('[data-action-workflow-select-menu]')?.dataset.actionWorkflowSelectMenu ?? null
			: null;
		disposeInspectorSelectMenus();
		disposeLineEditor();
		inspectorHost.hidden = !action;
		if (!action) {
			inspectorHost.innerHTML = '';
			return;
		}
		inspectorHost.innerHTML = renderInspector(data, group, action, editable, showClipTimeline);
		mountInspectorSelectMenus();
		mountLineEditor();
		if (focusedMenuKey) {
			const menu = Array.from(inspectorHost.querySelectorAll<HTMLElement>('[data-action-workflow-select-menu]'))
				.find((candidate) => candidate.dataset.actionWorkflowSelectMenu === focusedMenuKey);
			menu?.querySelector<HTMLButtonElement>('[data-select-menu-trigger]')?.focus({ preventScroll: true });
		}
	};
	mountInspectorSelectMenus();
	mountLineEditor();

	const dispatchBehaviorUpdate = (detail: ActionWorkflowBehaviorUpdateDetail): void => {
		host.dispatchEvent(new CustomEvent(ACTION_WORKFLOW_BEHAVIOR_EVENT, {
			bubbles: true,
			detail,
		}));
	};
	const dispatchTriggerUpdate = (detail: ActionWorkflowTriggerUpdateDetail): void => {
		host.dispatchEvent(new CustomEvent(ACTION_WORKFLOW_TRIGGER_EVENT, {
			bubbles: true,
			detail,
		}));
	};
	const dispatchSpeechPoseUpdate = (detail: ActionWorkflowSpeechPoseUpdateDetail): void => {
		host.dispatchEvent(new CustomEvent(ACTION_WORKFLOW_SPEECH_POSE_EVENT, {
			bubbles: true,
			detail,
		}));
	};
	const resolveInspectorActionName = (actionGroupId: string): string =>
		currentGroup().actions.find((candidate) => candidate.id === actionGroupId)?.name ?? actionGroupId;

	const handleInspectorInput = (event: Event): void => {
		if (!editable) return;
		const input = event.target instanceof HTMLInputElement && event.target.matches('[data-action-workflow-duration]')
			? event.target
			: null;
		if (!input) return;
		const actionGroupId = input.dataset.actionWorkflowDuration!;
		const durationMs = clampRestDurationMs(Number(input.value));
		const output = inspectorHost.querySelector<HTMLOutputElement>(`[data-action-workflow-duration-output="${actionGroupId}"]`);
		if (output) {
			output.textContent = formatDurationControlLabel(durationMs);
		}
		dispatchBehaviorUpdate({
			actionGroupId,
			actionName: resolveInspectorActionName(actionGroupId),
			kind: 'duration',
			patch: { durationMs },
			phase: 'preview',
		});
	};

	const handleInspectorChange = (event: Event): void => {
		if (!editable) return;
		const target = event.target;
		if (target instanceof HTMLInputElement && target.matches('[data-action-workflow-duration]')) {
			const actionGroupId = target.dataset.actionWorkflowDuration!;
			const rawDurationMs = Number(target.value);
			const durationMs = clampRestDurationMs(rawDurationMs);
			const corrected = rawDurationMs !== durationMs;
			target.value = String(durationMs);
			const templateSelect = inspectorHost.querySelector<HTMLSelectElement>(`[data-action-workflow-template="${actionGroupId}"]`);
			dispatchBehaviorUpdate({
				actionGroupId,
				actionName: resolveInspectorActionName(actionGroupId),
				kind: 'duration',
				patch: {
					durationMs,
					...(templateSelect ? { selectedAppliedActionId: templateSelect.value || null } : {}),
				},
				phase: 'commit',
				corrected,
			});
			return;
		}
		if (target instanceof HTMLSelectElement && target.matches('[data-action-workflow-template]')) {
			const actionGroupId = target.dataset.actionWorkflowTemplate!;
			const durationInput = inspectorHost.querySelector<HTMLInputElement>(`[data-action-workflow-duration="${actionGroupId}"]`);
			dispatchBehaviorUpdate({
				actionGroupId,
				actionName: resolveInspectorActionName(actionGroupId),
				kind: 'template',
				patch: {
					...(durationInput ? { durationMs: clampRestDurationMs(Number(durationInput.value)) } : {}),
					selectedAppliedActionId: target.value || null,
				},
				phase: 'commit',
				templateLabel: target.selectedOptions[0]?.textContent?.trim(),
			});
			return;
		}
		if (target instanceof HTMLSelectElement && target.matches('[data-action-workflow-trigger]')) {
			const actionGroupId = target.dataset.actionWorkflowTrigger!;
			const previousToken = (target.dataset.actionWorkflowTriggerCurrent || null) as PetTriggerToken | null;
			const nextToken = (target.value || null) as PetTriggerToken | null;
			if (previousToken === nextToken) return;
			dispatchTriggerUpdate({
				actionGroupId,
				previousToken,
				nextToken,
				nextActionGroupId: nextToken === 'scheduler.free-activity'
					? SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID
					: nextToken ? actionGroupId : null,
				label: resolveInspectorActionName(actionGroupId),
			});
			return;
		}
		if (target instanceof HTMLSelectElement && target.matches('[data-action-workflow-speech-pose-frequency]')) {
			// 频率只改套组 speechPose.frequency；没有配置时由控制台按 no-op 处理。
			if (!PET_SPEECH_POSE_FREQUENCIES.includes(target.value as PetSpeechPoseFrequency)) return;
			dispatchSpeechPoseUpdate({ frequency: target.value as PetSpeechPoseFrequency });
		}
	};

	const handleDisplayEditorClick = (event: Event): void => {
		if (!editable || !(event.target instanceof HTMLElement)) return;
		const cancel = event.target.closest<HTMLButtonElement>('[data-action-workflow-display-cancel]');
		if (cancel) {
			const editor = cancel.closest<HTMLDetailsElement>('[data-action-workflow-display-editor]');
			const nameInput = editor?.querySelector<HTMLInputElement>('[data-action-workflow-display-name]');
			const descriptionInput = editor?.querySelector<HTMLTextAreaElement>('[data-action-workflow-display-description]');
			const actionId = nameInput?.dataset.actionWorkflowDisplayName;
			const action = actionId ? inspectorAction(currentGroup(), actionId) : undefined;
			if (action && nameInput && descriptionInput) {
				nameInput.value = action.name;
				descriptionInput.value = action.description;
			}
			if (editor) editor.open = false;
			return;
		}

		const save = event.target.closest<HTMLButtonElement>('[data-action-workflow-display-save]');
		if (!save) return;
		const editor = save.closest<HTMLDetailsElement>('[data-action-workflow-display-editor]');
		const nameInput = editor?.querySelector<HTMLInputElement>('[data-action-workflow-display-name]');
		const descriptionInput = editor?.querySelector<HTMLTextAreaElement>('[data-action-workflow-display-description]');
		const actionId = save.dataset.actionWorkflowDisplaySave;
		const action = actionId ? inspectorAction(currentGroup(), actionId) : undefined;
		if (!action || !nameInput || !descriptionInput) return;
		const name = nameInput.value.trim();
		if (!name) {
			nameInput.focus();
			return;
		}
		dispatchBehaviorUpdate({
			actionGroupId: action.id,
			actionName: action.name,
			kind: 'display',
			patch: { name, description: descriptionInput.value.trim() },
			phase: 'commit',
		});
		if (editor) editor.open = false;
	};

	return {
		renderSelection,
		handleInput: handleInspectorInput,
		handleChange: handleInspectorChange,
		handleDisplayClick: handleDisplayEditorClick,
		dispatchTriggerUpdate,
		dispatchSpeechPoseUpdate,
		dispose: () => { disposeInspectorSelectMenus(); disposeLineEditor(); },
	};
}
