import { escapeHtml } from '../chat/chat-html';
import { PET_TRIGGER_SEMANTICS_BY_TOKEN } from '../suite/pet-trigger-semantics';
import {
	clonePetActionDescriptions,
	clonePetActionLines,
	PET_ACTION_DESCRIPTION_MAX_CODE_POINTS,
	PET_ACTION_LINE_MAX_CODE_POINTS,
	PET_ACTION_LINE_MAX_COUNT,
	sanitizePetActionDescriptions,
	sanitizePetActionLine,
	sanitizePetActionLines,
	type PetActionClipLines,
	type PetActionDescription,
	type PetActionLine,
	type PetActionLineTrigger,
	type PetActionSingleLine,
} from '../suite/pet-action-lines';
import type { PetActionWorkflowActionGroup, PetActionWorkflowLineMaterial } from './pet-action-orchestration-workflow-view-model';
import { validatePetActionDescriptions, validatePetActionLines, type ActionLineValidationError } from './pet-action-text-validation';

const triggers: Record<PetActionLineTrigger, string> = {
	'pet-click.head': PET_TRIGGER_SEMANTICS_BY_TOKEN['pet-click.head'].label,
	'pet-click.body': PET_TRIGGER_SEMANTICS_BY_TOKEN['pet-click.body'].label,
	'scheduler.free-activity': '自由活动',
};

interface DraftSingle extends Omit<PetActionSingleLine, 'trigger'> {
	trigger: PetActionLineTrigger | '';
}

interface Draft {
	lines: (DraftSingle | PetActionClipLines)[];
	descriptions: PetActionDescription[];
}

export interface ActionLineEditorOptions {
	action: PetActionWorkflowActionGroup;
	editable: boolean;
	showClipTimeline?: boolean;
	select: (name: string, index: number, label: string, value: string, options: { value: string; label: string }[]) => string;
}

// Selecting another node replaces the inspector DOM. Keep an accepted write
// with that particular view-model object until its repository receipt arrives.
interface TextWrite {
	change: ActionTextChange;
	result: Promise<ActionTextSaveResult>;
	outcome?: ActionTextSaveResult;
}
const edits = new WeakMap<PetActionWorkflowActionGroup, TextWrite>();

function getDraft(action: PetActionWorkflowActionGroup): Draft {
	const source = edits.get(action)?.change ?? action;
	return { lines: clonePetActionLines(source.lines) ?? [], descriptions: clonePetActionDescriptions(source.descriptions) ?? [] };
}

function entryCount(entries: (DraftSingle | PetActionClipLines | PetActionDescription)[]) {
	return entries.reduce((total, entry) => total + ('cues' in entry ? entry.cues.length : 1), 0);
}

function materialOptions(materials: PetActionWorkflowLineMaterial[]) {
	return materials.map(({ id, label, enabled }) => ({ value: id, label: enabled ? label : label + '（未启用）' }));
}

function renderSingleLine(line: DraftSingle, index: number, { action, editable, select }: ActionLineEditorOptions) {
	const materials = materialOptions(action.lineMaterials ?? []);
	const options = Object.entries(triggers).map(([value, label]) => ({ value, label }));
	if (!line.trigger) options.unshift({ value: '', label: '选择触发方式' });
	return `
		<li class="pet-action-line-editor__row" data-action-line-row="${index}">
			<div class="pet-action-line-editor__conditions">
				${select('line-trigger', index, '触发方式', line.trigger, options)}
				<div data-action-line-frequency${!line.trigger || line.trigger === 'scheduler.free-activity' ? ' hidden' : ''}>
					${select('line-touch', index, '触摸次数', line.touch ?? '', [
						{ value: '', label: '任意次数' }, { value: 'single', label: '单次' }, { value: 'repeat', label: '连续触摸' },
					])}
				</div>
			</div>
			${materials.length ? select('line-material', index, '适用素材', line.materialId ?? '', [
				{ value: '', label: '全部素材' }, ...materials,
			]) : ''}
			<p class="pet-ui-field__hint" data-action-line-hint hidden></p>
			<textarea class="pet-ui-textarea" rows="2" data-action-line-text="${index}" aria-label="动作台词"
				placeholder="写一句台词，最多 ${PET_ACTION_LINE_MAX_CODE_POINTS} 字"${editable ? '' : ' readonly'}>${escapeHtml(line.text)}</textarea>
			<div class="pet-action-line-editor__actions">
				<button type="button" class="pet-ui-button pet-ui-button--ghost" data-action-line-trial="${index}">试演这句</button>
				${editable ? `<button type="button" class="pet-ui-button pet-ui-button--ghost" data-action-line-remove="${index}">删除</button>` : ''}
			</div>
		</li>`;
}

function renderClipSection(material: PetActionWorkflowLineMaterial, draft: Draft, options: ActionLineEditorOptions) {
	const { action, editable } = options;
	const index = draft.lines.findIndex(item => 'cues' in item && item.materialId === material.id && item.clipId === material.clipId);
	const line = draft.lines[index];
	const cues = line && 'cues' in line ? line.cues : [];
	const description = draft.descriptions.find(item => 'cues' in item && item.materialId === material.id && item.clipId === material.clipId);
	const stages = description && 'cues' in description ? description.cues.length : 0;
	const disabled = !material.enabled || !material.clipEnabled;
	const hint = disabled ? '素材或短片已停用' : !action.triggerTokens.includes('scheduler.free-activity') ? '未绑定自由活动' : '';
	return `
		<section class="pet-action-line-editor__clip">
			<strong>${escapeHtml(material.label)} · 短片</strong>
			${hint ? `<p class="pet-ui-field__hint">${hint}，桌面暂不播放。</p>` : ''}
			${cues.length ? `<ol class="pet-action-line-editor__cues">${cues.map((cue, order) => `
				<li><button type="button" data-action-line-trial="${index}" data-action-line-cue="${order}"
					aria-label="从第 ${order + 1} 句开始试演"><span>${cue.atMs / 1000} 秒</span>${escapeHtml(cue.text)}</button></li>`).join('')}</ol>` : ''}
			${stages ? `<span class="pet-ui-field__hint">${stages} 个阶段描述</span>` : ''}
			<div class="pet-action-line-editor__actions">
				${cues.length ? `<button type="button" class="pet-ui-button pet-ui-button--ghost" data-action-line-trial="${index}">试演整段</button>` : ''}
				${editable || options.showClipTimeline ? `<button type="button" class="pet-ui-button pet-ui-button--ghost" data-clip-edit-material="${escapeHtml(material.id)}">${editable ? '编辑短片' : '查看短片'}</button>` : ''}
			</div>
		</section>`;
}

function renderFields(draft: Draft, options: ActionLineEditorOptions) {
	const { action, editable, select } = options;
	const materials = action.lineMaterials ?? [];
	const singles = draft.lines.map((line, index) => 'text' in line ? renderSingleLine(line, index, options) : '').join('');
	const descriptions = draft.descriptions.map((item, index) => 'description' in item ? `
		<li class="pet-action-line-editor__row" data-action-description-row="${index}">
			${select('description-material', index, '描述对应的素材', item.materialId, materialOptions(materials))}
			<textarea class="pet-ui-textarea" rows="3" data-action-description-text="${index}" aria-label="素材描述"
				placeholder="描述这份素材，最多 ${PET_ACTION_DESCRIPTION_MAX_CODE_POINTS} 字"${editable ? '' : ' readonly'}>${escapeHtml(item.description)}</textarea>
			${editable ? `<button type="button" class="pet-ui-button pet-ui-button--ghost" data-action-description-remove="${index}">删除描述</button>` : ''}
		</li>` : '').join('');
	const available = nextDescriptionMaterial(materials, draft);
	return `
		${singles ? `<ol class="pet-action-line-editor__rows">${singles}</ol>` : ''}
		${editable ? `<button class="pet-ui-button pet-ui-button--ghost" type="button" data-action-line-add
			${entryCount(draft.lines) >= PET_ACTION_LINE_MAX_COUNT ? 'disabled' : ''}>添加台词</button>` : ''}
		${action.stateGroupId === 'free-activity' ? materials.filter(item => item.clipId).map(item => renderClipSection(item, draft, options)).join('') : ''}
		${materials.length ? `<details data-action-descriptions>
			<summary>素材描述</summary>
			<p class="pet-ui-field__hint">启用桌宠互动后，聊天会优先使用这份素材的公开描述。${action.stateGroupId === 'free-activity' ? '短片的阶段描述可在时间轴里填写。' : ''}</p>
			${descriptions ? `<ul class="pet-action-line-editor__rows">${descriptions}</ul>` : ''}
			${editable && available ? '<button type="button" class="pet-ui-button pet-ui-button--ghost" data-action-description-add>添加描述</button>' : ''}
		</details>` : ''}`;
}

function nextDescriptionMaterial(materials: PetActionWorkflowLineMaterial[], draft: Draft) {
	if (entryCount(draft.descriptions) >= PET_ACTION_LINE_MAX_COUNT) return;
	return materials.find(material => !draft.descriptions.some(entry => 'description' in entry && entry.materialId === material.id));
}

export function renderActionLineEditor(options: ActionLineEditorOptions): string {
	const { action } = options;
	if (!action.lines || action.stateGroupId === 'idle') return '';
	const draft = getDraft(action);
	return `
		<details class="pet-action-workflow__inspector-section pet-action-line-editor" data-action-line-editor="${escapeHtml(action.id)}">
			<summary>动作台词 <span class="pet-ui-field__meta" data-action-line-count>${entryCount(draft.lines)} / ${PET_ACTION_LINE_MAX_COUNT}</span></summary>
			<div class="pet-action-line-editor__fields" data-action-line-fields>${renderFields(draft, options)}</div>
			<div class="pet-action-line-editor__status">
				<span role="status" data-action-line-status></span>
				<button type="button" class="pet-ui-button pet-ui-button--ghost" data-action-line-save hidden>重试保存</button>
			</div>
		</details>`;
}

export interface ActionTextChange {
	lines: PetActionLine[];
	descriptions: PetActionDescription[];
}

export type ActionTextSaveResult = 'saved' | 'conflict' | 'error';

interface EditorEvents {
	refreshMenus(): void;
	onSave(change: ActionTextChange): Promise<ActionTextSaveResult>;
	onTrial(line: PetActionLine, cueIndex?: number): void;
	onEditClip(opener: HTMLButtonElement, materialId: string): void;
}

export function mountActionLineEditor(host: HTMLElement, options: ActionLineEditorOptions, events: EditorEvents) {
	const { action, editable } = options;
	const materials = action.lineMaterials ?? [];
	const draft = getDraft(action);
	const fields = host.querySelector<HTMLElement>('[data-action-line-fields]')!;
	const status = host.querySelector<HTMLElement>('[data-action-line-status]')!;
	const retry = host.querySelector<HTMLButtonElement>('[data-action-line-save]')!;
	const controller = new AbortController();
	const { signal } = controller;
	let pendingReceipt: TextWrite | undefined;

	function hints() {
		for (const row of fields.querySelectorAll<HTMLElement>('[data-action-line-row]')) {
			const line = draft.lines[Number(row.dataset.actionLineRow)];
			const material = materials.find(item => item.id === line.materialId);
			const hint = row.querySelector<HTMLElement>('[data-action-line-hint]')!;
			hint.textContent = line.trigger && !action.triggerTokens.includes(line.trigger)
				? '未绑定这个入口，只能在这里试演。'
				: material && !material.enabled ? '素材已停用，桌面暂不显示。'
				: line.trigger === 'scheduler.free-activity' ? '仅在显示静图时使用。' : '';
			hint.hidden = !hint.textContent;
			row.querySelector<HTMLElement>('[data-action-line-frequency]')!.hidden = !line.trigger || line.trigger === 'scheduler.free-activity';
		}
	}

	function readFields() {
		for (const row of fields.querySelectorAll<HTMLElement>('[data-action-line-row]')) {
			const token = row.querySelector<HTMLSelectElement>('[data-action-line-trigger]')!.value;
			const trigger = Object.keys(triggers).find((key): key is PetActionLineTrigger => key === token) ?? '';
			const materialId = row.querySelector<HTMLSelectElement>('[data-action-line-material]')?.value;
			const touch = row.querySelector<HTMLSelectElement>('[data-action-line-touch]')!.value;
			draft.lines[Number(row.dataset.actionLineRow)] = {
				trigger,
				text: row.querySelector<HTMLTextAreaElement>('[data-action-line-text]')!.value,
				...(materialId ? { materialId } : {}),
				...(trigger !== 'scheduler.free-activity' && (touch === 'single' || touch === 'repeat') ? { touch } : {}),
			};
		}
		for (const row of fields.querySelectorAll<HTMLElement>('[data-action-description-row]')) {
			draft.descriptions[Number(row.dataset.actionDescriptionRow)] = {
				materialId: row.querySelector<HTMLSelectElement>('[data-action-description-material]')!.value,
				description: row.querySelector<HTMLTextAreaElement>('[data-action-description-text]')!.value,
			};
		}
	}

	function render(focus: string) {
		feedback();
		const open = fields.querySelector<HTMLDetailsElement>('[data-action-descriptions]')?.open;
		fields.innerHTML = renderFields(draft, options);
		const descriptions = fields.querySelector<HTMLDetailsElement>('[data-action-descriptions]');
		if (descriptions) descriptions.open = !!open;
		host.querySelector<HTMLElement>('[data-action-line-count]')!.textContent = `${entryCount(draft.lines)} / ${PET_ACTION_LINE_MAX_COUNT}`;
		events.refreshMenus();
		hints();
		fields.querySelector<HTMLElement>(focus)?.focus();
	}

	function feedback(message = '', problem = false, canRetry = false) {
		pendingReceipt = undefined;
		status.textContent = message;
		status.toggleAttribute('data-error', problem);
		retry.hidden = !canRetry;
		fields.querySelector('[data-action-line-error]')?.remove();
		fields.querySelectorAll('[aria-invalid]').forEach(element => element.removeAttribute('aria-invalid'));
	}

	function invalid(issue: ActionLineValidationError, focus: boolean) {
		const [kind, index, key] = issue.path.split('.');
		const prefix = kind === 'lines' ? 'line' : 'description';
		const field = key === 'materialId' ? 'material' : key === 'trigger' ? 'trigger' : 'text';
		const input = fields.querySelector<HTMLElement>(`[data-action-${prefix}-${field}="${index}"]`);
		const target = input?.closest('.pet-action-workflow__select-field')?.querySelector<HTMLElement>('[data-select-menu-trigger]') ?? input;
		const row = target?.closest('li');
		feedback(row ? '' : issue.message, true);
		if (row) {
			const message = document.createElement('span');
			message.dataset.actionLineError = '';
			message.setAttribute('role', 'alert');
			message.textContent = issue.message;
			row.insertBefore(message, row.querySelector('textarea')?.nextSibling ?? null);
		}
		target?.setAttribute('aria-invalid', 'true');
		if (focus && target) {
			const section = target.closest('details');
			if (section) section.open = true;
			target.focus();
		}
	}

	async function displayReceipt(write: TextWrite): Promise<boolean> {
		feedback('保存中…');
		pendingReceipt = write;
		const result = await write.result;
		if (signal.aborted || pendingReceipt !== write || edits.get(action) !== write) return false;
		if (result !== 'saved') {
			feedback(result === 'conflict' ? '动作已变化，请重新打开后再编辑。' : '保存失败，草稿已保留。', true, result !== 'conflict');
			return false;
		}
		feedback('已保存');
		return true;
	}

	function commit(focus = false): Promise<boolean> {
		readFields();
		const lines = draft.lines.filter((line): line is PetActionLine => !!line.trigger);
		const empty = draft.lines.findIndex(line => !line.trigger);
		const issue = empty >= 0 ? { path: `lines.${empty}.trigger`, message: '请选择触发方式。' }
			: validatePetActionLines(lines, materials)[0] ?? validatePetActionDescriptions(draft.descriptions, materials)[0];
		if (issue) {
			invalid(issue, focus);
			return Promise.resolve(false);
		}
		const change = {
			lines: sanitizePetActionLines(lines) ?? [],
			descriptions: sanitizePetActionDescriptions(draft.descriptions) ?? [],
		};
		const write = edits.get(action);
		const latest = write?.change ?? { lines: action.lines, descriptions: action.descriptions };
		if ((!write?.outcome || write.outcome === 'saved') && JSON.stringify(change) === JSON.stringify(latest)) {
			if (write) return write.result.then(result => result === 'saved' && edits.get(action) === write);
			feedback();
			return Promise.resolve(true);
		}
		const next: TextWrite = { change, result: events.onSave(change).catch(() => 'error' as const) };
		edits.set(action, next);
		void next.result.then(result => {
			next.outcome = result;
			// The console serializes writes. Each success is the preview's new
			// baseline, even while a later draft is pending or needs a retry.
			if (result === 'saved') {
				action.lines = change.lines;
				action.descriptions = change.descriptions;
			}
		});
		return displayReceipt(next);
	}

	function handleClick(event: Event) {
		const button = event.target instanceof Element ? event.target.closest('button') : null;
		if (!button || button.disabled) return;
		const data = button.dataset;
		if (data.actionLineTrial !== undefined) {
			readFields();
			const line = sanitizePetActionLine(draft.lines[Number(data.actionLineTrial)]);
			if (line) events.onTrial(line, data.actionLineCue !== undefined ? Number(data.actionLineCue) : undefined);
			else if (editable) void commit(true);
			return;
		}
		const materialId = data.clipEditMaterial;
		if (!editable) {
			if (materialId && options.showClipTimeline) events.onEditClip(button, materialId);
			return;
		}
		if (materialId) {
			void commit(true).then(saved => {
				if (saved && !signal.aborted) events.onEditClip(button, materialId);
			});
		} else if (button === retry) {
			void commit(true);
		} else if (data.actionLineAdd !== undefined) {
			readFields();
			const bound = action.triggerTokens.filter((token): token is PetActionLineTrigger => Object.prototype.hasOwnProperty.call(triggers, token));
			draft.lines.push({ trigger: bound.length === 1 ? bound[0] : '', text: '' });
			const row = `[data-action-line-row="${draft.lines.length - 1}"]`;
			render(row + (bound.length === 1 ? ' [data-action-line-text]' : ' [data-select-menu-trigger]'));
		} else if (data.actionDescriptionAdd !== undefined) {
			readFields();
			const material = nextDescriptionMaterial(materials, draft);
			if (!material) return;
			draft.descriptions.push({ materialId: material.id, description: '' });
			render(`[data-action-description-text="${draft.descriptions.length - 1}"]`);
		} else if (data.actionLineRemove !== undefined || data.actionDescriptionRemove !== undefined) {
			readFields();
			if (data.actionLineRemove !== undefined) draft.lines.splice(Number(data.actionLineRemove), 1);
			else draft.descriptions.splice(Number(data.actionDescriptionRemove), 1);
			render(data.actionLineRemove !== undefined ? '[data-action-line-add]' : '[data-action-description-add]');
			void commit();
		}
	}

	hints();
	const existing = edits.get(action);
	if (existing && existing.outcome !== 'saved') void displayReceipt(existing);
	host.addEventListener('click', handleClick, { signal });
	if (editable) {
		host.addEventListener('input', () => feedback(), { signal });
		host.addEventListener('change', () => {
			void commit();
			hints();
		}, { signal });
		host.addEventListener('keydown', event => {
			if (event.key !== 'Enter' || event.isComposing || !(event.target instanceof HTMLTextAreaElement)) return;
			event.preventDefault();
			void commit(true);
		}, { signal });
	}
	return () => controller.abort();
}
