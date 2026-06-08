import petIdleUrl from '../assets/pet-xiaoz-idle.webp';
import petWorkingUrl from '../assets/pet-xiaoz-working.webp';
import petHeadPatUrl from '../assets/pet-xiaoz-feedback-head-pat.webp';
import petShyUrl from '../assets/pet-xiaoz-feedback-shy.webp';
import type { PetPlaygroundDemoDefinition } from './pet-playground-registry';

interface LabBlueprintState {
	id: string;
	navLabel: string;
	navMeta: string;
	navIndex: string;
	title: string;
	summary: string;
	status: string;
	statusTone: 'neutral' | 'info' | 'success' | 'warning' | 'danger';
	stage: string;
	progress: string;
	reference: string;
	primaryAction: string;
	secondaryAction: string;
	content: string;
}

interface LabBlueprintSlot {
	name: string;
	state: string;
	tone: LabBlueprintState['statusTone'];
	progress: string;
}

const LAB_BLUEPRINT_LAYOUT_SIZES = [
	{ label: '标准', size: '1100x760', behavior: 'split workspace' },
	{ label: '紧凑', size: '820x620', behavior: 'stacked inspector' },
	{ label: '极小', size: '560x420', behavior: 'sticky action row' },
];

const LAB_BLUEPRINT_SLOTS: LabBlueprintSlot[] = [
	{ name: 'idle', state: '已生成', tone: 'success', progress: '1 / 1' },
	{ name: 'working-research', state: '生成中', tone: 'info', progress: '2 / 3' },
	{ name: 'feedback-head-pat', state: '需要审阅', tone: 'warning', progress: '1 / 2' },
	{ name: 'rest-phone', state: '等待生成', tone: 'neutral', progress: '0 / 2' },
	{ name: 'expression-starry-eyes', state: '失败可重试', tone: 'danger', progress: '0 / 1' },
];

function renderStatusChip(label: string, tone: LabBlueprintState['statusTone'] = 'neutral'): string {
	return `<span class="pet-ui-tag pet-lab-blueprint__chip" data-tone="${tone}">${label}</span>`;
}

function renderLayoutSizes(): string {
	return LAB_BLUEPRINT_LAYOUT_SIZES.map((item) => `
		<li class="pet-lab-blueprint__size-item" data-lab-blueprint-layout-size="${item.size}">
			<span>${item.label}</span>
			<strong>${item.size}</strong>
			<span>${item.behavior}</span>
		</li>
	`).join('');
}

function renderSlotCoverage(): string {
	return LAB_BLUEPRINT_SLOTS.map((slot) => `
		<li class="pet-ui-list-row pet-lab-blueprint__slot-row" data-lab-blueprint-slot-state="${slot.state}">
			<span class="pet-ui-list-row__copy">
				<span class="pet-ui-list-row__title pet-lab-blueprint__slot-name">${slot.name}</span>
				<span class="pet-ui-list-row__meta">${slot.state}</span>
			</span>
			<span class="pet-ui-list-row__value pet-lab-blueprint__slot-progress">${slot.progress}</span>
			${renderStatusChip(slot.state, slot.tone)}
		</li>
	`).join('');
}

function renderPersonaInputContent(): string {
	return `
		<section class="pet-lab-blueprint__workspace" aria-labelledby="lab-blueprint-persona-title">
			<div class="pet-lab-blueprint__canvas" data-lab-blueprint-persona-preview>
				<div class="pet-lab-blueprint__canvas-toolbar">
					<div>
						<p class="pet-lab-blueprint__kicker">Canvas</p>
						<h3 id="lab-blueprint-persona-title">人设图</h3>
					</div>
					${renderStatusChip('等待生成', 'neutral')}
				</div>
				<div class="pet-lab-blueprint__preview-stage">
					<div class="pet-lab-blueprint__stage-grid" aria-hidden="true"></div>
					<img src="${petIdleUrl}" alt="小智人设预览" />
					<div class="pet-lab-blueprint__asset-dock" aria-label="素材参考">
						<span>idle.webp</span>
						<span>ref-01.png</span>
						<span>ref-02.png</span>
					</div>
					<div class="pet-lab-blueprint__reference-stack" aria-label="参考图状态">
						<span>参考图 2 张</span>
						<span>透明 PNG 输出</span>
					</div>
				</div>
			</div>
			<aside class="pet-lab-blueprint__inspector" data-lab-blueprint-inspector>
				<div class="pet-lab-blueprint__inspector-header">
					<div>
						<p class="pet-lab-blueprint__kicker">Inspector</p>
						<h3>小智 / persona draft</h3>
					</div>
					${renderStatusChip('本机草稿', 'info')}
				</div>
				<label class="pet-ui-field">
					<div class="pet-ui-field__header">
						<span class="pet-ui-field__title">名字</span>
						<output>必填</output>
					</div>
					<input class="pet-ui-text-input" value="小智" />
				</label>
				<label class="pet-ui-field">
					<div class="pet-ui-field__header">
						<span class="pet-ui-field__title">描述</span>
						<output>240 字内</output>
					</div>
					<textarea class="pet-ui-textarea">短发、轻快、有一点研究员气质，适合陪伴工作状态。</textarea>
				</label>
				<label class="pet-ui-field">
					<div class="pet-ui-field__header">
						<span class="pet-ui-field__title">画风</span>
						<output>preset</output>
					</div>
					<select class="pet-ui-select">
						<option>日系轻量 2D 桌宠</option>
					</select>
				</label>
				<div class="pet-lab-blueprint__reference-dropzone">
					<strong>参考图</strong>
					<span>拖入图片或从本机选择，生成前保持为本地附件摘要。</span>
					<button class="pet-ui-button pet-ui-button--ghost" type="button">选择参考图</button>
				</div>
			</aside>
		</section>
	`;
}

function renderSlotTaskContent(): string {
	return `
		<section class="pet-lab-blueprint__workspace pet-lab-blueprint__workspace--task" aria-labelledby="lab-blueprint-task-title">
			<div class="pet-lab-blueprint__canvas" data-lab-blueprint-task-preview>
				<div class="pet-lab-blueprint__canvas-toolbar">
					<div>
						<p class="pet-lab-blueprint__kicker">Contact Sheet</p>
						<h3 id="lab-blueprint-task-title">槽位素材</h3>
					</div>
					${renderStatusChip('生成中', 'info')}
				</div>
				<div class="pet-lab-blueprint__stage-meter" aria-label="阶段进度">
					<span style="--lab-blueprint-progress: 62%"></span>
				</div>
				<ol class="pet-lab-blueprint__timeline" aria-label="生成阶段">
					<li data-active="true">生成</li>
					<li data-active="true">抠图</li>
					<li>QA</li>
					<li>打包</li>
				</ol>
				<div class="pet-lab-blueprint__contact-sheet">
					<img src="${petIdleUrl}" alt="idle 槽位预览" />
					<img src="${petWorkingUrl}" alt="working 槽位预览" />
					<img src="${petHeadPatUrl}" alt="head pat 槽位预览" />
					<div class="pet-lab-blueprint__pending-frame">rest-phone</div>
				</div>
			</div>
			<aside class="pet-lab-blueprint__summary-panel" data-lab-blueprint-slot-coverage>
				<div class="pet-lab-blueprint__card-header">
					<div>
						<p class="pet-lab-blueprint__kicker">Coverage</p>
						<h3>slot 覆盖</h3>
					</div>
					<strong>8 / 17</strong>
				</div>
				<ul class="pet-lab-blueprint__slot-list">
					${renderSlotCoverage()}
				</ul>
			</aside>
		</section>
	`;
}

function renderReviewContent(): string {
	return `
		<section class="pet-lab-blueprint__workspace pet-lab-blueprint__workspace--review" aria-labelledby="lab-blueprint-review-title">
			<div class="pet-lab-blueprint__canvas" data-lab-blueprint-review-preview>
				<div class="pet-lab-blueprint__canvas-toolbar">
					<div>
						<p class="pet-lab-blueprint__kicker">Review Board</p>
						<h3 id="lab-blueprint-review-title">安装前审阅</h3>
					</div>
					${renderStatusChip('需要审阅', 'warning')}
				</div>
				<div class="pet-lab-blueprint__review-grid">
					<img src="${petIdleUrl}" alt="idle 预览" />
					<img src="${petWorkingUrl}" alt="working 预览" />
					<img src="${petHeadPatUrl}" alt="head pat 预览" />
					<img src="${petShyUrl}" alt="shy 预览" />
				</div>
			</div>
			<aside class="pet-ui-surface-card pet-lab-blueprint__review-summary" data-lab-blueprint-review-summary>
				<p class="pet-lab-blueprint__kicker">.zpet package</p>
				<h3>xiaoz-authoring-2026-06-07.zpet</h3>
				<dl>
					<div><dt>素材</dt><dd>17 slots · 31 images</dd></div>
					<div><dt>覆盖</dt><dd>核心动作完整，2 个反馈动作待补</dd></div>
					<div><dt>来源</dt><dd>本机 Hatch 输出，可离线安装</dd></div>
				</dl>
				<div class="pet-lab-blueprint__review-actions">
					<button class="pet-ui-button pet-ui-button--ghost" type="button">返回调整</button>
					<button class="pet-ui-button pet-ui-button--primary" type="button">确认安装</button>
				</div>
			</aside>
		</section>
	`;
}

function renderConfigContent(): string {
	return `
		<section class="pet-lab-blueprint__workspace pet-lab-blueprint__workspace--config" aria-labelledby="lab-blueprint-config-title">
			<div class="pet-lab-blueprint__config-detail" data-lab-blueprint-credential-section>
				<div class="pet-lab-blueprint__object-header">
					<div>
						<p class="pet-lab-blueprint__kicker">Provider</p>
						<h3 id="lab-blueprint-config-title">OpenAI Compatible</h3>
						<span>provider object header · credential section</span>
					</div>
					${renderStatusChip('已保存凭据', 'success')}
				</div>
				<section class="pet-lab-blueprint__credential-section" aria-label="Provider credential">
					<label class="pet-ui-field">
						<div class="pet-ui-field__header">
							<span class="pet-ui-field__title">服务商</span>
							<output>当前</output>
						</div>
						<select class="pet-ui-select">
							<option>OpenAI Compatible</option>
						</select>
					</label>
					<label class="pet-ui-field">
						<div class="pet-ui-field__header">
							<span class="pet-ui-field__title">API Key</span>
							<output>隐藏</output>
						</div>
						<input class="pet-ui-text-input" type="password" value="saved-token" />
						<span class="pet-ui-field__hint">凭据只展示保存状态，不把明文带入摘要。</span>
					</label>
				</section>
				<div class="pet-lab-blueprint__review-actions">
					<button class="pet-ui-button pet-ui-button--danger" type="button">清除</button>
					<button class="pet-ui-button pet-ui-button--primary" type="button">保存</button>
				</div>
			</div>
			<aside class="pet-lab-blueprint__environment-panel" data-lab-blueprint-environment-summary>
				<details class="pet-ui-disclosure" open>
					<summary class="pet-ui-disclosure__summary">本机生成环境</summary>
					<ul class="pet-ui-disclosure__body pet-lab-blueprint__environment-list">
						<li class="pet-ui-list-row"><span class="pet-ui-list-row__copy"><span class="pet-ui-list-row__title">输出目录</span><span class="pet-ui-list-row__meta">仅在高级信息中展示</span></span><code class="pet-ui-list-row__value">app-data/hatch</code></li>
						<li class="pet-ui-list-row"><span class="pet-ui-list-row__copy"><span class="pet-ui-list-row__title">抠图工具</span><span class="pet-ui-list-row__meta">local pipeline</span></span><strong class="pet-ui-list-row__value">ready</strong></li>
						<li class="pet-ui-list-row"><span class="pet-ui-list-row__copy"><span class="pet-ui-list-row__title">导出格式</span><span class="pet-ui-list-row__meta">安装前审阅可用</span></span><strong class="pet-ui-list-row__value">PNG / WebP</strong></li>
					</ul>
				</details>
			</aside>
		</section>
	`;
}

const LAB_BLUEPRINT_STATES: LabBlueprintState[] = [
	{
		id: 'persona-input',
		navIndex: '01',
		navLabel: '人设图',
		navMeta: 'input · preview',
		title: '人设图输入',
		summary: '收集名字、描述、画风和参考图，生成可审阅的人设预览。',
		status: '等待生成',
		statusTone: 'neutral',
		stage: '空状态',
		progress: '0 / 17 slots',
		reference: 'Chatbox shell',
		primaryAction: '创建任务',
		secondaryAction: '选择参考图',
		content: renderPersonaInputContent(),
	},
	{
		id: 'slot-task-running',
		navIndex: '02',
		navLabel: '槽位素材',
		navMeta: 'task · coverage',
		title: '槽位素材任务中',
		summary: '展示当前任务阶段、slot 覆盖、继续生成、取消、重试和清理入口。',
		status: '生成中',
		statusTone: 'info',
		stage: '运行中',
		progress: '8 / 17 slots',
		reference: 'Open WebUI canvas',
		primaryAction: '继续生成',
		secondaryAction: '取消任务',
		content: renderSlotTaskContent(),
	},
	{
		id: 'package-review',
		navIndex: '03',
		navLabel: '安装审阅',
		navMeta: 'review · install',
		title: '安装前审阅',
		summary: '安装前确认 .zpet 包摘要、素材数量、覆盖状态和预览结果。',
		status: '需要审阅',
		statusTone: 'warning',
		stage: 'needs-review',
		progress: '31 images',
		reference: 'review object',
		primaryAction: '确认安装',
		secondaryAction: '返回调整',
		content: renderReviewContent(),
	},
	{
		id: 'configuration',
		navIndex: '04',
		navLabel: '配置',
		navMeta: 'provider · local',
		title: '配置页',
		summary: '展示 provider 凭据状态、保存 / 清除动作和本机生成环境摘要。',
		status: '已保存凭据',
		statusTone: 'success',
		stage: '安装成功后下一步入口',
		progress: 'ready',
		reference: 'Cherry Studio detail',
		primaryAction: '保存',
		secondaryAction: '清除',
		content: renderConfigContent(),
	},
];

function renderLabBlueprintNav(activeState: LabBlueprintState): string {
	return LAB_BLUEPRINT_STATES.map((state) => `
		<button
			class="pet-lab-blueprint__nav-item"
			type="button"
			aria-pressed="${state.id === activeState.id ? 'true' : 'false'}"
			data-lab-blueprint-state-nav="${state.id}"
		>
			<strong>${state.navIndex}</strong>
			<span>${state.navLabel}</span>
			<small>${state.navMeta}</small>
		</button>
	`).join('');
}

function renderLabBlueprintState(state: LabBlueprintState): string {
	return `
		<div class="pet-lab-blueprint__window" data-lab-blueprint-state="${state.id}" data-lab-blueprint-version="v2">
			<aside class="pet-lab-blueprint__sidebar" aria-label="Lab 蓝图状态">
				<div class="pet-lab-blueprint__brand">
					<div class="pet-lab-blueprint__brand-mark">Z</div>
					<div>
						<p class="pet-lab-blueprint__kicker">Pet Lab v2</p>
						<h2>桌宠实验室</h2>
						<span>modern authoring system</span>
					</div>
				</div>
				<nav class="pet-lab-blueprint__nav">
					${renderLabBlueprintNav(state)}
				</nav>
				<ul class="pet-lab-blueprint__sizes" aria-label="布局验收尺寸">
					${renderLayoutSizes()}
				</ul>
			</aside>
			<main class="pet-lab-blueprint__main">
				<div class="pet-lab-blueprint__topbar" data-lab-blueprint-topbar>
					<div class="pet-lab-blueprint__breadcrumbs">
						<span>Hatch</span>
						<span>${state.navLabel}</span>
					</div>
					<div class="pet-lab-blueprint__topbar-meta">
						${renderStatusChip(state.reference, 'neutral')}
						${renderStatusChip(state.status, state.statusTone)}
					</div>
				</div>
				<header class="pet-lab-blueprint__toolbar" data-lab-blueprint-toolbar>
					<div class="pet-lab-blueprint__toolbar-copy">
						<p class="pet-lab-blueprint__kicker">Blueprint v2</p>
						<h1>${state.title}</h1>
						<p>${state.summary}</p>
					</div>
					<div class="pet-lab-blueprint__toolbar-actions">
						<button class="pet-ui-button pet-ui-button--ghost" type="button">${state.secondaryAction}</button>
						<button class="pet-ui-button pet-ui-button--primary" type="button">${state.primaryAction}</button>
					</div>
				</header>
				<div class="pet-lab-blueprint__task-strip" data-lab-blueprint-task-summary>
					<div class="pet-ui-status-strip">
						<span class="pet-ui-status-strip__label">当前阶段</span>
						<span class="pet-ui-status-strip__meta">${state.stage}</span>
					</div>
					<div class="pet-ui-status-strip">
						<span class="pet-ui-status-strip__label">覆盖</span>
						<span class="pet-ui-status-strip__meta">${state.progress}</span>
					</div>
					<div class="pet-ui-status-strip">
						<span class="pet-ui-status-strip__label">下一步</span>
						<span class="pet-ui-status-strip__meta">${state.primaryAction}</span>
					</div>
				</div>
				${state.content}
			</main>
		</div>
	`;
}

function setupLabBlueprintNavigation(root: HTMLElement): () => void {
	const host = root.querySelector<HTMLElement>('[data-lab-blueprint-demo-root]');
	if (!host) {
		return () => {};
	}

	const renderState = (stateId: string): void => {
		const nextState = LAB_BLUEPRINT_STATES.find((state) => state.id === stateId) ?? LAB_BLUEPRINT_STATES[0];
		host.innerHTML = renderLabBlueprintState(nextState);
		for (const button of host.querySelectorAll<HTMLButtonElement>('[data-lab-blueprint-state-nav]')) {
			button.addEventListener('click', handleStateNavClick);
		}
	};

	const handleStateNavClick = (event: Event): void => {
		const button = event.currentTarget as HTMLButtonElement;
		const stateId = button.dataset.labBlueprintStateNav;
		if (stateId) {
			renderState(stateId);
		}
	};

	renderState(LAB_BLUEPRINT_STATES[0].id);

	return () => {
		for (const button of host.querySelectorAll<HTMLButtonElement>('[data-lab-blueprint-state-nav]')) {
			button.removeEventListener('click', handleStateNavClick);
		}
	};
}

export const petPlaygroundLabBlueprintDemo: PetPlaygroundDemoDefinition = {
	id: 'lab-blueprint',
	label: 'Lab 蓝图',
	description: 'v2 静态 Lab authoring system 蓝图',
	render: () => `
		<section class="pet-playground-demo pet-lab-blueprint" data-lab-blueprint-demo-root>
			${renderLabBlueprintState(LAB_BLUEPRINT_STATES[0])}
		</section>
	`.trim(),
	setup: (root) => setupLabBlueprintNavigation(root),
};
