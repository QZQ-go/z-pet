import { escapeHtml } from '../console/rendering';
import type { PetActionWorkflowActionGroup } from './pet-action-orchestration-workflow-view-model';

const TEMPLATE_COMPATIBILITY_LABELS: Record<PetActionWorkflowActionGroup['templateCompatibility'], string> = {
	'system-default': '系统默认',
	compatible: '兼容当前姿态',
	fallback: '模板回退',
};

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
 * Render the read-only, high-density part of the blueprint inspector.
 * Editing controls and the existing action-template route remain owned by the
 * workflow page; this block only projects the same action facts at a glance.
 */
export function renderBlueprintActionInspectorSummary(
	action: PetActionWorkflowActionGroup,
	groupLabel: string,
): string {
	const compatibilityLabel = TEMPLATE_COMPATIBILITY_LABELS[action.templateCompatibility];
	const repairDirection = resolveRepairDirection(action);
	const effectLabel = action.effectSummary ? '已配置动效' : '暂无动效信息';
	const technicalRows = [
		renderSummaryRow('模板 id', action.templateId ?? '—'),
		renderSummaryRow('基础姿态槽位', action.templateBaseSlot ?? '—'),
		renderSummaryRow('所需动作时长', formatMotionDuration(action.requiredMotionDurationMs)),
		renderSummaryRow('回落目标', action.fallback),
		action.triggerTokens.length > 0
			? renderSummaryRow('触发绑定', `${action.triggerTokens.length} 个`, action.triggerTokens.join(' · '))
			: renderSummaryRow('触发绑定', '未连接'),
		action.effectSummary
			? renderSummaryRow('动效 token', action.effectSummary)
			: '',
	].join('');

	return `
		<section class="pet-action-workflow__inspector-section pet-action-workflow__blueprint-action-inspector" aria-label="动作模板摘要" data-action-workflow-blueprint-action-inspector>
			<div class="pet-action-workflow__section-heading">
				<h4>动作模板摘要</h4>
				<span class="pet-ui-tag pet-action-workflow__chip" data-tone="${action.templateCompatibility === 'fallback' ? 'warning' : 'neutral'}">${escapeHtml(compatibilityLabel)}</span>
			</div>
			<ul class="pet-action-workflow__summary-rows">
				${renderSummaryRow('模板', action.template, groupLabel)}
				${renderSummaryRow('播放类型', action.playbackLabel ?? '未注册')}
				${renderSummaryRow('动效组成', effectLabel)}
				${renderSummaryRow('动作组停留', action.duration)}
			</ul>
			${repairDirection ? `<p class="pet-action-workflow__inspector-repair" role="status"><strong>${escapeHtml(action.templateFailureReason ? '模板暂时回退' : action.enabledCount === 0 ? '当前没有可试演素材' : '尚未选择动作模板')}</strong><span>${escapeHtml(repairDirection)}</span></p>` : ''}
			<details class="pet-ui-disclosure pet-action-workflow__inspector-technical" data-action-workflow-template-details>
				<summary>查看动作技术信息</summary>
				<ul class="pet-action-workflow__summary-rows">${technicalRows}</ul>
			</details>
		</section>
	`.trim();
}
