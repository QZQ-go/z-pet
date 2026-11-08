import { escapeHtml } from '../console/rendering';
import type { PetActionWorkflowActionGroup } from './pet-action-orchestration-workflow-view-model';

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
 * 触发入口由标题下方的 chips 承担，模板与停留时长由可编辑的行为参数承担，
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
