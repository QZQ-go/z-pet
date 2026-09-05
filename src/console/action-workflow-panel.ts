import type { PetVisualSlot } from "../asset-store/pet-appearance";
import type { PetTriggerBindings } from "../state/pet-trigger-bindings";
import {
	createDesktopPetActionEditorModel,
	type PetActionGroupSetting,
	type PetActionEditorCreatedActionGroupInput,
	type PetActionEditorSuiteActionGroupInput,
} from "../suite/pet-action-editor-model";
import { createPetActionOrchestrationWorkflowViewModel } from "../playground/pet-action-orchestration-workflow-view-model";
import { escapeHtml } from "./rendering";

export interface RenderActionWorkflowPanelOptions {
	suiteName: string;
	appearanceSources: Partial<Record<PetVisualSlot, string>>;
	actionEditorActionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
	actionGroups?: PetActionEditorSuiteActionGroupInput[];
	createdActionGroups: PetActionEditorCreatedActionGroupInput[];
	actionGroupMaterialPools?: Parameters<typeof createDesktopPetActionEditorModel>[0]["actionGroupMaterialPools"];
	removedActionEditorActionGroupIds: string[];
	triggerBindings: PetTriggerBindings;
}

function toneClass(tone: string): string {
	return tone === "positive" || tone === "warning" || tone === "danger" ? tone : "neutral";
}

function renderWorkflowCanvas(group: ReturnType<typeof createPetActionOrchestrationWorkflowViewModel>["stateGroups"][number]): string {
	const width = 860;
	const rowHeight = 92;
	const height = Math.max(220, 64 + group.chains.length * rowHeight);
	const hub = { x: 28, y: Math.round(height / 2) - 38, width: 190, height: 76 };
	const actionX = 555;
	const portY = 36;
	const fromX = hub.x + hub.width;
	const fromY = hub.y + hub.height / 2;
	return `
		<div class="pet-action-workflow-console__canvas" data-action-workflow-console-canvas>
			<div class="pet-action-workflow-console__canvas-toolbar"><strong>动作线路画布</strong><span>出发点 → 动作组 → 回落目标</span></div>
			<div class="pet-action-workflow-console__canvas-viewport">
				<div class="pet-action-workflow-console__graph" style="min-width:${width}px;height:${height}px">
					<svg viewBox="0 0 ${width} ${height}" aria-label="${escapeHtml(group.navLabel)}动作线路">
						<defs><marker id="workflow-console-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M 0 0 L 7 3.5 L 0 7 z" /></marker></defs>
						${group.chains.map((chain, index) => {
							const y = 32 + index * rowHeight;
							const toY = y + portY;
							const bend = (actionX - fromX) / 2;
							const d = `M ${fromX} ${fromY} C ${fromX + bend} ${fromY}, ${actionX - bend} ${toY}, ${actionX} ${toY}`;
							return `<path class="pet-action-workflow-console__edge" d="${d}" marker-end="url(#workflow-console-arrow)" /><text class="pet-action-workflow-console__edge-label" x="${Math.round((fromX + actionX) / 2)}" y="${Math.round((fromY + toY) / 2) - 6}">${escapeHtml(chain.trigger.name)}</text>`;
						}).join("")}
					</svg>
					<div class="pet-action-workflow-console__hub" style="left:${hub.x}px;top:${hub.y}px;width:${hub.width}px;height:${hub.height}px"><small>出发点 · 状态锚点</small><strong>静息状态</strong><span>默认回落目标</span></div>
					${group.chains.map((chain, index) => {
						const y = 32 + index * rowHeight;
						return `<div class="pet-action-workflow-console__node" style="left:${actionX}px;top:${y}px"><span class="pet-action-workflow-console__node-port" aria-hidden="true"></span>${chain.action.coverSrc ? `<img src="${escapeHtml(chain.action.coverSrc)}" alt="" />` : `<span class="pet-action-workflow-console__node-image--empty" aria-hidden="true"></span>`}<div><small>${escapeHtml(chain.trigger.name)}</small><strong>${escapeHtml(chain.action.name)}</strong><span>${escapeHtml(chain.action.template)} · ${escapeHtml(chain.action.duration)}</span></div><em data-tone="${toneClass(chain.action.tone)}">${escapeHtml(chain.action.statusLabel)}</em></div>`;
			}).join("")}
				</div>
			</div>
		</div>
	`.trim();
}

export function renderActionWorkflowPanel(options: RenderActionWorkflowPanelOptions): string {
	const model = createDesktopPetActionEditorModel({
		appearanceSources: options.appearanceSources,
		actionGroupSettings: options.actionEditorActionGroupSettings,
		actionGroups: options.actionGroups,
		createdActionGroups: options.createdActionGroups,
		actionGroupMaterialPools: options.actionGroupMaterialPools,
		removedActionEditorActionGroupIds: options.removedActionEditorActionGroupIds,
	});
	const viewModel = createPetActionOrchestrationWorkflowViewModel({
		suiteName: options.suiteName,
		model,
		triggerBindings: options.triggerBindings,
	});
	const totalChains = viewModel.stateGroups.reduce((count, group) => count + group.chains.length, 0);
	const activeGroup = viewModel.stateGroups.find((group) => group.id === "user-feedback") ?? viewModel.stateGroups[0];

	return `
		<section class="pet-action-workflow-console" data-action-workflow-console-root>
			<div class="pet-ui-status-strip pet-action-workflow-console__status" data-action-workflow-console-status>
				<span class="pet-ui-status-strip__label">迁移第一波</span>
				<span class="pet-ui-status-strip__meta">当前套组 · ${escapeHtml(options.suiteName)} · ${totalChains} 条线路</span>
			</div>
			<div class="pet-action-workflow-console__intro">
				<div>
					<p class="pet-action-workflow-console__kicker">Active suite projection</p>
					<h2>先看懂触发到回落，再进入编辑</h2>
					<p>这一页先接入当前套组的真实动作组与 trigger binding，编辑控件继续沿用现有动作编辑入口。</p>
				</div>
				<div class="pet-action-workflow-console__intro-actions">
					<a class="pet-ui-button pet-ui-button--ghost pet-console-button" href="?view=console&section=action-editor">进入动作编辑</a>
					<a class="pet-ui-button pet-ui-button--ghost pet-console-button" href="?view=playground&demo=action-orchestration-workflow&frame=standalone">查看交互蓝图</a>
				</div>
			</div>
			<div class="pet-action-workflow-console__state-switcher" aria-label="动作状态组">
				${viewModel.stateGroups.map((group) => `<span class="${group.id === activeGroup?.id ? "is-active" : ""}">${escapeHtml(group.navLabel)}<small>${group.chains.length} 条线路</small></span>`).join("")}
			</div>
			<div class="pet-action-workflow-console__groups" data-action-workflow-console-groups>
				${viewModel.stateGroups.map((group) => `
					<section class="pet-action-workflow-console__group${group.id === activeGroup?.id ? " pet-action-workflow-console__group--active" : " pet-action-workflow-console__group--summary"}" data-action-workflow-console-group="${escapeHtml(group.id)}"${group.id === activeGroup?.id ? " data-action-workflow-console-active=\"true\"" : ""}>
						<header>
							<div><p class="pet-action-workflow-console__group-kicker">${escapeHtml(group.navLabel)}</p><h3>${escapeHtml(group.ruleSummary)}</h3></div>
							<span class="pet-ui-tag" data-tone="neutral">${group.chains.length} 条线路</span>
						</header>
						${group.id === activeGroup?.id ? renderWorkflowCanvas(group) : `<div class="pet-action-workflow-console__summary-list">${group.chains.map((chain) => `<div class="pet-action-workflow-console__summary-row"><span>${escapeHtml(chain.trigger.name)}</span><b aria-hidden="true">→</b><strong>${escapeHtml(chain.action.name)}</strong><span class="pet-action-workflow-console__summary-fallback">↘ ${escapeHtml(chain.fallback)}</span></div>`).join("")}</div>`}
						<div class="pet-action-workflow-console__chains">
							${group.chains.map((chain) => `
								<article class="pet-action-workflow-console__chain" data-action-workflow-console-chain="${escapeHtml(chain.id)}">
									<div class="pet-action-workflow-console__chain-route"><span>${escapeHtml(chain.trigger.name)}</span><b aria-hidden="true">→</b><strong>${escapeHtml(chain.action.name)}</strong><b aria-hidden="true">↘</b><span>${escapeHtml(chain.fallback)}</span></div>
									<div class="pet-action-workflow-console__chain-meta"><span>${escapeHtml(chain.trigger.source)}</span><span>${escapeHtml(chain.action.template)} · ${escapeHtml(chain.action.duration)}</span><span class="pet-ui-tag" data-tone="${toneClass(chain.action.tone)}">${escapeHtml(chain.action.statusLabel)}</span></div>
								</article>
							`).join("")}
						</div>
					</section>
				`).join("")}
			</div>
		</section>
	`.trim();
}
