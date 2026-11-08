// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { createDesktopPetActionEditorModel } from '../suite/pet-action-editor-model';
import {
	DEFAULT_PET_TRIGGER_BINDINGS,
	type PetTriggerBindings,
} from '../state/pet-trigger-bindings';
import { createPetActionOrchestrationWorkflowViewModel } from './pet-action-orchestration-workflow-view-model';

function createModelWithDefaults(overrides: Partial<Parameters<typeof createDesktopPetActionEditorModel>[0]> = {}) {
	return createDesktopPetActionEditorModel({
		appearanceSources: {},
		actionGroupSettings: {},
		...overrides,
	});
}

describe('pet-action-orchestration-workflow-view-model', () => {
	it('keeps actions independent of their incoming triggers and shares one node across multiple paths', () => {
		const model = createModelWithDefaults();
		const view = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '测试', model,
			triggerBindings: { ...DEFAULT_PET_TRIGGER_BINDINGS, 'pet-click.head': null },
		});
		expect(view.stateGroups.flatMap((group) => group.actions.map((action) => action.id)).sort())
			.toEqual(model.actionGroups.map((action) => action.id).sort());
		const feedback = view.stateGroups.find((group) => group.id === 'user-feedback')!;
		const head = feedback.actions.find((action) => action.id === 'feedback-head-pat')!;
		expect(head).toMatchObject({ connected: false, statusLabel: '未连接', tone: 'neutral' });
		expect(feedback.chains.some((chain) => chain.action.id === head.id)).toBe(false);
		const shy = feedback.actions.find((action) => action.id === 'feedback-shy')!;
		const incoming = feedback.chains.filter((chain) => chain.action.id === shy.id);
		expect(incoming).toHaveLength(2);
		expect(incoming.every((chain) => chain.action === shy)).toBe(true);
		expect(shy.triggerTokens).toEqual(['pet-click.body', 'ai.expression.shy']);
	});

	it('keeps all free-activity actions when the scheduler pool is disconnected', () => {
		const view = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '测试', model: createModelWithDefaults(),
			triggerBindings: { ...DEFAULT_PET_TRIGGER_BINDINGS, 'scheduler.free-activity': null },
		});
		const group = view.stateGroups.find((candidate) => candidate.id === 'free-activity')!;
		expect(group.actions).toHaveLength(3);
		expect(group.actions.every((action) => !action.connected)).toBe(true);
		expect(group.chains.every((chain) => !chain.trigger.bound)).toBe(true);
	});
	it('projects default trigger bindings into per-state-group chains', () => {
		const viewModel = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '默认桌宠',
			model: createModelWithDefaults(),
			triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
		});

		expect(viewModel.source).toBe('pet-action-editor-model');
		expect(viewModel.suiteName).toBe('默认桌宠');

		const stateGroupIds = viewModel.stateGroups.map((group) => group.id);
		expect(stateGroupIds).toEqual(['idle', 'free-activity', 'user-feedback', 'expression', 'working']);

		const userFeedback = viewModel.stateGroups.find((group) => group.id === 'user-feedback');
		expect(userFeedback).toBeDefined();
		expect(userFeedback?.navLabel).toBe('用户反馈');
		expect(userFeedback?.ruleSummary).toContain('回到原状态');

		const headPatChain = userFeedback?.chains.find((chain) => chain.trigger.id === 'trigger-pet-click.head');
		expect(headPatChain?.trigger.name).toBe('摸头');
		expect(headPatChain?.trigger.source).toBe('用户互动');
		expect(headPatChain?.action.name).toBe('摸头反馈组');
		expect(headPatChain?.action).toMatchObject({ templateId: 'happy-sway', template: '快乐摇摆', playbackLabel: '循环播放' });
		expect(headPatChain?.fallback).toBe('回到静息');
	});

	it.each([
		{ templateId: 'expression-singing-pop', label: '探头显现', playbackLabel: '单次播放' },
		{ templateId: 'happy-sway', label: '快乐摇摆', playbackLabel: '循环播放' },
	])('presents $templateId with the same playback on feedback, expression and free-activity groups', ({ templateId, label, playbackLabel }) => {
		const view = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '测试',
			model: createModelWithDefaults({
				actionGroupSettings: {
					'feedback-head-pat': { durationMs: 5000, selectedAppliedActionId: templateId },
					'expression-crying': { durationMs: 5000, selectedAppliedActionId: templateId },
					'free-activity': { durationMs: 5000, selectedAppliedActionId: templateId },
				},
			}),
			triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
		});
		for (const actionGroupId of ['feedback-head-pat', 'expression-crying', 'rest-phone']) {
			const action = view.stateGroups.flatMap((group) => group.actions).find((candidate) => candidate.id === actionGroupId)!;
			expect(action).toMatchObject({ templateId, template: label, playbackLabel, templateCompatibility: 'compatible' });
			expect(action.templateOptions).toEqual(expect.arrayContaining([
				expect.objectContaining({ id: 'expression-singing-pop', label: '探头显现' }),
				expect.objectContaining({ id: 'happy-sway', label: '快乐摇摆' }),
			]));
		}
	});

	it('connects a direct scheduler target in the state group that owns its node', () => {
		const view = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '测试', model: createModelWithDefaults(),
			triggerBindings: { ...DEFAULT_PET_TRIGGER_BINDINGS, 'scheduler.free-activity': 'feedback-shy' },
		});
		const feedback = view.stateGroups.find((group) => group.id === 'user-feedback')!;
		const chain = feedback.chains.find((candidate) => candidate.trigger.id === 'trigger-scheduler-pool')!;
		expect(chain.trigger.bound).toBe(true);
		expect(chain.action).toBe(feedback.actions.find((action) => action.id === 'feedback-shy'));
		expect(view.stateGroups.find((group) => group.id === 'free-activity')!.actions.every((action) => !action.connected)).toBe(true);
	});

	it('keeps a missing scheduler target available for rebinding', () => {
		const view = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '测试', model: createModelWithDefaults(),
			triggerBindings: { ...DEFAULT_PET_TRIGGER_BINDINGS, 'scheduler.free-activity': 'missing-action' },
		});
		const group = view.stateGroups.find((candidate) => candidate.id === 'free-activity')!;
		expect(group.chains).toHaveLength(1);
		expect(group.chains[0].trigger).toMatchObject({ token: 'scheduler.free-activity', bound: false });
		expect(group.actions.every((action) => !action.connected)).toBe(true);
	});

	it('projects the scheduler random pool as one shared trigger over free-activity groups', () => {
		const viewModel = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '默认桌宠',
			model: createModelWithDefaults(),
			triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
		});

		const freeActivity = viewModel.stateGroups.find((group) => group.id === 'free-activity');
		expect(freeActivity?.navMeta).toBe('随机池');
		expect(freeActivity?.chains.length).toBe(3);
		for (const chain of freeActivity?.chains ?? []) {
			expect(chain.trigger.name).toBe('随机自由活动池');
			expect(chain.trigger.source).toBe('调度器');
			expect(chain.trigger.bound).toBe(true);
			expect(chain.fallback).toBe('回到静息');
		}
		expect(new Set(freeActivity?.chains.map((chain) => chain.action.name))).toEqual(
			new Set(['随机动作组 1', '随机动作组 2', '随机动作组 3']),
		);
	});

	it('marks groups without materials as no-material and idle as fallback anchor', () => {
		const viewModel = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '默认桌宠',
			model: createModelWithDefaults(),
			triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
		});

		const idle = viewModel.stateGroups.find((group) => group.id === 'idle');
		expect(idle?.chains[0].action.name).toBe('默认动作组');
		expect(idle?.chains[0].action.statusLabel).toBe('静息回落');
		expect(idle?.chains[0].action.tone).toBe('info');
		expect(idle?.chains[0].fallback).toBe('停留静息');

		const userFeedback = viewModel.stateGroups.find((group) => group.id === 'user-feedback');
		for (const chain of userFeedback?.chains ?? []) {
			expect(chain.action.statusLabel).toBe('无素材');
			expect(chain.action.enabledCount).toBe(0);
			expect(chain.action.coverSrc).toBeNull();
		}
	});

	it('projects unbound triggers as explicit unbound chains in their domain state group', () => {
		const unboundHead: PetTriggerBindings = {
			...DEFAULT_PET_TRIGGER_BINDINGS,
			'pet-click.head': null,
		};
		const viewModel = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '默认桌宠',
			model: createModelWithDefaults(),
			triggerBindings: unboundHead,
		});

		const userFeedback = viewModel.stateGroups.find((group) => group.id === 'user-feedback');
		const unboundChain = userFeedback?.chains.find((chain) => chain.trigger.id === 'trigger-pet-click.head');
		expect(unboundChain?.trigger.bound).toBe(false);
		expect(unboundChain?.action.name).toBe('未绑定动作组');
		expect(unboundChain?.action.statusLabel).toBe('未绑定');
		expect(unboundChain?.action.materials).toHaveLength(0);
	});

	it('projects duration, template label and material rows from the editor model', () => {
		const viewModel = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '默认桌宠',
			model: createModelWithDefaults(),
			triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
		});

		const working = viewModel.stateGroups.find((group) => group.id === 'working');
		const chain = working?.chains[0];
		expect(chain?.trigger.name).toBe('外部工作信号');
		expect(chain?.action.duration).toBe('5 秒');
		expect(typeof chain?.action.template).toBe('string');
		expect(chain?.action.templateId).not.toBeNull();
		expect(chain?.action.templateBaseSlot).not.toBeNull();
		expect(chain?.action.requiredMotionDurationMs).toBeGreaterThan(0);
		expect(chain?.action.templateCompatibility).toBe('compatible');
	});

	it('groups action template choices by local and cross-slot reuse scope', () => {
		const viewModel = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '默认桌宠',
			model: createModelWithDefaults(),
			triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
		});

		const freeActivity = viewModel.stateGroups.find((group) => group.id === 'free-activity');
		const phone = freeActivity?.actions.find((action) => action.id === 'rest-phone');

		expect(phone?.templateOptionGroups).toEqual([
			{
				scope: 'slot-local',
				label: '当前动作组模板',
				options: [
					{
						id: 'sleepy-float',
						label: '昏昏漂浮',
						baseSlot: 'free-activity',
					},
				],
			},
			{
				scope: 'shared-representative',
				label: '共享代表模板',
				options: [
					{
						id: 'expression-pop',
						label: '弹起回落',
						baseSlot: 'expression',
					},
					{
						id: 'expression-singing-pop',
						label: '探头显现',
						baseSlot: 'expression-singing',
					},
					{
						id: 'expression-angry-pop',
						label: '强力回弹',
						baseSlot: 'expression-angry',
					},
				],
			},
			{
				scope: 'cross-slot',
				label: '其他动作组模板',
				options: [
					{
						id: 'soft-breath',
						label: '静息',
						baseSlot: 'idle',
					},
					{ id: 'happy-sway', label: '快乐摇摆', baseSlot: 'feedback-head-pat' },
					{ id: 'smug-tilt', label: '轻轻歪头', baseSlot: 'feedback-shy' },
					{ id: 'notice-loop', label: '轻快回应', baseSlot: 'feedback-head-pat' },
					{ id: 'thinking-tilt', label: '思考歪头', baseSlot: 'feedback-thinking' },
				],
			},
		]);
	});

	it('exposes expression-pop as the shared representative for head-pat templates', () => {
		const viewModel = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '默认桌宠',
			model: createModelWithDefaults(),
			triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
		});

		const userFeedback = viewModel.stateGroups.find((group) => group.id === 'user-feedback');
		const headPat = userFeedback?.actions.find((action) => action.id === 'feedback-head-pat');
		const groups = headPat?.templateOptionGroups ?? [];

		expect(groups.map(({ scope, label }) => ({ scope, label }))).toEqual([
			{ scope: 'slot-local', label: '当前动作组模板' },
			{ scope: 'shared-representative', label: '共享代表模板' },
			{ scope: 'cross-slot', label: '其他动作组模板' },
		]);
		expect(groups.find((group) => group.scope === 'slot-local')?.options.map((option) => option.id)).toEqual(
			expect.arrayContaining(['happy-sway', 'notice-loop']),
		);
		expect(groups.find((group) => group.scope === 'shared-representative')?.options).toEqual([
			{
				id: 'expression-pop',
				label: '弹起回落',
				baseSlot: 'expression',
			},
		]);
		expect(groups.find((group) => group.scope === 'cross-slot')?.options.map((option) => option.id)).toEqual(
			expect.arrayContaining(['soft-breath']),
		);
		expect(headPat?.templateOptions).toEqual(expect.arrayContaining([
			expect.objectContaining({ id: 'expression-pop', label: '弹起回落', baseSlot: 'expression' }),
		]));
	});

	it('keeps technical ids out of user-facing labels', () => {
		const viewModel = createPetActionOrchestrationWorkflowViewModel({
			suiteName: '默认桌宠',
			model: createModelWithDefaults(),
			triggerBindings: DEFAULT_PET_TRIGGER_BINDINGS,
		});

		const labels = viewModel.stateGroups.flatMap((group) =>
			group.chains.flatMap((chain) => [
				chain.trigger.name,
				chain.trigger.source,
				chain.action.name,
				chain.action.template,
				chain.fallback,
				group.navLabel,
				group.ruleSummary,
			]),
		);

		for (const label of labels) {
			expect(label).not.toMatch(/pet-click|ai\.action|scheduler\.|feedback-|expression-|motion/i);
		}
	});
});
