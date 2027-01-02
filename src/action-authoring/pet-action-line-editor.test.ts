// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushMicrotasks } from '../pet-app/test-helpers';
import { PET_FLIP_TRANSITION_MS } from '../runtime/pet-runtime-contract';
import { createActionWorkflowPreviewData, mountActionWorkflowPreview } from './pet-action-workflow-preview';
import { validatePetActionDescriptions, validatePetActionLines } from './pet-action-text-validation';
import {
	ACTION_WORKFLOW_LINES_EVENT,
	createDefaultActionWorkflowWorkspaceState,
	mountActionWorkflowWorkspace,
	renderActionWorkflowWorkspace,
	type ActionWorkflowLinesUpdateDetail,
} from './action-workflow-workspace';

const cleanups: Array<() => void> = [];
afterEach(() => {
	cleanups.splice(0).forEach(cleanup => cleanup());
	vi.useRealTimers();
});

function mountEditor(id = 'feedback-shy', multi = false, behaviorEditable = true) {
	const data = createActionWorkflowPreviewData();
	const group = data.viewModel.stateGroups.find(item => item.id === 'user-feedback')!;
	const action = group.actions.find(item => item.id === id)!;
	if (multi) action.triggerTokens = ['pet-click.head', 'pet-click.body', 'ai.expression.shy'];
	const state = { ...createDefaultActionWorkflowWorkspaceState(), stateGroupId: group.id, selectedActionGroupId: id, previewCollapsed: true };
	const root = document.createElement('div');
	document.body.append(root);
	const options = { behaviorEditable, showClipTimeline: true };
	root.innerHTML = renderActionWorkflowWorkspace(data, state, options);
	const dispose = mountActionWorkflowWorkspace(root, data, state, options);
	cleanups.push(dispose, () => root.remove());
	const editor = root.querySelector<HTMLDetailsElement>('[data-action-line-editor]')!;
	const writes: ActionWorkflowLinesUpdateDetail[] = [];
	root.addEventListener(ACTION_WORKFLOW_LINES_EVENT, event => {
		const detail = (event as CustomEvent<ActionWorkflowLinesUpdateDetail>).detail;
		writes.push(detail);
		detail.saving = Promise.resolve('saved');
	});
	expect(editor.open).toBe(false);
	editor.open = true;
	const click = (selector: string) => root.querySelector<HTMLButtonElement>(selector)!.click();
	const choose = (key: string, value: string) => {
		const menu = `[data-action-workflow-select-menu="${key}"]`;
		click(menu + ' [data-select-menu-trigger]');
		click(menu + ` [data-select-menu-value="${value}"]`);
	};
	const enter = (text: string, index = 0) => {
		const field = root.querySelector<HTMLTextAreaElement>(`[data-action-line-text="${index}"]`)!;
		field.value = text;
		field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
		return field;
	};
	return { root, action, editor, writes, click, choose, enter };
}

describe('action line authoring', () => {
	it.each([true, false])('exposes head-pat single-line trials without a clip timeline with editing %s', (editable) => {
		const { action, editor } = mountEditor('feedback-head-pat', false, editable);
		expect(action.lineMaterials?.some(material => material.clipId === 'head-pat')).toBe(true);
		expect(editor.querySelector('[data-action-line-trial]')).not.toBeNull();
		expect(editor.querySelector<HTMLTextAreaElement>('[data-action-line-text]')?.readOnly).toBe(!editable);
		expect(!!editor.querySelector('[data-action-line-add]')).toBe(editable);
		expect(editor.querySelector('[data-clip-edit-material], .pet-action-line-editor__clip')).toBeNull();
	});

	it('keeps the last committed preview when a later edit fails and preserves newer validation feedback', async () => {
		const { root, action, editor, enter } = mountEditor('feedback-head-pat');
		let failNext = false;
		root.addEventListener(ACTION_WORKFLOW_LINES_EVENT, event => {
			if (failNext) (event as CustomEvent<ActionWorkflowLinesUpdateDetail>).detail.saving = Promise.resolve('error');
		});
		enter('保存的第一版。');
		failNext = true;
		enter('待重试。');
		const retry = editor.querySelector<HTMLButtonElement>('[data-action-line-save]')!;
		await vi.waitFor(() => expect(retry.hidden).toBe(false));
		expect(action.lines?.[0]).toMatchObject({ text: '保存的第一版。' });
		retry.click();
		const invalid = enter('');
		await new Promise(resolve => setTimeout(resolve, 0));
		expect(invalid.getAttribute('aria-invalid')).toBe('true');
		expect(retry.hidden).toBe(true);
		failNext = false;
		enter('修改好的草稿。');
		await vi.waitFor(() => expect(action.lines?.[0]).toMatchObject({ text: '修改好的草稿。' }));
		expect(editor.querySelector('[aria-invalid]')).toBeNull();
	});

	it('keeps accepted edits on their original group across a rapid inspector switch and disposes old controls', async () => {
		const { root, writes, click, enter } = mountEditor('feedback-head-pat');
		const field = enter('第一版。');
		enter('改完啦。');
		click('[data-action-workflow-node="feedback-shy"]');
		field.value = '旧控件不能再保存。';
		field.dispatchEvent(new Event('change', { bubbles: true }));
		expect(root.querySelector('[data-action-line-text]')).toBeNull();
		click('[data-action-workflow-node="feedback-head-pat"]');
		const reopened = root.querySelector<HTMLTextAreaElement>('[data-action-line-text="0"]')!;
		expect(reopened.value).toBe('改完啦。');
		await vi.waitFor(() => expect(root.querySelector('[data-action-line-status]')?.textContent).toBe('已保存'));
		expect(writes).toHaveLength(2);
		expect(writes.map(write => write.actionGroupId)).toEqual(['feedback-head-pat', 'feedback-head-pat']);
	});

	it('uses the source of an actual line and stays silent for a clip-only action on an unavailable pool clip', async () => {
		vi.useFakeTimers();
		const data = createActionWorkflowPreviewData();
		const chains = data.viewModel.stateGroups.flatMap(group => group.chains);
		const body = chains.find(chain => chain.trigger.token === 'pet-click.body')!;
		const ai = chains.find(chain => chain.trigger.token === 'ai.expression.shy')!;
		expect(body.action).toBe(ai.action);
		body.action.lines = [{ trigger: 'pet-click.body', text: '有点痒！' }];
		const ice = chains.find(chain => chain.action.id === 'rest-popsicle')!;
		const host = document.createElement('div');
		document.body.append(host);
		data.projection.clipSource = undefined;
		const trial = mountActionWorkflowPreview(host, data, () => {});
		cleanups.push(trial.destroy, () => host.remove());
		const caption = () => document.querySelector('[data-action-preview-line]')?.textContent;
		const settle = async () => {
			vi.advanceTimersByTime(2 * PET_FLIP_TRANSITION_MS);
			await flushMicrotasks();
		};
		trial.play(body);
		await settle();
		expect(caption()).toBe('有');
		trial.play(ai);
		await settle();
		expect(caption()).toBeUndefined();
		trial.playAction(body.action);
		await settle();
		expect(caption()).toBeUndefined();
		trial.play(ice);
		await settle();
		expect(caption()).toBeUndefined();
		trial.stop();
		expect(caption()).toBeUndefined();
	});

	it('mounts the restored inspector, uses the only bound source, and plays the exact draft as plain text', async () => {
		vi.useFakeTimers();
		const { root, action, writes, click, enter } = mountEditor();
		const routes = [...action.triggerTokens];
		click('[data-action-line-add]');
		const field = enter('  <b>轻一点</b>喵  ');
		expect(field).toBe(document.activeElement);
		expect(writes).toHaveLength(1);
		expect(writes[0]).toMatchObject({ actionGroupId: action.id, lines: [{ trigger: 'pet-click.body', text: '<b>轻一点</b>喵' }] });
		click('[data-action-line-trial="0"]');
		const caption = () => root.querySelector('[data-action-preview-line]');
		expect(caption()).toBeNull();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		await flushMicrotasks();
		expect(caption()?.textContent).toBe('<');
		expect(caption()?.getAttribute('aria-label')).toBe('<b>轻一点</b>喵');
		expect(caption()?.querySelector('[aria-hidden="true"]')?.children.length).toBe(0);
		expect(action.triggerTokens).toEqual(routes);
		expect(root.querySelector('[data-action-workflow-preview-stage]')?.hasAttribute('hidden')).toBe(false);
		click('[data-action-workflow-preview-toggle]');
		expect(caption()).toBeNull();
		vi.advanceTimersByTime(12_000);
		expect(caption()).toBeNull();
		expect(writes).toHaveLength(1);
	});

	it('requires a source for a multi-route group and preserves a stable material id when the touch condition goes away', async () => {
		const { editor, writes, action, click, choose, enter } = mountEditor('feedback-shy', true);
		click('[data-action-line-add]');
		enter('喵？');
		expect(writes).toHaveLength(0);
		expect(document.activeElement).toBe(editor.querySelector('[data-select-menu-trigger]'));
		choose('line-trigger-0', 'pet-click.head');
		await vi.waitFor(() => expect(action.lines).toEqual([{ trigger: 'pet-click.head', text: '喵？' }]));
		const materialId = action.lineMaterials![1].id;
		choose('line-material-0', materialId);
		choose('line-touch-0', 'repeat');
		await vi.waitFor(() => expect(action.lines?.[0]).toMatchObject({ materialId, touch: 'repeat' }));
		choose('line-trigger-0', 'scheduler.free-activity');
		await vi.waitFor(() => expect(action.lines).toEqual([{ trigger: 'scheduler.free-activity', materialId, text: '喵？' }]));
		expect(editor.querySelector<HTMLElement>('[data-action-line-frequency]')?.hidden).toBe(true);
		expect(editor.textContent).toContain('未绑定这个入口');
		click('[data-action-line-remove="0"]');
		await vi.waitFor(() => expect(action.lines).toEqual([]));
	});

	it('rejects malformed input at the offending row without trimming a surrogate pair or writing a partial draft', () => {
		const { editor, writes, enter } = mountEditor('feedback-head-pat');
		for (const invalid of ['   ', '一\n行', '🐱'.repeat(49), '有\u007f控制符']) {
			const field = enter(invalid, 1);
			expect(field.getAttribute('aria-invalid')).toBe('true');
			expect(document.activeElement).toBe(field);
			expect(field.value).toBe(invalid);
		}
		expect(writes).toHaveLength(0);
		enter('🐱'.repeat(48), 1);
		expect(writes[0].lines[1]).toMatchObject({ touch: 'repeat', text: '🐱'.repeat(48) });
		expect(editor.querySelector('[aria-invalid]')).toBeNull();
	});

	it('locates invalid clip times, duplicate bindings, hidden controls and shared group limits', () => {
		const materials = [{ id: 'ice', label: '冰棍', clipId: 'ice-1', durationMs: 3750 }];
		const line = { trigger: 'scheduler.free-activity' as const, materialId: 'ice', clipId: 'ice-1', cues: [
			{ atMs: 1000, text: '啊。' }, { atMs: 1000, text: '这句重复。' }, { atMs: 3750, text: '过了。' },
		] };
		const errors = validatePetActionLines([line, line, { ...line, materialId: 'gone' }], materials);
		expect(errors.map(error => error.path)).toEqual(expect.arrayContaining([
			'lines.0.cues.1.atMs', 'lines.0.cues.2.atMs', 'lines.1.materialId', 'lines.2.materialId', 'lines.2.clipId',
		]));
		const all = Array.from({ length: 31 }, () => ({ trigger: 'pet-click.body' as const, text: '喵' }));
		expect(validatePetActionLines([...all, line], materials)[0].path).toBe('lines.31.cues.1.text');
		expect(validatePetActionDescriptions([
			{ materialId: 'ice', description: '🐱'.repeat(160) }, { materialId: 'ice', description: '🐱'.repeat(161) },
		], materials).map(error => error.path)).toEqual(['descriptions.1.materialId', 'descriptions.1.description']);
	});

	it('points to the exact reveal point when the next cue or clip shortens the line', () => {
		const materials = [{ id: 'ice', label: '冰棍', clipId: 'ice-1', durationMs: 3750 }];
		const line = { trigger: 'scheduler.free-activity' as const, materialId: 'ice', clipId: 'ice-1', cues: [
			{ atMs: 1000, text: '喵呜……', revealPoints: [{ graphemeIndex: 1, atMs: 1200 }, { graphemeIndex: 2, atMs: 2000 }] },
			{ atMs: 2000, text: '好冷', revealPoints: [{ graphemeIndex: 1, atMs: 3750 }] },
		] };
		expect(validatePetActionLines([line], materials).map(error => error.path)).toEqual([
			'lines.0.cues.0.revealPoints.1.atMs', 'lines.0.cues.1.revealPoints.0.atMs',
		]);
	});
});
