import petFeedbackHeadPatUrl from './assets/pet-feedback-head-pat.webp';
import petIdleUrl from './assets/pet-idle.webp';
import petRestPhoneUrl from './assets/pet-rest-phone.webp';
import type { PetPlaygroundDemoDefinition } from './pet-playground-registry';

interface CardRefactorTemplate {
	id: string;
	label: string;
	playbackLabel: string;
}

interface CardRefactorActionGroup {
	id: string;
	eyebrow: string;
	stateGroupName: string;
	name: string;
	description: string;
	runtimeSummary: string;
	previewSrc: string;
	templates: readonly CardRefactorTemplate[];
	defaultTemplateId: string;
	defaultDurationMs: number;
}

interface CardRefactorEditableState {
	durationMs: number;
	templateId: string;
}

const CARD_REFACTOR_DURATION_MIN_MS = 2000;
const CARD_REFACTOR_DURATION_MAX_MS = 20000;
const CARD_REFACTOR_DURATION_STEP_MS = 500;

const CARD_REFACTOR_IDLE_TEMPLATES: readonly CardRefactorTemplate[] = [
	{ id: 'soft-breath', label: '轻呼吸', playbackLabel: '循环' },
	{ id: 'idle-pulse', label: '缓慢呼吸', playbackLabel: '循环' },
	{ id: 'subtle-lift', label: '轻轻抬头', playbackLabel: '播放一次' },
] as const;

const CARD_REFACTOR_REST_PHONE_TEMPLATES: readonly CardRefactorTemplate[] = [
	{ id: 'rest-phone-loop', label: '拿手机循环', playbackLabel: '循环' },
	{ id: 'rest-phone-once', label: '拿手机一次', playbackLabel: '播放一次' },
] as const;

const CARD_REFACTOR_HEAD_PAT_TEMPLATES: readonly CardRefactorTemplate[] = [
	{ id: 'head-pat-shy', label: '摸头害羞', playbackLabel: '播放一次' },
	{ id: 'head-pat-bounce', label: '摸头蹦跳', playbackLabel: '播放一次' },
] as const;

const CARD_REFACTOR_PRIMARY_ACTION_GROUP: CardRefactorActionGroup = {
	id: 'idle',
	eyebrow: 'idle',
	stateGroupName: '默认待机',
	name: '轻呼吸',
	description: '桌宠默认待机时的轻微起伏。',
	runtimeSummary: '轻呼吸循环 · 无特效',
	previewSrc: petIdleUrl,
	templates: CARD_REFACTOR_IDLE_TEMPLATES,
	defaultTemplateId: 'soft-breath',
	defaultDurationMs: 6000,
};

const CARD_REFACTOR_STRIP_ACTION_GROUPS: readonly CardRefactorActionGroup[] = [
	CARD_REFACTOR_PRIMARY_ACTION_GROUP,
	{
		id: 'rest-phone',
		eyebrow: 'free-activity',
		stateGroupName: '自由活动',
		name: '摸鱼 · 手机',
		description: '自由活动中的拿手机动作。',
		runtimeSummary: '拿手机循环 · 无特效',
		previewSrc: petRestPhoneUrl,
		templates: CARD_REFACTOR_REST_PHONE_TEMPLATES,
		defaultTemplateId: 'rest-phone-loop',
		defaultDurationMs: 8000,
	},
	{
		id: 'feedback-head-pat',
		eyebrow: 'feedback',
		stateGroupName: '交互反馈',
		name: '摸头反馈',
		description: '摸头之后的害羞反馈。',
		runtimeSummary: '摸头一次 · 轻微缩放',
		previewSrc: petFeedbackHeadPatUrl,
		templates: CARD_REFACTOR_HEAD_PAT_TEMPLATES,
		defaultTemplateId: 'head-pat-shy',
		defaultDurationMs: 3000,
	},
] as const;

interface CardRefactorDemoState {
	overlay: CardRefactorEditableState & { isDurationPopoverOpen: boolean };
	tile: CardRefactorEditableState & { isEditorOpen: boolean };
	strip: Map<string, CardRefactorEditableState>;
}

function clampCardRefactorDurationMs(value: number): number {
	if (!Number.isFinite(value)) {
		return CARD_REFACTOR_PRIMARY_ACTION_GROUP.defaultDurationMs;
	}

	const stepped =
		Math.round(value / CARD_REFACTOR_DURATION_STEP_MS) *
		CARD_REFACTOR_DURATION_STEP_MS;

	return Math.max(
		CARD_REFACTOR_DURATION_MIN_MS,
		Math.min(CARD_REFACTOR_DURATION_MAX_MS, stepped),
	);
}

function formatCardRefactorDuration(durationMs: number): string {
	const seconds = durationMs / 1000;

	return Number.isInteger(seconds)
		? `${seconds.toFixed(0)}s`
		: `${seconds.toFixed(1)}s`;
}

function resolveCardRefactorTemplate(
	actionGroup: CardRefactorActionGroup,
	templateId: string,
): CardRefactorTemplate {
	return (
		actionGroup.templates.find((template) => template.id === templateId) ??
		actionGroup.templates[0]
	);
}

function resolveCardRefactorStatusLabel(
	actionGroup: CardRefactorActionGroup,
	state: CardRefactorEditableState,
): string {
	const isCustomized =
		state.templateId !== actionGroup.defaultTemplateId ||
		state.durationMs !== actionGroup.defaultDurationMs;

	return isCustomized ? 'Custom' : 'Default';
}

function renderCardRefactorHeader(): string {
	return `
		<header class="pet-playground-card-refactor__hero">
			<p class="pet-console-section__eyebrow">Action group card refactor</p>
			<h2>动作组卡片备选方案</h2>
			<p class="pet-console-section__caption">以下按「列表式」自上而下分行展示，每一行是一块完整宽度的试验卡片，版式贴近控制台动作组：左侧预览、右侧分栏子卡片。三种方案依次为 Media-first Overlay、Inline-edit Strip、Live Preview Tile，可在各自区域内直接改时长、切模板、试替换素材。</p>
		</header>
	`.trim();
}

function renderTemplateOptions(
	templates: readonly CardRefactorTemplate[],
	selectedTemplateId: string,
): string {
	return templates
		.map(
			(template) =>
				`<option value="${template.id}"${template.id === selectedTemplateId ? ' selected' : ''}>${template.label}</option>`,
		)
		.join('');
}

function renderOverlayVariant(
	actionGroup: CardRefactorActionGroup,
	state: CardRefactorDemoState['overlay'],
): string {
	const selectedTemplate = resolveCardRefactorTemplate(
		actionGroup,
		state.templateId,
	);
	const statusLabel = resolveCardRefactorStatusLabel(actionGroup, state);

	return `
		<article
			class="pet-playground-card-refactor__variant pet-playground-card-refactor__variant--overlay"
			data-card-variant="overlay"
			data-overlay-status="${statusLabel.toLowerCase()}"
		>
			<header class="pet-playground-card-refactor__variant-header">
				<p class="pet-playground-card-refactor__variant-eyebrow">Variant A</p>
				<h3>Media-first Overlay</h3>
				<p>控制台版式：左预览 + 右子卡片；时长用 chip 展开滑条（就地弹层）。</p>
			</header>
			<div class="pet-playground-card-refactor__console-body pet-playground-card-refactor-overlay" data-overlay-root>
				<div class="pet-playground-card-refactor__preview-column">
					<span class="pet-playground-card-refactor__preview-label">预览</span>
					<button
						class="pet-playground-card-refactor-overlay__preview"
						type="button"
						data-overlay-pick-image
						aria-label="替换 ${actionGroup.name} 的素材"
					>
						<img src="${actionGroup.previewSrc}" alt="${actionGroup.name}" draggable="false" />
						<span class="pet-playground-card-refactor-overlay__preview-overlay" aria-hidden="true">更换素材</span>
					</button>
				</div>
				<div class="pet-playground-card-refactor__controls-column">
					<div class="pet-playground-card-refactor__card-top">
						<div class="pet-playground-card-refactor-overlay__meta">
							<span class="pet-playground-card-refactor-overlay__tag">${actionGroup.eyebrow}</span>
							<span>${actionGroup.stateGroupName}</span>
							<span class="pet-playground-card-refactor-overlay__status" data-overlay-status-label>${statusLabel}</span>
						</div>
						<p class="pet-playground-card-refactor__runtime-line" data-overlay-summary>${formatCardRefactorDuration(state.durationMs)} · ${selectedTemplate.label} · ${selectedTemplate.playbackLabel}</p>
					</div>
					<h4 class="pet-playground-card-refactor__action-title">${actionGroup.name}</h4>
					<p class="pet-playground-card-refactor-overlay__description">${actionGroup.description}</p>
					<div class="pet-playground-card-refactor-subcard">
						<div class="pet-playground-card-refactor-subcard__toolbar">
							<button
								class="pet-playground-card-refactor-subcard__button pet-playground-card-refactor-subcard__button--primary"
								type="button"
								data-overlay-pick-image
							>从图库选择</button>
							<button
								class="pet-playground-card-refactor-subcard__button"
								type="button"
								data-overlay-reset
							>恢复默认</button>
						</div>
						<p class="pet-playground-card-refactor-subcard__caption">当前模板：<strong data-overlay-template-label>${selectedTemplate.label}</strong> · ${selectedTemplate.playbackLabel}</p>
					</div>
					<div class="pet-playground-card-refactor-subcard">
						<div class="pet-playground-card-refactor-subcard__head">
							<span class="pet-playground-card-refactor-subcard__title">停留时长</span>
							<span class="pet-playground-card-refactor-subcard__value" data-overlay-duration-output>${formatCardRefactorDuration(state.durationMs)}</span>
						</div>
						<div class="pet-playground-card-refactor-overlay__chips pet-playground-card-refactor-overlay__chips--in-subcard">
							<div class="pet-playground-card-refactor-overlay__chip" data-overlay-duration-chip>
								<button
									class="pet-playground-card-refactor-overlay__chip-trigger"
									type="button"
									data-overlay-duration-trigger
									aria-expanded="${state.isDurationPopoverOpen ? 'true' : 'false'}"
									aria-controls="card-refactor-overlay-duration-popover"
								>
									<span class="pet-playground-card-refactor-overlay__chip-label">调整</span>
									<strong class="pet-playground-card-refactor-overlay__chip-trigger-hint">展开滑条</strong>
								</button>
								<div
									class="pet-playground-card-refactor-overlay__chip-popover pet-playground-card-refactor-overlay__chip-popover--block"
									id="card-refactor-overlay-duration-popover"
									data-overlay-duration-popover
									${state.isDurationPopoverOpen ? '' : 'hidden'}
								>
									<input
										class="pet-playground-card-refactor-overlay__chip-slider"
										type="range"
										data-overlay-duration-input
										min="${CARD_REFACTOR_DURATION_MIN_MS}"
										max="${CARD_REFACTOR_DURATION_MAX_MS}"
										step="${CARD_REFACTOR_DURATION_STEP_MS}"
										value="${state.durationMs}"
										aria-label="停留时长"
									/>
								</div>
							</div>
						</div>
						<p class="pet-playground-card-refactor-subcard__hint">与运行态停留时长同步（示意文案）。</p>
					</div>
					<div class="pet-playground-card-refactor-subcard">
						<div class="pet-playground-card-refactor-subcard__head">
							<span class="pet-playground-card-refactor-subcard__title">动作模板</span>
						</div>
						<label class="pet-playground-card-refactor-subcard__select-wrap">
							<span class="pet-playground-card-refactor-strip__sr-only">动作模板</span>
							<select data-overlay-template class="pet-playground-card-refactor-subcard__select" aria-label="动作模板">
								${renderTemplateOptions(actionGroup.templates, state.templateId)}
							</select>
						</label>
						<p class="pet-playground-card-refactor-subcard__hint">切换后下次进入该动作组时生效（示意）。</p>
					</div>
					<div class="pet-playground-card-refactor-subcard pet-playground-card-refactor-subcard--readonly">
						<div class="pet-playground-card-refactor-subcard__head">
							<span class="pet-playground-card-refactor-subcard__title">播放类型</span>
						</div>
						<p class="pet-playground-card-refactor-subcard__readonly" data-overlay-playback>${
							selectedTemplate.playbackLabel === '循环' ? '循环播放' : '播放一次'
						}</p>
						<p class="pet-playground-card-refactor-subcard__hint">由模板决定，此处只读。</p>
					</div>
					<p class="pet-playground-card-refactor__activity" data-overlay-activity aria-live="polite"></p>
				</div>
			</div>
		</article>
	`.trim();
}

function renderStripRow(
	actionGroup: CardRefactorActionGroup,
	state: CardRefactorEditableState,
): string {
	const selectedTemplate = resolveCardRefactorTemplate(
		actionGroup,
		state.templateId,
	);
	const statusLabel = resolveCardRefactorStatusLabel(actionGroup, state);

	return `
		<div
			class="pet-playground-card-refactor-strip__row"
			data-strip-row="${actionGroup.id}"
			data-strip-row-status="${statusLabel.toLowerCase()}"
		>
			<button
				class="pet-playground-card-refactor-strip__thumb"
				type="button"
				data-strip-pick-image="${actionGroup.id}"
				aria-label="替换 ${actionGroup.name} 的素材"
			>
				<img src="${actionGroup.previewSrc}" alt="${actionGroup.name}" draggable="false" />
			</button>
			<div class="pet-playground-card-refactor-strip__meta">
				<strong>${actionGroup.name}</strong>
				<span>${actionGroup.eyebrow} · ${actionGroup.stateGroupName}</span>
			</div>
			<label class="pet-playground-card-refactor-strip__select">
				<span class="pet-playground-card-refactor-strip__sr-only">模板</span>
				<select data-strip-template="${actionGroup.id}">
					${renderTemplateOptions(actionGroup.templates, state.templateId)}
				</select>
				<span aria-hidden="true">▾</span>
			</label>
			<label class="pet-playground-card-refactor-strip__duration">
				<span class="pet-playground-card-refactor-strip__sr-only">时长</span>
				<input
					type="range"
					data-strip-duration="${actionGroup.id}"
					min="${CARD_REFACTOR_DURATION_MIN_MS}"
					max="${CARD_REFACTOR_DURATION_MAX_MS}"
					step="${CARD_REFACTOR_DURATION_STEP_MS}"
					value="${state.durationMs}"
				/>
				<output data-strip-duration-output="${actionGroup.id}">${formatCardRefactorDuration(state.durationMs)}</output>
			</label>
			<span
				class="pet-playground-card-refactor-strip__status"
				data-strip-status="${actionGroup.id}"
				title="${selectedTemplate.label} · ${selectedTemplate.playbackLabel}"
			>${statusLabel}</span>
		</div>
	`.trim();
}

function renderStripVariant(stripState: Map<string, CardRefactorEditableState>): string {
	return `
		<article
			class="pet-playground-card-refactor__variant pet-playground-card-refactor__variant--strip"
			data-card-variant="strip"
		>
			<header class="pet-playground-card-refactor__variant-header">
				<p class="pet-playground-card-refactor__variant-eyebrow">Variant B</p>
				<h3>Inline-edit Strip</h3>
				<p>模拟最终「动作组列表」：多条动作组自上而下逐行排列，每行内联模板与时长。</p>
			</header>
			<div class="pet-playground-card-refactor-strip-panel" data-strip-root>
				${CARD_REFACTOR_STRIP_ACTION_GROUPS.map((actionGroup) =>
					renderStripRow(
						actionGroup,
						stripState.get(actionGroup.id) ?? {
							durationMs: actionGroup.defaultDurationMs,
							templateId: actionGroup.defaultTemplateId,
						},
					),
				).join('')}
			</div>
			<p class="pet-playground-card-refactor__activity" data-strip-activity aria-live="polite"></p>
		</article>
	`.trim();
}

function renderTileVariant(
	actionGroup: CardRefactorActionGroup,
	state: CardRefactorDemoState['tile'],
): string {
	const selectedTemplate = resolveCardRefactorTemplate(
		actionGroup,
		state.templateId,
	);
	const statusLabel = resolveCardRefactorStatusLabel(actionGroup, state);
	const captionMeta = `${actionGroup.eyebrow} · ${formatCardRefactorDuration(state.durationMs)} · ${selectedTemplate.label}`;

	return `
		<article
			class="pet-playground-card-refactor__variant pet-playground-card-refactor__variant--tile"
			data-card-variant="tile"
			data-tile-expanded="${state.isEditorOpen ? 'true' : 'false'}"
			data-overlay-status="${statusLabel.toLowerCase()}"
		>
			<header class="pet-playground-card-refactor__variant-header">
				<p class="pet-playground-card-refactor__variant-eyebrow">Variant C</p>
				<h3>Live Preview Tile</h3>
				<p>与同一张控制台卡片相同的左右分栏：左侧大预览，右侧子卡片编辑区；可收起编辑条。</p>
			</header>
			<div class="pet-playground-card-refactor-tile" data-tile-root>
				<div class="pet-playground-card-refactor__console-body">
					<div class="pet-playground-card-refactor__preview-column pet-playground-card-refactor-tile__preview-column">
						<span class="pet-playground-card-refactor__preview-label">预览</span>
						<figure class="pet-playground-card-refactor-tile__preview">
							<img src="${actionGroup.previewSrc}" alt="${actionGroup.name}" draggable="false" />
							<button
								class="pet-playground-card-refactor-tile__toggle"
								type="button"
								data-tile-toggle
								aria-expanded="${state.isEditorOpen ? 'true' : 'false'}"
								aria-controls="card-refactor-tile-editor"
							>
								<span data-tile-toggle-label>${state.isEditorOpen ? '收起编辑' : '编辑'}</span>
							</button>
						</figure>
					</div>
					<div class="pet-playground-card-refactor__controls-column">
						<div class="pet-playground-card-refactor__card-top">
							<div class="pet-playground-card-refactor-tile__meta">
								<span class="pet-playground-card-refactor-overlay__tag">${actionGroup.eyebrow}</span>
								<span>${actionGroup.stateGroupName}</span>
								<span class="pet-playground-card-refactor-overlay__status" data-tile-status>${statusLabel}</span>
							</div>
							<p class="pet-playground-card-refactor__runtime-line" data-tile-summary>${formatCardRefactorDuration(state.durationMs)} · ${selectedTemplate.label} · ${selectedTemplate.playbackLabel}</p>
						</div>
						<h4 class="pet-playground-card-refactor__action-title">${actionGroup.name}</h4>
						<p class="pet-playground-card-refactor-overlay__description">${actionGroup.description}</p>
						<p class="pet-playground-card-refactor-tile__caption-inline"><span data-tile-caption-meta>${captionMeta}</span></p>
						<div
							class="pet-playground-card-refactor-tile__editor"
							id="card-refactor-tile-editor"
							data-tile-editor
							${state.isEditorOpen ? '' : 'hidden'}
						>
							<div class="pet-playground-card-refactor-subcard">
								<div class="pet-playground-card-refactor-subcard__toolbar">
									<button
										class="pet-playground-card-refactor-subcard__button pet-playground-card-refactor-subcard__button--primary"
										type="button"
										data-tile-pick-image
									>从图库选择</button>
									<button
										class="pet-playground-card-refactor-subcard__button"
										type="button"
										data-tile-reset
									>恢复默认</button>
								</div>
							</div>
							<div class="pet-playground-card-refactor-subcard">
								<div class="pet-playground-card-refactor-subcard__head">
									<span class="pet-playground-card-refactor-subcard__title">停留时长</span>
									<span class="pet-playground-card-refactor-subcard__value" data-tile-duration-output>${formatCardRefactorDuration(state.durationMs)}</span>
								</div>
								<label class="pet-playground-card-refactor-tile__slider-row">
									<span class="pet-playground-card-refactor-strip__sr-only">停留时长</span>
									<input
										type="range"
										data-tile-duration
										min="${CARD_REFACTOR_DURATION_MIN_MS}"
										max="${CARD_REFACTOR_DURATION_MAX_MS}"
										step="${CARD_REFACTOR_DURATION_STEP_MS}"
										value="${state.durationMs}"
									/>
								</label>
								<p class="pet-playground-card-refactor-subcard__hint">与运行态停留时长同步（示意）。</p>
							</div>
							<div class="pet-playground-card-refactor-subcard">
								<div class="pet-playground-card-refactor-subcard__head">
									<span class="pet-playground-card-refactor-subcard__title">动作模板</span>
								</div>
								<label class="pet-playground-card-refactor-subcard__select-wrap">
									<span class="pet-playground-card-refactor-strip__sr-only">动作模板</span>
									<select data-tile-template class="pet-playground-card-refactor-subcard__select" aria-label="动作模板">
										${renderTemplateOptions(actionGroup.templates, state.templateId)}
									</select>
								</label>
								<p class="pet-playground-card-refactor-subcard__hint">切换后下次进入该动作组时生效（示意）。</p>
							</div>
							<div class="pet-playground-card-refactor-subcard pet-playground-card-refactor-subcard--readonly">
								<div class="pet-playground-card-refactor-subcard__head">
									<span class="pet-playground-card-refactor-subcard__title">播放类型</span>
								</div>
								<p class="pet-playground-card-refactor-subcard__readonly" data-tile-playback>${
									selectedTemplate.playbackLabel === '循环' ? '循环播放' : '播放一次'
								}</p>
								<p class="pet-playground-card-refactor-subcard__hint">由模板决定，此处只读。</p>
							</div>
						</div>
						<p class="pet-playground-card-refactor__activity" data-tile-activity aria-live="polite"></p>
					</div>
				</div>
			</div>
		</article>
	`.trim();
}

function renderCardRefactorMarkup(state: CardRefactorDemoState): string {
	return `
		<section class="pet-playground-demo pet-playground-card-refactor" data-card-refactor-demo-root>
			${renderCardRefactorHeader()}
			<div class="pet-playground-card-refactor__grid">
				${renderOverlayVariant(CARD_REFACTOR_PRIMARY_ACTION_GROUP, state.overlay)}
				${renderStripVariant(state.strip)}
				${renderTileVariant(CARD_REFACTOR_PRIMARY_ACTION_GROUP, state.tile)}
			</div>
		</section>
	`.trim();
}

function createInitialCardRefactorState(): CardRefactorDemoState {
	const strip = new Map<string, CardRefactorEditableState>();

	for (const actionGroup of CARD_REFACTOR_STRIP_ACTION_GROUPS) {
		strip.set(actionGroup.id, {
			durationMs: actionGroup.defaultDurationMs,
			templateId: actionGroup.defaultTemplateId,
		});
	}

	return {
		overlay: {
			durationMs: CARD_REFACTOR_PRIMARY_ACTION_GROUP.defaultDurationMs,
			templateId: CARD_REFACTOR_PRIMARY_ACTION_GROUP.defaultTemplateId,
			isDurationPopoverOpen: false,
		},
		tile: {
			durationMs: CARD_REFACTOR_PRIMARY_ACTION_GROUP.defaultDurationMs,
			templateId: CARD_REFACTOR_PRIMARY_ACTION_GROUP.defaultTemplateId,
			isEditorOpen: true,
		},
		strip,
	};
}

function requireElement<T extends HTMLElement>(
	root: ParentNode,
	selector: string,
): T {
	const element = root.querySelector<T>(selector);

	if (!element) {
		throw new Error(`Card refactor demo missing required element: ${selector}`);
	}

	return element;
}

function setupOverlayVariant(
	root: HTMLElement,
	state: CardRefactorDemoState['overlay'],
): () => void {
	const actionGroup = CARD_REFACTOR_PRIMARY_ACTION_GROUP;
	const variantRoot = requireElement<HTMLElement>(
		root,
		'[data-card-variant="overlay"]',
	);
	const durationTrigger = requireElement<HTMLButtonElement>(
		variantRoot,
		'[data-overlay-duration-trigger]',
	);
	const durationPopover = requireElement<HTMLElement>(
		variantRoot,
		'[data-overlay-duration-popover]',
	);
	const durationInput = requireElement<HTMLInputElement>(
		variantRoot,
		'[data-overlay-duration-input]',
	);
	const durationOutput = requireElement<HTMLElement>(
		variantRoot,
		'[data-overlay-duration-output]',
	);
	const templateSelect = requireElement<HTMLSelectElement>(
		variantRoot,
		'[data-overlay-template]',
	);
	const summary = requireElement<HTMLElement>(
		variantRoot,
		'[data-overlay-summary]',
	);
	const statusLabel = requireElement<HTMLElement>(
		variantRoot,
		'[data-overlay-status-label]',
	);
	const pickImageButtons = variantRoot.querySelectorAll<HTMLButtonElement>(
		'[data-overlay-pick-image]',
	);
	const resetButton = requireElement<HTMLButtonElement>(
		variantRoot,
		'[data-overlay-reset]',
	);
	const activity = requireElement<HTMLElement>(
		variantRoot,
		'[data-overlay-activity]',
	);
	const templateLabel = requireElement<HTMLElement>(
		variantRoot,
		'[data-overlay-template-label]',
	);
	const playbackLine = requireElement<HTMLElement>(
		variantRoot,
		'[data-overlay-playback]',
	);

	if (pickImageButtons.length === 0) {
		throw new Error('Card refactor overlay missing pick image control');
	}

	const sync = (): void => {
		const selectedTemplate = resolveCardRefactorTemplate(
			actionGroup,
			state.templateId,
		);
		const label = resolveCardRefactorStatusLabel(actionGroup, state);

		durationInput.value = String(state.durationMs);
		durationOutput.textContent = formatCardRefactorDuration(state.durationMs);
		templateSelect.value = state.templateId;
		summary.textContent = `${formatCardRefactorDuration(state.durationMs)} · ${selectedTemplate.label} · ${selectedTemplate.playbackLabel}`;
		templateLabel.textContent = selectedTemplate.label;
		playbackLine.textContent =
			selectedTemplate.playbackLabel === '循环' ? '循环播放' : '播放一次';
		statusLabel.textContent = label;
		variantRoot.dataset.overlayStatus = label.toLowerCase();
		durationPopover.hidden = !state.isDurationPopoverOpen;
		durationTrigger.setAttribute(
			'aria-expanded',
			state.isDurationPopoverOpen ? 'true' : 'false',
		);
	};

	const setActivity = (message: string): void => {
		activity.textContent = message;
	};

	const closeDurationPopover = (): void => {
		if (!state.isDurationPopoverOpen) {
			return;
		}

		state.isDurationPopoverOpen = false;
		sync();
	};

	const handleDurationTrigger = (): void => {
		state.isDurationPopoverOpen = !state.isDurationPopoverOpen;
		sync();
	};

	const handleDurationInput = (): void => {
		state.durationMs = clampCardRefactorDurationMs(Number(durationInput.value));
		sync();
	};

	const handleTemplateChange = (): void => {
		state.templateId = resolveCardRefactorTemplate(
			actionGroup,
			templateSelect.value,
		).id;
		sync();
		setActivity(
			`已切换动作模板为 ${resolveCardRefactorTemplate(actionGroup, state.templateId).label}`,
		);
	};

	const handlePickImage = (): void => {
		setActivity(`打开图库选择（${actionGroup.name}）`);
	};

	const handleReset = (): void => {
		state.durationMs = actionGroup.defaultDurationMs;
		state.templateId = actionGroup.defaultTemplateId;
		state.isDurationPopoverOpen = false;
		sync();
		setActivity('已恢复默认');
	};

	const handleDocumentClick = (event: MouseEvent): void => {
		if (!state.isDurationPopoverOpen) {
			return;
		}

		const target = event.target;

		if (!(target instanceof Node)) {
			return;
		}

		if (
			durationPopover.contains(target) ||
			durationTrigger.contains(target)
		) {
			return;
		}

		closeDurationPopover();
	};

	durationTrigger.addEventListener('click', handleDurationTrigger);
	durationInput.addEventListener('input', handleDurationInput);
	templateSelect.addEventListener('change', handleTemplateChange);
	for (const pickButton of pickImageButtons) {
		pickButton.addEventListener('click', handlePickImage);
	}
	resetButton.addEventListener('click', handleReset);
	document.addEventListener('click', handleDocumentClick);

	sync();

	return () => {
		durationTrigger.removeEventListener('click', handleDurationTrigger);
		durationInput.removeEventListener('input', handleDurationInput);
		templateSelect.removeEventListener('change', handleTemplateChange);
		for (const pickButton of pickImageButtons) {
			pickButton.removeEventListener('click', handlePickImage);
		}
		resetButton.removeEventListener('click', handleReset);
		document.removeEventListener('click', handleDocumentClick);
	};
}

function setupStripVariant(
	root: HTMLElement,
	stripState: Map<string, CardRefactorEditableState>,
): () => void {
	const variantRoot = requireElement<HTMLElement>(
		root,
		'[data-card-variant="strip"]',
	);
	const activity = requireElement<HTMLElement>(
		variantRoot,
		'[data-strip-activity]',
	);
	const cleanupFns: Array<() => void> = [];

	const setActivity = (message: string): void => {
		activity.textContent = message;
	};

	for (const actionGroup of CARD_REFACTOR_STRIP_ACTION_GROUPS) {
		const row = requireElement<HTMLElement>(
			variantRoot,
			`[data-strip-row="${actionGroup.id}"]`,
		);
		const thumbButton = requireElement<HTMLButtonElement>(
			row,
			`[data-strip-pick-image="${actionGroup.id}"]`,
		);
		const templateSelect = requireElement<HTMLSelectElement>(
			row,
			`[data-strip-template="${actionGroup.id}"]`,
		);
		const durationInput = requireElement<HTMLInputElement>(
			row,
			`[data-strip-duration="${actionGroup.id}"]`,
		);
		const durationOutput = requireElement<HTMLElement>(
			row,
			`[data-strip-duration-output="${actionGroup.id}"]`,
		);
		const statusBadge = requireElement<HTMLElement>(
			row,
			`[data-strip-status="${actionGroup.id}"]`,
		);
		const state = stripState.get(actionGroup.id);

		if (!state) {
			throw new Error(`Card refactor strip state missing for ${actionGroup.id}`);
		}

		const syncRow = (): void => {
			const selectedTemplate = resolveCardRefactorTemplate(
				actionGroup,
				state.templateId,
			);
			const label = resolveCardRefactorStatusLabel(actionGroup, state);

			durationInput.value = String(state.durationMs);
			durationOutput.textContent = formatCardRefactorDuration(state.durationMs);
			templateSelect.value = state.templateId;
			statusBadge.textContent = label;
			statusBadge.title = `${selectedTemplate.label} · ${selectedTemplate.playbackLabel}`;
			row.dataset.stripRowStatus = label.toLowerCase();
		};

		const handleDurationInput = (): void => {
			state.durationMs = clampCardRefactorDurationMs(Number(durationInput.value));
			syncRow();
		};

		const handleTemplateChange = (): void => {
			state.templateId = resolveCardRefactorTemplate(
				actionGroup,
				templateSelect.value,
			).id;
			syncRow();
			setActivity(
				`${actionGroup.name} · 模板改为 ${resolveCardRefactorTemplate(actionGroup, state.templateId).label}`,
			);
		};

		const handlePickImage = (): void => {
			setActivity(`${actionGroup.name} · 打开图库选择`);
		};

		durationInput.addEventListener('input', handleDurationInput);
		templateSelect.addEventListener('change', handleTemplateChange);
		thumbButton.addEventListener('click', handlePickImage);

		cleanupFns.push(() => {
			durationInput.removeEventListener('input', handleDurationInput);
			templateSelect.removeEventListener('change', handleTemplateChange);
			thumbButton.removeEventListener('click', handlePickImage);
		});

		syncRow();
	}

	return () => {
		for (const cleanup of cleanupFns) {
			cleanup();
		}
	};
}

function setupTileVariant(
	root: HTMLElement,
	state: CardRefactorDemoState['tile'],
): () => void {
	const actionGroup = CARD_REFACTOR_PRIMARY_ACTION_GROUP;
	const variantRoot = requireElement<HTMLElement>(
		root,
		'[data-card-variant="tile"]',
	);
	const toggle = requireElement<HTMLButtonElement>(
		variantRoot,
		'[data-tile-toggle]',
	);
	const toggleLabel = requireElement<HTMLElement>(
		variantRoot,
		'[data-tile-toggle-label]',
	);
	const editor = requireElement<HTMLElement>(
		variantRoot,
		'[data-tile-editor]',
	);
	const durationInput = requireElement<HTMLInputElement>(
		variantRoot,
		'[data-tile-duration]',
	);
	const durationOutput = requireElement<HTMLElement>(
		variantRoot,
		'[data-tile-duration-output]',
	);
	const templateSelect = requireElement<HTMLSelectElement>(
		variantRoot,
		'[data-tile-template]',
	);
	const captionMeta = requireElement<HTMLElement>(
		variantRoot,
		'[data-tile-caption-meta]',
	);
	const statusBadge = requireElement<HTMLElement>(
		variantRoot,
		'[data-tile-status]',
	);
	const pickImage = requireElement<HTMLButtonElement>(
		variantRoot,
		'[data-tile-pick-image]',
	);
	const resetButton = requireElement<HTMLButtonElement>(
		variantRoot,
		'[data-tile-reset]',
	);
	const activity = requireElement<HTMLElement>(
		variantRoot,
		'[data-tile-activity]',
	);
	const summaryLine = requireElement<HTMLElement>(
		variantRoot,
		'[data-tile-summary]',
	);
	const playbackLine = requireElement<HTMLElement>(
		variantRoot,
		'[data-tile-playback]',
	);

	const sync = (): void => {
		const selectedTemplate = resolveCardRefactorTemplate(
			actionGroup,
			state.templateId,
		);
		const label = resolveCardRefactorStatusLabel(actionGroup, state);

		durationInput.value = String(state.durationMs);
		durationOutput.textContent = formatCardRefactorDuration(state.durationMs);
		templateSelect.value = state.templateId;
		captionMeta.textContent = `${actionGroup.eyebrow} · ${formatCardRefactorDuration(state.durationMs)} · ${selectedTemplate.label}`;
		summaryLine.textContent = `${formatCardRefactorDuration(state.durationMs)} · ${selectedTemplate.label} · ${selectedTemplate.playbackLabel}`;
		playbackLine.textContent =
			selectedTemplate.playbackLabel === '循环' ? '循环播放' : '播放一次';
		statusBadge.textContent = label;
		variantRoot.dataset.overlayStatus = label.toLowerCase();
		variantRoot.dataset.tileExpanded = state.isEditorOpen ? 'true' : 'false';
		toggle.setAttribute(
			'aria-expanded',
			state.isEditorOpen ? 'true' : 'false',
		);
		toggleLabel.textContent = state.isEditorOpen ? '收起编辑' : '编辑';
		editor.hidden = !state.isEditorOpen;
	};

	const setActivity = (message: string): void => {
		activity.textContent = message;
	};

	const handleToggle = (): void => {
		state.isEditorOpen = !state.isEditorOpen;
		sync();
	};

	const handleDurationInput = (): void => {
		state.durationMs = clampCardRefactorDurationMs(Number(durationInput.value));
		sync();
	};

	const handleTemplateChange = (): void => {
		state.templateId = resolveCardRefactorTemplate(
			actionGroup,
			templateSelect.value,
		).id;
		sync();
		setActivity(
			`已切换动作模板为 ${resolveCardRefactorTemplate(actionGroup, state.templateId).label}`,
		);
	};

	const handlePickImage = (): void => {
		setActivity(`打开图库选择（${actionGroup.name}）`);
	};

	const handleReset = (): void => {
		state.durationMs = actionGroup.defaultDurationMs;
		state.templateId = actionGroup.defaultTemplateId;
		sync();
		setActivity('已恢复默认');
	};

	toggle.addEventListener('click', handleToggle);
	durationInput.addEventListener('input', handleDurationInput);
	templateSelect.addEventListener('change', handleTemplateChange);
	pickImage.addEventListener('click', handlePickImage);
	resetButton.addEventListener('click', handleReset);

	sync();

	return () => {
		toggle.removeEventListener('click', handleToggle);
		durationInput.removeEventListener('input', handleDurationInput);
		templateSelect.removeEventListener('change', handleTemplateChange);
		pickImage.removeEventListener('click', handlePickImage);
		resetButton.removeEventListener('click', handleReset);
	};
}

export const petPlaygroundActionGroupCardRefactorDemo: PetPlaygroundDemoDefinition =
	{
		id: 'action-group-card-refactor',
		label: '动作组卡片重构',
		description: '对比 Overlay / Strip / Tile 三个备选卡片方案的信息密度与编辑手感。',
		render: () => renderCardRefactorMarkup(createInitialCardRefactorState()),
		setup: (container) => {
			const root = container.querySelector<HTMLElement>(
				'[data-card-refactor-demo-root]',
			);

			if (!root) {
				throw new Error('Card refactor demo root failed to mount');
			}

			const state = createInitialCardRefactorState();
			const cleanups = [
				setupOverlayVariant(root, state.overlay),
				setupStripVariant(root, state.strip),
				setupTileVariant(root, state.tile),
			];

			return () => {
				for (const cleanup of cleanups) {
					cleanup();
				}
			};
		},
	};

export const PET_PLAYGROUND_CARD_REFACTOR_DURATION_MIN_MS =
	CARD_REFACTOR_DURATION_MIN_MS;
export const PET_PLAYGROUND_CARD_REFACTOR_DURATION_MAX_MS =
	CARD_REFACTOR_DURATION_MAX_MS;
export const PET_PLAYGROUND_CARD_REFACTOR_DURATION_STEP_MS =
	CARD_REFACTOR_DURATION_STEP_MS;
