import type { PetPlaygroundDemoDefinition } from './pet-playground-registry';
import { CONSOLE_SMOKE_SCENARIOS, consoleSmokeScenarioHref } from '../bootstrap/console-smoke-scenarios';

// Keep these as links to production surfaces: copied page markup drifts silently.
const REFERENCES = [
	{ name: 'AI 设置', href: '?view=console&section=ai', pattern: '连接行、就地操作、紧凑表单与二级窗口' },
	{ name: '交互蓝图', href: '?view=console&section=blueprint', pattern: '画布、工具栏、实时预览与检查器' },
	{ name: '快捷键 / 高级', href: '?view=console&section=advanced', pattern: '分组标题、设置行、键位与低频操作' },
] as const;

type UiReferenceSwatchKind = 'fill' | 'ring' | 'outline';

interface UiReferenceTokenSample {
	label: string;
	token: string;
	swatch: UiReferenceSwatchKind;
}

// 基础色卡样本：数值始终从当前 computed style 读取，不维护第二份硬编码色卡。
const COLOR_TOKENS: readonly UiReferenceTokenSample[] = [
	{ label: '背景', token: '--pet-ui-bg', swatch: 'fill' },
	{ label: '侧栏', token: '--pet-ui-sidebar-bg', swatch: 'fill' },
	{ label: '表面', token: '--pet-ui-surface', swatch: 'fill' },
	{ label: '弱表面', token: '--pet-ui-surface-soft', swatch: 'fill' },
	{ label: '文字', token: '--pet-ui-text', swatch: 'fill' },
	{ label: '边界', token: '--pet-ui-border', swatch: 'fill' },
	{ label: '强调', token: '--pet-ui-accent', swatch: 'fill' },
	{ label: '危险', token: '--pet-ui-danger', swatch: 'fill' },
];

// 语义 token 样本：共享 UI 的最小主题契约，同样只读 computed style。
const SEMANTIC_TOKENS: readonly UiReferenceTokenSample[] = [
	{ label: 'Surface · chrome', token: '--pet-ui-surface-chrome', swatch: 'fill' },
	{ label: 'Surface · scene', token: '--pet-ui-surface-scene', swatch: 'fill' },
	{ label: 'Surface · raised', token: '--pet-ui-surface-raised', swatch: 'fill' },
	{ label: 'Surface · hover', token: '--pet-ui-surface-hover', swatch: 'fill' },
	{ label: 'Surface · inset', token: '--pet-ui-surface-inset', swatch: 'fill' },
	{ label: 'Content · primary', token: '--pet-ui-content-primary', swatch: 'fill' },
	{ label: 'Content · secondary', token: '--pet-ui-content-secondary', swatch: 'fill' },
	{ label: 'Content · low', token: '--pet-ui-content-low', swatch: 'fill' },
	{ label: 'Content · disabled', token: '--pet-ui-content-disabled', swatch: 'fill' },
	{ label: 'Action · primary', token: '--pet-ui-action-primary', swatch: 'fill' },
	{ label: 'Action · primary hover', token: '--pet-ui-action-primary-hover', swatch: 'fill' },
	{ label: 'Action · quiet hover', token: '--pet-ui-action-quiet-hover', swatch: 'fill' },
	{ label: 'Action · quiet hover border', token: '--pet-ui-action-quiet-hover-border', swatch: 'fill' },
	{ label: 'Action · selected bg', token: '--pet-ui-action-selected-bg', swatch: 'fill' },
	{ label: 'Action · selected text', token: '--pet-ui-action-selected-text', swatch: 'fill' },
	{ label: 'On action', token: '--pet-ui-on-action', swatch: 'fill' },
	{ label: 'Status · danger', token: '--pet-ui-status-danger', swatch: 'fill' },
	{ label: 'Status · danger hover', token: '--pet-ui-status-danger-hover', swatch: 'fill' },
	{ label: 'Status · danger soft', token: '--pet-ui-status-danger-soft', swatch: 'fill' },
	{ label: 'Status · danger border', token: '--pet-ui-status-danger-border', swatch: 'fill' },
	{ label: 'Status · danger border strong', token: '--pet-ui-status-danger-border-strong', swatch: 'fill' },
	{ label: 'Status · success', token: '--pet-ui-status-success', swatch: 'fill' },
	{ label: 'Status · warning', token: '--pet-ui-status-warning', swatch: 'fill' },
	{ label: 'Scrim', token: '--pet-ui-scrim', swatch: 'fill' },
	{ label: 'Scrim · strong', token: '--pet-ui-scrim-strong', swatch: 'fill' },
	{ label: 'Focus ring', token: '--pet-ui-focus-ring', swatch: 'ring' },
	{ label: 'Focus outline', token: '--pet-ui-focus-outline', swatch: 'outline' },
];

function renderSwatchStyle(sample: UiReferenceTokenSample): string {
	if (sample.swatch === 'ring') return `box-shadow: var(${sample.token})`;
	if (sample.swatch === 'outline') return `outline: var(${sample.token}); outline-offset: 2px`;
	return `background: var(${sample.token})`;
}

function renderTokenList(samples: readonly UiReferenceTokenSample[]): string {
	return samples.map((sample) => `
						<li>
							<span class="pet-playground-ui-governance__swatch" style="${renderSwatchStyle(sample)}" aria-hidden="true"></span>
							<div><strong>${sample.label}</strong><code>${sample.token}</code><code data-ui-reference-token="${sample.token}"></code></div>
						</li>
					`).join('');
}

function renderUiReference(): string {
	return `
		<section class="pet-playground-ui-governance" data-ui-governance-demo-root>
			<header class="pet-playground-ui-governance__header">
				<h1>UI 参考</h1>
				<p>从当前页面选择最接近的结构，再检查需要复用的控件。</p>
			</header>
			<section aria-labelledby="ui-reference-pages">
				<h2 id="ui-reference-pages">当前页面</h2>
				<p>2026-09-15 用户确认的风格参考。链接打开真实控制台。</p>
				<div class="pet-playground-ui-governance__references">
					${REFERENCES.map((reference) => `
						<a class="pet-playground-ui-governance__reference" href="${reference.href}">
							<strong>${reference.name}</strong>
							<span>${reference.pattern}</span>
							<span aria-hidden="true">↗</span>
						</a>
					`).join('')}
				</div>
			</section>
			<section aria-labelledby="ui-reference-scenarios">
				<h2 id="ui-reference-scenarios">真实页面场景</h2>
				<p>隔离示例数据，刷新恢复初始状态；AI 测试与模型获取使用本地结果。</p>
				<div class="pet-playground-ui-governance__references">
					${CONSOLE_SMOKE_SCENARIOS.map((scenario) => `
						<a class="pet-playground-ui-governance__reference" href="${consoleSmokeScenarioHref(scenario.id)}">
							<strong>${scenario.label}</strong>
							<span>${scenario.description}</span>
							<span aria-hidden="true">↗</span>
						</a>
					`).join('')}
				</div>
			</section>
			<section aria-labelledby="ui-reference-controls">
				<h2 id="ui-reference-controls">组件状态</h2>
				<p>使用当前共享样式；悬停或用 Tab 检查焦点。这里的操作只影响本页。</p>
				<div class="pet-playground-ui-governance__sample-row">
					<h3>按钮</h3>
					<div class="pet-playground-ui-governance__controls">
						<button type="button" class="pet-ui-button pet-ui-button--primary" data-ui-reference-action>主要操作</button>
						<button type="button" class="pet-ui-button pet-ui-button--ghost" data-ui-reference-action>次要操作</button>
						<button type="button" class="pet-ui-button pet-ui-button--danger" data-ui-reference-action>危险操作</button>
						<button type="button" class="pet-ui-button pet-ui-button--ghost" disabled>不可用</button>
					</div>
				</div>
				<div class="pet-playground-ui-governance__sample-row">
					<h3>按钮密度</h3>
					<div class="pet-playground-ui-governance__controls">
						<button type="button" class="pet-ui-button pet-ui-button--ghost pet-ui-button--compact" data-ui-reference-action>紧凑操作</button>
						<button type="button" class="pet-ui-button pet-ui-button--primary pet-ui-button--compact" data-ui-reference-action>紧凑主要</button>
						<button type="button" class="pet-ui-button pet-ui-button--ghost pet-ui-button--header-pill" data-ui-reference-action>页头胶囊</button>
						<button type="button" class="pet-ui-button pet-ui-button--primary pet-ui-button--header-pill" data-ui-reference-action>页头主要</button>
					</div>
				</div>
				<div class="pet-playground-ui-governance__sample-row">
					<h3>按钮状态</h3>
					<div class="pet-playground-ui-governance__controls">
						<button type="button" class="pet-ui-button pet-ui-button--primary" aria-busy="true" data-ui-reference-action>处理中</button>
						<button type="button" class="pet-ui-button pet-ui-button--primary" aria-busy="true" disabled>处理中不可用</button>
						<button type="button" class="pet-ui-button pet-ui-button--ghost" aria-disabled="true">语义禁用</button>
						<button type="button" class="pet-ui-button pet-ui-button--ghost pet-ui-button--ghost-danger" data-ui-reference-action>危险文字操作</button>
					</div>
				</div>
				<div class="pet-playground-ui-governance__sample-row">
					<h3>输入</h3>
					<div class="pet-playground-ui-governance__fields">
						<label>名称<input class="pet-ui-text-input" value="桌宠连接" autocomplete="off"></label>
						<label>不可用<input class="pet-ui-text-input" value="等待连接" disabled></label>
					</div>
				</div>
				<div class="pet-playground-ui-governance__sample-row">
					<h3>字段反馈</h3>
					<div class="pet-playground-ui-governance__fields">
						<label>说明反馈
							<input class="pet-ui-text-input" value="示例输入" autocomplete="off">
							<span class="pet-ui-field-feedback">帮助文本：共享 muted 说明样式。</span>
						</label>
						<label>校验反馈
							<input class="pet-ui-text-input" value="示例输入" autocomplete="off" aria-invalid="true">
							<span class="pet-ui-field-feedback pet-ui-field-feedback--danger">错误文本：共享 danger 反馈样式。</span>
						</label>
					</div>
				</div>
				<div class="pet-playground-ui-governance__sample-row">
					<h3>切换</h3>
					<div class="pet-ui-segmented-control" role="group" aria-label="组件预览模式">
						<button type="button" class="pet-ui-segmented-control__item" aria-pressed="true" data-ui-reference-mode>列表</button>
						<button type="button" class="pet-ui-segmented-control__item" aria-pressed="false" data-ui-reference-mode>预览</button>
					</div>
				</div>
				<div class="pet-playground-ui-governance__sample-row">
					<h3>菜单项</h3>
					<div class="pet-playground-ui-governance__controls">
						<div class="pet-ui-menu" data-ui-reference-menu-sample>
							<button type="button" class="pet-ui-menu__item" data-ui-reference-action>常规菜单项</button>
							<button type="button" class="pet-ui-menu__item" disabled>不可用菜单项</button>
							<button type="button" class="pet-ui-menu__item pet-ui-menu__item--danger" data-ui-reference-action>危险菜单项</button>
						</div>
					</div>
				</div>
				<div class="pet-playground-ui-governance__sample-row">
					<h3>折叠</h3>
					<details class="pet-ui-disclosure">
						<summary class="pet-ui-disclosure__summary">更多组件</summary>
						<div class="pet-ui-disclosure__body">下拉菜单、模型管理与二级窗口请在 AI 设置中审阅，可同时检查真实焦点和关闭行为。</div>
					</details>
				</div>
				<div class="pet-playground-ui-governance__sample-row">
					<h3>二级窗口</h3>
					<div class="pet-ui-dialog pet-ui-secondary-window pet-ui-secondary-window--compact" data-ui-reference-secondary-sample>
						<header class="pet-ui-secondary-window__header">
							<div class="pet-ui-secondary-window__copy">
								<p class="pet-ui-secondary-window__eyebrow">组件样本</p>
								<h4 class="pet-ui-secondary-window__title">紧凑二级窗口部件</h4>
							</div>
							<button type="button" class="pet-ui-secondary-window__close" aria-label="关闭样本" tabindex="-1">×</button>
						</header>
						<div class="pet-ui-secondary-window__body">
							<p>头部、正文与底栏是非模态静态部件样本；真实的打开、关闭与表单行为请在 AI 设置场景中审阅。</p>
						</div>
						<footer class="pet-ui-secondary-window__footer">
							<p class="pet-ui-secondary-window__footer-note">底栏说明槽位</p>
							<button type="button" class="pet-ui-button pet-ui-button--ghost pet-ui-button--compact" data-ui-reference-action>次要操作</button>
							<button type="button" class="pet-ui-button pet-ui-button--primary pet-ui-button--compact" data-ui-reference-action>主要操作</button>
						</footer>
					</div>
				</div>
				<output class="pet-playground-ui-governance__feedback" aria-live="polite" data-ui-reference-feedback>等待操作</output>
			</section>
			<section aria-labelledby="ui-reference-colors">
				<div class="pet-playground-ui-governance__section-header">
					<h2 id="ui-reference-colors">当前颜色</h2>
					<button type="button" class="pet-ui-button pet-ui-button--ghost" data-ui-reference-refresh>刷新色值</button>
				</div>
				<ul class="pet-playground-ui-governance__tokens">
					${renderTokenList(COLOR_TOKENS)}
				</ul>
			</section>
			<section aria-labelledby="ui-reference-semantic-tokens">
				<div class="pet-playground-ui-governance__section-header">
					<h2 id="ui-reference-semantic-tokens">语义 token</h2>
				</div>
				<p>共享 UI 的最小主题契约；数值来自当前 computed style，焦点条目以 ring / outline 形式呈现。</p>
				<ul class="pet-playground-ui-governance__tokens">
					${renderTokenList(SEMANTIC_TOKENS)}
				</ul>
			</section>
		</section>
	`;
}

function setupUiReference(container: HTMLElement): () => void {
	const root = container.querySelector<HTMLElement>('[data-ui-governance-demo-root]');
	if (!root) return () => {};
	const controller = new AbortController();
	const refreshTokens = (): void => {
		const styles = getComputedStyle(root);
		for (const value of root.querySelectorAll<HTMLElement>('[data-ui-reference-token]')) {
			value.textContent = styles.getPropertyValue(value.dataset.uiReferenceToken ?? '').trim();
		}
	};
	root.addEventListener('click', (event) => {
		if (!(event.target instanceof Element)) return;
		const button = event.target.closest<HTMLButtonElement>('button');
		if (!button || button.disabled) return;
		if (button.hasAttribute('data-ui-reference-refresh')) {
			refreshTokens();
			return;
		}
		const isMode = button.hasAttribute('data-ui-reference-mode');
		if (isMode) {
			for (const mode of root.querySelectorAll('[data-ui-reference-mode]')) {
				mode.setAttribute('aria-pressed', String(mode === button));
			}
		}
		if (isMode || button.hasAttribute('data-ui-reference-action')) {
			const feedback = root.querySelector<HTMLOutputElement>('[data-ui-reference-feedback]');
			if (feedback) feedback.textContent = `${isMode ? '已选择' : '已触发'}：${button.textContent?.trim()}`;
		}
	}, { signal: controller.signal });
	refreshTokens();
	return () => controller.abort();
}

export const petPlaygroundUiGovernanceDemo: PetPlaygroundDemoDefinition = {
	id: 'ui-governance',
	label: 'UI 参考',
	description: '当前页面与组件状态',
	render: renderUiReference,
	setup: setupUiReference,
};
