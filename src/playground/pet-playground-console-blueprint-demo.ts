import petIdleUrl from '../assets/pet-xiaoz-idle.webp';
import petWorkingUrl from '../assets/pet-xiaoz-working.webp';
import petHeadPatUrl from '../assets/pet-xiaoz-feedback-head-pat.webp';
import type { PetPlaygroundDemoDefinition } from './pet-playground-registry';

type ConsoleBlueprintTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

interface ConsoleBlueprintState {
	id: string;
	navIndex: string;
	navLabel: string;
	navMeta: string;
	title: string;
	summary: string;
	status: string;
	statusTone: ConsoleBlueprintTone;
	reference: string;
	primaryAction: string;
	secondaryAction: string;
	activeSuite: string;
	aiStatus: string;
	assetCoverage: string;
	content: string;
}

interface ConsoleBlueprintMetric {
	label: string;
	value: string;
	meta: string;
	tone?: ConsoleBlueprintTone;
}

const CONSOLE_BLUEPRINT_LAYOUT_SIZES = [
	{ label: '标准', size: '1100x760', behavior: 'settings workspace split' },
	{ label: '紧凑', size: '820x620', behavior: 'stacked detail' },
	{ label: '极小', size: '560x420', behavior: 'single scroll surface' },
];

const CONSOLE_BLUEPRINT_PROVIDERS = [
	{ name: 'OpenAI Compatible', meta: '默认模型 gpt-4.1-mini', tone: 'success' as const },
	{ name: 'Anthropic', meta: '缺少 API Key', tone: 'warning' as const },
	{ name: 'Local Ollama', meta: '仅文本聊天', tone: 'info' as const },
];

const CONSOLE_BLUEPRINT_ASSET_ROWS = [
	{ title: 'idle', meta: '默认姿态 · system asset', value: 'ready', tone: 'success' as const },
	{ title: 'working-research', meta: '工作动作 · custom override', value: '2 images', tone: 'info' as const },
	{ title: 'feedback-head-pat', meta: '交互反馈 · needs review', value: 'review', tone: 'warning' as const },
	{ title: 'expression-starry-eyes', meta: 'AI 动作表情 · missing override', value: 'default', tone: 'neutral' as const },
];

function renderChip(label: string, tone: ConsoleBlueprintTone = 'neutral'): string {
	return `<span class="pet-ui-tag pet-console-blueprint__chip" data-tone="${tone}">${label}</span>`;
}

function renderLayoutSizes(): string {
	return CONSOLE_BLUEPRINT_LAYOUT_SIZES.map((item) => `
		<li class="pet-console-blueprint__size-item" data-console-blueprint-layout-size="${item.size}">
			<span>${item.label}</span>
			<strong>${item.size}</strong>
			<span>${item.behavior}</span>
		</li>
	`).join('');
}

function renderMetricGrid(metrics: ConsoleBlueprintMetric[]): string {
	return `
		<div class="pet-console-blueprint__metric-grid">
			${metrics.map((metric) => `
				<div class="pet-console-blueprint__metric" data-tone="${metric.tone ?? 'neutral'}">
					<span>${metric.label}</span>
					<strong>${metric.value}</strong>
					<small>${metric.meta}</small>
				</div>
			`).join('')}
		</div>
	`;
}

function renderProviderRows(): string {
	return CONSOLE_BLUEPRINT_PROVIDERS.map((provider) => `
		<li class="pet-ui-list-row pet-console-blueprint__provider-row" data-console-blueprint-provider-row="${provider.name}">
			<span class="pet-ui-list-row__copy">
				<span class="pet-ui-list-row__title">${provider.name}</span>
				<span class="pet-ui-list-row__meta">${provider.meta}</span>
			</span>
			${renderChip(provider.tone === 'success' ? '已连接' : provider.tone === 'warning' ? '需处理' : '可用', provider.tone)}
		</li>
	`).join('');
}

function renderAssetRows(): string {
	return CONSOLE_BLUEPRINT_ASSET_ROWS.map((row) => `
		<li class="pet-ui-list-row pet-console-blueprint__asset-row" data-console-blueprint-asset-row="${row.title}">
			<span class="pet-ui-list-row__copy">
				<span class="pet-ui-list-row__title">${row.title}</span>
				<span class="pet-ui-list-row__meta">${row.meta}</span>
			</span>
			<span class="pet-ui-list-row__value">${row.value}</span>
			${renderChip(row.value, row.tone)}
		</li>
	`).join('');
}

function renderOverviewContent(): string {
	return `
		<section class="pet-console-blueprint__workspace pet-console-blueprint__workspace--overview" aria-labelledby="console-blueprint-overview-title">
			<div class="pet-console-blueprint__summary-board" data-console-blueprint-overview-summary>
				<div class="pet-console-blueprint__object-header">
					<div>
						<p class="pet-console-blueprint__kicker">Overview</p>
						<h3 id="console-blueprint-overview-title">小智 · 当前桌宠</h3>
						<span>summary-first settings workspace</span>
					</div>
					${renderChip('Ready', 'success')}
				</div>
				${renderMetricGrid([
					{ label: '当前套组', value: '小智默认套组', meta: '系统套组 · 2 个覆盖', tone: 'success' },
					{ label: 'AI 连接', value: 'OpenAI Compatible', meta: '文本与 AI 动作', tone: 'success' },
					{ label: '动作覆盖', value: '14 / 18', meta: '3 个默认素材，1 个待审阅', tone: 'warning' },
					{ label: '图库', value: '31 images', meta: 'System 18 · User 13', tone: 'info' },
				])}
				<div class="pet-console-blueprint__next-steps">
					<h4>下一步</h4>
					<ul>
						<li class="pet-ui-list-row">
							<span class="pet-ui-list-row__copy">
								<span class="pet-ui-list-row__title">审阅摸头反馈素材</span>
								<span class="pet-ui-list-row__meta">动作编辑 · feedback-head-pat</span>
							</span>
							<button class="pet-ui-button pet-ui-button--ghost" type="button">打开</button>
						</li>
						<li class="pet-ui-list-row">
							<span class="pet-ui-list-row__copy">
								<span class="pet-ui-list-row__title">刷新模型列表</span>
								<span class="pet-ui-list-row__meta">AI 设置 · 默认连接</span>
							</span>
							<button class="pet-ui-button pet-ui-button--ghost" type="button">刷新</button>
						</li>
					</ul>
				</div>
			</div>
			<aside class="pet-console-blueprint__preview-panel" data-console-blueprint-pet-preview>
				<div class="pet-console-blueprint__preview-stage">
					<img src="${petIdleUrl}" alt="小智当前桌宠预览" />
				</div>
				<div class="pet-console-blueprint__preview-meta">
					<strong>当前窗口比例</strong>
					<span>Scale 1.00x · Divider 50%</span>
				</div>
			</aside>
		</section>
	`;
}

function renderAiSettingsContent(): string {
	return `
		<section class="pet-console-blueprint__workspace pet-console-blueprint__workspace--ai" aria-labelledby="console-blueprint-ai-title">
			<aside class="pet-console-blueprint__list-pane" data-console-blueprint-provider-list>
				<div class="pet-console-blueprint__pane-header">
					<p class="pet-console-blueprint__kicker">Providers</p>
					<h3>连接</h3>
				</div>
				<label class="pet-ui-field pet-console-blueprint__search-field">
					<span class="pet-ui-field__title">搜索连接</span>
					<input class="pet-ui-text-input" value="open" />
				</label>
				<ul class="pet-console-blueprint__row-list">
					${renderProviderRows()}
				</ul>
			</aside>
			<div class="pet-console-blueprint__detail-pane" data-console-blueprint-provider-detail>
				<div class="pet-console-blueprint__object-header">
					<div>
						<p class="pet-console-blueprint__kicker">Selected Provider</p>
						<h3 id="console-blueprint-ai-title">OpenAI Compatible</h3>
						<span>连接正常 · 默认模型 gpt-4.1-mini</span>
					</div>
					${renderChip('文本与 AI 动作', 'success')}
				</div>
				<section class="pet-console-blueprint__credential-section" aria-label="Credential section">
					<label class="pet-ui-field">
						<div class="pet-ui-field__header">
							<span class="pet-ui-field__title">连接名称</span>
							<output>主层字段</output>
						</div>
						<input class="pet-ui-text-input" value="OpenAI Compatible" />
					</label>
					<label class="pet-ui-field">
						<div class="pet-ui-field__header">
							<span class="pet-ui-field__title">API Key</span>
							<output>已保存</output>
						</div>
						<input class="pet-ui-text-input" type="password" value="saved-token" />
						<span class="pet-ui-field__hint">凭据只展示保存状态，不回填明文 secret。</span>
					</label>
					<label class="pet-ui-field">
						<div class="pet-ui-field__header">
							<span class="pet-ui-field__title">默认模型</span>
							<output>推荐</output>
						</div>
						<select class="pet-ui-select">
							<option>gpt-4.1-mini</option>
						</select>
					</label>
				</section>
				<div class="pet-console-blueprint__model-manager" data-console-blueprint-model-manager>
					<div class="pet-console-blueprint__pane-header">
						<p class="pet-console-blueprint__kicker">Model Manager</p>
						<h3>启用模型</h3>
					</div>
					<ul class="pet-console-blueprint__row-list">
						<li class="pet-ui-list-row"><span class="pet-ui-list-row__copy"><span class="pet-ui-list-row__title">gpt-4.1-mini</span><span class="pet-ui-list-row__meta">默认 · 文本与 AI 动作</span></span>${renderChip('默认', 'success')}</li>
						<li class="pet-ui-list-row"><span class="pet-ui-list-row__copy"><span class="pet-ui-list-row__title">gpt-4.1</span><span class="pet-ui-list-row__meta">手动启用</span></span>${renderChip('启用', 'info')}</li>
					</ul>
				</div>
				<details class="pet-ui-disclosure pet-console-blueprint__advanced-disclosure">
					<summary class="pet-ui-disclosure__summary">高级兼容设置</summary>
					<div class="pet-ui-disclosure__body">
						<p>兼容模式、endpoint path、HTTP status 和诊断复制默认放在这里，不进入普通设置主层。</p>
					</div>
				</details>
			</div>
		</section>
	`;
}

function renderAuthoringContent(): string {
	return `
		<section class="pet-console-blueprint__workspace pet-console-blueprint__workspace--authoring" aria-labelledby="console-blueprint-authoring-title">
			<div class="pet-console-blueprint__canvas" data-console-blueprint-authoring-preview>
				<div class="pet-console-blueprint__canvas-toolbar">
					<div>
						<p class="pet-console-blueprint__kicker">Preview</p>
						<h3 id="console-blueprint-authoring-title">动作与图库</h3>
					</div>
					${renderChip('needs review', 'warning')}
				</div>
				<div class="pet-console-blueprint__contact-sheet">
					<img src="${petIdleUrl}" alt="idle 预览" />
					<img src="${petWorkingUrl}" alt="working 预览" />
					<img src="${petHeadPatUrl}" alt="head pat 预览" />
				</div>
			</div>
			<aside class="pet-console-blueprint__inspector" data-console-blueprint-authoring-inspector>
				<div class="pet-console-blueprint__pane-header">
					<p class="pet-console-blueprint__kicker">Coverage</p>
					<h3>素材使用</h3>
				</div>
				<ul class="pet-console-blueprint__row-list">
					${renderAssetRows()}
				</ul>
				<div class="pet-console-blueprint__inspector-actions">
					<button class="pet-ui-button pet-ui-button--ghost" type="button">打开图库</button>
					<button class="pet-ui-button pet-ui-button--primary" type="button">编辑动作</button>
				</div>
			</aside>
		</section>
	`;
}

function renderPetProfileContent(): string {
	return `
		<section class="pet-console-blueprint__workspace pet-console-blueprint__workspace--profile" aria-labelledby="console-blueprint-profile-title">
			<div class="pet-console-blueprint__profile-detail" data-console-blueprint-profile-detail>
				<div class="pet-console-blueprint__object-header">
					<div>
						<p class="pet-console-blueprint__kicker">Suite & Traits</p>
						<h3 id="console-blueprint-profile-title">小智默认套组</h3>
						<span>当前身份、套组、外观和行为偏好集中在一个 detail 面。</span>
					</div>
					${renderChip('active', 'success')}
				</div>
				${renderMetricGrid([
					{ label: '名字', value: '小智', meta: '桌宠身份', tone: 'info' },
					{ label: '性格', value: '轻快研究员', meta: '聊天与动作表达参考', tone: 'neutral' },
					{ label: '外观覆盖', value: '2 slots', meta: 'working / feedback', tone: 'warning' },
				])}
				<div class="pet-console-blueprint__segmented-wrap">
					<div class="pet-ui-segmented-control" role="group" aria-label="Profile detail mode">
						<button type="button" aria-pressed="true">套组</button>
						<button type="button" aria-pressed="false">属性</button>
						<button type="button" aria-pressed="false">外观</button>
					</div>
				</div>
			</div>
			<aside class="pet-console-blueprint__preview-panel">
				<div class="pet-console-blueprint__preview-stage">
					<img src="${petWorkingUrl}" alt="小智工作状态预览" />
				</div>
				<ul class="pet-console-blueprint__row-list">
					<li class="pet-ui-list-row"><span class="pet-ui-list-row__copy"><span class="pet-ui-list-row__title">导入 / 导出</span><span class="pet-ui-list-row__meta">套组包操作保持低频</span></span>${renderChip('.zpet', 'info')}</li>
					<li class="pet-ui-list-row"><span class="pet-ui-list-row__copy"><span class="pet-ui-list-row__title">缩放与分割线</span><span class="pet-ui-list-row__meta">保留真实控制台行为</span></span><span class="pet-ui-list-row__value">1.00x</span></li>
				</ul>
			</aside>
		</section>
	`;
}

function renderAdvancedContent(): string {
	return `
		<section class="pet-console-blueprint__workspace pet-console-blueprint__workspace--advanced" aria-labelledby="console-blueprint-advanced-title">
			<div class="pet-console-blueprint__detail-pane" data-console-blueprint-diagnostics>
				<div class="pet-console-blueprint__object-header">
					<div>
						<p class="pet-console-blueprint__kicker">Advanced</p>
						<h3 id="console-blueprint-advanced-title">诊断与兼容</h3>
						<span>低频工具集中到高级区，普通设置页只保留可修正摘要。</span>
					</div>
					${renderChip('脱敏复制', 'info')}
				</div>
				<div class="pet-console-blueprint__diagnostic-grid">
					<div class="pet-console-blueprint__diagnostic-card">
						<strong>本机诊断</strong>
						<span>renderer 3 条 · native ready</span>
						<button class="pet-ui-button pet-ui-button--ghost" type="button">复制</button>
					</div>
					<div class="pet-console-blueprint__diagnostic-card">
						<strong>AI 连接兼容</strong>
						<span>兼容模式、endpoint path 和最近错误</span>
						<button class="pet-ui-button pet-ui-button--ghost" type="button">查看详情</button>
					</div>
					<div class="pet-console-blueprint__diagnostic-card">
						<strong>聊天动作 trace</strong>
						<span>只展示脱敏摘要，不展示 provider payload</span>
						<button class="pet-ui-button pet-ui-button--ghost" type="button">复制</button>
					</div>
				</div>
				<details class="pet-ui-disclosure" open>
					<summary class="pet-ui-disclosure__summary">诊断详情边界</summary>
					<div class="pet-ui-disclosure__body">
						<ul class="pet-console-blueprint__row-list">
							<li class="pet-ui-list-row"><span class="pet-ui-list-row__copy"><span class="pet-ui-list-row__title">不展示</span><span class="pet-ui-list-row__meta">Authorization、query、hash、provider 原始响应</span></span>${renderChip('blocked', 'danger')}</li>
							<li class="pet-ui-list-row"><span class="pet-ui-list-row__copy"><span class="pet-ui-list-row__title">可展示</span><span class="pet-ui-list-row__meta">脱敏 API 根路径、错误类别、可修正字段</span></span>${renderChip('allowed', 'success')}</li>
						</ul>
					</div>
				</details>
			</div>
		</section>
	`;
}

const CONSOLE_BLUEPRINT_STATES: ConsoleBlueprintState[] = [
	{
		id: 'overview',
		navIndex: '01',
		navLabel: '概览',
		navMeta: 'summary · next',
		title: '控制台概览',
		summary: '把当前桌宠、AI 连接、动作覆盖、图库和下一步压缩成可扫读状态。',
		status: 'Ready',
		statusTone: 'success',
		reference: 'LobeHub container',
		primaryAction: '继续编辑',
		secondaryAction: '打开桌宠',
		activeSuite: '小智默认套组',
		aiStatus: 'OpenAI Compatible',
		assetCoverage: '14 / 18',
		content: renderOverviewContent(),
	},
	{
		id: 'ai-settings',
		navIndex: '02',
		navLabel: 'AI 设置',
		navMeta: 'provider · model',
		title: 'AI Settings Workspace',
		summary: '连接列表、当前连接详情、凭据、模型管理和高级兼容设置分层展示。',
		status: '连接正常',
		statusTone: 'success',
		reference: 'Cherry Studio detail',
		primaryAction: '测试连接',
		secondaryAction: '新增连接',
		activeSuite: '小智默认套组',
		aiStatus: '文本与 AI 动作',
		assetCoverage: '14 / 18',
		content: renderAiSettingsContent(),
	},
	{
		id: 'authoring',
		navIndex: '03',
		navLabel: '图库 / 动作',
		navMeta: 'preview · rows',
		title: 'Authoring Workspace',
		summary: '用 preview、row list 和 inspector 承接图库与动作编辑，减少同级卡片堆叠。',
		status: '1 项待审阅',
		statusTone: 'warning',
		reference: 'Open WebUI artifact',
		primaryAction: '编辑动作',
		secondaryAction: '打开图库',
		activeSuite: '小智默认套组',
		aiStatus: 'OpenAI Compatible',
		assetCoverage: '14 / 18',
		content: renderAuthoringContent(),
	},
	{
		id: 'pet-profile',
		navIndex: '04',
		navLabel: '套组 / 属性',
		navMeta: 'suite · traits',
		title: 'Pet Profile Detail',
		summary: '套组、属性和外观用 summary + detail 表达，不和概览抢主视觉。',
		status: 'active',
		statusTone: 'success',
		reference: 'control console design',
		primaryAction: '保存属性',
		secondaryAction: '导出套组',
		activeSuite: '小智默认套组',
		aiStatus: 'OpenAI Compatible',
		assetCoverage: '14 / 18',
		content: renderPetProfileContent(),
	},
	{
		id: 'advanced',
		navIndex: '05',
		navLabel: '高级',
		navMeta: 'diagnostics',
		title: 'Advanced Diagnostics',
		summary: '诊断日志、兼容详情、聊天动作 trace 和脱敏复制集中在高级区。',
		status: '低频工具',
		statusTone: 'info',
		reference: 'Open WebUI advanced',
		primaryAction: '复制诊断',
		secondaryAction: '清理记录',
		activeSuite: '小智默认套组',
		aiStatus: 'OpenAI Compatible',
		assetCoverage: '14 / 18',
		content: renderAdvancedContent(),
	},
];

function renderConsoleBlueprintNav(activeState: ConsoleBlueprintState): string {
	return CONSOLE_BLUEPRINT_STATES.map((state) => `
		<button
			class="pet-console-blueprint__nav-item"
			type="button"
			aria-pressed="${state.id === activeState.id ? 'true' : 'false'}"
			data-console-blueprint-state-nav="${state.id}"
		>
			<strong>${state.navIndex}</strong>
			<span>${state.navLabel}</span>
			<small>${state.navMeta}</small>
		</button>
	`).join('');
}

function renderConsoleBlueprintState(state: ConsoleBlueprintState): string {
	return `
		<div class="pet-console-blueprint__window" data-console-blueprint-state="${state.id}" data-console-blueprint-version="v1">
			<aside class="pet-console-blueprint__sidebar" aria-label="控制台蓝图导航">
				<div class="pet-console-blueprint__brand">
					<div class="pet-console-blueprint__brand-mark">Z</div>
					<div>
						<p class="pet-console-blueprint__kicker">Control Console</p>
						<h2>桌宠控制台</h2>
						<span>settings workspace blueprint</span>
					</div>
				</div>
				<nav class="pet-console-blueprint__nav">
					${renderConsoleBlueprintNav(state)}
				</nav>
				<ul class="pet-console-blueprint__sizes" aria-label="布局验收尺寸">
					${renderLayoutSizes()}
				</ul>
			</aside>
			<main class="pet-console-blueprint__main">
				<div class="pet-console-blueprint__topbar" data-console-blueprint-topbar>
					<div class="pet-console-blueprint__breadcrumbs">
						<span>Settings</span>
						<span>${state.navLabel}</span>
					</div>
					<div class="pet-console-blueprint__topbar-meta">
						${renderChip(state.reference, 'neutral')}
						${renderChip(state.status, state.statusTone)}
					</div>
				</div>
				<header class="pet-console-blueprint__toolbar" data-console-blueprint-toolbar>
					<div class="pet-console-blueprint__toolbar-copy">
						<p class="pet-console-blueprint__kicker">Blueprint v1</p>
						<h1>${state.title}</h1>
						<p>${state.summary}</p>
					</div>
					<div class="pet-console-blueprint__toolbar-actions">
						<button class="pet-ui-button pet-ui-button--ghost" type="button">${state.secondaryAction}</button>
						<button class="pet-ui-button pet-ui-button--primary" type="button">${state.primaryAction}</button>
					</div>
				</header>
				<div class="pet-console-blueprint__status-strip" data-console-blueprint-status-summary>
					<div class="pet-ui-status-strip">
						<span class="pet-ui-status-strip__label">当前套组</span>
						<span class="pet-ui-status-strip__meta">${state.activeSuite}</span>
					</div>
					<div class="pet-ui-status-strip">
						<span class="pet-ui-status-strip__label">AI</span>
						<span class="pet-ui-status-strip__meta">${state.aiStatus}</span>
					</div>
					<div class="pet-ui-status-strip">
						<span class="pet-ui-status-strip__label">动作覆盖</span>
						<span class="pet-ui-status-strip__meta">${state.assetCoverage}</span>
					</div>
				</div>
				${state.content}
			</main>
		</div>
	`;
}

function setupConsoleBlueprintNavigation(root: HTMLElement): () => void {
	const host = root.querySelector<HTMLElement>('[data-console-blueprint-demo-root]');
	if (!host) {
		return () => {};
	}

	const renderState = (stateId: string): void => {
		const nextState =
			CONSOLE_BLUEPRINT_STATES.find((state) => state.id === stateId) ??
			CONSOLE_BLUEPRINT_STATES[0];
		host.innerHTML = renderConsoleBlueprintState(nextState);
		for (const button of host.querySelectorAll<HTMLButtonElement>('[data-console-blueprint-state-nav]')) {
			button.addEventListener('click', handleStateNavClick);
		}
	};

	const handleStateNavClick = (event: Event): void => {
		const button = event.currentTarget as HTMLButtonElement;
		const stateId = button.dataset.consoleBlueprintStateNav;
		if (stateId) {
			renderState(stateId);
		}
	};

	renderState(CONSOLE_BLUEPRINT_STATES[0].id);

	return () => {
		for (const button of host.querySelectorAll<HTMLButtonElement>('[data-console-blueprint-state-nav]')) {
			button.removeEventListener('click', handleStateNavClick);
		}
	};
}

export const petPlaygroundConsoleBlueprintDemo: PetPlaygroundDemoDefinition = {
	id: 'console-blueprint',
	label: '控制台蓝图',
	description: '控制台 settings workspace 重构静态蓝图',
	render: () => `
		<section class="pet-playground-demo pet-console-blueprint" data-console-blueprint-demo-root>
			${renderConsoleBlueprintState(CONSOLE_BLUEPRINT_STATES[0])}
		</section>
	`.trim(),
	setup: (root) => setupConsoleBlueprintNavigation(root),
};
