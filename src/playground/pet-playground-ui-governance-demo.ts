import type { PetPlaygroundDemoDefinition } from './pet-playground-registry';

interface UiGovernanceInventoryItem {
	name: string;
	route: string;
	strategy: string;
	css: string;
	baseline: string;
	wave: string;
	notes: string;
}

interface UiGovernanceDriftItem {
	label: string;
	detail: string;
}

const UI_GOVERNANCE_INVENTORY: UiGovernanceInventoryItem[] = [
	{
		name: '控制台',
		route: '?view=console',
		strategy: '纳入共享 shell / primitive',
		css: 'console.css, action-editor.css, console-assets-gallery.css, console-controls.css',
		baseline: 'wave0-console-desktop.png',
		wave: 'Wave 1 / 2',
		notes: '长期设置表面的主样本，优先迁移。',
	},
	{
		name: '聊天窗口',
		route: '?view=chat',
		strategy: '纳入共享 shell，消息区保持专属',
		css: 'chat.css',
		baseline: 'wave0-chat-desktop.png',
		wave: 'Wave 1 / 4',
		notes: '已复用 console token 命名，后续需要改为 ui token alias。',
	},
	{
		name: 'lab',
		route: '?view=lab',
		strategy: '仅消费 token，暂不强制接入 shell',
		css: 'lab.css',
		baseline: 'wave0-lab-desktop.png',
		wave: 'Wave 1 / 4',
		notes: '开发诊断表面，有一套近似 console 的 lab token。',
	},
	{
		name: 'playground',
		route: '?view=playground&demo=ui-governance',
		strategy: '审阅入口，消费共享 UI',
		css: 'playground.css, playground-card-refactor.css',
		baseline: 'wave0-playground-ui-governance-desktop.png',
		wave: 'Wave 0+',
		notes: '每个治理波次都在这里追加静态样本。',
	},
	{
		name: '图库详情预览',
		route: '?view=gallery-preview',
		strategy: '先消费 token，后续按用户表面评估 shell',
		css: 'gallery-preview.css',
		baseline: '暂不强制',
		wave: 'Wave 4 / 5',
		notes: '独立窗口但偏工具型，避免过早套控制台布局。',
	},
	{
		name: '主桌宠',
		route: '默认入口',
		strategy: '保持独立设计边界',
		css: 'base.css, pet-stage.css',
		baseline: '按桌宠变更单独维护',
		wave: '不纳入',
		notes: '卡片与动作运行时不接受设置表面 shell。',
	},
	{
		name: '右键菜单',
		route: '桌宠窗口右键',
		strategy: '保持独立设计边界',
		css: 'console.css 中 context menu 段落',
		baseline: '按菜单变更单独维护',
		wave: '仅共享 token',
		notes: '继续遵守 context-menu-ui-design.md。',
	},
	{
		name: '缩放底部 toolbar',
		route: '桌宠缩放编辑态',
		strategy: '保持独立设计边界',
		css: 'pet-stage.css, responsive.css',
		baseline: '按缩放变更单独维护',
		wave: '仅共享 token',
		notes: '继续遵守 resize-bottom-toolbar-design.md。',
	},
];

const UI_GOVERNANCE_DRIFT_ITEMS: UiGovernanceDriftItem[] = [
	{
		label: 'token 命名漂移',
		detail: 'chat.css 继续定义并消费 --pet-console-*；lab.css 另有同构的 --pet-lab-*。',
	},
	{
		label: '样式入口扁平',
		detail: 'styles.css 直接串联 view CSS，尚无 tokens / app-shell / primitive 层。',
	},
	{
		label: '设置表面边界待收口',
		detail: '控制台、聊天窗口和 lab 视觉语义相近，但迁移策略不同，需要先记录再提取。',
	},
	{
		label: 'playground 尚未承担治理审阅',
		detail: '现有 demo 偏功能实验，缺少专门展示 token、shell 和 primitive 的固定入口。',
	},
];

function renderInventoryRows(): string {
	return UI_GOVERNANCE_INVENTORY.map((item) => `
		<tr>
			<th scope="row">${item.name}</th>
			<td><code>${item.route}</code></td>
			<td>${item.strategy}</td>
			<td>${item.css}</td>
			<td>${item.wave}</td>
			<td>${item.notes}</td>
		</tr>
	`).join('');
}

function renderDriftItems(): string {
	return UI_GOVERNANCE_DRIFT_ITEMS.map((item) => `
		<article class="pet-playground-ui-governance__drift-card" data-ui-governance-drift-item>
			<h3>${item.label}</h3>
			<p>${item.detail}</p>
		</article>
	`).join('');
}

function renderBaselineItems(): string {
	return UI_GOVERNANCE_INVENTORY
		.filter((item) => item.baseline.endsWith('.png'))
		.map((item) => `
			<li>
				<span>${item.name}</span>
				<code>${item.baseline}</code>
			</li>
		`)
		.join('');
}

export const petPlaygroundUiGovernanceDemo: PetPlaygroundDemoDefinition = {
	id: 'ui-governance',
	label: 'UI 治理',
	description: 'Wave 0 表面清单、迁移边界和后续 token / shell 审阅入口。',
	render: () => `
		<section class="pet-playground-demo pet-playground-ui-governance" data-ui-governance-demo-root>
			<header class="pet-playground-ui-governance__hero">
				<p class="pet-playground-demo__eyebrow">UI Governance · Wave 0</p>
				<h2 class="pet-playground-demo__title">治理入口与表面清单</h2>
				<p class="pet-playground-demo__copy">先把长期设置表面、独立设计边界和截图基线固定下来，再进入共享 token 提取。</p>
			</header>

			<section class="pet-playground-ui-governance__section" aria-labelledby="ui-governance-inventory-title">
				<div class="pet-playground-ui-governance__section-header">
					<div>
						<p class="pet-playground-ui-governance__kicker">Inventory</p>
						<h3 id="ui-governance-inventory-title">表面治理策略</h3>
					</div>
					<span class="pet-playground-ui-governance__badge">8 surfaces</span>
				</div>
				<div class="pet-playground-ui-governance__table-wrap">
					<table class="pet-playground-ui-governance__table">
						<thead>
							<tr>
								<th scope="col">表面</th>
								<th scope="col">入口</th>
								<th scope="col">治理策略</th>
								<th scope="col">主要 CSS</th>
								<th scope="col">首轮波次</th>
								<th scope="col">备注</th>
							</tr>
						</thead>
						<tbody>
							${renderInventoryRows()}
						</tbody>
					</table>
				</div>
			</section>

			<section class="pet-playground-ui-governance__grid" aria-labelledby="ui-governance-drift-title">
				<div class="pet-playground-ui-governance__section pet-playground-ui-governance__section--compact">
					<div class="pet-playground-ui-governance__section-header">
						<div>
							<p class="pet-playground-ui-governance__kicker">Drift</p>
							<h3 id="ui-governance-drift-title">明显偏移项</h3>
						</div>
					</div>
					<div class="pet-playground-ui-governance__drift-grid">
						${renderDriftItems()}
					</div>
				</div>

				<div class="pet-playground-ui-governance__section pet-playground-ui-governance__section--compact">
					<div class="pet-playground-ui-governance__section-header">
						<div>
							<p class="pet-playground-ui-governance__kicker">Baselines</p>
							<h3>截图基线</h3>
						</div>
					</div>
					<ul class="pet-playground-ui-governance__baseline-list">
						${renderBaselineItems()}
					</ul>
				</div>
			</section>
		</section>
	`.trim(),
	setup: () => () => {},
};
