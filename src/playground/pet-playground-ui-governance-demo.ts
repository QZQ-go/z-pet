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

interface UiGovernanceBaselineItem {
	name: string;
	route: string;
	file: string;
	kind: string;
}

interface UiGovernanceTokenItem {
	label: string;
	token: string;
	value: string;
	role: string;
}

const UI_GOVERNANCE_COLOR_TOKENS: UiGovernanceTokenItem[] = [
	{
		label: '背景',
		token: '--pet-ui-bg',
		value: '#f5f5f7',
		role: '设置表面主背景。',
	},
	{
		label: '侧栏',
		token: '--pet-ui-sidebar-bg',
		value: '#fbfbfd',
		role: '长期设置表面侧栏底色。',
	},
	{
		label: '表面',
		token: '--pet-ui-surface',
		value: '#ffffff',
		role: '卡片、列表和输入容器。',
	},
	{
		label: '强化表面',
		token: '--pet-ui-surface-strong',
		value: '#ededf2',
		role: '选中、标签和低噪音强调。',
	},
	{
		label: '主文本',
		token: '--pet-ui-text',
		value: '#242421',
		role: '标题和主要内容。',
	},
	{
		label: '弱文本',
		token: '--pet-ui-text-muted',
		value: 'rgba(36, 36, 33, 0.66)',
		role: '说明、摘要和次级信息。',
	},
	{
		label: '边框',
		token: '--pet-ui-border',
		value: 'rgba(36, 36, 33, 0.09)',
		role: '轻分隔和控件边界。',
	},
	{
		label: '强调',
		token: '--pet-ui-accent',
		value: '#1fa99a',
		role: '可交互强调与 focus。',
	},
];

const UI_GOVERNANCE_TYPE_TOKENS: UiGovernanceTokenItem[] = [
	{
		label: 'Display',
		token: '--pet-ui-font-display',
		value: 'SF Pro Display',
		role: '标题、数字和短标签。',
	},
	{
		label: 'Body',
		token: '--pet-ui-font-body',
		value: 'SF Pro Text',
		role: '表单、说明和正文。',
	},
	{
		label: 'Mono',
		token: '--pet-ui-font-mono',
		value: 'SFMono-Regular',
		role: 'token、路径和诊断值。',
	},
];

const UI_GOVERNANCE_INVENTORY: UiGovernanceInventoryItem[] = [
	{
		name: '控制台',
		route: '?view=console',
		strategy: '纳入共享 shell / primitive',
		css: 'console.css, action-editor.css, console-assets-gallery.css, console-controls.css',
		baseline: 'wave5-console-desktop.png',
		wave: 'Wave 1 / 2',
		notes: '长期设置表面的主样本，已冻结 Wave 5 baseline。',
	},
	{
		name: '聊天窗口',
		route: '?view=chat',
		strategy: '纳入共享 shell，消息区保持专属',
		css: 'chat.css',
		baseline: 'wave5-chat-desktop.png',
		wave: 'Wave 1 / 4',
		notes: '共享控件已接入 primitive，消息区保持聊天专属边界。',
	},
	{
		name: 'lab',
		route: '?view=lab',
		strategy: '仅消费 token，暂不强制接入 shell',
		css: 'lab.css',
		baseline: 'wave5-lab-desktop.png',
		wave: 'Wave 1 / 4',
		notes: '开发诊断表面，保留独立 shell，只冻结视觉参考。',
	},
	{
		name: 'playground',
		route: '?view=playground&demo=ui-governance',
		strategy: '审阅入口，消费共享 UI',
		css: 'playground.css, playground-card-refactor.css',
		baseline: 'wave5-playground-ui-governance-desktop.png',
		wave: 'Wave 0+',
		notes: '固定审阅入口，已覆盖 token / shell / primitive / console / chat / baseline。',
	},
	{
		name: '图库详情预览',
		route: '?view=gallery-preview',
		strategy: '先消费 token，后续按用户表面评估 shell',
		css: 'gallery-preview.css',
		baseline: 'wave5-gallery-preview-desktop.png',
		wave: 'Wave 4 / 5',
		notes: '独立工具型窗口，本轮冻结 baseline 但不套设置表面 shell。',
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
		label: '兼容 alias 退场',
		detail: 'app shell 与页面领域样式仍保留旧 alias；纯 .pet-ui-* primitive 已不再依赖页面 token。',
	},
	{
		label: 'adapter 轻量化',
		detail: 'ui-primitive-adapters.css 仍是兼容桥，后续可通过真实 DOM 双 class 降低重复声明。',
	},
	{
		label: '设置表面边界',
		detail: '控制台与聊天共享 shell / primitive；lab 和 gallery preview 只冻结 baseline，不强制接入 shell。',
	},
	{
		label: '视觉验收节奏',
		detail: 'Wave 5 继续使用人工截图 baseline；自动像素阈值拦截留待 baseline 稳定后再评估。',
	},
];

const UI_GOVERNANCE_BASELINES: UiGovernanceBaselineItem[] = [
	{
		name: '控制台',
		route: '?view=console',
		file: 'wave5-console-desktop.png',
		kind: '真实业务页面',
	},
	{
		name: '聊天窗口',
		route: '?view=chat',
		file: 'wave5-chat-desktop.png',
		kind: '真实业务页面',
	},
	{
		name: 'lab',
		route: '?view=lab',
		file: 'wave5-lab-desktop.png',
		kind: '开发诊断页面',
	},
	{
		name: '图库详情预览',
		route: '?view=gallery-preview',
		file: 'wave5-gallery-preview-desktop.png',
		kind: '工具型窗口',
	},
	{
		name: 'UI 治理 playground',
		route: '?view=playground&demo=ui-governance',
		file: 'wave5-playground-ui-governance-desktop.png',
		kind: '静态审阅入口',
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

function renderColorTokens(): string {
	return UI_GOVERNANCE_COLOR_TOKENS.map((item) => `
		<article class="pet-playground-ui-governance__token-card" data-ui-governance-token-swatch>
			<span class="pet-playground-ui-governance__token-swatch" style="--ui-governance-token-color: ${item.value}"></span>
			<div>
				<h4>${item.label}</h4>
				<code>${item.token}</code>
				<p>${item.role}</p>
			</div>
		</article>
	`).join('');
}

function renderTypeTokens(): string {
	return UI_GOVERNANCE_TYPE_TOKENS.map((item) => `
		<article class="pet-playground-ui-governance__type-card" data-ui-governance-type-token>
			<h4>${item.label}</h4>
			<strong>${item.value}</strong>
			<code>${item.token}</code>
			<p>${item.role}</p>
		</article>
	`).join('');
}

function renderBaselineItems(): string {
	return UI_GOVERNANCE_BASELINES
		.map((item) => `
			<li>
				<span>${item.name}</span>
				<code>${item.file}</code>
				<small>${item.route} · 1280x720 · DPR 1 · ${item.kind}</small>
			</li>
		`)
		.join('');
}

function setupSelectMenuSample(root: HTMLElement): () => void {
	const menu = root.querySelector<HTMLElement>('[data-ui-governance-model-select-sample]');
	const trigger = menu?.querySelector<HTMLButtonElement>('.pet-ui-select-menu__trigger');
	const list = menu?.querySelector<HTMLElement>('.pet-ui-select-menu__list');
	const options = Array.from(menu?.querySelectorAll<HTMLButtonElement>('.pet-ui-select-menu__option') ?? []);

	if (!menu || !trigger || !list) {
		return () => {};
	}

	const setOpen = (isOpen: boolean) => {
		trigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
		list.hidden = !isOpen;
	};
	const toggle = () => setOpen(trigger.getAttribute('aria-expanded') !== 'true');
	const handleTriggerClick = () => toggle();
	const handleOptionClick = (event: Event) => {
		const option = event.currentTarget;
		if (!(option instanceof HTMLButtonElement)) {
			return;
		}
		const label = option.querySelector('span')?.textContent?.trim() ?? option.textContent?.trim() ?? '';
		const triggerLabel = trigger.querySelector('span');
		if (triggerLabel) {
			triggerLabel.textContent = label;
		}
		options.forEach((item) => item.setAttribute('aria-selected', item === option ? 'true' : 'false'));
		setOpen(false);
	};
	const handleDocumentPointerDown = (event: PointerEvent) => {
		if (event.target instanceof Node && menu.contains(event.target)) {
			return;
		}
		setOpen(false);
	};
	const handleDocumentKeyDown = (event: KeyboardEvent) => {
		if (event.key === 'Escape') {
			setOpen(false);
			trigger.focus();
		}
	};

	setOpen(false);
	trigger.addEventListener('click', handleTriggerClick);
	options.forEach((option) => option.addEventListener('click', handleOptionClick));
	document.addEventListener('pointerdown', handleDocumentPointerDown);
	document.addEventListener('keydown', handleDocumentKeyDown);

	return () => {
		trigger.removeEventListener('click', handleTriggerClick);
		options.forEach((option) => option.removeEventListener('click', handleOptionClick));
		document.removeEventListener('pointerdown', handleDocumentPointerDown);
		document.removeEventListener('keydown', handleDocumentKeyDown);
	};
}

function renderShellPreview(): string {
	return `
		<div class="pet-playground-ui-governance__shell-preview" data-ui-governance-shell-preview>
			<aside class="pet-playground-ui-governance__shell-sidebar">
				<div>
					<span>z-pet</span>
					<strong>Settings Shell</strong>
				</div>
				<nav aria-label="UI shell sample">
					<button type="button" aria-current="page">总览</button>
					<button type="button">AI 设置</button>
					<button type="button">图库</button>
				</nav>
			</aside>
			<main class="pet-playground-ui-governance__shell-main">
				<header>
					<p>Wave 2A</p>
					<h4>共享窗口骨架</h4>
					<span>sidebar 220px · main padding 40px</span>
				</header>
				<div class="pet-playground-ui-governance__shell-rows">
					<span></span>
					<span></span>
					<span></span>
				</div>
			</main>
		</div>
	`;
}

function renderPrimitivePreview(): string {
	return `
		<div class="pet-playground-ui-governance__primitive-preview" data-ui-governance-primitive-preview>
			<div class="pet-playground-ui-governance__primitive-card">
				<h4>Buttons</h4>
				<div class="pet-playground-ui-governance__primitive-row" data-ui-governance-button-states>
					<button class="pet-ui-button pet-ui-button--primary" type="button">保存</button>
					<button class="pet-ui-button pet-ui-button--ghost" type="button">取消</button>
					<button class="pet-ui-button pet-ui-button--danger" type="button">删除</button>
					<button class="pet-ui-button" type="button" disabled>禁用</button>
				</div>
			</div>
			<div class="pet-playground-ui-governance__primitive-card">
				<h4>Inputs</h4>
				<label class="pet-ui-field" data-ui-governance-field-sample>
					<div class="pet-ui-field__header">
						<span class="pet-ui-field__title">连接名称</span>
						<output>LOCAL</output>
					</div>
					<input class="pet-ui-text-input" value="小智默认连接" />
					<span class="pet-ui-field__hint">表单字段、选择器和 textarea 共享边框、半径和 focus。</span>
				</label>
			</div>
			<div class="pet-playground-ui-governance__primitive-card">
				<h4>Empty / Toast</h4>
				<div class="pet-ui-empty" data-ui-governance-empty-sample>
					<strong>还没有连接</strong>
					<p>空状态保留低噪音说明，不扩展成大卡片。</p>
				</div>
				<div class="pet-console-toast" data-tone="success" data-ui-governance-toast-sample>
					<div class="pet-console-toast__copy">
						<p class="pet-console-toast__eyebrow">Saved</p>
						<p class="pet-console-toast__title">设置已保存</p>
						<p class="pet-console-toast__message">toast 使用同一层 surface、blur 和状态色。</p>
					</div>
					<button class="pet-console-toast__dismiss" type="button">关闭</button>
				</div>
			</div>
			<div class="pet-playground-ui-governance__primitive-card">
				<h4>Dialog</h4>
				<div class="pet-playground-ui-governance__dialog-sample" data-ui-governance-dialog-sample>
					<div class="pet-ui-dialog">
						<div class="pet-ui-dialog__copy">
							<p class="pet-ui-dialog__eyebrow">Confirm</p>
							<h5 class="pet-ui-dialog__title">删除这段对话？</h5>
							<p class="pet-ui-dialog__body">弹窗 panel、按钮和输入状态进入共享 primitive，真实页面仍决定文案与业务行为。</p>
						</div>
						<div class="pet-ui-dialog__actions">
							<button class="pet-ui-button pet-ui-button--ghost" type="button">取消</button>
							<button class="pet-ui-button pet-ui-button--danger" type="button">删除</button>
						</div>
					</div>
				</div>
			</div>
			<div class="pet-playground-ui-governance__primitive-card" data-ui-governance-hard-primitive-sample>
				<h4>Rows / Status / Disclosure</h4>
				<div class="pet-ui-status-strip">
					<span class="pet-ui-status-strip__label">生成素材</span>
					<span class="pet-ui-status-strip__meta">provider 2 / 3 · 8 / 17 slots</span>
				</div>
				<div class="pet-ui-list-row">
					<span class="pet-ui-list-row__copy">
						<span class="pet-ui-list-row__title">feedback-head-pat</span>
						<span class="pet-ui-list-row__meta">需要审阅</span>
					</span>
					<span class="pet-ui-list-row__value">1 / 2</span>
				</div>
				<details class="pet-ui-disclosure" open>
					<summary class="pet-ui-disclosure__summary">本机环境</summary>
					<div class="pet-ui-disclosure__body">
						<span>低频诊断和路径只放在折叠区。</span>
					</div>
				</details>
				<div class="pet-ui-segmented-control" role="group" aria-label="审阅模式">
					<button class="pet-ui-segmented-control__item" type="button" aria-pressed="true">预览</button>
					<button class="pet-ui-segmented-control__item" type="button" aria-pressed="false">覆盖</button>
				</div>
			</div>
		</div>
	`;
}

function renderConsoleSurfacePreview(): string {
	return `
		<div class="pet-playground-ui-governance__console-preview" data-ui-governance-console-surface-preview>
			<article class="pet-ui-surface-card pet-action-editor-action-card" data-ui-governance-action-card-sample>
				<div class="pet-action-editor-action-card__header">
					<div class="pet-action-editor-action-card__copy">
						<h3>休息动作组</h3>
						<p class="pet-action-editor-action-card__description">动作编辑卡片继续保留预览和字段布局，只把 card、tag 与菜单外壳接入共享 primitive。</p>
					</div>
					<div class="pet-action-editor-action-card__meta-stack">
						<div class="pet-action-editor-action-card__menu-row">
							<div class="pet-action-editor-action-card__tag-row" aria-label="动作组标签样本">
								<span class="pet-ui-tag" data-action-editor-state-tag="rest">REST</span>
								<span class="pet-ui-tag" data-action-editor-trigger-tag="pet-click.head">点击头部</span>
								<strong class="pet-ui-tag">已绑定</strong>
							</div>
							<div class="pet-action-editor-action-card__menu-wrap">
								<button class="pet-ui-button pet-console-button pet-ui-menu-trigger pet-action-editor-action-card__menu-trigger" type="button" aria-label="更多操作">...</button>
								<div class="pet-ui-menu pet-action-editor-action-card__menu" role="menu">
									<button class="pet-context-menu__action" type="button" role="menuitem">删除动作组</button>
								</div>
							</div>
						</div>
						<p class="pet-action-editor-action-card__summary-meta">rest · 8s · loop</p>
					</div>
				</div>
			</article>
			<article class="pet-ui-surface-card pet-console-asset-card" data-ui-governance-gallery-card-sample>
				<div class="pet-console-asset-card__preview-wrap">
					<p class="pet-console-asset-card__preview-label">Preview</p>
					<div class="pet-playground-ui-governance__asset-placeholder" aria-hidden="true"></div>
				</div>
				<div class="pet-console-asset-card__body">
					<div class="pet-console-asset-card__copy">
						<div class="pet-console-asset-card__copy-head">
							<h3>图库素材</h3>
							<strong class="pet-ui-tag">USER</strong>
						</div>
						<p>素材卡片复用 shared card 与 tag，图片比例、网格密度和锁定提示仍归图库子表面。</p>
					</div>
					<div class="pet-console-asset-card__actions">
						<button class="pet-ui-button pet-ui-button--ghost pet-console-button pet-console-button--ghost" type="button">查看详情</button>
					</div>
				</div>
			</article>
			<article class="pet-ui-surface-card pet-console-suite-card" data-suite-active="true" data-ui-governance-suite-card-sample>
				<div class="pet-console-suite-card__copy">
					<p class="pet-console-section__eyebrow">Pet Suite</p>
					<h3>默认小五套组</h3>
					<p>套组管理列表复用 shared card、menu 与 status tag，导入 / 导出和 active 高亮仍归套组子表面。</p>
				</div>
				<div class="pet-console-suite-hero__actions">
					<span class="pet-ui-tag pet-console-suite-hero__status">当前使用</span>
					<span class="pet-console-suite-menu-wrap">
						<button class="pet-ui-button pet-console-button pet-ui-menu-trigger pet-console-suite-menu-trigger" type="button" aria-label="更多操作">...</button>
						<div class="pet-ui-menu pet-console-suite-menu" role="menu">
							<button class="pet-context-menu__action" type="button" role="menuitem">恢复默认</button>
							<button class="pet-context-menu__action" type="button" role="menuitem">删除套组</button>
						</div>
					</span>
				</div>
			</article>
			<article class="pet-ui-surface-card pet-ai-config-card" data-ai-configuration-active="true" data-ui-governance-ai-card-sample>
				<div class="pet-ai-config-card__main">
					<div class="pet-ai-config-card__title-row">
						<span class="pet-ai-provider-mark" aria-hidden="true">O</span>
						<div class="pet-ai-config-card__title">
							<p class="pet-console-section__eyebrow">AI 服务商连接</p>
							<h3>OpenAI</h3>
							<p>连接卡片复用 shared card，连接摘要 chip 复用 tag 基线。</p>
						</div>
					</div>
					<div class="pet-ai-config-card__meta">
						<span class="pet-ui-tag">使用中</span>
						<span class="pet-ui-tag">API Key 已保存</span>
						<span class="pet-ui-tag">基础表情反馈</span>
					</div>
				</div>
				<div class="pet-ai-config-card__model">
					<label class="pet-ai-config-mini-field">
						<span>默认模型</span>
						<div class="pet-ui-select-menu pet-ui-select-menu--compact" data-ui-governance-model-select-sample>
							<button class="pet-ui-select-menu__trigger" type="button" aria-haspopup="listbox" aria-expanded="false">
								<span>gpt-4.1-mini</span>
							</button>
							<div class="pet-ui-select-menu__list" role="listbox" aria-label="OpenAI 默认模型" hidden>
								<button class="pet-ui-select-menu__option" type="button" role="option" aria-selected="true">
									<span>gpt-4.1-mini</span>
								</button>
							</div>
						</div>
					</label>
				</div>
				<div class="pet-ai-config-card__actions">
					<button class="pet-ui-button pet-ui-button--ghost pet-console-button pet-console-button--ghost" type="button">测试连接</button>
					<button class="pet-ui-button pet-ui-button--primary pet-console-button pet-console-button--primary" type="button">编辑</button>
				</div>
			</article>
			<div class="pet-ui-surface-card pet-ai-service-preset-card" data-ui-governance-ai-preset-sample>
				<span class="pet-ai-provider-mark" aria-hidden="true">G</span>
				<span class="pet-ai-service-preset-card__body">
					<strong>Gemini</strong>
					<small>服务商选择卡片复用 shared card，推荐模型 badge 复用 tag 基线。</small>
					<span class="pet-ai-service-preset-card__models">
						<span class="pet-ui-tag">gemini-2.5-flash</span>
						<span class="pet-ui-tag">gemini-2.5-pro</span>
					</span>
				</span>
				<span class="pet-ai-service-preset-card__actions">
					<button class="pet-ui-button pet-ui-button--ghost pet-console-button pet-console-button--ghost" type="button">选择</button>
				</span>
			</div>
		</div>
	`;
}

function renderChatSurfacePreview(): string {
	return `
		<div class="pet-playground-ui-governance__chat-preview" data-ui-governance-chat-surface-preview>
			<aside class="pet-chat-history" data-chat-sidebar-collapsed="false">
				<div class="pet-chat-sidebar__actions" aria-label="聊天共享动作样本">
					<button class="pet-ui-sidebar-action pet-chat-sidebar__action" type="button">
						<span class="pet-chat-sidebar__action-icon" aria-hidden="true">+</span>
						<span class="pet-chat-sidebar__action-label">新建对话</span>
					</button>
					<button class="pet-ui-sidebar-action pet-chat-sidebar__action" type="button">
						<span class="pet-chat-sidebar__action-icon" aria-hidden="true">⌕</span>
						<span class="pet-chat-sidebar__action-label">搜索对话</span>
					</button>
				</div>
				<section class="pet-chat-history__section" aria-label="聊天记录样本">
					<div class="pet-chat-history__header">
						<h4 class="pet-chat-history__title">聊天记录</h4>
					</div>
					<label class="pet-chat-history__search" data-ui-governance-chat-search-sample>
						<span>搜索</span>
						<input class="pet-ui-search-input" value="动作检查" aria-label="搜索聊天记录样本" />
					</label>
					<div class="pet-chat-history__list">
						<div class="pet-chat-history__item">
							<button class="pet-ui-sidebar-row pet-chat-history__row" type="button" aria-current="page">
								<span class="pet-chat-history__row-copy"><strong>今天的小五</strong></span>
							</button>
							<div class="pet-chat-history__menu pet-context-menu" role="menu">
								<button class="pet-context-menu__action" type="button" role="menuitem">重命名</button>
								<button class="pet-context-menu__action pet-context-menu__action--danger" type="button" role="menuitem">删除</button>
							</div>
						</div>
						<p class="pet-ui-compact-empty pet-chat-history__empty" data-ui-governance-chat-history-empty-sample>没有找到匹配的会话。</p>
					</div>
				</section>
			</aside>
			<main class="pet-playground-ui-governance__chat-workspace">
				<header class="pet-chat-header">
					<div class="pet-chat-header__identity">
						<div class="pet-chat-header__avatar" aria-hidden="true">五</div>
						<div>
							<p class="pet-chat-eyebrow">Current Pet</p>
							<h4 class="pet-chat-title">小五</h4>
							<p class="pet-chat-header__summary">AI Gateway 已连接 · 文本与 AI 动作</p>
						</div>
					</div>
				</header>
				<section class="pet-playground-ui-governance__chat-messages" aria-label="聊天专属消息区样本">
					<article class="pet-chat-message pet-chat-message--pet">
						<div class="pet-chat-message__avatar" aria-hidden="true">五</div>
						<div class="pet-chat-message__stack">
							<div class="pet-chat-message__bubble">
								<div class="pet-chat-message__content">
									<p>聊天窗口复用 sidebar、菜单、chip 和圆形按钮；消息气泡仍是 companion chat 专属样式。</p>
								</div>
							</div>
							<div class="pet-chat-message__actions">
								<button class="pet-ui-pill-action pet-chat-message__action" type="button">复制</button>
								<button class="pet-ui-pill-action pet-chat-message__action" type="button">重新生成</button>
							</div>
						</div>
					</article>
					<article class="pet-chat-message pet-chat-message--user">
						<div class="pet-chat-message__avatar" aria-hidden="true">你</div>
						<div class="pet-chat-message__stack">
							<div class="pet-chat-message__bubble">
								<div class="pet-chat-message__content">
									<p>保留聊天产品的气泡节奏。</p>
								</div>
							</div>
							<div class="pet-chat-message__branches">
								<button class="pet-ui-branch-button pet-chat-message__branch" type="button" disabled>‹</button>
								<span>1 / 2</span>
								<button class="pet-ui-branch-button pet-chat-message__branch" type="button">›</button>
							</div>
						</div>
					</article>
				</section>
				<form class="pet-chat-composer">
					<div class="pet-ui-composer-surface pet-chat-composer__surface">
						<label class="pet-chat-composer__label" for="ui-governance-chat-input">输入消息</label>
						<textarea id="ui-governance-chat-input" class="pet-ui-borderless-textarea pet-chat-input" rows="2">帮我检查一下这套动作。</textarea>
						<div class="pet-chat-composer__toolbar">
							<div class="pet-chat-composer__tools">
								<button class="pet-ui-icon-button pet-chat-composer__icon-button" type="button" aria-label="添加图片附件" title="添加图片附件">
									<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
										<path d="M10 4.5v11M4.5 10h11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
									</svg>
								</button>
							</div>
							<div class="pet-chat-composer__routing">
								<div class="pet-chat-composer__route-select">
									<button class="pet-ui-route-chip pet-chat-composer__route-chip" type="button" aria-expanded="true">gpt-5.5</button>
									<div class="pet-chat-composer__route-menu pet-context-menu" role="menu">
										<button class="pet-context-menu__action pet-chat-composer__route-option" type="button" role="menuitemradio" aria-checked="true">
											<span>gpt-5.5</span>
											<span>当前</span>
										</button>
									</div>
								</div>
								<button class="pet-ui-icon-button pet-chat-send" type="button" aria-label="发送">
									<svg class="pet-chat-send__icon" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
										<path d="M10 15.5V4.8M5.8 9l4.2-4.2L14.2 9" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
									</svg>
									<span class="pet-chat-send__label">发送</span>
								</button>
							</div>
						</div>
					</div>
				</form>
			</main>
		</div>
	`;
}

export const petPlaygroundUiGovernanceDemo: PetPlaygroundDemoDefinition = {
	id: 'ui-governance',
	label: 'UI 治理',
	description: 'Wave 5 共享 token、app shell、primitive、控制台子表面组合、聊天共享控件和最终 baseline 审阅入口。',
	render: () => `
		<section class="pet-playground-demo pet-playground-ui-governance" data-ui-governance-demo-root>
			<header class="pet-playground-ui-governance__hero">
				<p class="pet-playground-demo__eyebrow">UI Governance · Wave 5B</p>
				<h2 class="pet-playground-demo__title">共享 token、app shell 与 primitive</h2>
				<p class="pet-playground-demo__copy">颜色、字体、半径、阴影、motion、设置表面窗口骨架和基础控件先有同一个事实源；控制台子表面与聊天共享控件复用同一套 card、menu、tag、chip 和圆形按钮基线，并以固定尺寸截图冻结最终审阅入口。</p>
			</header>

			<section class="pet-playground-ui-governance__section" aria-labelledby="ui-governance-token-title">
				<div class="pet-playground-ui-governance__section-header">
					<div>
						<p class="pet-playground-ui-governance__kicker">Wave 1</p>
						<h3 id="ui-governance-token-title">共享 UI token</h3>
					</div>
					<span class="pet-playground-ui-governance__badge">--pet-ui-*</span>
				</div>
				<div class="pet-playground-ui-governance__token-grid">
					${renderColorTokens()}
				</div>
				<div class="pet-playground-ui-governance__type-grid">
					${renderTypeTokens()}
				</div>
				<div class="pet-playground-ui-governance__spec-strip">
					<div>
						<span>半径</span>
						<strong>8 / 10 / 12 / 18</strong>
						<code>--pet-ui-radius-*</code>
					</div>
					<div>
						<span>阴影</span>
						<strong>Soft card</strong>
						<code>--pet-ui-shadow-*</code>
					</div>
					<div>
						<span>Focus</span>
						<strong class="pet-playground-ui-governance__focus-sample">Ring</strong>
						<code>--pet-ui-focus-*</code>
					</div>
					<div>
						<span>Motion</span>
						<strong>140 / 180 / 260ms</strong>
						<code>--pet-ui-motion-*</code>
					</div>
				</div>
			</section>

			<section class="pet-playground-ui-governance__section" aria-labelledby="ui-governance-shell-title">
				<div class="pet-playground-ui-governance__section-header">
					<div>
						<p class="pet-playground-ui-governance__kicker">Wave 2A</p>
						<h3 id="ui-governance-shell-title">共享 app shell</h3>
					</div>
					<span class="pet-playground-ui-governance__badge">app-shell.css</span>
				</div>
				${renderShellPreview()}
			</section>

			<section class="pet-playground-ui-governance__section" aria-labelledby="ui-governance-primitive-title">
				<div class="pet-playground-ui-governance__section-header">
					<div>
						<p class="pet-playground-ui-governance__kicker">Wave 2B</p>
						<h3 id="ui-governance-primitive-title">共享 primitive</h3>
					</div>
					<span class="pet-playground-ui-governance__badge">ui-primitives.css</span>
				</div>
				${renderPrimitivePreview()}
			</section>

			<section class="pet-playground-ui-governance__section" aria-labelledby="ui-governance-console-surface-title">
				<div class="pet-playground-ui-governance__section-header">
					<div>
						<p class="pet-playground-ui-governance__kicker">Wave 3</p>
						<h3 id="ui-governance-console-surface-title">控制台子表面组合</h3>
					</div>
					<span class="pet-playground-ui-governance__badge">card · menu · tag</span>
				</div>
				${renderConsoleSurfacePreview()}
			</section>

			<section class="pet-playground-ui-governance__section" aria-labelledby="ui-governance-chat-surface-title">
				<div class="pet-playground-ui-governance__section-header">
					<div>
						<p class="pet-playground-ui-governance__kicker">Wave 4A-4I</p>
						<h3 id="ui-governance-chat-surface-title">聊天共享控件与消息边界</h3>
					</div>
					<span class="pet-playground-ui-governance__badge">sidebar · chip · menu</span>
				</div>
				${renderChatSurfacePreview()}
			</section>

			<section class="pet-playground-ui-governance__section" aria-labelledby="ui-governance-inventory-title">
				<div class="pet-playground-ui-governance__section-header">
					<div>
						<p class="pet-playground-ui-governance__kicker">Inventory</p>
						<h3 id="ui-governance-inventory-title">表面治理策略</h3>
					</div>
					<span class="pet-playground-ui-governance__badge">8 surfaces</span>
				</div>
				<div class="pet-playground-ui-governance__table-wrap">
					<table class="pet-playground-ui-governance__table" data-ui-governance-inventory-table>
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
							<h3>Wave 5 截图基线</h3>
						</div>
					</div>
					<p class="pet-playground-ui-governance__baseline-note">目录：docs/development/ui-governance-screenshots/</p>
					<ul class="pet-playground-ui-governance__baseline-list">
						${renderBaselineItems()}
					</ul>
				</div>
			</section>
		</section>
	`.trim(),
	setup: (root) => setupSelectMenuSample(root),
};
