import { createPetConsoleToastController } from '../console/pet-console-toast';
import type { PetPlaygroundDemoDefinition } from './pet-playground-registry';

interface PetConsoleToastTemplateOption {
	id: string;
	label: string;
	previewSummary: string;
	feedbackCopy: string;
}

interface PetConsoleToastDemoState {
	templateId: string;
	durationMs: number;
	savedTemplateId: string;
	savedDurationMs: number;
}

const PET_CONSOLE_TOAST_DURATION_MIN_MS = 2000;
const PET_CONSOLE_TOAST_DURATION_MAX_MS = 12000;
const PET_CONSOLE_TOAST_DURATION_STEP_MS = 500;

const PET_CONSOLE_TOAST_TEMPLATE_OPTIONS: readonly PetConsoleToastTemplateOption[] = [
	{
		id: 'soft-breath',
		label: '轻呼吸模板',
		previewSummary: '轻微起伏，适合默认摸头反馈。',
		feedbackCopy: '会在短停顿后回到待机，读起来更柔和。',
	},
	{
		id: 'notice-pop',
		label: '注意到你',
		previewSummary: '更明显的弹起动作，强调被触发的瞬间。',
		feedbackCopy: '适合想让反馈更明确、更容易被感知的版本。',
	},
	{
		id: 'peek-out',
		label: '探头确认',
		previewSummary: '先探出再回收，节奏更短更克制。',
		feedbackCopy: '适合想保持安静表面但仍保留情绪反馈的版本。',
	},
] as const;

const PET_CONSOLE_TOAST_DEFAULT_TEMPLATE_ID = 'soft-breath';
const PET_CONSOLE_TOAST_DEFAULT_DURATION_MS = 6500;

function clampConsoleToastDurationMs(value: number): number {
	const normalizedValue = Number.isFinite(value) ? value : PET_CONSOLE_TOAST_DEFAULT_DURATION_MS;
	const steppedValue =
		Math.round(normalizedValue / PET_CONSOLE_TOAST_DURATION_STEP_MS) *
		PET_CONSOLE_TOAST_DURATION_STEP_MS;

	return Math.max(
		PET_CONSOLE_TOAST_DURATION_MIN_MS,
		Math.min(PET_CONSOLE_TOAST_DURATION_MAX_MS, steppedValue),
	);
}

function formatConsoleToastDuration(milliseconds: number): string {
	const seconds = milliseconds / 1000;

	return Number.isInteger(seconds) ? `${seconds.toFixed(0)}s` : `${seconds.toFixed(1)}s`;
}

function getConsoleToastTemplateOption(templateId: string): PetConsoleToastTemplateOption {
	return (
		PET_CONSOLE_TOAST_TEMPLATE_OPTIONS.find((option) => option.id === templateId) ??
		PET_CONSOLE_TOAST_TEMPLATE_OPTIONS[0]
	);
}

function renderTemplateOptions(): string {
	return PET_CONSOLE_TOAST_TEMPLATE_OPTIONS.map(
		(option) => `<option value="${option.id}">${option.label}</option>`,
	).join('');
}

export const petPlaygroundConsoleToastDemo: PetPlaygroundDemoDefinition = {
	id: 'pet-console-toast-feedback',
	label: '控制台提示反馈',
	description: '模拟动作组设置时的模板、时长与保存反馈，先验证可复用 toast 交互。',
	render: () =>
		`
			<section class="pet-playground-demo pet-playground-console-toast" data-console-toast-demo-root>
				<div class="pet-console-shell pet-playground-console-toast__shell">
					<aside class="pet-console-sidebar">
						<div class="pet-console-sidebar__intro">
							<p class="pet-console-sidebar__eyebrow">Settings feedback</p>
							<h1 class="pet-console-sidebar__title">控制台提示反馈</h1>
							<p class="pet-console-sidebar__lead">先在试验场验证动作组编辑时的轻量 toast，再接回真实设置控制台。</p>
						</div>
						<div class="pet-console-section__summary pet-playground-console-toast__rail-summary">
							<p class="pet-playground-console-toast__summary-label">目标动作组</p>
							<h2 class="pet-playground-console-toast__rail-title">摸头反馈</h2>
							<p class="pet-console-section__caption">更换模板、调整停留时长和保存动作，都会通过同一套通知样式给出反馈。</p>
							<div class="pet-playground-console-toast__rail-metrics">
								<div>
									<span class="pet-playground-console-toast__summary-label">已保存模板</span>
									<strong data-console-toast-saved-template></strong>
								</div>
								<div>
									<span class="pet-playground-console-toast__summary-label">已保存时长</span>
									<strong data-console-toast-saved-duration></strong>
								</div>
								<div>
									<span class="pet-playground-console-toast__summary-label">当前状态</span>
									<strong data-console-toast-draft-status></strong>
								</div>
							</div>
						</div>
					</aside>
					<main class="pet-console-main">
						<section class="pet-console-panel" data-console-toast-panel>
							<div class="pet-console-section__header">
								<div class="pet-console-section__heading">
									<p class="pet-console-section__eyebrow">Action group</p>
									<h2>动作组自定义反馈</h2>
									<p class="pet-console-section__caption">调整模板和停留时长时先给出 polite toast，保存后再给出成功提示。</p>
								</div>
								<p class="pet-playground-console-toast__header-status" data-console-toast-header-status></p>
							</div>
							<div class="pet-console-section__summary" data-console-toast-summary-card>
								<div class="pet-playground-console-toast__summary-grid">
									<div>
										<span class="pet-playground-console-toast__summary-label">草稿模板</span>
										<strong data-console-toast-template-summary></strong>
									</div>
									<div>
										<span class="pet-playground-console-toast__summary-label">草稿时长</span>
										<strong data-console-toast-duration-summary></strong>
									</div>
									<div>
										<span class="pet-playground-console-toast__summary-label">应用方式</span>
										<strong>保存后生效</strong>
									</div>
									<div>
										<span class="pet-playground-console-toast__summary-label">通知语气</span>
										<strong>Neutral / Success</strong>
									</div>
								</div>
							</div>
							<div class="pet-playground-console-toast__editor-grid">
								<label class="pet-console-field" for="console-toast-template">
									<div class="pet-console-field__header">
										<span class="pet-console-field__title">动作模板</span>
									</div>
									<select
										id="console-toast-template"
										class="pet-action-editor-action-card__select"
										data-console-toast-template-select
									>
										${renderTemplateOptions()}
									</select>
									<span class="pet-console-field__hint">切换模板后立即给出一条低打扰提示，提醒用户草稿已变化。</span>
								</label>
								<section class="pet-console-field" aria-labelledby="console-toast-duration-title">
									<div class="pet-console-field__header">
										<span class="pet-console-field__title" id="console-toast-duration-title">停留时长</span>
										<output data-console-toast-duration-output></output>
									</div>
									<div class="pet-playground-console-toast__duration-controls">
										<input
											id="console-toast-duration-range"
											data-console-toast-duration-range
											type="range"
											min="2000"
											max="12000"
											step="500"
										/>
										<label class="pet-playground-console-toast__duration-input-wrap" for="console-toast-duration-number">
											<span>ms</span>
											<input
												id="console-toast-duration-number"
												class="pet-playground-console-toast__duration-input"
												data-console-toast-duration-number
												type="number"
												min="2000"
												max="12000"
												step="500"
											/>
										</label>
									</div>
									<span class="pet-console-field__hint">拖动或输入数值后，同样先走一条 neutral toast，再决定是否保存。</span>
								</section>
							</div>
							<section class="pet-action-editor-action-card pet-playground-console-toast__preview-card" data-console-toast-preview-card>
								<div class="pet-action-editor-action-card__header">
									<div class="pet-action-editor-action-card__copy">
										<div class="pet-action-editor-action-card__state-meta">
											<span class="pet-console-section__eyebrow" data-action-editor-state-tag="feedback">feedback</span>
											<span>Save preview</span>
										</div>
										<h3 data-console-toast-preview-title></h3>
										<p class="pet-action-editor-action-card__description" data-console-toast-preview-summary></p>
										<p class="pet-action-editor-action-card__rule-summary" data-console-toast-preview-copy></p>
									</div>
									<p class="pet-action-editor-action-card__summary-meta" data-console-toast-preview-meta></p>
								</div>
							</section>
							<div class="pet-playground-console-toast__actions">
								<button class="pet-console-button pet-console-button--ghost" type="button" data-console-toast-reset>
									恢复草稿
								</button>
								<button class="pet-console-button pet-console-button--primary" type="button" data-console-toast-save>
									保存设置
								</button>
							</div>
						</section>
					</main>
					<div class="pet-playground-console-toast__toast-anchor" data-console-toast-anchor></div>
				</div>
			</section>
		`.trim(),
	setup: (container) => {
		const root = container.querySelector<HTMLElement>('[data-console-toast-demo-root]');
		const templateSelect = container.querySelector<HTMLSelectElement>('[data-console-toast-template-select]');
		const durationRange = container.querySelector<HTMLInputElement>('[data-console-toast-duration-range]');
		const durationNumber = container.querySelector<HTMLInputElement>('[data-console-toast-duration-number]');
		const durationOutput = container.querySelector<HTMLOutputElement>('[data-console-toast-duration-output]');
		const savedTemplate = container.querySelector<HTMLElement>('[data-console-toast-saved-template]');
		const savedDuration = container.querySelector<HTMLElement>('[data-console-toast-saved-duration]');
		const draftStatus = container.querySelector<HTMLElement>('[data-console-toast-draft-status]');
		const headerStatus = container.querySelector<HTMLElement>('[data-console-toast-header-status]');
		const templateSummary = container.querySelector<HTMLElement>('[data-console-toast-template-summary]');
		const durationSummary = container.querySelector<HTMLElement>('[data-console-toast-duration-summary]');
		const previewTitle = container.querySelector<HTMLElement>('[data-console-toast-preview-title]');
		const previewSummary = container.querySelector<HTMLElement>('[data-console-toast-preview-summary]');
		const previewCopy = container.querySelector<HTMLElement>('[data-console-toast-preview-copy]');
		const previewMeta = container.querySelector<HTMLElement>('[data-console-toast-preview-meta]');
		const saveButton = container.querySelector<HTMLButtonElement>('[data-console-toast-save]');
		const resetButton = container.querySelector<HTMLButtonElement>('[data-console-toast-reset]');
		const toastAnchor = container.querySelector<HTMLElement>('[data-console-toast-anchor]');

		if (
			!root ||
			!templateSelect ||
			!durationRange ||
			!durationNumber ||
			!durationOutput ||
			!savedTemplate ||
			!savedDuration ||
			!draftStatus ||
			!headerStatus ||
			!templateSummary ||
			!durationSummary ||
			!previewTitle ||
			!previewSummary ||
			!previewCopy ||
			!previewMeta ||
			!saveButton ||
			!resetButton ||
			!toastAnchor
		) {
			throw new Error('控制台提示反馈 demo 挂载失败');
		}

		const toastController = createPetConsoleToastController(toastAnchor);
		const state: PetConsoleToastDemoState = {
			templateId: PET_CONSOLE_TOAST_DEFAULT_TEMPLATE_ID,
			durationMs: PET_CONSOLE_TOAST_DEFAULT_DURATION_MS,
			savedTemplateId: PET_CONSOLE_TOAST_DEFAULT_TEMPLATE_ID,
			savedDurationMs: PET_CONSOLE_TOAST_DEFAULT_DURATION_MS,
		};

		const sync = (): void => {
			const activeTemplate = getConsoleToastTemplateOption(state.templateId);
			const currentSavedTemplate = getConsoleToastTemplateOption(state.savedTemplateId);
			const isDirty =
				state.templateId !== state.savedTemplateId || state.durationMs !== state.savedDurationMs;

			templateSelect.value = activeTemplate.id;
			durationRange.value = String(state.durationMs);
			durationNumber.value = String(state.durationMs);
			durationOutput.textContent = formatConsoleToastDuration(state.durationMs);
			savedTemplate.textContent = currentSavedTemplate.label;
			savedDuration.textContent = formatConsoleToastDuration(state.savedDurationMs);
			draftStatus.textContent = isDirty ? '待保存' : '已同步';
			headerStatus.textContent = isDirty ? 'Draft changes' : 'Saved state';
			templateSummary.textContent = activeTemplate.label;
			durationSummary.textContent = formatConsoleToastDuration(state.durationMs);
			previewTitle.textContent = activeTemplate.label;
			previewSummary.textContent = activeTemplate.previewSummary;
			previewCopy.textContent = activeTemplate.feedbackCopy;
			previewMeta.textContent = `${formatConsoleToastDuration(state.durationMs)} · ${isDirty ? '等待保存' : '已保存'}`;
			saveButton.disabled = !isDirty;
			resetButton.disabled = !isDirty;
			root.dataset.consoleToastDirty = isDirty ? 'true' : 'false';
		};

		const announceTemplateChange = (): void => {
			const activeTemplate = getConsoleToastTemplateOption(state.templateId);

			toastController.show({
				title: '动作模板已更新',
				message: `摸头反馈改为 ${activeTemplate.label}。`,
			});
		};

		const announceDurationChange = (): void => {
			toastController.show({
				title: '停留时长已更新',
				message: `当前草稿为 ${formatConsoleToastDuration(state.durationMs)}。`,
			});
		};

		const handleTemplateChange = (): void => {
			state.templateId = getConsoleToastTemplateOption(templateSelect.value).id;
			sync();
			announceTemplateChange();
		};

		const handleDurationRangeInput = (): void => {
			state.durationMs = clampConsoleToastDurationMs(Number(durationRange.value));
			sync();
		};

		const handleDurationRangeChange = (): void => {
			state.durationMs = clampConsoleToastDurationMs(Number(durationRange.value));
			sync();
			announceDurationChange();
		};

		const handleDurationNumberChange = (): void => {
			state.durationMs = clampConsoleToastDurationMs(Number(durationNumber.value));
			sync();
			announceDurationChange();
		};

		const handleSave = (): void => {
			const activeTemplate = getConsoleToastTemplateOption(state.templateId);

			state.savedTemplateId = state.templateId;
			state.savedDurationMs = state.durationMs;
			sync();
			toastController.show({
				title: '动作组设置已保存',
				message: `已应用 ${activeTemplate.label} · ${formatConsoleToastDuration(state.durationMs)}。`,
				tone: 'success',
				durationMs: 3600,
			});
		};

		const handleReset = (): void => {
			state.templateId = state.savedTemplateId;
			state.durationMs = state.savedDurationMs;
			sync();
			toastController.show({
				title: '草稿已恢复',
				message: `已回到最近保存的 ${getConsoleToastTemplateOption(state.savedTemplateId).label}。`,
			});
		};

		templateSelect.addEventListener('change', handleTemplateChange);
		durationRange.addEventListener('input', handleDurationRangeInput);
		durationRange.addEventListener('change', handleDurationRangeChange);
		durationNumber.addEventListener('change', handleDurationNumberChange);
		saveButton.addEventListener('click', handleSave);
		resetButton.addEventListener('click', handleReset);

		sync();

		return () => {
			templateSelect.removeEventListener('change', handleTemplateChange);
			durationRange.removeEventListener('input', handleDurationRangeInput);
			durationRange.removeEventListener('change', handleDurationRangeChange);
			durationNumber.removeEventListener('change', handleDurationNumberChange);
			saveButton.removeEventListener('click', handleSave);
			resetButton.removeEventListener('click', handleReset);
			toastController.destroy();
		};
	},
};

export function mountPetPlaygroundConsoleToastDemo(root: HTMLElement): () => void {
	root.innerHTML = petPlaygroundConsoleToastDemo.render();
	return petPlaygroundConsoleToastDemo.setup(root);
}
